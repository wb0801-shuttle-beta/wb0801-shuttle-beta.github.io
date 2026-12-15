import {clubDraft,cashDraft} from './club-drafts.js';
import { summarizeRatings } from '../core/attributes.js';
import { createEntityId, isPairCategory } from '../core/identity.js';
import { isContractWeek, WEEKS_PER_SEASON } from '../core/time.js';
import { exact } from '../core/transaction-data.js';
import { lockedWorldTeamAthletes } from '../world/teams.js';
import { availableCash, bookCash, OPERATIONS_RATES } from './operations.js';

export const MANAGEMENT_POLICY = 'club-management-beta-v1';
export const COACH_ROLES = Object.freeze({
  lead: { label:'主教练', name:'林教练', salary:110, hire:440, bonus:0.045 },
  singles: { label:'单打教练', name:'周教练', salary:95, hire:380, bonus:0.05 },
  doubles: { label:'双打教练', name:'梁教练', salary:95, hire:380, bonus:0.05 },
  fitness: { label:'体能教练', name:'宋教练', salary:90, hire:360, bonus:0.05 },
});
export const FACILITIES = Object.freeze({
  court: { label:'羽球训练场', purpose:'专项技术训练', costs:[1200, 2300, 3700], weekly:20, effect:[0, .07, .11, .135] },
  gym: { label:'体能训练室', purpose:'体能训练', costs:[1000, 2000, 3300], weekly:18, effect:[0, .07, .11, .135] },
  rehab: { label:'康复中心', purpose:'减轻周末疲劳', costs:[1100, 2100, 3500], weekly:16, effect:[0, .06, .1, .125] },
});
const BRANDS = Object.freeze({
  wings: { label:'逐羽工坊', category:'羽球装备', required:3, weekly:180 },
  air: { label:'轻岚运动', category:'运动服饰', required:6, weekly:220 },
  forest: { label:'风栖补给', category:'运动饮料', required:9, weekly:250 },
});
const ACTIVE_STATUSES = ['pending','waitlisted','accepted','locked'];
const reject = code => ({status:'rejected',code});
const token = value => typeof value==='string' && value.length>0 && value.length<180;
const period = (value,max) => Number.isInteger(value) && value>=1 && value<=max;
const activeAt = (row,week) => row.status==='active' && isContractWeek(week,row.startsAtWeek,row.endsAtWeek);
export const managementOf = state => state.program?.operations?.management;
export const managementEnded = state => Boolean(managementOf(state)?.crisis.ended);
export const initialManagement = at => ({version:MANAGEMENT_POLICY,at,coaches:{},
  facilities:{court:0,gym:0,rehab:0},deals:[],products:[],crisis:{count:0,aid:0,deadline:null,ended:null}});

export function cleanManagementCommand(command) {
  const {type}=command;
  const shape=(...fields)=>exact(command,['type',...fields]);
  if (['club-management-enable','club-management-sponsor'].includes(type)) return shape() ? command : null;
  if (type==='club-management-renew') return shape('contractId','years') && token(command.contractId) && period(command.years,5) ? command : null;
  if (type==='club-management-release') return shape('contractId') && token(command.contractId) ? command : null;
  if (type==='club-management-hire-retired') return shape('athleteId') && token(command.athleteId) ? command : null;
  if (['club-management-hire','club-management-dismiss'].includes(type)) return shape('role') && Object.hasOwn(COACH_ROLES,command.role) ? command : null;
  if (type==='club-management-upgrade') return shape('facility') && Object.hasOwn(FACILITIES,command.facility) ? command : null;
  if (type==='club-management-endorse') return shape('subjectId','brand','years') && token(command.subjectId) &&
    Object.hasOwn(BRANDS,command.brand) && period(command.years,3) ? command : null;
  if (type==='club-management-end-endorsement' || type==='club-management-product') {
    return shape('subjectId') && token(command.subjectId) ? command : null;
  }
  return null;
}

function owned(career,clubId,week) {
  return new Set([career.opening.athleteId,...career.entities.contracts.filter(row=>
    row.clubId===clubId && row.role==='athlete' && activeAt(row,week)).map(row=>row.athleteId)]);
}

