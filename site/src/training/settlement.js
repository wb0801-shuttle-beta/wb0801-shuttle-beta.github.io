import {earlierTrainingWeek} from '../checkpoint/incremental-store.js';
import {priorTerminal} from '../checkpoint/training-boundary.js';
import { isReplayRow } from '../core/replay-row.js';
import { PARAMETERS } from '../match/parameters.js';
import { stepCompetition } from '../match/doubles.js';
import { DOUBLES_PLANS } from '../match/doubles-court.js';
import { adjustTactics, MATCH_STATE_VERSION } from '../match/engine.js';
import { DOUBLES_RULESET_ID, LAWS } from '../match/rules.js';
import { terminalBank } from './terminal-bank.js';
import { applyCurrentTransaction, entityFor, receiptById, receiptsForMatch } from '../core/transactions.js';
import { commandKey, isMatchControl, isMatchTactic, normalizeCommand, sameCommand } from '../core/transaction-data.js';
import { isMatchRuling, rulingBoundary, terminalRuling } from '../core/match-rulings.js';
import { createMatchLoad, restoreMatchLoad } from './match-load.js';
import { applyWeekMatch } from './week.js';
import { applyMedicalContinuation, awaitingMedicalReview, hasMedicalReview, medicalRuling, verifyRulingReviews } from './medical-match.js';

