import { validateCareer } from './career.js';
import { createEntityId } from './identity.js';
import { createRandomCursor, deriveTaskStream, RNG_ALGORITHM } from './random.js';
import { isClock, proposeCommit, proposeNextWeek } from './time.js';
import { commandKey, exact, isMatchControl, isWeekAdvance, matchTaskId, normalizeCommand, sameCommand, validCursor,
  validMatchContinuation, validSeedContext } from './transaction-data.js';
import { isMatchRuling, resultingMatchStatus, rulingFitsMatch } from './match-rulings.js';
import { checkTransactionRevision, validTransactionEnvelope } from './transaction-revision.js';

const reject = code => ({ status: 'rejected', code });

export function initializeSettlement(career, seedContext) {
  if (!validSeedContext(seedContext) || Object.hasOwn(career ?? {}, 'settlement')) {
    throw new TypeError('invalid settlement initialization');
  }
  if (!validateCareer(career).ok) throw new TypeError('invalid settlement initialization');
  const { awards, matches, history } = career.entities;
  const initial = {
    matchIds: matches.filter(row => row.status === 'completed').map(row => row.id),
    awardIds: awards.map(row => row.id),
    historyIds: history.map(row => row.id),
  };
  const state = { ...career, settlement: { version: 2, seedContext: { ...seedContext }, initial, tasks: [], receipts: [] } };
  if (!validateCareer(state).ok) throw new TypeError('invalid settlement initialization');
  return state;
}

export function openMatchRandom(career, matchId) {
  const task = career?.settlement?.tasks?.find(row => row.matchId === matchId);
  if (!task || career.entities.matches.find(row => row.id === matchId)?.status !== 'live') {
    throw new TypeError('match task is not running');
  }
  return createRandomCursor(task.algorithmId, task.cursor);
}

