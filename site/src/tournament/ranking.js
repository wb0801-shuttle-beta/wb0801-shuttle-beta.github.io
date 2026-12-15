import {rankSample} from '../checkpoint/olympus-cold.js';
import { openingBest } from '../world/living-history.js';
import { openingCredits } from '../world/mature-history.js';
import { CATEGORIES, createPairId, isPairCategory } from '../core/identity.js';
import { compareStamps, describeWeek, isAbsoluteWeek } from '../core/time.js';
import { exact } from '../core/transaction-data.js';
import { byId, estimatePairs, rankKey, tourTable, worldTable } from './ranking-math.js';
import { individualSettlement, teamSettlement } from './ranking-results.js';
import { ESTIMATE_RULE, TOUR_RULE, WORLD_RULE } from './ranking-rules.js';
import { FULL_WORLD_POLICY } from '../world/policy.js';

const key = value => typeof value === 'string' && /^[a-z0-9][a-z0-9:._/|-]{0,670}$/i.test(value);
const defer = code => ({ status: 'rejected', code });
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const RANKING_SYSTEMS = Object.freeze({
  world: WORLD_RULE, 'world-tour': TOUR_RULE, 'olympic-qualification': 'pending-M8', domestic: 'pending-domestic-rules',
  adjusted: ESTIMATE_RULE, notional: ESTIMATE_RULE, 'career-high': 'published-world-history-v1',
  'protected-admission': 'bwf-commitment-5.3.6-v5.0',
});
const admittedAuthorities = new WeakMap();
const CLUB_PAIR_CUTOFF = 'club-at-close-v1';

export function createRankingAuthority(state, context) {
  const authority = Object.freeze({});
  admittedAuthorities.set(authority, { state, context });
  return authority;
}

export function hasRankingAuthority(authority) {
  return admittedAuthorities.has(authority);
}

export function admissionCredential(authority, edition, project, entrant, athleteIds) {
  const boundary = admittedAuthorities.get(authority);
  return boundary ? rankingForPublication(boundary.state, edition, project.category, entrant.id, athleteIds, boundary.context) : null;
}

export function createRankingState(historyThroughWeek = 0, scope = 'sandbox') {
  if (historyThroughWeek !== 0 && !isAbsoluteWeek(historyThroughWeek)) throw new TypeError('invalid rank history cutoff');
  if (!['sandbox', 'production'].includes(scope)) throw new TypeError('invalid rank scope');
  return { version: 'm53-ranking-v1', scope, historyThroughWeek, settlements: [], adjustments: [], restrictions: [], resultRulings: [], publications: [] };
}

export function cleanRankingCommand(command) {
  const { action } = command;
  if (!exact(command, ['type', 'action']) || !action) return null;
  const { kind } = action;
  const shape = (...fields) => exact(action, ['kind', ...fields]);
  const valid = kind === 'publish' && isAbsoluteWeek(action.week) &&
    (shape('week') || shape('week', 'closedPairCutoff') && action.closedPairCutoff === CLUB_PAIR_CUTOFF) ||
    kind === 'settle-project' && shape('projectId') && key(action.projectId) ||
    kind === 'settle-team' && shape('editionId') && key(action.editionId) ||
    kind === 'adjust' && shape('creditId', 'decisionId', 'points') && key(action.creditId) && key(action.decisionId) &&
      (action.points === null || Number.isSafeInteger(action.points) && action.points >= 0 && action.points <= 200000) ||
    kind === 'void-result' && shape('projectId', 'participantId', 'decisionId') && [action.projectId, action.participantId, action.decisionId].every(key) ||
    kind === 'restrict' && shape('athleteId', 'decisionId', 'startsWeek', 'endsWeek') && key(action.athleteId) && key(action.decisionId) &&
      isAbsoluteWeek(action.startsWeek) && isAbsoluteWeek(action.endsWeek) && action.endsWeek - action.startsWeek >= 52;
  return valid ? { type: 'ranking', action: { ...action } } : null;
}

