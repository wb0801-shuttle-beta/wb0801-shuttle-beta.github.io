import { applyCurrentTransaction, receiptById, receiptsForMatch } from '../core/transactions.js';
import { commandKey, matchTaskId, normalizeCommand, sameCommand } from '../core/transaction-data.js';
import { MATCH_RULING_VERSION, rulingBoundary, rulingFitsMatch, terminalRuling } from '../core/match-rulings.js';
import { readConfirmedMatchBoundary, validateMatchLoadHistory } from '../training/settlement.js';
import { applyMedicalContinuation, awaitingMedicalReview, createMedicalMatchContext, evaluateMatchMedicalReview, latestAcuteInjury,
  mandatoryRetirementSides, medicalRestrictions, medicalRuling, reportedInjuries, verifyRulingReviews } from '../training/medical-match.js';
import { applyWeekMatch } from '../training/week.js';

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const reject = code => ({ status: 'rejected', code });
const invalidRuling = () => { throw new RangeError('invalid competition ruling'); };

export function loadReview(snapshot, matchId) {
  const match = snapshot.career.entities.matches.find(row => row.id === matchId);
  if (match?.status !== 'live') return null;
  const { initial, collector } = readConfirmedMatchBoundary(snapshot, matchId);
  const load = snapshot.loads[matchId];
  if (!awaitingMedicalReview(load, initial)) return null;
  const reviews = evaluateMatchMedicalReview(load, initial, collector);
  const forced = mandatoryRetirementSides(reviews);
  return { boundary: rulingBoundary(initial), injuries: reviews.filter(row => row.episode).map(row => ({
    athleteId: row.athleteId, side: row.side, region: row.episode.region, severity: row.episode.severity,
  })), mustRetire: forced.size > 0, mandatorySide: forced.size === 1 ? [...forced][0] : null };
}

export function prepareMatchRuling(snapshot, input) {
  const { career } = snapshot;
  const { matchId, kind, officialId, reason, side, transactionId, revision } = input;
  const match = career.entities.matches.find(item => item.id === matchId);
  if (!match || !['planned', 'live', 'suspended'].includes(match.status)) invalidRuling();
  if (snapshot.activity && !snapshot.activity.matchIds.includes(matchId)) invalidRuling();
  const event = career.entities.events.find(item => item.id === match.eventId);
  const prior = career.settlement.receipts.findLast(row => row.command.matchId === matchId &&
    ['start-match', 'checkpoint-match', 'complete-match'].includes(row.command.type));
  const load = snapshot.loads[matchId];
  const { initial, collector } = match.status === 'planned' ? {} : readConfirmedMatchBoundary(snapshot, matchId);
  if (initial) validateMatchLoadHistory(snapshot, matchId);
  if (!initial && reason === 'medical-ineligible') {
    const registration = career.entities.registrations.find(row => row.id === match.entryIds[side]);
    const entrant = registration?.entrant;
    const ids = entrant?.kind === 'athlete' ? [entrant.id] :
      career.entities.pairs.find(pair => pair.id === entrant?.id)?.athleteIds ?? [];
    if (!ids.some(athleteId => {
      const tracked = snapshot.development?.athletes.find(row => row.athleteId === athleteId);
      const acute = latestAcuteInjury(snapshot, athleteId, event.absoluteWeek);
      return tracked && medicalRestrictions(tracked.health, acute, false).stage !== 'healthy';
    })) invalidRuling();
  }
  const at = initial ? rulingBoundary(initial) : null;
  const medical = medicalRuling({ kind });
  const reviews = medical && initial && awaitingMedicalReview(load, initial) ? evaluateMatchMedicalReview(load, initial, collector) : [];
  if (medical && (!reviews.length || !same(load.medical, createMedicalMatchContext(snapshot, load.origin.state)))) invalidRuling();
  const ruling = { version: MATCH_RULING_VERSION, kind, reason, officialId, side, at, medical: reportedInjuries(reviews) };
  const { value: command } = normalizeCommand(career.careerId, {
    type: 'rule-match', matchId, rulesetId: event.rulesetId, parametersId: event.parametersId,
    fromDraw: initial?.rng.draws ?? null, ruling,
  });
  if (!command || !rulingFitsMatch(ruling, match.status, prior?.command) ||
      !verifyRulingReviews(ruling, load, initial, collector, reviews)) invalidRuling();
  const summary = initial?.seq && terminalRuling(ruling) ? collector.interrupt(initial) : null;
  return { careerId: career.careerId, transactionId, parentRevision: career.revision, revision, command, reviews, summary };
}

