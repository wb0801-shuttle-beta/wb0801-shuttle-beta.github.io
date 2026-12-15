import {clubDraft,cashDraft} from './club-drafts.js';
import { seasonTwo } from '../world/competition-policy.js';
import { createPairId,isPairCategory } from '../core/identity.js';
import { athleteFitsCategory,MAX_ROSTER_PER_CATEGORY,pairFitsCategory,readClubRoster } from '../core/roster.js';
import { exact } from '../core/transaction-data.js';
import { isContractWeek,WEEKS_PER_SEASON } from '../core/time.js';
import { applyManagementCommand,cleanManagementCommand,managementEnded,managementOf,teamPrize } from './management.js';
import { lockedWorldTeamAthletes } from '../world/teams.js';

export const OPERATIONS_PROFILE='m7-operations-preview-v1';
export const OPERATIONS_RATES=Object.freeze({sponsor:650,founderWage:150});
const reject=code=>({status:'rejected',code});
const id=value=>typeof value==='string' && value.length>0 && value.length<180;

export function setupOperations(program) {
  return {version:OPERATIONS_PROFILE,sponsor:null,trips:[],
    tutorial:program.mode==='guided' && program.phase!=='ready' ?
      {roster:null,accounts:null,training:null,entries:[],entry:null,match:null,completed:null} : null};
}

export function cleanClubCommand(command) {
  if (command.type.startsWith('club-management-')) return cleanManagementCommand(command);
  if (['club-enable','club-sponsor','club-review-roster','club-review-accounts','club-tutorial-events','club-tutorial-finish'].includes(command.type)) {
    return exact(command,['type']) ? command : null;
  }
  if (command.type==='club-single' && exact(command,['type','category','athleteId','enabled']) &&
     ['MS','WS'].includes(command.category) && id(command.athleteId) && typeof command.enabled==='boolean') return command;
  if (command.type==='club-replace-single' && exact(command,['type','category','athleteId','replaceAthleteId']) &&
      ['MS','WS'].includes(command.category) && id(command.athleteId) && id(command.replaceAthleteId) &&
      command.athleteId!==command.replaceAthleteId) return command;
  if (command.type==='club-pair' && exact(command,['type','category','athleteIds','replaceId']) &&
     isPairCategory(command.category) && Array.isArray(command.athleteIds) && command.athleteIds.length===2 &&
     command.athleteIds.every(id) && command.athleteIds[0]!==command.athleteIds[1] &&
     (command.replaceId===null || id(command.replaceId))) return {...command,athleteIds:command.athleteIds.toSorted()};
  if (command.type==='club-unpair' && exact(command,['type','pairId']) && id(command.pairId)) return command;
  return null;
}

export function lockedClubAthletes(state) {
  const locked=lockedWorldTeamAthletes(state);
  for (const row of state.registration.entries) {
    if (row.status==='locked' && row.absoluteWeek===state.clock.absoluteWeek) {
      for (const id of row.athleteIds) locked.add(id);
    }
  }
  return locked;
}

export function rosterEntrants(state, category) {
  return state.development.career.roster.filter(row=>row.clubId===state.program?.clubId && row.category===category)
    .map(row=>row.member);
}

export function bookCash(account,amountMinor,reason,at,reference) {
  const row={id:account.clubId+':book:'+(account.entries.length+1),amountMinor,reason,at:{...at},
    ...(reference ? {reference} : {})};
  account.entries.push(row);
  account.balanceMinor+=amountMinor;
  return row.id;
}

export function availableCash(program) {
  return program.finance.balanceMinor-(program.operations?.trips.reduce((sum,row)=>sum+row.held,0)??0);
}