function activeSubject(career,clubId,subjectId,week) {
  const members=owned(career,clubId,week);
  const athletes=new Set(career.entities.athletes.filter(row=>row.status==='active' && members.has(row.id)).map(row=>row.id));
  if (athletes.has(subjectId)) return [subjectId];
  const pair=career.entities.pairs.find(row=>row.id===subjectId && row.status==='active');
  if (pair?.athleteIds.every(id=>athletes.has(id)) && career.roster.some(row=>row.clubId===clubId && row.member.id===subjectId)) return pair.athleteIds;
  return null;
}

// One bounded lookback for the whole club. Identical to the v1 quote: one
// contribution per eligible result; no points from templates or team games.
function clubValues(state,ids,week) {
  const values=new Map();
  for(const row of state.rankings.settlements) {
    if(row.kind!=='individual'||row.at.absoluteWeek<week-103) continue;
    for(const result of row.results) {
      const id=result.entrantId;
      if(!ids.has(id)||!result.validSportingResult||state.rankings.resultRulings.some(
        ruling=>ruling.projectId===row.id && ruling.participantId===result.participantId)) continue;
      const points=(row.admitted?2:1)+(result.title==='champion'?3:result.title==='runner-up'?2:0);
      values.set(id,(values.get(id)??0)+points);
    }
  }
  return values;
}

export function commercialValue(state,subjectId,week=state.clock.absoluteWeek) {
  return clubValues(state,new Set([subjectId]),week).get(subjectId)??0;
}

export function quoteRenewal(state,contract) {
  const athlete=state.development.career.entities.athletes.find(row=>row.id===contract.athleteId);
  const value=commercialValue(state,athlete.id)+summarizeRatings(athlete.ratings)/12;
  const salary=150+Math.min(65,Math.round(value*2));
  return {fee:Math.min(1400,850+Math.round(value*20)),salary};
}

export function quoteRelease(state,contract) {
  return Math.min(3900,4*contract.salaryMinor+Math.ceil(Math.max(0,contract.endsAtWeek-state.clock.absoluteWeek)*contract.salaryMinor/4));
}

export function clubContracts(state) {
  const {career}=state.development;
  const clubId=state.program?.clubId;
  return career.entities.contracts.filter(row=>row.clubId===clubId && row.role==='athlete' && row.status==='active');
}

export function retiredCoachOffers(state) {
  const {program,development:{career}}=state;
  const management=managementOf(state);
  if (!management) return [];
  const hired=new Set(Object.values(management.coaches).map(coach=>coach.athleteId));
  const retired=new Set(career.entities.athletes.filter(row=>row.status==='retired').map(row=>row.id));
  const members=new Set([career.opening.athleteId,...career.entities.contracts.filter(row=>
    row.clubId===program.clubId && row.role==='athlete' && row.status==='ended').map(row=>row.athleteId)]);
  const candidates=(program.legacy?.retired??[]).filter(row=>retired.has(row.athleteId) &&
    members.has(row.athleteId) && !hired.has(row.athleteId));
  if (!candidates.length) return [];
  const stats=new Map(candidates.map(row=>[row.athleteId,{singles:new Set(),doubles:new Set()}]));
  for (const row of state.rankings.settlements) {
    if (row.kind==='team') {
      for (const match of row.matches) {
        if (!match.playedScore || match.tieKind==='result-voided') continue;
        for (const participant of match.participants) for (const id of participant.athleteIds) {
          stats.get(id)?.[isPairCategory(match.category)?'doubles':'singles'].add(match.taskId);
        }
      }
      continue;
    }
    for (const result of row.results) {
      if (state.rankings.resultRulings.some(rule=>rule.projectId===row.id && rule.participantId===result.participantId)) continue;
      const discipline=isPairCategory(row.category)?'doubles':'singles';
      for (const id of result.athleteIds) for (const match of result.matchEvidence) {
        if (match.playedScore) stats.get(id)?.[discipline].add(match.taskId);
      }
    }
  }
  return candidates.flatMap(archive=>{
    const {athleteId,snapshot,retiredAtWeek}=archive;
    const history=(archive.ratingHistory??[]).filter(row=>row.absoluteWeek<retiredAtWeek);
    const weeks=new Set(history.map(row=>row.absoluteWeek)).size;
    const singles=stats.get(athleteId).singles.size,doubles=stats.get(athleteId).doubles.size;
    if (weeks<12 && singles+doubles<6) return [];
    const mean=keys=>history.reduce((total,row)=>total+keys.reduce((sum,key)=>sum+row.ratings[key],0),0)/
      Math.max(1,keys.length*history.length);
    const fitness=mean(['stamina','footwork','explosiveness']);
    const technique=mean(['control','smash','netPlay']);
    const role=doubles>singles?'doubles':singles?'singles':fitness>technique+3?'fitness':'lead';
    if (management.coaches[role]) return [];
    // The professional baseline is tied to the coaching role. Sporting evidence gives a separate specialty bonus.
    const {hire,salary}=COACH_ROLES[role];
    const specialty=role==='doubles'?'双打配合':role==='singles'?'单打实战':role==='fitness'?'体能培养':'球员培养';
    return [{athleteId,name:snapshot.name,role,specialty,hire:hire+80,salary:salary+15,evidence:{retiredAtWeek,weeks,singles,doubles}}];
  });
}

