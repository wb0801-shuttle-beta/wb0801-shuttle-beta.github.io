import { ATTRIBUTE_KEYS } from '../core/attributes.js';
import { CATEGORIES, readEntitySerial } from '../core/identity.js';
import { matchTaskId, validCursor } from '../core/transaction-data.js';
import { restoreCompetition } from '../match/doubles.js';
import { SHOT_PARAMETERS } from '../match/parameters.js';

export const MATCH_LOAD_VERSION = 1;
const nonnegative = value => Number.isFinite(value) && value >= 0;
const count = value => Number.isSafeInteger(value) && value >= 0;
const fraction = value => nonnegative(value) && value <= 1;
const total = (value, keys) => keys.reduce((sum, key) => sum + value[key], 0);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const evidenceKinds = ['stroke', 'flight-end', 'setup', 'point', 'let', 'interval', 'game-end', 'match-end',
  'change-ends', 'tactics-review'];
const geometryKeys = ['height', 'shoulder', 'arm', 'armSpan', 'pelvis'];
const roles = ['front', 'rear', 'left', 'right', 'transition', 'support', 'server', 'receiver'];

function startPrefix(state, entryIds) {
  const { matchId, taskId, category, rulesetId, parametersId, absoluteWeek, players, entries } = state;
  const doubles = category.endsWith('D');
  const ids = entries?.map(entry => entry.entryId) ?? entryIds;
  if (!CATEGORIES.includes(category) || taskId !== matchTaskId(matchId) ||
      state.seq !== 0 || state.timeMs !== 0 || state.phase !== 'serve' || state.rng.draws !== 0 ||
      !Array.isArray(ids) || ids.length !== 2 || ids[0] === ids[1] || ids.some(id => typeof id !== 'string' || !id) ||
      doubles !== Boolean(entries) || (entries && entryIds && !same(entryIds, ids))) {
    throw new TypeError('invalid match-load beginning or entries');
  }
  const sideOf = slot => doubles ? Math.floor(slot / 2) : slot;
  const means = players.map(p => total(p.ratings, ATTRIBUTE_KEYS) / ATTRIBUTE_KEYS.length);
  return { version: MATCH_LOAD_VERSION, matchId, taskId, category, rulesetId, parametersId, absoluteWeek,
    throughSeq: 0, logicalMs: 0, liveMs: 0, setupMs: 0, intervalMs: 0, result: null,
    waitingInterval: false, pending: null, games: [],
    players: players.map((player, slot) => {
      const side = sideOf(slot), opponents = means.filter((_, i) => sideOf(i) !== side);
      const opponentMean = opponents.reduce((a, b) => a + b, 0) / opponents.length;
      const challenge = Math.max(0.15, 1 - Math.abs(means[slot] - opponentMean) / 55);
      return { athleteId: player.id, entryId: ids[side], pairId: entries?.[side]?.pairId ?? null, side, hand: player.hand,
        startingBody: { ...player.geometry }, startEnergy: player.energy, endEnergy: player.energy, liveMs: 0,
        movementM: 0, setupMovementM: 0, strokes: 0, qualitySum: 0, pressureSum: 0,
        contactCount: 0, highContacts: 0, lowContacts: 0, responsibility: {}, challenge, skills: {}, shots: {} };
    }) };
}

function updateEnergy(prefix, snapshot) {
  for (const [i, row] of prefix.players.entries()) {
    if (snapshot?.[i]?.id !== row.athleteId || !fraction(snapshot[i].energy)) throw new TypeError('invalid player evidence');
    row.endEnergy = snapshot[i].energy;
  }
}

function resolveStroke(prefix, legal) {
  const pending = prefix.pending;
  if (!pending) return;
  const player = prefix.players[pending.slot];
  // Failed trajectories remain workload, but do not earn full useful practice evidence.
  const quality = legal ? pending.quality : 0;
  player.qualitySum += quality;
  for (const key of pending.attributes) {
    const row = player.skills[key] ??= { uses: 0, qualitySum: 0, pressureSum: 0 };
    row.uses++;
    row.qualitySum += quality;
    row.pressureSum += pending.pressure;
  }
  prefix.pending = null;
}

