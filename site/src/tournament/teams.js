import { createPairId, isPairCategory } from '../core/identity.js';
import { compareStamps, isContractWeek } from '../core/time.js';
import { exact, matchTaskId } from '../core/transaction-data.js';
import { LAWS, gameWinner } from '../match/rules.js';
import { latestAcuteInjury, medicalRestrictions } from '../training/medical-match.js';
import { fixedElimination, groupElimination } from './draw.js';
import { confirmGroupTable, groupPolicy, planGroupRounds, scoreDifferences } from './groups.js';
import { reserveDrawMatchIds } from './match-execution.js';
import { FULL_WORLD_POLICY } from '../world/policy.js';

const key = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,383}$/i.test(value);
const sides = [0, 1];
const categoryMen = { MS: 1, WS: 0, MD: 2, WD: 0, XD: 1 };
const reject = code => ({ status: 'rejected', code });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const live = status => ['live', 'suspended'].includes(status);
const TERMINAL_RULING_POLICY = 'm52b1-terminal-ruling-sandbox-v1';

export function validateTeamEdition(edition) {
  if (!['club-team', 'national-team'].includes(edition?.kind) || edition.scope !== 'sandbox' ||
      !key(edition.id) || !Number.isSafeInteger(edition.absoluteWeek) || edition.absoluteWeek < 1 ||
      !Array.isArray(edition.team?.lineup) || !edition.team.lineup.length ||
      edition.team.lineup.some(category => !Object.hasOwn(categoryMen, category) || !edition.projects.some(row => row.category === category)) ||
      ![null, Math.floor(edition.team.lineup.length / 2) + 1].includes(edition.team.matchesToWin) ||
      (edition.team.maxAppearances !== undefined && (!Number.isInteger(edition.team.maxAppearances) || edition.team.maxAppearances < 1))) {
    throw new RangeError('invalid or unverified team edition');
  }
  groupPolicy(edition.rulesProfileId, 'team');
  const stages = edition.projects[0].stages;
  if (!edition.projects.every(row => same(row.stages, stages)) || !stages.length ||
      !['team-tie', 'knockout'].includes(stages.at(-1).kind) || stages.at(-1).capacity > 64 ||
      stages.length > 2 || stages.length === 2 && (stages[0].kind !== 'group' || stages[0].capacity > 64 || !stages[0].advance)) {
    throw new RangeError('unsupported team edition stages');
  }
  return stages;
}

export function cleanTeamCommand(command, cleanMatchAction) {
  if (!exact(command, ['type', 'editionId', 'action']) || !key(command.editionId) || !command.action) return null;
  const { action } = command;
  const shape = (...fields) => exact(action, ['kind', ...fields]);
  const accepted = ['publish', 'confirm-groups'].includes(action.kind) && shape() ||
    action.kind === 'resolve-edition' && shape('resolution', 'reason') &&
      (action.resolution === 'cancelled' && action.reason === 'official-cancellation' ||
       action.resolution === 'skipped' && ['no-entrants', 'insufficient-entrants'].includes(action.reason)) ||
    action.kind === 'withdraw-team' && shape('teamId') && key(action.teamId) ||
    key(action.tieKey) && (
      ['lock-lineup', 'confirm-tie'].includes(action.kind) && shape('tieKey') ||
      action.kind === 'rule-tie' && shape('tieKey', 'reason') && ['venue-unavailable', 'withdrawal'].includes(action.reason) ||
      action.kind === 'void-tie-result' && shape('tieKey', 'reason', 'decisionId') &&
        ['eligibility-breach', 'official-result-annulment'].includes(action.reason) && key(action.decisionId) ||
      ['submit-lineup', 'replace-lineup'].includes(action.kind) && shape('tieKey', 'side', 'lineup') &&
        sides.includes(action.side) && Array.isArray(action.lineup) && Array.from(action.lineup).every(members =>
          Array.isArray(members) && Array.from(members).every(key)) ||
      action.kind === 'child' && shape('tieKey', 'index', 'action') && Number.isSafeInteger(action.index) && action.index >= 0 &&
        cleanMatchAction(action.action));
  return accepted ? { type: 'team', editionId: command.editionId, action: structuredClone(action) } : null;
}

