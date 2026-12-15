import {clubDraft,cashDraft} from './club-drafts.js';
import { createEntityId } from '../core/identity.js';
import { MAX_ROSTER_PER_CATEGORY } from '../core/roster.js';
import { ageWeeksAt,isContractWeek } from '../core/time.js';
import { exact } from '../core/transaction-data.js';
import { createCondition,normalizeTrainingPlan } from '../training/conditioning.js';
import { createHealth } from '../training/injury.js';
import { createDevelopmentState } from '../core/development.js';
import { openDevelopmentWeek,validateDevelopmentSnapshot } from '../training/development-week.js';
import { aiTraining } from '../world/policy.js';
import { createFriend,practiceRally } from './prologue.js';
import { PATTERNS } from '../watch/pixel-identity.js';
import { TACTIC_TEMPLATES } from '../match/tactics.js';
import { applyRecruitment,expireRecruitment,RECRUITMENT_PROFILE,setupRecruitment,terminateCandidates } from './recruitment.js';
import { availableCash,bookCash,OPERATIONS_PROFILE,OPERATIONS_RATES,setupOperations } from './operations.js';
import { closeManagementWeek,initialManagement,managementEnded,managementOf } from './management.js';

export const M7_PROFILE='m7-career-preview-v1';
export const M7_MODES=Object.freeze(['guided','direct-club']);
export const M7_ECONOMY=Object.freeze({id:'m7-economy-pilot-v1',currency:'TST',capital:20000,training:100,fee:1500,wage:150});
const crests=['wave','eagle','tiger','wolf','phoenix','dragon','thunder','crown'].map(id=>'crest.'+id);
const reject=code=>({status:'rejected',code});
const shortName=value=>typeof value==='string' && value.trim().length>0 && value.trim().length<=28;
const color=value=>typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value);

export function initialClubProgram(career,mode) {
  return {version:M7_PROFILE,economy:M7_ECONOMY.id,mode,phase:mode==='guided'?'intro':'foundation',
    friend:mode==='guided'?createFriend(career):null,training:null,rallies:[],permit:mode==='direct-club'?{source:'direct-club'}:null,
    clubId:null,wardrobe:null,recruitment:null,finance:null,signatures:[]};
}

export function controlledAthletes(state,context) {
  if (!state.program?.clubId) return context.managedAthleteIds;
  const {athletes,contracts}=state.development.career.entities;
  const managed=context.managedAthleteIds.filter(id=>athletes.some(row=>row.id===id&&row.status==='active'));
  return [...managed,...contracts.filter(row=>
    row.clubId===state.program.clubId && row.role==='athlete' && row.status==='active' &&
    isContractWeek(state.clock.absoluteWeek,row.startsAtWeek,row.endsAtWeek)).map(row=>row.athleteId)];
}

export function cleanProgramCommand(command) {
  try {
    if (command.type==='m7-training' && exact(command,['type','plan'])) return {type:command.type,plan:normalizeTrainingPlan(command.plan)};
    if (command.type==='m7-practice' && exact(command,['type','template']) && Object.hasOwn(TACTIC_TEMPLATES,command.template)) return command;
    if (command.type==='m7-found' && exact(command,['type','name','crest','pattern','primary','secondary']) &&
        shortName(command.name) && crests.includes(command.crest) &&
        PATTERNS.includes(command.pattern) && color(command.primary) && color(command.secondary)) {
      return { ...command,name:command.name.trim() };
    }
    if (command.type==='m7-sign' && exact(command,['type','candidateId','years','assignment']) &&
        typeof command.candidateId==='string' && Number.isInteger(command.years) && command.years>=1 && command.years<=5 &&
        [null,'MS','WS'].includes(command.assignment)) return command;
  } catch { return null; }
  return null;
}

export function permitsWorldCommand(state,command) {
  if (managementEnded(state)) return false;
  if (!state.program || ['ready','registration-next'].includes(state.program.phase)) return true;
  if (state.program.phase==='training-next') return !state.program.operations || ['team-training','training-plan'].includes(command.type);
  if (state.program.phase==='recruitment-next') return !state.program.recruitment?.version;
  if (state.program.phase!=='training') return false;
  return command.type==='world-field'?command.includePlayer===false:
    ['ranking','publish-draw','match','resolve-project','advance-week'].includes(command.type);
}

const allocate=(career,kind)=>createEntityId(career.careerId,kind,career.nextSerial[kind]++);
const book=bookCash;

