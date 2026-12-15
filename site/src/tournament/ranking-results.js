import { isPairCategory } from '../core/identity.js';
import { seasonTwo } from '../world/competition-policy.js';
import { projectDraw } from './individual-results.js';
import { pointsFor, WORLD_RULE, worldEventRule, RANKING_WINDOW } from './ranking-rules.js';
import { byId, teamPointAward } from './ranking-math.js';

const stamp = (state, predicate) => state.receipts.findLast(predicate);
const governing = (edition, context) => {
  const matches = (context.rankingSanctions ?? []).filter(row => row.editionId === edition.id);
  return matches.length === 1 ? matches[0] : null;
};

function hostedField(state, edition, project, rule) {
  if (rule.firstDrawException) return true;
  const first = state.draws.find(row => row.plan.projectId === project.id);
  if (!first || (edition.projects.length !== 5 && !rule.formatExceptionSourceId)) return false;
  const stage = first.plan.stages[0].kind === 'group' ? first.plan.stages[0] : first.plan.stages.at(-1);
  const roster = first.plan.participants.filter(row => row.stageKey === stage.key);
  const associations = new Map(state.development.career.entities.associations.map(row => [row.id, row.code]));
  const published = stamp(state, row => row.command.type === 'publish-draw' && row.command.projectId === project.id);
  const evidence = published?.proof.result ?? published?.proof;
  const memberships = new Map((evidence?.membershipEvidence ?? []).map(row => [row.participantId, row.memberIds]));
  const codes = new Set(roster.flatMap(row => memberships.get(row.id) ??
    (row.representative?.kind === 'association' ? [row.representative.id] : [])).map(id => associations.get(id)).filter(Boolean));
  const qualifyingSeats = stage.kind === 'knockout' ? stage.rounds[0].slots.flatMap(slot => slot.inputs)
    .filter(input => input.kind === 'qualifier').length : 0;
  return roster.length + qualifyingSeats >= (rule.kind === 'grade-4' ? 12 : 8) &&
    (rule.kind === 'grade-4' ? codes.size >= 6 : [...codes].some(code => code !== edition.venue.associationCode));
}

const played = slot => Boolean(slot.outcome?.playedScore);
const completedWin = (slot, id) => ['completed', 'retirement-in-match'].includes(slot.outcome?.kind) && played(slot) && slot.winner === id;
const matchFor = (slot, id) => played(slot) || slot.winner === id && ['withdrawal-before-start', 'no-show'].includes(slot.outcome?.kind);
const mainLossPlace = (stage, round) => 1 + 2 ** (stage.rounds.length - round);

