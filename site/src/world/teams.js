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

function fieldLineup(state,edition,members,{clubId,ranking}={}) {
  const {career}=state.development;
  const tracked=new Map(state.development.development.athletes.map(row=>[row.athleteId,row]));
  const prior=ranking??state.rankings.publications.findLast(row=>row.week<=edition.absoluteWeek);
  const options=edition.team.lineup.map(category=>{
    const men=MEN[category],size=isPairCategory(category)?2:1;
    const byPriority=members.filter(row=>size===2&&men===1||(row.sex==='male')===Boolean(men)).toSorted((a,b)=>
      tracked.get(b.id).condition.energy-tracked.get(a.id).condition.energy||a.id.localeCompare(b.id,'en'));
    const arrangements=size===1?byPriority.map(row=>[row.id]):byPriority.flatMap((row,i)=>byPriority.slice(i+1)
      .filter(other=>Number(row.sex==='male')+Number(other.sex==='male')===men).map(other=>[row.id,other.id]));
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
    for(const members of options[index]){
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
    if(!lineup)return {entered:false,canEnter:false,kind:edition.kind,lineup:[],reason:'安排男单、女单和混双，四人各打一项'};
    return {entered:false,canEnter:true,kind:edition.kind,
      ...entrant(edition,{kind:'club',id:clubId},owned,lineup)};
  }
  // A nomination is earned from the ranking that existed before this weekend.
  const ranking=state.rankings.publications.findLast(row=>row.week<edition.absoluteWeek);
  const ownedIds=new Set(owned.map(row=>row.id));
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
      if(candidates.length===2)break;
    }
  } else {
    const reserved=new Set((clubId?clubMembers(state,clubId,athletes,edition.absoluteWeek):[]).map(row=>row.id));
    for(const associationId of context.populationGroups) {
      if(own?.representative.id===associationId)continue;
      const members=athletes.filter(row=>row.associationId===associationId&&!reserved.has(row.id));
      const lineup=fieldLineup(state,edition,members);
      if(lineup)candidates.push(entrant(edition,{kind:'association',id:associationId},members,lineup));
      if(candidates.length===2)break;
    }
  }
  return candidates;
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
    for(const side of field){
      if(!record)teamAdmissions.push({...common,representative:side.representative,athleteIds:side.athleteIds,sourceId:source+':admission'});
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