export function managementQuotes(state) {
  const management=managementOf(state);
  if (!management) return {subjects:[],brands:BRANDS};
  const {career}=state.development;
  const ids=[...owned(career,state.program.clubId,state.clock.absoluteWeek),...career.roster.filter(row=>
    row.clubId===state.program.clubId && row.member.kind==='pair').map(row=>row.member.id)];
  const candidates=new Set(ids);
  const values=clubValues(state,candidates,state.clock.absoluteWeek);
  return {subjects:[...candidates].flatMap(id=>{
    const members=activeSubject(career,state.program.clubId,id,state.clock.absoluteWeek);
    if (!members) return [];
    const value=values.get(id)??0;
    const name=members.map(member=>career.entities.athletes.find(row=>row.id===member).name).join(' / ');
    const subjectDeals=management.deals.filter(row=>row.status==='active' && row.subjectId===id);
    const brands=Object.entries(BRANDS).filter(([key,brand])=>value>=brand.required &&
      !subjectDeals.some(row=>row.brand===key) && members.every(member=>{
        const active=management.deals.filter(row=>row.status==='active' && row.until>state.clock.absoluteWeek && row.members.includes(member));
        return active.length<3 && !active.some(row=>BRANDS[row.brand].category===brand.category);
      })).map(([id,brand])=>({id,...brand,quote:brand.weekly+Math.min(420,value*15)}));
    return [{id,members,name,value,brands}];
  }),brands:BRANDS};
}

// Use the same offer and locks for the player-facing controls and the transaction.
export function sponsorQuote(state,subjects=managementQuotes(state).subjects) {
  const value=subjects.reduce((sum,row)=>sum+row.value,0);
  const weekly=OPERATIONS_RATES.sponsor+Math.min(1050,value>=8 ? value*12 : 0);
  const prior=state.program.operations.sponsor;
  return {weekly,canApply:!(prior?.until>state.clock.absoluteWeek && weekly<=prior.weekly)};
}

export function releaseLock(state,athleteId) {
  if (state.development.activity?.plans.some(row=>row.athleteId===athleteId)) return 'training';
  if (lockedWorldTeamAthletes(state).has(athleteId) || state.registration.entries.some(row=>
    row.absoluteWeek>=state.clock.absoluteWeek && ACTIVE_STATUSES.includes(row.status) &&
    row.athleteIds.includes(athleteId))) return 'event';
  return null;
}

export function expiringContracts(state,contracts=clubContracts(state)) {
  const week=state.clock.absoluteWeek;
  const starts=new Set(contracts.map(row=>row.athleteId+':'+row.startsAtWeek));
  return contracts.filter(row=>activeAt(row,week) && row.endsAtWeek-week<=4 &&
    !starts.has(row.athleteId+':'+row.endsAtWeek)).sort((a,b)=>a.endsAtWeek-b.endsAtWeek);
}