function participantResult(view, draw, participant, sanction) {
  const id = participant.id;
  const slots = [...view.index.values()].filter(slot => slot.participantIds.includes(id) && slot.decided);
  const confirmed = slots.filter(slot => matchFor(slot, id));
  const main = view.stages.at(-1);
  const progress = slots.filter(slot => slot.stageKey === main.key);
  const last = progress.at(-1);
  const groupStage = view.stages.find(stage => stage.kind === 'group');
  const group = draw.groupConfirmation?.tables.find(table => table.rows.some(row => row.participantId === id));
  const standing = group?.rows.find(row => row.participantId === id);
  const confirmedGroup = standing?.position && group.used.some(key => view.index.get(key)?.participantIds.includes(id));
  const basic = { participantId: id, entrantId: participant.entrant.id, kind: participant.entrant.kind, athleteIds: participant.athleteIds,
    representative: participant.representative ?? null, roster: draw.roster[id] ?? [],
    validSportingResult: Boolean(confirmed.length || confirmedGroup),
    matchEvidence: slots.flatMap(slot => slot.taskId ? [{ taskId: slot.taskId, slotKey: slot.key, opponentId: slot.participantIds.find(other => other !== id),
      kind: slot.outcome.kind, winnerId: slot.winner, playedScore: slot.outcome.playedScore ?? null,
      lastOfficialRuling: slot.outcome.lastOfficialRuling ?? null }] : []),
    winTaskIds: slots.filter(slot => completedWin(slot, id)).map(slot => slot.taskId),
    structuralSlots: slots.filter(slot => !slot.taskId).map(slot => ({ key: slot.key, kind: slot.status })) };
  if (!draw.finish?.champion || group && !standing?.position || !confirmed.length && !confirmedGroup) {
    return { ...basic, placement: null, detail: 'no-valid-result', title: null };
  }
  if (view.champion === id) return { ...basic, placement: 1, detail: 'winner', title: 'champion' };
  if (main.key === 'medals' && last && last.key !== main.terminal) {
    // Structural advances alone do not create a bronze-medal result.
    if (last.key === 'medals-bronze' && last.winner === id && last.outcome?.winnerParticipantId === id)
      return { ...basic, placement: 3, detail: 'bronze', title: 'bronze' };
    return { ...basic, placement: 4, detail: 'semifinalist', title: null };
  }
  if (last) {
    const earlyBye = progress.length === 2 && ['bye', 'vacancy-advance'].includes(progress[0].status) && last.round === 2 &&
      !progress.some(slot => slot.winner === id && slot.taskId);
    const placement = mainLossPlace(main, last.round);
    const pointsPlacement = mainLossPlace(main, earlyBye ? 1 : last.round);
    return { ...basic, placement, pointsPlacement, detail: earlyBye ? 'opening-bye-loss' : 'knockout', title: placement === 2 &&
      Boolean(last.outcome?.winnerParticipantId) ? 'runner-up' : null };
  }
  if (confirmedGroup && groupStage) {
    const quota = groupStage.advance / groupStage.groups.length;
    const offset = standing.position - quota;
    const placement = offset > 0 ? 1 + main.drawSize * 2 ** (offset - 1) : null;
    // M5.3 §6.3–6.5 uses equivalent knockout *points bands*. They are not
    // Olympic finishing positions. Count higher placed athletes, not future
    // draw depth. An absent/void pool entrant has no official placing.
    if (main.key === 'medals' && offset > 0) {
      const ahead = draw.groupConfirmation.tables.reduce((n,table) =>
        n + table.rows.filter(row => row.position > 0 && row.position < standing.position).length, 0);
      return { ...basic, placement: ahead + 1, pointsPlacement: placement, detail: 'group-finish', title: null };
    }
    const finals = sanction?.editionId === view.editionId && sanction.approvedTable === 'world-tour-finals';
    return { ...basic, placement, detail: finals && standing.position === 3 ? 'group-third' :
      finals && standing.position === 4 ? 'group-fourth' : 'group-finish', title: null };
  }
  const qualifier = confirmed.at(-1);
  const qualifyingPlace = sanction?.qualifyingPlacements?.sourceId && sanction.qualifyingPlacements.byRound?.[qualifier?.round];
  const placement = Number.isInteger(qualifyingPlace) && qualifyingPlace > main.drawSize && qualifyingPlace <= 1024 ? qualifyingPlace : null;
  return { ...basic, placement, detail: placement === null ? 'qualifying-unverified' : 'qualifying-finish', title: null };
}

const sourceOf = (receipt, at) => ({ transactionId: receipt.transactionId, revision: receipt.revision, at });
function credit(entry, edition, projectId, rule, points, source, eventType) {
  return { id: `world-points:${projectId}:${entry.entrantId}`, editionId: edition.id, projectId, category: entry.category,
    entrantId: entry.entrantId, athleteIds: entry.athleteIds, family: rule.family, kind: rule.kind, table: rule.table,
    points, week: edition.absoluteWeek, expiresAfterWeek: edition.absoluteWeek + RANKING_WINDOW - 1, ruleId: WORLD_RULE,
    sourceId: rule.sourceId, source, tourSeason: rule.tourSeason ?? null, eventType };
}

export function individualSettlement(state, projectId, context) {
  const edition = state.registration.editions.find(row => row.projects.some(project => project.id === projectId));
  const project = edition?.projects.find(row => row.id === projectId);
  if (!edition || edition.kind !== 'individual') return null;
  const draw = state.draws.findLast(row => row.plan.projectId === projectId);
  const resolution = state.projectResolutions.find(row => row.projectId === projectId);
  const finish = draw?.finish;
  if (!finish && !resolution) return null;
  const at = finish?.at ?? resolution.at;
  const receipt = stamp(state, row => finish ? row.proof.lifecycle?.some(change => change.drawId === draw.plan.id && change.finish) :
    row.transactionId && row.at.absoluteWeek === at.absoluteWeek && row.at.order === at.order);
  if (!receipt) throw new RangeError('missing tournament completion receipt');
  const source = sourceOf(receipt, at);
  const sanction = governing(edition, context);
  const rule = edition.scope === state.rankings.scope ? worldEventRule(edition, sanction) : null;
  const admitted = Boolean(rule && !resolution && finish?.champion && hostedField(state, edition, project, rule));
  const view = draw && projectDraw(draw);
  const results = view?.paths.map(path => participantResult(view, draw, path.participant, sanction && {
    ...sanction, approvedTable: rule?.table,
  })) ?? [];
  const category = project.category;
  const cutoff = state.rankings.publications.find(pub => pub.week === edition.eligibility.rankingDateWeek);
  const credits = admitted ? results.map(entry => {
    let points = pointsFor(rule.table, entry.pointsPlacement ?? entry.placement, entry.detail);
    if (points !== null && sanction.wildcards?.includes(entry.participantId) && !entry.winTaskIds.length) points = 0;
    if (rule.kind === 'grade-4') {
      if (!cutoff) points = null;
      const position = cutoff?.lists[category].find(row => row.entrantId === entry.entrantId)?.position ?? Infinity;
      if (position <= (isPairCategory(category) ? 200 : 250)) points = null;
    }
    return credit({ ...entry, category }, edition, projectId, rule, points, source, entry.detail);
  }) : [];
  return { id: projectId, kind: 'individual', editionId: edition.id, category, at, scope: edition.scope, source,
    disposition: resolution?.resolution ?? finish.kind, sanction: rule, admitted,
    editionMarker: admitted ? { editionId: edition.id, category, family: rule.family, week: edition.absoluteWeek } : null,
    results, credits };
}

