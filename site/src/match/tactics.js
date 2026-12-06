import { clamp, PARAMETERS, SHOT_PARAMETERS } from './parameters.js';
import { LAWS } from './rules.js';
import { isFastRead } from './reception.js';

const dimensions = ['attack', 'tempo', 'variety', 'risk', 'reserve'];
const targets = ['dynamic', 'backhand', 'front-back', 'body', 'long-rally'];
const modes = ['fixed', 'auto', 'delegated', 'manual'];
const template = (name, attack, tempo, variety, risk, reserve, target) =>
  Object.freeze({ name, attack, tempo, variety, risk, reserve, target });

export const TACTIC_TEMPLATES = Object.freeze({
  power: template('暴力进攻', .95, .74, .48, .77, .24, 'body'),
  placement: template('拉吊突击', .47, .34, .91, .40, .60, 'front-back'),
  counter: template('防守反击', .45, .51, .59, .30, .70, 'long-rally'),
  pressure: template('速度压迫', .67, .95, .56, .53, .36, 'backhand'),
  balanced: template('均衡应变', .54, .54, .59, .42, .54, 'dynamic'),
});

export function normalizeTactic(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['template', 'mode', 'target', ...dimensions].includes(key))) {
    throw new TypeError('invalid tactics options');
  }
  const { template: key = 'balanced', mode = 'auto' } = input;
  if (!Object.hasOwn(TACTIC_TEMPLATES, key) || !modes.includes(mode)) throw new TypeError('unknown tactics template or mode');
  const defaults = TACTIC_TEMPLATES[key];
  const target = input.target === undefined ? defaults.target : input.target;
  const values = dimensions.map(field => input[field] === undefined ? defaults[field] : input[field]);
  if (!targets.includes(target) || !values.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
    throw new RangeError('invalid tactics slider or target');
  }
  return { template: key, mode, target, ...Object.fromEntries(dimensions.map((field, i) => [field, values[i]])) };
}

export function pressureAt({ points, gameWins }) {
  const highest = Math.max(...points), gap = Math.abs(points[0] - points[1]);
  if (highest < LAWS.target - 2) return 0;
  return clamp((highest - LAWS.target + 3) * .21 + (gap <= 2 ? .28 : 0) + (Math.max(...gameWins) ? .14 : 0), 0, 1);
}

const isShort = kind => SHOT_PARAMETERS[kind].depth < 3;
const isFast = kind => ['smash', 'kill', 'drive', 'counter-drive', 'push'].includes(kind);
export function initializeObservations() {
  return { opponentShots: 0, recentShort: 0, fastShare: 0, opponentDepth: 3.1, lastDepth: null,
    lastKind: null, repeat: 0, ownFaults: 0, ownWinners: 0, lost: 0, won: 0 };
}

export function recordObservation(memory, shot, reception) {
  const blend = memory.opponentShots ? .22 : 1;
  const short = Math.abs(reception.ball.x) < 2.6 && reception.reason !== 'net';
  const fast = isFastRead(reception.read);
  return { ...memory, opponentShots: memory.opponentShots + 1,
    recentShort: memory.recentShort * (1 - blend) + Number(short) * blend,
    fastShare: memory.fastShare * (1 - blend) + Number(fast) * blend,
    opponentDepth: memory.opponentDepth * (1 - blend) + Math.abs(shot.from.x) * blend };
}

export function matchAdvice(memory, energy) {
  const evidence = { opponentShots: memory.opponentShots, recentFastShare: memory.fastShare,
    recentShortShare: memory.recentShort, ownFaults: memory.ownFaults, ownWinners: memory.ownWinners, energy };
  if (energy < .56) return { template: 'counter', reason: 'energy', evidence };
  if (memory.opponentShots >= 12 && memory.ownFaults > memory.ownWinners + 3) {
    return { template: 'balanced', reason: 'own-faults', evidence };
  }
  if (memory.opponentShots >= 12 && memory.fastShare > .58) return { template: 'counter', reason: 'observed-pace', evidence };
  if (memory.opponentShots >= 12 && memory.recentShort > .67) return { template: 'placement', reason: 'observed-short', evidence };
  return { template: 'balanced', reason: 'hold', evidence };
}

export function intervalTactic(tactic, memory, player) {
  const advice = matchAdvice(memory, player.energy);
  if (advice.reason === 'hold' || !['auto', 'delegated'].includes(tactic.mode)) return { tactic, advice };
  const suggested = normalizeTactic({ template: advice.template, mode: tactic.mode });
  if (tactic.mode === 'delegated') return { tactic: suggested, advice };
  const share = .13 + player.ratings.adaptability * .003;
  return { tactic: { ...tactic, ...Object.fromEntries(dimensions.map(field =>
    [field, tactic[field] + (suggested[field] - tactic[field]) * share])) }, advice };
}