export function travelRate(career,clubId,edition) {
  const club=career.entities.clubs.find(row=>row.id===clubId);
  const home=career.entities.associations.find(row=>row.id===club.associationId).code;
  const host=edition.venue.associationCode;
  if (host===home) return edition.level==='local' ? {base:100,person:45} : {base:180,person:65};
  const asian=['CHN','MYS','SGP','JPN','KOR','INA','IND','TPE','HKG','THA','VIE','PHI'];
  return asian.includes(home)&&asian.includes(host) ? {base:400,person:100} : {base:680,person:160};
}

// Each two-week championship is one visit. Credit only players with
// settled travel, never a released reservation or a previous season.
function firstWeekend(state,edition){
  if(!seasonTwo(state.world?.circuit))return [];
  const stop=['m6-national','m6-continental-am','m6-continental-eu'].find(key=>
    edition.templateId==='event-template:'+key+'-doubles');
  if(!stop)return [];
  const first=state.program.operations.trips.find(t=>t.editionId==='event-edition:'+stop+':'+edition.season&&
    t.week===edition.absoluteWeek-1);
  return first?.paid??[];
}

export function estimatedTravel(state,edition,athleteIds) {
  const {program,development}=state;
  if (!program?.operations) return 0;
  const trip=program.operations.trips.find(row=>row.editionId===edition.id);
  const rate=trip?.rate??travelRate(development.career,program.clubId,edition);
  const covered=firstWeekend(state,edition);
  const already=new Set([...covered,...(trip?.reserved??[]),...(trip?.paid??[])]);
  const newPeople=new Set(athleteIds.filter(id=>!already.has(id)));
  return (already.size ? 0 : rate.base)+newPeople.size*rate.person;
}

function changeRoster(state, request, members, at) {
  const {program,development}=state;
  const {clubId}=program;
  const career=clubDraft(development.career,{edit:['pairs'],roster:true});
  const {command}=request;
  const { category,athleteId,enabled,athleteIds,replaceId,pairId,replaceAthleteId }=command;
  const owned=new Set(members);
  const locked=lockedClubAthletes(state);
  const pairKey=pairId??replaceId;
  const old=career.entities.pairs.find(row=>row.id===pairKey);
  const previous=career.roster.find(row=>row.clubId===clubId && row.member.kind==='pair' && row.member.id===pairKey);
  if (pairKey && !previous) return reject('club-roster-not-owned');
  const affected=athleteId ? [athleteId,...(replaceAthleteId?[replaceAthleteId]:[])] : [...(old?.athleteIds??[]),...(athleteIds??[])];
  if (affected.some(athlete=>!owned.has(athlete))) return reject('club-roster-not-owned');
  if (affected.some(athlete=>locked.has(athlete))) return reject('club-roster-week-locked');
  const athlete=athleteId && career.entities.athletes.find(row=>row.id===athleteId);
  let resultId=athleteId??pairKey;

  if (command.type==='club-single' || command.type==='club-replace-single') {
    if (!athlete || athlete.status!=='active' || !athleteFitsCategory(athlete,category)) return reject('club-roster-category');
    const row=career.roster.find(row=>row.clubId===clubId && row.category===category && row.member.id===athleteId);
    if (replaceAthleteId) {
      const seat=career.roster.find(row=>row.clubId===clubId && row.category===category && row.member.id===replaceAthleteId);
      if (!seat) return reject('club-roster-not-owned');
      if (row) return reject('club-roster-unchanged');
      seat.member.id=athleteId;
    } else {
      if (Boolean(row)===enabled) return reject('club-roster-unchanged');
      if (enabled) career.roster.push({clubId,category,member:{kind:'athlete',id:athleteId}});
      else career.roster=career.roster.filter(entry=>entry!==row);
    }
  } else {
    if (previous) {
      if (category && previous.category!==category) return reject('club-roster-category');
      career.roster=career.roster.filter(row=>row!==previous);
      old.status='disbanded';
    }
    if (athleteIds) {
      const pair=athleteIds.map(id=>career.entities.athletes.find(row=>row.id===id));
      if (pair.some(row=>row?.status!=='active') || !pairFitsCategory(...pair,category)) return reject('club-roster-category');
      resultId=createPairId(career.careerId,category,...athleteIds);
      if (resultId===replaceId || career.roster.some(row=>row.clubId===clubId && row.member.id===resultId)) return reject('club-roster-unchanged');
      const known=career.entities.pairs.find(row=>row.id===resultId);
      if (known?.scope) {
        if (known.scope!=='team-only' || state.world?.policy!=='full-game-small-world-v1') return reject('club-roster-category');
        delete known.scope;
      }
      if (known) known.status='active';
      else career.entities.pairs.push({id:resultId,category,athleteIds,status:'active'});
      career.roster.push({clubId,category,member:{kind:'pair',id:resultId}});
    }
  }
  if (career.roster.filter(row=>row.clubId===clubId && row.category===category).length>MAX_ROSTER_PER_CATEGORY) {
    return reject('club-roster-capacity');
  }
  const removed=replaceAthleteId??pairKey;
  return {patch:{development:{...development,career}},proof:{id:resultId,category:category??previous.category,at,
    ...(removed===undefined ? {} : {removed})}};
}