function membership(career, edition, admitted, context) {
  const { representative, athleteIds, sourceId } = admitted;
  const club = edition.kind === 'club-team';
  const group = club ? career.entities.clubs : career.entities.associations;
  if (representative?.kind !== (club ? 'club' : 'association') || !group.some(row => row.id === representative.id) ||
      !key(sourceId) || !Array.isArray(athleteIds) || !athleteIds.length || athleteIds.length > 64 ||
      new Set(athleteIds).size !== athleteIds.length) throw new RangeError('invalid approved team roster');
  const teamId = `team:${edition.id}:${representative.id}`;
  const members = Array.from(athleteIds, id => career.entities.athletes.find(row => row.id === id));
  const sources = {};
  for (const athlete of members) {
    if (!athlete || athlete.status !== 'active') throw new RangeError('unverified team athlete');
    if (club) {
      const contracts = career.entities.contracts.filter(row => row.clubId === representative.id && row.athleteId === athlete.id &&
        row.role === 'athlete' && row.status === 'active' && isContractWeek(edition.absoluteWeek, row.startsAtWeek, row.endsAtWeek));
      const founder = career.opening?.clubId === representative.id && career.opening.athleteId === athlete.id;
      const founding=edition.sourceId===FULL_WORLD_POLICY&&context.worldPolicy===FULL_WORLD_POLICY&&
        (context.teamFounding??[]).find(row=>row.editionId===edition.id&&row.rulesProfileId===edition.rulesProfileId&&
          row.clubId===representative.id&&row.athleteId===athlete.id&&key(row.sourceId));
      if (contracts.length !== 1 && !founder && !founding) throw new RangeError('club representative is not a contracted athlete');
      sources[athlete.id] = contracts[0]?.id ?? founding?.sourceId ?? 'founding-athlete';
    } else {
      const records = (context.representations ?? []).filter(row => row.athleteId === athlete.id &&
        row.validFrom <= edition.absoluteWeek && (row.validUntil === null || row.validUntil > edition.absoluteWeek));
      if (records.length !== 1 || records[0].associationId !== representative.id || !key(records[0].sourceId)) {
        throw new RangeError('national representative is not eligible for the association');
      }
      sources[athlete.id] = records[0].sourceId;
    }
  }
  return { id: teamId, representative: { ...representative }, athleteIds: athleteIds.slice().sort(), sourceId, membershipSources: sources };
}

const slotsOf = stages => stages.flatMap(stage => stage.rounds.flatMap(round => round.slots));

export function teamCompetition(state, editionId) {
  return state.teamCompetitions?.find(row => row.edition.id === editionId) ?? null;
}

function approval(context, edition, action, test) {
  const rows = (context.teamAuthorizations ?? []).filter(row => row.editionId === edition.id && row.rulesProfileId === edition.rulesProfileId &&
    row.kind === action.kind && key(row.sourceId) && test(row));
  return rows.length === 1 ? rows[0].sourceId : null;
}

function admittedTeams(state, edition, context) {
  const accepted = (context.teamAdmissions ?? []).filter(row => row.editionId === edition.id && row.rulesProfileId === edition.rulesProfileId)
    .map(row => membership(state.development.career, edition, row, context)).sort((a, b) => a.id < b.id ? -1 : 1);
  if (new Set(accepted.map(row => row.id)).size !== accepted.length ||
      new Set(accepted.flatMap(row => row.athleteIds)).size !== accepted.reduce((sum, row) => sum + row.athleteIds.length, 0)) {
    throw new RangeError('duplicate team or athlete in the edition');
  }
  return accepted;
}

