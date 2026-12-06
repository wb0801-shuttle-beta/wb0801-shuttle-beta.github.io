import { LAWS, inCourt, inServiceCourt, other, serviceLane, teamOf, teamSlots } from './rules.js';
import { clamp, length, PARAMETERS, SHOT_PARAMETERS as SHOTS } from './parameters.js';
import { contactWindow, playerSnapshot, recoveryPosition, walkTick } from './motion.js';
import { buildFlight, sampleFlight, speedAt, terminalFlight } from './flight.js';
import { chooseAction, pressureAt, releaseCue } from './tactics.js';
import { initialRead, isFastRead, readBall, selectContact } from './reception.js';
import { DOUBLES_PARAMETERS, DOUBLES_PLANS, chooseResponsibility, courtFormation, estimateClaim,
  outgoingMode, supportTarget, targetDoubles } from './doubles-court.js';
import { launchLimit } from './age-execution.js';

export { sampleFlight } from './flight.js';

export function feasibleShots(contact, incoming) {
  if (contact.ok === false) return [];
  const { h, balance, bodyContact, nearNet, low, hand, forward } = contact;
  const backhand = hand === 'backhand';
  const fast = ['fast', 'smash', 'drive', 'kill', 'counter-drive', 'push'].includes(incoming);
  const canClear = !low && h >= 1.44 && balance >= .45;
  const available = canClear && h >= 1.57 ? ['clear'] : ['lift'];
  if (!available.includes('clear') && canClear) available.push('clear');
  if (h >= 1.48 && balance >= (!fast ? .51 : .60) && (!backhand || balance >= .62)) available.push('drop');
  if (h >= PARAMETERS.contact.overheadMin && balance >= PARAMETERS.contact.overheadBalance &&
      !bodyContact && !backhand && (forward ?? 0) >= -.23) available.push('smash');
  if (h >= .91 && h <= 2.19 && balance >= (h >= 1.36 && !fast ? .43 : .47)) available.push('drive');
  if (nearNet && h <= 1.87 && balance >= .46) available.push('net');
  if (fast && h <= 1.79) available.push('block');
  if (nearNet && h >= 1.18 && h <= 2.16 && balance >= .57 && !bodyContact && forward >= .13) available.push('push');
  if (nearNet && h >= 1.76 && balance >= (backhand ? .80 : .66) && !bodyContact && forward >= .15) available.push('kill');
  if (fast && h >= 1.03 && h <= 1.85 && balance >= .63 && !bodyContact) available.push('counter-drive');
  return available;
}

function aimFor(kind, end, defender, contact, tactic, lane) {
  const spec = SHOTS[kind];
  if (kind.startsWith('serve-')) return { depth: spec.depth, width: lane.receiverY * spec.width };
  const localOpen = Math.abs(defender.pos.y) > .21 ? -Math.sign(defender.pos.y) * -end : -1;
  const risk = (tactic.risk - .42) * .53;
  let width = localOpen * (spec.width + risk) * -end, depth = spec.depth;
  if (tactic.target === 'backhand' && ['drive', 'push', 'clear', 'counter-drive'].includes(kind)) {
    // The receiver faces the opposite direction. Handedness is a public observation.
    const back = (defender.hand === 'left' ? 1 : -1) * end;
    const backhandGap = 2.3 - defender.pos.y * back;
    if (backhandGap > .95) {
      width = clamp(defender.pos.y + back * (1.35 + .17 * tactic.tempo), -2.19, 2.19);
    }
  }
  if (tactic.target === 'body' && ['smash', 'kill', 'drive', 'counter-drive'].includes(kind)) {
    // At speed, jamming is viable only when the opponent is still recovering
    // or a high contact permits a steep attack towards racket-side hip.
    const moving = length(defender.vel.x, defender.vel.y) >= 1.25;
    if (moving || (kind === 'smash' && contact.h >= 2.24)) {
      width = clamp(defender.pos.y + defender.vel.y * .12, -2.10, 2.10);
    }
  }
  if (tactic.target === 'front-back') {
    depth += depth < 3 ? -.13 : depth >= 5 ? .12 : 0;
    width *= .84 + .16 * tactic.variety;
  }
  if (tactic.target === 'long-rally' && (contact.balance < PARAMETERS.tactics.resetBalance || contact.bodyContact)) width *= .80;
  if (kind === 'smash') depth += Math.max(0, Math.abs(contact.x) - 3.5) * .37;
  if (kind === 'lift') depth -= Math.max(0, Math.abs(contact.x) - 3.4) * .23;
  return { depth, width };
}

