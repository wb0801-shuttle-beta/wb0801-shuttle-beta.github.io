import { createPairId, isCareerId, isPairCategory, isToken, readEntitySerial } from '../core/identity.js';
import { deriveTaskStream } from '../core/random.js';
import { athleteFitsCategory } from '../core/roster.js';
import { isAbsoluteWeek, isClock, isContractWeek, proposeCommit } from '../core/time.js';
import { exact } from '../core/transaction-data.js';
import { checkTransactionRevision, validTransactionEnvelope } from '../core/transaction-revision.js';
import { readInjuryRestrictions } from '../training/injury.js';
import { findTournamentProject } from './calendar.js';
import { admissionCredential, hasRankingAuthority } from './ranking.js';

const LEGACY_VERSION = 'm51-registration-v1';
export const REGISTRATION_VERSION = 'm51-registration-v2';
const routes = ['main-or-qualifying', 'main-only'];
const decisions = ['accepted', 'waitlisted', 'rejected'];
const pending = ['pending', 'waitlisted', 'accepted'];
const entryFields = ['projectId', 'entrant', 'submitter', 'preferredRoute', 'injuryAcknowledgements'];
const matchFields = ['projectId', 'stageKey', 'slotKey', 'participantIds'];
const sides = value => Array.isArray(value) && value.length === 2 && value[0] !== value[1];
const key = value => typeof value === 'string' && /^[a-z0-9][a-z0-9:._/-]{0,159}$/i.test(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fail = code => ({ status: 'rejected', code });
const active = entry => pending.includes(entry.status) || entry.status === 'locked';
const reference = (ref, kinds) => exact(ref, ['kind', 'id']) && kinds.includes(ref.kind) && key(ref.id);
const oldProposalFields = ['request', 'logicalKey', 'at'];
const proposalFields = [...oldProposalFields, 'edition', 'withdrawalSourceId'];

export function createRegistrationLedger(career, worldId) {
  if (!isCareerId(career?.careerId) || !isToken(career.revision) || !isClock(career.clock) || !key(worldId) ||
      career.settlement?.seedContext?.worldSnapshotId !== worldId) throw new TypeError('invalid tournament ledger provenance');
  return { version: REGISTRATION_VERSION, careerId: career.careerId, worldId, revision: career.revision,
    clock: { ...career.clock }, entries: [], receipts: [], editions: [], slots: [] };
}

function pinnedProject(state, projectId) {
  const edition = state.editions?.find(row => row.projects.some(project => project.id === projectId));
  return edition ? { edition, project: edition.projects.find(row => row.id === projectId) } : null;
}

function resolveProject(state, projectId, templates) {
  const pinned = pinnedProject(state, projectId);
  if (pinned) return pinned;
  const current = findTournamentProject(projectId, templates);
  // A later catalogue may add a category to the same published edition. It
  // can only take effect in editions which have not already opened a ledger.
  return current && !state.editions?.some(edition => edition.id === current.edition.id) ? current : null;
}

function cleanApplication(input) {
  if (!exact(input, entryFields) || !key(input.projectId) || !reference(input.entrant, ['athlete', 'pair']) ||
      (input.submitter !== null && !reference(input.submitter, ['club', 'association'])) ||
      !routes.includes(input.preferredRoute) || !Array.isArray(input.injuryAcknowledgements) ||
      !input.injuryAcknowledgements.every(key) || new Set(input.injuryAcknowledgements).size !== input.injuryAcknowledgements.length) return null;
  const copyRef = ({ kind, id }) => ({ kind, id });
  return { projectId: input.projectId, entrant: copyRef(input.entrant), submitter: input.submitter && copyRef(input.submitter),
    preferredRoute: input.preferredRoute, injuryAcknowledgements: input.injuryAcknowledgements.slice().sort() };
}

function representationFor(career, evidence, athlete, week) {
  const qualified = evidence.filter(row => row.athleteId === athlete.id && isAbsoluteWeek(row.validFrom) && row.validFrom <= week &&
    (row.validUntil === null || (isAbsoluteWeek(row.validUntil) && row.validUntil > week)));
  if (qualified.length !== 1) return null;
  const proof = qualified[0];
  const association = career.entities.associations.find(row => row.id === proof.associationId);
  if (!association || !key(proof.sourceId) || !/^[A-Z]{3}$/.test(proof.nationality) ||
      !['asia', 'europe', 'africa', 'oceania', 'pan-america'].includes(proof.confederation)) return null;
  return { ...proof, associationCode: association.code };
}

function memberIds(career, category, entrant) {
  if (!isPairCategory(category)) return entrant.kind === 'athlete' ? [entrant.id] : [];
  const pair = career.entities.pairs.find(row => row.id === entrant.id);
  if (entrant.kind !== 'pair' || pair?.category !== category || pair?.status !== 'active' || !sides(pair.athleteIds)) return [];
  try {
    return createPairId(career.careerId, category, ...pair.athleteIds) === pair.id ? pair.athleteIds.slice().sort() : [];
  } catch { return []; }
}

function canRepresentClub(career, submitter, project, application, athletes, editionWeek) {
  if (submitter?.kind !== 'club' || !career.entities.clubs.some(row => row.id === submitter.id) ||
      !(career.roster ?? []).some(row => row.clubId === submitter.id && row.category === project.category &&
        row.member.kind === application.entrant.kind && row.member.id === application.entrant.id)) return false;
  return athletes.every(athlete => (career.opening?.athleteId === athlete.id && career.opening.clubId === submitter.id) ||
    career.entities.contracts.some(row => row.athleteId === athlete.id && row.clubId === submitter.id &&
      row.role === 'athlete' && row.status === 'active' && isContractWeek(editionWeek, row.startsAtWeek, row.endsAtWeek)));
}

function rankingFor(context, target, application, athleteIds) {
  if (target.edition.eligibility.ranking === 'none') return null;
  const { project, edition } = target;
  if (hasRankingAuthority(context.rankingAuthority)) return admissionCredential(context.rankingAuthority, edition, project, application.entrant, athleteIds);
  if (edition.scope !== 'sandbox') return null;
  const rows = (context.rankings ?? []).filter(row => row.category === project.category && row.entrantId === application.entrant.id &&
    isAbsoluteWeek(row.asOfWeek) && row.asOfWeek <= context.career.clock.absoluteWeek &&
    (edition.eligibility.rankingDateWeek == null || row.asOfWeek === edition.eligibility.rankingDateWeek) &&
    key(row.sourceId) && ['actual', 'notional', 'adjusted'].includes(row.kind) &&
    (application.entrant.kind === 'pair' || row.kind === 'actual') && Number.isSafeInteger(row.position) && row.position > 0);
  return Object.fromEntries(['actual', 'notional', 'adjusted'].map(kind => {
    const matching = rows.filter(row => row.kind === kind).sort((a, b) => b.asOfWeek - a.asOfWeek);
    if (!matching.length || (matching.length > 1 && matching[0].asOfWeek === matching[1].asOfWeek)) return [kind, null];
    const { position, asOfWeek, sourceId } = matching[0];
    return [kind, { position, asOfWeek, sourceId }];
  }));
}

const priority = row => Math.min(...['actual', 'adjusted', 'notional'].map(kind => row?.[kind]?.position ?? Infinity));
const admissionPoints = row => Math.max(0, ...['actual', 'adjusted', 'notional', 'protected'].map(kind => row?.[kind]?.points ?? 0));

function placementConflicts(state, target, application, athleteIds, context, ignoreEntryId, finalize) {
  const conflicts = [];
  for (const entry of state.entries) {
    // Historical entrants do not compete for this week's court. Project
    // identity still takes precedence, even on a mismatched source week.
    if (entry.absoluteWeek !== target.edition.absoluteWeek && entry.application?.projectId !== application.projectId) continue;
    if (entry.id === ignoreEntryId || !active(entry) || !entry.athleteIds.some(id => athleteIds.includes(id))) continue;
    if (entry.application.projectId === application.projectId) {
      conflicts.push({ code: entry.application.entrant.id === application.entrant.id ? 'duplicate-entry' : 'same-project-other-partner',
        entryId: entry.id, blocks: true });
    } else if (entry.absoluteWeek === target.edition.absoluteWeek) {
      const differentVenue = entry.venueKey !== target.edition.venue.key;
      const code = differentVenue ? 'same-week-separate-venues' : entry.category === target.project.category ?
        'same-week-same-project' : entry.editionId === target.edition.id ? 'cross-project' : 'same-week-parallel';
      const blocks = finalize && entry.status === 'locked' && (differentVenue || entry.category === target.project.category);
      conflicts.push({ code, entryId: entry.id, blocks });
      const other = resolveProject(state, entry.application.projectId, context.templates)?.edition;
      if (other?.eligibility.bwfRankingEvent && target.edition.eligibility.bwfRankingEvent && other.id !== target.edition.id) {
        const excepted = (context.registrationExceptions ?? []).some(row => row.entryId === entry.id &&
          row.projectId === target.project.id && key(row.sourceId));
        if (!excepted) conflicts.push({ code: 'bwf-same-week-restriction', entryId: entry.id, blocks: true });
      }
    }
  }
  return conflicts;
}

export function inspectEligibility(state, input, context, { ignoreEntryId, finalize = false } = {}) {
  const application = cleanApplication(input);
  const target = application && state && resolveProject(state, application.projectId, context?.templates);
  const career = context?.career;
  if (!target || !career || state?.careerId !== career.careerId || !isClock(career.clock) ||
      career.settlement?.seedContext?.worldSnapshotId !== state.worldId) {
    return { status: 'ineligible', blockers: [target ? 'career-provenance' : 'unknown-application'], warnings: [] };
  }
  const { project, edition } = target;
  const week = career.clock.absoluteWeek;
  const athleteIds = memberIds(career, project.category, application.entrant);
  const athletes = athleteIds.map(id => career.entities.athletes.find(row => row.id === id));
  const blockers = [], warnings = [], needsConfirmation = [];
  const health = [];
  const proposedId = entryIdFor(career.careerId, application);
  const previous = state.entries.find(row => row.id === proposedId);
  if (previous?.status === 'withdrawn' && previous.participant) blockers.push('locked-reentry-policy-required');
  if (athleteIds.length !== (isPairCategory(project.category) ? 2 : 1) ||
      athleteIds.some(id => readEntitySerial(career.careerId, 'athlete', id) === null) ||
      athletes.some(row => row?.status !== 'active' || !['male', 'female'].includes(row.sex) || !athleteFitsCategory(row, project.category)) ||
      (project.category === 'XD' && new Set(athletes.map(row => row?.sex)).size !== 2)) blockers.push('invalid-project-membership');
  if (finalize ? week > edition.absoluteWeek : (week < edition.entryOpenWeek || week > edition.entryCloseWeek)) blockers.push('entry-window-closed');
  if (application.injuryAcknowledgements.some(id => !athleteIds.includes(id))) blockers.push('unrelated-injury-acknowledgement');
  for (const athleteId of athleteIds) {
    const row = context.health?.[athleteId];
    const currentAcute = row?.lastAppliedWeek === week && row.active?.occurredWeek === week && row.active.source?.phase === 'in-match';
    if (!row || row.athleteId !== athleteId || (row.firstWeek ?? 1) > week || ((row.lastAppliedWeek ?? 0) >= week && !currentAcute)) {
      blockers.push('missing-health-evidence');
      continue;
    }
    try {
      const restrictions = readInjuryRestrictions(row, { acknowledged: application.injuryAcknowledgements.includes(athleteId) });
      health.push({ athleteId, ...restrictions.match, severity: restrictions.severity, region: restrictions.region });
      if (restrictions.match.status === 'blocked') blockers.push('injury-blocked');
      if (restrictions.match.status === 'confirmation-required') needsConfirmation.push(athleteId);
      if (restrictions.match.reason) warnings.push('current-injury');
    } catch { blockers.push('invalid-health-evidence'); }
  }

  const proofs = athletes.map(athlete => athlete && representationFor(career, context.representations ?? [], athlete, edition.absoluteWeek));
  const submitter = application.submitter;
  const rules = edition.eligibility;
  const representation = rules.representation;
  if (representation === 'club-lineup') {
    if (athletes.some(row => !row) || !canRepresentClub(career, submitter, project, application, athletes, edition.absoluteWeek)) blockers.push('club-lineup-required');
  } else if (representation !== 'open') {
    const domesticDirect = submitter === null && edition.scope === 'sandbox' && ['local', 'regional'].includes(edition.level) &&
      representation === 'host-association';
    if ((!domesticDirect && (submitter?.kind !== 'association' || !proofs.some(row => row?.associationId === submitter.id))) ||
        !proofs.length || proofs.some(row => !row)) blockers.push('association-representation-required');
    if (representation === 'host-association' && proofs.some(row => row?.associationCode !== edition.venue.associationCode ||
        row.nationality !== edition.venue.associationCode || (!domesticDirect && row.associationId !== submitter?.id))) blockers.push('outside-host-association');
    if (representation === 'host-confederation' && proofs.some(row => row?.confederation !== edition.venue.confederation ||
        row.associationId !== submitter?.id)) blockers.push('outside-host-confederation');
    if (representation === 'national-selection' && proofs.some(row => !row || row.associationId !== submitter?.id ||
        !(context.nominations ?? []).some(n => n.projectId === project.id && n.athleteId === row.athleteId && key(n.sourceId)))) {
      blockers.push('national-nomination-required');
    }
  } else if (submitter !== null && !(submitter.kind === 'club' && athletes.every(Boolean) &&
      canRepresentClub(career, submitter, project, application, athletes, edition.absoluteWeek)) &&
      !(submitter.kind === 'association' && proofs.some(row => row?.associationId === submitter.id))) blockers.push('invalid-submitter');

  const ranking = rankingFor(context, target, application, athleteIds);
  const authoritative = hasRankingAuthority(context.rankingAuthority) || edition.scope !== 'sandbox';
  if (finalize && rules.ranking !== 'none' && authoritative && !ranking?.publicationId) {
    blockers.push('ranking-cutoff-not-published');
  }
  if (rules.ranking === 'qualified' || representation === 'special-qualification') {
    const proof = (context.qualifications ?? []).find(row => row.projectId === project.id &&
      row.entrantId === application.entrant.id && row.kind === rules.qualificationKind && key(row.sourceId) &&
      (!authoritative || Boolean(ranking?.publicationId) && row.publicationId === ranking.publicationId));
    if (!proof) blockers.push('qualification-evidence-required');
  }
  const conflicts = placementConflicts(state, target, application, athleteIds, context, ignoreEntryId, finalize);
  for (const conflict of conflicts) (conflict.blocks ? blockers : warnings).push(conflict.code);
  const status = blockers.length ? 'ineligible' : needsConfirmation.length ? 'needs-confirmation' : 'eligible';
  return { status, blockers: [...new Set(blockers)], warnings: [...new Set(warnings)], needsConfirmation,
    athleteIds, health, ranking, conflicts, projectId: project.id, absoluteWeek: edition.absoluteWeek };
}

function cleanSlot(input) {
  if (!exact(input, matchFields) || !sides(input.participantIds) ||
      !Array.from(input.participantIds).every(id => typeof id === 'string' && id.startsWith('participant/') && entryKey(id.slice(12))) ||
      !key(input.projectId) || !key(input.stageKey) || typeof input.slotKey !== 'string' ||
      !/^[a-z0-9][a-z0-9-]{0,63}$/.test(input.slotKey)) return null;
  const { projectId, stageKey, slotKey, participantIds } = input;
  return { projectId, stageKey, slotKey, participantIds: [...participantIds] };
}

function cleanCommand(command) {
  const { type, entryId } = command ?? {};
  if (type === 'apply' && exact(command, ['type', 'application'])) {
    const application = cleanApplication(command.application);
    return application && { type, application };
  }
  if (type === 'bind-slot' && exact(command, ['type', 'slot'])) {
    const slot = cleanSlot(command.slot);
    return slot && { type, slot };
  }
  if (!entryKey(entryId)) return null;
  if (['lock', 'withdraw'].includes(type) && exact(command, ['type', 'entryId'])) return { type, entryId };
  if (type === 'amend' && exact(command, ['type', 'entryId', 'preferredRoute', 'injuryAcknowledgements']) && routes.includes(command.preferredRoute) &&
      Array.isArray(command.injuryAcknowledgements) && command.injuryAcknowledgements.every(key) &&
      new Set(command.injuryAcknowledgements).size === command.injuryAcknowledgements.length) {
    return { type, entryId, preferredRoute: command.preferredRoute, injuryAcknowledgements: command.injuryAcknowledgements.slice().sort() };
  }
  if (type === 'select' && exact(command, ['type', 'entryId', 'decision', 'stageKey']) && decisions.includes(command.decision) &&
      (command.decision === 'accepted' ? key(command.stageKey) : command.stageKey === null)) {
    return { type, entryId, decision: command.decision, stageKey: command.stageKey };
  }
  return null;
}

const entryIdFor = (careerId, application) => ['registration', careerId.slice(5), application.projectId, application.entrant.id].join('/');
const entryKey = value => typeof value === 'string' && value.length <= 360 && /^registration\/[a-f0-9]{32}\/[a-z0-9:._/-]+$/i.test(value);
const addressOf = ({ projectId, stageKey, slotKey }) => JSON.stringify([projectId, stageKey, slotKey]);

function priorReceipt(state, input, command, entryId, logicalKey, binding, legacy) {
  const transaction = state.receipts.find(row => row.transactionId === input.transactionId);
  if (transaction) {
    const original = transaction.parentRevision === input.parentRevision && transaction.revision === input.revision;
    return (legacy || original) && same(transaction.command, command) ? transaction : fail('transaction-conflict');
  }
  if (legacy && command.type === 'amend') return null;
  const anchored = state.receipts.find(row => row.logicalKey === logicalKey && same(row.command, command));
  if (anchored || legacy) return anchored;
  if (binding && input.parentRevision === state.revision && same(binding.task.participantIds, command.slot.participantIds)) {
    return state.receipts.find(row => row.revision === binding.revision);
  }
  // A retry rebuilt on the latest head may resolve the current effect. An
  // intervening transition for this entry ends that intent, even if the next
  // command text is identical to an earlier one.
  if (entryId && input.parentRevision === state.revision) {
    const latest = state.receipts.findLast(row => row.entryId === entryId);
    if (latest && same(latest.command, command)) return latest;
  }
  return null;
}

function createBoundTask(state, target, slot) {
  const { project, edition } = target;
  const stage = project.stages.find(row => row.key === slot.stageKey);
  const entries = slot.participantIds.map(id => state.entries.find(row => row.participant?.id === id && row.status === 'locked'));
  if (!stage || entries.some(row => row?.participant.projectId !== project.id || row.participant.stageKey !== stage.key) ||
      new Set(entries.flatMap(row => row.participant.athleteIds)).size !== entries.reduce((sum, row) => sum + row.participant.athleteIds.length, 0)) return null;
  const slotToken = deriveTaskStream({ worldSnapshotId: project.id, futureSeed: state.careerId.slice(5) }, 'match',
    'm51-slot-v1/' + stage.key + '/' + slot.slotKey).state;
  return { id: 'task:tournament:' + slotToken,
    projectId: project.id, stageKey: stage.key, slotKey: slot.slotKey, category: project.category, absoluteWeek: edition.absoluteWeek,
    rulesetId: project.rulesetId, parametersId: project.parametersId, participantIds: [...slot.participantIds],
    entries: entries.map(row => structuredClone(row.participant)), stage: structuredClone(stage),
    source: { templateId: edition.templateId, editionId: edition.id, scope: edition.scope, rankPolicy: edition.eligibility.ranking,
      sourceId: edition.sourceId, rulesProfileId: edition.rulesProfileId, ruleSourceIds: [...edition.ruleSourceIds],
      venue: { ...edition.venue }, season: edition.season, weekOfSeason: edition.weekOfSeason }, prizePolicy: null };
}

function planRegistration(state, input, context, legacy = false) {
  if (!validTransactionEnvelope(input)) return fail('invalid-envelope');
  if (state?.version !== (legacy ? LEGACY_VERSION : REGISTRATION_VERSION) || state.careerId !== input.careerId || context?.career?.careerId !== state.careerId ||
      context.career.settlement?.seedContext?.worldSnapshotId !== state.worldId || !isClock(context.career.clock)) return fail('career-provenance');
  const command = cleanCommand(input.command);
  if (!command) return fail('invalid-entry-command');
  const { type } = command;
  const apply = type === 'apply', bind = type === 'bind-slot';
  if (legacy && bind) return fail('invalid-entry-command');
  const entryId = bind ? null : apply ? entryIdFor(state.careerId, command.application) : command.entryId;
  const item = state.entries.find(row => row.id === entryId);
  const official = context.authority === 'tournament-official';
  if (['select', 'lock', 'bind-slot'].includes(type) && !official) return fail('official-required');
  const projectId = bind ? command.slot.projectId : apply ? command.application.projectId : item?.application.projectId;
  const target = resolveProject(state, projectId, context.templates);
  if (!target) return fail('unknown-project');
  const { edition, project } = target;
  const pinned = state.editions?.includes(edition);
  const athleteIds = item?.athleteIds ?? (apply ? memberIds(context.career, project.category, command.application.entrant) : []);
  if (!official && (!athleteIds.length || !athleteIds.every(id => context.managedAthleteIds?.includes(id)))) return fail('entrant-authority');
  const slotAddress = bind ? addressOf(command.slot) : null;
  const binding = bind ? state.slots.find(row => row.address === slotAddress) : null;
  const logicalParts = [state.careerId, type, slotAddress ?? entryId, command.decision ?? null];
  const logicalKey = JSON.stringify(legacy ? logicalParts : [...logicalParts, input.parentRevision]);
  const known = priorReceipt(state, input, command, entryId, logicalKey, binding, legacy);
  if (known) return known.status === 'rejected' ? known : { status: 'already-processed', revision: known.revision, entryId };
  const revisionError = checkTransactionRevision(state, state.receipts, input);
  if (revisionError) return fail(revisionError);
  if (!bind && (!entryKey(entryId) || (!apply && !item))) return fail('unknown-entry');
  if (apply && item) {
    if (legacy || item.status !== 'withdrawn') return fail('entry-already-exists');
    if (item.participant) return fail('locked-reentry-policy-required');
  }
  const clock = context.career.clock;
  if (clock.absoluteWeek < state.clock.absoluteWeek) return fail('stale-clock');
  const baseClock = clock.absoluteWeek === state.clock.absoluteWeek && state.clock.lastEventOrder > clock.lastEventOrder ? state.clock : clock;
  const timing = proposeCommit(baseClock);
  const application = apply ? command.application : type === 'amend' ? cleanApplication({ ...item.application,
    preferredRoute: command.preferredRoute, injuryAcknowledgements: command.injuryAcknowledgements }) : item?.application;
  if (clock.absoluteWeek > edition.absoluteWeek) return fail('event-already-past');
  let next, slot, withdrawalSourceId = null;
  if (bind) {
    if (binding) return fail('slot-binding-conflict');
    const task = pinned && createBoundTask(state, target, command.slot);
    if (!task) return fail('slot-participants-not-locked');
    slot = { address: slotAddress, revision: input.revision, at: timing.at, task };
  } else if (apply || type === 'amend' || type === 'lock') {
    if ((type === 'amend' && !['pending', 'waitlisted'].includes(item.status)) || (type === 'lock' && item.status !== 'accepted')) return fail('entry-status');
    const eligibility = inspectEligibility(state, application, context, { ignoreEntryId: item?.id, finalize: type === 'lock' });
    if (eligibility.status !== 'eligible') return { ...fail('eligibility'), eligibility };
    if (type === 'lock') {
      const participant = { id: 'participant/' + item.id, registrationId: item.id, entrant: { ...application.entrant },
        representative: application.submitter && { ...application.submitter }, athleteIds: [...eligibility.athleteIds],
        projectId: project.id, stageKey: item.stageKey, confirmedAt: timing.at };
      next = { ...item, status: 'locked', participant,
        ...(hasRankingAuthority(context.rankingAuthority) && eligibility.ranking ? { rankingAtLock: eligibility.ranking } : {}) };
    } else next = { id: entryId, application, editionId: edition.id, category: project.category,
      absoluteWeek: edition.absoluteWeek, venueKey: edition.venue.key, athleteIds: eligibility.athleteIds,
      status: 'pending', stageKey: null, participant: null };
  } else if (type === 'select') {
    if (!pending.includes(item.status) || item.status === 'accepted') return fail('entry-status');
    const trustedRanks = hasRankingAuthority(context.rankingAuthority);
    const ranking = trustedRanks && rankingFor(context, target, application, athleteIds);
    if (edition.eligibility.ranking !== 'none' && (trustedRanks || edition.scope !== 'sandbox') &&
        command.decision !== 'rejected' && !ranking?.publicationId) return fail('ranking-cutoff-not-published');
    if (command.decision === 'accepted') {
      const stage = project.stages.find(row => row.key === command.stageKey);
      if (!stage || (!legacy && project.stages[0].kind === 'group' && stage.kind !== 'group') ||
          (stage.kind === 'qualifying' && application.preferredRoute === 'main-only')) return fail('invalid-stage');
      const admitted = state.entries.filter(row => row.application.projectId === project.id && row.stageKey === command.stageKey &&
        ['accepted', 'locked'].includes(row.status));
      if (admitted.length >= stage.capacity) return fail('stage-capacity');
      if (ranking && edition.eligibility.ranking === 'selection-order' && state.entries.some(row => {
        if (row === item || row.application.projectId !== project.id || !['pending', 'waitlisted'].includes(row.status) ||
            stage.kind === 'qualifying' && row.application.preferredRoute === 'main-only') return false;
        const rival = rankingFor(context, target, row.application, row.athleteIds);
        const higher = admissionPoints(rival) > admissionPoints(ranking) ||
          context.playProfile !== 'm54-athletics-preview-v1' &&
          admissionPoints(rival) === admissionPoints(ranking) && priority(rival) < priority(ranking);
        return higher && inspectEligibility(state, row.application, context, { ignoreEntryId: row.id, finalize: true }).status === 'eligible';
      })) return fail('higher-ranked-eligible-entry');
    }
    next = { ...item, status: command.decision, stageKey: command.stageKey, ...(ranking ? { rankingAtSelection: ranking } : {}) };
  } else {
    if (!active(item)) return fail('entry-status');
    if (!legacy && item.status === 'locked') {
      const records = (context.lockedWithdrawals ?? []).filter(row => row.entryId === entryId &&
        row.rulesProfileId === edition.rulesProfileId && key(row.sourceId));
      if (!official || records.length !== 1) return fail('locked-withdrawal-policy-required');
      withdrawalSourceId = records[0].sourceId;
    }
    next = { ...item, status: 'withdrawn' };
  }
  const request = { ...input, command };
  const publication = !legacy && !pinned ? structuredClone(edition) : null;
  const proposal = { request, logicalKey, at: timing.at,
    ...(legacy ? {} : { edition: publication, withdrawalSourceId }) };
  return { status: 'candidate', proposal, next, slot, clock: timing.clock, entryId };
}

export function proposeRegistration(state, input, context) {
  const result = planRegistration(state, input, context);
  return result.status === 'candidate' ? { status: result.status, proposal: result.proposal } : result;
}

export function acceptRegistration(state, candidate, context) {
  return acceptRegistrationPlan(state, candidate, context);
}

function acceptRegistrationPlan(state, candidate, context, legacy = false) {
  if (!exact(candidate, legacy ? oldProposalFields : proposalFields)) return fail('invalid-candidate');
  const plan = planRegistration(state, candidate.request, context, legacy);
  if (plan.status !== 'candidate') return plan;
  const { request: { transactionId, parentRevision, revision, command }, logicalKey, at, edition, withdrawalSourceId } = plan.proposal;
  if (candidate.logicalKey !== logicalKey || !same(candidate.at, at) || !same(candidate.edition, edition) ||
      candidate.withdrawalSourceId !== withdrawalSourceId) return fail('candidate-mismatch');
  const index = state.entries.findIndex(row => row.id === plan.entryId);
  const entries = plan.slot ? state.entries : index < 0 ? [...state.entries, plan.next] : state.entries.with(index, plan.next);
  const receipt = { transactionId, parentRevision, revision, command, logicalKey, at, entryId: plan.entryId,
    ...(legacy ? {} : { edition, withdrawalSourceId }) };
  return { status: 'accepted', state: { ...state, revision, clock: plan.clock, entries, receipts: [...state.receipts, receipt],
    ...(edition ? { editions: [...state.editions, structuredClone(edition)] } : {}),
    ...(plan.slot ? { slots: [...state.slots, plan.slot] } : {}) } };
}

export function verifyRegistrationLedger(saved, trustedGenesis, contextAt) {
  if (!Array.isArray(saved?.receipts) || typeof contextAt !== 'function' || trustedGenesis?.receipts?.length !== 0) {
    throw new TypeError('invalid tournament ledger');
  }
  const legacy = saved.version === LEGACY_VERSION;
  if (saved.version !== trustedGenesis.version || (!legacy && saved.version !== REGISTRATION_VERSION)) throw new TypeError('invalid tournament ledger version');
  let state = trustedGenesis;
  for (const receipt of saved.receipts) {
    const { transactionId, parentRevision, revision, command, logicalKey, at, edition, withdrawalSourceId } = receipt;
    const request = { careerId: state.careerId, transactionId, parentRevision, revision, command };
    const proposal = { request, logicalKey, at, ...(legacy ? {} : { edition, withdrawalSourceId }) };
    const outcome = acceptRegistrationPlan(state, proposal, contextAt(at, receipt), legacy);
    if (outcome.status !== 'accepted' || !same(receipt, outcome.state.receipts.at(-1))) throw new TypeError('invalid tournament receipt');
    state = outcome.state;
  }
  if (!same(state, saved)) throw new TypeError('unproven tournament ledger');
  return state;
}

export function createMatchTaskSpec(state, input) {
  const slot = cleanSlot(input);
  if (!slot || state?.version !== REGISTRATION_VERSION) throw new TypeError('invalid tournament match slot');
  const binding = state.slots.find(row => row.address === addressOf(slot));
  if (!binding) throw new RangeError('unbound tournament match slot');
  if (!same(binding.task.participantIds, slot.participantIds)) throw new RangeError('tournament match slot binding conflict');
  return structuredClone(binding.task);
}
