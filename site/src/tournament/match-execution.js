import { AGE_CAPACITY_ID } from '../core/age-capacity.js';
import { CATEGORIES, createEntityId, createPairId, isPairCategory, isToken, readEntitySerial } from '../core/identity.js';
import { isAbsoluteWeek } from '../core/time.js';
import { isRecord, matchTaskId } from '../core/transaction-data.js';
import { competitionParameters } from '../match/doubles.js';
import { DOUBLES_RULESET_ID, LAWS } from '../match/rules.js';
import { openDevelopmentWeek, startDevelopmentMatch } from '../training/development-week.js';
import { awaitingMedicalReview, latestAcuteInjury, medicalRestrictions } from '../training/medical-match.js';
import { commitLoadTactic, prepareLoadSegment, submitLoadSegment } from '../training/settlement.js';
import { loadReview, prepareMatchRuling, readCompetitionOutcome, submitMatchRuling } from './adjudication.js';

export const DRAW_EXECUTION_VERSION = 1;
const matchActions = ['start', 'advance', 'tactic', 'ruling'];
const activeStatuses = ['live', 'suspended'];
const administrativeBeforeStart = ['withdrawal-before-start', 'no-show', 'cancelled'];
const age = { ageModel: AGE_CAPACITY_ID };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const opaqueId = value => typeof value === 'string' && /^[A-Za-z0-9:./_-]{1,400}$/.test(value);
const reject = (snapshot, code) => ({ status: 'rejected', code, snapshot });

function executionOf(snapshot) {
  const data = snapshot.tournamentExecution ?? { version: DRAW_EXECUTION_VERSION, projects: [], bindings: [] };
  if (data.version !== DRAW_EXECUTION_VERSION || !Array.isArray(data.projects) || !Array.isArray(data.bindings)) {
    throw new TypeError('invalid tournament execution bridge');
  }
  return data;
}

// Future rounds reserve the integer identity used by M1. Reservations do not
// create a scheduled match, registration, random stream or competition load.
export function reserveDrawMatchIds(snapshot, count) {
  const { career } = snapshot ?? {};
  if (!career?.settlement || !Number.isSafeInteger(count) || count < 0 || count > 4096 ||
      !Number.isSafeInteger(career.nextSerial.match + count)) throw new RangeError('invalid draw match reservation');
  if (!count) return { snapshot, matchIds: [] };
  const start = career.nextSerial.match;
  const matchIds = Array.from({ length: count }, (_, index) => createEntityId(career.careerId, 'match', start + index));
  return { snapshot: { ...snapshot, career: { ...career, nextSerial: { ...career.nextSerial, match: start + count } } }, matchIds };
}

