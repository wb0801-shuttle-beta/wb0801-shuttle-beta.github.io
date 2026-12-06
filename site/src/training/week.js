import { ATTRIBUTE_KEYS, isCareerRating } from '../core/attributes.js';
import { isClock, proposeNextWeek } from '../core/time.js';
import { CATEGORIES } from '../core/identity.js';
import { isRecord, matchTaskId } from '../core/transaction-data.js';
import { createCompetition } from '../match/doubles.js';
import { ageFormForWeek, applyMatchWork, recoverCondition, resolveTraining, TRAINING_PARAMETERS_ID } from './conditioning.js';
import { MATCH_LOAD_VERSION } from './match-load.js';

export const WEEK_PARAMETERS = Object.freeze({
  id: 'm41-week-trial-v1', trainingId: TRAINING_PARAMETERS_ID, weekdayRecovery: .54, betweenMatchRecovery: .18,
  playingWeekendRecovery: .36, freeWeekendRecovery: .85, stimulusScale: 85,
  loadWeights: Object.freeze({ stroke: .085, movementM: .015, setupMovementM: .004, liveSecond: .014, pressure: .05 }),
});

const id = value => typeof value === 'string' && /^[A-Za-z0-9:._/-]{1,140}$/.test(value);
const range = (value, max = Infinity) => Number.isFinite(value) && value >= 0 && value <= max;
const count = value => Number.isSafeInteger(value) && value >= 0;
const rounding = value => Math.round(value * 1000) / 1000;

export function beginTrainingWeek({ clock, athletes, plans = [] }) {
  if (!isClock(clock) || !Array.isArray(athletes) || !Array.isArray(plans)) throw new TypeError('invalid training week');
  const roster = new Set(athletes.map(row => row?.athleteId));
  if (roster.size !== athletes.length || ![...roster].every(id)) throw new TypeError('invalid training roster');
  const assigned = new Map(plans.map(row => [row?.athleteId, row?.plan]));
  if (assigned.size !== plans.length || ![...assigned.keys()].every(key => roster.has(key))) {
    throw new TypeError('invalid weekly training assignments');
  }
  const active = athletes.map(({ athleteId, stamina, condition }) => {
    if (!isCareerRating(stamina)) throw new RangeError('invalid base stamina');
    // Inactivity ages form once per world week. Recovery between matches or during playback never ages it.
    const weeklyCondition = ageFormForWeek(condition);
    const training = assigned.has(athleteId) ? resolveTraining(assigned.get(athleteId), weeklyCondition) :
      { condition: weeklyCondition, stimulus: {}, load: 0 };
    return { athleteId, stamina, condition: recoverCondition(training.condition, { fraction: WEEK_PARAMETERS.weekdayRecovery }),
      trainingLoad: training.load, trainingStimulus: training.stimulus, matchCount: 0, matchLoad: 0, matchStimulus: {} };
  });
  return { parametersId: WEEK_PARAMETERS.id, clock: { ...clock }, athletes: active, receipts: [] };
}

function validateWeek(week) {
  if (week?.parametersId !== WEEK_PARAMETERS.id || !isClock(week.clock) || !Array.isArray(week.athletes) ||
      !Array.isArray(week.receipts)) throw new TypeError('invalid training week');
}

function readyForMatch(row) {
  return row.matchCount === 0 ? row.condition :
    recoverCondition(row.condition, { fraction: WEEK_PARAMETERS.betweenMatchRecovery });
}

// Opt-in boundary around the frozen M3 engine. Only its existing initial reserve field is populated per athlete.
// Form and fatigue stay in M4; neither modifies action ratings or introduces another stamina multiplier.
export function prepareWeekCompetition(week, input) {
  validateWeek(week);
  if (input.absoluteWeek !== week.clock.absoluteWeek) throw new RangeError('competition outside training week');
  const initial = createCompetition(input);
  const roster = new Map(week.athletes.map(row => [row.athleteId, row]));
  const players = initial.players.map(player => {
    const row = roster.get(player.id);
    if (!row) return player;
    if (player.ratings.stamina !== row.stamina) throw new RangeError('base stamina changed inside training week');
    return { ...player, energy: readyForMatch(row).energy / 100 };
  });
  return { ...initial, players };
}

export function confirmedPlayerReadiness(week, athleteId) {
  validateWeek(week);
  const row = week.athletes.find(item => item.athleteId === athleteId);
  if (!row) throw new RangeError('missing planned athlete');
  return readyForMatch(row);
}

function validateMatchEvidence(summary, week) {
  const { matchId, taskId, category, rulesetId, parametersId, absoluteWeek, fromDraw, toDraw, throughSeq, players, result } = summary ?? {};
  if (summary?.version !== MATCH_LOAD_VERSION || !id(matchId) || taskId !== matchTaskId(matchId) || !id(rulesetId) || !id(parametersId) ||
      !CATEGORIES.includes(category) || absoluteWeek !== week.clock.absoluteWeek || fromDraw !== 0 ||
      !count(toDraw) || !count(throughSeq) || throughSeq === 0 ||
      (summary.disposition === 'interrupted' ? result !== null : Object.hasOwn(summary, 'disposition') ||
        ![0,1].includes(result?.winnerSide) || !Array.isArray(result.games) || result.games.length < 2 || result.games.length > 3) ||
      !Array.isArray(players) ||
      new Set(players.map(row => row?.athleteId)).size !== players.length || players.length !== (category.endsWith('D') ? 4 : 2)) {
    throw new TypeError('invalid complete match evidence');
  }
  for (const row of players) {
    if (!id(row.athleteId) || !range(row.startEnergy,1) || !range(row.endEnergy,1) || !range(row.challenge,1) ||
        !count(row.strokes) || ![row.liveMs,row.movementM,row.setupMovementM].every(value => range(value)) ||
        !range(row.qualitySum,row.strokes + 1e-9) || !range(row.pressureSum,row.strokes + 1e-9) ||
        !isRecord(row.skills) ||
        Object.entries(row.skills).some(([key, evidence]) => !ATTRIBUTE_KEYS.includes(key) || !count(evidence?.uses) ||
          evidence.uses > row.strokes || !range(evidence.qualitySum,evidence.uses + 1e-9) ||
          !range(evidence.pressureSum,evidence.uses + 1e-9))) throw new TypeError('invalid individual match evidence');
  }
}