export function managementForecast(state,week=state.clock.absoluteWeek) {
  const program=state.program;
  const management=managementOf(state);
  if (!management) return null;
  const {career}=state.development;
  const coachWages=Object.values(management.coaches).reduce((sum,row)=>sum+row.salary,0);
  const maintenance=Object.entries(management.facilities).reduce((sum,[key,level])=>sum+level*FACILITIES[key].weekly,0);
  const commercial=management.deals.filter(row=>row.status==='active' && row.start<=week && week<row.until &&
    activeSubject(career,program.clubId,row.subjectId,week));
  const products=management.products.filter(row=>week<row.until && (row.subjectId===program.clubId ||
    activeSubject(career,program.clubId,row.subjectId,week) || career.entities.athletes.some(athlete=>
      athlete.id===row.subjectId && athlete.status==='retired')));
  const sponsor=program.operations.sponsor;
  const sponsorship=sponsor && sponsor.start<=week && week<sponsor.until ? sponsor.weekly : 0;
  const founderActive=career.entities.athletes.some(row=>row.id===career.opening.athleteId && row.status==='active');
  const athleteWages=clubContracts(state).filter(row=>activeAt(row,week))
    .reduce((sum,row)=>sum+row.salaryMinor,founderActive?OPERATIONS_RATES.founderWage:0);
  return {coachWages,maintenance,commercial,products,sponsorship,athleteWages,
    income:sponsorship+commercial.reduce((sum,row)=>sum+row.weekly,0)+products.reduce((sum,row)=>sum+row.weekly,0),
    expenses:coachWages+maintenance+athleteWages};
}

// Read-only sensitivity check, never a transaction or a prediction of a bailout.
// Starting from available cash keeps travel holds out exactly once. Already paid
// fees are in the balance; only scheduled operations enter the two projections.
export function managementOutlook(state,trainingFee,current) {
  const management=managementOf(state);
  if (!management || management.crisis.ended) return null;
  const {program,development:{career,activity}}=state;
  const start=state.clock.absoluteWeek;
  const until=Math.min(start+4,management.crisis.deadline??Infinity);
  const rows=[];
  const activeIds=new Set(career.entities.athletes.filter(row=>row.status==='active').map(row=>row.id));
  let available=availableCash(program),recovery=available;
  for (let week=start; week<until; week++) {
    const budget=week===start && current ? current : managementForecast(state,week);
    const members=owned(career,program.clubId,week);
    const active=id=>members.has(id) && activeIds.has(id);
    const locked=week===start && Boolean(activity);
    const billable=locked ? activity.plans.filter(row=>active(row.athleteId) && row.plan.intensity!=='rest').length :
      [...members].filter(active).length;
    const training=trainingFee*billable;
    const operating=budget.income-budget.expenses;
    const change=operating-training;
    available+=change;
    recovery+=locked ? change : operating;
    rows.push({week,locked,income:budget.income,sponsor:budget.sponsorship,wages:budget.athleteWages,
      training,change,available,recovery});
  }
  return rows.length ? {rows,firstGap:rows.find(row=>row.available<0)??null} : null;
}

function enoughCash(state,amount,addedWages=0) {
  const budget=managementForecast(state);
  const clubMembers=owned(state.development.career,state.program.clubId,state.clock.absoluteWeek);
  const training=100*(state.development.activity?.plans.filter(row=>clubMembers.has(row.athleteId) && row.plan.intensity!=='rest').length??0);
  return availableCash(state.program)>=amount && availableCash(state.program)-amount+budget.income>=budget.expenses+addedWages+training;
}

function endAthleteTerms(career,contract) {
  const {athleteId,clubId}=contract;
  const pairs=new Set(career.roster.filter(row=>row.clubId===clubId && row.member.kind==='pair').map(row=>row.member.id));
  const endedPairs=career.entities.pairs.filter(row=>pairs.has(row.id) && row.athleteIds.includes(athleteId));
  const removed=new Set([athleteId,...endedPairs.map(row=>row.id)]);
  career.roster=career.roster.filter(row=>row.clubId!==clubId || !removed.has(row.member.id));
  for (const pair of endedPairs) pair.status='disbanded';
  for (const term of career.entities.contracts) if (term.status==='active' && term.athleteId===athleteId && term.clubId===clubId &&
    term.role==='athlete') term.status='ended';
  return [...removed];
}

