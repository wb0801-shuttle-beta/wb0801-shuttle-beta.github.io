import { createPairId, isCareerId, isPairCategory, readEntitySerial } from '../core/identity.js';
import { createRandomCursor, deriveTaskStream, RNG_ALGORITHM } from '../core/random.js';
import { isCommitStamp } from '../core/time.js';
import { groupPolicy, planGroupRounds } from './groups.js';

export const INDIVIDUAL_DRAW_POLICY_ID = 'm52a-gcr8-technical-tables-sandbox-v1';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ascii = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sourceKey = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,159}$/.test(value);
const rankKinds = ['actual', 'notional', 'adjusted'];
const minTwo = count => Math.max(2, 2 ** Math.ceil(Math.log2(count)));
const gradeThreeLevels = ['international-challenge', 'international-series', 'future-series'];

// Tables 1–3, expressed as the ordered positions retained as the field shrinks.
const byesBySize = new Map([
  [2, [2]], [4, [2]], [8, [2, 7, 4]], [16, [2, 15, 6, 11, 4, 13, 8]],
  [32, [2, 31, 10, 23, 14, 27, 6, 19, 4, 25, 12, 21, 8, 29, 16]],
  [64, [2, 63, 18, 47, 10, 55, 26, 39, 6, 59, 22, 43, 14, 51, 30, 35,
    4, 61, 20, 45, 12, 53, 28, 37, 8, 57, 24, 41, 16, 49, 32]],
]);

function shuffle(input, random) {
  const rows = [...input];
  for (let index = rows.length - 1; index > 0; index--) {
    const next = random.integer(0, index);
    [rows[index], rows[next]] = [rows[next], rows[index]];
  }
  return rows;
}

function bracketSeeds(count, retainedSeeds = 0) {
  const size = minTwo(count);
  const groups = [[1], [size]];
  if (count >= 16 || retainedSeeds > 2) groups.push([size / 4 + 1, 3 * size / 4]);
  if (count >= 32 || retainedSeeds > 4) groups.push([size / 8 + 1, 3 * size / 8 + 1, 5 * size / 8, 7 * size / 8]);
  if (count === 64) groups.push([5, 13, 21, 29, 36, 44, 52, 60]);
  return groups;
}

function validatedEntrants(careerId, edition, project, participants) {
  if (!Array.isArray(participants)) throw new TypeError('expected a locked participant list');
  const memberCount = isPairCategory(project.category) ? 2 : 1;
  const known = new Set(), shared = new Set();
  for (const row of participants) {
    const members = row?.athleteIds;
    const representative = row?.representative;
    if (!Array.isArray(members) || members.length !== memberCount || Array.from(members).some(id =>
      readEntitySerial(careerId, 'athlete', id) === null || shared.has(id)) || new Set(members).size !== memberCount ||
      row.projectId !== project.id || !project.stages.some(stage => stage.key === row.stageKey) ||
      !isCommitStamp(row.confirmedAt) || row.confirmedAt.absoluteWeek > edition.absoluteWeek ||
      typeof row.entrant?.id !== 'string' || (representative !== null && (!['association', 'club'].includes(representative?.kind) ||
        readEntitySerial(careerId, representative.kind, representative.id) === null))) throw new TypeError('invalid locked participant');
    const identity = memberCount === 2 ? createPairId(careerId, project.category, ...members) : members[0];
    const registrationId = ['registration', careerId.slice(5), project.id, identity].join('/');
    if (row.entrant.kind !== (memberCount === 2 ? 'pair' : 'athlete') || row.entrant.id !== identity ||
      row.registrationId !== registrationId || row.id !== 'participant/' + registrationId || known.has(row.id)) {
      throw new TypeError('invalid locked participant identity');
    }
    known.add(row.id);
    members.forEach(id => shared.add(id));
  }
  return participants.slice().sort((a, b) => ascii(a.id, b.id)).map(row => structuredClone(row));
}

