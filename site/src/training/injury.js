import { ATTRIBUTE_KEYS, isCareerRating } from '../core/attributes.js';
import { createRandomCursor, deriveTaskStream, RNG_ALGORITHM } from '../core/random.js';
import { ageWeeksAt, isAbsoluteWeek, WEEKS_PER_SEASON } from '../core/time.js';
import { exact, isRecord, validCursor } from '../core/transaction-data.js';
import { SHOT_PARAMETERS } from '../match/parameters.js';
import { normalizeTrainingPlan, TRAINING_INTENSITIES, validateCondition } from './conditioning.js';

export const INJURY_TRIAL_ID = 'm42-injury-trial-v1';
export const INJURY_CONTEXT_ID = 'm42-injury-availability-v1';
export const INJURY_COMPETITION_OUTCOMES = Object.freeze(['withdrawal-before-start', 'retirement-in-match']);
const scale = (label, recovery, impact, reentry) => Object.freeze({ label, recovery: Object.freeze(recovery), impact, reentry });
export const INJURY_LEVELS = Object.freeze({
  discomfort: scale('不适', [1, 2], .14, 82),
  mild: scale('轻度', [2, 4], .31, 72),
  moderate: scale('中度', [4, 8], .55, 58),
  severe: scale('严重', [10, 22], .87, 48),
});

const region = (label, activities, skills, shots, movement) => Object.freeze({ label,
  activities: Object.freeze(activities), skills: Object.freeze(skills), shots: Object.freeze(shots), movement });
export const INJURY_REGIONS = Object.freeze({
  shoulder: region('肩部', { overhead: .98, rapidStroke: .30, lowReach: .15 },
    { smash: 1, control: .20, defense: .31, serve: .24 }, { smash: 1, clear: .70, drop: .38, kill: .39 }, .06),
  wrist: region('手腕', { fineTouch: .73, rapidStroke: .92, overhead: .34 },
    { drive: 1, netPlay: .74, serve: .45, returnServe: .55, deception: .37 },
    { drive: .85, 'counter-drive': 1, net: .57, block: .31, push: .72, 'serve-short': .31 }, .03),
  knee: region('膝部', { lunge: 1, braking: .77, pushOff: .49 },
    { footwork: 1, explosiveness: .69, stamina: .24, defense: .36 },
    { net: .20, lift: .25, block: .15 }, .89),
  ankle: region('踝部', { pushOff: 1, changeDirection: .85, lunge: .56 },
    { explosiveness: 1, footwork: .83, stamina: .20 },
    { kill: .27, smash: .16, lift: .12 }, .78),
  back: region('腰背', { trunkRotation: .94, lowReach: .61, overhead: .35 },
    { smash: .59, control: .23, defense: .57, footwork: .32 },
    { clear: .30, smash: .48, lift: .29, block: .21 }, .38),
});

const levelKeys = Object.keys(INJURY_LEVELS);
const levels = Object.keys(TRAINING_INTENSITIES);
const activityKeys = [...new Set(Object.values(INJURY_REGIONS).flatMap(value => Object.keys(value.activities)))];
const stateKeys = ['modelId', 'athleteId', 'firstWeek', 'lastAppliedWeek', 'active', 'returning', 'history'];
const episodeKeys = ['id', 'region', 'severity', 'occurredWeek', 'lastChangedWeek', 'progress', 'aggravations',
  'lastingRecorded', 'source'];
const range = (value, max = Infinity) => Number.isFinite(value) && value >= 0 && value <= max;
const count = value => Number.isSafeInteger(value) && value >= 0;
const token = value => typeof value === 'string' && /^[A-Za-z0-9:._/-]{1,128}$/.test(value);
const stableAthlete = value => token(value) && value.length <= 115;
const round = value => Math.round(value * 1000) / 1000;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const injuryId = (athleteId, week) => 'injury:' + athleteId + ':' + week;
// Mix the FNV-derived words before rolling. The first two xoshiro outputs
// from consecutive low-entropy career tokens are strongly correlated.
export const INJURY_RANDOM_WARMUP_DRAWS = 4;

