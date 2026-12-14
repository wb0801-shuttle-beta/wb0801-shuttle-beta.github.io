import { seasonTwo } from './competition-policy.js';
import { summarizeRatings } from '../core/attributes.js';
import { confirmedPlayerReadiness } from '../training/week.js';
import { availableCash,estimatedTravel } from '../athletics-preview/operations.js';
import { readTeamEdition } from '../tournament/teams.js';
import { isPairCategory } from '../core/identity.js';
import { isContractWeek } from '../core/time.js';
import { latestAcuteInjury,medicalRestrictions } from '../training/medical-match.js';

const TIE='finals-r1-s1';
const MEN={MS:1,WS:0,MD:2,WD:0,XD:1};
const key=(edition,rep)=>'team:'+edition.id+':'+rep.id;

export function lockedWorldTeamAthletes(state,week=state.clock.absoluteWeek,{exceptEdition,includeFinished=false}={}) {
  const athletes=new Set();
  for (const row of state.world?.teamEntries??[]) {
    if (row.at.absoluteWeek!==week || row.editionId===exceptEdition) continue;
    const record=state.teamCompetitions?.find(item=>item.edition.id===row.editionId);
    if (record?.resolution || record?.finish&&!includeFinished) continue;
    for (const id of row.lineup.flat()) athletes.add(id);
    if(state.world.circuit&&record)for(const tie of Object.values(record.ties)){
      const submitted=tie.lineups[tie.teamIds.indexOf(row.id)];
      for(const id of submitted?.lineup.flat()??[])athletes.add(id);
    }
  }
  return athletes;
}

function availableAthletes(state,edition) {
  const week=edition.absoluteWeek;
  const snapshot=state.development;
  const blockedByTravel=lockedWorldTeamAthletes(state,week,{exceptEdition:edition.id,includeFinished:true});
  for (const row of state.registration.entries) {
    if (row.absoluteWeek===week&&row.status==='locked') for (const id of row.athleteIds) blockedByTravel.add(id);
  }
  const tracked=new Map(snapshot.development.athletes.map(row=>[row.athleteId,row.health]));
  return snapshot.career.entities.athletes.filter(row=>row.status==='active'&&tracked.has(row.id)&&!blockedByTravel.has(row.id)&&
    medicalRestrictions(tracked.get(row.id),latestAcuteInjury(snapshot,row.id,week),false).match.status!=='blocked');
}

// National teams choose eligible citizens, never the first club or a
// global top-ten cut. Fitness, form and established partnerships enter
// selection only. No extra rating points are added in the actual match.
function nationalOrder(members,tracked,prior,category,arrangements){
  const strength=new Map(members.map(row=>{
    const {energy,fatigue,form}=tracked.get(row.id).condition;
    const technical=summarizeRatings(row.ratings)??0;
    return [row.id,technical+0.10*(energy-fatigue)+0.08*form];
  }));
  const key=ids=>[...ids].sort().join('|');
  const places=new Map((prior?.lists[category]??[]).map(row=>[key(row.athleteIds),row.position]));
  return arrangements.map(ids=>{
    const rank=places.get(key(ids));
    const quality=ids.reduce((sum,id)=>sum+strength.get(id),0)/ids.length;
    return {ids,score:quality+(rank?14/(1+rank/10):0)};
  }).sort((a,b)=>b.score-a.score).map(row=>row.ids);
}