// The M1 wire contract accepts at most this many RNG draws per command.
const MAX_DRAWS = 1024;
const stops = ['draw-limit', 'flight', 'point', 'interval'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const reject = code => ({ status: 'rejected', code });

function readCheckpoint(value) {
  return restoreMatchLoad(JSON.stringify(value));
}

function boundToCareer(career, checkpoint) {
  const { state, prefix } = checkpoint;
  const match = entityFor(career,'matches',state.matchId);
  const event = entityFor(career,'events',match?.eventId);
  return event?.absoluteWeek === state.absoluteWeek && match.category === state.category &&
    event.rulesetId === state.rulesetId && event.parametersId === state.parametersId &&
    same(career.settlement?.seedContext, state.seedContext) &&
    same(match.entryIds, [...new Set(prefix.players.map(row => row.entryId))]) &&
    prefix.players.every(row => {
      const { entrant } = entityFor(career,'registrations',row.entryId) ?? {};
      return entrant?.kind === 'athlete' ? row.athleteId === entrant.id && row.pairId === null :
        entrant?.kind === 'pair' && row.pairId === entrant.id &&
        entityFor(career,'pairs',entrant.id)?.athleteIds.includes(row.athleteId);
    });
}

function applyTactic(state, side, key) {
  if (!state.plans) return adjustTactics(state, side, { template: key });
  if (!Object.hasOwn(DOUBLES_PLANS, key)) throw new RangeError('unknown doubles plan');
  const { template, tempo, attack, target } = DOUBLES_PLANS[key];
  const adjusted = adjustTactics(state, side, { template, tempo, attack, target });
  return { ...adjusted, plans: state.plans.map((plan, slot) => slot === side ? key : plan) };
}

const tacticsProof = state => ({ tactics: state.tactics, ...(state.plans ? { plans: state.plans } : {}) });
const matchBoundary = (initial, state) => ({ version: 1, fromSeq: initial.seq, toSeq: state.seq,
  timeMs: state.timeMs, phase: state.phase, interval: state.interval });
const matchProof = (fromSeq, checkpoint, boundary) => ({ fromSeq, prefix: checkpoint.prefix, cursor: checkpoint.cursor,
  ...(boundary ? { tactics: tacticsProof(checkpoint.state) } : {}) });

export function readConfirmedMatchBoundary(snapshot, matchId) {
  const { career } = snapshot, load = snapshot.loads[matchId];
  if (!load || load.summary || !boundToCareer(career, load.checkpoint)) throw new RangeError('missing or mismatched load checkpoint');
  const { state: initial, collector } = readCheckpoint(load.checkpoint);
  const task = career.settlement.tasks.find(row => row.id === initial.taskId);
  if (initial.matchId !== matchId || !same(task?.cursor, initial.rng)) throw new RangeError('unconfirmed load cursor');
  const matchReceipts = receiptsForMatch(career,matchId);
  const previous = load.receipts.at(-1);
  const physicalIndex = matchReceipts.findLastIndex(row => !isMatchControl(row.command));
  const m1 = matchReceipts[physicalIndex];
  const confirmed = previous ? m1?.command.type === 'checkpoint-match' &&
    previous.key === commandKey(career.careerId, m1.command) &&
    same(previous.proof.prefix, load.checkpoint.prefix) && same(previous.proof.cursor, initial.rng) :
    m1?.command.type === 'start-match' &&
    same(createMatchLoad(initial, { careerId: career.careerId,
      entryIds: [...new Set(load.checkpoint.prefix.players.map(row => row.entryId))] }).checkpoint(initial), load.checkpoint);
  if (!confirmed) throw new RangeError('unconfirmed load prefix');
  const boundary = m1.command.boundary;
  const commands = matchReceipts.slice(physicalIndex + 1).filter(row => isMatchTactic(row.command));
  if (boundary) {
    if (!same(boundary, matchBoundary({ seq: previous.proof.fromSeq }, initial)) || !previous.proof.tactics) {
      throw new RangeError('unconfirmed physical match checkpoint');
    }
    let expected = { ...initial, ...previous.proof.tactics };
    for (const { command } of commands) {
      if (command.seq !== initial.seq || command.timeMs !== initial.timeMs || command.fromDraw !== initial.rng.draws) {
        throw new RangeError('tactic checkpoint conflict');
      }
      expected = applyTactic(expected, command.side, command.template);
    }
    if (!same(tacticsProof(expected), tacticsProof(initial))) throw new RangeError('tactic checkpoint conflict');
  } else if (commands.length) throw new RangeError('unconfirmed tactic boundary');
  return { initial, collector, boundary };
}

export function validateLiveMatchLoad(snapshot, matchId) {
  readConfirmedMatchBoundary(snapshot, matchId);
  return true;
}

// Week opening used to replay every prior match with a ruling on each call.
// Cache ONLY successful, terminal replays in this JS realm. The full evidence
// (including medical decisions and every receipt) is compared byte-for-byte,
// never a claimed digest, match ID alone, or a mutable object identity. The
// immutable rules belong to this module instance; career bindings are always
// checked again below. Keep a bounded prefix so a sequential season scan
// cannot evict the next record just before it is needed.
// Keep an exact identity witness only for immutable terminal loads. Every
// associated receipt, its order, career, match and current binding must match.
// There are no strong roots into an old world once its replay window expires.
const witnessed = new WeakMap();
const validated = terminalBank();
const ruleVersion=JSON.stringify(['sd-r02-match-witness-v1',MATCH_STATE_VERSION,PARAMETERS.id,LAWS.id,DOUBLES_RULESET_ID]);

// Only dense, plain JSON data can be used as a key. Do not let a custom
// serializer, hidden property, accessor or a non-finite number create an alias.
// All other inputs still take the original, uncached verification path.
function plainEvidence(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0);
  if (!value || typeof value !== 'object') return false;
  const array = Array.isArray(value);
  if (Object.getPrototypeOf(value) !== (array ? Array.prototype : Object.prototype)) return false;
  const keys = Reflect.ownKeys(value);
  const count = array ? value.length : keys.length;
  if (array && keys.length !== count + 1) return false;
  for (let i = 0; i < count; i++) {
    const key = keys[i];
    if (typeof key !== 'string' || key === 'toJSON' || (array && key !== String(i))) return false;
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (!property.enumerable || !Object.hasOwn(property, 'value') || !plainEvidence(property.value)) return false;
  }
  return true;
}