export function verifyInjuryRandom(athleteId, week, seedContext, proof) {
  if (!stableAthlete(athleteId) || !isAbsoluteWeek(week) || !exact(proof, ['algorithmId', 'taskId', 'from', 'to']) ||
      proof.algorithmId !== RNG_ALGORITHM || proof.taskId !== injuryId(athleteId, week) ||
      !validCursor(proof.from) || !validCursor(proof.to) || proof.from.draws !== 0 ||
      (proof.to.draws !== 0 && (proof.to.draws <= INJURY_RANDOM_WARMUP_DRAWS ||
        proof.to.draws > INJURY_RANDOM_WARMUP_DRAWS + 4))) return false;
  const start = deriveTaskStream(seedContext, 'injury', proof.taskId);
  if (start.state !== proof.from.state) return false;
  const random = createRandomCursor(RNG_ALGORITHM, start);
  for (let draw = 0; draw < proof.to.draws; draw++) random.uint32();
  return random.snapshot().state === proof.to.state;
}

function validSources(sources) {
  return exact(sources, ['trainingId', 'matchTaskIds']) && (sources.trainingId === null || token(sources.trainingId)) &&
    Array.isArray(sources.matchTaskIds) && new Set(sources.matchTaskIds).size === sources.matchTaskIds.length &&
    sources.matchTaskIds.every(key => token(key) && key.startsWith('task:'));
}

function validEpisode(row, health, fields) {
  return exact(row, fields) && Object.hasOwn(INJURY_LEVELS, row.severity) && Object.hasOwn(INJURY_REGIONS, row.region) &&
    isAbsoluteWeek(row.occurredWeek) && row.occurredWeek >= (health.firstWeek ?? 1) &&
    row.id === injuryId(health.athleteId, row.occurredWeek) && isAbsoluteWeek(row.lastChangedWeek) &&
    row.lastChangedWeek >= row.occurredWeek && row.lastChangedWeek <= health.lastAppliedWeek &&
    range(row.progress, 100) && count(row.aggravations) && typeof row.lastingRecorded === 'boolean' &&
    validEpisodeSource(row.source) &&
    (row.source.trainingId !== null || row.source.matchTaskIds.length > 0);
}

function validEpisodeSource(source) {
  if (!source || !validSources({ trainingId: source.trainingId, matchTaskIds: source.matchTaskIds })) return false;
  if (source.phase === 'in-match') return exact(source, ['phase', 'trainingId', 'matchTaskIds', 'seq', 'timeMs']) &&
    source.trainingId === null && source.matchTaskIds.length === 1 && count(source.seq) && source.seq > 0 && range(source.timeMs);
  return exact(source, ['phase', 'trainingId', 'matchTaskIds']) &&
    source.phase === (source.matchTaskIds.length ? 'post-competition' : 'week-close');
}

export function validateHealth(health) {
  if (!exact(health, stateKeys) || health.modelId !== INJURY_TRIAL_ID || !stableAthlete(health.athleteId) ||
      (health.firstWeek !== null && !isAbsoluteWeek(health.firstWeek)) ||
      (health.lastAppliedWeek !== null && (!isAbsoluteWeek(health.lastAppliedWeek) ||
         health.lastAppliedWeek < (health.firstWeek ?? 1))) ||
      !Array.isArray(health.history) || health.history.some((row, i) => !validEpisode(row, health, [...episodeKeys, 'resolvedWeek']) ||
        !isAbsoluteWeek(row.resolvedWeek) || row.progress !== 100 || row.resolvedWeek > health.lastAppliedWeek ||
        row.resolvedWeek <= row.occurredWeek || row.lastChangedWeek > row.resolvedWeek ||
        (i > 0 && row.occurredWeek <= health.history[i - 1].resolvedWeek)) ||
      (health.active !== null && (!validEpisode(health.active, health, episodeKeys) || health.active.progress >= 100 ||
        health.active.occurredWeek <= (health.history.at(-1)?.resolvedWeek ?? 0))) ||
      (health.returning !== null && (health.active !== null || !health.history.length ||
        !exact(health.returning, ['injuryId', 'readiness']) || health.returning.injuryId !== health.history.at(-1).id ||
        !range(health.returning.readiness, 99.999)))) throw new TypeError('invalid injury health state');
  return health;
}

