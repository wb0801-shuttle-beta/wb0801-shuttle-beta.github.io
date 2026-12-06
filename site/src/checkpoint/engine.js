import { acceptIndividual, verifyIndividualLedger } from '../tournament/individual.js';
import { canonicalJSON, digestJSON, digestText, ENCODING_ID, JSON_LIMITS, parseStrictJSON, utf8Bytes } from './encoding.js';

export const CHECKPOINT_VERSION = 'sd-pg2-checkpoint-v1';
const LEDGER_ENCODING = 'exact-game-json-v1';
const FULL_ORIGINS = ['local-full', 'external-full', 'mature-full', 'recovery-full'];
const RECEIPT_KEYS = ['transactionId', 'parentRevision', 'revision', 'command', 'at', 'proof'];
const hex = /^[0-9a-f]{64}$/;
const token = value => typeof value === 'string' && value.length > 0 && value.length <= 160;
const requireThat = (valid, message) => { if (!valid) throw new RangeError(message); };

const arithmeticTag = () => digestJSON('arithmetic-sample', [
  Math.log1p(1.7) / Math.log1p(3.4), Math.hypot(4.235, 2.61), Math.exp(-.678), Math.sin(1.23),
]);
const identity = state => {
  const { career } = state.development;
  return { careerId: state.careerId, worldId: state.worldId, worldSnapshotId: career.settlement.seedContext.worldSnapshotId,
    ledgerVersion: state.version, schemaVersion: career.schemaVersion, rulesetId: career.rulesetId, parametersId: career.parametersId };
};
const compatible = (left, right) => Object.keys(left).every(key => left[key] === right[key]);
const anchor = value => value && typeof value.id === 'string' && hex.test(value.id) && value.header;

async function receiptsAfter(chain, records, start) {
  for (const [offset, receipt] of records.entries()) chain = await digestJSON('receipt', [chain, start + offset + 1, receipt]);
  return chain;
}

