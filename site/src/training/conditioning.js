// Trial game units. Neither reserve nor load represents a physiological measurement.
export const TRAINING_PARAMETERS_ID = 'm41-training-trial-v1';
export const FORM_PARAMETERS = Object.freeze({
  id: 'm42-form-trial-v1',
  neutral: 50,
  weeklyRegression: .055,
  training: Object.freeze({ target: 68, rate: .10 }),
  rehearsal: Object.freeze({ target: 82, rate: .20 }),
  trainingVolumeKnee: 16,
  match: Object.freeze({ base: 48, qualitySpan: 47, rate: .22, volumeKnee: 18 }),
  health: Object.freeze({ fullyReadyTarget: 96, rate: .35 }),
});

const dictionary = entries => Object.freeze(Object.fromEntries(entries));
const direction = (label, focuses) => Object.freeze({ label, focuses: dictionary(
  Object.entries(focuses).map(([focus, related]) => [focus, Object.freeze(related)]),
) });

export const TRAINING_DIRECTIONS = Object.freeze({
  attack: direction('进攻', { smash: ['control', 'explosiveness'], deception: ['control'] }),
  control: direction('控球', { control: ['consistency'], consistency: ['control'] }),
  net: direction('网前', { netPlay: ['control'], deception: ['netPlay', 'control'] }),
  defense: direction('防守', { defense: ['footwork', 'control'], footwork: ['defense'] }),
  fast: direction('快速攻防', { drive: ['explosiveness', 'footwork'], explosiveness: ['drive'] }),
  serveReturn: direction('发接发', { serve: ['control'], returnServe: ['shotAwareness'] }),
  physical: direction('身体', { explosiveness: ['footwork'], footwork: ['explosiveness'], stamina: ['footwork'] }),
  tactics: direction('战术', { shotAwareness: ['adaptability'], adaptability: ['shotAwareness'] }),
  mental: direction('心理', { composure: ['consistency'], consistency: ['composure'] }),
  practice: direction('实战', {
    adaptability: ['shotAwareness', 'composure'], consistency: ['adaptability'], shotAwareness: ['adaptability'],
  }),
  recovery: direction('恢复', { reserve: [], deload: [] }),
  preparation: direction('赛前备战', { serve: ['control'], returnServe: ['shotAwareness'], shotAwareness: ['composure'] }),
});

const intensity = (label, load, stimulus) => Object.freeze({ label, load, stimulus });
export const TRAINING_INTENSITIES = Object.freeze({
  rest: intensity('恢复', 0, 0),
  light: intensity('轻量', 9, 15),
  standard: intensity('标准', 20, 29),
  hard: intensity('强化', 36, 38),
  camp: intensity('集训', 54, 44),
});

const CONDITION_FIELDS = ['energy', 'fatigue', 'form'];
const TRAINING_FIELDS = ['direction', 'focus', 'intensity'];
const PREPARATION_MULTIPLIER = 0.7;
const unit = value => Math.min(100, Math.max(0, Math.round(value * 1_000) / 1_000));

