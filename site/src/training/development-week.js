import {isClosedGrowth} from '../checkpoint/olympus-results.js';
import { ATTRIBUTE_KEYS, isCareerRating, isRatingVector, ratingToTicks, RATING_SCALE } from '../core/attributes.js';
import { validateCareer } from '../core/career.js';
import { createDevelopmentState, developAthlete, DEVELOPMENT_TRIAL } from '../core/development.js';
import { findConfirmedMatchLoad, findConfirmedRulingLoad, validateMatchLoadHistory } from './settlement.js';
import { isToken } from '../core/identity.js';
import { applyCurrentTransaction, checkCurrentCareer, receiptById } from '../core/transactions.js';
import { exact, isWeekAdvance } from '../core/transaction-data.js';
import { isMatchRuling, terminalRuling } from '../core/match-rulings.js';
import { applyHealthForm, createCondition, FORM_PARAMETERS, normalizeTrainingPlan, recoverCondition, TRAINING_INTENSITIES,
  validateCondition } from './conditioning.js';
import { adoptMatchInjury, createHealth, evaluateInjuryWeek, INJURY_CONTEXT_ID, INJURY_TRIAL_ID,
  inspectInjuryTraining, readInjuryRestrictions, validateHealth, verifyInjuryRandom } from './injury.js';
import { applyRegionalMatchLimit, createMedicalMatchContext, latestAcuteInjury, medicalRestrictions } from './medical-match.js';
import { createMatchLoad } from './match-load.js';
import { applyWeekMatch, beginTrainingWeek, finishTrainingWeek, prepareWeekCompetition, WEEK_PARAMETERS } from './week.js';

export const DEVELOPMENT_WEEK_ID = 'm42-career-trial-v1';
const versions = Object.freeze({ development: DEVELOPMENT_TRIAL.id, conditioning: FORM_PARAMETERS.id,
  week: WEEK_PARAMETERS.id, injury: INJURY_TRIAL_ID, competition: INJURY_CONTEXT_ID });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const reject = code => ({ status: 'rejected', code });
const byId = (a, b) => a.athleteId < b.athleteId ? -1 : a.athleteId > b.athleteId ? 1 : 0;
const growthSources = ['training', 'match', 'age', 'disuse', 'injury'];

function validGrowthReport(effect, previous) {
  return isRatingVector(effect.ratings) && exact(effect.changes, ATTRIBUTE_KEYS) && ATTRIBUTE_KEYS.every(key => {
    const change = effect.changes[key];
    return isCareerRating(change?.before) && change.after === effect.ratings[key] &&
      (!previous || change.before === previous.ratings[key]) &&
      change.delta === (ratingToTicks(change.after) - ratingToTicks(change.before)) / RATING_SCALE.ticksPerPoint &&
      (change.mainSource === null || growthSources.includes(change.mainSource)) &&
      exact(change.sourceMicros, growthSources) && Object.values(change.sourceMicros).every(Number.isSafeInteger) &&
      change.remainderMicros === effect.development?.remainderMicros?.[key];
  });
}

export function createDevelopmentSnapshot(career, conditions = {}) {
  if (!career.settlement || career.settlement.receipts.some(row => isWeekAdvance(row.command)) || !validateCareer(career).ok) {
    throw new TypeError('invalid development snapshot starting career');
  }
  const firstWeek = career.clock.absoluteWeek;
  const athletes = career.entities.athletes.filter(row => row.status === 'active').map(athlete => {
    if (!isRatingVector(athlete.ratings) || !athlete.talent) throw new TypeError('development requires ratings and talent');
    return { athleteId: athlete.id, condition: createCondition(conditions[athlete.id]),
      development: createDevelopmentState(athlete.id, firstWeek), health: createHealth(athlete.id, firstWeek) };
  }).sort(byId);
  return { career: structuredClone(career), loads: {}, week: null, activity: null,
    development: { modelId: DEVELOPMENT_WEEK_ID, versions: { ...versions }, firstWeek, athletes, receipts: [] } };
}