function replayEvidence(careerId, matchId, load, receipts) {
  if (!load?.summary || typeof careerId !== 'string' || typeof matchId !== 'string') return null;
  if(careerId.length>256||matchId.length>256)return null;
  const data = [ruleVersion,careerId,matchId,load,receipts];
  try {
    return plainEvidence(data) ? validated.check(careerId,matchId,ruleVersion,JSON.stringify(data)) : null;
  } catch { validated.clear(); return null; }
}

export function validateMatchLoadHistory(snapshot, matchId) {
  const { career } = snapshot, load = snapshot.loads[matchId];
  const savedReceipts = receiptsForMatch(career,matchId);
  const origin = load?.origin ?? (load?.checkpoint.state.seq === 0 ? load.checkpoint : null);
  const invalid = () => { throw new RangeError('invalid match load history'); };
  if (!origin || !boundToCareer(career, origin) || savedReceipts[0]?.command.type !== 'start-match') invalid();
  const frontier=earlierTrainingWeek(snapshot);
  if(frontier!==undefined&&priorTerminal(snapshot,matchId,savedReceipts,frontier))return true;
  const reusable = load.summary && isReplayRow(load) && savedReceipts.every(isReplayRow);
  if (reusable) {
    const prior=witnessed.get(load);
    if (prior && prior.careerId===career.careerId && prior.matchId===matchId &&
        savedReceipts.length===prior.receipts.length && savedReceipts.every((row,i)=>row===prior.receipts[i])) return true;
  }
  const remember=()=>{
    if (reusable) witnessed.set(load,{careerId:career.careerId,matchId,receipts:savedReceipts});
    return true;
  };
  const evidence = replayEvidence(career.careerId, matchId, load, savedReceipts);
  if (evidence?.hit) return remember();
  const { state: start, collector } = readCheckpoint(origin);
  if (start.seq !== 0 || start.phase !== 'serve' || start.timeMs !== 0 ||
      !same(start.rng, savedReceipts[0].cursor)) invalid();
  let state = start, cursor = 0, steps = 0, rulingCount = 0, partial = null, reviewed = false;
  for (const receipt of savedReceipts.slice(1)) {
    const command = receipt.command;
    if (command.fromDraw !== state.rng.draws) invalid();
    if (isMatchRuling(command)) {
      const expected = load.rulings?.[rulingCount++];
      const medical = medicalRuling(command.ruling);
      if (!expected || (medical && reviewed) || expected.key !== commandKey(career.careerId, command) ||
          !same(command.ruling.at, rulingBoundary(state)) || !same(receipt.cursor, state.rng) ||
          !verifyRulingReviews(command.ruling, load, state, collector, expected.reviews)) invalid();
      if (command.ruling.kind === 'medical-continued') state = applyMedicalContinuation(state, expected.reviews);
      if (terminalRuling(command.ruling) && state.seq > 0) partial = collector.interrupt(state);
      if (medical) reviewed = true;
      continue;
    }
    if (!reviewed && hasMedicalReview(load, state)) invalid();
    if (isMatchTactic(command)) {
      if (command.seq !== state.seq || command.timeMs !== state.timeMs || !same(receipt.cursor, state.rng)) invalid();
      state = applyTactic(state, command.side, command.template);
      continue;
    }
    const from = state;
    const goal = command.boundary;
    if (!goal || goal.fromSeq !== state.seq || goal.toSeq <= state.seq ||
        (command.type === 'complete-match' && (command.awards.length || command.stimuli.length))) invalid();
    while (state.seq < goal.toSeq) {
      if (state.phase === 'finished' || !reviewed && hasMedicalReview(load, state) || steps++ >= PARAMETERS.maxSteps) invalid();
      const next = stepCompetition(state, { samples: false });
      collector.accept(next.events);
      state = next.state;
    }
    const expected = load.receipts[cursor++];
    const checked = collector.checkpoint(state);
    if (!same(goal, matchBoundary(from, state)) || !same(receipt.cursor, state.rng) ||
        expected?.key !== commandKey(career.careerId, command) || !same(expected.proof, matchProof(from.seq, checked, goal))) invalid();
    if (command.type === 'complete-match' && !same(command.result, collector.finish(state).result)) invalid();
  }
  const summary = state.phase === 'finished' ? collector.finish(state) : partial;
  if (cursor !== load.receipts.length || rulingCount !== (load.rulings?.length ?? 0) || !same(collector.checkpoint(state), load.checkpoint) ||
      !same(load.summary, summary)) invalid();
  // Mint only after every real shot, command, adjudication, boundary, RNG
  // cursor, physical load, and final score above have passed.
  evidence?.confirm();
  return remember();
}

