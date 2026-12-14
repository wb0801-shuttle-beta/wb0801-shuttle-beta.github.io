import {PAGE_FORMAT,readPages,writePages} from './hot-pages.js';
import { ARCHIVE_BATCH, encodeCheckpoint, reconstructCheckpoint, sealArchive, verifyArchive, walkConfirmedAncestry } from './archive-format.js';
import { check, rowBytes, seal, verifySeal } from './incremental-contract.js';
import { readRecords, same, storageKey } from './incremental-db.js';

const item = (table, slot, id, row) => [table, storageKey(slot, id), row];
const scoped = (table, slot, id) => [table, storageKey(slot, id)];

export function archiveChannel({ db, peek, loadHead, materialize, segmentDigest, nativeFault, publish }) {
  const read = (table, slot, id, meter) => readRecords(db, [scoped(table, slot, id)], meter).then(([value]) => value);

  async function checkpointWrites(slot, secret, packet) {
    const encode = packet.header.snapshotEncoding === PAGE_FORMAT ? writePages : encodeCheckpoint;
    const { manifest, chunks } = await encode(secret, slot, packet);
    return { inserts: [item('checkpoints', slot, packet.id, manifest)],
      shared: chunks.map(([digest, bytes]) => item('chunks', slot, digest, bytes)) };
  }

  async function checkpointRead(slot, secret, id, meter) {
    const meta = await read('checkpoints', slot, id, meter);
    const decode = meta?.body?.version === PAGE_FORMAT ? readPages : reconstructCheckpoint;
    return decode(secret, slot, id, meta, refs => readRecords(db, refs.map(ref => scoped('chunks', slot, ref)), meter));
  }

  async function trustedIndex(slot, secret, id, meter) {
    const signed = await read('archives', slot, id, meter);
    const manifest = await verifyArchive(secret, slot, signed);
    check(manifest.id === id, 'archive ID does not match index');
    return { signed, manifest };
  }

  async function checkBody(value, ref) {
    check(value && value.from === ref.from && value.to === ref.to && value.start === ref.start && value.end === ref.end &&
      rowBytes(value) === ref.bytes && await segmentDigest(value) === ref.id, 'missing or damaged cold segment');
    return value;
  }

  async function segmentRead(head, secret, meter) {
    const { slot, segment } = head;
    const [hot, link] = await readRecords(db, [scoped('segments', slot, segment), scoped('coldIndex', slot, segment)], meter);
    if (!link) return hot;
    check(!hot, 'segment has competing hot and cold authorities');
    const { manifest } = await trustedIndex(slot, secret, link.archiveId, meter);
    const ref = manifest.rows.find(row => row.id === segment);
    check(ref && manifest.sourceRoot === head.anchor.header.sourceRoot && manifest.epoch === head.anchor.header.epoch,
      'cold segment has invalid source or range');
    return checkBody(await read('coldSegments', slot, segment, meter), ref);
  }

  const coveredChain = (head, secret, meter, farthest) => walkConfirmedAncestry(head, farthest,
    (slot, id) => loadHead(slot, id, secret, meter));

  async function prepareArchive(held, { first, last } = {}) {
    const { head, key: secret } = held;
    const meter = {};
    const cover = await loadHead(head.slot, head.checkpoint, secret, meter);
    await coveredChain(cover, secret, meter, last);
    await materialize(cover, secret, meter);
    const end = await loadHead(head.slot, last, secret, meter);
    const range = (await coveredChain(end, secret, meter, first)).reverse();
    check(range.length <= ARCHIVE_BATCH && range.every(entry => entry.segment && entry.anchor.header.epoch === end.anchor.header.epoch),
      'archive range crosses a generation, empty segment or batch limit');
    const rows = await Promise.all(range.map(async entry => {
      const value = await segmentRead(entry, secret, meter);
      check(value && await segmentDigest(value) === entry.segment, 'missing or invalid archive source segment');
      return { id: entry.segment, from: value.from, to: value.to, start: value.start, end: value.end, bytes: rowBytes(value) };
    }));
    const index = await sealArchive(secret, { slot: head.slot, sourceRoot: cover.anchor.header.sourceRoot, coveredBy: cover.anchor.id,
      epoch: end.anchor.header.epoch, rows });
    const approval = await seal(secret, 'archive-plan', { slot: head.slot, parent: head.anchor.id, index });
    return { approval, meter };
  }

  async function archive(approval, fault) {
    const meter = {}, slot = approval?.body?.slot;
    const info = await peek(slot, meter);
    check(info && await verifySeal(info.key, 'archive-plan', approval), 'local archive approval required');
    const { pointer, key: secret } = info, { parent, index } = approval.body;
    const manifest = await verifyArchive(secret, slot, index);
    const { id, rows } = manifest;
    check(manifest.sourceRoot === pointer.sourceRoot, 'archive source root mismatch');
    const existing = await read('archives', slot, id, meter);
    if (existing) {
      const prior = await verifyArchive(secret, slot, existing);
      check(prior.id === id && same(prior.rows, rows), 'archive request conflicts with prior range');
      return { status: 'already-archived', archiveId: id, meter };
    }
    if (pointer.id !== parent) return { status: 'conflict', meter };
    const hotKeys = rows.map(ref => scoped('segments', slot, ref.id));
    const raw = await readRecords(db, hotKeys, meter);
    if (raw.some(value => value === undefined)) {
      // A concurrent archive can commit between preparation and reading the raw bodies.
      const peer = await read('archives', slot, id, meter);
      if (peer && same((await verifyArchive(secret, slot, peer)).rows, rows)) return { status: 'already-archived', archiveId: id, meter };
      check(false, 'archive source is missing or already moved by a different range');
    }
    await Promise.all(rows.map((ref, i) => checkBody(raw[i], ref)));
    const inserts = [item('archives', slot, id, index), ...rows.flatMap((ref, i) => [
      item('coldIndex', slot, ref.id, { archiveId: id }), item('coldSegments', slot, ref.id, raw[i]),
    ])];
    const special = nativeFault(fault);
    if (special?.kind === 'before-cas') await special.wait();
    const result = await publish({ slot, parent: pointer, pointer, inserts, identityChecks: inserts.map(row => row.slice(0, 2)),
      guards: hotKeys.map((pair, i) => [...pair, raw[i]]), removals: hotKeys }, special);
    if (result.status !== 'committed') {
      const peer = await read('archives', slot, id, meter);
      if (peer && same((await verifyArchive(secret, slot, peer)).rows, rows)) return { status: 'already-archived', archiveId: id, meter };
      return { ...result, meter };
    }
    return { ...result, archiveId: id, meter };
  }

  async function exportArchive(slot, id) {
    const meter = {}, info = await peek(slot, meter);
    check(info, 'no trustworthy career for archive export');
    const { signed, manifest } = await trustedIndex(slot, info.key, id, meter);
    const parts = await readRecords(db, manifest.rows.map(ref => scoped('coldSegments', slot, ref.id)), meter);
    await Promise.all(manifest.rows.map((ref, i) => checkBody(parts[i], ref)));
    return { backup: { index: signed, parts }, meter };
  }

  async function repairArchive(slot, expected, backup) {
    const meter = {}, info = await peek(slot, meter);
    if (!info || info.pointer.id !== expected) return { status: 'conflict', meter };
    const { pointer, key: secret } = info;
    const copy = structuredClone(backup);
    const { signed, manifest } = await trustedIndex(slot, secret, copy?.index?.body?.id, meter);
    check(same(signed, copy.index) && pointer.sourceRoot === manifest.sourceRoot && Array.isArray(copy.parts) &&
      copy.parts.length === manifest.rows.length, 'external archive cannot establish trust');
    await Promise.all(manifest.rows.map((ref, i) => checkBody(copy.parts[i], ref)));
    const keys = manifest.rows.map(ref => scoped('coldSegments', slot, ref.id));
    const links = manifest.rows.map(ref => scoped('coldIndex', slot, ref.id));
    const before = await readRecords(db, [...keys, ...links], meter);
    const n = keys.length;
    check(before.slice(n).every(link => link?.archiveId === manifest.id), 'missing local cold index');
    const changes = keys.map((pair, i) => ({ pair, old: before[i], part: copy.parts[i] })).filter(row => !same(row.old, row.part));
    if (!changes.length) return { status: 'already-intact', meter };
    const guards = [...changes.map(row => [...row.pair, row.old]), ...links.map((pair, i) => [...pair, before[n + i]]),
      item('archives', slot, manifest.id, signed)];
    const result = await publish({ slot, parent: pointer, pointer, guards,
      inserts: changes.filter(row => row.old !== undefined).map(row => item('archiveRepairs', slot, crypto.randomUUID(),
        { archiveId: manifest.id, segmentKey: row.pair[1], damaged: row.old })),
      replacements: changes.map(row => [...row.pair, row.part]) });
    return { ...result, meter, repaired: result.status === 'committed' ? changes.length : 0 };
  }

  return { historyFormat: PAGE_FORMAT, checkpointWrites, checkpointRead, segmentRead, coveredChain, prepareArchive, archive, exportArchive, repairArchive };
}