function describeTask(snapshot, task) {
  const { career } = snapshot ?? {};
  if (!career?.settlement || !CATEGORIES.includes(task?.category) || !isAbsoluteWeek(task.absoluteWeek) ||
      ![task.projectId, task.stageKey, task.slotKey, task.source?.drawId, task.source?.editionId, task.source?.rulesProfileId].every(opaqueId) ||
      !Number.isSafeInteger(task.source.drawVersion) || task.source.drawVersion < 1 ||
      !Array.isArray(task.entries) || task.entries.length !== 2 || !Array.isArray(task.participantIds) ||
      task.participantIds.length !== 2 || task.participantIds[0] === task.participantIds[1] ||
      !Array.from(task.participantIds).every(opaqueId) || task.source.teamKind !== undefined &&
      (!['club-team', 'national-team'].includes(task.source.teamKind) || !opaqueId(task.source.tieKey) ||
        task.source.scope !== 'sandbox')) throw new TypeError('invalid bound tournament match');
  const matchSerial = readEntitySerial(career.careerId, 'match', task.matchId);
  if (matchSerial === null || matchSerial >= career.nextSerial.match || task.id !== matchTaskId(task.matchId)) {
    throw new RangeError('tournament match identity was not reserved');
  }
  const doubles = isPairCategory(task.category);
  const ageModel = task.parametersId === competitionParameters(task.category, age) ? AGE_CAPACITY_ID : undefined;
  if (task.rulesetId !== (doubles ? DOUBLES_RULESET_ID : LAWS.id) ||
      task.parametersId !== competitionParameters(task.category, { ageModel })) throw new RangeError('unsupported tournament match version');
  const byAthlete = new Map(career.entities.athletes.map(row => [row.id, row]));
  const men = { MS: 1, WS: 0, MD: 2, WD: 0, XD: 1 }[task.category];
  const groups = Array.from(task.entries, (entry, side) => {
    if (entry?.id !== task.participantIds[side] || entry.entrant?.kind !== (doubles ? 'pair' : 'athlete') ||
        !Array.isArray(entry.athleteIds) || entry.athleteIds.length !== (doubles ? 2 : 1)) {
      throw new TypeError('invalid locked tournament entrant');
    }
    const athletes = Array.from(entry.athleteIds, id => byAthlete.get(id));
    if (athletes.some(row => !row || !['female', 'male'].includes(row.sex)) || athletes.filter(row => row.sex === 'male').length !== men) {
      throw new RangeError('tournament entrant no longer identifies eligible athletes');
    }
    const expected = doubles ? createPairId(career.careerId, task.category, ...entry.athleteIds) : entry.athleteIds[0];
    const storedPair = doubles && career.entities.pairs.find(row => row.id === expected);
    if (entry.entrant.id !== expected || (doubles && (storedPair
      ? storedPair.category !== task.category || !same(storedPair.athleteIds.slice().sort(), entry.athleteIds.slice().sort()) ||
        storedPair.scope === 'team-only' && !task.source.teamKind
      : !task.source.teamKind))) {
      throw new RangeError('tournament entrant identity diverges from career');
    }
    const representative = entry.representative;
    if (task.source.teamKind && representative?.kind !== (task.source.teamKind === 'club-team' ? 'club' : 'association')) {
      throw new RangeError('missing team representative');
    }
    if (representative !== null && !(representative?.kind === 'association'
      ? career.entities.associations.some(row => row.id === representative.id)
      : representative?.kind === 'club' && career.entities.clubs.some(row => row.id === representative.id))) {
      throw new RangeError('unknown locked tournament representative');
    }
    return { entry, athletes };
  });
  const athletes = groups.flatMap(group => group.athletes);
  if (new Set(athletes.map(row => row.id)).size !== athletes.length) throw new RangeError('tournament sides share athletes');
  return { groups, athletes, ageModel };
}

function existingBinding(snapshot, task) {
  const binding = executionOf(snapshot).bindings.find(row => row.matchId === task.matchId || (
    row.task.source.drawId === task.source.drawId && row.task.source.drawVersion === task.source.drawVersion &&
    row.task.projectId === task.projectId && row.task.stageKey === task.stageKey && row.task.slotKey === task.slotKey));
  if (binding && !same(binding.task, task)) throw new RangeError('immutable tournament match binding conflict');
  return binding;
}

function addDevelopmentMatch(snapshot, matchId) {
  if (!snapshot.activity) return openDevelopmentWeek(snapshot, { matchIds: [matchId] });
  const activity = snapshot.activity;
  return { ...snapshot, activity: { ...activity, matchIds: [...activity.matchIds, matchId] } };
}

