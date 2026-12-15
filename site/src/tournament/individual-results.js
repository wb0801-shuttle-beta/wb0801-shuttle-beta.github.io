const noParticipant = Object.freeze({ person: null, pending: false });

function sourceOf(input, slots, confirmation) {
  if (input.kind === 'entrant') return { person: input.id, pending: false };
  if (input.kind === 'bye' || input.kind === 'vacancy') return noParticipant;
  if (input.kind === 'group-rank') return { person: confirmation?.tables.find(table => table.groupKey === input.groupKey)
    ?.rows.find(row => row.position === input.rank)?.participantId ?? null, pending: !confirmation };
  const prior = slots.get(input.key);
  if (!prior) throw new RangeError('invalid advancement source');
  if (input.kind === 'loser') {
    // A vacancy, withdrawal, no-show or retired athlete is not an available opponent.
    const lost = prior.outcome?.kind === 'completed' && prior.outcome.playedScore && prior.winner;
    return { person: lost ? prior.participantIds.find(id => id !== prior.winner) ?? null : null,
      pending: !prior.decided };
  }
  return { person: prior.winner, pending: !prior.decided };
}

function walkDraw(record, confirm) {
  const { plan, matches } = record;
  const index = new Map();
  const unavailable = new Set(record.unavailable);
  const paths = new Map(plan.participants.map(participant => [participant.id, { participant, encounters: [], eliminated: false } ]));
  const stages = plan.stages.map(stage => ({ ...stage, rounds: stage.rounds.map(round => ({ ...round, slots: round.slots.map(slot => {
    const sides = slot.inputs.map(input => sourceOf(input, index, record.groupConfirmation));
    const participantIds = sides.map(side => side.person);
    const known = participantIds.filter(Boolean);
    const played = matches[slot.key];
    const previous = record.advancements[slot.key];
    let status, winner = null, decided = false;
    if (played) {
      status = played.status;
      decided = played.decided;
      winner = played.decided ? (stage.kind === 'group' ? played.outcome?.winnerParticipantId : played.outcome?.advancerParticipantId) ?? null : null;
    } else if (previous) {
      status = previous.kind;
      winner = previous.advancerParticipantId;
      decided = true;
    } else if (record.resolution) status = 'project-cancelled';
    else if (sides.some(side => side.pending)) status = 'pending';
    else if (known.length === 2) status = 'ready';
    else if (confirm) {
      winner = known.find(id => !unavailable.has(id)) ?? null;
      status = winner === null ? 'vacant' : slot.inputs.some(input => input.kind === 'bye') ? 'bye' : 'vacancy-advance';
      confirm({ slotKey: slot.key, kind: status, participantIds, advancerParticipantId: winner });
      decided = true;
    } else {
      // A projection can display a pending structural decision. Only an
      // accepted transaction may turn an empty side into an advancement.
      status = 'awaiting-confirmation';
    }
    const view = { ...slot, drawId: plan.id, stageKey: stage.key, round: round.number, participantIds, status, winner, decided,
      taskId: played?.task?.id ?? null, outcome: played?.outcome ?? null };
    index.set(slot.key, view);
    if (decided && known.length) for (const participantId of known) {
      const path = paths.get(participantId);
      path.encounters.push({ slotKey: slot.key, stageKey: stage.key, round: round.number, kind: status,
        opponentId: known.find(id => id !== participantId) ?? null, playedScore: view.outcome?.playedScore ?? null,
        advance: stage.kind !== 'group' && winner === participantId });
      if (stage.kind !== 'group' && winner !== participantId) path.eliminated = true;
    }
    return view;
  }) })) }));
  return { index, paths, stages };
}

export function confirmDrawProgress(record, at) {
  if (record.finish || record.resolution) return { record, decisions: [], finish: null };
  const decisions = [];
  const { index } = walkDraw(record, decision => decisions.push({ ...decision, at }));
  const final = index.get(record.plan.stages.at(-1).terminal);
  const finish = final?.decided && [...index.values()].every(slot => slot.decided)
    ? { at, champion: final.winner, kind: final.winner ? 'champion' : 'no-valid-result',
      rankingDisposition: 'awaiting-event-rules' } : null;
  if (!decisions.length && !finish) return { record, decisions, finish };
  return { record: { ...record, advancements: { ...record.advancements,
    ...Object.fromEntries(decisions.map(row => [row.slotKey, row])) }, finish }, decisions, finish };
}

export function projectDraw(record) {
  const { plan } = record;
  const { index, paths, stages } = walkDraw(record);
  const champion = record.finish?.champion ?? null;
  const qualified = record.groupConfirmation && new Set(plan.stages.at(-1).rounds[0].slots.flatMap(slot => slot.inputs.flatMap(input => {
    if (input.kind !== 'group-rank') return [];
    const id = sourceOf(input, index, record.groupConfirmation).person;
    return id ? [id] : [];
  })));
  const results = [...paths.values()].map(path => {
    const last = path.encounters.at(-1);
    const bronze = index.get('medals-bronze');
    const contestsBronze = bronze && !bronze.decided && bronze.participantIds.includes(path.participant.id);
    const eliminated = (path.eliminated && !contestsBronze) || Boolean(qualified && !qualified.has(path.participant.id));
    return { ...path, eliminated, athletes: record.roster[path.participant.id],
      finalRound: last ? { stageKey: last.stageKey, round: last.round } : null,
      disposition: path.participant.id === champion ? 'champion' : eliminated ? 'eliminated' : 'entered' };
  });
  return { id: plan.id, version: plan.version, editionId: plan.editionId, projectId: plan.projectId, category: plan.category,
    rulesProfileId: plan.rulesProfileId, absoluteWeek: plan.absoluteWeek,
    status: record.resolution?.resolution ?? (record.finish ? 'complete' : 'open'),
    champion, stages, paths: results, index, ...(plan.stages[0].kind === 'group' ? { groupConfirmation: record.groupConfirmation ?? null } : {}) };
}
