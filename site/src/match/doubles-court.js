import { LAWS, doublesService, teamSlots, teamOf } from './rules.js';
import { clamp, length, SHOT_PARAMETERS } from './parameters.js';
import { pace } from './motion.js';

export const DOUBLES_PARAMETERS = Object.freeze({ id: 'm35-doubles-calibration-v1', reassessMs: 80,
  claimMargin: .085, coverMargin: .68, wingDepth: 3.35, flank: 1.38 });
const plan = (template, tempo, attack, cohesion, anchor, target) =>
  Object.freeze({ template, tempo, attack, cohesion, anchor, target });
export const DOUBLES_PLANS = Object.freeze({
  rear: plan('power', .66, .91, .52, .84, 'body'),
  front: plan('pressure', .83, .64, .63, .53, 'dynamic'),
  pressure: plan('pressure', .91, .55, .50, .31, 'backhand'),
  counter: plan('counter', .53, .39, .71, .40, 'dynamic'),
  rotate: plan('balanced', .66, .65, .74, .52, 'front-back'),
});

export function doublesPositions(score, firstServer, openingSlots, turns) {
  const { actor, receiver, serverY, receiverY } = doublesService(score, firstServer, openingSlots, turns);
  return [0,1,2,3].map(slot => {
    const end = score.ends[teamOf(slot, true)];
    if (slot === actor) return { x: 2.24 * end, y: serverY * .67 };
    if (slot === receiver) return { x: 2.61 * end, y: receiverY * .73 };
    const y = slot === (actor ^ 1) ? serverY : receiverY;
    return { x: (slot === (actor ^ 1) ? 3.57 : 4.12) * end, y: -y * 1.24 };
  });
}

function order(players, a, b, compare) {
  return compare < 0 || (compare === 0 && players[a].id < players[b].id) ? [a,b] : [b,a];
}

export function courtFormation(players, team, end, mode, rearPreference = null, style = DOUBLES_PLANS.rotate, threat = null) {
  const [a,b] = teamSlots(team);
  const xa = players[a].pos.x * end, xb = players[b].pos.x * end;
  let roles, targets, rear = null;
  if (mode === 'attack') {
    const normal = order(players, a, b, xa - xb);
    rear = (rearPreference === a || rearPreference === b) &&
      players[rearPreference].pos.x * end >= players[rearPreference ^ 1].pos.x * end - .24 ? rearPreference : normal[1];
    const front = rear ^ 1;
    roles = { [front]:'front', [rear]:'rear' };
    targets = { [front]: { x: end * (1.58 - (style === DOUBLES_PLANS.front ? .27 : 0)),
      y: clamp(players[rear].pos.y * .36, -1.00, 1.00) },
    [rear]: { x: end * clamp(4.38 + style.anchor * .35 + (players[rear].pos.x * end - 4) * .22, 3.70, 5.8),
      y: clamp(players[front].pos.y * .25 + players[rear].pos.y * .24, -1.43, 1.43) } };
  } else {
    const wings = order(players, a, b, (players[a].pos.y - players[b].pos.y) * -end);
    roles = { [wings[0]]:'left', [wings[1]]:'right' };
    const split = mode === 'defence' && threat ? clamp(threat.y * .20, -.40, .40) : 0;
    const depth = DOUBLES_PARAMETERS.wingDepth + (mode === 'defence' ? .28 : -.32) -
      (mode === 'defence' && threat ? clamp((3 - Math.abs(threat.x)) * .12, -.25, .26) : 0);
    const flank = DOUBLES_PARAMETERS.flank + (mode === 'defence' ? .08 : -.16);
    targets = { [wings[0]]:{ x: end * depth, y: end * flank + split },
      [wings[1]]:{ x: end * depth, y: -end * flank + split } };
  }
  return { mode, roles, targets, rear };
}

