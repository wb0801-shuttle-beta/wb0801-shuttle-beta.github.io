export const createSinglesStatistics = options => createMatchStatistics(false, options);
export const createDoublesStatistics = options => createMatchStatistics(true, options);

function createMatchStatistics(doubles, { keepSequenceRefs = true } = {}) {
  const points = [0, 0], games = [], rallyLengths = [], distanceM = doubles ? [0,0,0,0] : [0,0], lets = [];
  const pointClasses = { winner: 0, forced: 0, unforced: 0 };
  const shotTypes = {}, faults = {}, sources = new Map();
  let pairIds, entryIds, category;
  function evidence(id) {
    if (!sources.has(id)) sources.set(id, { athleteId: id, strokeSeqs: [], usage: {}, flightSeqs: [], movementM: 0,
      ...(doubles ? { strokes: 0, shots: {}, highContacts: 0, lowContacts: 0, responsibilities: {},
        assigned: 0, saves: 0, interceptions: 0 } : {}) });
    return sources.get(id);
  }
  let strokes = 0, liveFlightMs = 0, matchTimeMs = 0, winner = null;
  function observe(event) {
    matchTimeMs = event.timeMs;
    if (doubles && pairIds === undefined) ({ pairIds, entryIds, category } = event);
    if (event.kind === 'stroke') {
      strokes++;
      const { kind, usedAttributes } = event.shot;
      shotTypes[kind] = (shotTypes[kind] ?? 0) + 1;
      const player = evidence(event.athleteId);
      if (keepSequenceRefs) player.strokeSeqs.push(event.seq);
      for (const key of usedAttributes) player.usage[key] = (player.usage[key] ?? 0) + 1;
      if (doubles) {
        player.strokes++;
        player.shots[kind] = (player.shots[kind] ?? 0) + 1;
        player.lowContacts += Number(event.shot.from.h < .72);
        player.highContacts += Number(event.shot.from.h > 1.9);
      }
    } else if (event.kind === 'flight-end') {
      liveFlightMs += event.elapsedMs;
      for (let i = 0; i < event.players.length; i++) {
        distanceM[i] += event.distanceM[i];
        const player = evidence(event.players[i].id);
        if (keepSequenceRefs) player.flightSeqs.push(event.seq);
        player.movementM += event.distanceM[i];
      }
      if (doubles) {
        for (const {id,role} of event.rolesByAthlete) {
          const row = evidence(id).responsibilities;
          row[role] = (row[role] ?? 0) + 1;
        }
        const assigned = event.players[event.responsibility.primary]?.id;
        if (assigned) evidence(assigned).assigned++;
        if (event.receiverId) {
          const player = evidence(event.receiverId);
          player.saves += Number(event.responsibility.mode === 'emergency-cover' || event.reception.contactMode === 'rescue');
          player.interceptions += Number(event.reception.contactMode === 'intercept');
        }
      }
    } else if (event.kind === 'point') {
      points[event.winner]++;
      pointClasses[event.classification]++;
      if (event.classification !== 'winner') faults[event.reason] = (faults[event.reason] ?? 0) + 1;
      rallyLengths.push(event.strokes);
    } else if (event.kind === 'let') {
      lets.push({ seq: event.seq, reason: event.reason, strokes: event.strokes });
    } else if (event.kind === 'game-end') games.push(event.finalPoints);
    else if (event.kind === 'match-end') winner = event.winner;
  }
  return {
    accept(events) { events.forEach(observe); },
    result() { return { points, games, rallyLengths, pointClasses, faults, lets, shotTypes, strokes, distanceM, liveFlightMs,
      usageSources: [...sources.values()], matchTimeMs, winner, ...(doubles ? { category,
        pairs: pairIds?.map((pairId,i) => ({ pairId, entryId: entryIds[i], points: points[i],
          won: winner === null ? null : winner === i })) ?? [] } : {}) }; },
  };
}

export function summarizeSingles(events) {
  const stats = createSinglesStatistics();
  stats.accept(events);
  return stats.result();
}