// ranking-math publishes pair estimates and team credits in millionths.
// Check the round trip without coercing, rounding or replacing the proof.
function validCutoffPoints(value) {
  if (!Number.isFinite(value) || value < 0) return false;
  if (Number.isSafeInteger(value)) return true;
  const units = Math.round(value * 1e6);
  return Number.isSafeInteger(units) && units / 1e6 === value;
}

function buildOrdering(careerId, participants, edition, project, rankingEvidence, admissionOrder, membershipEvidence, random) {
  if (![rankingEvidence, admissionOrder, membershipEvidence].every(Array.isArray)) throw new TypeError('missing draw evidence');
  const entrants = new Map(participants.map(row => [row.id, row]));
  const ranks = new Map(), admission = new Map(), members = new Map();
  const pointsMode = rankingEvidence.some(row => row?.comparison === 'cutoff-points-v1');
  for (const row of rankingEvidence) {
    if (!entrants.has(row?.participantId) || !rankKinds.includes(row.kind) ||
      (!isPairCategory(project.category) && row.kind !== 'actual') || !Number.isSafeInteger(row.position) || row.position < 1 ||
      !Number.isSafeInteger(row.absoluteWeek) || row.absoluteWeek !== edition.eligibility.rankingDateWeek || !sourceKey(row.sourceId) ||
      pointsMode && (row.comparison !== 'cutoff-points-v1' || row.sourceId !== rankingEvidence[0]?.sourceId ||
        !validCutoffPoints(row.cutoffPoints))) {
      throw new TypeError('invalid ranking evidence at the published deadline');
    }
    const known = ranks.get(row.participantId) ?? {};
    if (known[row.kind]) throw new TypeError('duplicate ranking evidence');
    known[row.kind] = row;
    ranks.set(row.participantId, known);
  }
  for (const values of ranks.values()) {
    if (values.notional && (values.actual || values.adjusted) || values.adjusted && !values.actual) {
      throw new TypeError('incompatible ranking evidence');
    }
  }
  for (const [index, id] of admissionOrder.entries()) {
    if (!entrants.has(id) || admission.has(id)) throw new TypeError('invalid final admission evidence');
    admission.set(id, index + 1);
  }
  for (const { participantId, memberIds } of membershipEvidence) {
    if (!entrants.has(participantId) || members.has(participantId) || !Array.isArray(memberIds) ||
      memberIds.length !== entrants.get(participantId).athleteIds.length ||
      Array.from(memberIds).some(id => readEntitySerial(careerId, 'association', id) === null)) throw new TypeError('invalid association evidence');
    members.set(participantId, new Set(memberIds).size === 1 ? memberIds[0] : null);
  }
  const lots = new Map(shuffle(participants, random).map((row, index) => [row.id, index]));
  const effective = id => ranks.get(id)?.adjusted ?? ranks.get(id)?.notional ?? ranks.get(id)?.actual;
  const compare = (a, b, evidence = effective) => compareCutoffEvidence(evidence(a), evidence(b)) ||
    (evidence(a) || evidence(b) ? 0 : (admission.get(a) ?? Infinity) - (admission.get(b) ?? Infinity)) || lots.get(a) - lots.get(b);
  const memberOf = id => {
    if (members.has(id)) return members.get(id);
    const entrant = entrants.get(id);
    return entrant?.athleteIds.length === 1 && entrant.representative?.kind === 'association' ? entrant.representative.id : null;
  };
  return { ranks, admission, effective, compare, memberOf };
}

export function compareCutoffEvidence(left, right) {
  if (left?.comparison === 'cutoff-points-v1' && right?.comparison === 'cutoff-points-v1') {
    if (left.sourceId !== right.sourceId || left.absoluteWeek !== right.absoluteWeek ||
        ![left.cutoffPoints, right.cutoffPoints].every(validCutoffPoints)) {
      throw new TypeError('seeding requires comparable published cutoff points');
    }
    return right.cutoffPoints - left.cutoffPoints;
  }
  return (left?.position ?? Infinity) - (right?.position ?? Infinity);
}