// Admission verifies the original M1 match RNG and requires every M1 week
// advance to have its corresponding M4.2 state and effects.
export function validateDevelopmentSnapshot(snapshot, { verifyTaskReplay = true, checkCareerReplay = false } = {}) {
  const { career, development, activity, week } = snapshot ?? {};
  const fail = () => { throw new TypeError('invalid development snapshot'); };
  // Recheck all M1 random cursors once at native admission, independently
  // of archived rally replay. There is no opt-out of an existing strict check.
  if (!career?.settlement || !checkCurrentCareer(career, { verifyTaskReplay:verifyTaskReplay||checkCareerReplay===true }).ok ||
      development?.modelId !== DEVELOPMENT_WEEK_ID || !same(development.versions, versions) ||
      !Array.isArray(development.athletes) || !Array.isArray(development.receipts) || Boolean(activity) !== Boolean(week)) fail();
  const accepted = career.settlement.receipts.filter(row => isWeekAdvance(row.command));
  if (accepted.length !== development.receipts.length || career.clock.absoluteWeek !== development.firstWeek + accepted.length) fail();
  for (const [i, row] of accepted.entries()) {
    const receipt = development.receipts[i];
    if (row.at.absoluteWeek !== development.firstWeek + i || row.at.absoluteWeek !== receipt?.absoluteWeek ||
        row.revision !== receipt.revision || row.parentRevision !== receipt.parentRevision ||
        row.transactionId !== receipt.transactionId || row.command.parametersId !== DEVELOPMENT_WEEK_ID ||
        !Array.isArray(receipt.effects) || !Array.isArray(receipt.withdrawals)) fail();
    if (verifyTaskReplay || i === accepted.length - 1) {
      const previous = new Map(development.receipts[i - 1]?.effects.map(effect => [effect.athleteId, effect]));
      if (receipt.effects.some(effect => i < accepted.length - 1 && isClosedGrowth(effect,receipt.absoluteWeek) ? false :
          !validGrowthReport(effect, previous.get(effect.athleteId)) ||
          !verifyInjuryRandom(effect.athleteId, receipt.absoluteWeek, career.settlement.seedContext, effect.random))) fail();
    }
  }
  const active = career.entities.athletes.filter(row => row.status === 'active');
  const states = new Map(development.athletes.map(row => [row.athleteId, row]));
  const last = development.receipts.at(-1);
  const effects = new Map(last?.effects.map(row => [row.athleteId, row]));
  const change = snapshot.populationChange?.week === career.clock.absoluteWeek ? snapshot.populationChange : null;
  const entered = new Set(change?.entered ?? []), left = new Set(change?.retired ?? []);
  if (change && (!last || change.week !== last.absoluteWeek+1 || entered.size !== change.entered.length ||
      left.size !== change.retired.length || [...entered].some(id=>effects.has(id) || !active.some(row=>row.id===id)) ||
      [...left].some(id=>!effects.has(id) || !career.entities.athletes.some(row=>row.id===id && row.status==='retired')))) fail();
  if (active.length !== development.athletes.length || states.size !== active.length ||
      (last && (last.effects.length !== effects.size || effects.size !== active.length - entered.size + left.size))) fail();
  for (const athlete of active) {
    const row = states.get(athlete.id), effect = effects.get(athlete.id);
    const priorWeek = entered.has(athlete.id) ? null : last?.absoluteWeek ?? null;
    if (!row || row.health?.athleteId !== athlete.id || row.development?.athleteId !== athlete.id ||
        row.development.modelId !== versions.development || row.development.lastAppliedWeek !== priorWeek ||
        row.health.lastAppliedWeek !== row.development.lastAppliedWeek ||
        (last && priorWeek!==null && (!effect || !same(athlete.ratings, effect.ratings) || !same(row.health, effect.health) ||
          !same(row.development, effect.development) || !same(row.condition, effect.condition)))) fail();
    if (entered.has(athlete.id) && (!same(row.health,createHealth(athlete.id,change.week)) ||
        !same(row.development,createDevelopmentState(athlete.id,change.week)) || !same(row.condition,createCondition()))) fail();
    validateHealth(row.health);
    validateCondition(row.condition);
  }
  if (activity && (activity.absoluteWeek !== career.clock.absoluteWeek || activity.clock.absoluteWeek !== activity.absoluteWeek ||
      activity.clock.lastEventOrder > career.clock.lastEventOrder || week.clock.absoluteWeek !== activity.absoluteWeek)) fail();
  const acuteAtWeek = new Map();
  for (const [matchId, load] of Object.entries(snapshot.loads ?? {})) {
    if (!load.rulings?.length) continue;
    if (verifyTaskReplay) validateMatchLoadHistory(snapshot, matchId);
    const absoluteWeek = load.checkpoint.state.absoluteWeek;
    if (!verifyTaskReplay && absoluteWeek !== last?.absoluteWeek) continue;
    for (const ruling of load.rulings) for (const review of ruling.reviews) {
      if (!review.episode) continue;
      const key = `${absoluteWeek}:${review.athleteId}`;
      if (acuteAtWeek.has(key)) fail();
      acuteAtWeek.set(key, review.episode);
    }
  }
  // Confirm a closed match's historical injury against that athlete's real
  // published weekly episode; a summary cannot invent, move or duplicate it.
  for (const [id,row] of Object.entries(snapshot.settledMatches??{})) {
    const absoluteWeek=row.summary?.absoluteWeek;
    if (!verifyTaskReplay&&absoluteWeek!==last?.absoluteWeek) continue;
    for (const ruling of row.rulings??[]) for(const review of ruling.reviews) {
      if(!review.episode)continue;
      const key=absoluteWeek+':'+review.athleteId;
      if(!Number.isSafeInteger(absoluteWeek)||absoluteWeek>=career.clock.absoluteWeek||
         row.summary.matchId!==id||review.episode.occurredWeek!==absoluteWeek||
         acuteAtWeek.has(key))fail();
      acuteAtWeek.set(key,review.episode);
    }
  }
  for (const receipt of development.receipts) {
    if (!verifyTaskReplay && receipt !== last) continue;
    for (const effect of receipt.effects) {
      const acute = acuteAtWeek.get(`${receipt.absoluteWeek}:${effect.athleteId}`) ?? null;
      const published = effect.health?.active?.source.phase === 'in-match' &&
        effect.health.active.occurredWeek === receipt.absoluteWeek ? effect.health.active : null;
      if (!same(acute, published)) fail();
      if(acute)acuteAtWeek.delete(receipt.absoluteWeek+':'+effect.athleteId);
    }
  }
  for(const key of acuteAtWeek.keys())if(!activity||!key.startsWith(activity.absoluteWeek+':'))fail();
  return true;
}