const creditsOf = rank => rank.settlements.flatMap(row => row.credits);
const fromWeek = (rank, week) => rank.publications.find(row => row.week === week);
const actualAt = (publication, category, entrantId) => publication?.lists[category]?.find(row => row.entrantId === entrantId);
const estimatesAt = (publication, category, pair) => estimatePairs(publication.lists[category], [pair],
  publication.partnerEvidence.filter(row => row.category === category));

function teamValue(publication, category, entrantId, athleteIds) {
  const actual = actualAt(publication, category, entrantId);
  if (actual) return { kind: 'actual', points: actual.points, tournaments: actual.tournaments };
  if (!isPairCategory(category)) return null;
  const estimate = estimatesAt(publication, category, { id: entrantId, athleteIds }).find(row => row.entrantId === entrantId);
  return estimate ? { kind: estimate.kind, points: estimate.points, sourcePairs: estimate.sourcePairs } : null;
}

function changedEvent(id, kind, state, request, at, body, originWeek = at.absoluteWeek) {
  return { id: `${state.careerId}:${id}`, kind, at, transactionId: request.transactionId, revision: request.revision,
    scope: state.rankings.scope, origin: originWeek <= state.rankings.historyThroughWeek ? 'historical' : 'live', ...body };
}

function settlementEvents(state, request, at, record) {
  const event = (id, kind, body) => changedEvent(`${record.id}:${id}`, kind, state, request, at,
    { editionId: record.editionId, category: record.category ?? null, scope: record.scope, ruleId: WORLD_RULE, resultSource: record.source,
      ...body }, record.at.absoluteWeek);
  const events = [event('result', 'result-confirmed', { disposition: record.disposition, settlementId: record.id, creditable: record.admitted })];
  if (record.kind === 'team') {
    for (const row of record.titles) events.push(event(`title:${row.participantId}`, row.title, row));
    for (const match of record.matches) if (['completed', 'retirement-in-match'].includes(match.outcomeKind) && match.tieKind !== 'result-voided') {
      const winner = match.participants.find(row => row.participantId === match.winnerParticipantId);
      if (winner) events.push(event(`win:${match.taskId}`, 'recorded-win', { ...winner, category: match.category, taskId: match.taskId }));
    }
    return events;
  }
  for (const row of record.results) {
    const entrant = { participantId: row.participantId, entrantId: row.entrantId, athleteIds: row.athleteIds,
      placement: row.placement, representative: row.representative, roster: row.roster };
    if (row.validSportingResult && record.disposition === 'champion') events.push(event(`entry:${row.participantId}`, 'valid-event-result', entrant));
    if (row.title) events.push(event(`title:${row.participantId}`, row.title, entrant));
    for (const id of row.winTaskIds) events.push(event(`win:${id}`, 'recorded-win', { ...entrant, taskId: id }));
  }
  return events;
}

function updateRanking(state, rows, proof) {
  return { patch: { rankings: { ...state.rankings, ...rows } }, proof };
}

function settlement(state, request, at, context) {
  const { action } = request.command;
  const rank = state.rankings;
  const id = action.projectId ?? action.editionId;
  if (rank.settlements.some(row => row.id === id)) return defer('result-already-settled');
  const record = action.kind === 'settle-project' ? individualSettlement(state, id, context) : teamSettlement(state, id, context, teamValue);
  if (!record) return defer('confirmed-result-required');
  if (rank.publications.some(pub => pub.asOfWeek >= record.at.absoluteWeek)) return defer('result-past-ranking-cutoff');
  const events = settlementEvents(state, request, at, record);
  const settled = { ...record, settledAt: at, transactionId: request.transactionId, events };
  return updateRanking(state, { settlements: [...rank.settlements, settled] }, settled);
}