export function createHealth(athleteId, firstWeek = null) {
  return validateHealth({ modelId: INJURY_TRIAL_ID, athleteId, firstWeek, lastAppliedWeek: null,
    active: null, returning: null, history: [] });
}

export function readInjuryRestrictions(health, { acknowledged = false } = {}) {
  validateHealth(health);
  if (typeof acknowledged !== 'boolean') throw new TypeError('invalid injury acknowledgement');
  const episode = health.active ?? (health.returning ? health.history.at(-1) : null);
  const progress = health.active?.progress ?? (episode ? 100 : null);
  const returnReadiness = health.returning?.readiness ?? (health.active ? 0 : 100);
  const config = episode && INJURY_LEVELS[episode.severity];
  const effect = health.active ? config.impact * (1 - progress / 100 * .80) : (100 - returnReadiness) / 115;
  const risks = episode ? INJURY_REGIONS[episode.region].activities : {};
  const activityLimits = Object.fromEntries(activityKeys.map(key => [key, round(1 - (risks[key] ?? 0) * effect)]));
  const blocked = Boolean(health.active && (episode.severity === 'severe' ||
    (episode.severity === 'moderate' && progress < 82))) ||
    Boolean(health.returning && returnReadiness < 65);
  const reason = health.active ? episode.severity : health.returning ? 'gradual-return' : null;
  const status = blocked ? 'blocked' : episode && !acknowledged ? 'confirmation-required' : 'allowed';
  return { contextId: INJURY_CONTEXT_ID, athleteId: health.athleteId, region: episode?.region ?? null,
    severity: episode?.severity ?? null, stage: health.active ? 'active' : health.returning ? 'returning' : 'healthy',
    progress, returnReadiness,
    estimatedRecoveryWeeks: health.active ? config.recovery.map(weeks => Math.ceil(weeks * (1 - progress / 100))) : null,
    activityLimits, match: { status, eligible: status === 'allowed', reason } };
}

export function inspectInjuryTraining(health, input) {
  const { region: affected, severity, stage, returnReadiness } = readInjuryRestrictions(health);
  const plan = normalizeTrainingPlan(input);
  const local = affected && (INJURY_REGIONS[affected].skills[plan.focus] ?? 0) >= .32;
  let max = 'camp';
  if (stage === 'active') {
    if (severity === 'severe') max = plan.direction === 'recovery' ? 'light' : 'rest';
    else if (severity === 'moderate') max = local ? 'light' : 'standard';
    else if (local) max = severity === 'mild' ? 'standard' : 'hard';
  } else if (stage === 'returning') max = returnReadiness < 65 && local ? 'light' : local ? 'standard' : 'hard';
  const status = levels.indexOf(plan.intensity) <= levels.indexOf(max) ? 'allowed' : max === 'rest' ? 'blocked' : 'limited';
  return { status, maxIntensity: max, reason: status === 'allowed' ? null : 'regional-recovery' };
}

function validExposure(exposure) {
  return exact(exposure, ['movementM', 'strokes', 'shots']) && range(exposure.movementM) &&
    count(exposure.strokes) && isRecord(exposure.shots) &&
    Object.entries(exposure.shots).every(([key, hits]) => Object.hasOwn(SHOT_PARAMETERS, key) && count(hits)) &&
    Object.values(exposure.shots).reduce((sum, value) => sum + value, 0) === exposure.strokes;
}