function knockout(stage, teams) {
  const size = 2 ** Math.ceil(Math.log2(teams.length));
  let seeds = [1, 2];
  while (seeds.length < size) seeds = seeds.flatMap(seed => [seed, 2 * seeds.length + 1 - seed]);
  const field = seeds.map(seed => teams[seed - 1] ? { kind: 'entrant', id: teams[seed - 1].id } : { kind: 'bye' });
  return { ...stage, ...fixedElimination(stage.key, field) };
}

function createCompetition(state, edition, at, context) {
  const definitions = validateTeamEdition(edition);
  const entrants = admittedTeams(state, edition, context);
  if (entrants.length < 2 || entrants.length > definitions[0].capacity) throw new RangeError('invalid team field size');
  const seedRows = (context.teamSeeding ?? []).filter(row => row.editionId === edition.id && row.rulesProfileId === edition.rulesProfileId);
  if (seedRows.length > 1 || seedRows.some(row => !key(row.sourceId) || !Array.isArray(row.teamIds) ||
      new Set(row.teamIds).size !== row.teamIds.length || Array.from(row.teamIds).some(id => !entrants.some(team => team.id === id)))) {
    throw new RangeError('invalid team seed source');
  }
  const seedOrder = seedRows[0]?.teamIds ?? [];
  const ordered = [...seedOrder.map(id => entrants.find(team => team.id === id)), ...entrants.filter(team => !seedOrder.includes(team.id))];
  const stages = definitions.length === 1 ? [knockout(definitions[0], ordered)] : (() => {
    const group = planGroupRounds(definitions[0], ordered.map(row => row.id));
    return [group, groupElimination(definitions[1], group.groups, group.advance)];
  })();
  const reserved = reserveDrawMatchIds(state.development, slotsOf(stages).length * edition.team.lineup.length);
  const reserve = Object.fromEntries(slotsOf(stages).map((slot, i) => [slot.key,
    reserved.matchIds.slice(i * edition.team.lineup.length, (i + 1) * edition.team.lineup.length)]));
  return { record: { edition, publishedAt: at, entrants, stages, reserve, ties: {}, withdrawals: [], advancements: {},
    seeding: seedRows[0] ? { sourceId: seedRows[0].sourceId, teamIds: [...seedOrder] } : null,
    groupConfirmation: null, finish: null, resolution: null }, development: reserved.snapshot };
}

function teamView(record, confirm) {
  const index = new Map();
  const source = input => {
    if (input.kind === 'entrant') return { id: input.id, pending: false };
    if (input.kind === 'winner') {
      const previous = index.get(input.key);
      return { id: previous.outcome?.winner ?? null, pending: !previous.outcome };
    }
    if (input.kind === 'group-rank') return { id: record.groupConfirmation?.tables.find(table => table.groupKey === input.groupKey)
      ?.rows.find(row => row.position === input.rank)?.participantId ?? null, pending: !record.groupConfirmation };
    return { id: null, pending: false };
  };
  const stages = record.stages.map(stage => ({ ...stage, rounds: stage.rounds.map(round => ({ ...round, slots: round.slots.map(slot => {
    const inputs = slot.inputs.map(source);
    const ids = inputs.map(input => input.id);
    const pending = inputs.some(input => input.pending);
    const tie = record.ties[slot.key] ?? null;
    let outcome = tie?.outcome ?? record.advancements[slot.key] ?? null;
    if (!outcome && !record.resolution && !pending && ids.filter(Boolean).length < 2 && confirm) outcome = confirm(slot.key, ids);
    const status = outcome?.kind ?? (record.resolution ? 'edition-cancelled' : pending ? 'pending' :
      ids.filter(Boolean).length < 2 ? 'awaiting-confirmation' : tie?.lockedAt ? 'locked' : 'lineup');
    const result = { ...slot, stageKey: stage.key, participantIds: ids, status, outcome, tie };
    index.set(slot.key, result);
    return result;
  }) })) }));
  return { stages, index };
}