function rankingStatus(state, request, at, context) {
  const { action } = request.command;
  const list = { adjust: 'adjustments', restrict: 'restrictions', 'void-result': 'resultRulings' }[action.kind];
  const rows = state.rankings[list];
  if (rows.some(row => row.decisionId === action.decisionId)) return defer('ranking-decision-already-processed');
  const authorities = (context.rankingAuthorizations ?? []).filter(row => key(row.sourceId) && row.ruleId === WORLD_RULE &&
    Object.entries(action).every(([field, value]) => row[field] === value));
  if (authorities.length !== 1) return defer('ranking-authorization-required');
  const settled = state.rankings.settlements.find(row => row.id === action.projectId && row.kind === 'individual');
  const target = action.kind === 'adjust' ? creditsOf(state.rankings).find(row => row.id === action.creditId && row.points !== null) :
    action.kind === 'void-result' ? settled?.results.find(row => row.participantId === action.participantId && row.placement !== null) :
      state.development.career.entities.athletes.find(row => row.id === action.athleteId);
  if (!target || action.kind === 'restrict' && action.startsWeek < at.absoluteWeek) return defer('invalid-ranking-decision-target');
  if (action.kind === 'void-result' && rows.some(row => row.projectId === action.projectId && row.participantId === action.participantId)) {
    return defer('result-already-voided');
  }
  const prior = action.kind === 'adjust' ? rows.findLast(row => row.creditId === action.creditId) : null;
  const id = 'ranking-decision:' + action.decisionId;
  const record = { ...action, id, sourceId: authorities[0].sourceId, ruleId: WORLD_RULE,
    replaces: prior?.id ?? null, at, transactionId: request.transactionId,
    events: [changedEvent(id, { adjust: 'ranking-points-adjusted', restrict: 'ranking-restricted', 'void-result': 'result-voided' }[action.kind],
      state, request, at,
      { ...(action.kind === 'adjust' ? { creditId: target.id, resultSource: target.source, before: prior ? prior.points : target.points, after: action.points } :
        action.kind === 'void-result' ? { projectId: settled.id, category: settled.category, participantId: target.participantId,
          entrantId: target.entrantId, athleteIds: target.athleteIds, resultSource: settled.source, originalPlacement: target.placement } :
          { athleteId: target.id }), ruleId: WORLD_RULE })] };
  if (action.kind === 'void-result') {
    const targetCredit = settled.credits.find(row => row.entrantId === target.entrantId);
    return updateRanking(state, { resultRulings: [...rows, record],
      ...(targetCredit?.points != null ? { adjustments: [...state.rankings.adjustments,
        { id, creditId: targetCredit.id, points: null, at, transactionId: request.transactionId, events: [] }] } : {}) }, record);
  }
  if (action.kind === 'adjust' && state.rankings.resultRulings.some(row => row.projectId === target.projectId &&
    row.events[0].entrantId === target.entrantId)) return defer('voided-result-cannot-adjust');
  return updateRanking(state, { [list]: [...rows, record] }, record);
}

export function rankingWeekGate(state) {
  const rank = state.rankings;
  if (!rank) return null;
  const week = state.clock.absoluteWeek;
  if (!fromWeek(rank, week)) return defer('current-ranking-not-published');
  const closed = new Set(rank.settlements.map(row => row.id));
  const missingProjects = state.registration.editions.filter(row => row.kind === 'individual' && row.absoluteWeek === week)
    .flatMap(row => row.projects).map(row => row.id).filter(id => !closed.has(id));
  const missingTeams = (state.teamEditions ?? []).filter(row => row.absoluteWeek === week && !closed.has(row.id)).map(row => row.id);
  return missingProjects.length || missingTeams.length ? { ...defer('ranking-settlement-required'), details: [...missingProjects, ...missingTeams].sort(byId) } : null;
}

// The W52 -> W53 transition ends expiring terms *after* the last eligible
// week. No player IDs, points or eligibility flags come from the publish command.
// Only confirmed club roster changes strictly before that transition count.
function closingClubPairs(state, week) {
  const end = state.receipts.findLastIndex(row => row.command.type === 'advance-week' &&
    row.at.absoluteWeek === week - 1 && row.proof.nextWeek === week);
  const pairs = new Map();
  const remove = id => { if (pairs.has(id)) pairs.set(id, false); };
  for (let i = 0; i < end; i++) {
    const { command, proof } = state.receipts[i];
    switch (command.type) {
      case 'club-pair': remove(proof.removed); pairs.set(proof.id, true); break;
      case 'club-unpair': remove(proof.removed); break;
      case 'club-management-release': proof.removedPairs.forEach(remove); break;
      case 'legacy-retire': proof.endedPairs.forEach(remove); break;
      case 'advance-week': proof.clubTerms?.pairs.forEach(remove); break;
    }
  }
  return pairs;
}