function fieldLineup(state,edition,members,{clubId,ranking,keep,energy,national=false}={}) {
  const {career}=state.development;
  const tracked=new Map(state.development.development.athletes.map(row=>[row.athleteId,row]));
  const prior=ranking??state.rankings.publications.findLast(row=>row.week<=edition.absoluteWeek);
  const options=edition.team.lineup.map((category,i)=>{
    if(keep?.[i])return [keep[i]];
    const men=MEN[category],size=isPairCategory(category)?2:1;
    const byPriority=members.filter(row=>size===2&&men===1||(row.sex==='male')===Boolean(men)).toSorted((a,b)=>
      (energy?.get(b.id)??tracked.get(b.id).condition.energy)-(energy?.get(a.id)??tracked.get(a.id).condition.energy)||a.id.localeCompare(b.id,'en'));
    const arrangements=size===1?byPriority.map(row=>[row.id]):byPriority.flatMap((row,i)=>byPriority.slice(i+1)
      .filter(other=>Number(row.sex==='male')+Number(other.sex==='male')===men).map(other=>[row.id,other.id]));
    if(national)return nationalOrder(members,tracked,prior,category,arrangements);
    const assigned=clubId?career.roster.filter(row=>row.clubId===clubId&&row.category===category).flatMap(row=>
      row.member.kind==='athlete'?[[row.member.id]]:[career.entities.pairs.find(pair=>pair.id===row.member.id)?.athleteIds]):[];
    const bySet=(a,b)=>a.length===b.length&&a.every(id=>b.includes(id));
    const rank=entry=>prior?.lists[category].find(row=>bySet(entry,row.athleteIds))?.position??99;
    return clubId?arrangements.filter(row=>assigned.some(entry=>entry&&bySet(row,entry))):
      arrangements.sort((a,b)=>rank(a)-rank(b));
  });
  function choose(index,selected,used){
    if(index===options.length)return selected;
    const category=edition.team.lineup[index];
    const candidates=national?options[index].toSorted((a,b)=>
      a.filter(id=>used[id]).length-b.filter(id=>used[id]).length):options[index];
    for(const members of candidates){
      if(members.some(id=>used[id]?.length>=edition.team.maxAppearances||used[id]?.includes(category)))continue;
      const next={...used};
      for(const id of members)next[id]=[...(used[id]??[]),category];
      const resolved=choose(index+1,[...selected,members],next);
      if(resolved)return resolved;
    }
    return null;
  }
  return choose(0,[],{});
}

function clubMembers(state,club,athletes,week) {
  const {career}=state.development;
  const ids=new Set(career.entities.contracts.filter(row=>row.clubId===club&&row.status==='active'&&row.role==='athlete'&&
    isContractWeek(week,row.startsAtWeek,row.endsAtWeek)).map(row=>row.athleteId));
  if(career.opening.clubId===club||state.program?.clubId===club)ids.add(career.opening.athleteId);
  return athletes.filter(row=>ids.has(row.id));
}

const entrant=(edition,rep,members,lineup)=>({id:key(edition,rep),representative:rep,athleteIds:members.map(row=>row.id),lineup});
const entryFor=(state,edition)=>state.world?.teamEntries?.find(row=>row.editionId===edition.id);

export function playerTeamEligibility(state,context,edition) {
  if(edition?.sourceId!==context.worldPolicy||!['club-team','national-team'].includes(edition.kind)||
      state.clock.absoluteWeek!==edition.absoluteWeek||!state.program?.clubId)return null;
  const saved=entryFor(state,edition);
  if(saved)return {entered:true,canEnter:false,kind:edition.kind,...saved};
  if(state.teamCompetitions?.some(row=>row.edition.id===edition.id)){
    return {entered:false,canEnter:false,kind:edition.kind,lineup:[],reason:'本届阵容已锁定'};
  }
  const career=state.development.career;
  const clubId=state.program.clubId;
  const athletes=availableAthletes(state,edition);
  const owned=clubMembers(state,clubId,athletes,edition.absoluteWeek);
  const club=career.entities.clubs.find(row=>row.id===clubId);
  if(edition.kind==='club-team'){
    const lineup=fieldLineup(state,edition,owned,{clubId});
    if(!lineup)return {entered:false,canEnter:false,kind:edition.kind,lineup:[],reason:seasonTwo(context.circuit)?
      '请排好男单、女单、混双、男双和女双。至少两男两女，每人最多两项。':'安排男单、女单和混双，四人各打一项'};
    return {entered:false,canEnter:true,kind:edition.kind,
      ...entrant(edition,{kind:'club',id:clubId},owned,lineup)};
  }
  // A nomination is earned from the ranking that existed before this weekend.
  const ranking=state.rankings.publications.findLast(row=>row.week<edition.absoluteWeek);
  const ownedIds=new Set(owned.map(row=>row.id));
  if(seasonTwo(context.circuit)){
    const members=athletes.filter(row=>row.associationId===club.associationId);
    const lineup=fieldLineup(state,edition,members,{ranking,national:true});
    const selected=new Set(lineup?.flat()??[]);
    if(!ranking||!lineup||!owned.some(p=>selected.has(p.id)))return {
      entered:false,canEnter:false,kind:edition.kind,lineup:[],reason:'本届未获征召。选拔参考同协会竞争、组合排名、能力与近期状态。'};
    // Never promote another managed player to a reserve without an offer.
    const available=members.filter(row=>!ownedIds.has(row.id)||selected.has(row.id));
    return {entered:false,canEnter:true,kind:edition.kind,nomination:ranking.id,
      ...entrant(edition,{kind:'association',id:club.associationId},available,lineup)};
  }
  const ranked=new Set(edition.team.lineup.flatMap(category=>(ranking?.lists[category]??[])
    .filter(row=>row.position<=10).flatMap(row=>row.athleteIds)));
  const nominee=owned.filter(row=>ranked.has(row.id));
  const members=athletes.filter(row=>row.associationId===club.associationId&&(!ownedIds.has(row.id)||ranked.has(row.id)));
  const lineup=nominee.length&&fieldLineup(state,edition,members,{ranking});
  if(!lineup||!lineup.flat().some(id=>ownedIds.has(id)))return {entered:false,canEnter:false,kind:edition.kind,lineup:[],reason:'本届没有我方球员获得征召'};
  return {entered:false,canEnter:true,kind:edition.kind,nomination:ranking.id,
    ...entrant(edition,{kind:'association',id:club.associationId},members,lineup)};
}