function found(state,request,at,context) {
  const { program }=state;
  if (!program.permit || program.clubId || program.phase!=='foundation') return reject('m7-permit-unavailable');
  const career=clubDraft(state.development.career,{append:['clubs'],roster:true});
  const founder=career.entities.athletes.find(row=>row.id===career.opening.athleteId);
  const clubId=allocate(career,'club');
  const { name,crest,pattern,primary,secondary }=request.command;
  career.entities.clubs.push({id:clubId,name,associationId:founder.associationId});
  career.roster.push({clubId,category:founder.sex==='male'?'MS':'WS',member:{kind:'athlete',id:founder.id}});
  const account={clubId,currency:M7_ECONOMY.currency,balanceMinor:0,entries:[]};
  const ledgerId=book(account,M7_ECONOMY.capital,'capital',at);
  const grant={id:state.careerId+':first-club-tickets',quantity:10,transactionId:request.transactionId,
    at,spendable:false};
  const recruitment={grant,balance:grant.quantity,guarantee:{rarity:'SSR',oppositeTo:founder.sex,friendId:program.friend?.id??null,
    status:'reserved-for-r-m1'}};
  const permit={...program.permit,usedBy:request.transactionId};
  const next={...program,permit,clubId,wardrobe:{crest,pattern,primary,secondary},finance:account,
    ...(context.operationsProfile===OPERATIONS_PROFILE ? { operations:{...setupOperations(program),
      ...(context.fullGame===true?{management:initialManagement(at)}:{})} } : {}),
    recruitment:context.recruitmentProfile===RECRUITMENT_PROFILE ? setupRecruitment(recruitment,career) : recruitment,
    phase:program.mode==='guided'?'recruitment-next':'ready'};
  const development={...state.development,career};
  validateDevelopmentSnapshot(development,{verifyTaskReplay:false});
  return {patch:{program:next,development},proof:{permit,clubId,ledgerId,capital:M7_ECONOMY.capital,grant}};
}

function sign(state,request,at,candidate) {
  const { program }=state;
  const { candidateId,years,assignment }=request.command;
  if (!candidate || !program.clubId || program.signatures.some(row=>row.candidateId===candidateId) ||
      state.development.activity || at.absoluteWeek<candidate.availableWeek || at.absoluteWeek>=candidate.availableWeek+4) {
    return reject('m7-candidate-unavailable');
  }
  const career=clubDraft(state.development.career,{append:['athletes','contracts'],roster:true});
  const club=career.entities.clubs.find(row=>row.id===program.clubId);
  const account=cashDraft(program.finance);
  const age=Math.floor(ageWeeksAt(candidate.athlete.bornAtWeek,at.absoluteWeek)/52);
  if (age!==18 || candidate.athlete.associationId!==club.associationId || availableCash(program)<M7_ECONOMY.fee+M7_ECONOMY.wage) return reject('m7-invalid-signing');
  const athlete={...structuredClone(candidate.athlete),id:allocate(career,'athlete'),status:'active'};
  const contract={id:allocate(career,'contract'),athleteId:athlete.id,clubId:club.id,role:'athlete',status:'active',
    startsAtWeek:at.absoluteWeek,endsAtWeek:at.absoluteWeek+years*52,currency:account.currency,salaryMinor:M7_ECONOMY.wage};
  const category=athlete.sex==='male'?'MS':'WS';
  if (assignment!==null && (assignment!==category ||
      career.roster.filter(row=>row.clubId===club.id && row.category===assignment).length>=MAX_ROSTER_PER_CATEGORY)) {
    return reject('m7-invalid-assignment');
  }
  career.entities.athletes.push(athlete);
  career.entities.contracts.push(contract);
  if (assignment!==null) career.roster.push({clubId:club.id,category:assignment,member:{kind:'athlete',id:athlete.id}});
  const ledgerId=book(account,-M7_ECONOMY.fee,'recruitment',at);
  const old=state.development;
  const tracked={athleteId:athlete.id,condition:createCondition(),development:createDevelopmentState(athlete.id,at.absoluteWeek),
    health:createHealth(athlete.id,at.absoluteWeek)};
  const change=old.populationChange?.week===at.absoluteWeek?old.populationChange:{week:at.absoluteWeek,retired:[],entered:[]};
  const development={...old,career,development:{...old.development,athletes:[...old.development.athletes,tracked]
    .sort((a,b)=>a.athleteId<b.athleteId?-1:1)},
    ...(old.development.receipts.length?{populationChange:{...change,entered:[...change.entered,athlete.id]}}:{})};
  validateDevelopmentSnapshot(development,{verifyTaskReplay:false});
  const proof={candidateId,athleteId:athlete.id,contractId:contract.id,ledgerId,assignment};
  return {patch:{development,program:{...program,finance:account,signatures:[...program.signatures,proof]}},proof};
}