export function applyManagementCommand(state,request,at) {
  const {program,development}=state;
  if (!program?.operations) return reject('club-operations-required');
  const {command}=request;
  const management=managementOf(state);
  const week=at.absoluteWeek;
  if (command.type==='club-management-enable') {
    if (management) return reject('club-management-existing');
    if (program.phase!=='ready') return reject('club-management-guided');
    return {patch:{program:{...program,operations:{...program.operations,management:initialManagement(at)}}},
      proof:{version:MANAGEMENT_POLICY,at}};
  }
  if (!management) return reject('club-management-required');
  if (management.crisis.ended) return reject('club-career-ended');
  const changes=structuredClone(management);
  let {finance,operations}=program;
  let career;
  const debit=(amount,reason,reference)=>{
    finance=cashDraft(finance);
    return bookCash(finance,-amount,reason,at,reference);
  };
  const {type,contractId,role,facility,subjectId,brand,years}=command;
  let proof;

  if (contractId) {
    const active=clubContracts(state).filter(row=>row.id===contractId && activeAt(row,week))[0];
    if (!active || active.athleteId===development.career.opening.athleteId) return reject('club-contract-not-active');
    career=clubDraft(development.career,type==='club-management-renew'?
      {append:['contracts']}:{edit:['pairs','contracts']});
    if (type==='club-management-renew') {
      if (active.endsAtWeek-week>WEEKS_PER_SEASON || clubContracts(state).some(row=>row.athleteId===active.athleteId &&
        row.startsAtWeek===active.endsAtWeek)) return reject('club-contract-renewal-window');
      const quote=quoteRenewal(state,active);
      if (management.crisis.deadline || !enoughCash(state,quote.fee,quote.salary-active.salaryMinor)) return reject('club-cash-reserve');
      const fresh={...active,id:createEntityId(career.careerId,'contract',career.nextSerial.contract++),
        startsAtWeek:active.endsAtWeek,endsAtWeek:active.endsAtWeek+years*WEEKS_PER_SEASON,salaryMinor:quote.salary};
      career.entities.contracts.push(fresh);
      proof={contract:fresh,replaces:active.id,ledger:debit(quote.fee,'contract-renewal',fresh.id)};
    } else {
      if (program.legacy?.lineage?.some(row=>row.athleteId===active.athleteId)) return reject('club-contract-lineage');
      if (releaseLock(state,active.athleteId)) return reject('club-contract-week-locked');
      const amount=quoteRelease(state,active);
      if (availableCash(program)<amount) return reject('club-cash-reserve');
      const removed=endAthleteTerms(career,active);
      changes.deals=changes.deals.map(row=>row.status==='active' &&
        (row.members.includes(active.athleteId)||removed.includes(row.subjectId)) ? {...row,status:'ended',endedAt:at} : row);
      proof={ended:active.id,athleteId:active.athleteId,removedPairs:removed.slice(1),ledger:debit(amount,'contract-compensation',active.id)};
    }
  } else if (type==='club-management-hire-retired') {
    const offer=retiredCoachOffers(state).find(row=>row.athleteId===command.athleteId);
    if (!offer) return reject('club-retired-coach-unavailable');
    if (management.crisis.deadline || !enoughCash(state,offer.hire,offer.salary)) return reject('club-cash-reserve');
    const previous=state.receipts.findLast(row=>row.command.type==='club-management-dismiss' &&
      row.proof.dismissed?.athleteId===offer.athleteId)?.proof.dismissed;
    const coach={role:offer.role,athleteId:offer.athleteId,name:offer.name,specialty:offer.specialty,
      salary:offer.salary,teachingWeeks:previous?.teachingWeeks??0,evidence:offer.evidence,at,transactionId:request.transactionId};
    changes.coaches[offer.role]=coach;
    proof={coach,ledger:debit(offer.hire,'coach-hire',offer.athleteId)};
  } else if (type==='club-management-hire') {
    const coach=COACH_ROLES[role];
    if (changes.coaches[role]) return reject('club-coach-occupied');
    if (management.crisis.deadline || !enoughCash(state,coach.hire,coach.salary)) return reject('club-cash-reserve');
    changes.coaches[role]={role,salary:coach.salary,at,transactionId:request.transactionId};
    proof={coach:changes.coaches[role],ledger:debit(coach.hire,'coach-hire',role)};
  } else if (type==='club-management-dismiss') {
    if (!changes.coaches[role]) return reject('club-coach-empty');
    proof={dismissed:changes.coaches[role],at};
    delete changes.coaches[role];
  } else if (type==='club-management-upgrade') {
    const config=FACILITIES[facility], level=changes.facilities[facility], price=config.costs[level];
    if (price===undefined) return reject('club-facility-max');
    if (management.crisis.deadline || !enoughCash(state,price,config.weekly)) return reject('club-cash-reserve');
    changes.facilities[facility]++;
    proof={facility,level:level+1,ledger:debit(price,'facility',facility)};
  } else if (type==='club-management-endorse') {
    const quote=managementQuotes(state).subjects.find(row=>row.id===subjectId);
    const offer=quote?.brands.find(row=>row.id===brand);
    if (!offer) return reject('club-endorsement-unavailable');
    const deal={id:request.transactionId,subjectId,members:quote.members,brand,weekly:offer.quote,status:'active',
      start:week,until:week+years*WEEKS_PER_SEASON};
    changes.deals.push(deal);
    proof={endorsement:deal};
  } else if (type==='club-management-end-endorsement') {
    const row=changes.deals.find(deal=>deal.id===subjectId && deal.status==='active' && week<deal.until);
    if (!row) return reject('club-endorsement-unavailable');
    if (availableCash(program)<row.weekly*4) return reject('club-cash-reserve');
    row.status='ended';
    row.endedAt=at;
    proof={endorsement:row,ledger:debit(row.weekly*4,'contract-compensation',row.id)};
  } else if (type==='club-management-product') {
    const isClub=subjectId===program.clubId;
    const known=managementQuotes(state).subjects.find(row=>row.id===subjectId);
    const qualified=isClub ? managementQuotes(state).subjects.some(row=>row.value>=3) : known?.value>=9 && known.members.length===1;
    if (!qualified || changes.products.some(row=>row.subjectId===subjectId && row.until>week)) return reject('club-product-unavailable');
    const fee=isClub?300:550;
    if (management.crisis.deadline || !enoughCash(state,fee)) return reject('club-cash-reserve');
    const product={id:request.transactionId,subjectId,name:isClub?'俱乐部球衣':'签名纪念品',fee,weekly:isClub?36:70,
      start:week,until:week+WEEKS_PER_SEASON};
    changes.products.push(product);
    proof={product,ledger:debit(fee,'licensed-product',product.id)};
  } else if (type==='club-management-sponsor') {
    const {weekly:rate,canApply}=sponsorQuote(state);
    if (!canApply) return reject('club-sponsor-active');
    const sponsor={name:rate>650?'雾岬体育':'青羽运动',start:week,until:week+WEEKS_PER_SEASON,
      weekly:rate,accepted:request.transactionId};
    operations={...operations,sponsor};
    proof={sponsor};
  } else {
    return reject('invalid-command');
  }
  return {patch:{program:{...program,finance,operations:{...operations,management:changes}},
    ...(career?{development:{...development,career}}:{})},proof};
}