function teamField(state,context,edition) {
  const career=state.development.career;
  const athletes=availableAthletes(state,edition);
  const own=entryFor(state,edition);
  const candidates=[...(own?[own]:[])];
  const clubId=state.program?.clubId;
  if(edition.kind==='club-team'){
    for(const club of career.entities.clubs){
      if(club.id===clubId)continue;
      const members=clubMembers(state,club.id,athletes,edition.absoluteWeek);
      const lineup=fieldLineup(state,edition,members);
      if(lineup)candidates.push(entrant(edition,{kind:'club',id:club.id},members,lineup));
      if(candidates.length===(context.circuit?edition.projects[0].stages[0].capacity:2))break;
    }
  } else {
    const reserved=new Set((clubId?clubMembers(state,clubId,athletes,edition.absoluteWeek):[]).map(row=>row.id));
    const r2=seasonTwo(context.circuit);
    const ranking=state.rankings.publications.findLast(row=>row.week<edition.absoluteWeek);
    // Home plus rotating challengers. Declining an offer removes just the
    // manager's athletes, leaving the same nation free to call substitutes.
    const [home,...away]=context.populationGroups;
    const offset=away.length?(edition.season-1)%away.length:0;
    const pool=r2?[home,...away.slice(offset),...away.slice(0,offset)]:context.populationGroups;
    for(const associationId of pool) {
      if(own?.representative.id===associationId)continue;
      const members=athletes.filter(row=>row.associationId===associationId&&!reserved.has(row.id));
      const lineup=fieldLineup(state,edition,members,r2?{ranking,national:true}:undefined);
      if(lineup)candidates.push(entrant(edition,{kind:'association',id:associationId},members,lineup));
      if(candidates.length===(r2?edition.projects[0].stages[0].capacity:2))break;
    }
  }
  return candidates;
}

// Only the next tie can change. Preserve a healthy approved lineup and never
// rewrite its original entry, roster, or already played doubles partnership.
function cupLineup(state,edition,side,fixed) {
  const home=side.id===fixed?.id;
  const prior=home?fixed.lineup:null;
  const members=availableAthletes(state,edition).filter(row=>side.athleteIds.includes(row.id));
  if(!home){
    const lineup=fieldLineup(state,edition,members);
    return lineup?{lineup}:{reason:'medical'};
  }
  const available=new Set(members.map(p=>p.id));
  const keep=prior?.map(ids=>ids.every(id=>available.has(id))?ids:null);
  if(keep?.every(Boolean))return {lineup:prior};
  const energy=new Map();
  const candidates=members.filter(person=>{
    const row=state.development.development.athletes.find(r=>r.athleteId===person.id);
    const ready=state.development.activity?confirmedPlayerReadiness(state.development.week,person.id):row.condition;
    energy.set(person.id,ready.energy);
    // Bench choices use the same fitness band as a regular AI field; retained
    // starters still follow the existing match-time medical review.
    return ready.energy>=46&&ready.fatigue<69;
  });
  const lineup=fieldLineup(state,edition,candidates,{keep,energy,clubId:side.representative.id});
  if(!lineup)return {reason:'medical'};
  const trip=state.program.operations.trips.find(t=>t.editionId===edition.id&&t.teamId===side.id);
  const unused=trip?.reserved.filter(id=>!lineup.flat().includes(id)).length??0;
  if(estimatedTravel(state,edition,lineup.flat())>availableCash(state.program)+unused*(trip?.rate.person??0))return {reason:'travel'};
  return {lineup};
}