function checkRecord(value, label, fields) {
  if (value === null || typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError(`invalid ${label}`);
  if (fields && Object.keys(value).some(key => !fields.includes(key))) throw new TypeError(`unexpected ${label} field`);
}

function checkRange(value, name, max = 100) {
  if (!Number.isFinite(value) || value < 0 || value > max) throw new RangeError(`invalid ${name}`);
}

export function validateCondition(condition) {
  checkRecord(condition, 'condition', CONDITION_FIELDS);
  for (const field of CONDITION_FIELDS) {
    if (!Object.hasOwn(condition, field)) throw new TypeError(`missing condition ${field}`);
    checkRange(condition[field], field);
  }
  return condition;
}

export function createCondition(options = {}) {
  checkRecord(options, 'condition', CONDITION_FIELDS);
  const { energy = 100, fatigue = 0, form = FORM_PARAMETERS.neutral } = options;
  return validateCondition({ energy, fatigue, form });
}

const approach = (current, target, rate) => unit(current + (target - current) * rate);

export function ageFormForWeek(condition) {
  validateCondition(condition);
  const { neutral, weeklyRegression } = FORM_PARAMETERS;
  return { ...condition, form: approach(condition.form, neutral, weeklyRegression) };
}

export function applyHealthForm(condition, { readiness }) {
  validateCondition(condition);
  checkRange(readiness, 'health readiness', 1);
  const { neutral, health } = FORM_PARAMETERS;
  const target = neutral + (health.fullyReadyTarget - neutral) * readiness;
  const form = approach(condition.form, Math.min(condition.form, target), health.rate * (1 - readiness));
  return { ...condition, form };
}

export function normalizeTrainingPlan(plan) {
  checkRecord(plan, 'training plan', TRAINING_FIELDS);
  const { direction: key, focus, intensity: level } = plan;
  if (typeof key !== 'string' || !Object.hasOwn(TRAINING_DIRECTIONS, key)) throw new RangeError('invalid training direction');
  if (typeof focus !== 'string' || !Object.hasOwn(TRAINING_DIRECTIONS[key].focuses, focus)) throw new RangeError('invalid training focus');
  if (typeof level !== 'string' || !Object.hasOwn(TRAINING_INTENSITIES, level)) throw new RangeError('invalid training intensity');
  return { direction: key, focus, intensity: level };
}

function restAdjustment(condition, reserveFraction, fatigueFraction) {
  const reserveRate = 0.80 - condition.fatigue * 0.0034;
  return {
    energy: unit(condition.energy + (100 - condition.energy) * reserveRate * reserveFraction),
    fatigue: unit(condition.fatigue * (1 - 0.42 * fatigueFraction)),
    form: condition.form,
  };
}

export function recoverCondition(condition, { fraction = 1 } = {}) {
  validateCondition(condition);
  checkRange(fraction, 'recovery fraction', 1);
  return restAdjustment(condition, fraction, fraction);
}

function recoveryPlan(plan, level, condition) {
  // A load-bearing recovery session is lighter than a productive session at the same level.
  const load = level.load * 0.14;
  const room = 1 - load / 20;
  const reserveFocus = plan.focus === 'reserve';
  const rested = restAdjustment(condition, room * (reserveFocus ? 0.72 : 0.48), room * (reserveFocus ? 0.43 : 0.79));
  return { condition: rested, stimulus: {}, load: unit(load) };
}

export function resolveTraining(input, condition) {
  const plan = normalizeTrainingPlan(input);
  validateCondition(condition);
  const level = TRAINING_INTENSITIES[plan.intensity];
  if (plan.direction === 'recovery') return recoveryPlan(plan, level, condition);
  if (plan.intensity === 'rest') return { condition: recoverCondition(condition, { fraction: 0.58 }), stimulus: {}, load: 0 };

  const preparation = plan.direction === 'preparation';
  const load = level.load * (preparation ? PREPARATION_MULTIPLIER : 1);
  const capacity = Math.max(0, 10 + condition.energy * 0.62 - condition.fatigue * 0.42);
  const readiness = 0.25 + 0.75 * (condition.energy / 100) * (1 - condition.fatigue / 135);
  const adaptation = 1 / (1 + Math.max(0, load - capacity) / 16);
  const effective = level.stimulus * readiness * adaptation * (preparation ? PREPARATION_MULTIPLIER : 1);
  const related = TRAINING_DIRECTIONS[plan.direction].focuses[plan.focus];
  const stimulus = Object.fromEntries([[plan.focus, unit(effective)],
    ...related.map((key, index) => [key, unit(effective * (index === 0 ? 0.26 : 0.12))])]);
  const formPractice = preparation || plan.direction === 'practice' ? FORM_PARAMETERS.rehearsal : FORM_PARAMETERS.training;
  const formRate = formPractice.rate * effective / (effective + FORM_PARAMETERS.trainingVolumeKnee);
  return {
    condition: {
      energy: unit(condition.energy - load * 0.78),
      fatigue: unit(condition.fatigue + load * (0.64 + (100 - condition.energy) * 0.004)),
      form: approach(condition.form, formPractice.target, formRate),
    },
    stimulus,
    load: unit(load),
  };
}

export function applyMatchWork(condition, work) {
  validateCondition(condition);
  checkRecord(work, 'match work', ['load', 'energyEnd', 'quality']);
  const { load, energyEnd, quality } = work;
  checkRange(load, 'match load');
  checkRange(energyEnd, 'match energy');
  checkRange(quality, 'match quality', 1);
  const formMatch = FORM_PARAMETERS.match;
  const formRate = formMatch.rate * load / (load + formMatch.volumeKnee);
  return {
    // The competition already calculated the reserve consumed. Load is used for fatigue only.
    energy: unit(energyEnd),
    fatigue: unit(condition.fatigue + load * 0.68),
    form: approach(condition.form, formMatch.base + formMatch.qualitySpan * quality, formRate),
  };
}

function checkAthleteSelection(athleteIds) {
  if (!Array.isArray(athleteIds) || athleteIds.some(id => typeof id !== 'string' || id.length === 0) ||
    new Set(athleteIds).size !== athleteIds.length) throw new TypeError('invalid athlete selection');
}

export function assignTrainingPlans(previous, athleteIds, input) {
  checkRecord(previous, 'training plans');
  checkAthleteSelection(athleteIds);
  const plan = normalizeTrainingPlan(input);
  return Object.fromEntries([
    ...Object.entries(previous).map(([id, existing]) => [id, normalizeTrainingPlan(existing)]),
    ...athleteIds.map(id => [id, { ...plan }]),
  ]);
}

export function carryTrainingPlans(previous, athleteIds) {
  checkRecord(previous, 'training plans');
  checkAthleteSelection(athleteIds);
  return Object.fromEntries(athleteIds.filter(id => Object.hasOwn(previous, id)).map(id => [id, normalizeTrainingPlan(previous[id])]));
}

export function recommendTraining(condition, { eventPriority = 'regular' } = {}) {
  validateCondition(condition);
  if (!['practice', 'regular', 'priority', 'target'].includes(eventPriority)) throw new RangeError('invalid event priority');
  if (condition.energy < 55 || condition.fatigue > 60) {
    return { plan: { direction: 'recovery', focus: 'deload', intensity: 'rest' }, reason: 'under-recovered' };
  }
  if (eventPriority === 'target' || eventPriority === 'priority') {
    return { plan: { direction: 'preparation', focus: 'shotAwareness', intensity: 'light' }, reason: 'competition-priority' };
  }
  return { plan: { direction: 'physical', focus: 'footwork', intensity: 'standard' }, reason: 'normal-load' };
}