export function transitionDevelopmentPopulation(snapshot, nextCareer, retired, born) {
  const week = snapshot.career.clock.absoluteWeek;
  const retiredIds = new Set(retired.map(row=>row.athleteId));
  const added = born.map(athlete=>({ athleteId:athlete.id,condition:createCondition(),
    development:createDevelopmentState(athlete.id,week),health:createHealth(athlete.id,week) }));
  const next = { ...snapshot,career:nextCareer,
    populationChange:{ week,retired:[...retiredIds],entered:added.map(row=>row.athleteId) },
    development:{ ...snapshot.development,athletes:[...snapshot.development.athletes.filter(row=>!retiredIds.has(row.athleteId)),...added].sort(byId) } };
  validateDevelopmentSnapshot(next,{ verifyTaskReplay:false });
  return next;
}

function plannedTraining(snapshot, plans, clock = snapshot.career.clock) {
  const athletes = new Map(snapshot.career.entities.athletes.map(row => [row.id, row]));
  return beginTrainingWeek({ clock, plans, athletes: snapshot.development.athletes.map(row =>
    ({ athleteId: row.athleteId, stamina: athletes.get(row.athleteId).ratings.stamina, condition: row.condition })) });
}

function validatedPlans(snapshot, plans) {
  return plans.map(({ athleteId, plan }) => {
    const tracked = snapshot.development.athletes.find(row => row.athleteId === athleteId);
    if (!tracked) throw new RangeError('unknown training athlete');
    const normalized = normalizeTrainingPlan(plan);
    const restriction = inspectInjuryTraining(tracked.health, normalized);
    if (restriction.status !== 'allowed') throw new RangeError('revised training plan required: ' + restriction.maxIntensity);
    return { athleteId, plan: normalized };
  }).sort(byId);
}