export function findConfirmedRulingLoad(snapshot, receipt) {
  const { matchId, ruling } = receipt.command;
  if (!terminalRuling(ruling) || !ruling.at?.seq) return null;
  validateMatchLoadHistory(snapshot, matchId);
  const load = snapshot.loads[matchId];
  if (load?.summary?.disposition !== 'interrupted') throw new RangeError('unconfirmed adjudicated match evidence');
  return load.summary;
}

export function findConfirmedMatchLoad(snapshot, m1Receipt) {
  const { career } = snapshot, { command } = m1Receipt;
  const load = snapshot.loads[command.matchId];
  const receipt = load?.receipts.at(-1);
  if (command.type !== 'complete-match' || !load?.summary ||
      receipt?.key !== commandKey(career.careerId, command) || !boundToCareer(career, load.checkpoint) ||
      !same(receipt.proof.prefix, load.checkpoint.prefix) || !same(receipt.proof.cursor, m1Receipt.cursor)) {
    throw new RangeError('missing confirmed match load');
  }
  const { state, collector } = readCheckpoint(load.checkpoint);
  const summary = collector.finish(state);
  if (!same(load.summary, summary) || !same(summary.result, command.result) ||
      !same(state.rng, m1Receipt.cursor) || summary.toDraw !== command.fromDraw + command.draws ||
      (command.boundary && (!same(command.boundary, matchBoundary({ seq: receipt.proof.fromSeq }, state)) ||
        !same(receipt.proof.tactics, tacticsProof(state))))) {
    throw new RangeError('invalid confirmed match load');
  }
  return summary;
}

export function prepareLoadSegment(snapshot, matchId, { transactionId, revision, stop = 'draw-limit', capture = false }) {
  if (!stops.includes(stop) || typeof capture !== 'boolean') throw new TypeError('invalid match segment options');
  const { career } = snapshot, load = snapshot.loads[matchId];
  const match = entityFor(career,'matches',matchId);
  if (match?.status !== 'live') throw new RangeError('match is ' + match?.status);
  const { initial, collector, boundary } = readConfirmedMatchBoundary(snapshot, matchId);
  if (awaitingMedicalReview(load, initial)) throw new RangeError('match requires a confirmed medical review');
  const manual = initial.tactics.some(tactic => tactic.mode === 'manual');
  const scoped = boundary || stop !== 'draw-limit' || manual || load.medical;
  const batches = capture ? [] : null;
  // One engine step ends on an actual eligible boundary, including a paired
  // flight-end and its resulting stroke. Never bisect that pair.
  let state = initial;
  for (let steps = 0; state.phase !== 'finished'; steps++) {
    if (steps >= PARAMETERS.maxSteps) throw new RangeError('match segment safety limit');
    const next = stepCompetition(state, { samples: capture });
    if (next.state.rng.draws - initial.rng.draws > MAX_DRAWS) {
      if (state.rng.draws === initial.rng.draws) throw new RangeError('one match step exceeds M1 draw limit');
      break;
    }
    collector.accept(next.events);
    if (batches) batches.push(next.events);
    state = next.state;
    if (awaitingMedicalReview(load, state) || (state.interval && (manual || stop === 'interval')) || (stop === 'flight' && state.phase === 'flight') ||
        (stop === 'point' && next.events.some(event => event.kind === 'point'))) break;
  }
  const { taskId, rulesetId, parametersId } = state;
  const fromDraw = initial.rng.draws, draws = state.rng.draws - fromDraw;
  const summary = state.phase === 'finished' ? collector.finish(state) : null;
  const { value: command, error } = normalizeCommand(career.careerId,
    { type: summary ? 'complete-match' : 'checkpoint-match', matchId, rulesetId, parametersId, fromDraw, draws,
      ...(scoped ? { boundary: matchBoundary(initial, state) } : {}),
      ...(summary ? { result: summary.result, awards: [], stimuli: [] } : {}) });
  if (error) throw new RangeError(error);
  return { careerId: career.careerId, taskId, transactionId, parentRevision: career.revision, revision, command,
    fromSeq: initial.seq, checkpoint: collector.checkpoint(state), summary,
    ...(stop !== 'draw-limit' ? { stop } : {}), ...(batches ? { initial, batches } : {}) };
}