function settleTeam(record, at) {
  if (record.resolution || record.finish || !record.stages.length || at.absoluteWeek !== record.edition.absoluteWeek) return record;
  const unqualified = new Set(record.withdrawals.map(row => row.teamId));
  const additions = [];
  const { index } = teamView(record, (key, ids) => {
    const winner = ids.find(id => id && !unqualified.has(id)) ?? null;
    const outcome = { kind: winner ? 'structural-advance' : 'vacant', winner, at };
    additions.push([key, outcome]);
    return outcome;
  });
  const final = index.get(record.stages.at(-1).terminal)?.outcome;
  const finish = final && [...index.values()].every(row => row.outcome) ? { kind: final.winner ? 'champion' : 'no-valid-result',
    champion: final.winner, at, rankingDisposition: 'team-only' } : null;
  return additions.length || finish ? { ...record, advancements: { ...record.advancements, ...Object.fromEntries(additions) }, finish } : record;
}

function groupChildEvidence(child, policyId) {
  const outcome = child.result?.outcome;
  const actualScore = outcome?.playedScore ?? null;
  const side = outcome?.lastOfficialRuling?.side;
  if (policyId !== 'm52b-gcr8-team-sandbox-v1' || ![0, 1].includes(side) || !outcome.winnerParticipantId) {
    return { index: child.index, matchId: outcome?.matchId ?? null, actualScore, tableScore: actualScore };
  }
  // §16.3.8 completion is only a calculation for the table.
  const winner = 1 - side;
  const games = actualScore?.games.map(row => [...row]) ?? [];
  const partial = [...(actualScore?.points ?? [0, 0])];
  while (games.filter(points => gameWinner(points) === winner).length < LAWS.gamesToWin) {
    let score = games.length === (actualScore?.games?.length ?? 0) ? partial : [0, 0];
    while (gameWinner(score) === null && score[winner] < LAWS.cap) {
      score = score.with(winner, score[winner] + 1);
    }
    if (gameWinner(score) !== winner) throw new RangeError('invalid table projection at the recorded abandonment boundary');
    games.push(score);
  }
  return { index: child.index, matchId: outcome.matchId, actualScore, tableScore: { games, points: null, complete: true } };
}

function confirmTeamGroups(state, record, at) {
  const stage = teamView(record).stages[0];
  if (stage?.kind !== 'group' || at.absoluteWeek !== record.edition.absoluteWeek) return reject('no-current-team-groups');
  if (record.groupConfirmation) return reject('team-groups-already-confirmed');
  const fixtures = stage.rounds.flatMap(round => round.slots);
  if (fixtures.some(slot => !slot.outcome)) return reject('team-groups-incomplete');
  const { rulesProfileId: policyId } = record.edition;
  const matches = fixtures.map(slot => {
    const contributions = slot.tie.children.map(child => groupChildEvidence(child, policyId));
    const difference = contributions.map(child => scoreDifferences(child.tableScore));
    // Match the causal withdrawal receipts as of this tie's disposition.
    const incomplete = slot.outcome.reason === 'withdrawal' ? slot.participantIds.filter(id =>
      record.withdrawals.some(row => row.teamId === id && compareStamps(row.at, slot.outcome.at) < 0)) : [];
    return { key: slot.key, groupKey: slot.groupKey, participantIds: slot.participantIds, winner: slot.outcome.winner,
      disqualified: incomplete, contributions,
      matchDiff: slot.outcome.wins[0] - slot.outcome.wins[1], gameDiff: difference.reduce((sum, row) => sum + row.gameDiff, 0),
      pointDiff: difference.reduce((sum, row) => sum + row.pointDiff, 0) };
  });
  const tables = stage.groups.map(group => confirmGroupTable({ group, matches: matches.filter(row => row.groupKey === group.key),
    unavailable: [], policyId, kind: 'team', seedContext: state.development.career.settlement.seedContext,
    taskKey: `${record.edition.id}:team-table:${group.key}` }));
  const groupConfirmation = { at, tables, matches };
  return { record: { ...record, groupConfirmation }, evidence: groupConfirmation };
}

