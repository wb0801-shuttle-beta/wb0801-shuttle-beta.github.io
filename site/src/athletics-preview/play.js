import { applyFreshIndividual, inspectRankedRegistration, proposeIndividual, readIndividualProject,
  readIndividualResults, readTeamEdition } from '../tournament/individual.js';
import { rankingPublicationAction } from '../tournament/ranking.js';
import { fieldMinimum } from '../world/competition-policy.js';
import { loadReview } from '../tournament/adjudication.js';
import { readConfirmedMatchBoundary } from '../training/settlement.js';
import { matchTaskId } from '../core/transaction-data.js';
import { awaitingMedicalReview } from '../training/medical-match.js';

const token = () => crypto.randomUUID().replaceAll('-', '');
const ranked = entry => ({ type: 'ranked-registration', entry });
const ranking = action => ({ type: 'ranking', action });
const actions = stages => stages.flatMap(stage => stage.rounds.flatMap(round => round.slots));

function envelope(state, command) {
  return { careerId: state.careerId, transactionId: token(), parentRevision: state.revision,
    revision: token(), command };
}

// Do not build a disposable second world for an unwatched action. This is NOT
// an acceptance: the store still replays and checks the exact receipt against
// its authenticated parent, and publishes only after the durable transaction.
export function proposeOperation(state, context, command) {
  const result = proposeIndividual(state, envelope(state, command), context);
  if (result.status !== 'candidate') return result;
  const { request, at, proof } = result.proposal;
  const { transactionId, parentRevision, revision, command: normalized } = request;
  return { status: 'candidate', row: { transactionId, parentRevision, revision, command: normalized, at, proof } };
}

export function makeOperation(state, context, command, { capture = false } = {}) {
  const accepted = applyFreshIndividual(state, envelope(state, command), context, { capture });
  return accepted.status === 'accepted'
    ? { ...accepted, row: accepted.state.receipts.at(-1) } : accepted;
}

export function eligibility(state, application, context) {
  return inspectRankedRegistration(state, application, context);
}

export function entryActions(state, applications, { dry = false, context } = {}) {
  if (!applications?.length) return [];
  const entries = applications.map(application => state.registration.entries.find(row =>
    row.application.projectId === application.projectId && row.application.entrant.id === application.entrant.id));
  const requests = applications.flatMap((application, i) => {
    const entry = entries[i];
    if (!entry || entry.status === 'withdrawn' && !entry.participant) {
      if (dry && eligibility(state, application, context).status !== 'eligible') return [];
      return [ranked({ type: 'apply', application })];
    }
    return [];
  });
  if (requests.length) return requests;
  const pendings = entries.filter(row => ['pending', 'waitlisted'].includes(row?.status));
  return [...pendings.map(entry => ranked({ type: 'select', entryId: entry.id, decision: 'accepted', stageKey: 'main' })),
    ...entries.filter(row => row?.status === 'accepted').map(entry => ranked({ type: 'lock', entryId: entry.id }))];
}

export function weekAction(state) {
  const week = state.clock.absoluteWeek;
  if (!state.rankings.publications.some(row => row.week === week)) return ranking(rankingPublicationAction(state));
  const settled = new Set(state.rankings.settlements.map(row => row.id));
  const project = state.registration.editions.filter(row => row.absoluteWeek === week)
    .flatMap(row => row.projects).find(row => !settled.has(row.id) &&
      ['completed','cancelled','skipped'].includes(readIndividualProject(state, row.id)?.phase));
  if (project) return ranking({ kind: 'settle-project', projectId: project.id });
  const team = state.teamCompetitions?.find(row => row.edition.absoluteWeek === week && !settled.has(row.edition.id) &&
    (row.finish || row.resolution));
  return team ? ranking({ kind: 'settle-team', editionId: team.edition.id }) : { type: 'advance-week' };
}

export function matchBoundary(state, taskId) {
  const match = state.development.career.entities.matches.find(row => matchTaskId(row.id) === taskId);
  if (match?.status !== 'live') return null;
  return readConfirmedMatchBoundary(state.development, match.id).initial;
}