// Accept this candidate only inside the caller's confirmed draw transaction.
// The same entrant uses one M1 entry throughout qualification/main and any
// authorized redraw of the same pinned edition/project.
export function materializeDrawMatch(snapshot, task) {
  const { groups } = describeTask(snapshot, task);
  const known = existingBinding(snapshot, task);
  if (known) return { snapshot, matchId: task.matchId, entryIds: [...known.entryIds] };
  const { career } = snapshot, { entities } = career;
  if (task.absoluteWeek !== career.clock.absoluteWeek || entities.matches.some(row => row.id === task.matchId)) {
    throw new RangeError('tournament match outside the current week or already allocated');
  }
  const bridge = executionOf(snapshot);
  const nextSerial = { ...career.nextSerial };
  const allocate = kind => createEntityId(career.careerId, kind, nextSerial[kind]++);
  const storedProject = bridge.projects.find(row => row.projectId === task.projectId);
  const event = { id: storedProject?.eventId ?? allocate('event'), name: task.source.name ?? task.source.editionId,
    kind: task.source.teamKind ?? 'individual', absoluteWeek: task.absoluteWeek, rulesetId: task.rulesetId, parametersId: task.parametersId,
    categories: [task.category] };
  if (storedProject && !same(event, entities.events.find(row => row.id === storedProject.eventId))) {
    throw new RangeError('pinned competition project conflicts with execution mapping');
  }
  const projectEntries = [...(storedProject?.entries ?? [])], newRegistrations = [];
  const entryIds = groups.map(({ entry }) => {
    const previous = projectEntries.find(row => row.participantId === entry.id);
    const registration = { id: previous?.entryId ?? allocate('entry'), eventId: event.id, category: task.category,
      entrant: { ...entry.entrant }, representative: entry.representative && { ...entry.representative }, status: 'accepted' };
    if (previous) {
      if (!same(registration, entities.registrations.find(row => row.id === registration.id))) {
        throw new RangeError('locked participant conflicts with its execution entry');
      }
    } else {
      newRegistrations.push(registration);
      projectEntries.push({ participantId: entry.id, entryId: registration.id });
    }
    return registration.id;
  });
  const temporary = task.source.teamKind && isPairCategory(task.category) ? groups.flatMap(({ entry }) =>
    entities.pairs.some(row => row.id === entry.entrant.id) ? [] : [{ id: entry.entrant.id, category: task.category,
      athleteIds: entry.athleteIds.slice().sort(), status: 'disbanded', scope: 'team-only' }]) : [];
  const match = { id: task.matchId, eventId: event.id, category: task.category, entryIds, status: 'planned', at: null,
    result: null, snapshots: groups.flatMap(({ athletes }) => athletes.map(athlete => ({ athleteId: athlete.id,
      name: athlete.name, clubId: career.opening?.athleteId === athlete.id ? career.opening.clubId : null,
      appearanceRevision: athlete.appearance.revision }))) };
  const projects = storedProject
    ? bridge.projects.map(row => row === storedProject ? { ...row, entries: projectEntries } : row)
    : [...bridge.projects, { projectId: task.projectId, eventId: event.id, entries: projectEntries }];
  const next = { ...snapshot, career: { ...career, nextSerial, entities: { ...entities,
    events: storedProject ? entities.events : [...entities.events, event],
    registrations: [...entities.registrations, ...newRegistrations], matches: [...entities.matches, match],
    ...(temporary.length ? { pairs: [...entities.pairs, ...temporary] } : {}) } },
  tournamentExecution: { ...bridge, projects, bindings: [...bridge.bindings,
    { matchId: task.matchId, task: structuredClone(task), entryIds: [...entryIds] }] } };
  return { snapshot: addDevelopmentMatch(next, task.matchId), matchId: task.matchId, entryIds };
}

export function readDrawMatchAvailability(snapshot, task, acknowledged = []) {
  const { athletes } = describeTask(snapshot, task);
  const ids = athletes.map(row => row.id);
  if (!Array.isArray(acknowledged) || new Set(acknowledged).size !== acknowledged.length ||
      Array.from(acknowledged).some(id => !ids.includes(id))) throw new RangeError('invalid tournament medical acknowledgement');
  const { career, development } = snapshot;
  if (career.clock.absoluteWeek !== task.absoluteWeek) return { status: 'outside-week' };
  const binding = existingBinding(snapshot, task);
  const match = binding && career.entities.matches.find(row => row.id === task.matchId);
  if (match && match.status !== 'planned') return { status: 'not-planned', matchStatus: match.status };
  const live = career.entities.matches.filter(row => activeStatuses.includes(row.status));
  const conflicts = live.map(row => ({ matchId: row.id,
    athleteIds: row.snapshots.map(current => current.athleteId).filter(id => ids.includes(id)) })).filter(row => row.athleteIds.length);
  if (conflicts.length) return { status: 'occupied', conflicts };
  if (live.length) return { status: 'busy', matchIds: live.map(row => row.id) };
  const tracked = new Map(development.athletes.map(row => [row.athleteId, row]));
  const unavailable = athletes.filter(row => row.status !== 'active' || !tracked.has(row.id)).map(row => row.id);
  if (unavailable.length) return { status: 'invalid-current-athlete', athleteIds: unavailable };
  const restrictions = ids.map(id => medicalRestrictions(tracked.get(id).health,
    latestAcuteInjury(snapshot, id, task.absoluteWeek), acknowledged.includes(id)));
  if (restrictions.some(row => row.match.status === 'blocked')) return { status: 'blocked', restrictions };
  if (restrictions.some(row => row.match.status === 'confirmation-required')) return { status: 'confirmation-required', restrictions };
  return { status: 'available', restrictions };
}