// Estimate the time to show a racket in the intended lane from public position
// and motion. This is a rough scouting estimate, not the receiver's future path.
function coverageMargin(kind, from, target, end, defenders) {
  const spec = SHOTS[kind], trial = PARAMETERS.tactics;
  const toX = -end * target.depth, dx = toX - from.x, dy = target.width - from.y;
  const distance = length(dx, dy);
  const net = -from.x / dx;
  const fraction = spec.depth < 3 ? trial.closeFraction : trial.deepFraction;
  const progress = net + (1 - net) * fraction;
  const x = from.x + dx * progress, y = from.y + dy * progress;
  const duration = spec.durationMs * (.69 + .31 * distance / (spec.depth + 2.8));
  const available = duration * Math.expm1(progress * Math.log1p(spec.drag)) / spec.drag / 1000;
  let closest = Infinity;
  for (const player of defenders) {
    const gap = length(player.pos.x + trial.coverLeadS * player.vel.x - x,
      player.pos.y + trial.coverLeadS * player.vel.y - y);
    closest = Math.min(closest, gap);
  }
  return trial.coverReactionS + Math.max(0, closest - trial.coverReachM) / trial.coverPaceMps - available;
}

export function makeShot(state, actor, hit, random, intent, service) {
  const doubles = state.players.length === 4, actorSide = teamOf(actor, doubles), serve = hit === null;
  const receiver = doubles ? (serve ? service.receiver : null) : other(actor);
  const opponents = doubles ? teamSlots(other(actorSide)).map(i => state.players[i]) : null;
  const player = state.players[actor], defender = receiver === null ? opponents.reduce((best, p) =>
    Math.abs(p.pos.y - player.pos.y) < Math.abs(best.pos.y - player.pos.y) ||
    (Math.abs(p.pos.y - player.pos.y) === Math.abs(best.pos.y - player.pos.y) && p.id < best.id) ? p : best)
    : state.players[receiver];
  const end = state.score.ends[actorSide], lane = service ?? serviceLane(state.score);
  const receivingServe = state.strokes === 1;
  const contact = serve ? { x: player.pos.x - end * .23, y: player.pos.y, h: PARAMETERS.serveBaseHeight } : hit.ball;
  const info = serve ? { balance: 1, hand: 'forehand', bodyContact: false, h: contact.h, x: contact.x }
    : { ...hit.contact, x: contact.x, nearNet: Math.abs(contact.x) <= PARAMETERS.contact.netDepth };
  const incoming = hit?.observedPace ?? null;
  const tactic = state.tactics[actorSide], pressure = pressureAt(state.score);
  const aims = Object.create(null);
  const aim = kind => {
    if (aims[kind]) return aims[kind];
    const nominal = aimFor(kind, end, defender, contact, tactic, lane);
    return (aims[kind] = doubles ? targetDoubles(kind, nominal, end, opponents, lane, contact, tactic) : nominal);
  };
  const feasible = serve ? ['serve-short', 'serve-long'] : feasibleShots(info, incoming);
  const available = feasible.filter(kind => {
    const flat = kind === 'drive' || kind === 'counter-drive';
    if (!flat && SHOTS[kind].shape !== 'descending') return true;
    const target = aim(kind);
    const nominal = buildFlight(kind, contact, { x: -end * target.depth, y: target.width }, .7);
    if (flat) return nominal.angleDeg <= PARAMETERS.contact.flatLaunchMaxDegrees;
    return terminalFlight(nominal).reason !== 'net';
  });
  const defenders = opponents ?? [defender];
  const coverage = serve ? null : kind => coverageMargin(kind, contact, aim(kind), end, defenders);
  const decision = chooseAction(available, { tactic, ratings: player.ratings, energy: player.energy, pressure, coverage,
    contact: info, opponent: { ...defender.pos, speed: length(defender.vel.x, defender.vel.y) },
    incoming, history: state.observations[actor], stroke: state.strokes,
    ...(doubles ? { teamPlan: state.plans[actorSide], courtRole: state.formation[actorSide]?.roles[actor] } : {}) },
    random, intent);
  const { kind } = decision;
  const spec = SHOTS[kind], weights = PARAMETERS.execution;
  const executionSkill = receivingServe ? 'returnServe' : spec.skill;
  const launchSkill = executionSkill === 'control' ? 50 : player.ratings[executionSkill];
  const stress = pressure * (1 - player.ratings.composure / 100);
  const rare = random.uniform() < weights.rareBase + (100 - player.ratings.consistency) * weights.rareConsistency +
    stress * weights.pressureConsistency;
  const quality = clamp(.22 + weights.skillWeight * launchSkill + .19 * info.balance +
    .10 * player.energy - (info.hand === 'backhand' ? .055 : 0) - (rare ? .25 : 0), .05, 1);
  const tired = 1 - player.energy;
  const dispersion = spec.spread * (1.36 - weights.controlWeight * player.ratings.control) *
    (1.32 - .87 * quality) * (rare ? 1.85 : 1) * (1 + tired * .62);
  const target = aim(kind);
  const powerLoss = !serve && spec.depth > 4 ? tired * (.12 + .36 * (1 - info.balance)) : 0;
  const depth = target.depth - powerLoss + (random.uniform() * 2 - 1) * dispersion;
  const width = target.width + (random.uniform() * 2 - 1) * dispersion * -end;
  const verticalError = (random.uniform() * 2 - 1) * weights.verticalSpread *
    (1.14 - quality * .79 + .48 * tired) - (rare ? .26 : 0);
  const cue = releaseCue(kind, player.ratings, end, Math.sign(target.width * -end || -1), info.balance, random);
  return { ...buildFlight(kind, contact, { x: -end * depth, y: width }, quality, verticalError, launchLimit(player, kind)),
    hand: info.hand, bodyContact: info.bodyContact, balance: info.balance, quality, feasible: available,
    approachPressure: hit?.pressure ?? 0, cue, decision: { ...decision, template: tactic.template, mode: tactic.mode,
      hitStress: stress, rare, verticalError, intended: { x: -end * target.depth, y: target.width },
      incomingPace: incoming },
    usedAttributes: [...new Set(['control', 'consistency', 'deception', ...(pressure ? ['composure'] : []),
      executionSkill])], actor, receiver, serviceLane: serve ? lane.receiverY : null };
}