export function teamSettlement(state, editionId, context, estimateAt) {
  const event = state.teamCompetitions?.find(row => row.edition.id === editionId);
  if (!event?.finish && !event?.resolution) return null;
  const { edition } = event;
  const at = event.finish?.at ?? event.resolution.at;
  const receipt = stamp(state, row => row.command.editionId === editionId && row.at.absoluteWeek === at.absoluteWeek && row.at.order === at.order);
  if (!receipt) throw new RangeError('missing team completion receipt');
  const source = sourceOf(receipt, at);
  const rule = edition.scope === state.rankings.scope ? worldEventRule(edition, governing(edition, context)) : null;
  const cutoff = state.rankings.publications.find(pub => pub.week === edition.absoluteWeek - 1);
  const terminal = event.stages.at(-1)?.terminal;
  const final = terminal && event.ties[terminal];
  const names = event.finish?.champion ? [event.finish.champion,
    final?.outcome?.kind === 'confirmed' ? final.teamIds.find(id => id !== event.finish.champion) : null] : [];
  const titles = names.flatMap((id, index) => {
    const team = event.entrants.find(row => row.id === id);
    if(!team)return [];
    // Eligible reserves are not automatic medal winners.
    const athleteIds=seasonTwo(context.circuit)&&edition.kind==='national-team'?
      [...new Set(Object.values(event.ties).flatMap(tie=>tie.children.flatMap(child=>
        child.result?.outcome?.playedScore?child.result.task.entries.find(row=>
          row.representative.id===team.representative.id)?.athleteIds??[]:[])))]:team.athleteIds;
    return [{ participantId: id, entrantId: team.representative.id, athleteIds,
      title: index ? 'runner-up' : 'champion', placement: index + 1, representative: team.representative }];
  });
  const matches = Object.values(event.ties).filter(tie => tie.outcome).flatMap(tie =>
    tie.children.flatMap(child => child.result?.outcome?.playedScore ? [{ tieKey: tie.key, tieKind: tie.outcome.kind,
      task: child.result.task, outcome: child.result.outcome }] : []));
  const eligible = Boolean(rule && !event.resolution && cutoff);
  const scores = new Map();
  if (eligible) for (const { task, outcome, tieKind } of matches) {
    if (tieKind === 'result-voided' || !['completed', 'retirement-in-match'].includes(outcome.kind)) continue;
    const estimates = task.entries.map(entry => estimateAt(cutoff, task.category, entry.entrant.id, entry.athleteIds));
    for (const [side, entry] of task.entries.entries()) {
      const value = teamPointAward(estimates[side], estimates[1 - side], outcome.winnerParticipantId === entry.id);
      const key = task.category + '|' + entry.entrant.id;
      const prior = scores.get(key);
      if (prior && (prior.points > value || prior.points === value && byId(prior.taskId, task.id) < 0)) continue;
      scores.set(key, { ...credit({ category: task.category, entrantId: entry.entrant.id, athleteIds: entry.athleteIds },
        edition, task.projectId, rule, value, source, 'team-individual-match'), taskId: task.id, cutoffId: cutoff.id, estimates });
    }
  }
  return { id: editionId, kind: 'team', editionId, at, scope: edition.scope, source,
    disposition: event.resolution?.status ?? event.finish.kind, sanction: rule, admitted: eligible, editionMarker: null,
    champion: event.finish?.champion ?? null, titles, matches: matches.map(({ task, outcome, tieKey, tieKind }) =>
      ({ taskId: task.id, tieKey, tieKind, category: task.category, outcomeKind: outcome.kind,
        participants: task.entries.map(entry => ({ participantId: entry.id, entrantId: entry.entrant.id, athleteIds: entry.athleteIds })),
        winnerParticipantId: outcome.winnerParticipantId, playedScore: outcome.playedScore, lastOfficialRuling: outcome.lastOfficialRuling ?? null })),
    credits: [...scores.values()].sort((a, b) => byId(a.id, b.id)) };
}