function closedWorldBlocks(state, credits, activePairs, clubPairs) {
  const week = state.clock.absoluteWeek, asOfWeek = week - 1;
  const { entities } = state.development.career;
  const boundary = state.world.population.find(row => row.week === week);
  const retirees = new Set(boundary?.retired.map(row => row.athleteId));
  const withdrawn = (id, clubActive) => entities.athletes.some(row => row.id === id && row.status === 'retired') &&
    !retirees.has(id) && !(clubActive && state.program.legacy?.retired.some(row => row.athleteId === id && row.retiredAtWeek === week)) ||
    state.rankings.restrictions.some(row => row.athleteId === id && row.startsWeek <= asOfWeek && row.endsWeek > asOfWeek);
  const blocked = credits.filter(row => {
    const clubActive = clubPairs?.get(row.entrantId);
    if (row.athleteIds.some(id => withdrawn(id, clubActive))) return true;
    if (clubActive !== undefined) return !clubActive;
    return isPairCategory(row.category) && !activePairs.has(row.entrantId) &&
      !row.athleteIds.some(id => retirees.has(id)) &&
      !entities.pairs.some(pair => pair.id === row.entrantId && pair.scope === 'team-only');
  });
  return [...new Set(blocked.map(row => rankKey(row.category, row.entrantId)))];
}

// Keep the old wire representation whenever the two tables actually agree.
// Bare publish receipts must reproduce their original tables, not be upgraded.
function revisedClosingTour(state) {
  const week = state.clock.absoluteWeek;
  if (week <= 1 || state.world?.policy !== FULL_WORLD_POLICY || !state.program?.operations ||
      describeWeek(week).weekOfSeason !== 1) return null;
  const pairs = closingClubPairs(state, week);
  if (!pairs.size) return null;
  const rank = state.rankings, credits = creditsOf(rank);
  const active = new Set(state.development.career.entities.pairs.filter(pair => pair.status === 'active').map(pair => pair.id));
  const table = clubPairs => tourTable(credits, describeWeek(week - 1).season, week - 1, rank.adjustments,
    closedWorldBlocks(state, credits, active, clubPairs));
  const revised = table(pairs);
  return equal(revised, table()) ? null : revised;
}

export function rankingPublicationAction(state) {
  return { kind: 'publish', week: state.clock.absoluteWeek,
    ...(revisedClosingTour(state) ? { closedPairCutoff: CLUB_PAIR_CUTOFF } : {}) };
}

