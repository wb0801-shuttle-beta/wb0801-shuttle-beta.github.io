import { isRatingVector } from '../core/attributes.js';
import { readAthleteBody } from '../core/physique.js';
import { AGE_CAPACITY_ID, readAgeCapacity } from '../core/age-capacity.js';
import { createRandomCursor, deriveTaskStream, RNG_ALGORITHM } from '../core/random.js';
import { isAbsoluteWeek } from '../core/time.js';
import { matchTaskId, validSeedContext } from '../core/transaction-data.js';
import { awardRally, doublesService, DOUBLES_RULESET_ID, gameWinner, initialScore, judgeService, LAWS,
  other, side, teamOf, teamSlots, validEnds } from './rules.js';
import { playerSnapshot, resetMovement, servicePositions } from './motion.js';
import { clamp, PARAMETERS, SHOT_PARAMETERS as SHOTS } from './parameters.js';
import { makeShot, playFlight } from './shots.js';
import { initializeObservations, intervalTactic, normalizeTactic, recordObservation } from './tactics.js';
import { speedAt } from './flight.js';
import { DOUBLES_PARAMETERS, DOUBLES_PLANS, doublesPositions } from './doubles-court.js';
import { createPairId, isPairCategory } from '../core/identity.js';
import { AGE_MATCH_PARAMETERS, launchLimit, readMatchAgeModel, staminaForEffort, validateAgeExecution } from './age-execution.js';

export const MATCH_STATE_VERSION = 2;
const finite = (x, min, max) => Number.isFinite(x) && x >= min && x <= max;
const whole = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
const point = value => finite(value?.x, -14, 14) && finite(value?.y, -10, 10);
const pose = value => point(value) && finite(value.h, 0, 6);
const hasShot = key => typeof key === 'string' && Object.hasOwn(SHOTS, key);
const incidents = ['external-interference', 'shuttle-broken', 'unsighted', 'caught-after-return'];

function abort(code, message) { return Object.assign(new Error(message), { code }); }
function projectPlayer(athlete, absoluteWeek, pos, energy, ageModel) {
  if (typeof athlete?.id !== 'string' || !athlete.id.trim() || !['left', 'right'].includes(athlete.hand) ||
      !isRatingVector(athlete.ratings)) throw new TypeError('invalid singles athlete');
  const body = readAthleteBody(athlete, absoluteWeek);
  if (!body.geometry) throw new RangeError('singles requires current measured or modeled stature');
  const geometry = { height: body.heightMm / 1000, shoulder: body.geometry.shoulderHeightMm / 1000,
    arm: body.geometry.armLengthMm / 1000, armSpan: body.geometry.armSpanMm / 1000,
    pelvis: body.geometry.pelvisHeightMm / 1000 };
  if (!validGeometry(geometry)) throw new RangeError('invalid singles body geometry');
  return { id: athlete.id, hand: athlete.hand, ratings: { ...athlete.ratings }, geometry,
    pos, vel: { x: 0, y: 0 }, energy, phase: 'ready',
    ...(ageModel ? { ageExecution: readAgeCapacity(athlete, absoluteWeek) } : {}) };
}

export function matchParameters(doubles, ageModel) {
  if (readMatchAgeModel(ageModel)) return doubles ? AGE_MATCH_PARAMETERS.doubles : AGE_MATCH_PARAMETERS.singles;
  return doubles ? DOUBLES_PARAMETERS.id : PARAMETERS.id;
}

export function initializeMatch({ matchId, absoluteWeek, seedContext, athletes, firstServer = 0, ends, startingEnergy = 1,
  tactics = [{}, {}], ageModel }, pair = null) {
  const count = pair ? 4 : 2;
  if (typeof matchId !== 'string' || !/^[a-zA-Z0-9:._/-]{1,140}$/.test(matchId) || !isAbsoluteWeek(absoluteWeek) ||
      !validSeedContext(seedContext) || !Array.isArray(athletes) || athletes.length !== count ||
      new Set(athletes.map(p => p?.id)).size !== count || !finite(startingEnergy, 0, 1) ||
      !Array.isArray(tactics) || tactics.length !== 2) throw new TypeError('invalid match input');
  const score = initialScore(firstServer, ends);
  const initial = pair ? doublesPositions(score, firstServer, pair.openingSlots, 0) : servicePositions(score);
  const taskId = matchTaskId(matchId);
  return { version: MATCH_STATE_VERSION, rulesetId: pair ? DOUBLES_RULESET_ID : LAWS.id,
    parametersId: matchParameters(Boolean(pair), ageModel), matchId, taskId,
    absoluteWeek, seedContext: { ...seedContext }, rng: deriveTaskStream(seedContext, 'match', taskId),
    score, players: athletes.map((player, i) => ({ ...projectPlayer(player, absoluteWeek, initial[i], startingEnergy, ageModel),
      ...(pair ? { sex: player.sex } : {}) })),
    tactics: tactics.map(normalizeTactic), observations: athletes.map(initializeObservations),
    phase: 'serve', flight: null, seq: 0, timeMs: 0, rally: 1, strokes: 0, waitingMs: 0, interval: null,
    ...(ageModel ? { ageModel } : {}),
    ...(pair ? { ...pair, firstServer, serviceTurns: 0, formation: [null,null] } : {}) };
}

