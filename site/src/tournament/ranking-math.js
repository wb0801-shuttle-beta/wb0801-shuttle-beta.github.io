import { CATEGORIES } from '../core/identity.js';
import { RANKING_LIMIT, RANKING_WINDOW } from './ranking-rules.js';

export const rankKey = (category, entrantId) => category + '|' + entrantId;
export const byId = (a, b) => a === b ? 0 : a < b ? -1 : 1;
const asUnits = points => Math.round(points * 1e6);
const asPoints = units => units / 1e6;
const strength = (a, b) => b.points - a.points || b.week - a.week || byId(a.id, b.id);
const sumPoints = rows => asPoints(rows.reduce((sum, row) => sum + asUnits(row.points), 0));

function ranked(rows, compare) {
  let first = 0;
  return rows.sort((a, b) => compare(a, b) || byId(a.entrantId, b.entrantId))
    .map((row, index, sorted) => {
      if (!index || compare(row, sorted[index - 1])) first = index;
      return { ...row, position: first + 1 };
    });
}

function buckets(rows) {
  const byEntrant = new Map();
  for (const row of rows) {
    const key = rankKey(row.category, row.entrantId);
    const current = byEntrant.get(key) ?? [];
    current.push(row);
    byEntrant.set(key, current);
  }
  return [...byEntrant.values()];
}

function groupedLists(rows, compare) {
  return Object.fromEntries(CATEGORIES.map(category => [category, ranked(rows.filter(row => row.category === category), compare)]));
}

export function worldTable(credits, editions, asOfWeek, { adjustments = [], suppressed = [] } = {}) {
  const latest = new Map();
  for (const edition of editions) {
    if (edition.week > asOfWeek) continue;
    const key = (edition.category ?? '') + '|' + edition.family;
    const former = latest.get(key);
    if (!former || edition.week > former.week || edition.week === former.week && byId(edition.editionId, former.editionId) > 0) {
      latest.set(key, edition);
    }
  }
  const revised = new Map(adjustments.filter(row => row.at.absoluteWeek <= asOfWeek + 1).map(row => [row.creditId, row]));
  const rows = [], inactive = [], out = (id, reason, proof = null) => inactive.push({ id, reason, proof });
  for (const row of credits) {
    if (row.week > asOfWeek) continue;
    const edit = revised.get(row.id);
    const next = latest.get(row.category + '|' + row.family) ?? latest.get('|' + row.family);
    const expires = asOfWeek - row.week >= RANKING_WINDOW;
    if (edit?.points === null) out(row.id, 'withdrawn-points', edit.id);
    else if (row.points === null) out(row.id, 'no-valid-result');
    else if (expires && (!next || next.week >= row.week + RANKING_WINDOW || next.editionId === row.editionId)) out(row.id, 'expired');
    else if (next && next.editionId !== row.editionId) out(row.id, 'replaced', next.editionId);
    else if (expires) out(row.id, 'expired');
    else rows.push({ ...row, points: edit?.points ?? row.points });
  }
  const blocked = new Set(suppressed);
  const candidates = [], partners = [];
  for (const results of buckets(rows)) {
    const head = results[0];
    const key = rankKey(head.category, head.entrantId);
    const quotas = new Set();
    const eligible = results.sort(strength).filter(row => {
      if (!['team', 'grade-4'].includes(row.kind)) return true;
      if (quotas.has(row.kind)) { out(row.id, 'category-quota'); return false; }
      quotas.add(row.kind);
      return true;
    });
    const counted = eligible.slice(0, RANKING_LIMIT);
    const points = sumPoints(counted);
    const row = { entrantId: head.entrantId, category: head.category, athleteIds: head.athleteIds,
      points, tournaments: eligible.length, counted: counted.map(row => row.id), unused: eligible.slice(RANKING_LIMIT).map(row => row.id) };
    if (points > 0) partners.push(row);
    if (points > 0 && !blocked.has(key)) candidates.push(row);
    else eligible.forEach(result => out(result.id, points > 0 ? 'inactive-entrant' : 'zero-only'));
  }
  return { lists: groupedLists(candidates, (a, b) => b.points - a.points || b.tournaments - a.tournaments),
    partners: partners.sort((a, b) => byId(rankKey(a.category, a.entrantId), rankKey(b.category, b.entrantId))),
    inactive: inactive.sort((a, b) => byId(a.id, b.id)) };
}

export function tourTable(credits, season, asOfWeek, adjustments = [], suppressed = []) {
  const revised = new Map(adjustments.filter(row => row.at.absoluteWeek <= asOfWeek + 1).map(row => [row.creditId, row.points]));
  const blocked = new Set(suppressed);
  const eligible = credits.filter(row => row.tourSeason === season && row.week <= asOfWeek && row.points !== null &&
    revised.get(row.id) !== null && !blocked.has(rankKey(row.category, row.entrantId)))
    .map(row => ({ ...row, points: revised.get(row.id) ?? row.points }));
  return groupedLists(buckets(eligible).map(results => {
    const head = results[0];
    let lowEvents = 0;
    const counted = results.sort(strength).filter(row => row.table !== 'super-100' || ++lowEvents <= 3).slice(0, 14);
    return { entrantId: head.entrantId, category: head.category, athleteIds: head.athleteIds, points: sumPoints(counted),
      tournaments: results.length, secondHalfPoints: sumPoints(counted.filter(row => (row.week - 1) % 52 >= 26)),
      counted: counted.map(row => row.id) };
  }).filter(row => row.points > 0), (a, b) => b.points - a.points || b.tournaments - a.tournaments || b.secondHalfPoints - a.secondHalfPoints);
}

export function estimatePairs(actualRows, candidates, partnerRows = actualRows) {
  const actual = new Map(actualRows.map(row => [row.entrantId, row]));
  const high = new Map();
  for (const row of partnerRows) for (const athleteId of row.athleteIds) {
    const previous = high.get(athleteId);
    if (!previous || row.points > previous.points || row.points === previous.points && byId(row.entrantId, previous.entrantId) < 0) {
      high.set(athleteId, row);
    }
  }
  const estimates = new Map(actualRows.map(row => [row.entrantId, { entrantId: row.entrantId, sourcePairs: [row.entrantId],
    kind: row.tournaments < 8 ? 'adjusted' : 'actual',
    points: row.tournaments < 8 ? asPoints(asUnits(row.points * 10 / Math.max(5, row.tournaments))) : row.points }]));
  for (const pair of candidates) {
    if (!actual.has(pair.id)) {
      const previous = pair.athleteIds.map(id => high.get(id)).map(other => other?.entrantId === pair.id ? null : other);
      if (previous.some(Boolean)) estimates.set(pair.id, { entrantId: pair.id, kind: 'notional',
        sourcePairs: previous.map(other => other?.entrantId ?? null),
        points: asPoints(asUnits(4 * previous.reduce((sum, other) => sum + (other ? other.points / Math.min(other.tournaments, 10) : 0), 0))) });
    }
  }
  return ranked([...estimates.values()], (a, b) => b.points - a.points).filter(row => row.kind !== 'actual');
}

export function teamPointAward(entrant, opponent, won) {
  const base = entrant ? entrant.points / (entrant.kind === 'actual' ? Math.min(10, entrant.tournaments) : 10) : 0;
  const extra = won ? (opponent?.points ?? 0) / 100 : 0;
  return asPoints(asUnits(!entrant && !opponent && won ? 2 : base + extra));
}
