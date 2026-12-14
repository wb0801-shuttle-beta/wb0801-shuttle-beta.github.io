import { ATTRIBUTE_KEYS } from '../core/attributes.js';
import { readClubRoster } from '../core/roster.js';
import { createPhysique } from '../core/physique.js';
import { createRandomCursor, deriveRecruitmentStream, RNG_ALGORITHM } from '../core/random.js';
import { ageWeeksAt,WEEKS_PER_SEASON } from '../core/time.js';
import { exact } from '../core/transaction-data.js';
import { resolveVisualDNA } from '../watch/pixel-identity.js';

import {createNamePicker, RECRUIT_NAME_POLICY} from './recruit-names.js';
export {RECRUIT_NAME_POLICY};

export const RECRUITMENT_PROFILE = 'rm1-athletics-preview-v1';
export const RECRUITMENT_RULES = 'rm1-recruitment-v1';
export const POOLS = Object.freeze(['random', 'male', 'female']);
export const RARITIES = Object.freeze(['R', 'SR', 'SSR', 'UR']);
export const POTENTIAL = Object.freeze([[55,75], [68,87], [80,95], [90,100]].map(Object.freeze));
const names = {
  MYS:[['陈','林','李','黄','吴','刘'],['宇杰','俊彦','凯文','奕辰','俊浩','子铭'],['佳宁','心怡','欣妍','佩雯','子琪','思恩']],
  CHN:[['周','宋','苏','韩','李','陆'],['明远','宇泽','昊阳','子恒','正轩','晨帆'],['依然','馨月','思颖','雨桐','语柔','可欣']],
  SGP:[['陈','王','郑','林','梁','张'],['俊熙','明哲','杰文','天浩','瑞文','志扬'],['佩莹','丽萱','婉婷','若琳','雪琪','晓雯']],
  VCT:[['James','Charles','Lewis','John','Williams','Thomas'],['Noah','Jayden','Isaac','Ethan','Aaron','Malik'],['Chloe','Amaya','Layla','Maya','Naomi','Kendra']],
};
const reject = code => ({status:'rejected',code});
const textId = value => typeof value==='string' && value.length>0 && value.length<180;
const nonemptyUnique = items => Array.isArray(items) && items.length>0 && items.every(textId) && new Set(items).size===items.length;

export function cleanRecruitmentCommand(command) {
  switch (command.type) {
    case 'r-activate':
    case 'r-finish-intro':
      return exact(command,['type']) ? command : null;
    case 'r-draw':
      return (exact(command,['type','pool','count','special']) ||
        exact(command,['type','pool','count','special','namePolicy']) && command.namePolicy===RECRUIT_NAME_POLICY) &&
        POOLS.includes(command.pool) &&
        [1,10].includes(command.count) && typeof command.special==='boolean' &&
        (!command.special || command.pool==='random' && command.count===10) ? command : null;
    case 'r-discard':
      return exact(command,['type','ids']) && nonemptyUnique(command.ids) ? command : null;
    case 'r-close-batch':
    case 'r-reveal-batch':
      return exact(command,['type','batchId']) && textId(command.batchId) ? command : null;
    case 'r-sign':
      return exact(command,['type','candidateId','years','assignment']) && textId(command.candidateId) &&
        Number.isInteger(command.years) && command.years>=1 && command.years<=5 &&
        [null,'MS','WS'].includes(command.assignment) ? command : null;
    default:
      return null;
  }
}

export function canOpenLegacyRecruitment(program, week) {
  if (program.mode==='direct-club') return true;
  const age=ageWeeksAt(program.friend.bornAtWeek,week);
  return age>=18*WEEKS_PER_SEASON && age+3<19*WEEKS_PER_SEASON;
}

export function setupRecruitment(previous, career) {
  const seed=career.settlement.seedContext;
  return { ...previous, version:RECRUITMENT_RULES, cursor:deriveRecruitmentStream(seed,'rarity'),
    total:0, counts:[0,0,0,0], pity:[0,0,0], discardTotal:0, discardRemainder:0, candidates:[], batch:null };
}