function publish(state, request, at) {
  const { week } = request.command.action;
  const rank = state.rankings;
  if (fromWeek(rank, week)) return defer('ranking-already-published');
  if (at.absoluteWeek !== week || rank.publications.length && rank.publications.at(-1).week !== week - 1) return defer('invalid-ranking-publication-week');
  const asOfWeek = week - 1;
  const credits = creditsOf(rank).concat(openingCredits(state,asOfWeek));
  const season = describeWeek(week).season;
  const career = state.development.career;
  const blocked = new Set(career.entities.athletes.filter(row => row.status === 'retired').map(row => row.id));
  for (const row of rank.restrictions) if (row.startsWeek <= week && row.endsWeek > week) blocked.add(row.athleteId);
  const activePairs = new Set(career.entities.pairs.filter(row => row.status === 'active').map(row => row.id));
  const suppressed = [...new Set(credits.filter(row => row.athleteIds.some(id => blocked.has(id)) ||
    isPairCategory(row.category) && !activePairs.has(row.entrantId) &&
      !career.entities.pairs.some(pair => pair.id === row.entrantId && pair.scope === 'team-only'))
    .map(row => rankKey(row.category, row.entrantId)))];
  const stamped = request.command.action.closedPairCutoff === CLUB_PAIR_CUTOFF;
  const revised = stamped ? revisedClosingTour(state) : null;
  if (stamped && !revised) return defer('invalid-closed-pair-cutoff');
  const closedSeasonSuppressed = state.world && week > 1 && describeWeek(asOfWeek).season !== season ?
    closedWorldBlocks(state, credits, activePairs) : suppressed;
  const world = worldTable(credits, rank.settlements.flatMap(row => row.editionMarker ? [row.editionMarker] : []), asOfWeek,
    { adjustments: rank.adjustments, suppressed });
  const id = `world-ranking:${state.careerId}:${week}`;
  const best = new Map();
  for (const old of rank.publications) for (const event of old.events) {
    if (event.kind === 'career-rank-high') best.set(rankKey(event.category, event.entrantId), event.position);
  }
  const events = Object.values(world.lists).flatMap(rows => rows.flatMap(row => {
    const before = best.get(rankKey(row.category, row.entrantId)) ?? openingBest(state,row.category,row.entrantId)?.position ?? null;
    return before === null || row.position < before ? [changedEvent(`ranking-high:${row.category}:${row.entrantId}:${week}`, 'career-rank-high',
      state, request, at, { publicationId: id, category: row.category, athleteIds: row.athleteIds, entrantId: row.entrantId, previousBest: before,
        position: row.position, points: row.points, ruleId: WORLD_RULE }, asOfWeek)] : [];
  }));
  const publication = { id, system: 'world', ruleId: WORLD_RULE, scope: rank.scope, week, asOfWeek, publishedAt: at, transactionId: request.transactionId,
    lists: world.lists, partnerEvidence: world.partners.filter(row => isPairCategory(row.category)), inactive: world.inactive,
    tour: { season, ruleId: TOUR_RULE, lists: tourTable(credits, season, asOfWeek, rank.adjustments, suppressed) },
    ...(week > 1 && describeWeek(asOfWeek).season !== season ? { closedTour: { season: season - 1, ruleId: TOUR_RULE,
      lists: revised ?? tourTable(credits, season - 1, asOfWeek, rank.adjustments, closedSeasonSuppressed) } } : {}), events };
  return updateRanking(state, { publications: [...rank.publications, publication] }, publication);
}

export function applyRankingCommand(state, request, at, context) {
  if (!state.rankings) return defer('ranking-disabled');
  const kind = request.command.action.kind;
  if (kind === 'publish') return publish(state, request, at);
  if (['adjust', 'restrict', 'void-result'].includes(kind)) return rankingStatus(state, request, at, context);
  return settlement(state, request, at, context);
}

export function rankingForPublication(state, edition, category, entrantId, athleteIds, context = {}, purpose = 'admission') {
  const week = edition.eligibility.rankingDateWeek;
  const publication = state.rankings && week <= state.clock.absoluteWeek && fromWeek(state.rankings, week);
  if (!publication || publication.scope !== edition.scope) return null;
  if (!CATEGORIES.includes(category) || !Array.isArray(athleteIds)) return null;
  if (isPairCategory(category)) {
    try {
      if (athleteIds.length !== 2 || createPairId(state.careerId, category, ...athleteIds) !== entrantId) return null;
    } catch { return null; }
  } else if (athleteIds.length !== 1 || athleteIds[0] !== entrantId) return null;
  // Public qualification is separate. The small game world derives its
  // Olympic qualification from a frozen ranking with association quotas.
  if (edition.eligibility.qualificationKind === 'olympic' &&
      (edition.scope!=='sandbox'||edition.sourceId!==FULL_WORLD_POLICY)) return null;
  const tour = edition.eligibility.qualificationKind === 'tour-finals';
  const tourSeason = [publication.tour, publication.closedTour].find(row => row?.season === edition.season);
  if (tour && !tourSeason) return null;
  const actual = tour ? tourSeason.lists[category].find(row => row.entrantId === entrantId) : actualAt(publication, category, entrantId);
  const estimate = isPairCategory(category) && !tour ? estimatesAt(publication, category, { id: entrantId, athleteIds })
    .find(row => row.entrantId === entrantId) : null;
  const credential = (row, kind) => row ? { kind, position: row.position, points: row.points, asOfWeek: week,
    sourceId: publication.id, publicationTransactionId: publication.transactionId,
    system: tour ? 'world-tour' : kind === 'actual' ? 'world' : kind, sourcePairs: row.sourcePairs ?? [] } : null;
  const proof = { publicationId: publication.id, asOfWeek: week, actual: credential(actual, 'actual'),
    adjusted: estimate?.kind === 'adjusted' ? credential(estimate, 'adjusted') : null,
    notional: estimate?.kind === 'notional' ? credential(estimate, 'notional') : null, protected: null };
  if (!tour && purpose === 'admission') {
    const protections = (context.rankingProtections ?? []).filter(row => row.editionId === edition.id && row.category === category &&
      row.entrantId === entrantId && row.effectiveWeek <= week && row.expiresWeek > week &&
      row.ruleId === RANKING_SYSTEMS['protected-admission'] && key(row.sourceId));
    if (protections.length === 1) {
      const protection = protections[0];
      const saved = state.rankings.publications.find(row => row.id === protection.basisId && row.week < week);
      const row = actualAt(saved, category, entrantId);
      if (row) proof.protected = { ...credential(row, 'protected'), sourceId: protection.sourceId, basisId: saved.id };
    }
  }
  return proof;
}