function seedField(entrants, limit, main, ordering) {
  const ids = entrants.map(row => row.id);
  const { ranks, admission, effective, compare } = ordering;
  const actual = id => ranks.get(id)?.actual;
  const sortedActual = ids.filter(actual).sort((a, b) => compare(a, b, actual));
  const remaining = new Set(ids);
  const seeds = [];
  for (let i = 0; i < limit; i++) {
    // Eligible pairs may seed on their unadjusted ranking among the first four.
    // When there are too few actual ranks to fill the permitted seeds, use the
    // remaining slots on valid estimates as allowed by GCR 11.7.4.
    const useActual = main && (sortedActual.length >= limit ? i < 4 : i < sortedActual.length);
    const ranked = useActual ? actual : effective;
    const id = [...remaining].filter(candidate => ranked(candidate) || !useActual && admission.has(candidate))
      .sort((a, b) => compare(a, b, ranked))[0];
    if (!id) break;
    const evidence = ranked(id);
    remaining.delete(id);
    seeds.push({ participantId: id, number: i + 1, rankKind: evidence?.kind ?? 'admission-order',
      rankPosition: evidence?.position ?? null, sourceId: evidence?.sourceId ?? null });
  }
  return seeds;
}

function memberPairs(entrants, ordering) {
  const groups = new Map();
  for (const { id } of entrants.slice().sort((a, b) => ordering.compare(a.id, b.id))) {
    const member = ordering.memberOf(id);
    if (!member || !(ordering.effective(id) || ordering.admission.has(id))) continue;
    const group = groups.get(member) ?? [];
    if (group.length < 2) group.push(id);
    groups.set(member, group);
  }
  return [...groups.values()].filter(row => row.length === 2);
}

function improveMemberPlacement(positions, swapGroups, topPairs, sectionOf, firstPairOf, memberOf) {
  const cost = () => {
    const indices = new Map(positions.flatMap((row, index) => row?.kind === 'entrant' ? [[row.id, index]] : []));
    const wrongSections = topPairs.filter(([a, b]) => indices.has(a) && indices.has(b) && sectionOf(indices.get(a)) === sectionOf(indices.get(b))).length;
    let sameFirstRound = 0;
    for (const [index, row] of positions.entries()) {
      if (row?.kind !== 'entrant') continue;
      const opponent = firstPairOf(index);
      if (opponent > index && positions[opponent]?.kind === 'entrant' && memberOf(row.id) &&
        memberOf(row.id) === memberOf(positions[opponent].id)) sameFirstRound++;
    }
    return wrongSections * 100 + sameFirstRound;
  };
  let current = cost();
  for (let pass = 0; current && pass < 4; pass++) {
    const before = current;
    for (const group of swapGroups) for (let i = 0; i < group.length - 1; i++) for (let j = i + 1; j < group.length; j++) {
      const a = group[i], b = group[j];
      [positions[a], positions[b]] = [positions[b], positions[a]];
      const next = cost();
      if (next < current) current = next;
      else [positions[a], positions[b]] = [positions[b], positions[a]];
    }
    if (current === before) break;
  }
  return { sameSectionRankedPairs: Math.floor(current / 100), sameMemberFirstRound: current % 100 };
}

function layOutField({ stageKey, prefix, entrants, incoming, seeds, ordering, random, separate }) {
  const count = entrants.length + incoming.length;
  const size = minTwo(count);
  const positions = Array.from({ length: size }, () => null);
  const groups = bracketSeeds(count, seeds.length).map(group => group.map(position => position - 1));
  for (const position of byesBySize.get(size).slice(0, size - count)) positions[position - 1] = { kind: 'bye' };
  const seeded = new Set(seeds.map(row => row.participantId));
  const seedPositions = groups.flatMap(group => shuffle(group, random)).slice(0, seeds.length);
  for (const [i, seed] of seeds.entries()) positions[seedPositions[i]] = { kind: 'entrant', id: seed.participantId };
  const openPositions = positions.flatMap((source, index) => source ? [] : [index]);
  const unseeded = shuffle([...entrants.filter(row => !seeded.has(row.id)).map(row => ({ kind: 'entrant', id: row.id })), ...incoming], random);
  openPositions.forEach((position, index) => { positions[position] = unseeded[index]; });
  const separation = separate ? improveMemberPlacement(positions,
      [...groups.slice(2).map(group => group.filter(index => positions[index]?.kind === 'entrant' && !openPositions.includes(index))),
        openPositions.filter(index => positions[index]?.kind === 'entrant')],
      memberPairs(entrants, ordering), index => Math.floor(index / (size / 2)), index => index ^ 1, ordering.memberOf) : null;
  const placement = new Map(positions.flatMap((row, index) => row.kind === 'entrant' ? [[row.id, index + 1]] : []));
  const results = seeds.map(row => ({ ...row, stageKey, section: prefix, position: placement.get(row.participantId) }));
  return { ...fixedElimination(prefix, positions), seeds: results, separation };
}