// Indexes are shared across pools and use actual final rarity, including the fixed SSR.
export function takeRarity(pity, sample, fixed = false) {
  if (fixed && pity[2]>=49) throw new RangeError('fixed SSR would consume the UR guarantee');
  const base=sample<60 ? 0 : sample<90 ? 1 : sample<99 ? 2 : 3;
  const guaranteed=pity[2]>=49 ? 3 : pity[1]>=29 ? 2 : pity[0]>=9 ? 1 : 0;
  const index=fixed ? 2 : Math.max(base,guaranteed);
  return { index, pity:pity.map((count,i)=>index>=i+1 ? 0 : count+1) };
}

export function recruitSpecialties(ratings, sex) {
  const net=ratings.netPlay+ratings.drive+ratings.returnServe;
  const court=ratings.footwork+ratings.stamina+ratings.defense;
  const primary=net>=court ? (sex==='male'?'MD':'WD') : (sex==='male'?'MS':'WS');
  const mixed=ratings.shotAwareness+ratings.adaptability>=ratings.footwork+ratings.smash;
  return mixed ? [primary,'XD'] : [primary];
}

function recruitAthlete(career, serial, index, pool, fixedSex, week) {
  const founder=career.entities.athletes.find(row=>row.id===career.opening.athleteId);
  const { seedContext:seed }=career.settlement;
  const profile=createRandomCursor(RNG_ALGORITHM,deriveRecruitmentStream(seed,'profile:'+serial));
  const potentials=createRandomCursor(RNG_ALGORITHM,deriveRecruitmentStream(seed,'talent:'+serial));
  const randomSex=profile.integer(0,1)===0 ? 'male' : 'female';
  const sex=fixedSex ?? (pool==='random' ? randomSex : pool);
  const code=career.entities.associations.find(row=>row.id===founder.associationId).code;
  const [family,male,female]=names[code];
  const given=sex==='male' ? male : female;
  const familyName=family[profile.integer(0,family.length-1)], givenName=given[profile.integer(0,given.length-1)];
  const bornAtWeek=week-18*WEEKS_PER_SEASON;
  const hand=profile.integer(0,8)===0 ? 'left' : 'right';
  const physique=createPhysique({sex,bornAtWeek,adultTargetHeightMm:profile.integer(1650,1850)},week);
  const ratings=Object.fromEntries(ATTRIBUTE_KEYS.map(key=>[key,profile.integer(45,55)]));
  const talent=Object.fromEntries(Object.keys(founder.talent).map(key=>[key,potentials.integer(...POTENTIAL[index])]));
  return {name:code==='VCT' ? givenName+' '+familyName : familyName+givenName, sex, hand, bornAtWeek,
    associationId:founder.associationId, status:'active', physique, ratings, talent, specialties:recruitSpecialties(ratings,sex),
    appearance:{seed:deriveRecruitmentStream(seed,'portrait:'+serial).state,revision:1} };
}

function draw(program, command, request, career, at) {
  const state=program.recruitment;
  if (state.batch) return reject('r-batch-open');
  if (program.phase==='recruitment-next' && !command.special) return reject('r-guided-draw-required');
  if (command.special && program.mode==='guided' && !canOpenLegacyRecruitment(program,at.absoluteWeek)) return reject('r-legacy-guidance-age');
  if (command.special && state.guarantee.status!=='reserved-for-r-m1') return reject('r-guarantee-used');
  if (state.balance<command.count) return reject('r-insufficient-tickets');
  const fixedIndex=command.special ? Number(state.pity[2]>=49) : -1;
  const counts=state.counts.slice();
  const cursor=createRandomCursor(RNG_ALGORITHM,state.cursor);
  const batchId=career.careerId+':recruitment:'+String(state.total+1);
  // Unmarked requests (including saved E50 draws and pending retries) retain
  // exactly the old name table, receipt shape and profile stream positions.
  const pick=Object.hasOwn(command,'namePolicy') && command.namePolicy===RECRUIT_NAME_POLICY
    ? createNamePicker(career,state.candidates,program.mode==='guided'?program.friend.name:null) : null;
  let pity=state.pity;
  const cards=Array.from({length:command.count},(_,i)=>{
    const serial=state.total+i+1;
    const fixed=i===fixedIndex;
    const result=takeRarity(pity,fixed ? 0 : cursor.integer(0,99),fixed);
    pity=result.pity;
    counts[result.index]++;
    const friend=fixed && program.mode==='guided' ? program.friend : null;
    let athlete;
    if (friend) {
      const {id,age,rarity,...original}=friend;
      athlete=original;
    } else {
      athlete=recruitAthlete(career,serial,result.index,command.pool,fixed ? (state.guarantee.oppositeTo==='male'?'female':'male') : null,at.absoluteWeek);
      if(pick) athlete.name=pick(serial,athlete.sex);
    }
    return {id:career.careerId+':prospect:'+serial, batchId, rarity:RARITIES[result.index],
      storyId:friend?.id??null, availableWeek:at.absoluteWeek, expiresAtWeek:at.absoluteWeek+4,
      athlete, visualDNA:resolveVisualDNA(athlete)};
  });
  const slots=cards.map(({id,rarity})=>({id,rarity,status:'pending'}));
  const batch={id:batchId,transactionId:request.transactionId,pool:command.pool,special:command.special,at,slots};
  const guarantee=command.special ? {...state.guarantee,status:'used',batchId} : state.guarantee;
  const recruitment={...state,total:state.total+cards.length, balance:state.balance-cards.length,
    counts,pity,cursor:cursor.snapshot(),guarantee,batch,candidates:[...state.candidates,...cards]};
  return {program:{...program,recruitment},proof:{rules:state.version,batchId,slots,pity,cursor:recruitment.cursor,
    cost:cards.length,guaranteedCard:cards[fixedIndex]?.id??null}};
}

