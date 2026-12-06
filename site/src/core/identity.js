export const GENERATION = 'sd-career-v2';
export const SCHEMA_VERSION = 1;
export { describeWeek, WEEKS_PER_SEASON } from './time.js';

export const ENTITY_COLLECTIONS = Object.freeze({
  athlete: 'athletes', club: 'clubs', association: 'associations', event: 'events',
  entry: 'registrations', match: 'matches', contract: 'contracts', training: 'training',
  award: 'awards', ledger: 'ledger', history: 'history',
});

export const CATEGORIES = Object.freeze(['MS', 'WS', 'MD', 'WD', 'XD']);
const PAIR_CATEGORIES = Object.freeze(['MD', 'WD', 'XD']);

export function isToken(value) {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value) && value !== '0'.repeat(32);
}

export function isCareerId(value) {
  return typeof value === 'string' && value.startsWith('sd:c:') && isToken(value.slice(5));
}

export function createCareerId(token) {
  if (!isToken(token)) throw new TypeError('expected a nonzero lowercase 128-bit career token');
  return 'sd:c:' + token;
}

function validSerial(value) {
  return Number.isSafeInteger(value) && value > 0 && value < Number.MAX_SAFE_INTEGER;
}

export function createEntityId(careerId, kind, serial) {
  if (!isCareerId(careerId) || typeof kind !== 'string' || !Object.hasOwn(ENTITY_COLLECTIONS, kind) || !validSerial(serial)) {
    throw new TypeError('invalid career, entity kind or serial');
  }
  return kind + ':' + careerId.slice(5) + ':' + serial;
}

export function readEntitySerial(careerId, kind, id) {
  if (!isCareerId(careerId) || typeof kind !== 'string' || !Object.hasOwn(ENTITY_COLLECTIONS, kind) || typeof id !== 'string') return null;
  const prefix = kind + ':' + careerId.slice(5) + ':';
  if (!id.startsWith(prefix)) return null;
  const suffix = id.slice(prefix.length), serial = Number(suffix);
  return validSerial(serial) && String(serial) === suffix ? serial : null;
}

export function isPairCategory(category) {
  return PAIR_CATEGORIES.includes(category);
}

export function createPairId(careerId, category, firstAthleteId, secondAthleteId) {
  const first = readEntitySerial(careerId, 'athlete', firstAthleteId);
  const second = readEntitySerial(careerId, 'athlete', secondAthleteId);
  if (!isPairCategory(category) || first === null || second === null || first === second) {
    throw new TypeError('expected a doubles category and two distinct athletes in this career');
  }
  return ['pair', careerId.slice(5), category, Math.min(first, second), Math.max(first, second)].join(':');
}

export function isPairId(careerId, value) {
  if (!isCareerId(careerId) || typeof value !== 'string') return false;
  const prefix = 'pair:' + careerId.slice(5) + ':';
  if (!value.startsWith(prefix)) return false;
  const [category, low, high, extra] = value.slice(prefix.length).split(':');
  const first = Number(low), second = Number(high);
  return extra === undefined && isPairCategory(category) && validSerial(first) && validSerial(second) &&
    String(first) === low && String(second) === high && first < second;
}

export function careerStorageKeys(careerId) {
  if (!isCareerId(careerId)) throw new TypeError('invalid career ID');
  const prefix = 'shuttle-dynasty:career-v2:';
  const career = prefix + careerId.slice(5);
  return Object.freeze({ primary: career + ':primary', recovery: career + ':recovery', currentCareer: prefix + 'current' });
}