export function commitLoadTactic(snapshot, matchId, { side, template, transactionId, revision, expectedSeq }) {
  const { career } = snapshot, current = snapshot.loads[matchId]?.checkpoint.state;
  const existing = receiptById(career,transactionId);
  const seq = expectedSeq ?? current?.seq;
  if (existing) {
    const command = existing.command;
    return isMatchTactic(command) && command.matchId === matchId && command.side === side &&
      command.template === template && (expectedSeq === undefined || expectedSeq === command.seq)
      ? { status: 'already-processed', revision: existing.revision } : reject('transaction-conflict');
  }
  const confirmed = receiptsForMatch(career,matchId).find(row => isMatchTactic(row.command) &&
    row.command.matchId === matchId && row.command.seq === seq && row.command.side === side);
  if (confirmed) return confirmed.command.template === template
    ? { status: 'already-processed', revision: confirmed.revision } : reject('tactic-conflict');
  if (current?.seq !== seq) return reject('stale-tactic-boundary');
  let next, collector;
  try {
    const live = readConfirmedMatchBoundary(snapshot, matchId);
    if (entityFor(career,'matches',matchId)?.status !== 'live' ||
        awaitingMedicalReview(snapshot.loads[matchId], live.initial)) return reject('match-awaiting-ruling');
    if (!live.boundary) return reject('missing-tactic-boundary');
    collector = live.collector;
    next = applyTactic(live.initial, side, template);
  } catch {
    return reject('invalid-tactic');
  }
  const command = { type: 'set-match-tactic', matchId, rulesetId: next.rulesetId, parametersId: next.parametersId,
    fromDraw: next.rng.draws, seq: next.seq, timeMs: next.timeMs, side, template };
  const accepted = applyCurrentTransaction(career, { careerId: career.careerId, transactionId, parentRevision: career.revision,
    revision, command },snapshot.tournamentExecution);
  if (accepted.status !== 'accepted') return accepted;
  const load = { ...snapshot.loads[matchId], checkpoint: collector.checkpoint(next) };
  return { status: 'accepted', revision, snapshot: { ...snapshot, career: accepted.state,
    loads: { ...snapshot.loads, [matchId]: load } } };
}

// The adapter replaces one isolated whole snapshot. This sample deliberately
// exposes an unconfirmed-write result. A retry resolves it from the receipt.
export function submitLoadSegment(adapter, segment) {
  return applySegment(adapter.read(), segment, next => adapter.write(next), false);
}

// The fresh segment is generated and applied synchronously, without crossing
// an untrusted adapter or taking result data from the caller. Captured view
// data must never alias the authoritative checkpoint, even in this fast path.
export function advanceLoadSegment(before, matchId, options) {
  const segment = prepareLoadSegment(before, matchId, options);
  let snapshot = before;
  const result = applySegment(before, segment, next => { snapshot = next; }, true);
  if (result.status !== 'accepted' || !segment.batches) return { ...result, snapshot };
  const clip = { initial: segment.initial, state: structuredClone(segment.checkpoint.state), batches: segment.batches };
  return { ...result, snapshot, clip };
}

