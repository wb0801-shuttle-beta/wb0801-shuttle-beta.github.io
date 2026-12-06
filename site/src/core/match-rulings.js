// M5.1 classifies the official disposition separately from the score that
// actually occurred. This wire schema is also used when admitting receipts.
export const MATCH_RULING_VERSION = 1;
const reasons = Object.freeze({
  'withdrawal-before-start': ['withdrawn', 'medical-ineligible'],
  'no-show': ['not-present'],
  'retirement-in-match': ['medical-retirement'],
  'other-interruption': ['disqualification', 'referee-termination'],
  'cancelled': ['event-cancelled', 'venue-unavailable', 'no-eligible-entrants'],
  'suspended': ['court-safety', 'venue-unavailable'],
  'resumed': ['court-cleared'],
  'medical-continued': ['medical-cleared'],
});
const beforeOnly = ['withdrawal-before-start', 'no-show'];
const terminal = [...beforeOnly, 'retirement-in-match', 'other-interruption', 'cancelled'];
const side = value => value === 0 || value === 1;
const count = value => Number.isSafeInteger(value) && value >= 0;
const text = value => typeof value === 'string' && /^[a-zA-Z0-9:._/-]{1,160}$/.test(value);
const fields = (value, names) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
const scorePair = value => Array.isArray(value) && value.length === 2 && Array.from(value).every(n => count(n) && n <= 21);
const intervals = [null, 'mid-game', 'between-games'];

export const isMatchRuling = command => command?.type === 'rule-match';
export const terminalRuling = ruling => terminal.includes(ruling.kind);
export const resultingMatchStatus = ruling => ruling.kind === 'cancelled' ? 'cancelled' : terminalRuling(ruling) ? 'adjudicated' :
  ruling.kind === 'suspended' ? 'suspended' : 'live';

export function rulingBoundary(state) {
  return { seq: state.seq, timeMs: state.timeMs, phase: state.phase, interval: state.interval,
    games: state.score.games.map(game => [...game]), points: [...state.score.points] };
}

export function validMatchRuling(ruling) {
  if (!fields(ruling, ['version', 'kind', 'reason', 'officialId', 'side', 'at', 'medical']) ||
      ruling.version !== MATCH_RULING_VERSION || !Object.hasOwn(reasons, ruling.kind) ||
      !reasons[ruling.kind].includes(ruling.reason) || !text(ruling.officialId)) return false;
  const { kind, at, medical } = ruling;
  if (beforeOnly.includes(kind) && at !== null || at === null && !beforeOnly.includes(kind) && kind !== 'cancelled') return false;
  if (at !== null && (!fields(at, ['seq', 'timeMs', 'phase', 'interval', 'games', 'points']) || !count(at.seq) ||
      !Number.isFinite(at.timeMs) || at.timeMs < 0 || at.timeMs > 5e8 || !['serve', 'flight', 'setup'].includes(at.phase) ||
      !intervals.includes(at.interval) || (at.interval !== null && at.phase !== 'setup') ||
      !Array.isArray(at.games) || at.games.length > 2 || !Array.from(at.games).every(scorePair) || !scorePair(at.points))) return false;
  if (!Array.isArray(medical) || medical.length > 4 || (medical.length && !['medical-continued', 'retirement-in-match'].includes(kind))) return false;
  if (!medical.every(row => fields(row, ['athleteId', 'injuryId', 'severity', 'region', 'taskId']) &&
      [row.athleteId, row.injuryId, row.region, row.taskId].every(text) &&
      ['discomfort', 'mild', 'moderate', 'severe'].includes(row.severity)) ||
      new Set(medical.map(row => row.athleteId)).size !== medical.length) return false;
  if (kind === 'retirement-in-match') return medical.length > 0 && (side(ruling.side) || ruling.side === null) && at.seq > 0 && at.phase === 'setup';
  if (kind === 'medical-continued') return ruling.side === null && at.seq > 0 && at.phase === 'setup' &&
    medical.every(row => ['discomfort', 'mild'].includes(row.severity));
  if (beforeOnly.includes(kind)) return side(ruling.side);
  if (kind === 'other-interruption') return (side(ruling.side) || ruling.side === null) && at.seq > 0;
  return ruling.side === null;
}

export function rulingFitsMatch(ruling, priorStatus, physical) {
  if (priorStatus === 'planned') return ruling.at === null;
  if (priorStatus !== 'live' && priorStatus !== 'suspended') return false;
  if (!ruling.at || (priorStatus === 'suspended' ? !['resumed', 'cancelled'].includes(ruling.kind) : ruling.kind === 'resumed')) return false;
  const { at } = ruling;
  if (physical?.type === 'start-match') return at.seq === 0 && at.timeMs === 0 && at.phase === 'serve' &&
    at.interval === null && at.games.length === 0 && at.points.every(point => point === 0);
  const boundary = physical?.boundary;
  return Boolean(boundary && at.seq === boundary.toSeq && at.timeMs === boundary.timeMs &&
    at.phase === boundary.phase && at.interval === boundary.interval);
}
