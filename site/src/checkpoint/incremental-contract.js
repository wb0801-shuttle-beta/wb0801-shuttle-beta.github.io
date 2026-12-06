import { canonicalJSON, digestJSON, utf8Bytes } from './encoding.js';

export const INCREMENTAL_VERSION = 'sd-pg3-log-v1';
export const DEFAULT_CADENCE = Object.freeze({ operations: 8, bytes: 256 * 1024 });
export const MAX_BATCH = 16;
const encoder = new TextEncoder();
const hex = /^[0-9a-f]{64}$/;
const keys = ['transactionId', 'parentRevision', 'revision', 'command', 'at', 'proof'];
const exactFields = (row, fields) => row && Object.keys(row).length === fields.length && fields.every(key => Object.hasOwn(row, key));
const macKey = { name: 'HMAC', hash: 'SHA-256', length: 256 };
const content = (domain, payload) => encoder.encode(`${INCREMENTAL_VERSION}/${domain}\0${canonicalJSON(payload)}`);
const bytesToHex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const hexToBytes = value => Uint8Array.from(value.match(/../g), pair => Number.parseInt(pair, 16));
export const check = (condition, reason) => { if (!condition) throw new RangeError(reason); };
export const rowBytes = value => value instanceof Uint8Array ? value.byteLength : value === undefined ? 0 : utf8Bytes(JSON.stringify(value));
export const createStorageKey = () => crypto.subtle.generateKey(macKey, false, ['sign', 'verify']);

export async function seal(key, domain, body) {
  const tag = await crypto.subtle.sign('HMAC', key, content(domain, body));
  return { body, tag: bytesToHex(tag) };
}
export async function verifySeal(key, domain, value) {
  return Boolean(key && exactFields(value, ['body', 'tag']) && hex.test(value.tag) &&
    await crypto.subtle.verify('HMAC', key, hexToBytes(value.tag), content(domain, value.body)));
}

export function headPointer(head) {
  const { sourceRoot, epoch, sequence, revision } = head.anchor.header;
  return { id: head.anchor.id, sourceRoot, epoch, sequence, revision };
}

function intentBytes(body) {
  return { ...body, rows: JSON.stringify(body.rows) };
}

function validateRows(parentRevision, rows) {
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= MAX_BATCH, 'invalid request batch size');
  const ids = new Set();
  for (const row of rows) {
    check(exactFields(row, keys) && row.parentRevision === parentRevision && typeof row.transactionId === 'string' &&
      typeof row.revision === 'string' && !ids.has(row.transactionId), 'invalid request receipt or parent revision');
    ids.add(row.transactionId);
    parentRevision = row.revision;
  }
}

export async function issueIntent(key, slot, head, rows) {
  const { id: parent, sourceRoot, epoch, sequence, revision: parentRevision } = headPointer(head);
  const isolated = structuredClone(rows);
  validateRows(parentRevision, isolated);
  canonicalJSON(isolated);
  const body = { version: INCREMENTAL_VERSION, slot, sourceRoot, epoch, parent, sequence, parentRevision, rows: isolated };
  const proof = await seal(key, 'intent', intentBytes(body));
  return { id: await digestJSON('pg3-intent-id', proof.body), body, tag: proof.tag };
}

export async function verifyIntent(key, raw) {
  const intent = structuredClone(raw);
  check(exactFields(intent, ['id', 'body', 'tag']) && exactFields(intent.body,
    ['version', 'slot', 'sourceRoot', 'epoch', 'parent', 'sequence', 'parentRevision', 'rows']) &&
    intent.body.version === INCREMENTAL_VERSION, 'invalid request intent protocol');
  validateRows(intent.body.parentRevision, intent.body.rows);
  const body = intentBytes(intent.body);
  check(await verifySeal(key, 'intent', { body, tag: intent.tag }) && await digestJSON('pg3-intent-id', body) === intent.id,
    'request intent authentication failed');
  return intent;
}

// Only these existing, externally meaningful settlement sources are fenced across discarded generations.
export function logicalEffect(command) {
  if (command?.type==='m7-found') return 'club/founding-permit';
  if (['m7-sign','r-sign'].includes(command?.type) && typeof command.candidateId==='string') return 'club/contract/'+command.candidateId;
  if (command?.type==='r-draw' && command.special===true) return 'recruitment/intro-guarantee';
  if (command?.type==='r-activate') return 'recruitment/activation';
  if (command?.type !== 'ranking') return null;
  const { kind, projectId, editionId } = command.action ?? {};
  if (kind === 'settle-project' && typeof projectId === 'string') return `ranking/project/${projectId}`;
  if (kind === 'settle-team' && typeof editionId === 'string') return `ranking/team/${editionId}`;
  return null;
}

export function applicability(head, confirmed) {
  const { epoch, sequence } = head.anchor.header;
  const cutoff = confirmed.epoch === epoch ? sequence : head.lineage.find(row => row.epoch === confirmed.epoch)?.through;
  return confirmed.through <= cutoff ? 'current' : 'retired';
}

export function classifyKnown(head, known, requestId) {
  const result = { confirmation: known, applicability: applicability(head, known) };
  return { status: requestId === known.requestId ? 'already-confirmed' : 'transaction-conflict', ...result };
}

export const shouldCheckpoint = ({ count, bytes }, cadence = DEFAULT_CADENCE) => count >= cadence.operations || bytes >= cadence.bytes;
