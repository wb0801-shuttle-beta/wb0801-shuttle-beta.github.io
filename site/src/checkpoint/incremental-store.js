import { archiveChannel } from './archive-channel.js';
import { createCheckpointEngine } from './engine.js';
import { digestJSON } from './encoding.js';
import { applicability, check, classifyKnown, createStorageKey, DEFAULT_CADENCE, headPointer, INCREMENTAL_VERSION,
  issueIntent, logicalEffect, rowBytes, seal, shouldCheckpoint, verifyIntent, verifySeal } from './incremental-contract.js';
import { connectIncremental, publishBatch, readRecords, registerWriterEpoch, same, storageKey as keyOf,
  WRITER_EPOCH_KEY } from './incremental-db.js';

const segmentId = value => digestJSON('pg3-segment', { ...value, rows: JSON.stringify(value.rows) });
const validSlot = slot => check(typeof slot === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(slot), 'invalid incremental slot');
const record = (table, slot, id, row) => [table, keyOf(slot, id), row];
const find = (table, slot, id) => record(table, slot, id).slice(0, 2);
const reference = (row, sequence) => ({ transactionId: row.transactionId, parentRevision: row.parentRevision, revision: row.revision, sequence,
  effect: logicalEffect(row.command) });

export async function openIncrementalStore({ name, source, runtimeId, cadence = DEFAULT_CADENCE, diagnostics = false,
  archival = false, writerEpoch } = {}) {
  check(Number.isInteger(cadence.operations) && cadence.operations >= 2 && cadence.operations <= 32 &&
    Number.isInteger(cadence.bytes) && cadence.bytes >= 16 * 1024 && cadence.bytes <= 2 * 1024 * 1024, 'invalid checkpoint cadence');
  const thresholds = { ...cadence };
  const storageAuthority = {};
  const engine = createCheckpointEngine({ source, runtimeId, storageAuthority });
  const db = await connectIncremental(name, archival);
  try {
    if (writerEpoch !== undefined) await registerWriterEpoch(db, writerEpoch);
  } catch (error) { db.close(); throw error; }
  const guard = ['keys', WRITER_EPOCH_KEY, writerEpoch];
  async function publish(batch, fault) {
    const result = await publishBatch(db, { ...batch, guards: [...(batch.guards ?? []), guard] }, fault);
    if (result.status !== 'committed') {
      const [current] = await readRecords(db, [guard.slice(0, 2)]);
      if (current !== writerEpoch) return { ...result, status: 'writer-updated' };
    }
    return result;
  }
  const live = new Map(), sessions = new WeakMap();
  const archive = archival ? archiveChannel({ db, peek, loadHead, materialize, segmentDigest: segmentId, nativeFault, publish }) : null;
  const checkpointPlan = (slot, key, packet) => archive ? archive.checkpointWrites(slot, key, packet) :
    { inserts: [record('checkpoints', slot, packet.id, packet)] };
  // A cached capability belongs only to this store instance. It is issued after IDB completion or a verified read.
  function release(slot, key, head, handle) {
    const session = Object.freeze({ slot, ...headPointer(head), readOnly: handle.readOnly });
    const value = { key, head, handle, session };
    sessions.set(session, value);
    live.set(slot, value);
    return session;
  }

  async function peek(slot, meter) {
    validSlot(slot);
    const [pointer, key] = await readRecords(db, [['slots', slot], ['keys', slot]], meter);
    if (!pointer && !key) return null;
    check(pointer?.version === INCREMENTAL_VERSION && key, 'missing or incompatible durable root');
    return { pointer, key };
  }

  async function loadHead(slot, id, key, meter) {
    const [signed] = await readRecords(db, [find('heads', slot, id)], meter);
    check(await verifySeal(key, 'head', signed) && signed.body.slot === slot && signed.body.version === INCREMENTAL_VERSION &&
      signed.body.anchor.id === id, 'missing or invalid authenticated head');
    return signed.body;
  }

  async function loadConfirmation(slot, id, key, meter) {
    const [signed] = await readRecords(db, [find('confirmations', slot, id)], meter);
    check(await verifySeal(key, 'confirmation', signed) && signed.body.slot === slot && signed.body.requestId === id &&
      signed.body.version === INCREMENTAL_VERSION, 'missing or invalid transaction confirmation');
    return signed.body;
  }

  async function loadSegment(head, key, meter) {
    const { slot, anchor, segment } = head;
    const stored = archive ? await archive.segmentRead(head, key, meter) :
      (await readRecords(db, [find('segments', slot, segment)], meter))[0];
    check(stored && stored.version === INCREMENTAL_VERSION && stored.slot === slot && stored.to === anchor.id &&
      stored.from === anchor.header.previous && stored.end === anchor.header.sequence && stored.requestId === head.requestId &&
      Array.isArray(stored.rows) && stored.end - stored.start + 1 === stored.rows.length && await segmentId(stored) === segment,
    'missing or invalid historical segment');
    return stored;
  }

  function validatePointer(head, pointer) {
    check(same({ version: INCREMENTAL_VERSION, ...headPointer(head) }, pointer), 'durable pointer does not match authenticated head');
  }

  async function verifyRollbackReceipt(head, key, meter) {
    const { rollbackTag, previous, abandoned, epoch, sourceRoot } = head.anchor.header;
    if (!rollbackTag) return;
    const [signed] = await readRecords(db, [find('rollbacks', head.slot, rollbackTag)], meter);
    check(await verifySeal(key, 'rollback-receipt', signed) && signed.body.head === head.anchor.id &&
      signed.body.slot === head.slot && signed.body.target === previous && signed.body.abandoned === abandoned &&
      signed.body.epoch === epoch && signed.body.sourceRoot === sourceRoot && signed.body.ancestry[0] === abandoned &&
      signed.body.ancestry.at(-1) === previous, 'missing or invalid rollback confirmation');
  }

  async function materialize(tip, key, meter) {
    const suffix = [];
    let base = tip;
    while (base.anchor.id !== tip.checkpoint) {
      check(suffix.length < 32 && base.checkpoint === tip.checkpoint && base.anchor.header.method === 'suffix', 'invalid checkpoint suffix path');
      suffix.push(base);
      base = await loadHead(tip.slot, base.anchor.header.previous, key, meter);
    }
    const { previous, abandoned } = base.anchor.header;
    const [packet, parent, retired] = await Promise.all([
      archive ? archive.checkpointRead(tip.slot, key, base.anchor.id, meter) :
        readRecords(db, [find('checkpoints', tip.slot, base.anchor.id)], meter).then(([value]) => value),
      previous ? loadHead(tip.slot, previous, key, meter) : undefined,
      abandoned ? loadHead(tip.slot, abandoned, key, meter) : undefined,
    ]);
    await verifyRollbackReceipt(base, key, meter);
    let handle = await engine.openStored(packet, base.anchor, storageAuthority, { parent: parent?.anchor, abandoned: retired?.anchor });
    for (const child of suffix.reverse()) {
      const section = await loadSegment(child, key, meter);
      check(section.start === handle.header.sequence + 1 && section.from === handle.id, 'missing or disordered segment range');
      handle = await engine.extend(handle, section.rows, { sequence: section.end, revision: child.anchor.header.revision });
      check(handle.id === child.anchor.id, 'suffix did not reproduce the anchored checkpoint');
    }
    return { handle, operations: tip.anchor.header.sequence - base.anchor.header.sequence };
  }

  async function lookup(slot, current, request, meter) {
    const { key } = current;
    const id = request.id;
    const txIds = request.body.rows.map(row => row.transactionId);
    const effects = request.body.rows.map(row => logicalEffect(row.command)).filter(Boolean);
    const [prior, ...others] = await readRecords(db, [find('confirmations', slot, id), ...txIds.map(tx => find('transactions', slot, tx)),
      ...effects.map(effect => find('effects', slot, effect))], meter);
    const item = others.findIndex(row => row !== undefined);
    if (prior === undefined && item === -1) return null;
    const { pointer } = await peek(slot, meter);
    const head = await loadHead(slot, pointer.id, key, meter);
    validatePointer(head, pointer);
    if (prior !== undefined) {
      const confirmed = await loadConfirmation(slot, id, key, meter);
      check(confirmed.epoch === request.body.epoch && confirmed.parent === request.body.parent &&
        same(confirmed.refs, request.body.rows.map((row, i) => reference(row, request.body.sequence + i + 1))), 'confirmation does not match exact intent');
      return classifyKnown(head, confirmed, id);
    }
    const existing = await loadConfirmation(slot, others[item].requestId, key, meter);
    if (item < txIds.length) {
      check(existing.refs.some(ref => ref.transactionId === txIds[item]), 'invalid transaction index');
      return classifyKnown(head, existing, id);
    }
    check(existing.refs.some(ref => ref.effect === effects[item - txIds.length]), 'invalid protected effect index');
    const scope = applicability(head, existing);
    return { status: scope === 'current' ? 'logical-conflict' : 'retired-effect-needs-review', applicability: scope, confirmation: existing };
  }

  function indexedRows(slot, certificate, signed) {
    const { requestId, refs } = certificate, link = { requestId };
    return [record('confirmations', slot, requestId, signed), ...refs.flatMap(({ transactionId, effect }) => [
      record('transactions', slot, transactionId, link), ...(effect ? [record('effects', slot, effect, link)] : []),
    ])];
  }

  function nativeFault(fault) {
    check(diagnostics || fault === undefined, 'isolated fault flag requires diagnostic store');
    check(fault === undefined || ['before-write', 'abort', 'lost-ack', 'close-probe', 'before-cas'].includes(fault.kind), 'invalid fault flag');
    return fault;
  }

  async function admit(slot, snapshot, { origin = 'external-full' } = {}) {
    const meter = {};
    if (await peek(slot, meter)) return { status: 'conflict' };
    const admitted = await engine.admit(snapshot, { origin, epoch: crypto.randomUUID() });
    const key = await createStorageKey();
    const packet = engine.exportPacket(admitted), { id, header } = packet;
    const head = { version: INCREMENTAL_VERSION, slot, anchor: { id, header }, checkpoint: id, segment: null,
      count: 0, bytes: 0, requestId: `import-${id}`, lineage: [], retired: [] };
    const refs = engine.read(admitted).receipts.map((row, i) => reference(row, i + 1));
    const certificate = { version: INCREMENTAL_VERSION, slot, requestId: head.requestId, epoch: header.epoch,
      sourceRoot: header.sourceRoot, head: id, parent: null, segment: null, through: header.sequence, revision: header.revision, refs, origin };
    const [headProof, receiptProof] = await Promise.all([seal(key, 'head', head), seal(key, 'confirmation', certificate)]);
    const checkpoint = await checkpointPlan(slot, key, packet);
    const writes = [['keys', slot, key], record('heads', slot, id, headProof), ...checkpoint.inserts, ...indexedRows(slot, certificate, receiptProof)];
    const result = await publish({ slot, pointer: { version: INCREMENTAL_VERSION, ...headPointer(head) }, inserts: writes, shared: checkpoint.shared });
    return { ...result, ...(result.status === 'committed' ? { session: release(slot, key, head, admitted), confirmation: certificate } : {}), meter };
  }

  async function open(slot) {
    const meter = {}, info = await peek(slot, meter);
    if (!info) return null;
    const { key, pointer } = info;
    const tip = await loadHead(slot, pointer.id, key, meter);
    validatePointer(tip, pointer);
    const { handle, operations } = await materialize(tip, key, meter);
    return { session: release(slot, key, tip, handle), operations, meter };
  }

  async function submit(raw, fault) {
    const special = nativeFault(fault);
    const meter = {}, slot = raw?.body?.slot;
    const current = await peek(slot, meter);
    check(current, 'missing durable intent root');
    const request = await verifyIntent(current.key, raw);
    const { body } = request, { key, pointer } = current;
    check(pointer.sourceRoot === body.sourceRoot, 'request source root mismatch');
    const known = await lookup(slot, current, request, meter);
    if (known) return { ...known, meter };
    if (pointer.id !== body.parent || pointer.epoch !== body.epoch || pointer.sequence !== body.sequence ||
      pointer.revision !== body.parentRevision) return { status: 'stale-parent', meter };
    let verified = live.get(slot);
    if (!verified || verified.session.id !== pointer.id) {
      const head = await loadHead(slot, pointer.id, key, meter);
      validatePointer(head, pointer);
      const { handle } = await materialize(head, key, meter);
      verified = { head, handle };
    }
    check(!verified.handle.readOnly, 'incompatible runtime cannot replay or write');
    const count = body.rows.length, sequence = pointer.sequence + count, revision = body.rows.at(-1).revision;
    const refs = body.rows.map((row, index) => reference(row, pointer.sequence + index + 1));
    const previous = verified.head;
    if (previous.retired.some(branch => refs.some(ref => branch.transactions.includes(ref.transactionId)))) return { status: 'retired-intent', meter };
    if (previous.retired.some(branch => refs.some(ref => ref.effect && branch.effects.includes(ref.effect)))) return { status: 'retired-effect-needs-review', meter };
    const target = await engine.extend(verified.handle, body.rows, { sequence, revision });
    const { id, header } = target;
    const section = { version: INCREMENTAL_VERSION, slot, from: body.parent, to: id, start: pointer.sequence + 1, end: sequence,
      rows: body.rows, requestId: request.id };
    const [segment, size] = [await segmentId(section), rowBytes(section)];
    const window = { count: previous.count + count, bytes: previous.bytes + size };
    const checkpoint = shouldCheckpoint(window, thresholds);
    const head = { version: INCREMENTAL_VERSION, slot, anchor: { id, header }, checkpoint: checkpoint ? id : previous.checkpoint,
      segment, ...(checkpoint ? { count: 0, bytes: 0 } : window), requestId: request.id, lineage: previous.lineage, retired: previous.retired };
    const certificate = { version: INCREMENTAL_VERSION, slot, requestId: request.id, epoch: pointer.epoch, sourceRoot: pointer.sourceRoot,
      head: id, parent: pointer.id, segment, through: sequence, revision, refs, origin: 'native-transaction' };
    const [headProof, receiptProof] = await Promise.all([seal(key, 'head', head), seal(key, 'confirmation', certificate)]);
    const indices = indexedRows(slot, certificate, receiptProof);
    const inserts = [record('heads', slot, id, headProof), record('segments', slot, segment, section), ...indices];
    const plan = checkpoint ? await checkpointPlan(slot, key, engine.exportPacket(target)) : { inserts: [] };
    inserts.push(...plan.inserts);
    if (special?.kind === 'before-cas') await special.wait();
    const result = await publish({ slot, parent: pointer, pointer: { version: INCREMENTAL_VERSION, ...headPointer(head) },
      inserts, shared: plan.shared, identityChecks: indices.map(row => row.slice(0, 2)) }, special);
    if (result.status !== 'committed') {
      const latest = await peek(slot, meter);
      return { ...(await lookup(slot, latest, request, meter) ?? result), meter };
    }
    return { ...result, session: release(slot, key, head, target), confirmation: certificate, checkpoint, meter };
  }

  async function restore(slot, expectedHead) {
    check(source.context.recovery!=='latest-only','career only supports latest confirmed progress');
    const meter = {}, info = await peek(slot, meter);
    if (!info || info.pointer.id !== expectedHead) return { status: 'conflict', meter };
    const { pointer, key } = info;
    const old = await loadHead(slot, pointer.id, key, meter);
    validatePointer(old, pointer);
    check(old.anchor.header.method === 'suffix', 'no direct predecessor to restore');
    const backup = await loadHead(slot, old.anchor.header.previous, key, meter);
    const removed = await loadConfirmation(slot, old.requestId, key, meter);
    check(removed.head === old.anchor.id && removed.segment === old.segment && removed.parent === backup.anchor.id,
      'retired branch confirmation does not match restore boundary');
    const { handle } = await materialize(backup, key, meter);
    const restored = await engine.recover(handle, { epoch: crypto.randomUUID(), abandoned: old.anchor }, storageAuthority);
    const packet = engine.exportPacket(restored), { id, header } = packet;
    const lineage = [...backup.lineage, { epoch: backup.anchor.header.epoch, through: backup.anchor.header.sequence }];
    const retired = [...old.retired, { head: old.anchor.id, requestId: removed.requestId,
      transactions: removed.refs.map(row => row.transactionId), effects: removed.refs.map(row => row.effect).filter(Boolean) }];
    const head = { version: INCREMENTAL_VERSION, slot, anchor: { id, header }, checkpoint: id, segment: null,
      bytes: 0, count: 0, requestId: null, lineage, retired };
    const writes = [record('heads', slot, id, await seal(key, 'head', head)), record('checkpoints', slot, id, packet)];
    const result = await publish({ slot, parent: pointer, pointer: { version: INCREMENTAL_VERSION, ...headPointer(head) }, inserts: writes });
    return { ...result, ...(result.status === 'committed' ? { session: release(slot, key, head, restored) } : {}), meter };
  }

  function writableSession(session) {
    const held = sessions.get(session);
    check(held && !session.readOnly, 'writable confirmed session required');
    return held;
  }

  async function approveRollback(head, key, target, reason) {
    check(typeof target === 'string' && target !== head.anchor.id, 'invalid rollback selection');
    await archive.coveredChain(head, key, {}, target);
    return seal(key, 'rollback-approval', { slot: head.slot, abandoned: head.anchor.id, target, reason,
      epoch: head.anchor.header.epoch, sourceRoot: head.anchor.header.sourceRoot });
  }

  async function authorizeRollback(session, target) {
    check(source.context.recovery!=='latest-only','career only supports latest confirmed progress');
    const { head, key } = writableSession(session);
    return approveRollback(head, key, target, 'chosen-checkpoint');
  }

  async function authorizeRepairRollback(slot, expected, target) {
    check(source.context.recovery!=='latest-only','career only supports latest confirmed progress');
    const meter = {}, info = await peek(slot, meter);
    check(info?.pointer.id === expected, 'stale damaged-head recovery request');
    const head = await loadHead(slot, expected, info.key, meter);
    validatePointer(head, info.pointer);
    const backup = await loadHead(slot, target, info.key, meter);
    const { handle } = await materialize(backup, info.key, meter);
    check(!handle.readOnly, 'incompatible runtime cannot recover');
    return approveRollback(head, info.key, target, 'damaged-head');
  }

  async function rollback(approval, fault) {
    check(source.context.recovery!=='latest-only','career only supports latest confirmed progress');
    const meter = {}, slot = approval?.body?.slot;
    const info = await peek(slot, meter);
    check(info && await verifySeal(info.key, 'rollback-approval', approval), 'local rollback authorization required');
    const { pointer, key } = info, { abandoned, target, reason, sourceRoot, epoch } = approval.body;
    check(pointer.sourceRoot === sourceRoot, 'rollback source root mismatch');
    async function confirmedRollback() {
      const [prior] = await readRecords(db, [find('rollbacks', slot, approval.tag)], meter);
      if (!prior) return null;
      check(await verifySeal(key, 'rollback-receipt', prior) && prior.body.slot === slot && prior.body.abandoned === abandoned &&
        prior.body.target === target, 'invalid rollback confirmation');
      const current = await peek(slot, meter);
      const active = await loadHead(slot, current.pointer.id, key, meter);
      validatePointer(active, current.pointer);
      return { status: 'already-restored', confirmation: prior.body, applicability: applicability(active, prior.body), meter };
    }
    const known = await confirmedRollback();
    if (known) return known;
    if (pointer.id !== abandoned || pointer.epoch !== epoch) return { status: 'conflict', meter };
    const old = await loadHead(slot, abandoned, key, meter);
    validatePointer(old, pointer);
    const trail = await archive.coveredChain(old, key, meter, target);
    check(trail.length > 1, 'rollback must move to an earlier confirmed head');
    const backup = trail.at(-1), removed = [];
    for (const head of trail.slice(0, -1)) {
      if (!head.segment) continue;
      const proof = await loadConfirmation(slot, head.requestId, key, meter);
      check(proof.head === head.anchor.id && proof.segment === head.segment && proof.parent === head.anchor.header.previous &&
        proof.through === head.anchor.header.sequence, 'rollback receipt boundary does not match history');
      removed.push({ head: head.anchor.id, requestId: proof.requestId, transactions: proof.refs.map(ref => ref.transactionId),
        effects: proof.refs.map(ref => ref.effect).filter(Boolean) });
    }
    const { handle } = await materialize(backup, key, meter);
    const restored = await engine.recover(handle, { epoch: crypto.randomUUID(), abandoned: old.anchor,
      ancestry: trail.slice(1, -1).map(head => head.anchor), rollbackTag: approval.tag }, storageAuthority);
    const packet = engine.exportPacket(restored), { id, header } = packet;
    const lineage = [...backup.lineage, { epoch: backup.anchor.header.epoch, through: backup.anchor.header.sequence }];
    const head = { version: INCREMENTAL_VERSION, slot, anchor: { id, header }, checkpoint: id, segment: null,
      count: 0, bytes: 0, requestId: null, lineage, retired: [...old.retired, ...removed] };
    const confirmation = { slot, head: id, target, abandoned, sourceRoot, epoch: header.epoch, through: header.sequence, reason,
      ancestry: trail.map(row => row.anchor.id), retired: removed.map(row => row.requestId) };
    const [headProof, rollbackProof, checkpoint] = await Promise.all([seal(key, 'head', head), seal(key, 'rollback-receipt', confirmation),
      checkpointPlan(slot, key, packet)]);
    const writes = [record('heads', slot, id, headProof), record('rollbacks', slot, approval.tag, rollbackProof), ...checkpoint.inserts];
    const special = nativeFault(fault);
    if (special?.kind === 'before-cas') await special.wait();
    const result = await publish({ slot, parent: pointer, pointer: { version: INCREMENTAL_VERSION, ...headPointer(head) },
      inserts: writes, shared: checkpoint.shared }, special);
    if (result.status !== 'committed') return (await confirmedRollback()) ?? { ...result, meter };
    return { ...result, session: release(slot, key, head, restored), confirmation, meter };
  }

  async function historical(slot, target) {
    const meter = {}, info = await peek(slot, meter);
    check(info, 'missing local history source');
    const { pointer, key } = info;
    const [head, active] = await Promise.all([loadHead(slot, target, key, meter), loadHead(slot, pointer.id, key, meter)]);
    validatePointer(active, pointer);
    const { handle } = await materialize(head, key, meter);
    return { state: engine.read(handle), meter, applicability: applicability(active, { epoch: head.anchor.header.epoch,
      through: head.anchor.header.sequence }) };
  }

  async function backupHistory(slot) {
    const meter = {}, info = await peek(slot, meter);
    check(info, 'missing career to back up');
    const { key, pointer } = info;
    let at = await loadHead(slot, pointer.id, key, meter);
    validatePointer(at, pointer);
    const path = [], seen = new Set();
    for (;;) {
      check(!seen.has(at.anchor.id), 'cycle in local backup chronology');
      seen.add(at.anchor.id);
      path.push(at);
      const ancestor = at.anchor.header.abandoned ?? at.anchor.header.previous;
      if (!ancestor) break;
      at = await loadHead(slot, ancestor, key, meter);
    }
    const [root, ...entries] = path.reverse();
    const { handle } = await materialize(root, key, meter);
    const packet = engine.exportPacket(handle);
    const initial = await loadConfirmation(slot, root.requestId, key, meter);
    check(initial.head === root.anchor.id && same(initial.refs, engine.read(handle).receipts.map((row, i) => reference(row, i + 1))),
      'backup root confirmation differs from initial history');
    const ordinals = new Map([[root.anchor.id, 0]]), frames = [];
    for (const item of entries) {
      const header = item.anchor.header, digest = header.snapshotDigest;
      let frame;
      if (item.segment) {
        const [segment, proof] = await Promise.all([loadSegment(item, key, meter), loadConfirmation(slot, item.requestId, key, meter)]);
        check(proof.head === item.anchor.id && proof.segment === item.segment && proof.parent === segment.from &&
          same(proof.refs, segment.rows.map((row, i) => reference(row, segment.start + i))), 'backup segment confirmation differs');
        frame = { kind: 'batch', rows: segment.rows, digest };
      } else {
        await verifyRollbackReceipt(item, key, meter);
        check(header.rollbackTag && ordinals.has(header.previous), 'missing original rollback target');
        frame = { kind: 'rollback', target: ordinals.get(header.previous), digest };
      }
      frames.push(frame);
      ordinals.set(item.anchor.id, frames.length);
    }
    return { sourceRoot: root.anchor.header.sourceRoot, runtimeId: path.at(-1).anchor.header.runtime.runtimeId,
      base: packet.snapshot, baseDigest: root.anchor.header.snapshotDigest, frames };
  }

  async function publishRestored(session, backupId) {
    const { head, key } = writableSession(session);
    check(/^recovery-/.test(session.slot) && /^[0-9a-f]{64}$/.test(backupId), 'invalid restored slot publication');
    const { slot } = session;
    const info = await peek(slot, {});
    if (info?.pointer.id !== session.id) return { status: 'conflict' };
    const marker = await seal(key, 'backup-publication', { slot, backupId, head: session.id, sourceRoot: session.sourceRoot });
    return publish({ slot, parent: info.pointer, pointer: info.pointer,
      inserts: [record('rollbacks', slot, 'backup-visible', marker)] });
  }

  async function openRestored(slot) {
    const info = await peek(slot, {});
    if (!info) return null;
    const [marker] = await readRecords(db, [find('rollbacks', slot, 'backup-visible')]);
    if (!marker) return null;
    check(await verifySeal(info.key, 'backup-publication', marker) && marker.body.slot === slot &&
      marker.body.sourceRoot === info.pointer.sourceRoot, 'invalid recovery publication');
    const opened = await open(slot);
    check(opened, 'missing confirmed recovered career');
    return { ...opened, backupId: marker.body.backupId };
  }

  return Object.freeze({ admit, open, submit, historical, close: () => db.close(), ...(archive ? {
    authorizeRollback, authorizeRepairRollback, rollback, backupHistory, publishRestored, openRestored,
    matchesSnapshot(session, digest) { return sessions.get(session)?.handle.header.snapshotDigest === digest; },
    prepareArchive: (session, range) => archive.prepareArchive(writableSession(session), range),
    archive: archive.archive, exportArchive: archive.exportArchive, repairArchive: archive.repairArchive,
  } : { restore }),
    fetchState(session) { const held = sessions.get(session); check(held, 'confirmed session required'); return engine.read(held.handle); },
    issue(session, rows) {
      const held = sessions.get(session);
      check(held && !session.readOnly, 'writable confirmed session required');
      return issueIntent(held.key, session.slot, held.head, rows);
    },
    async query(slot, transactionId) {
      const meter = {}, info = await peek(slot, meter);
      if (!info) return null;
      const { key } = info;
      const [ref] = await readRecords(db, [find('transactions', slot, transactionId)], meter);
      const { pointer } = await peek(slot, meter);
      const head = await loadHead(slot, pointer.id, key, meter);
      validatePointer(head, pointer);
      if (!ref) {
        check(!head.retired.some(branch => branch.transactions.includes(transactionId)), 'missing retired transaction evidence');
        return null;
      }
      const confirmation = await loadConfirmation(slot, ref.requestId, key, meter);
      const receipt = confirmation.refs.find(row => row.transactionId === transactionId);
      check(receipt, 'invalid transaction index entry');
      return { receipt, confirmation, applicability: applicability(head, confirmation), meter };
    },
    async audit(slot, target) {
      const meter = {}, info = await peek(slot, meter);
      check(info, 'missing durable audit root');
      const { key, pointer } = info;
      let head = await loadHead(slot, target ?? pointer.id, key, meter);
      if (!target) validatePointer(head, pointer);
      const tip = head;
      let sections = 0, audited = 0;
      async function auditIndices(proof) {
        const links = indexedRows(slot, proof, null).slice(1);
        const stored = await readRecords(db, links.map(row => row.slice(0, 2)), meter);
        check(links.every((row, i) => same(row[2], stored[i])), 'missing or invalid historical receipt index');
      }
      for (;;) {
        if (head.segment) {
          const rows = await loadSegment(head, key, meter);
          const proof = await loadConfirmation(slot, head.requestId, key, meter);
          check(proof.head === head.anchor.id && proof.segment === head.segment && proof.parent === rows.from &&
            same(proof.refs, rows.rows.map((row, index) => reference(row, rows.start + index))), 'historic segment confirmation mismatch');
          await auditIndices(proof);
          sections++;
          audited += rows.rows.length;
        } else if (head.anchor.header.method === 'full') {
          const proof = await loadConfirmation(slot, head.requestId, key, meter);
          const { handle } = await materialize(head, key, meter);
          const refs = engine.read(handle).receipts.map((row, index) => reference(row, index + 1));
          check(proof.head === head.anchor.id && proof.segment === null && proof.parent === null && same(proof.refs, refs),
            'admitted history confirmation mismatch');
          await auditIndices(proof);
        } else {
          await verifyRollbackReceipt(head, key, meter);
        }
        const { previous } = head.anchor.header;
        if (!previous) break;
        const parent = await loadHead(slot, previous, key, meter);
        check(parent.anchor.header.sequence <= head.anchor.header.sequence && previous !== head.anchor.id, 'invalid audit ancestry');
        head = parent;
      }
      const { handle } = await materialize(tip, key, meter);
      const packet = engine.exportPacket(handle);
      const readBack = await engine.admit(packet.snapshot, { origin: 'recovery-full', epoch: crypto.randomUUID() });
      check(readBack.header.snapshotDigest === packet.header.snapshotDigest, 'full fallback differs from segment playback');
      return { sections, audited, snapshotDigest: readBack.header.snapshotDigest, meter };
    },
  });
}