export function terminateCandidates(state, ids, outcome) {
  const ended=new Set(ids);
  const willCredit=outcome!=='signed';
  const count=willCredit ? ended.size : 0;
  const total=state.discardTotal+count;
  const rebates=Math.floor((state.discardRemainder+count)/10);
  const recruitment={...state, candidates:state.candidates.filter(row=>!ended.has(row.id)),
    batch:state.batch ? {...state.batch,slots:state.batch.slots.map(row=>ended.has(row.id) ? {...row,status:outcome} : row)} : null,
    balance:state.balance+rebates, discardTotal:total,discardRemainder:total%10};
  const thresholds=Array.from({length:rebates},(_,i)=>(Math.floor(state.discardTotal/10)+i+1)*10);
  return {recruitment,proof:{ids:[...ended],outcome,rebate:rebates,thresholds}};
}

export function applyRecruitment(program, request, career, at) {
  const {command}=request;
  const state=program.recruitment;
  if (command.type==='r-activate') {
    if (!program.clubId || !state || state.version || program.signatures.length) return reject('r-activation-unavailable');
    if (!canOpenLegacyRecruitment(program,at.absoluteWeek)) return reject('r-legacy-guidance-age');
    return {program:{...program,recruitment:setupRecruitment(state,career)},
      proof:{rules:RECRUITMENT_RULES,grantId:state.grant.id,balance:state.balance}};
  }
  if (!program.clubId || state?.version!==RECRUITMENT_RULES) return reject('r-activation-required');
  if (command.type==='r-draw') {
    if (program.phase==='candidate-review') return reject('r-finish-guidance-first');
    return draw(program,command,request,career,at);
  }
  if (command.type==='r-close-batch' || command.type==='r-reveal-batch') {
    if (state.batch?.id!==command.batchId) return reject('r-no-result-batch');
    const proof={batchId:command.batchId};
    if (command.type==='r-reveal-batch') proof.presentation='ux-rec01-reveal-v1';
    return {program:{...program,phase:program.phase==='recruitment-next' ? 'candidate-review' : program.phase,
      recruitment:{...state,batch:null}},proof};
  }
  if (command.type==='r-finish-intro') {
    if (program.phase!=='candidate-review') return reject('r-no-intro-to-finish');
    return {program:{...program,phase:'training-next'},proof:{step:'T06',batchId:state.guarantee.batchId}};
  }
  if (command.type==='r-discard') {
    const targets=new Set(command.ids);
    const pending=state.candidates.filter(row=>targets.has(row.id) && at.absoluteWeek<row.expiresAtWeek).map(row=>row.id);
    if (!pending.length) return reject('r-no-pending-candidate');
    const {recruitment,proof}=terminateCandidates(state,pending,'discarded');
    return {program:{...program,recruitment},proof};
  }
  return reject('invalid-command');
}

export function expireRecruitment(recruitment, week) {
  const ids=recruitment?.candidates?.filter(row=>row.expiresAtWeek<=week).map(row=>row.id);
  return ids?.length ? terminateCandidates(recruitment, ids, 'expired') : {recruitment,proof:null};
}

export function rosterGaps(career,clubId) {
  return readClubRoster(career,clubId).categories;
}
