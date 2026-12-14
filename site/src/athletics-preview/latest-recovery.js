import { createCheckpointEngine } from '../checkpoint/engine.js';
import { decodeCareerBackup } from '../checkpoint/portable-backup.js';

const requireExact=(condition,message)=>{ if (!condition) throw new RangeError(message); };
const same=(left,right)=>JSON.stringify(left)===JSON.stringify(right);

async function verifyBackup(source,runtimeId,envelope) {
  const {journal}=await decodeCareerBackup(envelope);
  requireExact(journal.runtimeId===runtimeId && journal.frames.every(frame=>frame.kind==='batch'),
    'latest-only backup requires the original runtime and forward history');
  const engine=createCheckpointEngine({source,runtimeId});
  let checkpoint=await engine.admit(journal.base,{origin:'external-full',epoch:'m7-backup-verification'});
  requireExact(checkpoint.header.sourceRoot===journal.sourceRoot && checkpoint.header.snapshotDigest===journal.baseDigest,
    'latest-only backup source or base differs');
  for (const frame of journal.frames) {
    const revision=frame.rows.at(-1).revision;
    checkpoint=await engine.extend(checkpoint,frame.rows,{sequence:checkpoint.header.sequence+frame.rows.length,revision});
    requireExact(checkpoint.header.snapshotDigest===frame.digest,'latest-only backup differs from exact replay');
  }
  return engine.read(checkpoint);
}

// The target is the sole persistent slot of this career on this storage.
// Never make an alternate playable head when source, prefix or integrity differs.
export async function recoverLatest(store,slot,source,runtimeId,envelope) {
  if (store.importLatest) return store.importLatest(slot,envelope);
  const target=await verifyBackup(source,runtimeId,envelope);
  const opened=await store.open(slot);
  if (!opened) {
    const admitted=await store.admit(slot,JSON.stringify(target),{origin:'external-full'});
    requireExact(admitted.status==='committed','latest-only slot changed during recovery');
    return admitted.session;
  }
  let {session}=opened;
  const current=store.fetchState(session);
  const count=Math.min(current.receipts.length,target.receipts.length);
  requireExact(same(current.receipts.slice(0,count),target.receipts.slice(0,count)),
    'latest-only restore cannot replace a different confirmed branch');
  for (let i=current.receipts.length;i<target.receipts.length;i+=16) {
    const submitted=await store.submit(await store.issue(session,target.receipts.slice(i,i+16)));
    requireExact(submitted.status==='committed','latest-only slot changed during recovery');
    session=submitted.session;
  }
  return session;
}