export function applyClubCommand(state,request,at,context) {
  const {program}=state;
  const {command}=request;
  if (!program?.clubId) return reject('m7-opening-required');
  if (managementEnded(state)) return reject('club-career-ended');
  if (command.type.startsWith('club-management-')) return applyManagementCommand(state,request,at);
  const {operations}=program;
  if (command.type==='club-enable') {
    if (operations || !program.recruitment.version || state.development.activity ||
        state.registration.entries.some(row=>row.absoluteWeek===at.absoluteWeek && row.status==='locked')) {
      return reject('club-enable-next-week');
    }
    return {patch:{program:{...program,operations:setupOperations(program)}},proof:{version:OPERATIONS_PROFILE}};
  }
  if (!operations) return reject('club-operations-required');
  if (['club-single','club-replace-single','club-pair','club-unpair'].includes(command.type)) {
    return changeRoster(state,request,context.managedAthleteIds,at);
  }
  if (command.type==='club-sponsor') {
    if (operations.sponsor?.until>at.absoluteWeek) return reject('club-sponsor-active');
    const sponsor={name:'青羽运动',start:at.absoluteWeek,until:at.absoluteWeek+WEEKS_PER_SEASON,weekly:OPERATIONS_RATES.sponsor,accepted:request.transactionId};
    return {patch:{program:{...program,operations:{...operations,sponsor}}},proof:sponsor};
  }
  const tutorial=operations.tutorial;
  if (!tutorial || tutorial.completed) return reject('club-guidance-inactive');
  let transition=program.phase;
  let changes={};
  switch (command.type) {
    case 'club-review-roster': {
      if (transition!=='training-next' || tutorial.roster) return reject('club-guidance-step');
      const roster=readClubRoster(state.development.career,program.clubId);
      const playing=context.managedAthleteIds.length;
      if (!roster.categories.some(row=>row.slots.length)) return reject('club-guidance-roster-empty');
      changes={roster:{at,players:playing,slots:roster.categories.map(row=>row.slots.length),pairing:playing<2?'no-eligible-partner':'reviewed'}};
      break;
    }
    case 'club-review-accounts':
      if (transition!=='training-next' || tutorial.accounts) return reject('club-guidance-step');
      changes={accounts:{at,balance:availableCash(program),sponsor:operations.sponsor?.accepted??null,
        contracts:state.development.career.entities.contracts.filter(row=>row.clubId===program.clubId).map(row=>row.id)}};
      break;
    case 'club-tutorial-events':
      if (transition!=='training-next' || !tutorial.roster || !tutorial.accounts || !tutorial.training) return reject('club-guidance-missing');
      transition='registration-next';
      break;
    case 'club-tutorial-finish':
      if (transition!=='registration-next' || !tutorial.match) return reject('club-guidance-missing');
      transition='ready';
      changes={completed:{at,registration:tutorial.entry,match:tutorial.match}};
      break;
    default:
      return reject('invalid-command');
  }
  return {patch:{program:{...program,phase:transition,operations:{...operations,tutorial:{...tutorial,...changes}}}},
    proof:{...changes,phase:transition}};
}