export function chooseAction(available, view, random, intent) {
  const { tactic, ratings, energy, pressure, contact, opponent, incoming, history, stroke, coverage } = view;
  const shape = Math.abs(opponent.x), high = contact.h >= 1.85;
  const recovery = incoming && (isFast(incoming) || incoming === 'fast');
  const adaptable = ratings.adaptability / 100;
  const prudent = (1 - tactic.risk) * .44 + pressure * (1.1 - ratings.composure / 100) * .28;
  const scores = available.map(kind => {
    const spec = SHOT_PARAMETERS[kind];
    const skill = ratings[spec.skill] / 100;
    const deep = spec.depth >= 5, short = isShort(kind), fast = isFast(kind);
    const offer = coverage?.(kind);
    const spacing = offer === undefined ? (short ? (shape - 2.8) * .14 : deep ? (3.8 - shape) * .13 : Math.abs(opponent.y) * .055) :
      clamp(offer, -.45, .65) * PARAMETERS.tactics.coverageWeight;
    const change = Number.isFinite(history.lastDepth) ? Math.abs(spec.depth - history.lastDepth) / 6 : 0;
    let value = (kind === 'lift' ? .16 + .35 * (1 - contact.balance) : .23) + spacing + skill * .38;
    const window = clamp(.48 + Math.abs(opponent.y) * .12 + (opponent.speed ?? 0) * .09 +
      Math.max(0, 3.2 - shape) * .08 + (kind === 'smash' || kind === 'kill' ? .25 : 0), .5, 1);
    if (fast) value += (tactic.tempo * .16 + tactic.attack * .23 * contact.balance) * window -
      (1 - energy) * tactic.reserve * .32 - prudent * (kind === 'smash' || kind === 'kill' ? .55 : .27);
    if (short || deep) value += tactic.variety * (.09 + .18 * change);
    if (kind === 'smash') value += (contact.h - 1.95) * .26 + (contact.balance - .65) * .54 + (high ? .08 : 0);
    if (kind === 'kill') value += .20;
    if (kind === 'block' || kind === 'counter-drive') value += recovery ? .17 + adaptable * .09 : 0;
    if (kind === 'drop' && (offer ?? 1) > 0 && history.recentShort < .35 && stroke > 2) value += adaptable * .09;
    if (tactic.target === 'long-rally' && recovery) {
      const reset = contact.balance < PARAMETERS.tactics.resetBalance || contact.bodyContact || contact.h < .91;
      if (reset && ['clear', 'lift', 'block'].includes(kind)) value += .10;
      if (!reset && kind === 'counter-drive' && (offer ?? 0) > -.22) value += .15;
    }
    if (tactic.target === 'front-back' && (short || deep)) value += .17;
    if (kind === 'serve-short') value += .18 + tactic.tempo * .08;
    if (view.teamPlan === 'rear' && view.courtRole === 'rear' && kind === 'smash') value += .24 * contact.balance;
    if (view.teamPlan === 'front' && view.courtRole === 'front' && ['kill','push','net'].includes(kind)) value += .18;
    if (view.teamPlan === 'pressure' && ['drive','counter-drive','push'].includes(kind)) value += .14;
    if (view.teamPlan === 'counter' && recovery && ['block','counter-drive'].includes(kind)) value += .15;
    if (view.teamPlan === 'rotate' && view.courtRole === 'front' && ['push','net','kill'].includes(kind)) value += .09;
    if (kind === history.lastKind && stroke > 2) value -= Math.min(history.repeat, 4) * (.035 + adaptable * .045);
    return { kind, ...(offer === undefined ? {} : { coverage:offer }), value: value + random.uniform() * .30 };
  });
  const picked = scores.reduce((best, item) => item.value > best.value ? item : best).kind;
  return { kind: available.includes(intent) ? intent : picked, reason: available.includes(intent) ? 'instruction' : 'feasible-choice',
    scores, target: tactic.target, pressure, visibleOpponent: opponent, recovery: Boolean(recovery) };
}

// The cue models preparation, not the final ball or actual player instructions.
export function releaseCue(kind, ratings, end, aimSide, balance, random) {
  const mask = ratings.deception / 100 * balance * (['drop', 'net', 'push', 'clear'].includes(kind) ? .66 : .23);
  const disguised = random.uniform() < mask;
  const prior = SHOT_PARAMETERS[kind].depth;
  const apparent = disguised ? (prior < 3 ? 5.5 : 2.1) : prior;
  return { depth: clamp(apparent + (random.uniform() - .5) * 1.10, .6, 6.1),
    direction: aimSide * -end * (disguised ? -.42 : .64), delayMs: 65 * mask,
    disguise: mask, disguised };
}
