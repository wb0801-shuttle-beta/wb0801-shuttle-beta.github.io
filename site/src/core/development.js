import { ATTRIBUTE_DICTIONARY, ATTRIBUTE_KEYS, isCareerRating, isRatingVector, ratingFromTicks, ratingToTicks,
  RATING_SCALE, STARTER_PARAMETERS } from './attributes.js';
import { AGE_CAPACITY_TRIAL, readAgeCapacity } from './age-capacity.js';
import { isAbsoluteWeek, WEEKS_PER_SEASON } from './time.js';
import { exact, isRecord } from './transaction-data.js';

const microPerPoint = 1_000_000;
const microPerTick = microPerPoint / RATING_SCALE.ticksPerPoint;
const microLimit = RATING_SCALE.max * microPerPoint;
const groups = Object.freeze({
  technical: Object.freeze({ maxGain: 0.21, disuseLoss: 0.044, retentionCost: 22, receptivityYears: 18 }),
  physical: Object.freeze({ maxGain: 0.25, disuseLoss: 0.066, retentionCost: 31, receptivityYears: 12 }),
  judgment: Object.freeze({ maxGain: 0.18, disuseLoss: 0.028, retentionCost: 15, receptivityYears: 25 }),
});
const ageProfile = (onset, rampYears, maxWeeklyLoss) => Object.freeze({ onset, rampYears, maxWeeklyLoss });
const ageProfiles = Object.freeze({
  smash: ageProfile(33, 16, .078), netPlay: ageProfile(39, 19, .038), control: ageProfile(40, 20, .032),
  defense: ageProfile(34, 17, .052), drive: ageProfile(32, 16, .064), deception: ageProfile(41, 20, .033),
  explosiveness: ageProfile(25, 13, .123), footwork: ageProfile(28, 15, .109), stamina: ageProfile(31, 17, .096),
  shotAwareness: ageProfile(44, 21, .025), adaptability: ageProfile(40, 19, .038),
  consistency: ageProfile(39, 18, .037), composure: ageProfile(45, 22, .024),
  serve: ageProfile(41, 20, .031), returnServe: ageProfile(35, 17, .053),
});
const maintenance = Object.freeze({
  reserve: 1000, lossWindow: 250, replenishment: 4, minimumAgeFactor: .42, maximumAgeMitigation: .56,
  maxLastingInjuryLoss: .55,
});
export const DEVELOPMENT_TRIAL = Object.freeze({
  id: 'm43-development-age-trial-v1', ageCapacityId: AGE_CAPACITY_TRIAL.id, groups, ageProfiles, maintenance,
  microPerPoint, softBand: 25,
});
const talentFields = Object.keys(STARTER_PARAMETERS.talent);
const stateFields = ['modelId', 'athleteId', 'firstWeek', 'lastAppliedWeek', 'remainderMicros', 'useReserve'];
const inputFields = ['absoluteWeek', 'training', 'match', 'recovery', 'injuryImpact', 'detraining'];
const vector = value => Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, value]));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const toMicros = value => Math.round(value * microPerPoint);

function percent(value) { return Number.isSafeInteger(value) && value >= 0 && value <= 100; }
function signals(field) {
  return isRecord(field) && Object.keys(field).every(key => ATTRIBUTE_KEYS.includes(key) && percent(field[key]));
}
export function createDevelopmentState(athleteId, firstWeek = null) {
  if (typeof athleteId !== 'string' || !athleteId) throw new TypeError('expected an athlete ID');
  if (firstWeek !== null && !isAbsoluteWeek(firstWeek)) throw new RangeError('invalid first development week');
  return { modelId: DEVELOPMENT_TRIAL.id, athleteId, firstWeek, lastAppliedWeek: null,
    remainderMicros: vector(0), useReserve: vector(maintenance.reserve) };
}