export function playFlight(state, { samples = true, trace, watchTargets } = {}) {
  const flight = state.flight, doubles = state.players.length === 4;
  const attackSide = teamOf(flight.actor, doubles), receiveSide = other(attackSide);
  const end = state.score.ends[receiveSide], terminal = terminalFlight(flight);
  const legalLanding = flight.serviceLane === null ? inCourt(terminal.ball, end, doubles) :
    inServiceCourt(terminal.ball, end, flight.serviceLane, false, doubles);
  const getHome = recoveryPosition(state.players[flight.actor], -end, flight.from, flight.kind);
  const { depth, direction, delayMs } = flight.cue;
  const observedCue = { depth, direction, delayMs };
  const observing = doubles ? teamSlots(receiveSide) : [flight.receiver];
  const eligible = flight.receiver === null ? observing : [flight.receiver];
  const explain = Boolean(trace || watchTargets);
  const windows = explain ? eligible.map(slot => ({ slot, counts:{}, nearest:null })) : null;
  const distanceM = state.players.map(() => 0), firstWait = state.players.map(() => null);
  let players = state.players, spent = 0, primary = flight.receiver;
  const reads = [];
  for (const i of observing) reads[i] = initialRead(players[i], end, flight.from);
  let formation, coverage, sending, switches = 0, contests = 0, minSpacing = Infinity;
  let observedResponsibility = flight.receiver !== null;
  const claim = { receiver: null, mode:'ordinary' };
  if (doubles) {
    sending = courtFormation(players, attackSide, -end, outgoingMode(flight.kind), flight.actor, DOUBLES_PLANS[state.plans[attackSide]]);
    updateCoverage();
  }
  const snapshot = () => ({ elapsedMs: spent, players: players.map(playerSnapshot),
    ...(doubles ? { teamRoles: formation.map(team => ({ mode: team.mode, roles: team.roles })), primary } : {}) });
  const line = samples ? [snapshot()] : [];
  function updateCoverage() {
    const visibleLoft = observing.some(i => reads[i].loft && reads[i].mode !== 'cue');
    const quick = observing.some(i => isFastRead(reads[i]));
    const style = DOUBLES_PLANS[state.plans[receiveSide]];
    const ready = courtFormation(players, receiveSide, end, visibleLoft ? 'attack' : quick ? 'defence' : 'transition',
      state.formation[receiveSide]?.rear ?? null, style, flight.from);
    const observed = eligible.filter(i => reads[i].claimTarget);
    const contenders = (observed.length ? observed : eligible).map(i => estimateClaim(players[i], reads[i].claimTarget ?? reads[i].target,
      ready.roles[i], end, reads[i], i));
    const hasRead = observed.length > 0;
    const next = chooseResponsibility(players, contenders, observedResponsibility ? primary : null,
      DOUBLES_PARAMETERS.claimMargin + .045 * style.cohesion +
      .045 * state.coordination[receiveSide]);
    if (observedResponsibility && primary !== null && next !== primary) switches++;
    if (hasRead && contenders.length === 2 && Math.abs(contenders[0].eta - contenders[1].eta) < .12) contests++;
    observedResponsibility ||= hasRead;
    primary = next;
    coverage = ready;
    formation = receiveSide === 0 ? [ready,sending] : [sending,ready];
  }
  function note(slot, decision, contact, ball) {
    if (!windows) return;
    const window = windows[windows.length === 1 || windows[0].slot === slot ? 0 : 1];
    window.counts[decision] = (window.counts[decision] ?? 0) + 1;
    if (contact?.margin !== undefined && (window.nearest === null || contact.margin > window.nearest.margin)) {
      const { pos, vel } = players[slot];
      const closing = (ball.x - pos.x) * vel.x + (ball.y - pos.y) * vel.y;
      window.nearest = { elapsedMs:spent, margin:contact.margin, failure:contact.failure ?? null, ballH:ball.h,
        forward:contact.forward, lateral:contact.lateral, speed:contact.speed, closing:closing >= 0,
        shoulderDrop:contact.torsoDrop, crouch:contact.crouch, decision };
    }
  }
  function explainOutcome(details) {
    const nearest = windows.reduce((best, row) => (row.nearest?.margin ?? -Infinity) > (best?.margin ?? -Infinity)
      ? row.nearest : best, null);
    const saw = key => windows.some(row => row.counts[key]);
    const reason = details.hit ? 'made-contact' : details.reason !== 'unreturned' ? 'execution-' + details.reason :
      saw('cover-veto') ? 'cover-veto' : saw('prepare') ? 'deferred-window' : saw('overhead-unset') ? 'unsettled-overhead' :
        saw('judged-out') && !nearest ? 'judged-out' : nearest?.failure ?? 'no-window';
    return { reason, windows };
  }
  function outcome(details) {
    const read = reads[claim.receiver ?? primary];
    return { spent, players, distanceM, line, read, ...(explain ? { diagnosis:explainOutcome(details) } : {}),
      ...(doubles ? { receiver: claim.receiver,
      reads, formation, responsibility: { primary, eligible, handoffs: switches, contests, minSpacingM: minSpacing,
        mode: claim.mode } } : {}), ...details };
  }
  function diagnostic(ball, decision, contact) {
    if (!trace) return;
    const read = reads[primary];
    trace({ elapsedMs: spent, ball: { ...ball }, receiver: playerSnapshot(players[primary]),
      target: { ...read.target }, reading: read.mode, reactionMs: read.reactionMs ?? null,
      forecast: read.forecast && { ...read.forecast, target: { ...read.forecast.target } },
      observedVelocity: { ...read.velocity }, estimatedOut: read.estimatedOut,
      decision, contact: contact && { ...contact } });
  }
  function recordTarget() {
    const read = reads[primary];
    watchTargets.push({ elapsedMs: spent, receiver: primary, target: { ...read.target }, reading: read.mode,
      committed:read.committed ?? false, estimatedOut:read.estimatedOut, reactionMs:read.reactionMs ?? null });
  }
  if (watchTargets) recordTarget();
  diagnostic(flight.from, 'release');
  while (spent < terminal.ms) {
    const next = Math.min(spent + PARAMETERS.tickMs, terminal.ms), dt = (next - spent) / 1000;
    // Movement towards the last visible prediction happens before the next observation.
    const past = players;
    players = players.map((player, i) => {
      let target, phase, playerEnd, width;
      if (doubles) {
        const side = teamOf(i,true);
        playerEnd = state.score.ends[side];
        width = LAWS.court.doublesHalfWidth;
        target = side === attackSide ? sending.targets[i] : reads[primary].target;
        phase = side === attackSide ? 'recover' : reads[i].committed ? 'approach' : 'read';
        if (side === receiveSide && !observedResponsibility) {
          target = reads[i].target;
        } else if (side === receiveSide && i !== primary) {
          target = supportTarget(player, coverage.targets[i], reads[primary].target, end,
            coverage.roles[i] === 'left' ? end : -end, past[primary]);
          phase = 'cover';
        }
        if (side === attackSide && i !== flight.actor) {
          target = supportTarget(player, target, sending.targets[flight.actor], -end,
            sending.roles[i] === 'left' || sending.roles[i] === 'front' ? -end : end, past[flight.actor]);
          phase = 'cover';
        }
      } else {
        const attacking = i === flight.actor, read = reads[primary];
        target = attacking ? getHome : read.target;
        phase = attacking ? 'recover' : read.committed ? 'approach' : 'read';
        playerEnd = state.score.ends[i];
      }
      const updated = walkTick(player, target, dt, phase, playerEnd, width);
      distanceM[i] += length(updated.pos.x - past[i].pos.x, updated.pos.y - past[i].pos.y);
      return updated;
    });
    spent = next;
    if (doubles) for (const i of [0,2]) minSpacing = Math.min(minSpacing,
      length(players[i].pos.x - players[i+1].pos.x, players[i].pos.y - players[i+1].pos.y));
    if (samples && spent % PARAMETERS.sampleMs === 0) line.push(snapshot());
    if (spent >= terminal.ms) { diagnostic(terminal.ball, terminal.reason); break; }
    const ball = sampleFlight(flight, spent);
    for (const i of observing) reads[i] = readBall(reads[i], { ball, elapsedMs: spent, cue: observedCue,
      player: players[i], end, history: state.observations[i],
      ...(doubles ? { halfWidth: LAWS.court.doublesHalfWidth } : {}) });
    if (doubles && spent % DOUBLES_PARAMETERS.reassessMs === 0) updateCoverage();
    if (watchTargets && spent % PARAMETERS.sampleMs === 0) recordTarget();
    for (const i of eligible.length === 2 ? [primary, primary ^ 1] : eligible) {
      const read = reads[i];
      if (spent < read.reactionMs || ball.x * end < .095 || read.estimatedOut) {
        if (explain) {
          const decision = read.estimatedOut ? 'judged-out' : spent < read.reactionMs ? 'reacting' : 'other-half';
          note(i, decision);
          if (trace && i === primary) diagnostic(ball, decision);
        }
        continue;
      }
      const preparedOverhead = read.maxHeight >= 2.7 && spent >= read.reactionMs + PARAMETERS.contact.overheadPreparationMs;
      const contact = contactWindow(players[i], ball, end, preparedOverhead, explain);
      const decision = contact.ok ? selectContact(contact, read, players[i], state.tactics[receiveSide], spent, firstWait[i]) : 'unreachable';
      if (explain) note(i, decision, contact, ball);
      if (trace && i === primary) diagnostic(ball, decision, contact);
      if (decision === 'prepare') firstWait[i] ??= spent;
      if (decision === 'unreachable' || decision === 'overhead-unset' || decision === 'prepare') continue;
      if (i !== primary && (contact.margin < .05 || (ball.h > 1.4 && reads[primary].forecast?.groundMs > 230 &&
          !reads[primary].estimatedOut))) {
        if (explain) note(i, 'cover-veto');
        continue;
      }
      claim.receiver = i;
      claim.mode = i === primary ? 'primary' : 'emergency-cover';
      const speed = speedAt(flight, spent);
      const pressure = clamp(.44 * (1 - contact.balance) + .26 * (1 - Math.min(1, contact.margin / .35)) +
        .12 * Number(contact.low) + .22 * Math.min(1, speed / 15), 0, 1);
      const observedPace = isFastRead(read) ? 'fast' : 'ordinary';
      return outcome({ ball, speed, hit: { ball, contact, pressure, observedPace, decision } });
    }
  }
  const reason = terminal.reason === 'net' ? 'net' : terminal.ball.x * end <= 0 ? 'short-of-net'
    : legalLanding ? 'unreturned' : flight.serviceLane !== null ? 'serve-out' : 'out';
  return outcome({ ball: terminal.ball, reason, speed: speedAt(flight, spent) });
}