function lineupStatus(state, record, entrant, lineup, blocked = []) {
  const { edition } = record;
  if (lineup.length !== edition.team.lineup.length) return 'team-lineup-shape';
  const selected = new Map();
  for (const [index, members] of lineup.entries()) {
    const category = edition.team.lineup[index];
    const athletes = members.map(id => state.development.career.entities.athletes.find(row => row.id === id));
    if (members.length !== (isPairCategory(category) ? 2 : 1) || new Set(members).size !== members.length ||
        members.some(id => !entrant.athleteIds.includes(id) || blocked.includes(id)) ||
        athletes.some(row => row?.status !== 'active') || athletes.filter(row => row.sex === 'male').length !== categoryMen[category]) {
      return 'team-lineup-ineligible';
    }
    for (const id of members) {
      const roles = selected.get(id) ?? new Set();
      if (roles.has(category) || roles.size >= (edition.team.maxAppearances ?? 2)) return 'team-lineup-conflict';
      roles.add(category);
      selected.set(id, roles);
      const health = state.development.development.athletes.find(row => row.athleteId === id)?.health;
      const acute = latestAcuteInjury(state.development, id, edition.absoluteWeek);
      if (!health || medicalRestrictions(health, acute, false).match.status === 'blocked') return 'team-lineup-medical-block';
    }
  }
  return null;
}

function taskFor(state, record, slot, tie, index) {
  const { edition } = record;
  const category = edition.team.lineup[index], project = edition.projects.find(row => row.category === category);
  const matchId = record.reserve[slot.key][index];
  const key = `${slot.key}-child-${index + 1}`;
  const entries = slot.participantIds.map((id, side) => {
    const team = record.entrants.find(row => row.id === id);
    const athleteIds = tie.lineups[side].lineup[index];
    const pair = isPairCategory(category);
    const entrant = { kind: pair ? 'pair' : 'athlete',
      id: pair ? createPairId(state.careerId, category, ...athleteIds) : athleteIds[0] };
    return { id: `${id}:${category}:${entrant.id}`, entrant, athleteIds: [...athleteIds], representative: team.representative };
  });
  return { id: matchTaskId(matchId), matchId, category, projectId: project.id, stageKey: slot.stageKey, slotKey: key, absoluteWeek: edition.absoluteWeek,
    rulesetId: project.rulesetId, parametersId: project.parametersId, participantIds: entries.map(row => row.id), entries,
    source: { drawId: `m52-team-draw:${edition.id}`, drawVersion: 1, editionId: edition.id, templateId: edition.templateId, scope: edition.scope,
      rulesProfileId: edition.rulesProfileId, name: edition.name, teamKind: edition.kind, tieKey: slot.key } };
}

function teamWins(tie) {
  const wins = [0, 0];
  for (const child of tie.children) {
    const winner = child.result?.outcome?.winnerParticipantId ?? null;
    if (winner) wins[child.result.task.participantIds.indexOf(winner)]++;
  }
  return wins;
}

function sportingDecision(team, tie) {
  const wins = teamWins(tie);
  const high = Math.max(...wins);
  const clinched = team.matchesToWin !== null && !team.playAll && high >= team.matchesToWin;
  if (!clinched && !tie.children.every(child => child.status === 'decided')) return null;
  const winner = wins[0] === wins[1] || team.matchesToWin !== null && high < team.matchesToWin
    ? null : tie.teamIds[wins.indexOf(high)];
  return { winner, wins, clinched };
}