function validGeometry(value) {
  return finite(value?.height, 1.2, 2.3) && finite(value.shoulder, 0.8, 2.0) && finite(value.arm, 0.35, 1.1) &&
    finite(value.armSpan, 1.1, 2.6) && finite(value.pelvis, 0.45, 1.4);
}
function validFlight(flight, state) {
  const { score } = state, doubles = state.rulesetId === DOUBLES_RULESET_ID;
  if (!flight || !hasShot(flight.kind)) return false;
  const serve = flight.kind.startsWith('serve-');
  const expected = doubles && serve ? doublesService(score, state.firstServer, state.openingSlots, state.serviceTurns) : null;
  const participants = doubles ? whole(flight.actor, 0, 3) &&
    (expected ? flight.actor === expected.actor && flight.receiver === expected.receiver &&
      flight.serviceLane === expected.receiverY && state.strokes === 1 : flight.receiver === null && state.strokes >= 2) :
    side(flight.actor) && flight.receiver === other(flight.actor);
  const ceiling = participants && launchLimit(state.players[flight.actor], flight.kind);
  return participants &&
    pose(flight.from) && point(flight.to) && Array.isArray(flight.controls) && flight.controls.length === 2 &&
    flight.controls.every(h => finite(h, .05, 9)) && flight.drag === SHOTS[flight.kind].drag &&
    finite(flight.averageHorizontalMps, 0, 100) && finite(flight.initialMps, 0, ceiling === undefined ? 220 : ceiling + 1e-7) &&
    finite(flight.cue?.depth, 0, 7) && finite(flight.cue.direction, -1, 1) &&
    finite(flight.cue.delayMs, 0, 65) && finite(flight.cue.disguise, 0, 1) && typeof flight.cue.disguised === 'boolean' &&
    finite(flight.angleDeg, -90, 90) && finite(flight.approachPressure, 0, 1) &&
    whole(flight.durationMs, PARAMETERS.minFlightMs, PARAMETERS.maxFlightMs) &&
    flight.from.x * score.ends[teamOf(flight.actor,doubles)] > 0 &&
    (flight.kind.startsWith('serve-') ? [-1, 1].includes(flight.serviceLane) : flight.serviceLane === null);
}
function validScore(score) {
  const pair = value => Array.isArray(value) && value.length === 2 &&
    value.every(point => whole(point, 0, LAWS.cap));
  if (!pair(score?.points) || !pair(score.gameWins) || !Array.isArray(score.games) || score.games.length > 3 ||
      !score.games.every(value => pair(value) && gameWinner(value) !== null) ||
      !side(score.server) || !validEnds(score.ends) || ![0, 1, null].includes(score.winner) ||
      typeof score.intervalTaken !== 'boolean') return false;
  const wins = [0, 0];
  for (const [i, game] of score.games.entries()) {
    const winner = gameWinner(game);
    const previous = game.map((value, side) => value - Number(side === winner));
    if (gameWinner(previous) !== null) return false;
    if (++wins[winner] >= LAWS.gamesToWin && i !== score.games.length - 1) return false;
  }
  const expected = wins.indexOf(LAWS.gamesToWin);
  return wins.every((w, i) => w === score.gameWins[i]) &&
    score.intervalTaken === (Math.max(...score.points) >= LAWS.intervalPoint) &&
    (expected < 0 ? score.winner === null && gameWinner(score.points) === null :
      score.winner === expected && gameWinner(score.points) === expected &&
      score.points.every((p, i) => p === score.games.at(-1)[i]));
}

