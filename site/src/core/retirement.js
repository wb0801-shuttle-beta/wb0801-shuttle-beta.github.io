import { ATTRIBUTE_KEYS, isRatingVector } from './attributes.js';
import { CATEGORIES } from './identity.js';
import { readAthleteBody } from './physique.js';
import { isAbsoluteWeek } from './time.js';
import { exact, isRecord } from './transaction-data.js';

const sourceId = value => typeof value === 'string' && value.trim().length > 0;
const counter = value => Number.isSafeInteger(value) && value >= 0;
const recordSources = values => Array.isArray(values) && values.length > 0 &&
  values.every(sourceId) && new Set(values).size === values.length;

// Prepares adjacent updates for a future career transaction. It never infers or triggers retirement.
export function prepareRetirement(athlete, absoluteWeek, decision, evidence = {}) {
  if (athlete?.status !== 'active' || !sourceId(athlete.id) || !['player', 'ai'].includes(decision)) {
    throw new TypeError('an active athlete and explicit retirement decision are required');
  }
  const allowed = ['ratingHistory', 'rankingHighs', 'honors', 'record', 'opponents'];
  if (!isRecord(evidence) || Object.keys(evidence).some(key => !allowed.includes(key))) throw new TypeError('invalid retirement evidence');
  const body = readAthleteBody(athlete, absoluteWeek);
  const observedWeek = week => isAbsoluteWeek(week) && week >= athlete.bornAtWeek && week <= absoluteWeek;
  const history = evidence.ratingHistory ?? [];
  if (!Array.isArray(history) || !Array.from(history).every((row, index) =>
    exact(row, ['absoluteWeek', 'ratings']) && observedWeek(row.absoluteWeek) && isRatingVector(row.ratings) &&
    (index === 0 || row.absoluteWeek >= history[index - 1].absoluteWeek))) throw new TypeError('invalid rating history');
  const dated = (rows, fields, valid) => rows == null || (Array.isArray(rows) &&
    Array.from(rows).every(row => exact(row, [...fields, 'absoluteWeek', 'sourceId']) &&
      observedWeek(row.absoluteWeek) && sourceId(row.sourceId) && valid(row)));
  const { rankingHighs = null, honors = null, record = null, opponents = null } = evidence;
  if (!dated(rankingHighs, ['category', 'rank'], row => CATEGORIES.includes(row.category) && counter(row.rank) && row.rank > 0) ||
      !dated(honors, ['name'], row => sourceId(row.name)) ||
      (record !== null && (!exact(record, ['wins', 'losses', 'sourceIds']) || !counter(record.wins) ||
        !counter(record.losses) || !recordSources(record.sourceIds))) ||
      (opponents !== null && (!Array.isArray(opponents) || !Array.from(opponents).every(row =>
        exact(row, ['athleteId', 'wins', 'losses', 'sourceIds']) && sourceId(row.athleteId) && row.athleteId !== athlete.id &&
        counter(row.wins) && counter(row.losses) && recordSources(row.sourceIds))))) throw new TypeError('invalid career evidence');

  const ratingHistory = structuredClone(history);
  if (athlete.ratings !== undefined) {
    if (!isRatingVector(athlete.ratings)) throw new TypeError('invalid athlete ratings');
    const previous = ratingHistory.at(-1);
    if (previous?.absoluteWeek !== absoluteWeek || ATTRIBUTE_KEYS.some(key => previous.ratings[key] !== athlete.ratings[key])) {
      ratingHistory.push({ absoluteWeek, ratings: { ...athlete.ratings } });
    }
  }
  const snapshot = {
    name: athlete.name, bornAtWeek: athlete.bornAtWeek, sex: body.sex, hand: body.hand,
    associationId: athlete.associationId, appearance: body.appearance, heightMm: body.heightMm,
    adultTargetHeightMm: body.adultTargetHeightMm,
  };
  const archive = {
    athleteId: athlete.id, retiredAtWeek: absoluteWeek, ageYears: body.ageYears, ageWeek: body.ageWeek, decision,
    snapshot, ratingHistory: ratingHistory.length ? ratingHistory : null,
    ...structuredClone({ rankingHighs, honors, record, opponents }),
  };
  return {
    athlete: { ...structuredClone(athlete), status: 'retired' }, archive,
    coachCandidate: { athleteId: athlete.id, retiredAtWeek: absoluteWeek, coachingAbility: null,
      careerEvidence: { athleteId: athlete.id, archiveAtWeek: absoluteWeek } },
  };
}