export function openDevelopmentWeek(snapshot, { plans = [], matchIds = [] } = {}) {
  validateDevelopmentSnapshot(snapshot);
  const { career } = snapshot;
  if (snapshot.activity || career.entities.matches.some(row => ['live', 'suspended'].includes(row.status)) ||
      !Array.isArray(matchIds) || new Set(matchIds).size !== matchIds.length) throw new RangeError('invalid development week opening');
  const clock = career.clock;
  for (const id of matchIds) {
    const match = career.entities.matches.find(row => row.id === id && row.status === 'planned');
    if (!match || !career.entities.events.some(row => row.id === match.eventId && row.absoluteWeek === clock.absoluteWeek)) {
      throw new RangeError('invalid scheduled match');
    }
  }
  const clean = validatedPlans(snapshot, plans);
  return { ...snapshot, week: plannedTraining(snapshot, clean),
    activity: { absoluteWeek: clock.absoluteWeek, clock: { ...clock }, plans: clean, matchIds: [...matchIds],
      starts: [], withdrawals: [] } };
}

function entrants(career, match) {
  return match.entryIds.flatMap(id => {
    const { entrant } = career.entities.registrations.find(row => row.id === id);
    const ids = entrant.kind === 'athlete' ? [entrant.id] : career.entities.pairs.find(row => row.id === entrant.id).athleteIds;
    return ids.map(athleteId => career.entities.athletes.find(row => row.id === athleteId));
  });
}

function participation(snapshot, athletes, acknowledged) {
  if (!Array.isArray(acknowledged) || new Set(acknowledged).size !== acknowledged.length ||
      acknowledged.some(id => !athletes.some(row => row.id === id))) throw new RangeError('invalid acknowledgement');
  return athletes.map(athlete => {
    const current = snapshot.development.athletes.find(row => row.athleteId === athlete.id);
    if (!current) throw new RangeError('athlete not scheduled for development');
    return medicalRestrictions(current.health, latestAcuteInjury(snapshot, athlete.id, snapshot.career.clock.absoluteWeek),
      acknowledged.includes(athlete.id));
  });
}

function injuryContext(state, restrictions) {
  const players = state.players.map((player, index) => {
    const guidance = restrictions[index];
    if (!guidance.region) return player;
    const impact = (1 - Math.min(...Object.values(guidance.activityLimits))) * .25;
    return applyRegionalMatchLimit(player, guidance.region, impact);
  });
  return { ...state, players };
}

export function withdrawDevelopmentMatch(snapshot, { matchId, athleteId }) {
  const { career, activity } = snapshot;
  const match = career.entities.matches.find(row => row.id === matchId && row.status === 'planned');
  const tracked = snapshot.development.athletes.find(row => row.athleteId === athleteId);
  if (!match || !tracked || !activity?.matchIds.includes(matchId) ||
      activity.withdrawals.some(row => row.matchId === matchId) || !entrants(career, match).some(row => row.id === athleteId)) {
    throw new RangeError('invalid match withdrawal');
  }
  const medical = readInjuryRestrictions(tracked.health);
  if (!medical.region) throw new RangeError('injury withdrawal requires an injury or gradual return');
  const disposition = { matchId, athleteId, type: 'withdrawal-before-start', medical: medical.match.reason };
  return { ...snapshot, activity: { ...activity, withdrawals: [...activity.withdrawals, disposition] } };
}

// Actual match state is constructed from the registered entrants. Short-term
// availability is tested before asking M1 to create the original match task.
export function startDevelopmentMatch(snapshot, { matchId, transactionId, revision, acknowledged = [], arrangements = {}, medicalReview = false }) {
  const { career, activity } = snapshot;
  if (!activity?.matchIds.includes(matchId) || activity.starts.some(row => row.matchId === matchId) ||
      activity.withdrawals.some(row => row.matchId === matchId) ||
      career.entities.matches.some(row => ['live', 'suspended'].includes(row.status)) || typeof medicalReview !== 'boolean') return reject('match-start-conflict');
  const match = career.entities.matches.find(row => row.id === matchId && row.status === 'planned');
  if (!match) return reject('match-start-conflict');
  const event = career.entities.events.find(row => row.id === match.eventId);
  const athletes = entrants(career, match);
  const restrictions = participation(snapshot, athletes, acknowledged);
  if (restrictions.some(row => row.match.status === 'blocked')) return { status: 'blocked', restrictions,
    outcomeType: 'withdrawal-before-start' };
  if (restrictions.some(row => row.match.status === 'confirmation-required')) {
    return { status: 'confirmation-required', restrictions };
  }
  const state = injuryContext(prepareWeekCompetition(snapshot.week, { ...arrangements, category: match.category, careerId: career.careerId,
    matchId, absoluteWeek: activity.absoluteWeek, seedContext: career.settlement.seedContext, entryIds: match.entryIds, athletes }), restrictions);
  const checkpoint = createMatchLoad(state, { careerId: career.careerId, entryIds: match.entryIds }).checkpoint(state);
  const request = { careerId: career.careerId, transactionId, parentRevision: career.revision, revision,
    command: { type: 'start-match', matchId, rulesetId: event.rulesetId, parametersId: event.parametersId } };
  if (state.rulesetId !== event.rulesetId || state.parametersId !== event.parametersId) return reject('version-mismatch');
  const next = applyCurrentTransaction(career,request,snapshot.tournamentExecution);
  if (next.status !== 'accepted') return next;
  return { status: 'started', restrictions, snapshot: { ...snapshot, career: next.state,
    activity: { ...activity, starts: [...activity.starts, { matchId, revision, acknowledged: [...acknowledged] }] },
    loads: { ...snapshot.loads, [matchId]: { checkpoint, receipts: [], summary: null,
      ...(medicalReview ? { medical: createMedicalMatchContext(snapshot, state), origin: structuredClone(checkpoint) } : {}) } } } };
}