function observe(prefix, event) {
  if (event.seq !== prefix.throughSeq + 1 || prefix.result || !nonnegative(event.timeMs) ||
      event.timeMs < prefix.logicalMs || !evidenceKinds.includes(event.kind) ||
      event.category !== prefix.category) throw new RangeError('match-load event order or source');
  const elapsed = event.timeMs - prefix.logicalMs;
  if (elapsed && event.kind !== 'flight-end' && event.kind !== 'setup') throw new RangeError('unaccounted match time');
  if (event.kind === 'stroke') {
    const { actor, shot, athleteId } = event;
    const row = prefix.players[actor];
    if (prefix.pending || row?.athleteId !== athleteId || !Object.hasOwn(SHOT_PARAMETERS, shot.kind) ||
        !fraction(shot.quality) || !fraction(shot.approachPressure) ||
        !shot.usedAttributes.every(key => ATTRIBUTE_KEYS.includes(key))) throw new TypeError('invalid stroke evidence');
    row.strokes++;
    row.shots[shot.kind] = (row.shots[shot.kind] ?? 0) + 1;
    row.pressureSum += shot.approachPressure;
    prefix.pending = { slot: actor, seq: event.seq, quality: shot.quality, pressure: shot.approachPressure,
      attributes: [...shot.usedAttributes] };
  } else if (event.kind === 'flight-end') {
    if (!prefix.pending || prefix.pending.slot !== event.actor || !nonnegative(event.elapsedMs) ||
        event.startMs + event.elapsedMs !== event.timeMs ||
        event.startMs !== prefix.logicalMs) throw new RangeError('invalid live-flight evidence');
    prefix.liveMs += event.elapsedMs;
    prefix.players.forEach((row, slot) => {
      const distance = event.distanceM[slot];
      if (!nonnegative(distance)) throw new TypeError('invalid live movement');
      row.movementM += distance;
      row.liveMs += event.elapsedMs;
    });
    for (const { id, role } of event.rolesByAthlete ?? []) {
      const row = prefix.players.find(p => p.athleteId === id);
      if (row && roles.includes(role)) row.responsibility[role] = (row.responsibility[role] ?? 0) + 1;
    }
    if (event.contact) {
      const row = prefix.players[event.receiver];
      if (!row || !nonnegative(event.contact.h)) throw new TypeError('invalid reception contact');
      row.contactCount++;
      row.highContacts += Number(event.contact.h > 1.9);
      row.lowContacts += Number(event.contact.h < .72);
    }
    resolveStroke(prefix, event.result === 'contact' || event.result === 'unreturned');
  } else if (event.kind === 'setup') {
    if (prefix.pending || !nonnegative(event.durationMs) || event.startMs + event.durationMs !== event.timeMs ||
        event.startMs !== prefix.logicalMs ||
        event.routes.length !== prefix.players.length) throw new RangeError('invalid setup evidence');
    prefix.setupMs += event.durationMs;
    if (prefix.waitingInterval) prefix.intervalMs += event.durationMs;
    prefix.waitingInterval = false;
    prefix.players.forEach((row, slot) => {
      const route = event.routes[slot];
      if (route?.id !== row.athleteId || !nonnegative(route.distance)) throw new TypeError('invalid setup movement');
      row.setupMovementM += route.distance;
    });
  } else if (event.kind === 'point' || event.kind === 'let') {
    resolveStroke(prefix, false);
  } else if (event.kind === 'interval') {
    prefix.waitingInterval = true;
  } else if (event.kind === 'game-end') {
    prefix.games.push([...event.finalPoints]);
  } else if (event.kind === 'match-end') {
    if (!same(prefix.games, event.finalGames) || ![0, 1].includes(event.winner)) throw new TypeError('invalid match result');
    prefix.result = { winnerSide: event.winner, games: prefix.games };
  }
  if (event.players) updateEnergy(prefix, event.players);
  prefix.throughSeq = event.seq;
  prefix.logicalMs = event.timeMs;
}

function verifyBoundary(prefix, state, cursor = state.rng) {
  if (prefix.version !== MATCH_LOAD_VERSION || !validCursor(cursor) || !same(cursor, state.rng) ||
      !['matchId', 'taskId', 'category', 'rulesetId', 'parametersId', 'absoluteWeek'].every(key => prefix[key] === state[key]) ||
      prefix.throughSeq !== state.seq || prefix.logicalMs !== state.timeMs ||
      ![prefix.liveMs, prefix.setupMs, prefix.intervalMs].every(nonnegative) ||
      Math.abs(prefix.liveMs + prefix.setupMs - prefix.logicalMs) > 1e-6 || prefix.intervalMs > prefix.setupMs ||
      Boolean(prefix.pending) !== (state.phase === 'flight') ||
      (prefix.pending && (prefix.pending.seq !== state.seq || prefix.pending.slot !== state.flight.actor ||
        prefix.pending.quality !== state.flight.quality || prefix.pending.pressure !== state.flight.approachPressure ||
        !same(prefix.pending.attributes, state.flight.usedAttributes))) ||
      prefix.waitingInterval !== Boolean(state.interval) || prefix.players.length !== state.players.length ||
      !same(prefix.games, state.score.games) ||
      (state.phase === 'finished' ? prefix.result?.winnerSide !== state.score.winner ||
        !same(prefix.result.games, state.score.games) : prefix.result !== null) ||
      !prefix.players.every((row, i) => prefixPlayer(row, state, i, prefix.liveMs))) {
    throw new RangeError('match-load checkpoint boundary mismatch');
  }
}