function applySegment(before, segment, write, local) {
  const { career } = before;
  if (career.careerId !== segment.careerId) return reject('wrong-career');
  const { value: command, error } = normalizeCommand(career.careerId, segment.command);
  if (error || !['checkpoint-match', 'complete-match'].includes(command?.type)) return reject('invalid-load-command');
  const row = before.loads[command.matchId];
  if (!row || !segment.checkpoint?.state) return reject('missing-load-checkpoint');
  const key = commandKey(career.careerId, command);
  const byId = receiptById(career,segment.transactionId);
  if (byId && commandKey(career.careerId, byId.command) !== key) return reject('transaction-conflict');
  const m1Receipt = receiptsForMatch(career,command.matchId).find(receipt =>
    commandKey(career.careerId, receipt.command) === key);
  const known = row.receipts.find(receipt => receipt.key === key);
  const proof = matchProof(segment.fromSeq, segment.checkpoint, command.boundary);
  if (known || m1Receipt) {
    if (!known || !m1Receipt || segment.taskId !== row.checkpoint.state.taskId ||
        !sameCommand(m1Receipt.command, command) || !same(known.proof, proof) ||
        (command.type === 'complete-match' && !same(row.summary, segment.summary))) return reject('load-receipt-conflict');
    return { status: 'already-processed', revision: m1Receipt.revision };
  }
  if (career.revision !== segment.parentRevision) return reject('stale-parent');
  if (row.summary || segment.fromSeq !== row.checkpoint.state.seq ||
      command.fromDraw !== row.checkpoint.state.rng.draws || !boundToCareer(career, row.checkpoint)) {
    return reject('load-parent-conflict');
  }
  let expected;
  try {
    // Validate only the proposed deterministic slice against the confirmed
    // joint checkpoint. A legal-looking RNG cursor alone cannot authorize totals.
    expected = local ? segment : prepareLoadSegment(before, command.matchId, { ...segment, capture: false });
  } catch {
    return reject('invalid-load-checkpoint');
  }
  if (expected.taskId !== segment.taskId || !sameCommand(expected.command, command) ||
      !same(expected.checkpoint, segment.checkpoint) || !same(expected.summary, segment.summary)) {
    return reject('load-boundary-conflict');
  }
  const { checkpoint, summary } = expected;
  const { state } = checkpoint;
  const request = { careerId: segment.careerId, transactionId: segment.transactionId,
    parentRevision: segment.parentRevision, revision: segment.revision, command };
  const accepted = applyCurrentTransaction(career,request,local);
  if (accepted.status !== 'accepted') return accepted;
  const storedTask = accepted.state.settlement.tasks.find(task => task.id === state.taskId);
  if (!same(storedTask?.cursor, state.rng)) return reject('cursor-proof-conflict');
  let week = before.week;
  if (summary && week) {
    try {
      const applied = applyWeekMatch(week, summary);
      if (applied.status !== 'accepted') return reject('training-week-conflict');
      week = applied.week;
    } catch {
      return reject('training-week-conflict');
    }
  }
  const loads = { ...before.loads, [command.matchId]: { checkpoint,
    receipts: [...row.receipts, { key, proof: structuredClone(matchProof(expected.fromSeq, checkpoint, command.boundary)) }],
    ...(row.origin || (command.boundary && segment.fromSeq === 0)
      ? { origin: row.origin ?? structuredClone(row.checkpoint) } : {}), summary,
    ...(row.medical ? { medical: row.medical } : {}), ...(row.rulings ? { rulings: row.rulings } : {}) } };
  try {
    write({ ...before, career: accepted.state, loads, ...(week ? { week } : {}) });
  } catch {
    return { status: 'unconfirmed-write' };
  }
  return { status: 'accepted', revision: accepted.state.revision };
}