export function chooseResponsibility(players, claims, previous, margin = DOUBLES_PARAMETERS.claimMargin) {
  if (!claims.length) return null;
  const ranked = [...claims].sort((a,b) => a.eta - b.eta ||
    (players[a.slot].id < players[b.slot].id ? -1 : players[a.slot].id === players[b.slot].id ? 0 : 1));
  const held = ranked.find(claim => claim.slot === previous);
  return held && held.eta <= ranked[0].eta + margin ? held.slot : ranked[0].slot;
}

export function estimateClaim(player, target, role, end, read, slot) {
  const dx = target.x - player.pos.x, dy = target.y - player.pos.y;
  const gap = length(dx, dy);
  const projected = gap > .05 ? (dx * player.vel.x + dy * player.vel.y) / gap : 0;
  const handSide = (target.y - player.pos.y) * -end * (player.hand === 'left' ? -1 : 1);
  const brake = 7 + player.ratings.footwork * .04;
  const turn = Math.max(0, -projected) / (player.ageExecution ? Math.min(brake, 11 * player.ageExecution.motion.braking) : brake);
  const reaction = Math.max(0, (read.reactionMs ?? 90) - read.elapsedMs) * .001;
  const zone = role === 'front' && target.x * end > 3.25 || role === 'rear' && target.x * end < 2.15 ? .14 : 0;
  const backhand = handSide < -.38 ? .046 : 0;
  return { slot, eta: Math.max(0, gap - .32) / Math.max(1, pace(player) * .79) + turn + reaction + zone + backhand };
}

export function supportTarget(player, planned, claim, end, sideSign, partner) {
  const dx = planned.x - claim.x, dy = planned.y - claim.y;
  const clearance = length(player.pos.x - partner.pos.x, player.pos.y - partner.pos.y);
  if (clearance < .63) {
    const yielding = Math.sign(player.pos.y - partner.pos.y || dy || sideSign);
    return { x: end * clamp(planned.x * end, .40, 6.5),
      y: clamp(partner.pos.y + yielding * .78, -3.1, 3.1) };
  }
  if (length(dx,dy) >= DOUBLES_PARAMETERS.coverMargin &&
      length(player.pos.x - claim.x, player.pos.y - claim.y) >= DOUBLES_PARAMETERS.coverMargin) return planned;
  const z = Math.sign(dy || (player.pos.y - claim.y) || sideSign);
  return { x: end * clamp(planned.x * end + .36, .45, 6.4), y: clamp(claim.y + z * .88, -2.90, 2.90) };
}

export function outgoingMode(kind) {
  if (['smash','kill','drop','net','push','serve-short','block'].includes(kind)) return 'attack';
  if (['lift','clear','serve-long'].includes(kind)) return 'defence';
  return 'transition';
}

export function targetDoubles(kind, nominal, end, opponents, lane, contact, tactic) {
  if (kind === 'serve-long') return { depth: LAWS.court.doublesLongServiceLine - .49, width: nominal.width };
  if (kind === 'serve-short') return { depth: 2.34, width: lane.receiverY * .43 };
  const { depth } = nominal;
  const channel = kind === 'smash' || kind === 'drive' || kind === 'counter-drive' ? .15 : 0;
  const gap = [-2.45, -1.65, 0, 1.65, 2.45].map(fraction => {
    const y = fraction * -end;
    const gap = Math.min(...opponents.map(p => length(p.pos.x + p.vel.x * .10 + end * depth, p.pos.y + p.vel.y * .10 - y)));
    const central = 1 - Math.abs(fraction) / 2.45;
    const score = gap * .61 - Math.abs(y - nominal.width) * .18 + (channel + (tactic.target === 'body' ? .26 : 0)) * central;
    return { y, score };
  }).reduce((best,next) => next.score > best.score ? next : best);
  return { depth: SHOT_PARAMETERS[kind].shape === 'descending' && kind === 'smash' && Math.abs(contact.x) < 4.3 ?
    depth - .30 : depth, width: gap.y === 0 ? 0 : gap.y };
}