function terminalRuling(state, record, action, context, decision) {
  const { edition } = record;
  const boundary = state.receipts.findLast(row => row.command.type === 'team' && row.command.editionId === edition.id &&
    row.command.action.kind === 'child' && row.command.action.tieKey === action.tieKey && row.proof.evidence.child.result.decided);
  const authorizations = (context.teamResultAuthorizations ?? []).filter(row => row.kind === action.kind && row.tieKey === action.tieKey &&
    row.editionId === edition.id && row.rulesProfileId === edition.rulesProfileId && row.policyId === TERMINAL_RULING_POLICY &&
    row.reason === action.reason && row.decisionId === action.decisionId && row.terminalRevision === boundary?.revision && key(row.sourceId));
  if (!boundary || authorizations.length !== 1) return null;
  return { policyId: TERMINAL_RULING_POLICY, rulesProfileId: edition.rulesProfileId, sourceId: authorizations[0].sourceId,
    decisionId: action.decisionId, reason: action.reason, terminalRevision: boundary.revision, terminalAt: boundary.at,
    sportingWinner: decision.winner };
}

const stoppedChildren = (children, reason) => children.map(child => child.status === 'scheduled' ?
  { ...child, status: 'not-held', reason } : child);

function takeTieAction(state, request, at, context, record, action, execute) {
  const { edition } = record;
  const slot = teamView(record).index.get(action.tieKey);
  if (!slot || slot.outcome || slot.participantIds.some(id => !id)) return reject('team-tie-not-open');
  if (at.absoluteWeek !== edition.absoluteWeek) return reject('match-week-conflict');
  const withdrawals = slot.participantIds.map(id => record.withdrawals.find(row => row.teamId === id) ?? null);
  const prior = slot.tie ?? { key: slot.key, teamIds: slot.participantIds, lineups: [null, null], lineupHistory: [], lockedAt: null,
    children: edition.team.lineup.map((category, index) => ({ index, category, status: 'scheduled', result: null })), outcome: null };
  const decision = sportingDecision(edition.team, prior);
  const review = ['confirm-tie', 'rule-tie', 'void-tie-result'].includes(action.kind);
  if (!review && decision) return reject('team-sporting-result-determined');
  if (!review && withdrawals.some(Boolean)) return reject('team-withdrawn');
  let tie = prior, development = state.development, clip = null;
  if (['submit-lineup', 'replace-lineup'].includes(action.kind)) {
    const entrant = record.entrants.find(row => row.id === slot.participantIds[action.side]);
    if (action.kind === 'submit-lineup' ? prior.lockedAt || prior.lineups[action.side] : prior.children.some(row => row.result)) {
      return reject('team-lineup-replacement-required');
    }
    const sourceId = approval(context, edition, action, row => row.tieKey === slot.key && row.teamId === entrant.id &&
      same(row.lineup, action.lineup));
    if (!sourceId) return reject('team-lineup-authorization-required');
    const invalid = lineupStatus(state, record, entrant, action.lineup);
    if (invalid) return reject(invalid);
    const submitted = { lineup: structuredClone(action.lineup), sourceId, at };
    tie = { ...prior, lockedAt: null, lineups: prior.lineups.with(action.side, submitted),
      lineupHistory: [...prior.lineupHistory, { kind: action.kind, side: action.side, ...submitted }] };
  } else if (action.kind === 'lock-lineup') {
    if (prior.lockedAt || prior.lineups.some(row => !row)) return reject('team-lineup-not-submitted');
    for (const side of sides) {
      const invalid = lineupStatus(state, record, record.entrants.find(row => row.id === slot.participantIds[side]), prior.lineups[side].lineup);
      if (invalid) return reject(invalid);
    }
    tie = { ...prior, lockedAt: at, lineupHistory: [...prior.lineupHistory, { kind: action.kind, at }] };
  } else if (action.kind === 'child') {
    if (!prior.lockedAt) return reject('team-lineup-not-locked');
    const child = prior.children[action.index];
    const next = prior.children.find(row => !['decided', 'not-held'].includes(row.status));
    if (!child || child !== next) return reject('team-child-order-conflict');
    const task = child.result?.task ?? taskFor(state, record, slot, prior, action.index);
    const retired = prior.children.flatMap(row => {
      const outcome = row.result?.outcome;
      const ruling = outcome?.lastOfficialRuling;
      return ruling?.kind === 'retirement-in-match' || ruling?.kind === 'withdrawal-before-start'
        ? outcome && row.result.task.entries[ruling.side].athleteIds.filter(id =>
          !ruling.medical?.length || ruling.medical.some(medical => medical.athleteId === id)) : [];
    });
    const missing = task.entries.map(entry => entry.athleteIds.some(id => retired.includes(id)));
    const ruling = action.action.ruling;
    if (missing.every(Boolean)) {
      if (ruling?.kind !== 'cancelled' || ruling.reason !== 'no-eligible-entrants') return reject('team-child-athlete-withdrawn');
    } else if (missing.includes(true) && (ruling?.kind !== 'withdrawal-before-start' || ruling.side !== missing.indexOf(true))) {
      return reject('team-child-athlete-withdrawn');
    }
    if (ruling?.kind === 'cancelled' && (ruling.reason === 'event-cancelled' ||
      ruling.reason === 'no-eligible-entrants' && !missing.every(Boolean))) return reject('team-child-cancellation-scope');
    const performed = execute(state, task, action.action, request);
    if (performed.status === 'rejected') return performed;
    development = performed.development;
    clip = performed.clip;
    tie = { ...prior, children: prior.children.with(action.index, { ...child, status: performed.record.decided ? 'decided' : 'in-progress',
      result: performed.record }) };
    if (sportingDecision(edition.team, tie)?.clinched) {
      tie.children = stoppedChildren(tie.children, 'tie-clinched');
    }
  } else if (action.kind === 'confirm-tie') {
    if (!decision) return reject('team-tie-incomplete');
    const { wins, winner } = decision;
    tie = { ...prior, outcome: { kind: winner ? 'confirmed' : 'no-valid-result', winner, wins, at } };
  } else if (action.kind === 'void-tie-result') {
    if (!decision) return reject('team-tie-incomplete');
    const ruling = terminalRuling(state, record, action, context, decision);
    if (!ruling) return reject('team-result-ruling-authorization-required');
    tie = { ...prior, outcome: { kind: 'result-voided', winner: null, wins: decision.wins, at, ruling } };
  } else {
    if (decision) return reject('team-sporting-result-determined');
    if (prior.children.some(child => live(child.result?.status))) return reject('team-live-child-requires-ruling');
    const sourceId = approval(context, edition, action, row => row.tieKey === slot.key && row.reason === action.reason);
    const withdrawalEvidence = action.reason === 'withdrawal' ? withdrawals.filter(Boolean) : null;
    if (!sourceId || withdrawalEvidence?.length === 0) return reject('team-tie-authorization-required');
    const winner = withdrawalEvidence?.length === 1 ? slot.participantIds[withdrawals.indexOf(null)] : null;
    const outcome = { kind: winner ? 'walkover' : 'cancelled', winner, at, wins: teamWins(prior), reason: action.reason, sourceId };
    tie = { ...prior, children: stoppedChildren(prior.children, action.reason), outcome };
  }
  const evidence = action.kind === 'child'
    ? { tieKey: tie.key, child: tie.children[action.index], notHeld: tie.children.filter(row => row.status === 'not-held').map(row => row.index) }
    : { tieKey: tie.key, outcome: tie.outcome, change: tie.lineupHistory.at(-1) ?? null };
  return { record: { ...record, ties: { ...record.ties, [slot.key]: tie } }, development, clip, evidence };
}