export function rankingDrawEvidence(state, edition, project, participants, { comparison } = {}) {
  if (edition.eligibility.ranking === 'none') return [];
  const publication = state.rankings && fromWeek(state.rankings, edition.eligibility.rankingDateWeek);
  const pairs = isPairCategory(project.category) && edition.eligibility.qualificationKind !== 'tour-finals' && publication
    ? new Map(estimatePairs(publication.lists[project.category], participants.map(row => ({ id: row.entrant.id, athleteIds: row.athleteIds })),
      publication.partnerEvidence.filter(row => row.category === project.category)).map(row => [row.entrantId, row])) : null;
  return participants.flatMap(row => {
    const proof = rankingForPublication(state, edition, project.category, row.entrant.id, row.athleteIds, {}, 'seeding');
    return proof ? ['actual', 'notional', 'adjusted'].flatMap(kind => proof[kind] ? [{
      participantId: row.id, kind, position: kind === 'actual' ? proof.actual.position : pairs?.get(row.entrant.id)?.position ?? proof[kind].position,
      absoluteWeek: proof.asOfWeek, sourceId: proof.publicationId,
      ...(comparison === 'cutoff-points-v1' ? { comparison, cutoffPoints: proof[kind].points } : {}),
    }] : []) : [];
  });
}

export function readRanking(state, category, { week, system = 'world', season, athleteIds = [], top = 10 } = {}) {
  if (!CATEGORIES.includes(category) || !Number.isInteger(top) || top < 0) throw new TypeError('invalid ranking query');
  const rank = state.rankings;
  const publication = week !== undefined ? rank && fromWeek(rank, week) : system === 'world-tour' && season !== undefined
    ? rank?.publications.findLast(row => row.tour.season === season || row.closedTour?.season === season) : rank?.publications.at(-1);
  if (!publication) return null;
  if (!['world', 'world-tour'].includes(system)) return { system, ruleId: RANKING_SYSTEMS[system] ?? null, status: 'not-published' };
  const source = system === 'world' ? publication : season === undefined || publication.tour.season === season
    ? publication.tour : publication.closedTour?.season === season ? publication.closedTour : null;
  if (!source) return null;
  const previous = fromWeek(rank, publication.week - 1);
  const priorList = system === 'world' ? previous?.lists[category] : previous?.tour.season === source.season ? previous?.tour.lists[category] : null;
  const old = new Map((priorList ?? []).map(row => [row.entrantId, row.position]));
  const rows = source.lists[category].map(row => ({ ...row, previousPosition: old.get(row.entrantId) ?? null,
    change: old.has(row.entrantId) ? old.get(row.entrantId) - row.position : null }));
  const managed = rows.filter(row => row.athleteIds.some(id => athleteIds.includes(id)));
  const seen = new Set(managed.map(row => row.entrantId));
  const members = isPairCategory(category) ? state.development.career.entities.pairs.filter(row => row.category === category &&
    row.status === 'active' && row.athleteIds.some(id => athleteIds.includes(id))) : state.development.career.entities.athletes.filter(row =>
    row.status === 'active' && athleteIds.includes(row.id) && row.sex === (category === 'MS' ? 'male' : 'female'));
  for (const row of members) if (!seen.has(row.id)) managed.push({ entrantId: row.id, category,
    athleteIds: row.athleteIds ?? [row.id], position: null, previousPosition: old.get(row.id) ?? null, points: null, change: null });
  return structuredClone({ id: publication.id, week: publication.week, asOfWeek: publication.asOfWeek, system, category,
    ruleId: source.ruleId, ...(system === 'world-tour' ? { season: source.season } : {}), rows, top: rows.filter(row => row.position <= top),
    managed });
}

