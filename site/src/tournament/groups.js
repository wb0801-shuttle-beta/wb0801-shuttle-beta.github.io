import { createRandomCursor, deriveTaskStream, RNG_ALGORITHM } from '../core/random.js';

export const GROUP_POLICIES = Object.freeze({
  'm52b-gcr8-individual-sandbox-v1': Object.freeze({
    kind: 'individual', seeding: 'cutoff', withdraw: 'exclude-incomplete', twoWayHeadToHead: true,
    order: Object.freeze(['wins', 'gameDiff', 'pointDiff']),
  }),
  'm52b-club-group-sandbox-v1': Object.freeze({
    kind: 'team', seeding: 'admission', withdraw: 'keep-decided', twoWayHeadToHead: false,
    order: Object.freeze(['wins', 'matchDiff', 'gameDiff', 'pointDiff']),
  }),
  'm52b-gcr8-team-sandbox-v1': Object.freeze({
    kind: 'team', seeding: 'admission', withdraw: 'exclude-incomplete', twoWayHeadToHead: true,
    order: Object.freeze(['wins', 'tieDiff', 'matchDiff', 'gameDiff', 'pointDiff']),
  }),
  'm52b-individual-retain-sandbox-v1': Object.freeze({
    kind: 'individual', seeding: 'cutoff', withdraw: 'keep-decided', twoWayHeadToHead: false,
    order: Object.freeze(['wins', 'pointDiff', 'gameDiff']),
  }),
});

export function groupPolicy(id, kind) {
  const policy = Object.hasOwn(GROUP_POLICIES, id) && GROUP_POLICIES[id];
  if (!policy || policy.kind !== kind) throw new RangeError('unapproved group policy');
  return policy;
}

export function planGroupRounds(stage, orderedIds, memberOf = () => null) {
  const count = stage.groups ?? 1;
  if (orderedIds.length < count * 2 || orderedIds.length > stage.capacity ||
      new Set(orderedIds).size !== orderedIds.length) throw new RangeError('invalid group field');
  const groups = Array.from({ length: count }, (_, i) => ({ key: `${stage.key}-g${i + 1}`, participantIds: [] }));
  orderedIds.forEach((id, i) => {
    const position = i % count;
    groups[Math.floor(i / count) % 2 ? count - 1 - position : position].participantIds.push(id);
  });
  const matches = groups.flatMap(group => {
    const slots = [];
    group.participantIds.forEach((left, i) => {
      group.participantIds.slice(i + 1).reverse().forEach(right => {
        slots.push({ key: `${group.key}-m${slots.length + 1}`, groupKey: group.key,
          inputs: [{ kind: 'entrant', id: left }, { kind: 'entrant', id: right }] });
      });
    });
    return slots;
  });
  const sameMember = slot => {
    const club = memberOf(slot.inputs[0].id);
    return Boolean(club && club === memberOf(slot.inputs[1].id));
  };
  matches.sort((left, right) => Number(sameMember(right)) - Number(sameMember(left)));
  return { ...stage, groups, rounds: [{ number: 1, slots: matches }], terminal: null };
}

export function scoreDifferences(score) {
  const { games = [], points } = score ?? {};
  const gameDiff = games.reduce((sum, [left, right]) => sum + Math.sign(left - right), 0);
  const pointDiff = [...games, ...(points ? [points] : [])].reduce((sum, [left, right]) => sum + left - right, 0);
  return { gameDiff, pointDiff };
}

function partition(rows, field) {
  const values = [...new Set(rows.map(row => row[field]))].sort((a, b) => b - a);
  return values.map(value => rows.filter(row => row[field] === value));
}

export function confirmGroupTable({ group, matches, unavailable, policyId, kind, seedContext, taskKey }) {
  const policy = groupPolicy(policyId, kind);
  const skip = new Set(unavailable);
  const disqualified = new Set(matches.flatMap(match => match.disqualified ?? []));
  const excluded = policy.withdraw === 'exclude-incomplete' ? disqualified : new Set();
  const members = new Set(group.participantIds);
  const table = new Map(group.participantIds.map(id => [id, { participantId: id, wins: 0, losses: 0, tieDiff: 0,
    matchDiff: 0, gameDiff: 0, pointDiff: 0, eligible: !skip.has(id) && !disqualified.has(id) }]));
  const used = [], omitted = [];
  const head = new Map();
  const pairKey = ids => JSON.stringify(ids.slice().sort());
  for (const match of matches) {
    const { participantIds: ids, winner, key } = match;
    if (ids.length !== 2 || ids[0] === ids[1] || ids.some(id => !members.has(id)) || winner !== null && !ids.includes(winner)) {
      throw new RangeError('group match is outside its published field');
    }
    if (winner === null || ids.some(id => excluded.has(id))) {
      omitted.push({ key, reason: winner === null ? 'no-result' : 'incomplete-entrant' });
      continue;
    }
    used.push(key);
    head.set(pairKey(ids), winner);
    table.get(winner).wins++;
    table.get(ids.find(id => id !== winner)).losses++;
    ids.forEach((id, side) => {
      for (const field of ['matchDiff', 'gameDiff', 'pointDiff']) table.get(id)[field] += (side ? -1 : 1) * (match[field] ?? 0);
    });
  }
  for (const row of table.values()) row.tieDiff = row.wins - row.losses;
  const initial = deriveTaskStream(seedContext, 'world', taskKey);
  const cursor = createRandomCursor(RNG_ALGORITHM, initial);
  const lots = [];
  function rank(rows, depth) {
    if (rows.length < 2) return rows;
    if (depth > 0 && policy.twoWayHeadToHead && rows.length === 2) {
      const winner = head.get(pairKey(rows.map(row => row.participantId)));
      if (winner) return rows[0].participantId === winner ? rows : rows.slice().reverse();
    }
    if (depth < policy.order.length) return partition(rows, policy.order[depth]).flatMap(bucket => rank(bucket, depth + 1));
    const draw = rows.slice().sort((a, b) => a.participantId < b.participantId ? -1 : 1);
    for (let i = draw.length - 1; i > 0; i--) {
      const j = cursor.integer(0, i);
      [draw[i], draw[j]] = [draw[j], draw[i]];
    }
    lots.push(draw.map(row => row.participantId));
    return draw;
  }
  const eligible = [...table.values()].filter(row => row.eligible);
  // Lost fixtures cannot manufacture a winner between otherwise untested sides.
  const order = !used.length && eligible.length > 1 ? [] : rank(eligible, 0);
  const positions = new Map(order.map((row, index) => [row.participantId, index + 1]));
  return { groupKey: group.key, policyId, rows: [...order, ...[...table.values()].filter(row => !positions.has(row.participantId))]
    .map(row => ({ ...row, position: positions.get(row.participantId) ?? null })), used, omitted, lots,
    random: { algorithmId: RNG_ALGORITHM, initial, final: cursor.snapshot() } };
}
