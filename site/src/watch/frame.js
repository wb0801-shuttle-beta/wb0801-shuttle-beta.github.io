import { footwork } from './formation.js';
import { sampleFlight } from '../match/flight.js';
import { PARAMETERS } from '../match/parameters.js';
import { teamOf } from '../match/rules.js';

export const WATCH_FRAME_VERSION = 2;
const mix = (a, b, t) => a + (b - a) * t;
const pair = values => Object.freeze([...values]);
const point = (a, b = a, t = 0) => Object.freeze({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });
const spatial = value => Object.freeze({ x: value.x, y: value.y, h: value.h });
const limit = (value, min, max) => Math.max(min, Math.min(max, value));

export function makeRoster(initial, labels = []) {
  const doubles = initial.players.length === 4;
  return Object.freeze(initial.players.map((player, slot) => {
    const side = teamOf(slot, doubles);
    return Object.freeze({ athleteId: player.id, slot, side, label: labels[slot] ?? String(slot + 1),
      entryId: initial.entries?.[side].entryId ?? null, pairId: initial.entries?.[side].pairId ?? null,
      hand: player.hand, body: Object.freeze({ ...player.geometry }) });
  }));
}

export function makeScore(initial) {
  const { points, games, gameWins, ends, server, winner } = initial.score;
  const occupied = initial.phase === 'setup' && Math.sign(initial.players[0].pos.x) === -ends[0] ? ends.map(end => -end) : ends;
  return Object.freeze({ sequence: initial.seq, logicalMs: initial.timeMs, points: pair(points), games: pair(games.map(pair)),
    gameWins: pair(gameWins), ends: pair(ends), occupiedEnds: pair(occupied), server, winner,
    previousGame: games.at(-1) ? pair(games.at(-1)) : null,
    game: winner === null ? games.length + 1 : games.length, interval: initial.interval ?? null, rally: initial.rally });
}

export function reduceScore(score, event) {
  if (event.seq !== score.sequence + 1) throw new RangeError('non-consecutive watch events');
  const next = { ...score, sequence: event.seq, rally: event.rally, game: event.game, logicalMs: event.timeMs };
  if (event.kind === 'point') {
    next.points = pair(event.pointsAfter);
    next.server = event.winner;
  } else if (event.kind === 'game-end') {
    next.previousGame = pair(event.finalPoints);
    next.games = pair([...score.games, next.previousGame]);
    next.points = pair(event.points);
    next.gameWins = pair(event.gameWins);
  } else if (event.kind === 'change-ends') next.ends = pair(event.ends);
  else if (event.kind === 'interval') next.interval = event.reason;
  else if (event.kind === 'setup') {
    next.interval = null;
    next.occupiedEnds = score.ends;
  }
  else if (event.kind === 'match-end') next.winner = event.winner;
  return Object.freeze(next);
}

// One step can end a flight, award a point and open an interval at the same logical time.
// Hold the whole group behind that flight. A stroke with no flight-end never invents a flight.
export function compileBatch(events, cursor) {
  let segment = null;
  for (const event of events) {
    if (event.kind === 'flight-end') {
      const stroke = cursor.pending;
      if (!stroke || stroke.timeMs !== event.startMs || event.timeMs !== event.startMs + event.elapsedMs ||
          event.elapsedMs > stroke.shot.durationMs) throw new RangeError('invalid observed flight bounds');
      segment = { kind: 'flight', stroke, end: event, durationMs: event.elapsedMs,
        presentationMs: event.elapsedMs, startMs: event.startMs, startContact: cursor.pendingContact,
        nextStroke: events.find(row => row.kind === 'stroke') };
      cursor.pending = null;
      cursor.pendingContact = event.contactEvidence;
    } else if (event.kind === 'stroke') cursor.pending = event;
    else if (event.kind === 'setup') {
      segment = { kind: 'setup', end: event, durationMs: event.durationMs, startMs: event.startMs,
        presentationMs: Math.min(event.durationMs, 2600) };
    } else if (event.kind === 'let' || event.kind === 'point') {
      cursor.pending = null;
      cursor.pendingContact = null;
    }
  }
  return { segment, events };
}

function brackets(samples, elapsed, end) {
  let i = Math.min(samples.length - 1, Math.floor(elapsed / PARAMETERS.sampleMs));
  while (i > 0 && samples[i].elapsedMs > elapsed) i--;
  while (i + 1 < samples.length && samples[i + 1].elapsedMs <= elapsed) i++;
  const before = samples[i] ?? end, after = samples[i + 1] ?? end;
  return [before, after, after.elapsedMs === before.elapsedMs ? 0 :
    limit((elapsed - before.elapsedMs) / (after.elapsedMs - before.elapsedMs), 0, 1)];
}

function routePosition(route, progress) {
  const waypoints = route.waypoints;
  if (progress <= 0) return point(waypoints[0]);
  if (progress >= 1) return point(waypoints.at(-1));
  let distance = progress * route.distance;
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1], b = waypoints[i];
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    if (distance <= span || i === waypoints.length - 1) return point(a, b, span ? limit(distance / span, 0, 1) : 0);
    distance -= span;
  }
  return point(waypoints[0]);
}