function checkEvidence(health, input) {
  validateHealth(health);
  const { athlete, absoluteWeek, condition, training = {}, match = {}, load, recovery, sources, exposure } = input;
  if (athlete?.id !== health.athleteId || !isCareerRating(athlete.ratings?.stamina) ||
      !isCareerRating(athlete.talent?.physicalPotential)) throw new TypeError('invalid injury athlete');
  if (!isAbsoluteWeek(absoluteWeek) || (health.lastAppliedWeek !== null ? absoluteWeek !== health.lastAppliedWeek + 1 :
    health.firstWeek !== null && absoluteWeek !== health.firstWeek)) throw new RangeError('injury week must advance by one');
  validateCondition(condition);
  if (!validSources(sources) || (load?.training > 0 && sources.trainingId === null) ||
      (load?.match > 0 && sources.matchTaskIds.length === 0) || (exposure && sources.matchTaskIds.length === 0)) {
    throw new TypeError('missing or invalid injury evidence source');
  }
  if (!exact(load, ['training', 'match']) || !range(load.training, 100) || !range(load.match) || !range(recovery, 100) ||
      ![training, match].every(sparse => isRecord(sparse) &&
        Object.entries(sparse).every(([key, value]) => ATTRIBUTE_KEYS.includes(key) && range(value, 100))) ||
      (exposure !== undefined && !validExposure(exposure))) throw new TypeError('invalid injury exposure');
  if (sources.matchTaskIds.length && !readInjuryRestrictions(health, { acknowledged: true }).match.eligible) {
    throw new RangeError('confirmed match conflicts with blocked injury participation');
  }
  return { ...input, training, match };
}

function weighted(source, weights) {
  return Object.entries(weights).reduce((sum, [key, weight]) => sum + (source[key] ?? 0) * weight, 0);
}

function riskFor(health, evidence) {
  const { absoluteWeek, athlete, condition, load, recovery, training, match, exposure } = evidence;
  const workload = load.training + load.match;
  const age = ageWeeksAt(athlete.bornAtWeek, absoluteWeek) / WEEKS_PER_SEASON;
  const capacity = 43 + athlete.talent.physicalPotential * .16 + athlete.ratings.stamina * .10 -
    Math.min(15, Math.max(0, age - 28) * .38);
  const support = .56 + recovery * .0044;
  const overload = clamp((workload - capacity * support) / 95, 0, 1.35);
  const exertion = 1 - Math.exp(-workload / 58);
  const fatigue = condition.fatigue / 100, shortage = (100 - recovery) / 100;
  const relevant = health.active?.region ?? (health.returning ? health.history.at(-1).region : null);
  const history = Object.fromEntries(Object.keys(INJURY_REGIONS).map(key => [key, 0]));
  for (const observed of health.history) {
    const recency = Math.max(0, 1 - (absoluteWeek - observed.resolvedWeek) / 52);
    history[observed.region] += recency * INJURY_LEVELS[observed.severity].impact;
  }
  const regions = {}, localWork = {};
  for (const [key, model] of Object.entries(INJURY_REGIONS)) {
    // An executed shot/movement is a more direct local proxy than its training effect.
    const matchDose = exposure ? Math.min(1, weighted(exposure.shots, model.shots) / 95 +
      exposure.movementM * model.movement / 360) : Math.min(1, weighted(match, model.skills) / 105);
    const trainingDose = Math.min(1, weighted(training, model.skills) / 55);
    localWork[key] = round((trainingDose * load.training + matchDose * load.match) / (workload || 1));
    regions[key] = round(.15 + localWork[key] * 1.45 + Math.min(.38, history[key] * .42));
  }
  const regionalHistory = Math.max(...Object.values(history));
  const historyFactor = Math.min(.024, regionalHistory * .020);
  const peakLocal = Math.max(...Object.values(localWork));
  const occurrence = exertion * (.004 + .132 * overload ** 2 + .039 * fatigue ** 2 +
    .023 * shortage ** 2 + .024 * peakLocal ** 2 + historyFactor);
  const aggravatedLoad = relevant ? workload * (.42 + localWork[relevant] * .73) : 0;
  const aggravation = relevant && aggravatedLoad > 14 ? exertion * Math.min(.65,
    (aggravatedLoad - 14) * .0037 * (1 + shortage) + .14 * overload) : 0;
  return { occurrence: health.active ? 0 : Math.min(.38, occurrence), aggravation, workload, overload,
    localWork, regions, aggravatedLoad };
}