export function readRankingEvents(state, { delivery = 'history', afterReceipt = null, firstAt = null } = {}) {
  if (!['history', 'live', 'replay'].includes(delivery) || firstAt !== null && (!Number.isInteger(firstAt) || firstAt < 1)) {
    throw new TypeError('invalid ranking event delivery');
  }
  if (!state.rankings) return [];
  const positions = new Map(state.receipts.map((row, index) => [row.transactionId, index]));
  const boundary = afterReceipt === null ? -1 : positions.get(afterReceipt);
  if (boundary === undefined || (delivery === 'live' && afterReceipt === null)) return [];
  const rank = state.rankings;
  return structuredClone([...rank.settlements, ...rank.publications, ...rank.adjustments, ...rank.restrictions, ...rank.resultRulings]
    .flatMap(row => row.events).filter(row => positions.get(row.transactionId) > boundary && (delivery !== 'live' || row.origin === 'live') &&
      (firstAt === null || row.kind === 'career-rank-high' && row.position <= firstAt && (row.previousBest === null || row.previousBest > firstAt)))
    .sort((a, b) => positions.get(a.transactionId) - positions.get(b.transactionId) || byId(a.id, b.id))
    .map(row => ({ ...row, delivery })));
}

export function readRankingCareer(state, category, entrantId, week) {
  const ranking = readRanking(state, category, { week });
  if (!state.rankings || !ranking) return null;
  const rank = state.rankings;
  const publication = fromWeek(rank, ranking.week);
  const rows = rank.publications.filter(pub => pub.week <= ranking.week).flatMap(pub => {
    const row = rankSample(pub, category, entrantId);
    return row ? [{ publicationId: pub.id, week: pub.week, position: row.position, points: row.points }] : [];
  });
  const current = ranking.rows.find(row => row.entrantId === entrantId) ?? null;
  const previous = actualAt(fromWeek(rank, ranking.week - 1), category, entrantId);
  const excluded = new Map(publication.inactive.map(row => [row.id, row]));
  const counted = new Set(current?.counted);
  const creditRows = creditsOf(rank).concat(openingCredits(state,ranking.asOfWeek)).filter(row => row.category === category && row.entrantId === entrantId && row.week <= ranking.asOfWeek)
    .map(row => {
      const adjustments = rank.adjustments.filter(edit => edit.creditId === row.id && compareStamps(edit.at, publication.publishedAt) <= 0);
      return { ...row, effectivePoints: adjustments.length ? adjustments.at(-1).points : row.points,
        disposition: counted.has(row.id) ? 'counted' : excluded.get(row.id)?.reason ?? 'outside-best-ten',
        replacementOrAdjustment: excluded.get(row.id)?.proof ?? null, adjustments,
        expiring: counted.has(row.id) && row.expiresAfterWeek - ranking.asOfWeek <= 4 };
    });
  const results = rank.settlements.filter(row => row.category === category && row.at.absoluteWeek <= ranking.asOfWeek)
    .flatMap(row => row.results.filter(result => result.entrantId === entrantId).map(result => ({
      editionId: row.editionId, projectId: row.id, source: row.source, at: row.at, ...result,
      ruling: rank.resultRulings.find(ruling => ruling.projectId === row.id && ruling.participantId === result.participantId &&
        compareStamps(ruling.at, publication.publishedAt) <= 0) ?? null,
    })));
  return structuredClone({ category, entrantId, current, previousPosition: previous?.position ?? null,
    best: rows.sort((a, b) => a.week - b.week).reduce((best, row) => !best || row.position < best.position ? row : best, openingBest(state,category,entrantId)),
    history: rows, credits: creditRows, expiring: creditRows.filter(row => row.expiring), results,
    titles: results.filter(row => row.title) });
}