function individualWork(row, readiness) {
  const weights = WEEK_PARAMETERS.loadWeights;
  const load = Math.min(100, row.strokes * weights.stroke + row.movementM * weights.movementM +
    row.setupMovementM * weights.setupMovementM + row.liveMs / 1000 * weights.liveSecond + row.pressureSum * weights.pressure);
  const quality = row.strokes ? Math.min(1, row.qualitySum / row.strokes) : 0;
  const readinessScale = 0.32 + 0.68 * readiness.energy / 100 * (1 - readiness.fatigue / 130);
  const stimulus = {};
  for (const [key, evidence] of Object.entries(row.skills)) {
    if (!evidence.uses) continue;
    const execution = evidence.qualitySum / evidence.uses;
    const pressure = evidence.pressureSum / evidence.uses;
    stimulus[key] = evidence.uses * execution ** 2 * row.challenge * (.72 + .28 * pressure) * readinessScale * 1.55;
  }
  // Only realised movement and live effort support physical stimulus; bench time and setup walking do not count.
  if (row.movementM > 0 && row.liveMs > 0) {
    const effectiveWork = row.challenge * readinessScale * (.30 + .70 * quality);
    stimulus.footwork = (stimulus.footwork ?? 0) + row.movementM * .055 * effectiveWork;
    stimulus.stamina = (stimulus.stamina ?? 0) + Math.min(row.liveMs / 1000 * .18,row.movementM * .065) * effectiveWork;
  }
  return { load, quality, stimulus };
}

export const readIndividualMatchWork = individualWork;

// Called with complete M3/M4 evidence as part of a candidate commit. A caller must atomically confirm its M1
// match receipt and this returned candidate, or leave both unconfirmed. Week state contains a one-week receipt index.
export function applyWeekMatch(week, summary) {
  validateWeek(week);
  validateMatchEvidence(summary, week);
  const signature = JSON.stringify(summary, (_, value) => isRecord(value) ?
    Object.fromEntries(Object.keys(value).sort().map(key => [key,value[key]])) : value);
  const prior = week.receipts.find(row => row.taskId === summary.taskId);
  if (prior) {
    if (prior.signature !== signature) throw new RangeError('match evidence conflict');
    return { status: 'already-processed', week };
  }
  const evidence = new Map(summary.players.map(row => [row.athleteId,row]));
  const athletes = week.athletes.map(row => {
    const work = evidence.get(row.athleteId);
    if (!work) return row;
    const readiness = readyForMatch(row);
    if (Math.abs(readiness.energy / 100 - work.startEnergy) > 1e-9) throw new RangeError('match starting energy conflict');
    const { load, quality, stimulus } = individualWork(work,readiness);
    const matchStimulus = { ...row.matchStimulus };
    for (const [key,value] of Object.entries(stimulus)) matchStimulus[key] = (matchStimulus[key] ?? 0) + value;
    return { ...row, matchCount: row.matchCount + 1, matchLoad: rounding(row.matchLoad + load), matchStimulus,
      condition: applyMatchWork(readiness, { load, energyEnd:work.endEnergy*100, quality }) };
  });
  if (athletes.every((row,i) => row === week.athletes[i])) throw new RangeError('match evidence outside training roster');
  return { status:'accepted', week: { ...week, athletes, receipts:[...week.receipts,{ taskId:summary.taskId,signature }] } };
}

function growthInput(row, absoluteWeek, recovered) {
  const training = {}, match = {};
  for (const key of ATTRIBUTE_KEYS) {
    const planned = row.trainingStimulus[key] ?? 0, played = row.matchStimulus[key] ?? 0;
    const total = planned + played;
    if (!total) continue;
    const scale = 1 / (1 + total / WEEK_PARAMETERS.stimulusScale);
    const combined = Math.round(total * scale);
    const trainingShare = Math.round(planned * scale);
    if (trainingShare) training[key] = trainingShare;
    if (combined > trainingShare) match[key] = combined - trainingShare;
  }
  const recovery = Math.round(recovered.energy * (1 - recovered.fatigue / 130));
  return { absoluteWeek, training, match, recovery, injuryImpact: 0, detraining: {} };
}

export function finishTrainingWeek(week) {
  validateWeek(week);
  const athletes = [], growth = [];
  for (const row of week.athletes) {
    const fraction = row.matchCount ? WEEK_PARAMETERS.playingWeekendRecovery : WEEK_PARAMETERS.freeWeekendRecovery;
    const condition = recoverCondition(row.condition,{ fraction });
    athletes.push({ athleteId:row.athleteId, stamina:row.stamina, condition });
    growth.push({ athleteId:row.athleteId, input:growthInput(row,week.clock.absoluteWeek,condition),
      load:{ training:row.trainingLoad,match:row.matchLoad }, matchCount:row.matchCount });
  }
  return { clock:proposeNextWeek(week.clock), athletes, growth, completedTasks:week.receipts.map(row => row.taskId) };
}