function confirmedWeek(snapshot) {
  const { career, activity } = snapshot;
  const week = activity.absoluteWeek;
  const stored = career.settlement.receipts.filter(row => row.at.absoluteWeek === week && row.command.type !== 'advance-development-week');
  const completions = stored.filter(row => row.command.type === 'complete-match' ||
    isMatchRuling(row.command) && terminalRuling(row.command.ruling));
  const withdrawn = new Set();
  for (const record of activity.withdrawals) {
    const reproduced = withdrawDevelopmentMatch({ ...snapshot, activity: { ...activity, withdrawals: [] } }, record);
    if (!same(record, reproduced.activity.withdrawals[0]) || withdrawn.has(record.matchId)) throw new RangeError('invalid withdrawal evidence');
    withdrawn.add(record.matchId);
  }
  const required = activity.matchIds.filter(id => !withdrawn.has(id));
  if (career.entities.matches.some(row => ['live', 'suspended'].includes(row.status)) || completions.length !== required.length) {
    throw new RangeError('unfinished match in development week');
  }
  const beforeStart = completions.filter(row => isMatchRuling(row.command) && !row.command.ruling.at).length;
  if (stored.filter(row => row.command.type === 'start-match').length !== activity.starts.length ||
      activity.starts.length + beforeStart !== required.length) throw new RangeError('match missing eligibility authorization');
  const registered = new Set(required);
  let replayed = plannedTraining(snapshot, validatedPlans(snapshot, activity.plans), activity.clock);
  const matchEvidence = [], previousLoads = {};
  for (const receipt of stored) {
    const { command } = receipt, { matchId } = command;
    if (command.type === 'start-match') {
      const start = activity.starts.find(item => item.matchId === matchId && item.revision === receipt.revision);
      if (!registered.has(matchId) || !start) throw new RangeError('unregistered match receipt');
      const match = career.entities.matches.find(item => item.id === matchId);
      const athletes = entrants(career, match), load = snapshot.loads[matchId];
      const initial = (load.origin ?? load.checkpoint).state;
      const actualRoster = initial.players.map(player => athletes.find(item => item.id === player.id));
      const atStart = { ...snapshot, week: replayed, loads: previousLoads };
      const recordedLimits = participation(atStart, actualRoster, start.acknowledged);
      const expected = injuryContext({ players: initial.players.map((player, index) => ({
        ...player, ratings: actualRoster[index].ratings,
      })) }, recordedLimits);
      if (recordedLimits.some(limit => !limit.match.eligible) ||
          !same(expected.players.map(player => player.ratings), initial.players.map(player => player.ratings)) ||
          (load.medical && !same(load.medical, createMedicalMatchContext(atStart, initial)))) {
        throw new RangeError('confirmed match eligibility or injury context conflict');
      }
    }
    if (!completions.includes(receipt)) continue;
    if (!registered.has(matchId)) throw new RangeError('unregistered match receipt');
    const summary = isMatchRuling(command) ? findConfirmedRulingLoad(snapshot, receipt) : findConfirmedMatchLoad(snapshot, receipt);
    if (summary) {
      matchEvidence.push(summary);
      replayed = applyWeekMatch(replayed, summary).week;
    }
    if (snapshot.loads[matchId]) previousLoads[matchId] = snapshot.loads[matchId];
  }
  if (!same(replayed, snapshot.week)) throw new RangeError('training week conflicts with confirmed evidence');
  return { matchEvidence, finished: finishTrainingWeek(replayed) };
}

