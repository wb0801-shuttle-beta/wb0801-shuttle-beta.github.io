export const LAWS = Object.freeze({
  id: 'bwf-singles-3x15-2027-m31', edition: 'BWF 4.1 v6.0', effective: '2027-01-04',
  gamesToWin: 2, decidingGame: 3, target: 15, margin: 2, cap: 21, intervalPoint: 8,
  intervalMs: 60000, betweenGamesMs: 120000,
  court: Object.freeze({ halfLength: 6.7, singlesHalfWidth: 2.59, doublesHalfWidth: 3.05,
    shortServiceLine: 1.98, doublesLongServiceLine: 5.94, lineWidth: 0.04, netCenter: 1.524, netPost: 1.55 }),
  service: Object.freeze({ maxShuttleTop: 1.15 }),
});
export const DOUBLES_RULESET_ID = 'bwf-doubles-3x15-2027-m33';
export const teamOf = (slot, doubles = false) => doubles ? slot >> 1 : slot;
export const teamSlots = side => side === 0 ? [0, 1] : [2, 3];

export const side = value => value === 0 || value === 1;
export const other = player => 1 - player;
export const validEnds = end => Array.isArray(end) && end.length === 2 && [1, -1].includes(end[0]) && end[1] === -end[0];

export function initialScore(server = 0, ends = [-1, 1]) {
  if (!side(server) || !validEnds(ends)) throw new RangeError('invalid initial ends or server');
  return { points: [0, 0], games: [], gameWins: [0, 0], server, ends: [...ends], winner: null, intervalTaken: false };
}
export function gameWinner(points) {
  const [a, b] = points;
  for (const player of [0, 1]) {
    if (points[player] > points[other(player)] &&
        (points[player] === LAWS.cap || (points[player] >= LAWS.target && Math.abs(a - b) >= LAWS.margin))) return player;
  }
  return null;
}
export function awardRally(score, call) {
  if (score.winner !== null) throw new RangeError('match already finished');
  if (call.kind === 'let') return { score, signals: [] };
  if (call.kind !== 'point' || !side(call.winner)) throw new TypeError('invalid rally call');
  const { winner } = call;
  const points = score.points.map((p, i) => p + Number(i === winner));
  const next = { ...score, points, server: winner };
  const signals = [];
  if (!score.intervalTaken && points[winner] === LAWS.intervalPoint) {
    next.intervalTaken = true;
    signals.push({ kind: 'interval', reason: 'mid-game', maxMs: LAWS.intervalMs });
    if (score.games.length + 1 === LAWS.decidingGame) {
      next.ends = score.ends.map(end => -end);
      signals.push({ kind: 'change-ends', reason: 'deciding-game', ends: next.ends });
    }
  }
  if (gameWinner(points) !== null) {
    next.games = [...score.games, points];
    next.gameWins = score.gameWins.map((p, i) => p + Number(i === winner));
    signals.push({ kind: 'game-end', winner, finalPoints: points });
    if (next.gameWins[winner] === LAWS.gamesToWin) {
      next.winner = winner;
      signals.push({ kind: 'match-end', winner, finalGames: next.games });
    } else {
      next.points = [0, 0];
      next.intervalTaken = false;
      next.ends = score.ends.map(end => -end);
      signals.push({ kind: 'change-ends', reason: 'between-games', ends: next.ends },
        { kind: 'interval', reason: 'between-games', maxMs: LAWS.betweenGamesMs });
    }
  }
  return { score: next, signals, pointsAfter: points };
}

export function serviceLane(score) {
  const server = score.server, parity = score.points[server] % 2;
  const serverY = score.ends[server] * (parity ? 1 : -1);
  return { side: parity ? 'left' : 'right', serverY, receiverY: -serverY };
}
export function inCourt(point, end, doubles = false) {
  const depth = point.x * end;
  const width = doubles ? LAWS.court.doublesHalfWidth : LAWS.court.singlesHalfWidth;
  return depth >= 0 && depth <= LAWS.court.halfLength && Math.abs(point.y) <= width;
}
export function inServiceCourt(point, end, yDirection, feet = false, doubles = false) {
  const { lineWidth, halfLength, singlesHalfWidth, doublesHalfWidth, doublesLongServiceLine, shortServiceLine } = LAWS.court;
  const depth = point.x * end, width = point.y * yDirection;
  const back = doubles ? doublesLongServiceLine : halfLength;
  const sideline = doubles ? doublesHalfWidth : singlesHalfWidth;
  if (!feet) return depth >= shortServiceLine && depth <= back && width >= 0 && width <= sideline;
  return depth > shortServiceLine + lineWidth && depth < back - lineWidth &&
    width > lineWidth && width < sideline - lineWidth;
}

// Each side changes courts only when winning on its own serve. Service gains
// alternate after the game's initial server, so turns and points determine
// each right-court athlete without carrying a mutable position assignment.
export function doublesService(score, firstServer, openingSlots, turns) {
  const game = score.games.length;
  const starter = game ? gameWinner(score.games[game - 1]) : firstServer;
  if (score.winner !== null || !Number.isInteger(turns) || turns < 0 ||
      score.server !== (turns % 2 ? other(starter) : starter)) throw new RangeError('invalid doubles service turn');
  const right = openingSlots[game].map((slot, i) => {
    const gains = i === starter ? Math.floor(turns / 2) : Math.ceil(turns / 2);
    const kept = score.points[i] - gains;
    if (kept < 0) throw new RangeError('invalid doubles service gains');
    return kept % 2 ? slot ^ 1 : slot;
  });
  const parity = score.points[score.server] % 2;
  const lane = serviceLane(score);
  return { ...lane, right, actor: right[score.server] ^ parity, receiver: right[other(score.server)] ^ parity };
}
export function netHeight(y) {
  const { netCenter, netPost, doublesHalfWidth } = LAWS.court;
  return netCenter + (netPost - netCenter) * Math.min(1, Math.abs(y) / doublesHalfWidth);
}
export function judgeService(score, delivery, doubles = false) {
  const { server, ends } = score;
  const receiver = other(server), lane = serviceLane(score);
  if (!delivery.ready && !delivery.attemptedReturn) return { kind: 'let', reason: 'receiver-not-ready' };
  const serverFault = !inServiceCourt(delivery.serverFeet, ends[server], lane.serverY, true, doubles) ||
    !delivery.serverStill || !delivery.noSpin || !delivery.baseFirst || !delivery.forward || !delivery.hit ||
    !delivery.upward || !Number.isFinite(delivery.shuttleTop) || delivery.shuttleTop <= 0 ||
    delivery.shuttleTop >= LAWS.service.maxShuttleTop;
  const receiverFault = !inServiceCourt(delivery.receiverFeet, ends[receiver], lane.receiverY, true, doubles) || !delivery.receiverStill;
  if (serverFault && receiverFault) return { kind: 'let', reason: 'both-service-faulted' };
  if (serverFault) return { kind: 'point', winner: receiver, reason: 'service-fault' };
  if (receiverFault) return { kind: 'point', winner: server, reason: 'receiver-service-fault' };
  return { kind: 'legal' };
}
