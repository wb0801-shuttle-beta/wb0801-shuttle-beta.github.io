import { clamp, length, PARAMETERS } from './parameters.js';
import { LAWS } from './rules.js';
import { brakingForce, highReachFactor, pace, recoveryPosition } from './motion.js';

export function initialRead(player, _end, ball) {
  return { target: player.pos, origin: ball, ball, elapsedMs: 0, observations: 0, correction: 0,
    velocity: { x: 0, y: 0, h: 0 }, shift: 0, maxPace: 0, maxHeight: ball.h, estimatedOut: false,
    loft: false, forecast: null, mode: 'cue', claimTarget:null };
}

// Infer a descending window in distance from the release and observed motion.
// A local second-order estimate is deliberately distinct from the true path.
function loftWindow(prior, ball, velocity, end, dt, player, cue, awareness, halfWidth) {
  const { reading } = PARAMETERS;
  const span = (ball.x - prior.origin.x) * end, step = (ball.x - prior.ball.x) * end;
  if (span < reading.loftMinSpan || step < .025 || span - step < .25) return null;
  const localSlope = (ball.h - prior.ball.h) / step;
  const curvature = clamp(((ball.h - prior.origin.h) / span - localSlope) / (span - step),
    reading.loftFitMin, reading.loftFitMax);
  const slope = localSlope - curvature * step;
  const readyHeight = clamp(player.geometry.shoulder + player.geometry.arm * reading.overheadArmFraction -
    .10 * (1 - highReachFactor(player)), 1.50, 2.26);
  const height = slope < 0 ? clamp(ball.h - .10, .26, readyHeight) : readyHeight;
  const distanceTo = level => {
    const root = slope ** 2 + 4 * curvature * (ball.h - level);
    return root < 0 ? 0 : clamp((slope + Math.sqrt(root)) / (2 * curvature), 0, 15);
  };
  const speed = Math.max(.75, velocity.x * end);
  const decay = clamp((prior.velocity.x * end - speed) / (speed * dt), .22, 2.1);
  const timeTo = distance => Math.min(3200, Math.expm1(distance * decay / speed) / decay * 1000);
  const relativeSide = velocity.y / speed;
  const range = distanceTo(height), ground = distanceTo(0);
  const plannedDistance = Math.min(range, Math.max(0, LAWS.court.halfLength + .25 - ball.x * end));
  const longitudinal = ball.x * end + plannedDistance;
  const lateral = ball.y + plannedDistance * relativeSide;
  const maturity = clamp((span - .40) / 4.5, .12, 1);
  const certainty = 1 - (1 - maturity) * (1 - awareness) * .45;
  const sideSpace = .13 + (reading.prepareSideM - .13) * clamp(1 - Math.abs(player.vel.y) / 2.3, 0, 1) *
    clamp(1 - Math.abs(longitudinal - player.pos.x * end) / 2.5, 0, 1);
  const foot = {
    x: end * clamp(longitudinal * certainty + cue.depth * (1 - certainty) + reading.prepareOffsetM, .35, 6.96),
    y: clamp(lateral + end * (player.hand === 'left' ? -1 : 1) * sideSpace,
      -2.8 - (halfWidth - 2.59), 2.8 + (halfWidth - 2.59)),
  };
  return { target: foot, height, windowMs: timeTo(plannedDistance), groundMs: timeTo(ground),
    groundX: ball.x * end + ground, groundY: ball.y + ground * relativeSide, span };
}

function localWindow(prior, ball, velocity, player, end, elapsedMs, dt, halfWidth) {
  const { reading } = PARAMETERS;
  let landing = null, candidate = null, best = Infinity;
  let friction = reading.friction + Math.min(3, Math.abs(velocity.x) * .095);
  const forward = velocity.x * end, previousForward = prior.velocity.x * end;
  const fit = prior.observations >= 2 && forward > reading.localFitMinSpeed && previousForward > forward && dt > 0;
  const slope = fit ? velocity.h / forward : 0;
  const curvature = fit ? clamp((slope - prior.velocity.h / previousForward) / ((forward + previousForward) * dt), -.9, .45) : 0;
  if (fit) friction = clamp((previousForward - forward) / (forward * dt),
    reading.localMinDeceleration, reading.localMaxDeceleration);
  const reachHeight = player.geometry.shoulder + player.geometry.arm + .09 * highReachFactor(player);
  const speed = Math.max(.3, pace(player));
  const forehand = end * (player.hand === 'left' ? -1 : 1) * reading.localForehandOffsetM;
  let last = ball;
  for (const horizon of reading.horizonsMs) {
    const t = horizon / 1000, travel = Math.log1p(t * friction) / friction;
    const x = ball.x + velocity.x * travel, y = ball.y + velocity.y * travel;
    const distance = forward * travel;
    const h = fit ? ball.h + distance * (slope + curvature * (forward * dt + distance)) :
      ball.h + velocity.h * travel - reading.gravity * t * t;
    if (h <= 0) {
      const fraction = last.h / (last.h - h);
      landing = { x: last.x + (x - last.x) * fraction, y: last.y + (y - last.y) * fraction };
      break;
    }
    last = { x, y, h };
    if (x * end < .17 || h > reachHeight) continue;
    const foot = { x: end * clamp(x * end + reading.localForwardOffsetM, .25, 7.0), y: y + forehand };
    const dx = foot.x - player.pos.x, dy = foot.y - player.pos.y, gap = length(dx, dy);
    const closing = gap > .05 ? (player.vel.x * dx + player.vel.y * dy) / gap : 0;
    const turn = Math.max(0, -closing) / brakingForce(player);
    const needed = Math.max(0, gap - reading.localReachAllowanceM) / speed + turn + .08;
    const value = Math.max(0, needed - t) * 3.8 + Math.abs(h - 1.31) * .25 + t * .53;
    if (value < best) { best = value; candidate = foot; }
  }
  const estimatedOut = !!landing && elapsedMs >= 210 && ball.x * end > 1 &&
    (Math.abs(landing.y) > halfWidth + .36 || landing.x * end > LAWS.court.halfLength + .47);
  const target = candidate ?? { x: end * clamp(ball.x * end + velocity.x * end * .18 + .25, .28, 7.0),
    y: clamp(ball.y + velocity.y * .18, -2.7, 2.7) };
  return { target, estimatedOut };
}