function prefixPlayer(row, state, i, liveMs) {
  const player = state.players[i], pair = state.entries?.[Math.floor(i / 2)];
  return row.athleteId === player.id && row.hand === player.hand && row.side === (state.entries ? Math.floor(i / 2) : i) &&
    typeof row.entryId === 'string' && row.entryId.length > 0 && row.pairId === (pair?.pairId ?? null) &&
    (!pair || row.entryId === pair.entryId) &&
    geometryKeys.every(key => row.startingBody?.[key] === player.geometry[key]) &&
    row.endEnergy === player.energy && row.liveMs === liveMs && fraction(row.startEnergy) && fraction(row.challenge) &&
    [row.movementM, row.setupMovementM, row.qualitySum, row.pressureSum].every(nonnegative) &&
    [row.strokes, row.contactCount, row.highContacts, row.lowContacts].every(count) &&
    row.qualitySum <= row.strokes && row.pressureSum <= row.strokes && row.highContacts + row.lowContacts <= row.contactCount &&
    Object.entries(row.shots).every(([key, value]) => Object.hasOwn(SHOT_PARAMETERS, key) && count(value)) &&
    Object.values(row.shots).reduce((a, b) => a + b, 0) === row.strokes &&
    Object.entries(row.responsibility).every(([key, value]) => roles.includes(key) && count(value)) &&
    Object.entries(row.skills).every(([key, value]) => ATTRIBUTE_KEYS.includes(key) && count(value.uses) &&
      value.uses <= row.strokes && nonnegative(value.qualitySum) && value.qualitySum <= value.uses &&
      nonnegative(value.pressureSum) && value.pressureSum <= value.uses);
}

function collect(prefix) {
  function summary(state) {
    const { matchId, taskId, category, rulesetId, parametersId, absoluteWeek, throughSeq, logicalMs, liveMs,
      setupMs, intervalMs, result, players } = prefix;
    return { version: MATCH_LOAD_VERSION, matchId, taskId, category, rulesetId, parametersId, absoluteWeek,
      throughSeq, logicalMs, liveMs, setupMs, intervalMs, fromDraw: 0, toDraw: state.rng.draws, result, players };
  }
  return {
    get throughSeq() { return prefix.throughSeq; },
    accept(events) {
      for (const event of events) observe(prefix, event);
    },
    checkpoint(state) {
      verifyBoundary(prefix, state);
      return structuredClone({ version: MATCH_LOAD_VERSION, state, cursor: state.rng, prefix });
    },
    finish(state) {
      verifyBoundary(prefix, state);
      if (state.phase !== 'finished') throw new RangeError('cannot settle unfinished match load');
      return structuredClone(summary(state));
    },
    interrupt(state) {
      verifyBoundary(prefix, state);
      if (state.phase === 'finished' || state.seq === 0) throw new RangeError('invalid partial match boundary');
      return structuredClone({ ...summary(state), disposition: 'interrupted' });
    },
  };
}

export function createMatchLoad(state, { entryIds, careerId } = {}) {
  const prefix = startPrefix(state, entryIds);
  if (careerId && (readEntitySerial(careerId, 'match', state.matchId) === null ||
      prefix.players.some(row => readEntitySerial(careerId, 'athlete', row.athleteId) === null ||
        readEntitySerial(careerId, 'entry', row.entryId) === null))) throw new TypeError('match-load career identity mismatch');
  return collect(prefix);
}

export function restoreMatchLoad(json) {
  const envelope = JSON.parse(json);
  if (envelope?.version !== MATCH_LOAD_VERSION || !envelope.state || !envelope.prefix ||
      !envelope.cursor) throw new TypeError('invalid match-load checkpoint');
  const state = restoreCompetition(JSON.stringify(envelope.state));
  verifyBoundary(envelope.prefix, state, envelope.cursor);
  return { state, collector: collect(envelope.prefix) };
}