export function fixedElimination(prefix, positions) {
  const rounds = [];
  let inputs = positions;
  for (let number = 1; inputs.length > 1; number++) {
    const slots = Array.from({ length: inputs.length / 2 }, (_, index) => ({ key: `${prefix}-r${number}-s${index + 1}`,
      inputs: inputs.slice(index * 2, index * 2 + 2) }));
    rounds.push({ number, slots });
    inputs = slots.map(slot => ({ kind: 'winner', key: slot.key }));
  }
  return { rounds, drawSize: positions.length, terminal: rounds.at(-1).slots[0].key };
}

export function groupElimination(stage, groups, advance) {
  const perGroup = advance / groups.length;
  if (!Number.isInteger(perGroup) || perGroup < 1 || advance < 2 || advance > stage.capacity ||
      groups.some(group => perGroup > group.participantIds.length)) throw new RangeError('invalid group advancement quota');
  const position = (group, rank) => ({ kind: 'group-rank', groupKey: group.key, rank });
  const positions = perGroup === 2 && groups.length > 1
    ? groups.flatMap((group, index) => [position(group, 1), position(groups[(index + (groups.length % 2 ? 1 : index % 2 ? -1 : 1)) % groups.length], 2)])
    : Array.from({ length: advance }, (_, i) => position(groups[i % groups.length], Math.floor(i / groups.length) + 1));
  const padded = Array.from({ length: minTwo(positions.length) }, (_, i) => positions[i] ?? { kind: 'bye' });
  // Put structural byes opposite a live source before filling both sides of a pair.
  for (let i = padded.length - 2; i >= 0; i -= 2) {
    if (padded[i].kind !== 'bye') continue;
    const donor = padded.findIndex((row, j) => j % 2 && row.kind !== 'bye' && padded[j - 1].kind !== 'bye');
    if (donor >= 0) [padded[i], padded[donor]] = [padded[donor], padded[i]];
  }
  return { ...stage, ...fixedElimination(stage.key, padded) };
}

function individualGroups({ careerId, seedContext, edition, project, participants, rankingEvidence, admissionOrder, membershipEvidence, version }) {
  groupPolicy(edition.rulesProfileId, 'individual');
  const [group, main] = project.stages;
  if (project.stages.length !== 2 || main.kind !== 'knockout' || main.capacity > 64 ||
      group.capacity > 64 || !group.advance) throw new RangeError('unsupported individual group stages');
  const locked = validatedEntrants(careerId, edition, project, participants);
  if (locked.some(row => row.stageKey !== group.key)) throw new RangeError('group advancement cannot be assigned during registration');
  const id = `m52-draw:${project.id}:v${version}`;
  const initial = deriveTaskStream(seedContext, 'world', id);
  const random = createRandomCursor(RNG_ALGORITHM, initial);
  const order = buildOrdering(careerId, locked, edition, project, rankingEvidence, admissionOrder, membershipEvidence, random);
  const seeds = seedField(locked, group.groups ?? 1, true, order);
  const seededIds = seeds.map(row => row.participantId);
  const ids = [...seededIds, ...locked.map(row => row.id).filter(id => !seededIds.includes(id)).sort(order.compare)];
  const pools = planGroupRounds(group, ids, order.memberOf);
  const bracket = groupElimination(main, pools.groups, group.advance);
  // Only this policy has a losers' feed. Keep the terminal key and random
  // stream of the gold final isolated from the extra match.
  if (edition.level === 'olympics' && main.key === 'medals' && bracket.drawSize === 4) {
    const [semis, final] = bracket.rounds;
    const bronze = { key: 'medals-bronze', inputs: semis.slots.map(({key}) => ({kind:'loser', key})) };
    bracket.rounds = [semis, {number:2, slots:[bronze]}, {...final, number:3}];
  }
  return { id, version, projectId: project.id, editionId: edition.id, category: project.category, absoluteWeek: edition.absoluteWeek,
    rulesProfileId: edition.rulesProfileId, policyId: edition.rulesProfileId, rulesetId: project.rulesetId,
    parametersId: project.parametersId, ruleSourceIds: [...edition.ruleSourceIds], venue: { ...edition.venue },
    random: { algorithmId: RNG_ALGORITHM, initial, final: random.snapshot() }, participants: locked, seeds,
    stages: [pools, bracket] };
}