export function managementTraining(state) {
  const management=managementOf(state);
  if (!management) return undefined;
  const {career}=state.development;
  const members=owned(career,state.program.clubId,state.clock.absoluteWeek);
  const projects=new Map();
  for (const entry of career.roster.filter(row=>row.clubId===state.program.clubId)) {
    const ids=entry.member.kind==='athlete'?[entry.member.id]:career.entities.pairs.find(pair=>pair.id===entry.member.id)?.athleteIds??[];
    for (const id of ids) {
      if (!projects.has(id)) projects.set(id,new Set());
      projects.get(id).add(entry.member.kind==='athlete'?'singles':'doubles');
    }
  }
  return (athleteId,plan)=>{
    if (!members.has(athleteId)) return null;
    const {facilities,coaches}=management;
    const fitness=plan?.direction==='physical';
    const specialty=fitness?'fitness':coaches.doubles && projects.get(athleteId)?.has('doubles')?'doubles':'singles';
    const facility=FACILITIES[fitness?'gym':'court'].effect[facilities[fitness?'gym':'court']];
    const bonus=role=>coaches[role] ? COACH_ROLES[role].bonus+
      (coaches[role].athleteId ? .01+Math.min(52,coaches[role].teachingWeeks)/5200 : 0) : 0;
    const stimulusBonus=plan && plan.intensity!=='rest'
      ? Math.min(.19,facility+bonus('lead')+
        (fitness || projects.get(athleteId)?.has(specialty) ? bonus(specialty) : 0))
      : 0;
    return {stimulusBonus,recoveryBonus:FACILITIES.rehab.effect[facilities.rehab]};
  };
}