export function submitMatchRuling(adapter, proposal) {
  return commitRuling(adapter,proposal,false);
}

// The current draw's disposition is generated and verified in this call.
// A submitted receipt is never accepted by this path.
export function decideMatchRuling(snapshot,input){
  const proposal=prepareMatchRuling(snapshot,input);
  let next=snapshot;
  const result=commitRuling({read:()=>snapshot,write:value=>{next=value}},proposal,true);
  return {...result,snapshot:next};
}

function commitRuling(adapter, proposal, local) {
  const before = adapter.read(), { career } = before;
  if (career.careerId !== proposal?.careerId) return reject('wrong-career');
  const { value: command } = normalizeCommand(career.careerId, proposal.command);
  if (command?.type !== 'rule-match') return reject('invalid-ruling-command');
  const { matchId, ruling } = command;
  const key = commandKey(career.careerId, command);
  const byId = receiptById(career,proposal.transactionId);
  if (byId && commandKey(career.careerId, byId.command) !== key) return reject('transaction-conflict');
  const known = byId ?? receiptsForMatch(career,matchId).find(row =>
    commandKey(career.careerId, row.command) === key);
  const load = before.loads[matchId];
  if (known) {
    const record = load?.rulings?.find(row => row.key === key);
    if (!sameCommand(known.command, command) || !same(record?.reviews ?? [], proposal.reviews) ||
        !same(terminalRuling(ruling) ? load?.summary ?? null : null, proposal.summary)) return reject('ruling-proof-conflict');
    return { status: 'already-processed', revision: known.revision };
  }
  if (career.revision !== proposal.parentRevision) return reject('stale-parent');
  let expected;
  try { expected = local ? proposal : prepareMatchRuling(before, { ...ruling, ...proposal, matchId }); } catch { return reject('invalid-ruling'); }
  if (!local&&!same(expected, proposal)) return reject('ruling-proof-conflict');
  const { careerId, transactionId, parentRevision, revision } = expected;
  const accepted = applyCurrentTransaction(career, { careerId, transactionId, parentRevision, revision, command },before.tournamentExecution);
  if (accepted.status !== 'accepted') return accepted;
  let week = before.week, loads = before.loads;
  if (expected.summary && week) {
    try {
      const applied = applyWeekMatch(week, expected.summary);
      if (applied.status !== 'accepted') return reject('training-week-conflict');
      week = applied.week;
    } catch { return reject('training-week-conflict'); }
  }
  if (load) {
    let checkpoint = load.checkpoint;
    if (ruling.kind === 'medical-continued') {
      const { initial, collector } = readConfirmedMatchBoundary(before, matchId);
      checkpoint = collector.checkpoint(applyMedicalContinuation(initial, expected.reviews));
    }
    loads = { ...loads, [matchId]: { ...load, checkpoint,
      origin: load.origin ?? structuredClone(load.checkpoint), summary: expected.summary,
      rulings: [...(load.rulings ?? []), { key, reviews: structuredClone(expected.reviews) }] } };
  }
  try { adapter.write({ ...before, career: accepted.state, loads, week }); } catch { return { status: 'unconfirmed-write' }; }
  return { status: 'accepted', revision };
}

export function readCompetitionOutcome(snapshot, matchId, { stage } = {}) {
  const match = snapshot.career.entities.matches.find(row => row.id === matchId);
  if (!match) throw new RangeError('unknown match');
  if (!match.ruling && match.status !== 'completed') return null;
  const kind = match.ruling?.kind ?? 'completed';
  const side = match.status === 'completed' ? match.result.winnerSide : match.ruling?.side;
  const winnerEntryId = side === null ? null : match.entryIds[match.status === 'completed' ? side : 1 - side];
  const playedScore = match.status === 'completed' ? { games: match.result.games, points: null, complete: true } :
    match.ruling.at?.seq ? { games: match.ruling.at.games, points: match.ruling.at.points, complete: false } : null;
  const load = snapshot.loads[matchId], settled = snapshot.settledMatches?.[matchId];
  return { matchId, taskId: matchTaskId(matchId), entryIds: [...match.entryIds], kind, winnerEntryId,
    advancerEntryId: stage === 'knockout' ? winnerEntryId : null, rankingDisposition: 'awaiting-event-rules',
    playedScore: structuredClone(playedScore), throughSeq: match.ruling?.at?.seq ?? load?.summary?.throughSeq ?? settled?.summary?.throughSeq ?? 0,
    cursor: structuredClone(load?.checkpoint.cursor ?? settled?.cursor ?? null), lastOfficialRuling: structuredClone(match.ruling ?? null) };
}
