import { isCareerId, isPairId, isToken, readEntitySerial } from './identity.js';
import { createRandomCursor, deriveTaskStream, RNG_ALGORITHM, isRngState } from './random.js';
import { compareStamps, isAbsoluteWeek, isAtOrBeforeClock, isClock, isCommitStamp, proposeNextWeek } from './time.js';
import { isMatchRuling, resultingMatchStatus, rulingFitsMatch, terminalRuling, validMatchRuling } from './match-rulings.js';

const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const code = value => typeof value === 'string' && /^[a-z][a-z0-9._/-]{0,127}$/.test(value) &&
  value.split('/').every(segment => segment !== '' && segment !== '.' && segment !== '..');
export const isRecord = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
export const exact = (value, fields) => isRecord(value) && Object.keys(value).length === fields.length &&
  fields.every(field => Object.hasOwn(value, field));
export const validSeedContext = value => exact(value, ['worldSnapshotId', 'futureSeed']) &&
  typeof value.worldSnapshotId === 'string' && /^[a-zA-Z0-9:._/-]{1,160}$/.test(value.worldSnapshotId) &&
  isToken(value.futureSeed);

export function awardEntitlementKey(careerId, matchId, beneficiary, slot = 'default') {
  const validBeneficiary = beneficiary?.kind === 'athlete'
    ? readEntitySerial(careerId, 'athlete', beneficiary.id) !== null
    : beneficiary?.kind === 'pair' && isPairId(careerId, beneficiary.id);
  if (readEntitySerial(careerId, 'match', matchId) === null || !validBeneficiary || !code(slot)) return null;
  return JSON.stringify([careerId, 'personal-award', 'match', matchId, beneficiary.kind, beneficiary.id, slot]);
}

export const matchTaskId = matchId => 'task:' + matchId;
export const isWeekAdvance = command => command.type === 'advance-development-week';
export const isMatchTactic = command => command.type === 'set-match-tactic';
export const isMatchControl = command => isMatchTactic(command) || isMatchRuling(command);
export function commandKey(careerId, command) {
  if (isWeekAdvance(command)) return JSON.stringify([careerId, command.type, command.absoluteWeek]);
  if (isMatchTactic(command)) return JSON.stringify([careerId, command.type, command.matchId, command.seq, command.side]);
  if (isMatchRuling(command)) return JSON.stringify([careerId, command.type, command.matchId,
    terminalRuling(command.ruling) ? 'terminal' : command.ruling.kind, ...(terminalRuling(command.ruling) ? [] : [command.ruling.at.seq])]);
  if (command.type === 'checkpoint-match' && command.boundary) {
    return JSON.stringify([careerId, command.type, command.matchId, 'boundary-v1', command.boundary.fromSeq]);
  }
  return JSON.stringify(command.type === 'checkpoint-match'
    ? [careerId, command.type, command.matchId, command.fromDraw]
    : [careerId, command.type, command.matchId]);
}
const byKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
const logicalTime = value => Number.isFinite(value) && value >= 0 && value <= 5e8;
const intervals = ['mid-game', 'between-games'];
const boundaryFields = ['version', 'fromSeq', 'toSeq', 'timeMs', 'phase', 'interval'];

export function validMatchContinuation(command, prior) {
  if (isMatchTactic(command)) return prior?.boundary?.phase === 'setup' &&
    prior.boundary.interval !== null && command.seq === prior.boundary.toSeq && command.timeMs === prior.boundary.timeMs;
  if (!command.boundary) return !prior?.boundary;
  if (prior?.type === 'start-match') return command.boundary.fromSeq === 0;
  return !prior?.boundary ||
    (command.boundary.fromSeq === prior.boundary.toSeq && command.boundary.timeMs >= prior.boundary.timeMs);
}