export function developAthlete(athlete, state, input) {
  if (athlete?.status !== 'active' || !isRatingVector(athlete.ratings) || !exact(athlete.talent, talentFields) ||
      !talentFields.every(key => isCareerRating(athlete.talent[key]))) throw new TypeError('invalid active athlete');
  if (!exact(state, stateFields) || state.modelId !== DEVELOPMENT_TRIAL.id ||
      state.athleteId !== athlete.id || !exact(state.remainderMicros, ATTRIBUTE_KEYS) || !exact(state.useReserve, ATTRIBUTE_KEYS) ||
      !ATTRIBUTE_KEYS.every(key => Number.isSafeInteger(state.remainderMicros[key]) && Math.abs(state.remainderMicros[key]) < microPerTick) ||
      !ATTRIBUTE_KEYS.every(key => Number.isSafeInteger(state.useReserve[key]) &&
        state.useReserve[key] >= 0 && state.useReserve[key] <= maintenance.reserve) ||
      (state.firstWeek !== null && !isAbsoluteWeek(state.firstWeek)) ||
      (state.lastAppliedWeek !== null && (!isAbsoluteWeek(state.lastAppliedWeek) ||
        !isAbsoluteWeek(state.firstWeek) || state.lastAppliedWeek < state.firstWeek))) throw new TypeError('invalid development state');
  const injuryField = Object.hasOwn(input ?? {}, 'lastingInjury');
  if (!exact(input, injuryField ? [...inputFields, 'lastingInjury'] : inputFields) ||
      ![input.training, input.match, input.detraining].every(signals) ||
      (injuryField && !signals(input.lastingInjury)) || !percent(input.recovery) || !percent(input.injuryImpact)) {
    throw new TypeError('invalid weekly development input');
  }
  const expectedWeek = state.lastAppliedWeek === null ? state.firstWeek : state.lastAppliedWeek + 1;
  if (!isAbsoluteWeek(input.absoluteWeek) || (expectedWeek !== null && input.absoluteWeek !== expectedWeek)) {
    throw new RangeError('development week must advance exactly once');
  }
  const ageCapacity = readAgeCapacity(athlete, input.absoluteWeek);
  const age = ageCapacity.ageWeeks / WEEKS_PER_SEASON;
  const { technicalHeadroom, physicalPotential, learningEfficiency, longevity } = athlete.talent;
  const runway = 0.8 + 0.4 * longevity / 100;
  const learning = 0.6 + 0.8 * learningEfficiency / 100;
  const recovery = input.recovery / 100, injury = input.injuryImpact / 100;
  const ratings = {}, remainderMicros = {}, useReserve = {}, changes = {};
  for (const key of ATTRIBUTE_KEYS) {
    const group = ATTRIBUTE_DICTIONARY[key].group;
    const { maxGain, disuseLoss, retentionCost, receptivityYears } = groups[group];
    const { onset, rampYears, maxWeeklyLoss } = ageProfiles[key];
    const current = ratingToTicks(athlete.ratings[key]);
    const remainder = state.remainderMicros[key];
    const beforeMicros = current * microPerTick + remainder;
    if (beforeMicros < 0 || beforeMicros > microLimit) throw new RangeError('development remainder outside rating bounds');
    const level = beforeMicros / microPerPoint;
    const aptitude = group === 'physical' ? physicalPotential : group === 'technical' ? technicalHeadroom
      : (technicalHeadroom + longevity) / 2;
    const ceiling = ageCapacity.limits[key];
    const growthLimit = Math.min(ceiling, 67 + .33 * aptitude);
    const headroom = clamp((growthLimit - level) / DEVELOPMENT_TRIAL.softBand, 0, 1);
    const ageFactor = 1 / (1 + (Math.max(0, age - 16) / (receptivityYears * runway)) ** 2);
    const training = input.training[key] ?? 0, match = input.match[key] ?? 0;
    const stimulus = Math.min(100, training + match) / 100;
    const gain = Math.min(Math.max(0, toMicros(ceiling) - beforeMicros),
      toMicros(maxGain * stimulus * recovery * (1 - injury) * learning * headroom * ageFactor));
    const trainingGain = training ? Math.round(gain * training / (training + match)) : 0;

    const onsetShift = (longevity - 50) * .13 + (aptitude - 50) * .025;
    const phase = Math.max(0, age - onset - onsetShift) / rampYears;
    const agePressure = phase ** 2 / (1 + phase ** 2);
    const ageMitigation = Math.min(maintenance.maximumAgeMitigation, stimulus * .68);
    const naturalLoss = maxWeeklyLoss * agePressure * (level / 100) * (1.13 - .36 * longevity / 100) *
      Math.max(maintenance.minimumAgeFactor, 1 - ageMitigation);
    const alignment = AGE_CAPACITY_TRIAL.alignment;
    const surplus = Math.max(0, level - ceiling);
    const boundaryLoss = age > AGE_CAPACITY_TRIAL.maturityAge
      ? Math.min(alignment.maxPointsPerWeek, surplus * alignment.fraction) : 0;
    // Two views of the same age pressure share one loss. An earned rating
    // beyond the new ceiling approaches it gradually.
    const ageLoss = Math.max(naturalLoss, boundaryLoss);

    // Temporary inactivity uses reserve gradually. Each attribute gets credit
    // from the already merged real exposure for this week.
    useReserve[key] = clamp(state.useReserve[key] + Math.round(stimulus * 100 * maintenance.replenishment -
      retentionCost * (1 - .55 * injury)), 0, maintenance.reserve);
    const inferredDisuse = Math.max(0, 1 - useReserve[key] / maintenance.lossWindow) ** 2;
    const disusePressure = Math.max(inferredDisuse, (input.detraining[key] ?? 0) / 100);
    const lasting = (input.lastingInjury?.[key] ?? 0) / 100;
    // An authorized lasting injury claims this skill's avoidable loss for the
    // week. Baseline age pressure remains distinct from lost practice.
    const disuse = lasting ? 0 : disuseLoss * disusePressure * (level / 100) * (1 - .65 * agePressure);
    const sourceMicros = { training: trainingGain, match: gain - trainingGain,
      age: -toMicros(ageLoss) || 0, disuse: -toMicros(disuse) || 0,
      injury: -toMicros(lasting * maintenance.maxLastingInjuryLoss) || 0 };
    const nominal = beforeMicros + Object.values(sourceMicros).reduce((sum, amount) => sum + amount, 0);
    const total = clamp(nominal, 0, microLimit);
    // Discard source contributions that cannot fit inside the career scale.
    let discarded = nominal - total;
    for (const source of Object.keys(sourceMicros)) {
      const amount = sourceMicros[source];
      if (!discarded || Math.sign(amount) !== Math.sign(discarded)) continue;
      const debit = Math.sign(amount) * Math.min(Math.abs(discarded), Math.abs(amount));
      sourceMicros[source] -= debit;
      discarded -= debit;
    }
    const fromDisplayed = total - current * microPerTick;
    const ticks = Math.trunc(fromDisplayed / microPerTick);
    ratings[key] = ratingFromTicks(current + ticks);
    remainderMicros[key] = fromDisplayed - ticks * microPerTick;
    // A visible change can cross a tick using retained micro-points. Keep both
    // values so reports can explain exactly what got realized this week.
    const direction = Math.sign(ticks || fromDisplayed);
    let mainSource = null, significance = 0;
    for (const [source, amount] of Object.entries(sourceMicros)) {
      if (amount * direction > significance) {
        mainSource = source;
        significance = amount * direction;
      }
    }
    changes[key] = { before: athlete.ratings[key], after: ratings[key], delta: ticks === 0 ? 0 : ticks / RATING_SCALE.ticksPerPoint,
      mainSource, sourceMicros, remainderMicros: remainderMicros[key] };
  }
  return { ratings, changes, state: { ...state, firstWeek: state.firstWeek ?? input.absoluteWeek,
    lastAppliedWeek: input.absoluteWeek, remainderMicros, useReserve } };
}

export function projectScoutEstimate(athleteId, estimate) {
  if (estimate === null) return null;
  if (typeof athleteId !== 'string' || !athleteId || !exact(estimate, ['low', 'high', 'confidence', 'asOfWeek', 'sourceId']) ||
      !isCareerRating(estimate.low) || !isCareerRating(estimate.high) || estimate.low > estimate.high ||
      !['low', 'medium', 'high'].includes(estimate.confidence) || !isAbsoluteWeek(estimate.asOfWeek) ||
      typeof estimate.sourceId !== 'string' || !estimate.sourceId.trim()) throw new TypeError('invalid scout estimate');
  return { athleteId, ...estimate };
}