function tripHold(rate,reserved,paid) {
  return reserved.length ? reserved.length*rate.person + (paid.length ? 0 : rate.base) : 0;
}

export function settleClubAction(state,next,request,at,context) {
  const {type,includePlayer,projectId}=request.command;
  if (!state.program?.operations || next.status==='rejected') return next;
  const program=next.patch.program??state.program;
  let {operations,finance}=program;
  const {tutorial}=operations;
  const clubFacts={};
  const payTrip=(trip,record)=>{
    const participants=new Set(record.task.entries.flatMap(row=>row.athleteIds));
    const travelled=trip.reserved.filter(athlete=>participants.has(athlete));
    if (!travelled.length) return;
    const amount=trip.rate.person*travelled.length+(trip.paid.length ? 0 : trip.rate.base);
    const paid=[...trip.paid,...travelled],reserved=trip.reserved.filter(id=>!participants.has(id));
    const revised={...trip,paid,reserved,held:tripHold(trip.rate,reserved,paid),spent:trip.spent+amount};
    finance=cashDraft(finance);
    const ledger=bookCash(finance,-amount,'event-travel',at,trip.editionId);
    operations={...operations,trips:operations.trips.map(row=>row===trip?revised:row)};
    clubFacts.travel={athletes:travelled,ledger,editionId:trip.editionId};
  };
  const learn=tutorial && !tutorial.completed;
  if (learn && program.phase==='training-next' && ['team-training','training-plan'].includes(type)) {
    operations={...operations,tutorial:{...tutorial,training:request.transactionId}};
    clubFacts.training=request.transactionId;
  }
  if (type==='world-field' && includePlayer) {
    const edition=next.patch.registration.editions.find(row=>row.id===next.proof.editionId);
    const roster=new Set(rosterEntrants(state,edition.projects.find(row=>row.id===projectId).category).map(row=>row.id));
    const entries=next.patch.registration.entries.filter(row=>next.proof.entries.includes(row.id) && roster.has(row.application.entrant.id));
    if (!entries.length) return reject('world-player-ineligible');
    const activeTrip=operations.trips.find(row=>row.editionId===edition.id);
    const covered=firstWeekend(state,edition);
    const rate=travelRate(state.development.career,program.clubId,edition);
    const trip=activeTrip??{editionId:edition.id,week:edition.absoluteWeek,rate:covered.length?{...rate,base:0}:rate,
      entryIds:[],paid:[],reserved:[],held:0,spent:0};
    const entryIds=[...trip.entryIds,...entries.map(row=>row.id)];
    const reserved=[...new Set([...trip.reserved,...entries.flatMap(row=>row.athleteIds)])].filter(id=>!trip.paid.includes(id)&&!covered.includes(id));
    const held=tripHold(trip.rate,reserved,trip.paid);
    if (held-trip.held>availableCash(program)) return reject('club-travel-insufficient');
    const revised={...trip,entryIds,reserved,held};
    operations={...operations,trips:activeTrip ? operations.trips.map(row=>row===activeTrip?revised:row) : [...operations.trips,revised]};
    if (learn && program.phase==='registration-next' && !tutorial.match) {
      const entry={projectId,entryIds:entries.map(row=>row.id),receipt:request.transactionId};
      operations.tutorial={...tutorial,entries:[...tutorial.entries,entry]};
    }
    clubFacts.reserve={editionId:edition.id,amount:held-trip.held,entries:entries.map(row=>row.id)};
  }
  if (type==='world-team-enter' && next.proof.representative.kind==='club') {
    const {editionId,id:teamId,lineup}=next.proof;
    const edition=state.teamEditions.find(row=>row.id===editionId);
    const rate=travelRate(state.development.career,program.clubId,edition);
    const reserved=[...new Set(lineup.flat())];
    const held=tripHold(rate,reserved,[]);
    if (held>availableCash(program)) return reject('club-travel-insufficient');
    const trip={editionId,teamId,week:edition.absoluteWeek,rate,entryIds:[],paid:[],reserved,held,spent:0};
    operations={...operations,trips:[...operations.trips,trip]};
    clubFacts.reserve={editionId,teamId,amount:held};
  }
  if (type==='team' && state.world?.circuit && request.command.action.kind==='submit-lineup') {
    const {editionId,action:{tieKey,side,lineup}}=request.command;
    const trip=operations.trips.find(row=>row.editionId===editionId && row.teamId);
    const tie=next.patch.teamCompetitions?.find(row=>row.edition.id===editionId)?.ties[tieKey];
    if(trip&&tie?.teamIds[side]===trip.teamId) {
      // Release any unused seat and charge a travelling reserve once, on
      // actual entry to court. Do not charge again for semifinal travellers.
      const reserved=[...new Set(lineup.flat())].filter(id=>!trip.paid.includes(id));
      if(reserved.length!==trip.reserved.length||reserved.some(id=>!trip.reserved.includes(id))) {
        const held=tripHold(trip.rate,reserved,trip.paid);
        if(held-trip.held>availableCash(program))return reject('club-travel-insufficient');
        operations={...operations,trips:operations.trips.map(row=>row===trip?{...row,reserved,held}:row)};
        clubFacts.reserve={editionId,teamId:trip.teamId,amount:held-trip.held};
      }
    }
  }
  if (type==='team' && request.command.action.kind==='child' && request.command.action.action.kind==='start') {
    const {editionId,action:{tieKey,index}}=request.command;
    const trip=operations.trips.find(row=>row.editionId===editionId && row.teamId);
    const record=next.patch.teamCompetitions?.find(row=>row.edition.id===editionId)?.ties[tieKey]?.children[index]?.result;
    if (trip && record) payTrip(trip,record);
  }
  if (type==='match') {
    const draw=next.patch.draws?.find(row=>row.plan.id===request.command.drawId);
    const record=draw?.matches[request.command.slotKey];
    const trip=operations.trips.find(row=>row.editionId===draw?.plan.editionId);
    if (trip && request.command.action.kind==='start') payTrip(trip,record);
    if (learn && program.phase==='registration-next' && !tutorial.match && record?.outcome?.kind==='completed') {
      const entry=tutorial.entries.find(ref=>ref.projectId===projectId &&
        state.registration.entries.some(row=>ref.entryIds.includes(row.id) &&
          record.task.entries.some(side=>side.id===row.participant?.id)));
      if (entry) {
        const match={id:record.task.matchId,at,receipt:request.transactionId};
        operations={...operations,tutorial:{...tutorial,entry,match}};
        clubFacts.tutorialMatch=match.id;
      }
    }
  }
  if (next.patch.registration && ['withdraw','club-withdraw','resolve-project','cancel-edition'].includes(type)) {
    operations={...operations,trips:operations.trips.map(trip=>{
      if (!trip.held || trip.teamId) return trip;
      const ids=new Set(next.patch.registration.entries.filter(row=>trip.entryIds.includes(row.id) && row.status==='locked')
        .flatMap(row=>row.athleteIds));
      const reserved=trip.reserved.filter(id=>ids.has(id));
      const held=tripHold(trip.rate,reserved,trip.paid);
      if (held===trip.held) return trip;
      (clubFacts.released??=[]).push({editionId:trip.editionId,amount:trip.held-held});
      return {...trip,reserved,held};
    })};
  }
  if (managementOf(state) && ['club-pair','club-unpair'].includes(type) && next.proof.removed) {
    const management=operations.management;
    const pair=next.patch.development?.career.entities.pairs.find(row=>row.id===next.proof.removed);
    if (pair?.status==='disbanded' && management.deals.some(row=>row.subjectId===pair.id && row.status==='active')) {
      operations={...operations,management:{...management,deals:management.deals.map(row=>row.subjectId===pair.id &&
        row.status==='active'?{...row,status:'ended',endedAt:at}:row)}};
      clubFacts.endedPairEndorsement=pair.id;
    }
  }
  if (type==='ranking' && request.command.action.kind==='settle-team' && next.patch.rankings) {
    const trip=operations.trips.find(row=>row.editionId===request.command.action.editionId && row.teamId);
    if (trip?.held) {
      operations={...operations,trips:operations.trips.map(row=>row===trip?{...row,reserved:[],held:0}:row)};
      (clubFacts.released??=[]).push({editionId:trip.editionId,amount:trip.held});
    }
    const prize=teamPrize(state,next.patch.rankings.settlements.at(-1));
    if (prize) {
      finance=cashDraft(finance);
      const ledger=bookCash(finance,prize.prize,'team-prize',at,prize.source);
      clubFacts.teamPrize={...prize,ledger};
    }
  }
  if (!Object.keys(clubFacts).length) return next;
  return {...next,patch:{...next.patch,program:{...program,operations,finance}},proof:{...next.proof,club:clubFacts}};
}

