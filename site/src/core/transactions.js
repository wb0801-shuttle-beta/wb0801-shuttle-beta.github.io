import { validateCareer } from './career.js';
import { makeMatchValidator } from './match-window.js';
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

export function receiptById(career,id){
  const rows=career.settlement.receipts, index=matchValidator.lookup(rows);
  return index?index.byId.get(id):rows.find(row=>row.transactionId===id);
}

export function receiptsForMatch(career,id){
  const rows=career.settlement.receipts, index=matchValidator.lookup(rows);
  return index?(index.matches.get(id)?.slice()??[]):rows.filter(row=>row.command.matchId===id);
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
  const index=matchValidator.lookup(settlement.receipts);
  const source=index ? index.matches.get(command.matchId)??[] : settlement.receipts;
  const sameId = receiptById(career,input.transactionId);
  if (sameId && !sameCommand(normalizeCommand(career.careerId, sameId.command).value, command)) return reject('transaction-conflict');
  const known = sameId ?? source.find(({ command: stored }) =>
    stored.type === command.type && stored.matchId === command.matchId && commandKey(career.careerId, stored) === key);
  if (known) return sameCommand(normalizeCommand(career.careerId, known.command).value, command)
    ? { status: 'already-processed', transactionId: known.transactionId, revision: known.revision }
    : reject('logical-conflict');
  // The index can prove absence of a revision, not that the parent or
  // genesis is valid. Run the normal revision guard in either case.
  const revisions=index&&!index.revisions.has(input.revision)?[settlement.receipts[0]]:settlement.receipts;
  const revisionError = checkTransactionRevision(career, revisions, input);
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
    const prior = source.findLast(row => row.command.matchId === match.id && !isMatchControl(row.command));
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
    const prior = source.findLast(row => row.command.matchId === command.matchId && !isMatchControl(row.command));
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

const matchValidator=makeMatchValidator();
// Validated immutable careers have unique entity IDs; the live match and
// its references are usually the newest. Mutable candidates retain the
// original forward resolution, including malformed duplicate-ID inputs.
export function entityFor(career,table,id){
  const rows=career.entities[table];
  return matchValidator.admitted(career)?rows.findLast(row=>row.id===id):rows.find(row=>row.id===id);
}
export function checkCurrentCareer(career,options){
  return matchValidator.check(career,options);
}
function recordReceipt(career, proposal, clock, { entities, nextSerial, tasks, effects, cursor }, local) {
  const { at, request: { transactionId, parentRevision, revision, command } } = proposal;
  const { settlement } = career;
  const receipt = { transactionId, parentRevision, revision, at, command, effects, cursor };
  const state = { ...career, parentRevision, revision, clock, entities, nextSerial,
    settlement: { ...settlement, tasks } };
  // Snapshot admission validates historical RNG. Here only the new command consumes draws.
  if(local){
    const checked=matchValidator.append(career,state,receipt);
    return checked.report.ok ? {status:'accepted',state:checked.state} :
      {status:'rejected',code:'invalid-state',issues:checked.report.issues};
  }
  state.settlement.receipts=[...settlement.receipts,receipt];
  const verification = validateCareer(state, { verifyTaskReplay: false });
  if (!verification.ok) return { status: 'rejected', code: 'invalid-state', issues: verification.issues };
  return { status: 'accepted', state };
}

// Re-plan against the current snapshot. Inputs and intermediate outputs remain untouched.
export function acceptTransaction(career, candidate) {
  return commitTransaction(career,candidate,false);
}

// Internal in-memory commands never cross a proposal/commit boundary. Plan
// them once and use their freshly validated values, never a supplied proof.
export function applyCurrentTransaction(career, request, local=false) {
  const planned=plan(career,request);
  return planned.status==='candidate'?commitPlan(career,planned,local):planned;
}

function commitTransaction(career,candidate,local) {
  if (!exact(candidate, ['request', 'logicalKey', 'at'])) return reject('invalid-candidate');
  const planned = plan(career, candidate.request);
  if (planned.status !== 'candidate') return planned;
  const { proposal } = planned, { at } = proposal;
  if (candidate.logicalKey !== proposal.logicalKey || !exact(candidate.at, ['absoluteWeek', 'order']) ||
      candidate.at.absoluteWeek !== at.absoluteWeek || candidate.at.order !== at.order) return reject('candidate-mismatch');
  return commitPlan(career,planned,local);
}

function commitPlan(career,planned,local){
  const { proposal, timing, matchIndex, match, entrants, taskIndex, task } = planned;
  const { at, request: { command } } = proposal;
  const { entities, settlement, careerId } = career;
  if (isWeekAdvance(command)) return recordReceipt(career, proposal, timing.clock,
    { entities, nextSerial: career.nextSerial, tasks: settlement.tasks, effects: null, cursor: null },local);
  if (isMatchRuling(command)) {
    const status = resultingMatchStatus(command.ruling);
    const { ruling: previousRuling, ...original } = match;
    const nextMatch = status === 'live' ? { ...original, status, at: null } :
      { ...original, status, at, ruling: command.ruling };
    return recordReceipt(career, proposal, timing.clock, { entities: { ...entities,
      matches: entities.matches.with(matchIndex, nextMatch) }, nextSerial: career.nextSerial,
    tasks: settlement.tasks, effects: null, cursor: task?.cursor ?? null },local);
  }
  const cursor = createRandomCursor(task.algorithmId, task.cursor);
  cursor.consume(command.draws ?? 0);
  const nextTask = { ...task, cursor: cursor.snapshot() };
  const tasks = local ? matchValidator.change(settlement.tasks, taskIndex, nextTask) :
    taskIndex < 0 ? [...settlement.tasks, nextTask] : settlement.tasks.with(taskIndex, nextTask);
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
  },local);
}