export function applyTeamCommand(state, request, context, at, execute) {
  const { editionId, action } = request.command;
  const edition = state.teamEditions?.find(row => row.id === editionId);
  const before = teamCompetition(state, editionId);
  if (!edition || at.absoluteWeek > edition.absoluteWeek) return reject('unknown-or-past-team-edition');
  if (before?.finish || before?.resolution) return reject('team-edition-finalized');
  let result;
  if (action.kind === 'publish') {
    if (before) return reject('team-edition-published');
    if (at.absoluteWeek < edition.entryCloseWeek) return reject('team-admission-window-open');
    result = createCompetition(state, edition, at, context);
    result.evidence = result.record;
  } else if (action.kind === 'resolve-edition') {
    const sourceId = approval(context, edition, action, row => row.resolution === action.resolution && row.reason === action.reason);
    if (!sourceId) return reject('team-edition-authorization-required');
    if (Object.values(before?.ties ?? {}).some(tie => tie.children.some(child => live(child.result?.status)))) {
      return reject('team-live-child-requires-ruling');
    }
    if (Object.values(before?.ties ?? {}).some(tie => !tie.outcome && sportingDecision(edition.team, tie))) {
      return reject('team-edition-pending-tie-confirmation');
    }
    const entrants = before?.entrants ?? admittedTeams(state, edition, context);
    const stage = validateTeamEdition(edition)[0];
    const minimum = stage.kind === 'group' ? Math.max(2 * (stage.groups ?? 1), stage.advance) : 2;
    if (action.resolution === 'skipped' && (before || at.absoluteWeek !== edition.absoluteWeek || entrants.length >= minimum ||
        action.reason !== (entrants.length ? 'insufficient-entrants' : 'no-entrants'))) return reject('team-skip-evidence-mismatch');
    const resolution = { at, sourceId, status: action.resolution, reason: action.reason, releasedTeamIds: entrants.map(team => team.id) };
    const ties = Object.fromEntries(Object.entries(before?.ties ?? {}).map(([key, tie]) => [key,
      tie.outcome ? tie : { ...tie, children: stoppedChildren(tie.children, 'edition-cancelled') }]));
    const record = { ...(before ?? { edition, entrants, stages: [], publishedAt: null, withdrawals: [], advancements: {}, finish: null }),
      ties, resolution };
    result = { record, evidence: resolution };
  } else if (!before) return reject('team-edition-unpublished');
  else if (action.kind === 'withdraw-team') {
    if (!before.entrants.some(row => row.id === action.teamId) || before.withdrawals.some(row => row.teamId === action.teamId)) {
      return reject('team-withdrawal-ineligible');
    }
    if (Object.values(before.ties).some(tie => tie.teamIds.includes(action.teamId) && tie.children.some(child => live(child.result?.status)))) {
      return reject('team-live-child-requires-ruling');
    }
    const sourceId = approval(context, edition, action, row => row.teamId === action.teamId);
    if (!sourceId) return reject('team-withdrawal-authorization-required');
    const withdrawal = { teamId: action.teamId, sourceId, at };
    result = { record: { ...before, withdrawals: [...before.withdrawals, withdrawal] }, evidence: withdrawal };
  } else if (action.kind === 'confirm-groups') result = confirmTeamGroups(state, before, at);
  else result = takeTieAction(state, request, at, context, before, action, execute);
  if (result.status === 'rejected') return result;
  const record = settleTeam(result.record, at);
  const teamCompetitions = before ? state.teamCompetitions.with(state.teamCompetitions.indexOf(before), record) :
    [...(state.teamCompetitions ?? []), record];
  return { patch: { teamCompetitions, ...(result.development ? { development: result.development } : {}) },
    proof: { editionId, evidence: result.evidence, advancements: record.advancements, finish: record.finish }, clip: result.clip };
}

export function openTeamWeek(state, at) {
  if (!state.teamCompetitions) return null;
  const competitions = state.teamCompetitions.map(record => settleTeam(record, at));
  return same(state.teamCompetitions, competitions) ? null : competitions;
}

export function readTeamEdition(state, editionId) {
  const edition = state.teamEditions?.find(row => row.id === editionId);
  if (!edition) return null;
  const record = teamCompetition(state, editionId);
  if (!record) return structuredClone({ edition, phase: 'unpublished' });
  return structuredClone({ ...record, stages: teamView(record).stages, phase: record.resolution?.status ?? (record.finish ? 'completed' :
    Object.values(record.ties).some(tie => tie.children.some(child => child.result)) ? 'executing' : 'published') });
}