export function assessInjuryRisk(health, input) {
  return riskFor(health, checkEvidence(health, input));
}

function chooseRegion(regions, draw) {
  const weightedRegions = Object.entries(regions);
  let threshold = draw * weightedRegions.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [key, weight] of weightedRegions) {
    threshold -= weight;
    if (threshold <= 0) return key;
  }
  return weightedRegions.at(-1)[0];
}

function chooseSeverity(risk, draw) {
  const danger = Math.min(1, risk.overload);
  const severe = .007 + .026 * danger ** 2;
  const moderate = severe + .051 + .102 * danger;
  const mild = moderate + .315 + .116 * danger;
  return draw < severe ? 'severe' : draw < moderate ? 'moderate' : draw < mild ? 'mild' : 'discomfort';
}

function startEpisode(health, input, severity, regionKey) {
  const { absoluteWeek, sources } = input;
  return { id: injuryId(health.athleteId, absoluteWeek), region: regionKey, severity, occurredWeek: absoluteWeek,
    lastChangedWeek: absoluteWeek, progress: 0, aggravations: 0, lastingRecorded: false,
    source: { phase: sources.matchTaskIds.length ? 'post-competition' : 'week-close',
      trainingId: sources.trainingId, matchTaskIds: [...sources.matchTaskIds] } };
}

export function evaluateInjuryWeek(health, input) {
  const evidence = checkEvidence(health, input);
  const risk = riskFor(health, evidence), { absoluteWeek, recovery, condition } = evidence;
  const taskId = injuryId(health.athleteId, absoluteWeek);
  const from = deriveTaskStream(evidence.seedContext, 'injury', taskId);
  const rng = createRandomCursor(RNG_ALGORITHM, from);
  let rolled = false;
  function roll() {
    if (!rolled) {
      for (let draw = 0; draw < INJURY_RANDOM_WARMUP_DRAWS; draw++) rng.uint32();
      rolled = true;
    }
    return rng.uniform();
  }
  const next = structuredClone(health), events = [];
  const add = (type, row) => events.push({ type, absoluteWeek, injuryId: row.id,
    region: row.region, severity: row.severity });
  const impact = readInjuryRestrictions(health);
  const injuryImpact = Math.round((1 - Math.min(...Object.values(impact.activityLimits))) * 100);
  const lastingInjury = {};
  next.lastAppliedWeek = absoluteWeek;
  next.firstWeek ??= absoluteWeek;

  if (next.active) {
    const row = next.active, config = INJURY_LEVELS[row.severity];
    const midpoint = (config.recovery[0] + config.recovery[1]) / 2;
    const residualWork = Math.max(0, risk.aggravatedLoad - 6);
    const prepared = (.54 + recovery * .0068) * (1 - condition.fatigue / 178);
    const healing = 100 * prepared / (midpoint * (1 + residualWork / 38));
    const aggravated = risk.aggravation > 0 && roll() < risk.aggravation;
    if (aggravated) {
      row.aggravations++;
      if (row.severity !== 'severe' && roll() < Math.min(.21, risk.overload * .14)) {
        row.severity = levelKeys[levelKeys.indexOf(row.severity) + 1];
      }
      add('injury-aggravated', row);
    }
    row.lastChangedWeek = absoluteWeek;
    row.progress = round(clamp(row.progress + healing - (aggravated ? 13 : 0), 0, 100));
    if (row.severity === 'severe' && !row.lastingRecorded && row.aggravations >= 2 &&
        absoluteWeek - row.occurredWeek >= 16 && row.progress < 48) {
      row.lastingRecorded = true;
      for (const [key, weight] of Object.entries(INJURY_REGIONS[row.region].skills)) {
        if (weight >= .55) lastingInjury[key] = Math.round(weight * 24);
      }
      add('injury-lasting-impact', row);
    }
    if (row.progress === 100) {
      next.active = null;
      next.history.push({ ...row, resolvedWeek: absoluteWeek });
      next.returning = { injuryId: row.id, readiness: INJURY_LEVELS[row.severity].reentry };
      add('injury-resolved', row);
    }
  } else {
    const archived = next.returning && next.history.at(-1);
    const relapse = archived && risk.aggravation > 0 && roll() < risk.aggravation / 2;
    if (relapse || (risk.occurrence > 0 && roll() < risk.occurrence)) {
      const regionKey = relapse ? archived.region : chooseRegion(risk.regions, roll());
      const severity = chooseSeverity(risk, roll());
      next.active = startEpisode(health, evidence, severity, regionKey);
      next.returning = null;
      add(relapse ? 'injury-recurrence' : 'injury-occurred', next.active);
    } else if (archived) {
      const workAdaptation = Math.max(0, 1 - Math.abs(risk.workload - 16) / 35);
      const gain = (5 + 10 * recovery / 100 + workAdaptation * 4) / (1 + risk.aggravatedLoad / 43);
      const readiness = round(Math.min(100, next.returning.readiness + gain));
      next.returning = readiness === 100 ? null : { injuryId: archived.id, readiness };
      if (readiness === 100) add('return-ready', archived);
    }
  }
  return { health: next, events, injuryImpact, lastingInjury, risk,
    random: { algorithmId: RNG_ALGORITHM, taskId, from, to: rng.snapshot() } };
}

