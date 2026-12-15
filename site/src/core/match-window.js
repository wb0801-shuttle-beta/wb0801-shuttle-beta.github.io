// A match creates a new head on top of a validated, immutable career. The
// command planner still checks the WHOLE revision/transaction/identity space.
// Rather than re-audit previous seasons on every stroke, check just the
// connected component changed by this specific command. No save, import,
// command or caller can supply a trust flag. Unknown heads fall back to the
// original full validation; nothing is excluded from the returned career.
import { validateCareer } from './career.js';
import { readEntitySerial } from './identity.js';
import { isWeekAdvance } from './transaction-data.js';

const untouched = (a,b,except) => Object.keys(a).length===Object.keys(b).length &&
  Object.keys(b).every(k=>Object.hasOwn(a,k)&&(except.includes(k)||a[k]===b[k]));

// Materialization only appends a pre-reserved match, its own event, entrants
// and possibly temporary pairs. Reject even a single unrelated changed row.
function materialized(base,current,id) {
  if (base===current) return true;
  if (!untouched(current,base,['entities','nextSerial'])||
      !untouched(current.entities,base.entities,['events','registrations','pairs','matches'])||
      !untouched(current.nextSerial,base.nextSerial,['entry','event','match'])||
      !Number.isSafeInteger(current.nextSerial.match)||current.nextSerial.match<base.nextSerial.match) return false;
  const old=base.entities, next=current.entities;
  const append=(key,limit,related,kind)=>{
    const before=old[key],after=next[key];
    if (before===after) return !kind || base.nextSerial[kind]===current.nextSerial[kind];
    if (!Array.isArray(after)||after.length<before.length||after.length>before.length+limit||
        before.some((row,i)=>after[i]!==row)) return false;
    const added=after.slice(before.length);
    if(kind && current.nextSerial[kind]!==base.nextSerial[kind]+added.length)return false;
    return added.every((row,i)=>related(row.id) && (kind
      ? readEntitySerial(base.careerId,kind,row.id)===base.nextSerial[kind]+i
      : !before.some(item=>item.id===row.id)));
  };
  const match=next.matches.at(-1);
  if (next.matches.length!==old.matches.length+1 || match?.id!==id || match.status!=='planned' ||
      !append('matches',1,key=>key===id) ||
      !append('registrations',2,key=>match.entryIds.includes(key),'entry')) return false;
  const entries=next.registrations.filter(r=>match.entryIds.includes(r.id));
  return append('pairs',2,key=>entries.some(r=>r.entrant.id===key)) &&
    append('events',1,key=>key===match.eventId,'event');
}

function component(state,id,prefix) {
  const {settlement:s,entities:e}=state;
  // Called only after proving all previous rows immutable and unique, and
  // establishing that any appended entity belongs to this exact match.
  const match=e.matches.findLast(m=>m.id===id);
  if(!match)return;
  const matches=[match];
  const receipts=prefix ? [...prefix,s.receipts.at(-1)] : s.receipts.filter(r=>r.command.matchId===id);
  const task=s.tasks.findLast(t=>t.matchId===id),tasks=task?[task]:[];
  // Unusual interleaved sources (e.g. older imported matches) may have a
  // valid full chain but not a contiguous single-match chain.
  if(s.receipts.at(-receipts.length)!==receipts[0])return;
  const registrations=match.entryIds.map(entryId=>e.registrations.findLast(r=>r.id===entryId));
  if(registrations.some(r=>!r))return;
  const pairs=e.pairs.filter(p=>registrations.some(r=>r.entrant.id===p.id));
  const event=e.events.findLast(r=>r.id===match.eventId);
  if(!event)return;
  const events=[event];
  // A nonterminal match has no prior awards or results. The private M1
  // completion planner writes both tables and their receipt in one append.
  const effects=receipts.at(-1).effects;
  const history=effects?.history.length?e.history.slice(-effects.history.length):[];
  const awards=effects?.awards.length?e.awards.slice(-effects.awards.length):[];
  const athletes=e.athletes.filter(a=>match.snapshots.some(p=>p.athleteId===a.id));
  const {opening,roster,...root}=state;
  return {...root,entities:{...e,athletes,pairs,events,registrations,matches,history,awards,
    contracts:[],accounts:[],training:[],ledger:[]},settlement:{...s,tasks,receipts,
    initial:{matchIds:[],awardIds:[],historyIds:[]}}};
}

// Ratings and fitness may change at a weekly boundary, but all competition
// references into this table are exclusively by immutable athlete ID / sex.
// Prove that domain invariant, revalidate the *entire* current roster, and
// leave the old immutable competition namespace out of the temporary view.
function currentView(state,receipts=[]) {
  return {...state,entities:{...state.entities,events:[],registrations:[],matches:[],awards:[],history:[]},
    settlement:{...state.settlement,tasks:[],receipts,initial:{matchIds:[],awardIds:[],historyIds:[]}}};
}