function nationalSheet(state,edition,side,fixed) {
  const members=availableAthletes(state,edition).filter(p=>side.athleteIds.includes(p.id));
  const present=new Set(members.map(p=>p.id));
  const keep=fixed?.id===side.id?fixed.lineup.map(ids=>ids.every(id=>present.has(id))?ids:null):null;
  const ranking=state.rankings.publications.findLast(row=>row.week<edition.absoluteWeek);
  // First preserve the accepted selections. If a substitution would violate
  // appearance limits, retry a legal AI lineup within the approved roster.
  const lineup=fieldLineup(state,edition,members,{keep,ranking,national:true})??
    (keep?fieldLineup(state,edition,members,{ranking,national:true}):null);
  return lineup?{lineup}:{reason:'medical'};
}

export function scopeWorldTeams(state,context) {
  const teamAdmissions=[],teamAuthorizations=[],teamFounding=[];
  for(const edition of (state.teamEditions??[])){
    if(edition.absoluteWeek!==state.clock.absoluteWeek)continue;
    const record=state.teamCompetitions?.find(row=>row.edition.id===edition.id);
    if(record?.finish||record?.resolution)continue;
    const field=record?record.entrants:teamField(state,context,edition);
    const common={editionId:edition.id,rulesProfileId:edition.rulesProfileId};
    const source=context.worldPolicy+':'+edition.id;
    if(edition.kind==='club-team'&&state.program?.clubId&&state.program.permit?.usedBy)teamFounding.push({
      ...common,clubId:state.program.clubId,athleteId:state.development.career.opening.athleteId,
      sourceId:source+':founding:'+state.program.permit.usedBy,
    });
    // Preserve the sealed two-team authorization path for archived saves.
    // In a multi-round cup, only authorize real, currently drawn opponents.
    const slots=record&&context.circuit ? readTeamEdition(state,edition.id).stages
      .flatMap(s=>s.rounds.flatMap(r=>r.slots)).filter(slot=>slot.status==='lineup') : null;
    for(const slot of slots??[])if(record.withdrawals.some(w=>slot.participantIds.includes(w.teamId))){
      teamAuthorizations.push({...common,kind:'rule-tie',tieKey:slot.key,reason:'withdrawal',sourceId:source+':withdrawal'});
    }
    for(const side of field){
      if(!record)teamAdmissions.push({...common,representative:side.representative,athleteIds:side.athleteIds,sourceId:source+':admission'});
      if(slots) {
        for(const slot of slots) {
          const index=slot.participantIds.indexOf(side.id);
          if(index<0||slot.tie?.lineups[index])continue;
          const fixed=entryFor(state,edition);
          if(record.withdrawals.some(w=>w.teamId===side.id))continue;
          const {lineup,reason}=seasonTwo(context.circuit)&&edition.kind==='national-team'?nationalSheet(state,edition,side,fixed):
            edition.kind==='club-team'&&slot.inputs.some(source=>source.kind==='winner') ? cupLineup(state,edition,side,fixed) :
            {lineup:side.id===fixed?.id?fixed.lineup:fieldLineup(state,edition,
              availableAthletes(state,edition).filter(row=>side.athleteIds.includes(row.id)))};
          if(lineup)teamAuthorizations.push({...common,kind:'submit-lineup',tieKey:slot.key,teamId:side.id,lineup,sourceId:source+':lineup'});
          else if(reason)teamAuthorizations.push({...common,kind:'withdraw-team',tieKey:slot.key,teamId:side.id,sourceId:source+':no-lineup:'+reason});
        }
        continue;
      }
      const stage=record?.ties[TIE];
      const slot=record?.stages[0].rounds[0].slots[0];
      const ids=stage?.teamIds??slot?.inputs.map(input=>input.id);
      const fixed=entryFor(state,edition);
      if(ids&&!stage?.lineups[ids.indexOf(side.id)]){
        const athletes=availableAthletes(state,edition).filter(row=>side.athleteIds.includes(row.id));
        const lineup=side.id===fixed?.id?fixed.lineup:fieldLineup(state,edition,athletes);
        if(lineup)teamAuthorizations.push({...common,kind:'submit-lineup',tieKey:TIE,teamId:side.id,lineup,sourceId:source+':lineup'});
      }
    }
    if(field.length<2)teamAuthorizations.push({...common,kind:'resolve-edition',resolution:'skipped',
      reason:field.length?'insufficient-entrants':'no-entrants',sourceId:source+':unfilled'});
  }
  return {teamAdmissions,teamAuthorizations,teamFounding};
}