// Invoked in the same confirmed week transaction as existing wages and training fees.
export function closeManagementWeek(state,nextCareer,account,{training,wages,stamp,week}) {
  const original=managementOf(state);
  if (!original) return null;
  const next={...original,crisis:{...original.crisis},coaches:structuredClone(original.coaches)};
  const quote=managementForecast(state,week), ledger=[];
  for (const deal of quote.commercial) ledger.push(bookCash(account,deal.weekly,'endorsement',stamp,deal.id));
  for (const product of quote.products) ledger.push(bookCash(account,product.weekly,'merchandise',stamp,product.id));
  const required=training+wages+quote.coachWages+quote.maintenance;
  const crisis=next.crisis;
  if (account.balanceMinor<required && !crisis.deadline) {
    crisis.count++;
    if (crisis.count===1) {
      crisis.aid=Math.min(4200,Math.max(0,required-account.balanceMinor+Math.min(2100,required*3)));
      ledger.push(bookCash(account,crisis.aid,'crisis-aid',stamp,state.careerId));
      // The one-time bailout can be insufficient for an unusually large club.
      if (account.balanceMinor<required) crisis.count++;
    }
    if (crisis.count===2) crisis.deadline=week+4;
    if (crisis.count>=3) crisis.ended={week,reason:'third-shortfall',balance:account.balanceMinor-required};
  }
  if (quote.coachWages) ledger.push(bookCash(account,-quote.coachWages,'coach-wages',stamp));
  if (training>0) for (const coach of Object.values(next.coaches)) {
    if (coach.athleteId && coach.teachingWeeks<52) coach.teachingWeeks++;
  }
  if (quote.maintenance) ledger.push(bookCash(account,-quote.maintenance,'facility-maintenance',stamp));
  const nextWeek=week+1;
  const candidate={...state,development:{...state.development,career:nextCareer}};
  next.deals=next.deals.map(deal=>deal.status==='active' && (deal.until<=nextWeek ||
    !activeSubject(nextCareer,state.program.clubId,deal.subjectId,nextWeek)) ? {...deal,status:'ended',endedAt:stamp} : deal);
  if (crisis.deadline) {
    const upcoming=managementForecast(candidate,nextWeek);
    const post=account.balanceMinor-training-wages;
    const held=state.program.operations.trips.filter(row=>row.week>week).reduce((sum,row)=>sum+row.held,0);
    if (post>=0 && post-held+upcoming.income>=upcoming.expenses) crisis.deadline=null;
    else if (nextWeek>=crisis.deadline) crisis.ended={week,reason:'missed-recovery-deadline',balance:post};
  }
  return {management:next,ledger};
}

export function teamPrize(state,settlement) {
  if (!managementOf(state) || settlement?.kind!=='team') return null;
  const title=settlement.titles.find(row=>row.representative.kind==='club' && row.representative.id===state.program.clubId);
  const earned=title && settlement.matches.some(row=>row.tieKind==='confirmed' &&
    row.participants.some(entry=>entry.athleteIds.some(id=>title.athleteIds.includes(id))));
  return earned ? {prize:title.title==='champion'?3500:1700,source:settlement.id} : null;
}

export function personalPrizeHistory(state,athleteId) {
  const editions=new Map(state.registration.editions.map(edition=>[edition.id,edition]));
  const trialAmounts={local:300,regional:500,national:1000,'future-series':1300,'international-series':1800,'international-challenge':2300};
  return state.rankings.settlements.filter(row=>row.kind==='individual').flatMap(row=>row.results.flatMap(result=>{
    if (!result.athleteIds.includes(athleteId) || !result.title || !result.validSportingResult ||
      !result.matchEvidence.some(match=>match.playedScore) ||
      state.rankings.resultRulings.some(ruling=>ruling.projectId===row.id && ruling.participantId===result.participantId)) return [];
    const event=editions.get(row.editionId);
    if (!event) return [];
    const prize=trialAmounts[event.level]??3500;
    return [{resultId:row.id,week:row.at.absoluteWeek,name:event.name,title:result.title,
      amount:Math.floor(prize*(result.title==='champion'?1:.55)/result.athleteIds.length),currency:'TST'}];
  }));
}