function plan(career, input) {
  if (!validTransactionEnvelope(input)) return reject('invalid-envelope');
  if (career?.careerId !== input.careerId) return reject('wrong-career');
  const { settlement, entities } = career;
  if (settlement?.version !== 2 || !validSeedContext(settlement.seedContext) ||
      !Array.isArray(settlement.receipts) || !Array.isArray(settlement.tasks)) return reject('no-settlement');
  const { value: command, error } = normalizeCommand(career.careerId, input.command);
  if (error) return reject(error);
  const key = commandKey(career.careerId, command);
  const sameId = settlement.receipts.find(row => row.transactionId === input.transactionId);
  if (sameId && !sameCommand(normalizeCommand(career.careerId, sameId.command).value, command)) return reject('transaction-conflict');
  const known = sameId ?? settlement.receipts.find(({ command: stored }) => commandKey(career.careerId, stored) === key);
  if (known) return sameCommand(normalizeCommand(career.careerId, known.command).value, command)
    ? { status: 'already-processed', transactionId: known.transactionId, revision: known.revision }
    : reject('logical-conflict');
  const revisionError = checkTransactionRevision(career, settlement.receipts, input);
  if (revisionError) return reject(revisionError);

  if (isWeekAdvance(command)) {
    if (!isClock(career.clock) || career.clock.absoluteWeek !== command.absoluteWeek) return reject('development-week-conflict');
    if (entities.matches.some(row => ['live', 'suspended'].includes(row.status))) return reject('live-match');
    if (career.clock.lastEventOrder === Number.MAX_SAFE_INTEGER) return reject('sequence-exhausted');
    const { at } = proposeCommit(career.clock);
    const request = { ...input, command };
    return { status: 'candidate', proposal: { request, logicalKey: key, at },
      timing: { at, clock: proposeNextWeek(career.clock) } };
  }

  const matchIndex = entities.matches.findIndex(row => row.id === command.matchId);
  const match = entities.matches[matchIndex];
  const event = entities.events.find(row => row.id === match?.eventId);
  if (!event) return reject('missing-match');
  if (event.rulesetId !== command.rulesetId || event.parametersId !== command.parametersId) return reject('version-mismatch');
  if (!isClock(career.clock) || career.clock.absoluteWeek !== event.absoluteWeek) return reject('match-week-conflict');
  const taskIndex = settlement.tasks.findIndex(row => row.matchId === match.id);
  const stored = settlement.tasks[taskIndex];
  if (isMatchRuling(command)) {
    const prior = settlement.receipts.findLast(row => row.command.matchId === match.id && !isMatchControl(row.command));
    if (!rulingFitsMatch(command.ruling, match.status, prior?.command)) return reject('ruling-boundary-conflict');
    if (command.fromDraw !== (stored?.cursor.draws ?? null)) return reject('cursor-conflict');
    if (career.clock.lastEventOrder === Number.MAX_SAFE_INTEGER) return reject('sequence-exhausted');
    const timing = proposeCommit(career.clock);
    return { status: 'candidate', proposal: { request: { ...input, command }, logicalKey: key, at: timing.at },
      timing, match, matchIndex, task: stored };
  }
  const starting = command.type === 'start-match';
  if (starting ? stored || match.status !== 'planned' : !stored || match.status !== 'live') return reject('match-status-conflict');
  if (!Array.isArray(match.snapshots) || !match.snapshots.length) return reject('missing-match-snapshots');
  const entrants = match.entryIds.map(id => entities.registrations.find(row => row.id === id));
  if (entrants.some(entry => entry?.status !== 'accepted')) return reject('invalid-match-entries');
  const id = matchTaskId(match.id);
  const task = stored ?? { id, matchId: match.id, rulesetId: command.rulesetId, parametersId: command.parametersId,
    algorithmId: RNG_ALGORITHM, cursor: deriveTaskStream(settlement.seedContext, 'match', id) };
  if (task.id !== id || task.rulesetId !== command.rulesetId || task.parametersId !== command.parametersId ||
      task.algorithmId !== RNG_ALGORITHM || !validCursor(task.cursor)) return reject('invalid-match-task');
  if (!starting && command.fromDraw !== task.cursor.draws) return reject('cursor-conflict');
  if (!starting) {
    const prior = settlement.receipts.findLast(row => row.command.matchId === command.matchId && !isMatchControl(row.command));
    if (!validMatchContinuation(command, prior?.command)) return reject('match-boundary-conflict');
  }
  if (career.clock.lastEventOrder === Number.MAX_SAFE_INTEGER) return reject('sequence-exhausted');
  const timing = proposeCommit(career.clock);
  const completing = command.type === 'complete-match';
  if (completing) {
    if (command.awards.length && event.kind !== 'individual') return reject('invalid-prize-source');
    if (command.awards.some(row => !entrants.some(entry => entry.entrant.kind === row.beneficiary.kind &&
        entry.entrant.id === row.beneficiary.id))) return reject('invalid-prize-beneficiary');
    if (command.stimuli.some(row => !match.snapshots.some(snapshot => snapshot.athleteId === row.athleteId))) {
      return reject('invalid-stimulus-athlete');
    }
    if (career.nextSerial.award + command.awards.length > Number.MAX_SAFE_INTEGER ||
        career.nextSerial.history + entrants.length > Number.MAX_SAFE_INTEGER) return reject('sequence-exhausted');
  }
  const request = { careerId: input.careerId, transactionId: input.transactionId, parentRevision: input.parentRevision,
    revision: input.revision, command };
  return { status: 'candidate', proposal: { request, logicalKey: key, at: timing.at },
    timing, matchIndex, match, entrants, taskIndex, task };
}

export function proposeTransaction(career, request) {
  const result = plan(career, request);
  return result.status === 'candidate' ? { status: result.status, proposal: result.proposal } : result;
}