export function normalizeCommand(careerId, input) {
  const type = input?.type;
  if (type === 'advance-development-week') {
    return exact(input, ['type', 'absoluteWeek', 'parametersId']) && isCareerId(careerId) &&
      isAbsoluteWeek(input.absoluteWeek) && input.absoluteWeek < Number.MAX_SAFE_INTEGER && code(input.parametersId)
      ? { value: { type, absoluteWeek: input.absoluteWeek, parametersId: input.parametersId } } : { error: 'invalid-command' };
  }
  const fields = ['type', 'matchId', 'rulesetId', 'parametersId'];
  if (type === 'rule-match') fields.push('fromDraw', 'ruling');
  if (type === 'set-match-tactic') fields.push('fromDraw', 'seq', 'timeMs', 'side', 'template');
  if (type === 'checkpoint-match' || type === 'complete-match') fields.push('fromDraw', 'draws');
  if (type === 'complete-match') fields.push('result', 'awards', 'stimuli');
  if ((type === 'checkpoint-match' || type === 'complete-match') && Object.hasOwn(input, 'boundary')) fields.push('boundary');
  if (!['start-match', 'checkpoint-match', 'complete-match', 'set-match-tactic', 'rule-match'].includes(type) || !exact(input, fields) ||
      readEntitySerial(careerId, 'match', input.matchId) === null || !code(input.rulesetId) || !code(input.parametersId)) {
    return { error: 'invalid-command' };
  }
  const { matchId, rulesetId, parametersId, fromDraw, draws } = input;
  const value = { type, matchId, rulesetId, parametersId };
  if (type === 'start-match') return { value };
  if (type === 'rule-match') return validMatchRuling(input.ruling) &&
    (input.ruling.at === null ? fromDraw === null : nonnegative(fromDraw))
    ? { value: { ...value, fromDraw, ruling: structuredClone(input.ruling) } } : { error: 'invalid-ruling' };
  if (type === 'set-match-tactic') {
    const { seq, timeMs, side, template } = input;
    return nonnegative(fromDraw) && nonnegative(seq) && seq > 0 && logicalTime(timeMs) && [0, 1].includes(side) && code(template)
      ? { value: { ...value, fromDraw, seq, timeMs, side, template } } : { error: 'invalid-command' };
  }
  const { boundary } = input;
  if (fields.includes('boundary')) {
    if (!exact(boundary, boundaryFields) || boundary.version !== 1 || !nonnegative(boundary.fromSeq) ||
        !nonnegative(boundary.toSeq) || boundary.toSeq <= boundary.fromSeq || !logicalTime(boundary.timeMs) ||
        !(type === 'complete-match' ? boundary.phase === 'finished' : ['serve', 'flight', 'setup'].includes(boundary.phase)) ||
        (boundary.interval !== null && (boundary.phase !== 'setup' || !intervals.includes(boundary.interval)))) return { error: 'invalid-command' };
  }
  if (!nonnegative(fromDraw) || !nonnegative(draws) || draws > 1024 ||
      !Number.isSafeInteger(fromDraw + draws) || (type === 'checkpoint-match' && draws === 0 && !boundary)) {
    return { error: 'invalid-command' };
  }
  Object.assign(value, { fromDraw, draws });
  if (boundary) value.boundary = Object.fromEntries(boundaryFields.map(field => [field, boundary[field]]));
  if (type === 'checkpoint-match') return { value };
  const { result, awards, stimuli } = input;
  if (!exact(result, ['winnerSide', 'games']) || ![0, 1].includes(result.winnerSide) ||
      !Array.isArray(result.games) || result.games.length < 1 || result.games.length > 3 ||
      !Array.from(result.games).every(game => Array.isArray(game) && game.length === 2 && Array.from(game).every(nonnegative)) ||
      !Array.isArray(awards) || awards.length > 16 || !Array.isArray(stimuli) || stimuli.length > 16) return { error: 'invalid-command' };
  const normalizedAwards = [];
  const normalizedStimuli = [];
  const keys = new Set();
  for (const row of awards) {
    if (!exact(row, ['beneficiary', 'slot', 'amountMinor', 'currency']) ||
        !exact(row.beneficiary, ['kind', 'id']) || typeof row.slot !== 'string' ||
        !nonnegative(row.amountMinor) || typeof row.currency !== 'string' || !/^[A-Z]{3}$/.test(row.currency)) return { error: 'invalid-command' };
    const key = awardEntitlementKey(careerId, matchId, row.beneficiary, row.slot);
    if (key === null) return { error: 'invalid-command' };
    if (keys.has(key)) return { error: 'duplicate-entitlement' };
    keys.add(key);
    normalizedAwards.push({ key, row: { beneficiary: { kind: row.beneficiary.kind, id: row.beneficiary.id },
      slot: row.slot, amountMinor: row.amountMinor, currency: row.currency } });
  }
  for (const row of stimuli) {
    if (!exact(row, ['athleteId', 'kind', 'units']) || readEntitySerial(careerId, 'athlete', row.athleteId) === null ||
        typeof row.kind !== 'string' || !/^qa-[a-z0-9-]{1,40}$/.test(row.kind) || !nonnegative(row.units)) return { error: 'invalid-command' };
    const key = JSON.stringify([row.athleteId, row.kind]);
    if (keys.has(key)) return { error: 'duplicate-stimulus' };
    keys.add(key);
    normalizedStimuli.push({ key, row: { athleteId: row.athleteId, kind: row.kind, units: row.units } });
  }
  Object.assign(value, {
    result: { winnerSide: result.winnerSide, games: result.games.map(game => [...game]) },
    awards: normalizedAwards.sort(byKey).map(item => item.row),
    stimuli: normalizedStimuli.sort(byKey).map(item => item.row),
  });
  return { value };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const sameCommand = (a, b) => same(a, b);
const sameStamp = (a, b) => a?.order === b?.order && a?.absoluteWeek === b?.absoluteWeek;
export const validCursor = value => exact(value, ['state', 'draws']) && isRngState(value.state) && nonnegative(value.draws);

// Snapshot-boundary audit. Chronological receipts reconstruct progress counters and bind product rows.
export function validateSettlement(career, byKind, add, replay) {
  const data = career.settlement;
  const { careerId, clock } = career;
  if (!isCareerId(careerId) || !isClock(clock) || !exact(data, ['version', 'seedContext', 'initial', 'tasks', 'receipts']) ||
      data.version !== 2 || !validSeedContext(data.seedContext) || !Array.isArray(data.tasks) || !Array.isArray(data.receipts) ||
      !exact(data.initial, ['matchIds', 'awardIds', 'historyIds'])) {
    add('invalid-settlement', 'settlement');
    return;
  }
  const initialIds = (field, kind, condition = () => true) => {
    const items = data.initial[field];
    if (!Array.isArray(items)) { add('invalid-initial-history', 'settlement.initial.' + field); return new Set(); }
    const result = new Set();
    for (const id of items) {
      const row = byKind.get(kind).get(id);
      if (!row || !condition(row) || result.has(id)) add('invalid-initial-history', 'settlement.initial.' + field);
      else result.add(id);
    }
    return result;
  };
  const initialMatches = initialIds('matchIds', 'match', row => row.status === 'completed');
  const authorizedAwards = initialIds('awardIds', 'award', row => initialMatches.has(row.matchId));
  const authorizedHistory = initialIds('historyIds', 'history', row =>
    row.source?.kind !== 'match' || initialMatches.has(row.source.id));
  const progress = new Map();
  const keys = new Set(), ids = new Set(), revisions = new Set();
  let previous;
  let liveTasks = 0;
  const rulings = new Map();
  for (const [i, receipt] of data.receipts.entries()) {
    const path = 'settlement.receipts.' + i;
    if (!exact(receipt, ['transactionId', 'parentRevision', 'revision', 'at', 'command', 'effects', 'cursor']) ||
        ![receipt.transactionId, receipt.parentRevision, receipt.revision].every(isToken) || !isCommitStamp(receipt.at) ||
        !isAtOrBeforeClock(receipt.at, clock)) { add('invalid-receipt', path); continue; }
    const command = normalizeCommand(careerId, receipt.command).value;
    if (!command || (isWeekAdvance(command) || isMatchRuling(command) && command.ruling.at === null
      ? receipt.cursor !== null : !validCursor(receipt.cursor))) {
      add('invalid-receipt', path); continue;
    }
    const key = commandKey(careerId, command);
    if (!previous) revisions.add(receipt.parentRevision);
    if (keys.has(key) || ids.has(receipt.transactionId) || revisions.has(receipt.revision) ||
        (previous && (receipt.parentRevision !== previous.revision || compareStamps(receipt.at, previous.at) <= 0 ||
          receipt.at.absoluteWeek !== previous.at.absoluteWeek + Number(isWeekAdvance(previous.command))))) {
      add('receipt-chain-conflict', path);
    }
    keys.add(key);
    ids.add(receipt.transactionId);
    revisions.add(receipt.revision);
    previous = receipt;
    if (isWeekAdvance(command)) {
      if (receipt.effects !== null || command.absoluteWeek !== receipt.at.absoluteWeek || liveTasks !== 0) {
        add('invalid-week-advance', path);
      }
      continue;
    }
    const match = byKind.get('match').get(command.matchId);
    const event = byKind.get('event').get(match?.eventId);
    if (!event || command.rulesetId !== event.rulesetId || command.parametersId !== event.parametersId ||
        receipt.at.absoluteWeek !== event.absoluteWeek) { add('invalid-task-source', path); continue; }
    if (command.type === 'start-match') {
      if (receipt.effects !== null) add('unexpected-receipt-effects', path);
      const seed = replay ? deriveTaskStream(data.seedContext, 'match', matchTaskId(match.id)) : null;
      if (initialMatches.has(match.id) || rulings.has(match.id) || progress.has(match.id) || receipt.cursor.draws !== 0 || (seed && seed.state !== receipt.cursor.state)) {
        add('invalid-checkpoint-cursor', path + '.cursor');
      }
      progress.set(command.matchId, { cursor: receipt.cursor, status: 'live', physical: command,
        replay: seed ? createRandomCursor(RNG_ALGORITHM, seed) : null });
      liveTasks++;
      continue;
    }
    const task = progress.get(command.matchId);
    if (isMatchRuling(command)) {
      const priorStatus = task?.status ?? (rulings.has(match.id) || initialMatches.has(match.id) ? 'adjudicated' : 'planned');
      if (!rulingFitsMatch(command.ruling, priorStatus, task?.physical) || receipt.effects !== null ||
          (task && (command.fromDraw !== task.cursor.draws || !same(receipt.cursor, task.cursor)))) {
        add('ruling-progress-conflict', path);
        continue;
      }
      const status = resultingMatchStatus(command.ruling);
      if (task) {
        task.status = status;
        if (terminalRuling(command.ruling)) liveTasks--;
      }
      if (status !== 'live') rulings.set(match.id, { status, ruling: command.ruling, at: receipt.at });
      else rulings.delete(match.id);
      continue;
    }
    if (!task || task.status !== 'live' || command.fromDraw !== task.cursor.draws || !validMatchContinuation(command, task.physical)) {
      add('task-progress-conflict', path); continue;
    }
    const draws = command.draws ?? 0;
    if (task.replay) {
      for (let i = 0; i < draws; i++) task.replay.uint32();
      if (task.replay.snapshot().state !== receipt.cursor.state) add('invalid-checkpoint-cursor', path + '.cursor');
    }
    if (receipt.cursor.draws !== command.fromDraw + draws ||
        (draws === 0 && receipt.cursor.state !== task.cursor.state)) add('invalid-checkpoint-cursor', path + '.cursor');
    task.cursor = receipt.cursor;
    if (isMatchTactic(command)) {
      if (receipt.effects !== null) add('unexpected-receipt-effects', path);
      continue;
    }
    task.physical = command;
    if (command.type === 'checkpoint-match') {
      if (receipt.effects !== null) add('unexpected-receipt-effects', path);
      continue;
    }
    task.status = 'completed';
    liveTasks--;
    const effects = receipt.effects;
    const entrants = (Array.isArray(match.entryIds) ? match.entryIds : [])
      .map(id => byKind.get('entry').get(id)?.entrant);
    const athletes = new Set(Array.isArray(match.snapshots) ? match.snapshots.map(row => row?.athleteId) : []);
    if (match.status !== 'completed' || !sameStamp(match.at, receipt.at) ||
        match.result?.winnerSide !== command.result.winnerSide || !same(match.result?.games, command.result.games) ||
        command.stimuli.some(row => !athletes.has(row.athleteId)) || !exact(effects, ['awards', 'history']) ||
        !Array.isArray(effects.awards) || effects.awards.length !== command.awards.length ||
        !Array.isArray(effects.history) || effects.history.length !== entrants.length) { add('invalid-completion-effects', path); continue; }
    for (const [j, item] of command.awards.entries()) {
      const row = byKind.get('award').get(effects.awards[j]);
      if (!row || row.matchId !== match.id || row.slot !== item.slot || row.amountMinor !== item.amountMinor ||
          row.currency !== item.currency || row.beneficiary?.id !== item.beneficiary.id ||
          row.beneficiary?.kind !== item.beneficiary.kind || !sameStamp(row.at, receipt.at) || authorizedAwards.has(row.id)) {
        add('invalid-completion-award', path);
      } else authorizedAwards.add(row.id);
    }
    for (const [j, entrant] of entrants.entries()) {
      const row = byKind.get('history').get(effects.history[j]);
      if (!row || row.source?.kind !== 'match' || row.source?.id !== match.id || row.subject?.kind !== entrant?.kind ||
          row.subject?.id !== entrant?.id || !sameStamp(row.at, receipt.at) || authorizedHistory.has(row.id)) {
        add('invalid-completion-history', path);
      } else authorizedHistory.add(row.id);
    }
  }
  if (previous) {
    const expectedClock = isWeekAdvance(previous.command)
      ? proposeNextWeek({ absoluteWeek: previous.command.absoluteWeek, lastEventOrder: previous.at.order })
      : { absoluteWeek: previous.at.absoluteWeek, lastEventOrder: previous.at.order };
    if (career.revision !== previous.revision || career.parentRevision !== previous.parentRevision ||
        clock.absoluteWeek !== expectedClock.absoluteWeek || clock.lastEventOrder !== expectedClock.lastEventOrder) {
      add('settlement-head-mismatch', 'settlement.receipts');
    }
  }
  const matches = new Set();
  for (const [i, task] of data.tasks.entries()) {
    const match = byKind.get('match').get(task?.matchId);
    const event = byKind.get('event').get(match?.eventId);
    const expected = progress.get(task?.matchId);
    if (!exact(task, ['id', 'matchId', 'rulesetId', 'parametersId', 'algorithmId', 'cursor']) ||
        matches.has(task.matchId) || !event || !expected || task.id !== matchTaskId(match.id) ||
        task.rulesetId !== event.rulesetId || task.parametersId !== event.parametersId ||
        task.algorithmId !== RNG_ALGORITHM || !validCursor(task.cursor) || task.cursor.draws !== expected.cursor.draws ||
        match.status !== expected.status) add('invalid-match-task', 'settlement.tasks.' + i);
    else {
      matches.add(task.matchId);
      if (task.cursor.state !== expected.cursor.state) add('task-cursor-mismatch', 'settlement.tasks.' + i + '.cursor');
    }
  }
  if (matches.size !== progress.size) add('missing-match-task', 'settlement.tasks');
  for (const match of byKind.get('match').values()) {
    if (['live', 'suspended'].includes(match.status) && !matches.has(match.id)) add('untracked-live-match', 'settlement.tasks');
    if (match.status === 'completed' && !initialMatches.has(match.id) && progress.get(match.id)?.status !== 'completed') {
      add('unreceipted-match', 'settlement.receipts');
    }
    const recorded = rulings.get(match.id);
    if ((recorded || match.ruling) && (recorded?.status !== match.status || !same(recorded?.ruling, match.ruling) ||
        !sameStamp(recorded?.at, match.at))) add('unreceipted-ruling', 'settlement.receipts');
  }
  if (authorizedAwards.size !== byKind.get('award').size) add('unreceipted-award', 'entities.awards');
  if (authorizedHistory.size !== byKind.get('history').size) add('unreceipted-match-history', 'entities.history');
}