function actionFor(stroke, id, elapsed, body, start, contactEvidence) {
  if (!stroke || stroke.athleteId !== id || elapsed > 240 || elapsed < -120) return null;
  const { shot } = stroke;
  const contact = spatial(shot.from);
  return Object.freeze({ strokeSeq: stroke.seq, key: shot.kind, contactAtMs: stroke.timeMs,
    phase: elapsed === 0 ? 'contact' : elapsed < 0 ? 'prepare' : 'swing-recovery',
    progress: elapsed < 0 ? 1 + elapsed / 120 : elapsed / 240,
    hittingSide: shot.hand ?? null, racketContact: contact,
    pose: shot.kind.startsWith('serve-') ? 'service' : contactEvidence?.low || contact.h < .72 ? 'low-reach' :
      contactEvidence?.overhead || contact.h >= body.shoulder + .37 ? 'overhead' : 'level-reach',
    shoulder: spatial(stroke.racketAnchor?.shoulder ?? { ...start.pos,
      h: body.shoulder - (contactEvidence?.torsoDrop ?? 0) - (contactEvidence?.crouch ?? 0) }),
    shoulderSource: stroke.racketAnchor ? 'engine' : 'visual-body-reference' });
}

export function sampleFrame(initial, segment, elapsed, score, roster = makeRoster(initial), still = initial.players,
    diagnostic = false) {
  const flight = segment?.kind === 'flight', setup = segment?.kind === 'setup';
  const t = segment ? limit(elapsed, 0, segment.durationMs) : 0;
  const end = segment?.end;
  let actors = still, nextActors = still, fraction = 0, roles, primary;
  if (flight) {
    const [before, after, blend] = brackets(end.samples, t, end);
    actors = before.players;
    nextActors = after.players;
    fraction = blend;
    roles = before.teamRoles;
    primary = before.primary ?? end.receiver;
    if (t === end.elapsedMs) {
      actors = nextActors = end.players;
      primary = end.responsibility?.primary ?? end.receiver;
    }
  }
  const players = Object.freeze(roster.map((info, i) => {
    const current = actors[i], next = nextActors[i];
    const route = setup && end.routes[i];
    const action = flight ? actionFor(segment.stroke, info.athleteId, t, info.body, segment.stroke.players[i], segment.startContact) ??
      actionFor(segment.nextStroke, info.athleteId, t - end.elapsedMs, info.body, end.players[i], end.contactEvidence) : null;
    const position = route ? routePosition(route, t / (segment.durationMs || 1)) : point(current.pos, next.pos, fraction);
    const velocity = route ? point({ x: 0, y: 0 }) : point(current.vel, next.vel, fraction);
    const speed = Math.hypot(velocity.x, velocity.y);
    const change = Math.hypot(next.vel.x, next.vel.y) - Math.hypot(current.vel.x, current.vel.y);
    const motionHint = action?.pose === 'low-reach' ? 'lunge' : route && t < segment.durationMs ? 'reset-walk' :
      change > .22 ? 'accelerate' : change < -.22 ? 'brake' : speed > .24 ? 'move' : 'ready';
    const role=flight ? (t === end.elapsedMs ? end.rolesByAthlete?.[i]?.role :
      roles?.[info.side]?.roles[i]) ?? (i === primary ? 'receiver' : i === segment.stroke.actor ? 'striker' : null) : null;
    const mode=flight ? (t===end.elapsedMs?end.formations:roles)?.[info.side]?.mode : null;
    return Object.freeze({ ...info, position, velocity, motionHint,
      footwork:footwork(segment,t,i,position,velocity,role,mode,primary,motionHint==='brake',roster.length===4),
      energy: setup && t === segment.durationMs ? end.players[i].energy : mix(current.energy, next.energy, fraction),
      movement: setup ? t < segment.durationMs ? 'setup-route' : 'ready' : current.phase,
      role, action });
  }));
  const ball = flight ? (t === end.elapsedMs ? end.ball : t === 0 ? segment.stroke.shot.from :
    sampleFlight(segment.stroke.shot, t)) : null;
  const tangent = ball && [
    spatial(sampleFlight(segment.stroke.shot,Math.max(0,t-12))),
    spatial(t+12 >= end.elapsedMs?end.ball:sampleFlight(segment.stroke.shot,t+12)),
  ];
  const trace = diagnostic && flight ? end.watchTargets?.findLast(row => row.elapsedMs <= t) : null;
  return Object.freeze({ version: WATCH_FRAME_VERSION, units: 'm/ms', matchId: initial.matchId, category: initial.category,
    rulesetId: initial.rulesetId, parametersId: initial.parametersId,
    sequence: score.sequence, rally: flight ? segment.stroke.rally : score.rally,
    logicalMs: segment ? segment.startMs + t : (score.logicalMs ?? initial.timeMs), score, players,
    stroke: flight ? Object.freeze({ seq: segment.stroke.seq, key: segment.stroke.shot.kind,
      striker: segment.stroke.athleteId, contactAtMs: segment.stroke.timeMs }) : null,
    shuttle: ball ? Object.freeze({ position: spatial(ball), tangent:pair(tangent), phase: t === 0 ? 'release' :
      t === end.elapsedMs ? 'end' : 'flight' }) : null,
    diagnostic: diagnostic && flight ? Object.freeze({ elapsedMs: t, receiverSlot: trace?.receiver ?? primary ?? null,
      target: trace ? point(trace.target) : null, targetAtMs: trace?.elapsedMs ?? null,
      reading: trace?.reading ?? null, reactionMs:trace?.reactionMs ?? null, estimatedOut:trace?.estimatedOut ?? null,
      finished: t >= end.elapsedMs,
      ...(t >= end.elapsedMs ? { flightMs: end.elapsedMs, result: end.result,
        contact: end.contact ? spatial(end.contact) : null } : {}) }) : null });
}
