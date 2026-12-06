import { LAWS, serviceLane } from './rules.js';
import { clamp, length, PARAMETERS } from './parameters.js';
import { staminaForEffort } from './age-execution.js';

export function playerSnapshot(player) {
  return { id: player.id, pos: { ...player.pos }, vel: { ...player.vel }, energy: player.energy, phase: player.phase };
}
export function servicePositions(score) {
  const lane = serviceLane(score);
  return score.ends.map((end, i) => i === score.server ? { x: end * 2.56, y: lane.serverY * 0.76 }
    : { x: end * 3.03, y: lane.receiverY * 0.86 });
}
export function recoveryPosition(player, end, contact = player.pos, action = null) {
  // Recover towards the likely next coverage area, while retaining a bias to the contact side.
  const attacking = action === 'smash' || action === 'kill' || action === 'drop';
  const front = action === 'serve-short' ? PARAMETERS.motion.shortServeRecoveryM :
    action === 'net' || action === 'block' ? PARAMETERS.motion.shortRallyRecoveryM : attacking ? .24 : 0;
  return { x: end * clamp(PARAMETERS.recoveryDepth + (Math.abs(contact.x) - 3.1) * .24 - front, 1.85, 4.30),
    y: clamp(contact.y * 0.38, -0.95, 0.95) };
}
export function pace(player) {
  const { baseSpeed, freshSpeedGain } = PARAMETERS.motion;
  const available = baseSpeed + freshSpeedGain * player.energy;
  const motion = player.ageExecution?.motion;
  return motion ? Math.min(available, (baseSpeed + freshSpeedGain) * motion.speed) : available;
}

export function brakingForce(player) {
  const { brakeBase, footworkBrake } = PARAMETERS.motion;
  const available = brakeBase + footworkBrake * player.ratings.footwork;
  const motion = player.ageExecution?.motion;
  return motion ? Math.min(available, (brakeBase + footworkBrake * 100) * motion.braking) : available;
}

export function highReachFactor(player) { return player.ageExecution?.motion.highReach ?? 1; }

export function walkTick(player, target, dt, phase = 'approach', end, halfWidth = LAWS.court.singlesHalfWidth) {
  const { pos, vel, ratings } = player;
  const dx = target.x - pos.x, dy = target.y - pos.y, gap = length(dx, dy);
  const motion = PARAMETERS.motion;
  const stanceLeverage = 1 + .27 * (clamp(motion.pelvisReferenceM / player.geometry.pelvis, .78, 1.14) - 1);
  const brake = brakingForce(player) * stanceLeverage;
  const base = motion.startBase + motion.startExplosive * ratings.explosiveness;
  const age = player.ageExecution?.motion;
  const drive = age ? Math.min(base, (motion.startBase + motion.startExplosive * 100) * age.acceleration) : base;
  const acceleration = drive * (0.53 + 0.47 * player.energy);
  const speed = Math.min(pace(player), Math.sqrt(2 * brake * gap));
  const targetX = gap > 0.035 ? dx / gap * speed : 0, targetY = gap > 0.035 ? dy / gap * speed : 0;
  const vx = targetX - vel.x, vy = targetY - vel.y;
  const change = length(vx, vy);
  const opposing = vel.x * vx + vel.y * vy < 0;
  const share = change ? Math.min(1, dt * (opposing ? brake : acceleration) / change) : 0;
  const nextVel = { x: vel.x + vx * share, y: vel.y + vy * share };
  const next = { x: pos.x + (vel.x + nextVel.x) * dt / 2, y: pos.y + (vel.y + nextVel.y) * dt / 2 };
  if (end) {
    if (next.x * end < 0.18 || next.x * end > LAWS.court.halfLength + 0.85) {
      next.x = end * clamp(next.x * end, 0.18, LAWS.court.halfLength + 0.85);
      nextVel.x = 0;
    }
    if (Math.abs(next.y) > halfWidth + 0.85) {
      next.y = clamp(next.y, -halfWidth - 0.85, halfWidth + 0.85);
      nextVel.y = 0;
    }
  }
  const distance = length(next.x - pos.x, next.y - pos.y);
  return { ...player, pos: next, vel: nextVel, phase,
    energy: clamp(player.energy - distance * PARAMETERS.maxStepEnergy / (0.73 + staminaForEffort(player) / 125), 0, 1) };
}