export function serializeMatch(state) { return JSON.stringify(state); }
function validMemory(memory) {
  return memory && ['opponentShots', 'ownFaults', 'ownWinners', 'lost', 'won', 'repeat'].every(key =>
    whole(memory[key], 0, PARAMETERS.maxSteps)) &&
    ['recentShort', 'fastShare'].every(key => finite(memory[key], 0, 1)) && finite(memory.opponentDepth, 0, 14) &&
    (memory.lastKind === null || hasShot(memory.lastKind)) && (memory.lastDepth === null || finite(memory.lastDepth, 0, 14));
}

function validDoublesMeta(state) {
  if (!isPairCategory(state.category) || !side(state.firstServer) || !whole(state.serviceTurns,0,42) ||
      !Array.isArray(state.entries) || state.entries.length !== 2 || state.entries[0]?.entryId === state.entries[1]?.entryId ||
      !Array.isArray(state.openingSlots) || state.openingSlots.length !== 3 ||
      !state.openingSlots.every(row => Array.isArray(row) && row.length === 2 &&
        row.every((slot, i) => teamSlots(i).includes(slot))) ||
      !Array.isArray(state.plans) || state.plans.length !== 2 || !state.plans.every(plan => Object.hasOwn(DOUBLES_PLANS,plan)) ||
      !Array.isArray(state.coordination) || state.coordination.length !== 2 || !state.coordination.every(v => finite(v,0,1)) ||
      !Array.isArray(state.formation) || state.formation.length !== 2) return false;
  for (const i of [0,1]) {
    const slots = teamSlots(i), team = slots.map(slot => state.players[slot]);
    const entry = state.entries[i], formation = state.formation[i];
    if (!entry || typeof entry.entryId !== 'string' || !entry.entryId.trim() ||
        JSON.stringify(entry.athleteIds) !== JSON.stringify(team.map(p => p.id).sort()) ||
        entry.pairId !== createPairId(state.careerId,state.category,...team.map(p => p.id))) return false;
    const sexes = team.map(p => p.sex).sort().join('/');
    if (sexes !== ({MD:'male/male',WD:'female/female',XD:'female/male'})[state.category]) return false;
    if (formation && (!['attack','defence','transition'].includes(formation.mode) ||
        !slots.every(slot => point(formation.targets?.[slot])) ||
        (formation.mode === 'attack' ? !slots.includes(formation.rear) ||
          formation.roles?.[formation.rear] !== 'rear' || formation.roles?.[formation.rear ^ 1] !== 'front' :
          formation.rear !== null || slots.map(slot => formation.roles?.[slot]).sort().join('/') !== 'left/right'))) return false;
  }
  if (state.score.winner === null) doublesService(state.score,state.firstServer,state.openingSlots,state.serviceTurns);
  return true;
}

