// Opt-in adapter. Never writes a PG4/PG5 slot. The caller must supply a
// segregated preferences namespace too. A portable has NO inherited device
// authority: it can create a fresh slot but cannot replace an existing one.
import {createStorageKey,seal,verifySeal,check} from '../checkpoint/incremental-contract.js';
import {AcknowledgementLost,connectIncremental,publishBatch,readRecords,registerWriterEpoch,WRITER_EPOCH_KEY,
  same,storageKey} from '../checkpoint/incremental-db.js';
import {digestText,utf8Bytes} from '../checkpoint/encoding.js';
import {foldHistory} from '../checkpoint/olympus-cold.js';
import {compactCareer} from '../checkpoint/olympus-results.js';
import {protectResults as protect,sameSnapshotState,exportSnapshot,makeSnapshot,parseSnapshot,readSnapshot} from '../checkpoint/olympus-snapshot.js';
import {createPlayProfile} from './profile.js';
import {makeOperation} from './play.js';
import {planWeekBatch} from './week-batch.js';
import {projectIndividual} from '../tournament/individual.js';

// Only an unfinished week may have a redo tail. At most 48 fresh commands
// or 128 KiB; never a season's worth of matches. COMMIT = strict IDB CAS.
const tailLimit=48,tailBudget=128*1024;
const fingerprint=rows=>digestText('oly-local-command-v1',JSON.stringify(rows));
const intention=({transactionId,parentRevision,revision,command})=>({transactionId,parentRevision,revision,command});
const headId=body=>digestText('oly-head-1',JSON.stringify(body));
const device='oly-local-pointer-v1';
export async function openOlympusTrial(descriptor,{create,backup,legacy,storage,database,writerEpoch,slot:requested,recovery}){
  if(recovery)check(['current','mirror','previous'].includes(recovery)&&!create&&backup===undefined,
    'invalid recovery mode');
  const profile=createPlayProfile(structuredClone(descriptor));
  descriptor=protect(structuredClone(descriptor));
  const {genesis,context}=profile.source;
  const id=descriptor.tokens.careerToken;
  const slot=requested?.startsWith('oly-safe-')?requested:'oly-'+id;
  check(slot==='oly-'+id||(/^oly-safe-[a-f0-9]{32}-[a-f0-9]{32}$/.test(slot)&&slot.endsWith('-'+id)),
    'invalid independent recovery slot');
  const key=id=>storageKey(slot,id);
  const db=await connectIncremental(database+'-oly1',true);
  const read=(table,id)=>readRecords(db,[[table,id]]).then(([v])=>v);
  let state,session,anchor,secret,base,blocked=null,busy=false;
  const close=()=>db.close();
  function take(next,record,snapshot){
    const h=record.body;
    state=protect(next);anchor=record;base=snapshot;
    session=Object.freeze({slot,id:h.id,revision:h.revision,sequence:h.sequence,readOnly:Boolean(blocked)});
  }
  async function loadBase(id,source,record){
    const [manifest,observed]=await readRecords(db,[['heads',key(id)],source]);
    if(!same(observed,record))return null;
    check(manifest&&same(manifest.descriptor,descriptor)&&manifest.pages.length<=16384,'invalid Olympus source');
    // A writer can retire an older root between HMAC verification and
    // I/O. Read its pointer and all chunks in the same readonly transaction.
    const [confirmed,...chunks]=await readRecords(db,[source,...manifest.pages.map(p=>['chunks',key(p.key)])]);
    if(!same(confirmed,record))return null;
    return {id,manifest,blocks:new Map(manifest.pages.map((p,i)=>[p.key,chunks[i]]))};
  }
  async function reload(attempt=0){
    const source=recovery==='previous'||recovery==='mirror'?['rollbacks',key(recovery)]:['slots',slot];
    const [record,storedKey]=await readRecords(db,[source,['keys',slot]]);
    if(!record&&recovery)throw new RangeError('no recovery head');
    check(await verifySeal(storedKey,device,record)&&record.body.slot===slot,'Olympus slot checksum failed');
    if(anchor&&same(anchor,record))return;
    const {id,...body}=record.body;
    check(id===await headId(body)&&body.tail.length<=tailLimit&&utf8Bytes(JSON.stringify(body.tail))<=tailBudget,
      'Olympus tail checksum');
    const saved=await loadBase(body.base,source,record);
    if(!saved){
      check(attempt<2,'Olympus slot changed during read; retry');
      return reload(attempt+1);
    }
    let next=await readSnapshot(saved,genesis);
    if(body.tail.length)next=compactCareer(next,{resume:true});
    for(const {rows,proof} of body.tail){
      check(rows.length>0&&rows.length<=16,'Olympus redo count');
      for(const command of rows){
        check(command.command.type!=='advance-week','invalid Olympus boundary');
        const r=projectIndividual(next,{careerId:next.careerId,...command},context);
        check(r.status==='candidate','Olympus redo mismatch');
        next=r.projected;
      }
      check(proof===await fingerprint(next.receipts.slice(-rows.length)),'Olympus result mismatch');
    }
    check(body.sequence===next.receipts.length&&body.revision===next.revision&&body.week===next.clock.absoluteWeek,
      'Olympus chain mismatch');
    if(recovery)check(same(record,await read(...source)),'Olympus recovery changed; re-open to confirm');
    secret=storedKey;
    take(next,record,saved);
  }
  async function persist(next,rows=[],fault,imported,original,force=false){
    const old=anchor?.body;
    let tail=old?[...old.tail,{rows:rows.map(intention),proof:await fingerprint(rows)}]:[];
    const checkpoint=force||!old||old.week!==next.clock.absoluteWeek||
      tail.reduce((n,x)=>n+x.rows.length,0)>tailLimit||utf8Bytes(JSON.stringify(tail))>tailBudget;
    let snapshot=base;
    const inserts=[],removals=[],shared=[];
    if(!old){
      secret=await createStorageKey();
      inserts.push(['keys',slot,secret]);
      if(original)inserts.push(['rollbacks',slot,original]);
    }
    if(checkpoint){
      tail=[];
      next=protect(imported?next:foldHistory(compactCareer(next)));
      snapshot=imported??await makeSnapshot(next,descriptor,base);
      inserts.push(['heads',key(snapshot.id),snapshot.manifest]);
      // Reuse immutable page keys. CAS precondition protects the old root.
      for(const [k,b] of snapshot.blocks)if(!base?.blocks.has(k))shared.push(['chunks',key(k),b]);
      if(old?.previous){
        const retired=await read('heads',key(old.previous));
        if(retired&&old.previous!==snapshot.id&&old.previous!==old.base){
          removals.push(['heads',key(old.previous)]);
          for(const p of retired.pages)if(!base.blocks.has(p.key)&&!snapshot.blocks.has(p.key))
            removals.push(['chunks',key(p.key)]);
        }
      }
    }
    const body={slot,sequence:next.receipts.length,revision:next.revision,week:next.clock.absoluteWeek,
      base:snapshot.id,previous:checkpoint?(old?.base??null):old.previous,tail,
      migration:old?.migration??(original?await digestText('oly-migration',original):null)};
    const pointer=await seal(secret,device,{id:await headId(body),...body});
    // Distinct object-store records, exactly the same strict transaction.
    // The previous head includes its bounded redo tail, not just an older
    // base; it is explicitly labelled as prior, never the silent default.
    const replacements=[['rollbacks',key('mirror'),pointer]];
    if(anchor)replacements.push(['rollbacks',key('previous'),anchor]);
    let status;
    try{
      const published=await publishBatch(db,{slot,parent:anchor,pointer,inserts,removals,shared,replacements,
        guards:[['keys',WRITER_EPOCH_KEY,writerEpoch]]},fault);
      status=published.status;
    }catch(error){
      if(!(error instanceof AcknowledgementLost))throw error;
      await reload();
      check(state.receipts[body.sequence-1]?.revision===body.revision,'Olympus missing confirmation');
      status='already-confirmed';
    }
    if(status==='committed')take(next,pointer,snapshot);
    else if(status!=='already-confirmed'){
      if(await read('keys',WRITER_EPOCH_KEY)!==writerEpoch)return {status:(blocked='writer-updated')};
      await reload();
      return {status:'stale-parent'};
    }
    return {status,session,confirmation:{head:pointer.body.id,through:body.sequence,revision:body.revision,
      refs:rows.map(({transactionId})=>({transactionId}))}};
  }

  try{
    if(recovery)blocked='read-only';
    else if(!await registerWriterEpoch(db,writerEpoch))blocked='writer-updated';
    if(create||backup!==undefined){
      check(!blocked,'Olympus writer updated');
      check(await read('slots',slot)===undefined,'latest-only: existing Olympus progress; restore in isolation');
      let candidate=genesis,archive,original;
      if(backup!==undefined){
        if(legacy){
          // One-time admission via the real PG5 replay verifier in a
          // disposable, separate DB. The original bytes travel atomically
          // alongside the new head and remain independently downloadable.
          const verified=await legacy();
          try{
            original=JSON.stringify(descriptor)+'\n'+backup;
            check(!verified.pending().length&&!verified.blocked&&await verified.download()===original,
              'Olympus migration cannot verify original');
            candidate=verified.state;
          }finally{verified.close();}
        }else{
          archive=await parseSnapshot(backup,descriptor);
          candidate=await readSnapshot(archive,genesis);
        }
      }
      if(!archive){
        archive=await makeSnapshot(candidate,descriptor);
        const roundtrip=await readSnapshot(archive,genesis);
        check(sameSnapshotState(roundtrip,compactCareer(candidate)),'Olympus migration changes results');
        candidate=roundtrip;
      }
      const result=await persist(candidate,[],undefined,archive,original);
      check(result.status==='committed','Olympus slot already exists');
    }else await reload();
    if(!recovery){
      storage.setItem('sd:m54:profile:'+slot,JSON.stringify(descriptor));
      storage.setItem('sd:m54:known-slot:'+slot,descriptor.profile.name+(slot.startsWith('oly-safe-')?' · 恢复副本':''));
      storage.setItem('sd:m54:active-slot',slot);
    }
  }catch(error){close();throw error;}

  async function commit(command,{capture=false,worldLimit=1,fault,checkpoint=false}={}){
    if(busy||blocked||!command)return {status:blocked??(busy?'pending':'no-action')};
    busy=true;
    try{
      const batch=!capture&&worldLimit>1&&command.type!=='advance-week';
      const parent=compactCareer(state,{resume:true});
      let op=batch?planWeekBatch(parent,context,command,worldLimit):makeOperation(parent,context,command,{capture});
      if(batch&&op.status==='candidate'&&!op.state)op=makeOperation(parent,context,command,{capture});
      if(op.status!=='accepted'&&!(op.status==='candidate'&&op.state))return op;
      const result=await persist(op.state,op.rows??[op.row],fault,undefined,undefined,checkpoint);
      return {...result,clip:result.confirmation?.head===session.id?op.clip:null};
    }finally{busy=false;}
  }
  return Object.freeze({profile,slot,descriptor,get state(){return state;},get session(){return session;},
    get blocked(){return blocked;},get hasOriginal(){return Boolean(anchor?.body.migration);},pending:()=>[],commit,close,
    async reload(){
      if(busy)return;
      busy=true;
      try{await reload();}finally{busy=false;}
    },
    async retry(){return {status:'no-action'};},
    async original(){
      const original=await read('rollbacks',slot);
      if(!anchor.body.migration)return null;
      check(original&&await digestText('oly-migration',original)===anchor.body.migration,'Olympus original mismatch');
      return original;
    },
    async download(){
      const archive=anchor.body.tail.length?await makeSnapshot(state,descriptor,base):base;
      return JSON.stringify(descriptor)+'\n'+await exportSnapshot(archive);
    }});
}