export function contactWindow(player, ball, end, preparedOverhead = false, evidence = false) {
  if (!Number.isFinite(ball.h) || ball.x * end < 0 || ball.h < PARAMETERS.contactMinHeight) return { ok: false };
  const { pos, vel, geometry } = player;
  const lateral = (ball.y - pos.y) * -end;
  const forward = (ball.x - pos.x) * -end;
  const bodyContact = Math.abs(lateral) < 0.24 && Math.abs(forward) < 0.45;
  const hand = (player.hand === 'left' ? -lateral : lateral) < 0 ? 'backhand' : 'forehand';
  const mobility = player.ageExecution?.motion;
  const crouchBase = PARAMETERS.maxCrouch * clamp(0.88 / geometry.pelvis, .82, 1.08);
  const crouchAvailable = crouchBase * (.79 + player.ratings.footwork * .0014 + player.energy * .14);
  const crouchLimit = mobility ? Math.min(crouchAvailable, crouchBase * (1.07 * mobility.lowReach)) : crouchAvailable;
  const crouch = clamp((geometry.shoulder - ball.h - .34) * .88, 0, crouchLimit);
  const speed = length(vel.x, vel.y);
  const nearLow = ball.h < .8 && Math.abs(pos.x) <= 3.4 && !bodyContact;
  const lowFront = nearLow && forward > .09;
  const frontDrop = lowFront ? PARAMETERS.contact.frontLungeTorsoFraction * geometry.pelvis *
    clamp((forward - .09) / .42, 0, 1) * clamp((vel.x * -end + .15) * 2.4, 0, 1) *
    clamp((3.6 - speed) / 1.7, 0, 1) * clamp((.80 - ball.h) / .52, 0, 1) : 0;
  // Planting towards a lateral ball permits a hip hinge over the leading leg.
  // The same step moving away, already trailing the ball, or at full speed cannot.
  const lowSide = nearLow && Math.abs(lateral) > .26 && forward > -.23 && Math.abs(lateral) > forward;
  const sideDrop = lowSide ? PARAMETERS.contact.sideLungeTorsoFraction * geometry.pelvis *
    clamp((Math.abs(lateral) - .18) / .31, 0, 1) * clamp((vel.y * Math.sign(ball.y - pos.y) - .12) / .48, 0, 1) *
    clamp((3.4 - speed) / 1.7, 0, 1) * clamp((.80 - ball.h) / .52, 0, 1) : 0;
  const torsoAvailable = Math.max(frontDrop, sideDrop);
  const torsoDrop = mobility ? Math.min(torsoAvailable,
    PARAMETERS.contact.frontLungeTorsoFraction * geometry.pelvis * mobility.lowReach) : torsoAvailable;
  const vertical = ball.h - (geometry.shoulder - crouch - torsoDrop);
  const lunge = clamp(forward, 0, .72) * PARAMETERS.contact.lungeDepth * clamp(.88 / geometry.pelvis, .78, 1.16) *
    clamp((1.05 - ball.h) * 2, 0, 1);
  const extensionAvailable = preparedOverhead && hand === 'forehand' && !bodyContact && forward > -.2 && ball.h > 1.8 ?
    PARAMETERS.contact.overheadExtension * clamp(1 - speed / 5, 0, 1) *
      (.5 + player.ratings.explosiveness * .005) : 0;
  const extension = mobility ? Math.min(extensionAvailable, PARAMETERS.contact.overheadExtension * mobility.highReach) : extensionAvailable;
  const horizontal = length(Math.abs(ball.x - pos.x) - lunge, ball.y - pos.y);
  const effectiveReach = .67 + (geometry.arm - .58) * .55 + PARAMETERS.racketReach * .79 + extension -
    (hand === 'backhand' ? PARAMETERS.contact.backhandLoss : 0) -
    (forward < -0.35 ? PARAMETERS.contact.behindLoss : 0);
  const reach = Math.hypot(horizontal, vertical);
  if (reach > effectiveReach) return evidence ? { ok:false, margin:effectiveReach-reach, forward, lateral,
    horizontal, vertical, effectiveReach, speed, torsoDrop, crouch,
    failure:Math.abs(vertical) > effectiveReach ? 'vertical-reach' :
      horizontal > effectiveReach ? 'horizontal-reach' : 'combined-reach' } : { ok:false };
  const balance = clamp(1 - .11 * (1 - player.energy) - .4 * speed / pace(player) - .20 * (reach / effectiveReach) -
    .22 * crouch - .12 * torsoDrop / geometry.pelvis - (bodyContact ? .09 : 0), 0, 1);
  return { ok: true, hand, bodyContact, h: ball.h, x: ball.x, low: ball.h < PARAMETERS.lowHeight, crouch, balance,
    margin: effectiveReach - reach, forward, lateral, lunge, speed, extension, torsoDrop };
}

export function resetMovement(players, score, waitingMs, targets = servicePositions(score), ends = score.ends) {
  const routes = players.map((player, i) => {
    const to = targets[i], from = player.pos;
    if (to.x * from.x > 0) return [from, to];
    const around = LAWS.court.doublesHalfWidth + 0.38;
    const y = Math.sign(from.y || ends[i]) * around;
    return [from, { x: from.x, y }, { x: to.x, y }, to];
  });
  const distances = routes.map(route => route.slice(1).reduce((sum, point, i) =>
    sum + length(point.x - route[i].x, point.y - route[i].y), 0));
  const durationMs = Math.max(waitingMs, Math.ceil(Math.max(...distances) / PARAMETERS.setupPace * 1000));
  const arrived = players.map((player, i) => ({ ...player, pos: targets[i], vel: { x: 0, y: 0 },
    phase: 'ready', energy: clamp(player.energy + Math.sqrt(Math.min(durationMs, 44000) / 1000) * .014, 0, 1) }));
  return { arrived, durationMs, routes: routes.map((waypoints, i) => ({ id: players[i].id, waypoints, distance: distances[i] })) };
}