// Apply the existing weekly risk, body-region and severity rules to the
// actual evidence so far, once at the configured match review boundary.
export function evaluateInMatchInjury(health, input, { matchTaskId, seq, timeMs, alreadyAcute = false }) {
  if (!token(matchTaskId) || !matchTaskId.startsWith('task:') || !count(seq) || seq === 0 || !range(timeMs) ||
      input.sources?.matchTaskIds.length !== 1 || input.sources.matchTaskIds[0] !== matchTaskId) {
    throw new TypeError('invalid in-match injury evidence');
  }
  const evidence = checkEvidence(health, input);
  const risk = riskFor(health, evidence);
  const taskId = ['injury-review', matchTaskId, health.athleteId].join(':');
  const from = deriveTaskStream(evidence.seedContext, 'injury', taskId);
  const rng = createRandomCursor(RNG_ALGORITHM, from);
  let episode = null;
  if (!alreadyAcute && !health.active && !health.returning && risk.occurrence > 0) {
    for (let draw = 0; draw < INJURY_RANDOM_WARMUP_DRAWS; draw++) rng.uint32();
    if (rng.uniform() < risk.occurrence) {
      const region = chooseRegion(risk.regions, rng.uniform());
      const severity = chooseSeverity(risk, rng.uniform());
      episode = startEpisode(health, evidence, severity, region);
      episode.source = { phase: 'in-match', trainingId: null, matchTaskIds: [matchTaskId], seq, timeMs };
    }
  }
  return { athleteId: health.athleteId, episode, random: { algorithmId: RNG_ALGORITHM, taskId, from, to: rng.snapshot() } };
}

// A confirmed on-court event is the week's injury occurrence for that
// athlete. Recovery begins next week and the weekly task is not rolled again.
export function adoptMatchInjury(health, input, episode) {
  const evidence = checkEvidence(health, input);
  const { absoluteWeek, sources, seedContext } = evidence;
  if (health.active || health.returning || episode?.source.phase !== 'in-match' || episode.occurredWeek !== absoluteWeek ||
      !sources.matchTaskIds.includes(episode.source.matchTaskIds[0])) throw new TypeError('invalid acute injury adoption');
  const next = validateHealth({ ...health, firstWeek: health.firstWeek ?? absoluteWeek,
    lastAppliedWeek: absoluteWeek, active: structuredClone(episode) });
  const taskId = injuryId(health.athleteId, absoluteWeek), from = deriveTaskStream(seedContext, 'injury', taskId);
  return { health: next, events: [{ type: 'injury-occurred', absoluteWeek, injuryId: episode.id,
    region: episode.region, severity: episode.severity }], injuryImpact: 0, lastingInjury: {}, risk: riskFor(health, evidence),
  random: { algorithmId: RNG_ALGORITHM, taskId, from, to: { ...from } } };
}