export function readDrawMatchMedicalReview(snapshot, task) {
  if (!existingBinding(snapshot, task)) return null;
  const load = snapshot.loads[task.matchId];
  return load && awaitingMedicalReview(load, load.checkpoint.state) ? loadReview(snapshot, task.matchId) : null;
}

export function readDrawMatchOutcome(snapshot, task) {
  const binding = existingBinding(snapshot, task);
  if (!binding) return null;
  const actual = readCompetitionOutcome(snapshot, task.matchId, {
    stage: task.stage?.kind === 'group' || task.source.teamKind ? 'group' : 'knockout',
  });
  if (!actual) return null;
  const participant = entryId => entryId === null ? null : task.participantIds[binding.entryIds.indexOf(entryId)];
  return { ...actual, winnerParticipantId: participant(actual.winnerEntryId),
    advancerParticipantId: participant(actual.advancerEntryId) };
}

export function applyDrawMatch(snapshot, task, action, { capture = false } = {}) {
  if (!isRecord(action) || !matchActions.includes(action.kind) || !isToken(action.transactionId) || !isToken(action.revision) ||
      typeof capture !== 'boolean') return reject(snapshot, 'invalid-tournament-match-action');
  const { matchId } = task;
  let working = snapshot, outcome, clip;
  const stamps = { transactionId: action.transactionId, revision: action.revision };
  if (action.kind === 'start') {
    const available = readDrawMatchAvailability(snapshot, task, action.acknowledged);
    if (available.status !== 'available') return { ...available, snapshot };
    const { ageModel } = describeTask(snapshot, task);
    const configured = action.arrangements ?? {};
    if (!isRecord(configured) || Object.keys(configured).some(key => !['tactics', 'plans', 'firstRight'].includes(key))) {
      return reject(snapshot, 'invalid-tournament-arrangements');
    }
    working = materializeDrawMatch(snapshot, task).snapshot;
    outcome = startDevelopmentMatch(working, { matchId, ...stamps, acknowledged: action.acknowledged,
      arrangements: { ...configured, ...(ageModel ? { ageModel } : {}) }, medicalReview: true });
    if (outcome.status !== 'started') return { ...outcome, snapshot };
    return { ...outcome, matchId, outcome: null };
  }
  const known = existingBinding(snapshot, task);
  if (!known) {
    if (action.kind !== 'ruling' || !administrativeBeforeStart.includes(action.ruling?.kind)) {
      return reject(snapshot, 'draw-match-not-started');
    }
    working = materializeDrawMatch(snapshot, task).snapshot;
  }
  if (action.kind === 'tactic') {
    outcome = commitLoadTactic(working, matchId, { ...stamps, side: action.side, template: action.template, expectedSeq: action.expectedSeq });
    return { ...outcome, snapshot: outcome.snapshot ?? snapshot, matchId, outcome: null };
  }
  let confirmed;
  const store = { read: () => working, write: value => { confirmed = value; } };
  if (action.kind === 'advance') {
    const match = working.career.entities.matches.find(row => row.id === matchId);
    if (match?.status !== 'live') return reject(snapshot, 'draw-match-not-live');
    const review = readDrawMatchMedicalReview(working, task);
    if (review) return { status: 'medical-review', snapshot, matchId, review };
    const candidate = prepareLoadSegment(working, matchId, { ...stamps, stop: action.stop, capture });
    outcome = submitLoadSegment(store, candidate);
    if (outcome.status === 'accepted' && capture) clip = { initial: candidate.initial, state: candidate.checkpoint.state, batches: candidate.batches };
  } else {
    try {
      if (!isRecord(action.ruling)) return reject(snapshot, 'invalid-tournament-ruling');
      const { kind, officialId, reason, side } = action.ruling;
      const candidate = prepareMatchRuling(working, { kind, officialId, reason, side, ...stamps, matchId });
      outcome = submitMatchRuling(store, candidate);
    } catch { return reject(snapshot, 'invalid-tournament-ruling'); }
  }
  const next = confirmed ?? snapshot;
  return { ...outcome, snapshot: next, matchId, outcome: readDrawMatchOutcome(next, task), ...(clip ? { clip } : {}) };
}