export function restoreMatch(json, doubles) {
  const state = JSON.parse(json);
  const count = doubles ? 4 : 2;
  if (state?.version !== MATCH_STATE_VERSION || state.rulesetId !== (doubles ? DOUBLES_RULESET_ID : LAWS.id) ||
      ![undefined, AGE_CAPACITY_ID].includes(state.ageModel) || state.parametersId !== matchParameters(doubles, state.ageModel) ||
      !isAbsoluteWeek(state.absoluteWeek) || !validSeedContext(state.seedContext) ||
      typeof state.matchId !== 'string' || !/^[a-zA-Z0-9:._/-]{1,140}$/.test(state.matchId) ||
      state.taskId !== matchTaskId(state.matchId) ||
      !whole(state.seq, 0, PARAMETERS.maxSteps * 10) || !finite(state.timeMs, 0, 5e8) ||
      !whole(state.rally, 1, PARAMETERS.maxSteps) || !whole(state.strokes, 0, PARAMETERS.maxRallyStrokes) ||
      !whole(state.waitingMs, 0, LAWS.betweenGamesMs) || !validScore(state.score) ||
      !['serve', 'flight', 'setup', 'finished'].includes(state.phase) ||
      (state.interval !== null && (state.phase !== 'setup' || !['mid-game', 'between-games'].includes(state.interval))) ||
      !Array.isArray(state.observations) || state.observations.length !== count || !state.observations.every(validMemory) ||
      !Array.isArray(state.tactics) || state.tactics.length !== 2 ||
      !state.tactics.every(tactic => Object.entries(normalizeTactic(tactic)).every(([key, value]) => tactic?.[key] === value)) ||
      (state.phase === 'finished') !== (state.score.winner !== null) ||
      !Array.isArray(state.players) || state.players.length !== count || new Set(state.players.map(p => p?.id)).size !== count ||
      !state.players.every(player => typeof player?.id === 'string' && player.id.trim() &&
        ['left', 'right'].includes(player.hand) && isRatingVector(player.ratings) && validGeometry(player.geometry) &&
        point(player.pos) && point(player.vel) && finite(player.energy, 0, 1) &&
        (doubles && player.phase === 'cover' || ['ready','swing','approach','recover','read'].includes(player.phase)))) {
    throw new TypeError('invalid match checkpoint');
  }
  if (state.players.some(player => state.ageModel
    ? !validateAgeExecution(player.ageExecution, state.absoluteWeek)
    : Object.hasOwn(player, 'ageExecution'))) throw new TypeError('invalid age execution checkpoint');
  if (doubles && !validDoublesMeta(state)) throw new TypeError('invalid doubles checkpoint');
  if (state.phase === 'flight' ? !validFlight(state.flight, state) || state.strokes === 0 : state.flight !== null) {
    throw new TypeError('invalid checkpoint flight');
  }
  if (state.flight && Math.abs(speedAt(state.flight, 0) - state.flight.initialMps) > 1e-7) {
    throw new TypeError('invalid checkpoint flight speed');
  }
  const current = createRandomCursor(RNG_ALGORITHM, state.rng);
  if (!whole(state.rng.draws, 0, PARAMETERS.maxSteps * 20)) throw new RangeError('invalid random history size');
  const replay = createRandomCursor(RNG_ALGORITHM, deriveTaskStream(state.seedContext, 'match', state.taskId));
  for (let i = 0; i < state.rng.draws; i++) replay.uint32();
  if (replay.snapshot().state !== current.snapshot().state) throw new RangeError('random checkpoint diverges from task seed');
  return state;
}

export function adjustTactics(state, player, options) {
  if (state.phase !== 'setup' || state.interval === null) throw new RangeError('tactical adjustment requires an interval');
  if (!side(player) || state.tactics[player].mode !== 'manual') throw new RangeError('tactical adjustment requires manual authority');
  const current = state.tactics[player];
  const next = normalizeTactic({ ...(options?.template && options.template !== current.template ? {} : current),
    ...options, mode: 'manual' });
  return { ...state, tactics: state.tactics.map((current, i) => i === player ? next : current) };
}