function qualifyFields(stage, entrants, ordering, random, separate) {
  const sectionCount = Math.min(stage.advance, entrants.length);
  if (sectionCount === 0) return { fields: [], sectionSeparation: null };
  const maxSeeds = entrants.length < 2 ? 0 : bracketSeeds(entrants.length).flat().length;
  const seeds = seedField(entrants, maxSeeds, false, ordering);
  const seeded = new Set(seeds.map(row => row.participantId));
  const list = [...seeds.map(({ participantId: id }) => ({ kind: 'entrant', id })),
    ...shuffle(entrants.filter(row => !seeded.has(row.id)), random).map(({ id }) => ({ kind: 'entrant', id }))];
  const sectionOrder = shuffle(Array.from({ length: sectionCount }, (_, i) => i), random);
  const sectionOf = index => sectionOrder[index % sectionCount];
  let sectionSeparation = null;
  if (separate && sectionCount > 1) {
    const sameSection = memberPairs(entrants, ordering);
    const swapGroups = [];
    for (let offset = 0; offset < seeds.length; offset += sectionCount) {
      swapGroups.push(Array.from({ length: Math.min(seeds.length - offset, sectionCount) }, (_, n) => offset + n));
    }
    swapGroups.push(list.flatMap((_, i) => i >= seeds.length ? [i] : []));
    sectionSeparation = improveMemberPlacement(list, swapGroups, sameSection, sectionOf, () => -1, ordering.memberOf);
  }
  const groups = sectionOrder.map(() => []);
  const byId = new Map(entrants.map(row => [row.id, row]));
  list.forEach(({ id }, index) => groups[sectionOf(index)].push(byId.get(id)));
  const fields = groups.map((members, index) => layOutField({ stageKey: stage.key, prefix: `${stage.key}-q${index + 1}`,
    entrants: members, incoming: [], seeds: seeds.filter(seed => members.some(row => row.id === seed.participantId)),
    ordering, random, separate }));
  return { fields, sectionSeparation };
}

function mergedRounds(fields) {
  return Array.from({ length: Math.max(0, ...fields.map(row => row.rounds.length)) }, (_, index) => ({
    number: index + 1, slots: fields.flatMap(row => row.rounds[index]?.slots ?? []),
  }));
}