export function endClubTerms(snapshot,program) {
  const career=snapshot.career;
  const week=career.clock.absoluteWeek;
  const expiring=career.entities.contracts.filter(row=>row.clubId===program?.clubId && row.role==='athlete' &&
    row.status==='active' && row.endsAtWeek===week);
  if (!expiring.length) return {snapshot,ended:null};
  const ended=new Set(expiring.map(row=>row.id));
  const departing=new Set(expiring.map(row=>row.athleteId));
  for (const row of career.entities.contracts) {
    if (!ended.has(row.id) && row.clubId===program.clubId && row.role==='athlete' && row.status==='active' &&
        isContractWeek(week,row.startsAtWeek,row.endsAtWeek)) departing.delete(row.athleteId);
  }
  const ownedPairs=new Set(career.roster.filter(row=>row.clubId===program.clubId && row.member.kind==='pair').map(row=>row.member.id));
  const pairsEnded=new Set(career.entities.pairs.filter(row=>ownedPairs.has(row.id) &&
    row.athleteIds.some(id=>departing.has(id))).map(row=>row.id));
  const roster=career.roster.filter(row=>row.clubId!==program.clubId ||
    (row.member.kind==='pair' ? !pairsEnded.has(row.member.id) : !departing.has(row.member.id)));
  const pairs=career.entities.pairs.map(row=>pairsEnded.has(row.id)?{...row,status:'disbanded'}:row);
  const contracts=career.entities.contracts.map(row=>ended.has(row.id)?{...row,status:'ended'}:row);
  return {snapshot:{...snapshot,career:{...career,roster,entities:{...career.entities,pairs,contracts}}},
    ended:{contracts:[...ended],athletes:[...departing],pairs:[...pairsEnded],week}};
}

export function pairEvidence(state,id) {
  const career=state.development.career;
  const pair=career.entities.pairs.find(row=>row.id===id);
  if (!pair) return { matches:0,jointPlans:0 };
  const matches=state.draws.flatMap(draw=>Object.values(draw.matches)).filter(record=>record.outcome?.kind==='completed' &&
    record.task.entries.some(entry=>entry.athleteIds.length===2 && record.task.category===pair.category &&
      entry.athleteIds.every(id=>pair.athleteIds.includes(id)))).length;
  const jointPlans=state.development.development.receipts.filter(receipt=>pair.athleteIds.every(id=>
    receipt.effects.some(row=>row.athleteId===id && row.plan && row.plan.intensity!=='rest'))).length;
  return {matches,jointPlans};
}