// No trajectory, terminal time, endpoint, action ID or opponent attributes enter
// this interface. Extrapolate visible samples, then keep revising the interception.
export function readBall(prior, { ball, elapsedMs, cue, player, end, history, halfWidth = LAWS.court.singlesHalfWidth }) {
  const { reading } = PARAMETERS;
  const awareness = player.ratings.shotAwareness / 100, adjust = player.ratings.adaptability / 100;
  const reactionMs = PARAMETERS.returnDelayMs + (1 - awareness) * PARAMETERS.motion.awarenessDelayMs * 85 + cue.delayMs;
  const dt = (elapsedMs - prior.elapsedMs) / 1000;
  const velocity = dt > 0 ? {
    x: (ball.x - prior.ball.x) / dt, y: (ball.y - prior.ball.y) / dt, h: (ball.h - prior.ball.h) / dt,
  } : prior.velocity;
  const base = recoveryPosition(player, end);
  const farPrior = history?.opponentShots >= 4 ? (1 - history.recentShort) * .5 - .20 : 0;
  const anticipation = { x: end * (base.x * end + (cue.depth - 3.15) * (.45 + awareness * .2) + farPrior),
    y: base.y + cue.direction * (.62 + awareness * .35) };
  let predicted = anticipation, estimatedOut = false, forecast = null, mode = 'cue';
  // Remain in the loft read through the descending window. A high ball still
  // on the hitter's side must not produce a netward target underneath it.
  const loft = prior.loft || (ball.h >= reading.loftRecognitionHeight + (1 - awareness) * .23 &&
    velocity.x * end > 1.25 && ball.h - prior.origin.h > .38);
  if (dt > 0 && elapsedMs >= Math.max(reading.cueDurationMs, reactionMs)) {
    if (loft) {
      forecast = loftWindow(prior, ball, velocity, end, dt, player, cue, awareness, halfWidth);
      predicted = forecast?.target ?? { x: end * Math.max(base.x * end, prior.target.x * end), y: prior.target.y };
      mode = forecast ? 'rear-window' : 'rear-hold';
      estimatedOut = !!forecast && ball.x * end > 4.7 && ball.h < 2.35 &&
        (Math.abs(forecast.groundY) > halfWidth + .30 || forecast.groundX > LAWS.court.halfLength + .39);
    } else {
      mode = 'local';
      ({ target: predicted, estimatedOut } = localWindow(prior, ball, velocity, player, end, elapsedMs, dt, halfWidth));
    }
  }
  const committed = elapsedMs >= reactionMs - reading.commitGraceMs;
  const correction = clamp(.23 + .46 * adjust + awareness * .18, 0, .94);
  const target = committed && !estimatedOut ? { x: prior.target.x + (predicted.x - prior.target.x) * correction,
    y: prior.target.y + (predicted.y - prior.target.y) * correction } : player.pos;
  return { target, origin: prior.origin, ball, velocity, elapsedMs, observations: prior.observations + 1, correction,
    shift: prior.shift + length(target.x - prior.target.x, target.y - prior.target.y),
    maxPace: Math.max(prior.maxPace, length(velocity.x, velocity.y)), maxHeight: Math.max(prior.maxHeight, ball.h),
    estimatedOut, committed,
    reactionMs, forecast, loft, mode, claimTarget:mode === 'cue' ? null : predicted };
}

export function selectContact(contact, read, player, tactic, spent, firstWait) {
  if (!contact.ok) return 'unreachable';
  const { h, balance, margin, forward, bodyContact, speed } = contact;
  const age = spent - read.reactionMs;
  if (h > 1.93 && (age < PARAMETERS.contact.overheadPreparationMs * .70 ||
      balance < .57 || margin < .04 || forward < -.23)) return 'overhead-unset';
  const remaining = read.forecast?.groundMs;
  if (contact.low || margin < .045 || (remaining !== undefined && remaining < 160)) return 'rescue';
  const solid = balance >= .70 - .10 * tactic.tempo && !bodyContact && forward > .12;
  if (solid && h >= 1.79 && margin >= .10 && speed < 2.9) return 'intercept';
  // Wait only during an observed descent with time to create swing space.
  // Once a chosen window has been deferred, never keep extending the wait.
  const waitAge = firstWait === null ? 0 : spent - firstWait;
  const reposition = length(read.target.x - player.pos.x, read.target.y - player.pos.y);
  if (read.loft && remaining > 230 && read.velocity.h < -.2 && h > 1.62 &&
      !solid && reposition > .14 && waitAge < PARAMETERS.reading.waitMaxMs) return 'prepare';
  return (read.loft && h >= 1.56) ? 'overhead' : 'ordinary';
}

export const isFastRead = read => (read.maxPace > 15.5 && read.maxHeight < 2.86) ||
  (length(read.velocity.x, read.velocity.y) > 9.5 && read.maxHeight < 2.32);