function recordReceipt(career, proposal, clock, { entities, nextSerial, tasks, effects, cursor }) {
  const { at, request: { transactionId, parentRevision, revision, command } } = proposal;
  const { settlement } = career;
  const receipts = [...settlement.receipts, { transactionId, parentRevision, revision, at, command, effects, cursor }];
  const state = { ...career, parentRevision, revision, clock, entities, nextSerial,
    settlement: { ...settlement, tasks, receipts } };
  // Snapshot admission validates historical RNG. Here only the new command consumes draws.
  const verification = validateCareer(state, { verifyTaskReplay: false });
  if (!verification.ok) return { status: 'rejected', code: 'invalid-state', issues: verification.issues };
  return { status: 'accepted', state };
}

// Re-plan against the current snapshot. Inputs and intermediate outputs remain untouched.
export function acceptTransaction(career, candidate) {
  if (!exact(candidate, ['request', 'logicalKey', 'at'])) return reject('invalid-candidate');
  const planned = plan(career, candidate.request);
  if (planned.status !== 'candidate') return planned;
  const { proposal, timing, matchIndex, match, entrants, taskIndex, task } = planned;
  const { at, request: { command } } = proposal;
  if (candidate.logicalKey !== proposal.logicalKey || !exact(candidate.at, ['absoluteWeek', 'order']) ||
      candidate.at.absoluteWeek !== at.absoluteWeek || candidate.at.order !== at.order) return reject('candidate-mismatch');

  const { entities, settlement, careerId } = career;
  if (isWeekAdvance(command)) return recordReceipt(career, proposal, timing.clock,
    { entities, nextSerial: career.nextSerial, tasks: settlement.tasks, effects: null, cursor: null });
  if (isMatchRuling(command)) {
    const status = resultingMatchStatus(command.ruling);
    const { ruling: previousRuling, ...original } = match;
    const nextMatch = status === 'live' ? { ...original, status, at: null } :
      { ...original, status, at, ruling: command.ruling };
    return recordReceipt(career, proposal, timing.clock, { entities: { ...entities,
      matches: entities.matches.with(matchIndex, nextMatch) }, nextSerial: career.nextSerial,
    tasks: settlement.tasks, effects: null, cursor: task?.cursor ?? null });
  }
  const cursor = createRandomCursor(task.algorithmId, task.cursor);
  for (let i = 0; i < (command.draws ?? 0); i++) cursor.uint32();
  const nextTask = { ...task, cursor: cursor.snapshot() };
  const tasks = taskIndex < 0 ? [...settlement.tasks, nextTask] : settlement.tasks.with(taskIndex, nextTask);
  const nextEntities = { ...entities };
  const nextSerial = { ...career.nextSerial };
  let effects = null;
  if (command.type === 'start-match') nextEntities.matches = entities.matches.with(matchIndex, { ...match, status: 'live' });
  if (command.type === 'complete-match') {
    const allocate = kind => createEntityId(careerId, kind, nextSerial[kind]++);
    const awards = command.awards.map(row => ({ id: allocate('award'), matchId: match.id, ...row, at }));
    const history = entrants.map(({ entrant }) => {
      const athleteIds = entrant.kind === 'athlete' ? [entrant.id]
        : entities.pairs.find(pair => pair.id === entrant.id).athleteIds;
      return { id: allocate('history'), subject: { ...entrant }, source: { kind: 'match', id: match.id }, at,
        snapshots: match.snapshots.filter(snapshot => athleteIds.includes(snapshot.athleteId)) };
    });
    nextEntities.matches = entities.matches.with(matchIndex, { ...match, status: 'completed', at, result: command.result });
    nextEntities.awards = [...entities.awards, ...awards];
    nextEntities.history = [...entities.history, ...history];
    effects = { awards: awards.map(row => row.id), history: history.map(row => row.id) };
  }
  return recordReceipt(career, proposal, timing.clock, {
    entities: nextEntities, nextSerial, tasks, effects, cursor: nextTask.cursor,
  });
}