function exposureByAthlete(matchEvidence) {
  const byAthlete = new Map();
  for (const summary of matchEvidence) {
    for (const row of summary.players) {
      const entry = byAthlete.get(row.athleteId) ?? { matchTaskIds: [], exposure: { movementM: 0, strokes: 0, shots: {} } };
      entry.matchTaskIds.push(summary.taskId);
      entry.exposure.movementM += row.movementM;
      entry.exposure.strokes += row.strokes;
      for (const [shot, count] of Object.entries(row.shots)) entry.exposure.shots[shot] = (entry.exposure.shots[shot] ?? 0) + count;
      byAthlete.set(row.athleteId, entry);
    }
  }
  return byAthlete;
}

export function prepareDevelopmentClose(snapshot, { transactionId, revision }, trainingSupport) {
  if (!snapshot.activity || !isToken(transactionId) || !isToken(revision)) throw new RangeError('development week is not open');
  validateDevelopmentSnapshot(snapshot, { verifyTaskReplay: false });
  const { career, activity, development } = snapshot, absoluteWeek = activity.absoluteWeek;
  const { matchEvidence, finished } = confirmedWeek(snapshot);
  const exposures = exposureByAthlete(matchEvidence);
  const athletes = new Map(career.entities.athletes.map(row => [row.id, row]));
  const training = new Map(activity.plans.map(row => [row.athleteId, row.plan]));
  const effects = development.athletes.map((row, index) => {
    const athlete = athletes.get(row.athleteId);
    const { input:baseInput, load, matchCount } = finished.growth[index];
    const actual = exposures.get(athlete.id), plan = training.get(athlete.id) ?? null;
    const support = trainingSupport?.(athlete.id,plan);
    const condition = support?.recoveryBonus ? recoverCondition(finished.athletes[index].condition,
      {fraction:support.recoveryBonus}) : finished.athletes[index].condition;
    const input = support?.stimulusBonus ? { ...baseInput,
      training:Object.fromEntries(Object.entries(baseInput.training).map(([key,value])=>
        [key,Math.min(100,Math.round(value*(1+support.stimulusBonus)))])) } : baseInput;
    const sources = { trainingId: plan ? 'training:' + athlete.id + ':' + absoluteWeek : null,
      matchTaskIds: actual?.matchTaskIds ?? [] };
    const injuryInput = { athlete, absoluteWeek, condition, training: input.training,
      match: input.match, load, recovery: input.recovery, seedContext: career.settlement.seedContext, sources,
      ...(actual ? { exposure: actual.exposure } : {}) };
    const acute = latestAcuteInjury(snapshot, athlete.id, absoluteWeek);
    const injury = acute ? adoptMatchInjury(row.health, injuryInput, acute) : evaluateInjuryWeek(row.health, injuryInput);
    const adjusted = readInjuryRestrictions(injury.health);
    const readiness = adjusted.stage === 'active' ? Math.min(...Object.values(adjusted.activityLimits)) : adjusted.returnReadiness / 100;
    const growth = developAthlete(athlete, row.development, { ...input,
      injuryImpact: injury.injuryImpact, lastingInjury: injury.lastingInjury });
    return { athleteId: athlete.id, ratings: growth.ratings, changes: growth.changes, development: growth.state,
      condition: applyHealthForm(condition, { readiness }), health: injury.health, injuryEvents: injury.events,
      risk: injury.risk, random: injury.random, plan, load, matchCount, recovery: input.recovery,
      stimulus: { training: input.training, match: input.match }, sources };
  });
  return { careerId: career.careerId, transactionId, parentRevision: career.revision, revision,
    absoluteWeek, effects, withdrawals: structuredClone(activity.withdrawals) };
}

export function submitDevelopmentClose(adapter, proposed, trainingSupport) {
  return publishClose(adapter,proposed,trainingSupport,false);
}

// Fresh authoritative action only: neither a pre-computed packet nor the
// resulting growth is accepted from the caller. No external writes before
// validation. The proposal path above still reproduces untrusted effects.
export function closeCurrentDevelopment(before, request, trainingSupport){
  const current=prepareDevelopmentClose(before,request,trainingSupport);
  let snapshot=before;
  const result=publishClose({read:()=>before,write:value=>{snapshot=value}},current,trainingSupport,true);
  return {...result,snapshot};
}