export function applyProgramCommand(state,request,at,context,capture) {
  if (!state.program || context.openingProfile!==M7_PROFILE) return reject('m7-opening-required');
  if (managementEnded(state)) return reject('club-career-ended');
  const { program,development }=state;
  const { type,plan,template }=request.command;
  if (type==='m7-found') return found(state,request,at,context);
  if (type==='m7-sign') {
    // Only the original rehearsal protocol can replay fixture authorizations.
    if (program.recruitment?.version || context.recruitmentProfile) return reject('r-candidate-required');
    return sign(state,request,at,context.m7AuthorizedCandidates?.find(row=>row.id===request.command.candidateId));
  }
  if (type==='r-sign') {
    const recruitment=program.recruitment;
    if (!recruitment?.version || recruitment.batch) return reject('r-close-results-before-signing');
    const candidate=recruitment.candidates.find(row=>row.id===request.command.candidateId && at.absoluteWeek<row.expiresAtWeek);
    const result=sign(state,request,at,candidate);
    if (result.status==='rejected') return result;
    const ended=terminateCandidates(recruitment,[candidate.id],'signed');
    const source={batchId:candidate.batchId,rarity:candidate.rarity,storyId:candidate.storyId,visualDNA:candidate.visualDNA};
    const proof={...result.proof,source};
    return {patch:{...result.patch,program:{...result.patch.program,recruitment:ended.recruitment,
      signatures:[...program.signatures,proof]}},proof};
  }
  if (type.startsWith('r-')) {
    const result=applyRecruitment(program,request,development.career,at);
    return result.status==='rejected' ? result : {patch:{program:result.program},proof:result.proof};
  }
  if (type==='m7-training') {
    if (program.phase!=='intro' || plan.intensity==='rest') return reject('m7-training-required');
    const plans=[{athleteId:development.career.opening.athleteId,plan},...aiTraining(state,context)];
    return {patch:{development:openDevelopmentWeek(development,{plans}),program:{...program,phase:'training'}},
      proof:{ plans,week:state.clock.absoluteWeek }};
  }
  if (program.phase!=='challenge') return reject('m7-practice-unavailable');
  const rally=practiceRally(state,template,{capture});
  if (rally.proof.winner!==0) return reject('m7-practice-service');
  const rallies=[...program.rallies,rally.proof];
  const complete=rallies.length===2;
  return {patch:{program:{...program,rallies,phase:complete?'foundation':'challenge',
    permit:complete?{source:'guided-practice',at,transactionId:request.transactionId}:null}},proof:rally.proof,clip:rally.clip};
}

export function clubWeekClose(state,next) {
  if (!state.program || next.status==='rejected') return next;
  const receipt=next.patch.development.development.receipts.at(-1);
  if (state.program.phase==='training') {
    const founder=state.development.career.opening.athleteId;
    const effect=receipt.effects.find(row=>row.athleteId===founder);
    return {...next,patch:{...next.patch,program:{...state.program,phase:'challenge',
      training:{week:receipt.absoluteWeek,transactionId:receipt.transactionId,changes:effect.changes}}}};
  }
  if (!state.program.clubId) return next;
  const members=new Set(controlledAthletes(state,{managedAthleteIds:[state.development.career.opening.athleteId]}));
  const career=next.patch.development.career;
  const account=cashDraft(state.program.finance);
  const training=receipt.effects.filter(row=>members.has(row.athleteId) && row.plan?.intensity && row.plan.intensity!=='rest').length*M7_ECONOMY.training;
  const wageSource=state.program.operations ? state.development.career : career;
  const management=managementOf(state);
  const wages=wageSource.entities.contracts.filter(row=>row.clubId===account.clubId && row.status==='active' && members.has(row.athleteId))
    .filter(row=>!management || isContractWeek(receipt.absoluteWeek,row.startsAtWeek,row.endsAtWeek))
    .reduce((value,row)=>value+row.salaryMinor,0);
  const ledger=[];
  const stamp=career.settlement.receipts.findLast(row=>row.transactionId===receipt.transactionId).at;
  let operations=state.program.operations;
  let wagesWithFounder=wages;
  let managementProof;
  if (operations) {
    const sponsor=operations.sponsor;
    const income=sponsor && sponsor.start<=receipt.absoluteWeek && receipt.absoluteWeek<sponsor.until ? sponsor.weekly : 0;
    if (members.has(state.development.career.opening.athleteId)) wagesWithFounder+=OPERATIONS_RATES.founderWage;
    if (!management && account.balanceMinor+income<training+wagesWithFounder) {
      return reject('club-operating-shortfall');
    }
    if (income) ledger.push(book(account,income,'sponsor',stamp,sponsor.accepted));
    if (management) {
      const settled=closeManagementWeek(state,career,account,{training,wages:wagesWithFounder,stamp,week:receipt.absoluteWeek});
      managementProof={crisis:settled.management.crisis,ledger:settled.ledger};
      ledger.push(...settled.ledger);
      operations={...operations,management:settled.management};
    }
    operations={...operations,trips:operations.trips.map(row=>row.week<=receipt.absoluteWeek && row.held ?
      {...row,released:row.held,held:0,reserved:[]} : row)};
  }
  if (training) ledger.push(book(account,-training,'training',stamp));
  if (wagesWithFounder) ledger.push(book(account,-wagesWithFounder,'wages',stamp));
  const {recruitment,proof}=expireRecruitment(state.program.recruitment,career.clock.absoluteWeek);
  return {...next,patch:{...next.patch,program:{...state.program,finance:account,recruitment,...(operations ? {operations} : {})}},
    proof:{...next.proof,ledger,...(proof ? {recruitmentExpiry:proof} : {}),...(managementProof?{management:managementProof}:{})}};
}
