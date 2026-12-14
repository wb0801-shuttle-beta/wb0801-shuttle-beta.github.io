// Structural predicate only: it cannot authorize any operation. The store
// loads each argument using its own authenticated same-slot chain, never from
// a portable file, caller-supplied digest or a preview's editable state.
import {isPairCategory,readEntitySerial} from '../core/identity.js';
import {matchTaskId} from '../core/transaction-data.js';
import {digestJSON} from './encoding.js';
import {MATCH_STATE_VERSION,matchParameters} from '../match/engine.js';
import {DOUBLES_RULESET_ID, LAWS} from '../match/rules.js';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const trainingType=t=>t==='team-training'||t==='training-plan';
export function sameDomain(current,h) {
  return current.sourceId==='full-game-preview-v1'&&current.runtime?.runtimeId==='m54-exact-js-v1'&&
    current.rulesetId==='qa-m22-rules'&&current.parametersId==='qa-m22-world'&&
    current.admissionEpoch===current.epoch&&h.method==='suffix'&&
    ['version','encoding','ledgerVersion','schemaVersion','careerId','worldId','worldSnapshotId','sourceId','sourceRoot',
     'rulesetId','parametersId','epoch','admissionEpoch','origin'].every(k=>current[k]===h[k])&&same(current.runtime,h.runtime);
}
export async function validatedBoundary({current,before,head,section,confirmation:c}) {
  const {id,header:h}=head.anchor,p=before.header,row=section.rows[0];
  return Boolean(c && !head.replay && sameDomain(current,h) && sameDomain(current,p) &&
    c.origin==='native-transaction'&&c.epoch===h.epoch&&c.sourceRoot===h.sourceRoot&&
    c.requestId===head.requestId&&section.requestId===head.requestId&&c.segment===head.segment&&
    c.parent===before.id&&section.from===before.id&&h.previous===before.id&&section.to===id&&c.head===id&&
    c.refs.length===1&&section.rows.length===1&&trainingType(row.command.type)&&
    c.through===h.sequence&&section.start===h.sequence&&section.end===h.sequence&&
    c.refs[0].sequence===h.sequence&&h.sequence===p.sequence+1&&h.sequence<=current.sequence&&
    c.refs[0].transactionId===row.transactionId&&c.refs[0].parentRevision===p.revision&&row.parentRevision===p.revision&&
    h.parentRevision===p.revision&&c.refs[0].revision===h.revision&&row.revision===h.revision&&c.revision===h.revision&&
    h.receiptChain===await digestJSON('receipt',[p.receiptChain,h.sequence,row]));
}

// For a terminal game completed strictly before the authenticated training,
// all commands must belong to the closed match week. M1 forbids writing to
// such games in any later week. Recheck present-day bindings independently.
export function priorTerminal(snapshot,id,rows,frontier) {
  const load=snapshot.loads[id],start=load?.origin?.state,end=load?.checkpoint?.state,summary=load?.summary;
  if(!start||!end||end.phase!=='finished'||!summary||summary.disposition==='interrupted'||
     !Number.isSafeInteger(start.absoluteWeek)||start.absoluteWeek>=frontier)return false;
  const pair=isPairCategory(start.category),laws=pair?DOUBLES_RULESET_ID:LAWS.id;
  const params=matchParameters(pair,start.ageModel);
  const game=snapshot.career.entities.matches.find(m=>m.id===id),last=rows.at(-1);
  const {careerId,settlement}=snapshot.career;
  // Only doubles store careerId natively. The singles contract encodes
  // ownership into every entity ID (M4) and the settled seed context.
  if(readEntitySerial(careerId,'match',id)===null||start.taskId!==matchTaskId(id))return false;
  for(const {state,prefix} of [load.origin,load.checkpoint]){
    if((pair ? state.careerId!==careerId : Object.hasOwn(state,'careerId'))||
      Boolean(state.plans)!==pair||!same(state.seedContext,settlement.seedContext)||
      prefix.players.length!==(pair?4:2)||prefix.players.some(p=>
        readEntitySerial(careerId,'athlete',p.athleteId)===null||
        readEntitySerial(careerId,'entry',p.entryId)===null))return false;
  }
  return Boolean(start.version===MATCH_STATE_VERSION&&end.version===MATCH_STATE_VERSION&&
    [start,end,summary].every(s=>s.category===game?.category&&s.absoluteWeek===start.absoluteWeek&&s.matchId===id&&s.taskId===start.taskId&&
      s.parametersId===params&&s.rulesetId===laws)&&
    game?.status==='completed'&&game.at?.absoluteWeek===start.absoluteWeek&&
    last?.command?.type==='complete-match'&&same(last.command.result,game.result)&&same(summary.result,game.result)&&
    rows.every(r=>r.at?.absoluteWeek===start.absoluteWeek&&r.command.matchId===id));
}