function rebase(prior,candidate) {
  if(!prior||prior===candidate)return prior;
  const athletes=candidate.entities?.athletes,old=prior.entities.athletes;
  if(athletes===old)return prior;
  if(!Array.isArray(athletes)||athletes.length!==old.length||
     old.some((row,i)=>row.id!==athletes[i]?.id||row.sex!==athletes[i]?.sex))return;
  const revised={...prior,entities:{...prior.entities,athletes}};
  return validateCareer(currentView(revised)).ok?revised:null;
}

function sameCompetitions(prior,before) {
  return prior===before||untouched(before,prior,['entities','nextSerial'])&&
    untouched(before.entities,prior.entities,[])&&untouched(before.nextSerial,prior.nextSerial,['match'])&&
    Number.isSafeInteger(before.nextSerial.match)&&before.nextSerial.match>=prior.nextSerial.match;
}

export function makeMatchValidator(){
  // No strong global reference to any career. Private immutable copies avoid
  // accidentally freezing callers' state or trusting a shallow frozen object.
  const parents=new WeakMap(),owned=new WeakSet(),indices=new WeakMap();
  const lookup=rows=>indices.get(rows);
  // Only index an array this validator created and admitted. Hand the index
  // to the child on a successful append. A sibling fork or a previous head
  // has no index, so its next lookup falls back to that head's own ledger.
  function publish(previous,rows){
    const prior=lookup(previous);
    const index=prior??{byId:new Map(),revisions:new Set(),matches:new Map()};
    if(prior)indices.delete(previous);
    for(let i=prior?rows.length-1:0;i<rows.length;i++){
      const row=rows[i],id=row.command.matchId;
      index.byId.set(row.transactionId,row);
      index.revisions.add(row.revision);
      if(!index.matches.has(id))index.matches.set(id,[]);
      index.matches.get(id).push(row);
    }
    indices.set(rows,index);
  }
  function lock(value){
    if(!value||typeof value!=='object'||owned.has(value))return value;
    const copy=Array.isArray(value)?value.map(lock):{...value};
    if(!Array.isArray(value))for(const key of Object.keys(copy))copy[key]=lock(copy[key]);
    owned.add(copy);
    return Object.freeze(copy);
  }
  // A decoded native snapshot is already immutable. Only reuse its graph
  // after a complete RNG audit AND a descriptor walk. Shallow freezes or
  // getters are not evidence. Never expose a writable caller's references.
  function immutable(value){
    if(!value||typeof value!=='object'||owned.has(value))return true;
    if(!Object.isFrozen(value))return false;
    for(const k of Object.keys(value)){
      const d=Object.getOwnPropertyDescriptor(value,k);
      if(!d||!Object.hasOwn(d,'value')||!immutable(d.value))return false;
    }
    owned.add(value);
    return true;
  }
  function check(candidate,options){
    const prior=rebase(parents.get(candidate?.settlement),candidate);
    if(prior&&sameCompetitions(prior,candidate))return {ok:true,issues:[]};
    const report=validateCareer(candidate,options);
    if(report.ok&&candidate?.settlement&&(options?.verifyTaskReplay===undefined||options.verifyTaskReplay===true)&&
        !parents.has(candidate.settlement)&&immutable(candidate)){
      parents.set(candidate.settlement,candidate);
      if(candidate.settlement.receipts.length)publish(null,candidate.settlement.receipts);
    }
    return report;
  }
  function append(before,after,receipt){
    const {command}=receipt;
    const prior=rebase(parents.get(before.settlement),before);
    const old=before.settlement.receipts, index=lookup(old);
    // The prefix is a privately owned deeply immutable array. Build the
    // new array here instead of rechecking every historical row via lock().
    const rows=[...old,lock(receipt)];
    if(index)owned.add(Object.freeze(rows));
    const state=lock({...after,settlement:{...after.settlement,receipts:rows}});
    let window;
    if(prior){
      if(isWeekAdvance(command)&&sameCompetitions(prior,before)){
        // In addition to the global checks in plan(), the week advance is
        // audited by the original settlement validator against the new clock.
        window=currentView(state,[state.settlement.receipts.at(-1)]);
      }else if(!isWeekAdvance(command)&&materialized(prior,before,command.matchId)){
        window=component(state,command.matchId,index ? index.matches.get(command.matchId)??[] : null);
      }
    }
    // A witness implies a full valid RNG chain. Uncertified inputs retain
    // the legacy admission policy but never earn a replay witness on failure.
    let report=validateCareer(window||state);
    if (window&&!report.ok)report=validateCareer(state);
    if (report.ok){
      parents.set(state.settlement,state);
      publish(old,state.settlement.receipts);
    }
    else report=validateCareer(state,{verifyTaskReplay:false});
    return {report,state};
  }
  // M1 replaces at most one task/fixture per operation. Only a privately
  // certified plain array may share old rows without another deep walk.
  // Never freeze externally supplied containers or trust a shallow freeze.
  function change(rows,index,item){
    if(!owned.has(rows))return index<0?[...rows,item]:rows.with(index,item);
    const result=index<0?[...rows,lock(item)]:rows.with(index,lock(item));
    owned.add(Object.freeze(result));
    return result;
  }
  return {check,append,lookup,change,admitted:career=>parents.get(career?.settlement)===career};
}