export function createCheckpointEngine({ source, runtimeId, storageAuthority, onMeasure = () => {} } = {}) {
  if (!source || !token(source.id) || !token(runtimeId) || !['sandbox', 'reviewed-world'].includes(source.kind) ||
      !source.genesis || source.genesis.receipts?.length !== 0 || !source.context) throw new TypeError('invalid trusted source profile');
  if (source.kind === 'reviewed-world' && !hex.test(source.pin ?? '')) throw new TypeError('reviewed world source requires trusted pin');
  const { id, kind, genesis, context, pin } = structuredClone(source);
  const profile = identity(genesis);
  const checkpoints = new WeakMap();
  let rootPromise, arithmeticPromise;
  const rootOf = () => rootPromise ??= digestJSON('source', { id, kind, genesis, context }).then(root => {
    requireThat(pin === undefined || pin === root, 'reviewed world source pin mismatch');
    return root;
  });
  const runtime = () => arithmeticPromise ??= arithmeticTag().then(arithmetic => ({ runtimeId, arithmetic }));

  function packetFor(handle) {
    const packet = checkpoints.get(handle);
    requireThat(packet, 'local checkpoint capability required');
    return packet;
  }
  async function issue(packet) {
    const observed = await runtime();
    const meta = Object.freeze({ ...packet.header, clock: Object.freeze({ ...packet.header.clock }), runtime: Object.freeze({ ...packet.header.runtime }) });
    const handle = Object.freeze({ id: packet.id, header: meta, readOnly: !compatible(observed, packet.header.runtime) });
    checkpoints.set(handle, packet);
    return handle;
  }
  async function make(state, lineage) {
    const start = performance.now();
    const snapshot = JSON.stringify(state);
    requireThat(snapshot.length <= JSON_LIMITS.maxBytes && utf8Bytes(snapshot) <= JSON_LIMITS.maxBytes, 'snapshot exceeds checkpoint bytes limit');
    const { career, loads } = state.development;
    const [sourceRoot, observed, snapshotDigest, rngDigest, publicationDigest] = await Promise.all([
      rootOf(), runtime(), digestText('snapshot', snapshot), digestJSON('rng', [career.rng, career.settlement.tasks,
        Object.entries(loads).map(([task, load]) => [task, load.checkpoint.cursor])]), digestJSON('publications', state.rankings?.publications ?? []),
    ]);
    const header = { version: CHECKPOINT_VERSION, encoding: ENCODING_ID, snapshotEncoding: LEDGER_ENCODING, sourceId: id, sourceRoot,
      ...profile, ...lineage, runtime: observed, sequence: state.receipts.length, revision: state.revision,
      parentRevision: state.receipts.at(-1)?.parentRevision ?? null, clock: state.clock, snapshotDigest, rngDigest, publicationDigest };
    const handle = await issue({ id: await digestJSON('header', header), header, snapshot });
    onMeasure({ phase: 'checkpoint', ms: performance.now() - start });
    return handle;
  }

  async function admit(snapshot, { origin, epoch } = {}) {
    requireThat(FULL_ORIGINS.includes(origin) && token(epoch), 'invalid checkpoint admission');
    requireThat(origin !== 'mature-full' || kind === 'reviewed-world', 'mature world source is not approved');
    const parsed = parseStrictJSON(snapshot);
    requireThat(compatible(profile, identity(parsed)), 'checkpoint source profile does not match full input');
    const root = await rootOf();
    const began = performance.now();
    const state = verifyIndividualLedger(parsed, genesis, () => context);
    onMeasure({ phase: 'full-replay', operations: state.receipts.length, ms: performance.now() - began });
    const chainStart = await digestJSON('first-receipt', [root, epoch]);
    const receiptChain = await receiptsAfter(chainStart, state.receipts, 0);
    return make(state, { origin, method: 'full', epoch, admissionEpoch: epoch, previous: null, abandoned: null, receiptChain });
  }

  async function extend(parent, incoming, { sequence, revision, expectedSnapshot } = {}) {
    const packet = packetFor(parent);
    requireThat(!parent.readOnly, 'runtime is incompatible for checkpoint replay');
    requireThat(Array.isArray(incoming) && incoming.length > 0 && sequence === parent.header.sequence + incoming.length &&
      token(revision) && typeof incoming.at(-1)?.revision === 'string' && incoming.at(-1).revision === revision, 'suffix boundary mismatch');
    requireThat(expectedSnapshot === undefined || typeof expectedSnapshot === 'string', 'invalid expected target snapshot');
    const rows = structuredClone(incoming);
    canonicalJSON(rows);
    let state = JSON.parse(packet.snapshot);
    const began = performance.now();
    for (const row of rows) {
      requireThat(row && Object.keys(row).length === RECEIPT_KEYS.length && RECEIPT_KEYS.every(key => Object.hasOwn(row, key)), 'invalid suffix receipt fields');
      const { transactionId, parentRevision, revision: target, command, at, proof } = row;
      requireThat(parentRevision === state.revision, 'suffix parent mismatch');
      const request = { careerId: state.careerId, transactionId, parentRevision, revision: target, command };
      const result = acceptIndividual(state, { request, at, proof }, context);
      requireThat(result.status === 'accepted', `invalid suffix receipt: ${result.code ?? result.status}`);
      requireThat(JSON.stringify(row) === JSON.stringify(result.state.receipts.at(-1)), 'non-exact suffix receipt');
      state = result.state;
    }
    requireThat(compatible(profile, identity(state)) && state.receipts.length === sequence && state.revision === revision, 'suffix target profile or revision mismatch');
    if (expectedSnapshot !== undefined) requireThat(JSON.stringify(state) === expectedSnapshot, 'target snapshot differs from exact replay');
    onMeasure({ phase: 'suffix-replay', operations: rows.length, ms: performance.now() - began });
    const { epoch, admissionEpoch, origin, receiptChain: priorChain } = parent.header;
    const receiptChain = await receiptsAfter(priorChain, rows, parent.header.sequence);
    return make(state, { origin, method: 'suffix', epoch, admissionEpoch, previous: parent.id, abandoned: null, receiptChain });
  }

  async function recover(parent, { epoch, abandoned, ancestry, rollbackTag } = {}, authority) {
    requireThat(storageAuthority !== undefined && authority === storageAuthority, 'storage authority required');
    const packet = packetFor(parent);
    requireThat(!parent.readOnly, 'runtime is incompatible for checkpoint recovery');
    requireThat(token(epoch) && epoch !== parent.header.epoch && anchor(abandoned) && parent.id !== abandoned.id, 'invalid recovery generation');
    const retired = abandoned.header;
    if (ancestry === undefined) {
      requireThat(await digestJSON('header', retired) === abandoned.id && compatible(profile, retired) &&
        retired.sourceRoot === parent.header.sourceRoot && retired.epoch === parent.header.epoch &&
        retired.method === 'suffix' && retired.previous === parent.id && retired.sequence > parent.header.sequence,
      'invalid retired checkpoint anchor');
    } else {
      requireThat(Array.isArray(ancestry) && ancestry.length <= 4096 && hex.test(rollbackTag ?? ''), 'invalid rollback proof');
      const trail = [abandoned, ...ancestry, parent];
      requireThat(new Set(trail.map(item => item?.id)).size === trail.length, 'cyclic rollback proof');
      for (const [i, step] of trail.slice(0, -1).entries()) {
        const upstream = trail[i + 1];
        requireThat(anchor(step) && anchor(upstream) && step.header.previous === upstream.id &&
          step.header.sequence >= upstream.header.sequence && compatible(profile, step.header) &&
          step.header.sourceRoot === parent.header.sourceRoot && await digestJSON('header', step.header) === step.id,
        'rollback proof does not follow confirmed ancestry');
      }
    }
    const { admissionEpoch, origin, receiptChain } = parent.header;
    return make(JSON.parse(packet.snapshot), { origin, method: 'restore', epoch, admissionEpoch, previous: parent.id,
      abandoned: abandoned.id, receiptChain, ...(rollbackTag === undefined ? {} : { rollbackTag }) });
  }

  async function openStored(packet, trusted, authority, { parent, abandoned } = {}) {
    requireThat(storageAuthority !== undefined && authority === storageAuthority, 'storage authority required');
    requireThat(anchor(trusted), 'missing trusted checkpoint anchor');
    requireThat(packet?.id === trusted.id && typeof packet.snapshot === 'string' && packet.snapshot.length <= JSON_LIMITS.maxBytes,
      'checkpoint snapshot or ID mismatch');
    const header = trusted.header;
    requireThat(header.version === CHECKPOINT_VERSION && header.encoding === ENCODING_ID && header.snapshotEncoding === LEDGER_ENCODING &&
      header.sourceId === id && header.sourceRoot === await rootOf() && compatible(profile, header), 'incompatible checkpoint profile');
    requireThat(canonicalJSON(packet.header) === canonicalJSON(header) && await digestJSON('header', header) === trusted.id, 'checkpoint header mismatch');
    if (header.method === 'full') {
      requireThat(header.previous === null && header.abandoned === null && header.epoch === header.admissionEpoch, 'invalid first checkpoint lineage');
    } else {
      requireThat(anchor(parent) && parent.id === header.previous && await digestJSON('header', parent.header) === parent.id &&
        compatible(profile, parent.header) && parent.header.sourceRoot === header.sourceRoot && parent.header.origin === header.origin &&
        parent.header.admissionEpoch === header.admissionEpoch, 'missing or invalid checkpoint parent');
      if (header.method === 'suffix') {
        requireThat(header.abandoned === null && header.epoch === parent.header.epoch && header.sequence > parent.header.sequence, 'invalid suffix lineage');
      } else {
        requireThat(header.method === 'restore' && header.epoch !== parent.header.epoch && header.sequence === parent.header.sequence &&
          header.revision === parent.header.revision && header.receiptChain === parent.header.receiptChain &&
          header.snapshotDigest === parent.header.snapshotDigest && anchor(abandoned) && abandoned.id === header.abandoned &&
          await digestJSON('header', abandoned.header) === abandoned.id && compatible(profile, abandoned.header) &&
          abandoned.header.sourceRoot === header.sourceRoot, 'invalid recovery lineage');
      }
    }
    requireThat(utf8Bytes(packet.snapshot) <= JSON_LIMITS.maxBytes && await digestText('snapshot', packet.snapshot) === header.snapshotDigest,
      'checkpoint snapshot digest mismatch');
    return issue({ id: trusted.id, header: structuredClone(header), snapshot: packet.snapshot });
  }

  return Object.freeze({ admit, extend, recover, openStored, read: handle => JSON.parse(packetFor(handle).snapshot),
    exportPacket: handle => structuredClone(packetFor(handle)) });
}
