import { digestText, JSON_LIMITS, parseStrictJSON, utf8Bytes } from './encoding.js';
import { check } from './incremental-contract.js';

export const CAREER_BACKUP_VERSION = 'shuttle-career-replay-v1';
export const BACKUP_MAX_BYTES = 96 * 1024 * 1024;
const hash = /^[0-9a-f]{64}$/;
const shape = (row, fields) => row && Object.keys(row).length === fields.length && fields.every(key => Object.hasOwn(row, key));

function validateFrame(frame, index) {
  check(hash.test(frame?.digest ?? ''), 'invalid backup frame proof');
  if (frame.kind === 'batch') {
    check(shape(frame, ['kind', 'rows', 'digest']) && Array.isArray(frame.rows) && frame.rows.length > 0 && frame.rows.length <= 16, 'invalid backup batch');
  } else {
    check(frame.kind === 'rollback' && shape(frame, ['kind', 'target', 'digest']) && Number.isSafeInteger(frame.target) &&
      frame.target >= 0 && frame.target <= index, 'invalid backup rollback target');
  }
}

export async function encodeCareerBackup({ sourceRoot, runtimeId, base, baseDigest, frames }) {
  check(typeof base === 'string' && !base.includes('\n') && utf8Bytes(base) <= JSON_LIMITS.maxBytes, 'invalid backup base framing');
  check(hash.test(sourceRoot) && hash.test(baseDigest) && typeof runtimeId === 'string' && runtimeId.length <= 160 && Array.isArray(frames), 'invalid backup source');
  frames.forEach(validateFrame);
  const body = [base, ...frames.map(row => JSON.stringify(row))].join('\n');
  check(utf8Bytes(body) <= BACKUP_MAX_BYTES, 'backup exceeds intake budget');
  const integrity = await digestText('pg5-backup-body', body);
  const header = { version: CAREER_BACKUP_VERSION, sourceRoot, runtimeId, baseDigest, frames: frames.length, integrity };
  const text = `${JSON.stringify(header)}\n${body}\n`;
  check(utf8Bytes(text) <= BACKUP_MAX_BYTES, 'backup exceeds intake budget');
  return text;
}

export async function decodeCareerBackup(text) {
  check(typeof text === 'string' && text.length <= BACKUP_MAX_BYTES && utf8Bytes(text) <= BACKUP_MAX_BYTES, 'backup exceeds intake budget');
  const split = text.indexOf('\n');
  check(split > 0 && split < 4096 && text.endsWith('\n'), 'invalid backup framing');
  const header = parseStrictJSON(text.slice(0, split), { maxBytes: 4096 });
  check(shape(header, ['version', 'sourceRoot', 'runtimeId', 'baseDigest', 'frames', 'integrity']) &&
    header.version === CAREER_BACKUP_VERSION && hash.test(header.sourceRoot) && hash.test(header.baseDigest) &&
    typeof header.runtimeId === 'string' && header.runtimeId.length <= 160 && Number.isSafeInteger(header.frames) && header.frames >= 0,
  'invalid backup format or source');
  const body = text.slice(split + 1, -1);
  check(await digestText('pg5-backup-body', body) === header.integrity, 'backup integrity check failed');
  const [base, ...parts] = body.split('\n');
  check(base && utf8Bytes(base) <= JSON_LIMITS.maxBytes && parts.length === header.frames, 'invalid backup framing');
  const frames = parts.map(part => parseStrictJSON(part));
  frames.forEach(validateFrame);
  const { sourceRoot, runtimeId, baseDigest } = header;
  return { journal: { sourceRoot, runtimeId, base, baseDigest, frames }, backupId: await digestText('pg5-backup-envelope', text) };
}

export async function restoreCareerBackup(store, text, { onProgress } = {}) {
  const { journal, backupId } = await decodeCareerBackup(text);
  const stage = 'recovery-' + crypto.randomUUID();
  const loaded = await store.admit(stage, journal.base, { origin: 'external-full' });
  check(loaded.status === 'committed' && loaded.session.sourceRoot === journal.sourceRoot &&
    store.matchesSnapshot(loaded.session, journal.baseDigest), 'backup source or exact base differs');
  const heads = [loaded.session.id];
  let session = loaded.session;
  for (const [i, frame] of journal.frames.entries()) {
    const parent = session;
    let accepted;
    if (frame.kind === 'batch') accepted = await store.submit(await store.issue(parent, frame.rows));
    else accepted = await store.rollback(await store.authorizeRollback(parent, heads[frame.target]));
    check(accepted.status === 'committed' && store.matchesSnapshot(accepted.session, frame.digest), 'backup differs from exact replay');
    session = accepted.session;
    heads.push(session.id);
    onProgress?.(i + 1, journal.frames.length);
  }
  const publication = await store.publishRestored(session, backupId);
  check(publication.status === 'committed', 'restored slot could not be confirmed');
  return { slot: stage, session, backupId, frames: journal.frames.length };
}

export async function storageStatus(storage, request = false) {
  let persistence = 'unsupported', estimate = {};
  try {
    const query = request ? storage?.persist : storage?.persisted;
    if (typeof query === 'function') persistence = await query.call(storage) ? 'persistent' : request ? 'denied' : 'best-effort';
  } catch { persistence = 'unavailable'; }
  try { estimate = await storage?.estimate?.() ?? {}; } catch { /* Browser estimate is advisory. */ }
  return { persistence, usage: Number.isFinite(estimate.usage) ? estimate.usage : null, quota: Number.isFinite(estimate.quota) ? estimate.quota : null };
}