export function stepMatch(input, { intent, incident, receiverReady = true, samples = true, watchDiagnostics = false } = {}, doubles = false) {
  if (input?.version !== MATCH_STATE_VERSION || input.rulesetId !== (doubles ? DOUBLES_RULESET_ID : LAWS.id) ||
      input.parametersId !== matchParameters(doubles, input.ageModel)) {
    throw new TypeError('unsupported match state');
  }
  if (intent !== undefined && !hasShot(intent)) throw new TypeError('unknown shot intent');
  if (incident !== undefined && !incidents.includes(incident)) throw new TypeError('unsupported match incident');
  if (typeof receiverReady !== 'boolean' || typeof samples !== 'boolean') throw new TypeError('invalid singles step options');
  if (input.phase === 'finished') return { state: input, events: [] };
  const state = { ...input }, events = [];
  const identifiers = input.category ? { category: input.category,
    ...(doubles ? { entryIds: input.entries.map(e => e.entryId), pairIds: input.entries.map(e => e.pairId) } : {}) } : {};
  const emit = (kind, details = {}) => events.push({
    kind, seq: ++state.seq, rally: state.rally, timeMs: state.timeMs, game: input.score.games.length + 1,
    points: [...state.score.points], gameWins: [...state.score.gameWins], ends: [...state.score.ends], ...identifiers, ...details,
  });
  function reset(waitingMs) {
    state.rally++;
    state.waitingMs = waitingMs;
    state.phase = state.score.winner === null ? 'setup' : 'finished';
    state.flight = null;
    state.strokes = 0;
    if (doubles) state.formation = [null,null];
  }
  function finish(call, classification) {
    const { score, signals, pointsAfter } = awardRally(state.score, call);
    emit(call.kind, { reason: call.reason, ...(call.kind === 'point' ? { winner: call.winner, classification, pointsAfter } : {}),
      strokes: state.strokes });
    if (doubles && call.kind === 'point') state.serviceTurns = score.winner === null && signals.some(s => s.kind === 'game-end') ?
      0 : state.serviceTurns + Number(call.winner !== state.score.server);
    state.score = score;
    if (call.kind === 'point') state.observations = state.observations.map((memory, i) => {
      const won = teamOf(i,doubles) === call.winner;
      const credited = !doubles || i === (call.source ?? state.flight?.actor);
      return { ...memory, won: memory.won + Number(won), lost: memory.lost + Number(!won),
        ownFaults: memory.ownFaults + Number(credited && !won && classification !== 'winner'),
        ownWinners: memory.ownWinners + Number(credited && won && classification === 'winner') };
    });
    for (const signal of signals) emit(signal.kind, signal);
    const pause = signals.find(signal => signal.kind === 'interval');
    state.interval = pause?.reason ?? null;
    if (pause) {
      state.tactics = state.tactics.map((tactic, i) => {
        const slot = doubles ? teamSlots(i).reduce((a,b) =>
          state.players[a].ratings.adaptability > state.players[b].ratings.adaptability ||
          (state.players[a].ratings.adaptability === state.players[b].ratings.adaptability && state.players[a].id < state.players[b].id) ? a : b) : i;
        const result = intervalTactic(tactic, state.observations[slot], state.players[slot]);
        emit('tactics-review', { athleteId: state.players[slot].id, mode: tactic.mode, advice: result.advice,
          previousGame: pause.reason === 'between-games' ? [...score.games.at(-1)] : null,
          changed: result.tactic !== tactic, nextTactic: result.tactic });
        return result.tactic;
      });
    }
    reset(pause?.reason === 'between-games' ? PARAMETERS.betweenGamesMs :
      pause ? PARAMETERS.intervalMs : PARAMETERS.neutralResetMs);
  }
  if (incident && ['flight', 'serve'].includes(state.phase)) {
    if (incident === 'caught-after-return' && state.strokes < 2) throw new RangeError('net catch let only after the return of service');
    finish({ kind: 'let', reason: incident });
    return { state, events };
  }
  if (incident) throw new RangeError('incident requires an active rally or service');
  function launch(actor, hit, service) {
    if (state.strokes >= PARAMETERS.maxRallyStrokes) throw abort('rally-stroke-limit', 'rally safety limit reached; no point awarded');
    const random = createRandomCursor(RNG_ALGORITHM, state.rng);
    const shot = makeShot(state, actor, hit, random, intent, service);
    if (!validFlight(shot, doubles ? { ...state, strokes: state.strokes + 1 } : state)) {
      throw abort('invalid-flight', 'stroke produced an invalid trajectory; no point awarded');
    }
    state.players = state.players.map((player, i) => i === actor ? { ...player, phase: 'swing',
      energy: clamp(player.energy - SHOTS[shot.kind].cost / (.75 + staminaForEffort(player) / 125), 0, 1) }
      : player);
    state.rng = random.snapshot();
    state.observations = state.observations.map((memory, i) => i !== actor ? memory : { ...memory,
      lastKind: shot.kind, lastDepth: Math.abs(shot.decision.intended.x),
      repeat: state.strokes && memory.lastKind === shot.kind ? memory.repeat + 1 : 1 });
    state.flight = shot;
    state.phase = 'flight';
    state.strokes++;
    emit('stroke', { actor, receiver: shot.receiver, athleteId: state.players[actor].id,
      receiverId: shot.receiver === null ? null : state.players[shot.receiver].id, shot,
      ...(doubles ? { side: teamOf(actor,true), racketHand: state.players[actor].hand, racketAnchor: { contact: shot.from,
        shoulder: { ...state.players[actor].pos, h: state.players[actor].geometry.shoulder - (hit?.contact.torsoDrop ?? 0) -
          (hit?.contact.crouch ?? 0) } }, role: state.formation[teamOf(actor,true)]?.roles[actor] ?? 'server' } : {}),
      players: state.players.map(playerSnapshot) });
    if (hit === null && shot.angleDeg <= 0) finish({ kind: 'point', winner: teamOf(shot.receiver,doubles),
      reason: 'service-fault' }, 'unforced');
  }
  if (state.phase === 'setup') {
    const reset = doubles ? resetMovement(state.players, state.score, state.waitingMs,
      doublesPositions(state.score,state.firstServer,state.openingSlots,state.serviceTurns),
      state.players.map((_,i) => state.score.ends[teamOf(i,true)])) : resetMovement(state.players, state.score, state.waitingMs);
    const startMs = state.timeMs;
    state.timeMs += reset.durationMs;
    state.players = reset.arrived;
    state.waitingMs = 0;
    state.interval = null;
    state.phase = 'serve';
    emit('setup', { startMs, routes: reset.routes, durationMs: reset.durationMs, players: state.players.map(playerSnapshot) });
  } else if (state.phase === 'serve') {
    const { server } = state.score;
    const service = doubles ? doublesService(state.score,state.firstServer,state.openingSlots,state.serviceTurns) : null;
    const actor = service?.actor ?? server, receiver = service?.receiver ?? other(server);
    const call = judgeService(state.score, { ready: receiverReady, attemptedReturn: false, serverFeet: state.players[actor].pos,
      receiverFeet: state.players[receiver].pos, serverStill: true, receiverStill: true,
      shuttleTop: PARAMETERS.serveBaseHeight + PARAMETERS.shuttleTopOffset, noSpin: true, baseFirst: true,
      forward: true, hit: true, upward: true }, doubles);
    if (call.kind === 'legal') launch(actor, null, service);
    else finish(doubles ? { ...call, source: call.reason === 'receiver-service-fault' ? receiver : actor } : call, 'unforced');
  } else if (state.phase === 'flight') {
    if (!validFlight(state.flight, state)) throw abort('invalid-flight', 'invalid active flight; no point awarded');
    const watchTargets = watchDiagnostics ? [] : null;
    const receive = playFlight(state, { samples, ...(watchTargets ? { watchTargets } : {}) }), flight = state.flight;
    const startMs = state.timeMs;
    state.timeMs += receive.spent;
    state.players = receive.players;
    state.observations = state.observations.map((memory, i) => (doubles ? receive.reads[i] != null : i === flight.receiver) ?
      recordObservation(memory, flight, doubles ? { ...receive, read: receive.reads[i] } : receive) : memory);
    if (doubles) state.formation = receive.formation;
    const receiver = doubles ? receive.receiver : flight.receiver;
    emit('flight-end', { actor: flight.actor, receiver, startMs, elapsedMs: receive.spent,
      ...(doubles ? { receiverId: receiver === null ? null : state.players[receiver].id,
        responsibility: receive.responsibility, formations: receive.formation,
        rolesByAthlete: state.players.map((p,i) => ({ id:p.id, role:receive.formation[teamOf(i,true)].roles[i] })) } : {}),
      contact: receive.hit ? receive.ball : null, contactEvidence: receive.hit ? { ...receive.hit.contact, pressure: receive.hit.pressure } : null,
      ball: receive.ball, result: receive.reason ?? 'contact',
      reception: { observations: receive.read.observations, reactionMs: receive.read.reactionMs ?? null,
        correction: receive.read.correction, targetShiftM: receive.read.shift, committed: Boolean(receive.read.committed),
        estimatedOut: receive.read.estimatedOut, endSpeedMps: receive.speed, highestObservedM: receive.read.maxHeight,
        peakObservedHorizontalMps: receive.read.maxPace, readingMode: receive.read.mode,
        contactMode: receive.hit?.decision ?? null },
      distanceM: receive.distanceM, samples: receive.line, players: state.players.map(playerSnapshot),
      ...(watchTargets ? { watchTargets, watchDiagnosis:receive.diagnosis } : {}) });
    if (receive.hit) launch(receiver, receive.hit);
    else {
      const isWinner = receive.reason === 'unreturned';
      const hittingSide = teamOf(flight.actor,doubles);
      const winner = isWinner ? hittingSide : other(hittingSide);
      const classification = isWinner ? 'winner' : flight.approachPressure >= PARAMETERS.forcedThreshold ? 'forced' : 'unforced';
      finish({ kind: 'point', winner, reason: receive.reason }, classification);
    }
  } else throw new TypeError('invalid singles phase');
  return { state, events };
}

export function runMatch(initial, { maxSteps = PARAMETERS.maxSteps, record = true, decide, samples = record, onEvents } = {}, doubles = false) {
  if (!whole(maxSteps, 1, PARAMETERS.maxSteps)) throw new RangeError('invalid match step limit');
  let state = initial, steps = 0;
  const events = [];
  while (state.phase !== 'finished') {
    if (steps++ >= maxSteps) throw abort('match-step-limit', 'match safety limit reached; no winner manufactured');
    const result = stepMatch(state, { ...decide?.(state), samples }, doubles);
    state = result.state;
    if (record) events.push(...result.events);
    onEvents?.(result.events);
  }
  return { state, events, steps };
}