export function readMedical(state, initial) {
  return initial && loadReview(state.development, initial.matchId);
}

function matchAction(state, taskId, { acknowledged = [], managedAthleteIds = [], participants = [], tactic, retire } = {}) {
  if (!taskId) return { kind: 'start', acknowledged, arrangements: { tactics: [0, 1].map(side => ({
    mode: participants[side]?.some(id => managedAthleteIds.includes(id)) ? 'manual' : 'auto',
  })) } };
  if (tactic) return { kind: 'tactic', ...tactic, expectedSeq: matchBoundary(state,taskId).seq };
  // Planning only. The command itself always confirms the precise boundary
  // and cannot cross a medical interval without an authorized decision.
  const match=state.development.career.entities.matches.findLast(row=>matchTaskId(row.id)===taskId);
  const load=match?.status==='live'&&state.development.loads[match.id];
  const medical=load&&awaitingMedicalReview(load,load.checkpoint.state)&&loadReview(state.development,match.id);
  if (medical) {
    const side = medical.mandatorySide ?? retire;
    if (medical.mustRetire || side === 0 || side === 1) return { kind: 'ruling', ruling: {
      kind: 'retirement-in-match', reason: 'medical-retirement', officialId: 'medical-check-v1', side: side ?? null } };
    return { kind: 'ruling', ruling: { kind: 'medical-continued', reason: 'medical-cleared', officialId: 'medical-check-v1', side: null } };
  }
  return { kind: 'advance', stop: 'interval' };
}

export function projectAction(state, projectId, options = {}) {
  const result = readIndividualResults(state, projectId);
  if (result) {
    if (result.status !== 'open') return null;
    const slot = actions(result.stages).find(row => ['ready','live'].includes(row.status) && (!options.slotKey || options.slotKey === row.key));
    if (slot) return { type: 'match', projectId, drawId: result.id, slotKey: slot.key,
      action: matchAction(state, slot.taskId, { ...options, participants: slot.participantIds.map(id =>
        result.paths.find(row => row.participant.id === id).participant.athleteIds) }) };
    return result.stages[0].kind === 'group' && !result.groupConfirmation ? { type: 'confirm-groups', projectId } : null;
  }
  const project = readIndividualProject(state, projectId);
  if (project?.phase !== 'unpublished') return null;
  const pinned=state.registration.editions.find(row=>row.id===project.editionId)?.projects.find(p=>p.id===projectId);
  if (project.lockedEntries >= fieldMinimum(pinned)) return { type: 'publish-draw', projectId };
  return options.resolve ? { type: 'resolve-project', projectId, resolution: 'skipped',
    reason: project.lockedEntries ? 'insufficient-entrants' : 'no-entrants' } : null;
}

export function teamAction(state, editionId, context, options = {}) {
  const record = readTeamEdition(state, editionId);
  if (!record || record.finish || record.resolution) return null;
  const team = action => ({ type: 'team', editionId, action });
  if (record.phase === 'unpublished') return team({ kind: 'publish' });
  const slot = actions(record.stages).find(row => ['lineup','locked'].includes(row.status));
  if (!slot) return record.stages[0].kind === 'group' && !record.groupConfirmation ? team({ kind: 'confirm-groups' }) : null;
  const tieKey = slot.key;
  if (!slot.tie?.lockedAt) {
    const side = [0, 1].find(index => !slot.tie?.lineups[index]);
    const approved = context.teamAuthorizations.find(row => row.editionId === editionId && row.tieKey === tieKey &&
      row.teamId === slot.participantIds[side] && row.kind === 'submit-lineup');
    return side === undefined ? team({ kind: 'lock-lineup', tieKey }) :
      team({ kind: 'submit-lineup', tieKey, side, lineup: approved.lineup });
  }
  const child = slot.tie.children.find(row => !['decided','not-held'].includes(row.status));
  if (!child) return team({ kind: 'confirm-tie', tieKey });
  const index = child.index;
  return team({ kind: 'child', tieKey, index, action: matchAction(state, child.result?.task.id, {
    ...options, participants: slot.tie.lineups.map(row => row.lineup[index]),
  }) });
}