function publishClose(adapter, proposed, trainingSupport, local) {
  const before = adapter.read(), { career } = before;
  if (proposed?.careerId !== career.careerId) return reject('wrong-career');
  const known = before.development.receipts.find(row => row.absoluteWeek === proposed.absoluteWeek);
  const reused = receiptById(career,proposed.transactionId);
  if (reused && (!known || reused.revision !== known.revision)) return reject('transaction-conflict');
  if (known) {
    const authorization = career.settlement.receipts.find(row => row.revision === known.revision && isWeekAdvance(row.command));
    return authorization && known.parentRevision === proposed.parentRevision && same(known.effects, proposed.effects) &&
      same(known.withdrawals, proposed.withdrawals)
      ? { status: 'already-processed', revision: known.revision } : reject('development-proof-conflict');
  }
  if (proposed.parentRevision !== career.revision) return reject('stale-parent');
  let expected;
  try { expected = local ? proposed : prepareDevelopmentClose(before, proposed, trainingSupport); } catch { return reject('invalid-development-week'); }
  if (!local&&!same(expected, proposed)) return reject('development-proof-conflict');
  const { careerId, transactionId, parentRevision, revision, absoluteWeek, effects, withdrawals } = expected;
  const accepted = applyCurrentTransaction(career, { careerId, transactionId, parentRevision, revision,
    command: { type: 'advance-development-week', absoluteWeek, parametersId: DEVELOPMENT_WEEK_ID } },local);
  if (accepted.status !== 'accepted') return accepted;
  const byAthlete = new Map(effects.map(row => [row.athleteId, row.ratings]));
  const nextCareer = { ...accepted.state, entities: { ...accepted.state.entities,
    athletes: accepted.state.entities.athletes.map(row => byAthlete.has(row.id) ? { ...row, ratings: byAthlete.get(row.id) } : row) } };
  const athletes = effects.map(({ athleteId, development, health, condition }) => ({ athleteId, development, health, condition }));
  const receipt = { transactionId, parentRevision, revision, absoluteWeek, effects, withdrawals };
  const next = { ...before, career: nextCareer, week: null, activity: null,
    development: { ...before.development, athletes, receipts: [...before.development.receipts, receipt] } };
  validateDevelopmentSnapshot(next, { verifyTaskReplay: false });
  try { adapter.write(next); } catch { return { status: 'unconfirmed-write' }; }
  return { status: 'accepted', revision };
}

export function readDevelopmentReport(snapshot, athleteId) {
  const receipt = snapshot.development.receipts.at(-1);
  const row = receipt?.effects.find(item => item.athleteId === athleteId);
  if (!row) return null;
  const available = readInjuryRestrictions(row.health);
  const changes = ATTRIBUTE_KEYS.map(attribute => ({ attribute, delta: row.changes[attribute].delta,
    cause: row.changes[attribute].mainSource }));
  const improved = changes.filter(change => change.delta > 0);
  const declined = changes.filter(change => change.delta < 0);
  const advice = available.stage === 'returning' ? 'gradual-return' : available.stage === 'active' ? 'injury-recovery' :
    row.condition.fatigue >= 55 || row.recovery < 50 ? 'reduce-load' : row.plan && row.load.training > 0
      ? 'maintain-or-adjust-focus' : 'review-next-week';
  const focus = row.plan?.focus ?? null;
  const nominal = row.plan ? TRAINING_INTENSITIES[row.plan.intensity].stimulus : 0;
  const effective = row.stimulus.training[focus] ?? 0;
  const suitability = !row.plan ? 'unplanned' : row.plan.direction === 'recovery' || row.plan.intensity === 'rest'
    ? 'recovery' : advice === 'reduce-load' || (nominal > 0 && effective < nominal * .35) ? 'limited-adaptation' : 'productive';
  return { athleteId, week: receipt.absoluteWeek, improved, declined, maintained: ATTRIBUTE_KEYS.length - improved.length - declined.length,
    condition: { ...row.condition }, health: available, advice,
    training: { focus, intensity: row.plan?.intensity ?? null, actualLoad: row.load.training,
      nominalFocusStimulus: nominal, effectiveFocusStimulus: effective, suitability, recovery: row.recovery },
    matchCount: row.matchCount };
}
