import { digestJSON, JSON_LIMITS } from './encoding.js';
import { check, seal, verifySeal } from './incremental-contract.js';

export const ARCHIVE_VERSION = 'sd-pg4-archive-v1';
export const SHARED_CHECKPOINT_VERSION = 'sd-pg4-shared-checkpoint-v1';
export const ARCHIVE_BATCH = 32;
const minChunk = 4096, maxChunk = 32768, mask = 8191;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const hex = /^[0-9a-f]{64}$/;
const gear = new Uint32Array(256);
let seed = 0x10239ea7;
for (let i = 0; i < gear.length; i++) {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  gear[i] = seed;
}

async function chunkHash(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
}

// Content-defined boundaries resynchronize after insertion, unlike fixed byte offsets.
export async function encodeCheckpoint(key, slot, { id, header, snapshot }) {
  const bytes = encoder.encode(snapshot);
  check(bytes.length > 0 && bytes.length <= JSON_LIMITS.maxBytes, 'invalid checkpoint byte length');
  const slices = [];
  let hash = 0, start = 0;
  for (let i = 0; i < bytes.length; i++) {
    hash = ((hash << 1) + gear[bytes[i]]) >>> 0;
    const length = i + 1 - start;
    if (length >= minChunk && ((hash & mask) === 0 || length >= maxChunk)) {
      slices.push(bytes.slice(start, i + 1));
      start = i + 1;
      hash = 0;
    }
  }
  if (start < bytes.length) slices.push(bytes.slice(start));
  const ids = await Promise.all(slices.map(chunkHash));
  const refs = ids.map((digest, i) => [digest, slices[i].length]);
  const chunks = [...new Map(ids.map((digest, i) => [digest, slices[i]]))];
  const manifest = await seal(key, 'shared-checkpoint', { version: SHARED_CHECKPOINT_VERSION, slot, id, header, bytes: bytes.length, refs });
  return { manifest, chunks };
}

export async function reconstructCheckpoint(key, slot, id, signed, load) {
  check(await verifySeal(key, 'shared-checkpoint', signed) && signed.body.version === SHARED_CHECKPOINT_VERSION &&
    signed.body.slot === slot && signed.body.id === id, 'missing or invalid shared checkpoint manifest');
  const { header, bytes, refs } = signed.body;
  check(Number.isSafeInteger(bytes) && bytes > 0 && bytes <= JSON_LIMITS.maxBytes && Array.isArray(refs) &&
    refs.length > 0 && refs.length <= Math.ceil(bytes / minChunk) && refs.every(([digest, size], index) =>
      hex.test(digest) && Number.isSafeInteger(size) && size >= (index === refs.length - 1 ? 1 : minChunk) && size <= maxChunk) &&
    refs.reduce((length, [, size]) => length + size, 0) === bytes, 'invalid shared checkpoint chunk bounds');
  const unique = [...new Set(refs.map(([digest]) => digest))];
  const raw = await load(unique);
  check(raw.length === unique.length && await Promise.all(raw.map(async (chunk, i) =>
    chunk instanceof Uint8Array && chunk.byteLength <= maxChunk && await chunkHash(chunk) === unique[i])).then(rows => rows.every(Boolean)),
  'missing or corrupt shared checkpoint chunk');
  const table = new Map(unique.map((digest, i) => [digest, raw[i]]));
  const array = new Uint8Array(bytes);
  let offset = 0;
  for (const [digest, size] of refs) {
    const chunk = table.get(digest);
    check(chunk.byteLength === size, 'shared checkpoint chunk size mismatch');
    array.set(chunk, offset);
    offset += size;
  }
  return { id, header, snapshot: decoder.decode(array) };
}

export const archiveIdentity = (slot, sourceRoot, ids) => digestJSON('pg4-archive-id', [slot, sourceRoot, ids]);
function ranges(rows) {
  return Array.isArray(rows) && rows.length > 0 && rows.length <= ARCHIVE_BATCH && new Set(rows.map(row => row.id)).size === rows.length &&
    rows.every((row, i) => typeof row.id === 'string' && row.id && typeof row.from === 'string' && typeof row.to === 'string' &&
      Number.isSafeInteger(row.start) && row.start > 0 && Number.isSafeInteger(row.end) && row.end >= row.start &&
      Number.isSafeInteger(row.bytes) && row.bytes > 0 && row.bytes <= 1024 * 1024 &&
      (i === 0 || rows[i - 1].end + 1 === row.start && rows[i - 1].to === row.from));
}

export async function sealArchive(key, { slot, sourceRoot, coveredBy, epoch, rows }) {
  check(ranges(rows), 'invalid archive range');
  const id = await archiveIdentity(slot, sourceRoot, rows.map(row => row.id));
  return seal(key, 'archive-index', { version: ARCHIVE_VERSION, slot, sourceRoot, coveredBy, epoch, id,
    start: rows[0].start, end: rows.at(-1).end, rows });
}

export async function verifyArchive(key, slot, signed) {
  check(await verifySeal(key, 'archive-index', signed) && signed.body.slot === slot && signed.body.version === ARCHIVE_VERSION, 'invalid local archive index');
  const { rows, id, sourceRoot, start, end } = signed.body;
  check(ranges(rows) && start === rows[0].start && end === rows.at(-1).end &&
    id === await archiveIdentity(slot, sourceRoot, rows.map(row => row.id)), 'invalid archive range or index identity');
  return signed.body;
}

export async function walkConfirmedAncestry(head, target, load) {
  const chain = [], seen = new Set();
  while (head) {
    check(!seen.has(head.anchor.id) && chain.length < 4096, 'invalid or excessive historical chain');
    seen.add(head.anchor.id);
    chain.push(head);
    if (head.anchor.id === target || !head.anchor.header.previous) break;
    head = await load(head.slot, head.anchor.header.previous);
  }
  check(chain.at(-1)?.anchor.id === target, 'historical endpoint is outside confirmed ancestry');
  return chain;
}