export function createIndividualDraw({ careerId, seedContext, edition, project, participants,
  rankingEvidence = [], admissionOrder = [], membershipEvidence = [], version }) {
  if (edition?.scope !== 'sandbox') throw new RangeError('production draw policy has not been approved');
  if (!isCareerId(careerId) || !Number.isSafeInteger(version) || version < 1 || edition.kind !== 'individual' ||
    !edition.projects?.some(row => same(row, project))) throw new TypeError('project is not part of the pinned individual edition');
  if (project.stages[0]?.kind === 'group') return individualGroups({ careerId, seedContext, edition, project, participants,
    rankingEvidence, admissionOrder, membershipEvidence, version });
  const main = project.stages.at(-1);
  const qualifying = project.stages.length === 2 ? project.stages[0] : null;
  if (main?.kind !== 'knockout' || project.stages.length > 2 || qualifying && qualifying.kind !== 'qualifying' ||
      project.stages.some(stage => !Number.isInteger(stage.capacity) || stage.capacity < 2 || stage.capacity > 64) ||
      qualifying && (!Number.isInteger(qualifying.advance) || qualifying.advance < 1 ||
        qualifying.advance > main.capacity || qualifying.advance >= qualifying.capacity)) throw new TypeError('unsupported individual project draw stages');
  const locked = validatedEntrants(careerId, edition, project, participants);
  const mainEntrants = locked.filter(row => row.stageKey === main.key);
  const qualifyingEntrants = qualifying ? locked.filter(row => row.stageKey === qualifying.key) : [];
  const reserved = qualifying?.advance ?? 0;
  if (mainEntrants.length > main.capacity - reserved || qualifying && qualifyingEntrants.length > qualifying.capacity) {
    throw new RangeError('locked participant list exceeds stage capacity or reserved qualifying places');
  }
  if (mainEntrants.length + Math.min(qualifyingEntrants.length, reserved) < 2) throw new RangeError('individual draw needs two available main entrants');
  const id = `m52-draw:${project.id}:v${version}`;
  const initial = deriveTaskStream(seedContext, 'world', id);
  const random = createRandomCursor(RNG_ALGORITHM, initial);
  const ordering = buildOrdering(careerId, locked, edition, project, rankingEvidence, admissionOrder, membershipEvidence, random);
  const separate = gradeThreeLevels.includes(edition.level) && edition.ruleSourceIds.includes('bwf-gcr-5.1-v8.0');
  const { fields: qualifiers, sectionSeparation } = qualifying ? qualifyFields(qualifying, qualifyingEntrants, ordering, random, separate) :
    { fields: [], sectionSeparation: null };
  const qualifierSlots = qualifiers.map(row => row.terminal);
  const incoming = [...qualifierSlots.map(key => ({ kind: 'qualifier', key })),
    ...Array.from({ length: reserved - qualifierSlots.length }, () => ({ kind: 'vacancy' }))];
  const seeds = seedField(mainEntrants, bracketSeeds(mainEntrants.length + incoming.length).flat().length, true, ordering);
  const final = layOutField({ stageKey: main.key, prefix: main.key, entrants: mainEntrants, incoming,
    seeds, ordering, random, separate: separate && !qualifierSlots.length });
  const stages = [{ key: main.key, kind: main.kind, capacity: main.capacity, entries: mainEntrants.length, advance: null,
    drawSize: final.drawSize, rounds: final.rounds, qualifierSlots: [], reservedQualifying: reserved,
    capacityVacancies: main.capacity - mainEntrants.length - reserved, terminal: final.terminal, separation: final.separation }];
  if (qualifying) stages.unshift({ key: qualifying.key, kind: qualifying.kind, capacity: qualifying.capacity,
    entries: qualifyingEntrants.length, advance: reserved, drawSize: qualifiers.reduce((sum, row) => sum + row.drawSize, 0),
    rounds: mergedRounds(qualifiers), qualifierSlots, reservedQualifying: 0,
    capacityVacancies: qualifying.capacity - qualifyingEntrants.length, terminal: null,
    separation: separate ? { sections: sectionSeparation, firstRounds: qualifiers.map(field => field.separation) } : null });
  return { id, version, projectId: project.id, editionId: edition.id, rulesProfileId: edition.rulesProfileId,
    category: project.category, absoluteWeek: edition.absoluteWeek, policyId: INDIVIDUAL_DRAW_POLICY_ID,
    rulesetId: project.rulesetId, parametersId: project.parametersId, ruleSourceIds: [...edition.ruleSourceIds], venue: { ...edition.venue },
    random: { algorithmId: RNG_ALGORITHM, initial, final: random.snapshot() }, participants: locked, stages,
    seeds: [...qualifiers.flatMap(row => row.seeds), ...final.seeds] };
}
