import { AGE_CAPACITY_ID } from '../core/age-capacity.js';
import { ATTRIBUTE_KEYS, starterAllocation, STARTER_PARAMETERS } from '../core/attributes.js';
import { confirmCreation, createDraft, STARTER_TEMPLATES } from '../core/creation-draft.js';
import { createCareerId, createEntityId, isToken } from '../core/identity.js';
import { createPhysique, readAthleteBody } from '../core/physique.js';
import { deriveTaskStream } from '../core/random.js';
import { describeWeek, WEEKS_PER_SEASON } from '../core/time.js';
import { exact } from '../core/transaction-data.js';
import { competitionParameters } from '../match/doubles.js';
import { LAWS } from '../match/rules.js';
import { TACTIC_TEMPLATES } from '../match/tactics.js';
import { normalizeTrainingPlan, recommendTraining } from '../training/conditioning.js';
import { createDevelopmentSnapshot, openDevelopmentWeek, prepareDevelopmentClose, readDevelopmentReport,
  startDevelopmentMatch, submitDevelopmentClose, validateDevelopmentSnapshot, withdrawDevelopmentMatch } from '../training/development-week.js';
import { assessInjuryRisk, readInjuryRestrictions } from '../training/injury.js';
import { finishTrainingWeek } from '../training/week.js';
import * as settlement from '../training/settlement.js';
import { previewAssociations, previewWorld, previewWorlds } from '../../preview/creation/worlds.js';

export const PLAYABLE_FORMAT = 'shuttle-dynasty-preview-m43-v1';
const AGE_MODEL = Object.freeze({ ageModel: AGE_CAPACITY_ID });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const formats = {
  'open-week': ['plan', 'compete'], 'start-match': ['acknowledged'], 'advance-match': ['stop'],
  tactic: ['template'], withdraw: [], 'close-week': [],
};

function normalizeDraft(draft) {
  if (!previewWorlds.has(draft?.worldId)) throw new RangeError('unknown test world');
  if (draft.status !== 'editing' || !previewAssociations.some(row => row.id === draft.profile?.associationId) ||
      !Object.keys(draft.profile).every(key => ['name','sex','associationId','hand','adultTargetHeightMm','appearanceSeed','kitRef'].includes(key))) {
    throw new TypeError('invalid creation draft');
  }
  const allocation = starterAllocation(draft.allocation?.ratings);
  if (allocation.status !== 'complete') throw new RangeError('complete the starter budget');
  if (draft.templateId !== null && !Object.hasOwn(STARTER_TEMPLATES, draft.templateId)) throw new TypeError('invalid starter template');
  return { ...createDraft(draft), allocation, templateId: draft.templateId };
}

export function createPlayable(rawDraft, tokens) {
  if (!exact(tokens, ['careerToken', 'futureSeed', 'presentationSeed']) ||
      !Object.values(tokens).every(isToken) || new Set(Object.values(tokens)).size !== 3) throw new TypeError('invalid career seeds');
  const draft = normalizeDraft(rawDraft), world = previewWorld(draft.worldId);
  const careerId = createCareerId(tokens.careerToken);
  world.baseline.careerId = careerId;
  world.baseline.revision = deriveTaskStream({ worldSnapshotId: draft.worldId, futureSeed: tokens.futureSeed }, 'world',
    'preview-genesis:' + careerId).state;
  const association = previewAssociations.findIndex(row => row.id === draft.profile.associationId);
  world.baseline.entities.associations = world.baseline.entities.associations.map((row, i) =>
    ({ ...row, id: createEntityId(careerId, 'association', i + 1) }));
  const materialized = { ...draft, profile: { ...draft.profile, associationId: world.baseline.entities.associations[association].id } };
  const career = confirmCreation(materialized, world, tokens).result;
  const starter = career.entities.athletes[0], absoluteWeek = career.clock.absoluteWeek;
  const bornAtWeek = absoluteWeek - 20 * WEEKS_PER_SEASON;
  const opponent = {
    ...starter, id: createEntityId(careerId, 'athlete', career.nextSerial.athlete++),
    name: draft.worldId === 'qa-m22-qinglan' ? '青岚练习对手' : '星屿练习对手', hand: 'right', bornAtWeek,
    appearance: { seed: deriveTaskStream(career.settlement.seedContext, 'world', 'synthetic-opponent-appearance').state, revision: 1 },
    physique: createPhysique({ sex: starter.sex, bornAtWeek, adultTargetHeightMm: starter.sex === 'male' ? 1780 : 1700 }, absoluteWeek),
    ratings: Object.fromEntries(ATTRIBUTE_KEYS.map((key, i) => [key, 43 + (i * 3 % 12)])),
    talent: { ...STARTER_PARAMETERS.talent },
  };
  career.entities.athletes.push(opponent);
  return { format: PLAYABLE_FORMAT, genesis: { draft: structuredClone(draft), tokens: { ...tokens } },
    actions: [], snapshot: createDevelopmentSnapshot(career) };
}

function nextTokens(game, action) {
  const { seedContext } = game.snapshot.career.settlement;
  const prefix = 'preview-' + action + ':' + game.actions.length;
  return { transactionId: deriveTaskStream(seedContext, 'world', prefix + ':transaction').state,
    revision: deriveTaskStream(seedContext, 'world', prefix + ':revision').state };
}

function addWeekend(snapshot) {
  const career = structuredClone(snapshot.career);
  const { careerId, entities, clock, nextSerial } = career;
  const allocate = kind => createEntityId(careerId, kind, nextSerial[kind]++);
  const starter = entities.athletes.find(row => row.id === career.opening.athleteId);
  const opponent = entities.athletes.find(row => row.id !== starter.id);
  const category = starter.sex === 'male' ? 'MS' : 'WS';
  const eventId = allocate('event'), matchId = allocate('match');
  entities.events.push({ id: eventId, name: '周末测试赛', kind: 'individual', absoluteWeek: clock.absoluteWeek,
    rulesetId: LAWS.id, parametersId: competitionParameters(category, AGE_MODEL), categories: [category] });
  const entryIds = [starter, opponent].map(athlete => {
    const id = allocate('entry');
    entities.registrations.push({ id, eventId, category, entrant: { kind: 'athlete', id: athlete.id },
      representative: null, status: 'accepted' });
    return id;
  });
  const snapshots = [starter, opponent].map(athlete => ({ athleteId: athlete.id, name: athlete.name,
    clubId: athlete.id === starter.id ? career.opening.clubId : null, appearanceRevision: athlete.appearance.revision }));
  entities.matches.push({ id: matchId, eventId, category, entryIds, status: 'planned', at: null, result: null, snapshots });
  return { snapshot: { ...snapshot, career }, matchId };
}

function actionFrom(input) {
  const { type } = input ?? {};
  if (!Object.hasOwn(formats, type) || !exact(input, ['type', ...formats[type]])) throw new TypeError('invalid preview action');
  if (type === 'open-week') {
    if (typeof input.compete !== 'boolean') throw new TypeError('choose whether to play this weekend');
    return { type, plan: input.plan === null ? null : normalizeTrainingPlan(input.plan), compete: input.compete };
  }
  if (type === 'start-match' && typeof input.acknowledged !== 'boolean') throw new TypeError('invalid participation choice');
  if (type === 'advance-match' && !['flight','point','interval'].includes(input.stop)) throw new TypeError('invalid match boundary');
  if (type === 'tactic' && !Object.hasOwn(TACTIC_TEMPLATES, input.template)) throw new TypeError('invalid match tactics');
  return { type, ...Object.fromEntries(formats[type].map(key => [key, input[key]])) };
}

function currentPhase(snapshot) {
  if (!snapshot.activity) return 'plan';
  const matchId = snapshot.activity.matchIds[0];
  if (!matchId || snapshot.activity.withdrawals.some(row => row.matchId === matchId)) return 'close';
  const status = snapshot.career.entities.matches.find(row => row.id === matchId)?.status;
  return { planned: 'weekend', live: 'match', completed: 'result' }[status];
}

export function applyPlayable(game, input, { capture = false } = {}) {
  const action = actionFrom(input), before = game.snapshot, { type } = action;
  const athleteId = before.career.opening.athleteId;
  const phase = currentPhase(before), matchId = before.activity?.matchIds[0];
  let snapshot = before, clip;
  if (type === 'open-week' && phase === 'plan') {
    const scheduled = action.compete ? addWeekend(before) : { snapshot: before };
    snapshot = openDevelopmentWeek(scheduled.snapshot, { plans: action.plan ? [{ athleteId, plan: action.plan }] : [],
      matchIds: scheduled.matchId ? [scheduled.matchId] : [] });
  } else if (type === 'start-match' && phase === 'weekend') {
    const outcome = startDevelopmentMatch(before, { ...nextTokens(game,type), matchId,
      acknowledged: action.acknowledged ? [athleteId] : [], arrangements: { ...AGE_MODEL,
        tactics: [{ mode: 'manual' }, { mode: 'auto' }] } });
    if (outcome.status !== 'started') return { game, ...outcome };
    snapshot = outcome.snapshot;
  } else if (type === 'withdraw' && phase === 'weekend') {
    snapshot = withdrawDevelopmentMatch(before, { athleteId, matchId });
  } else if (type === 'tactic' && phase === 'match') {
    const expectedSeq = before.loads[matchId].checkpoint.state.seq;
    const outcome = settlement.commitLoadTactic(before, matchId, { ...nextTokens(game,type), side: 0,
      template: action.template, expectedSeq });
    if (outcome.status !== 'accepted') return { game, ...outcome };
    snapshot = outcome.snapshot;
  } else if (type === 'advance-match' && phase === 'match') {
    const segment = settlement.prepareLoadSegment(before, matchId, { ...nextTokens(game,type), stop: action.stop, capture });
    const outcome = settlement.submitLoadSegment({ read: () => before, write: accepted => { snapshot = accepted; } }, segment);
    if (outcome.status !== 'accepted') throw new RangeError('match checkpoint rejected: ' + outcome.code);
    if (capture) clip = { initial: segment.initial, state: segment.checkpoint.state, batches: segment.batches };
  } else if (type === 'close-week' && ['close','result'].includes(phase)) {
    const candidate = prepareDevelopmentClose(before, nextTokens(game,type));
    const outcome = submitDevelopmentClose({ read: () => before, write: accepted => { snapshot = accepted; } }, candidate);
    if (outcome.status !== 'accepted') throw new RangeError('week checkpoint rejected: ' + outcome.code);
  } else {
    throw new RangeError('action is unavailable in the current week phase');
  }
  return { game: { ...game, snapshot, actions: [...game.actions, action] }, ...(clip ? { clip } : {}) };
}

export function validatePlayable(game) {
  if (!exact(game, ['format','genesis','actions','snapshot']) || game.format !== PLAYABLE_FORMAT ||
      !exact(game.genesis, ['draft','tokens']) || !Array.isArray(game.actions) || game.actions.length > 12000) {
    throw new TypeError('invalid isolated preview format');
  }
  const { draft, tokens } = game.genesis, { career } = game.snapshot;
  const world = previewWorlds.get(draft.worldId);
  if (!world || career.settlement?.seedContext.worldSnapshotId !== draft.worldId ||
      career.settlement.seedContext.futureSeed !== tokens.futureSeed || career.opening?.historySeed !== world.historySeed ||
      career.careerId !== createCareerId(tokens.careerToken)) throw new TypeError('invalid world or career provenance');
  validateDevelopmentSnapshot(game.snapshot, { verifyTaskReplay: false });
  return { careerId: career.careerId, worldId: draft.worldId };
}

// Imported or recovered data earns authority by reconstructing every action
// from the trusted local world specification. Receipts alone are a consistency
// check, not permission to insert rewards, body state or RNG values.
export function verifyPlayable(game) {
  const identity = validatePlayable(game);
  let rebuilt = createPlayable(game.genesis.draft, game.genesis.tokens);
  for (const action of game.actions) {
    const next = applyPlayable(rebuilt, action).game;
    if (next === rebuilt) throw new TypeError('unauthorized action in preview proof');
    rebuilt = next;
  }
  if (!same(rebuilt, game)) throw new TypeError('preview action proof does not authorize the stored snapshot');
  return identity;
}

export function readPlayable(game) {
  const { snapshot } = game, { career, development, activity, week: trainingWeek } = snapshot;
  const athlete = career.entities.athletes.find(row => row.id === career.opening.athleteId);
  const tracked = development.athletes.find(row => row.athleteId === athlete.id);
  const current = trainingWeek?.athletes.find(row => row.athleteId === athlete.id);
  const condition = current?.condition ?? tracked.condition;
  const absoluteWeek = career.clock.absoluteWeek, matchId = activity?.matchIds[0];
  const matchRecord = matchId && career.entities.matches.find(row => row.id === matchId);
  const match = snapshot.loads[matchId];
  return { phase: currentPhase(snapshot), week: { absoluteWeek, ...describeWeek(absoluteWeek) },
    athlete: { id: athlete.id, name: athlete.name, hand: athlete.hand, sex: athlete.sex, ratings: athlete.ratings,
      association: career.entities.associations.find(row => row.id === athlete.associationId)?.name },
    body: readAthleteBody(athlete, absoluteWeek), condition, world: previewWorlds.get(game.genesis.draft.worldId).name,
    mode: career.opening.mode, health: readInjuryRestrictions(tracked.health),
    plan: activity ? activity.plans.find(row => row.athleteId === athlete.id)?.plan ?? null : null,
    previousPlan: game.actions.findLast(row => row.type === 'open-week')?.plan ?? null,
    advice: recommendTraining(condition), report: readDevelopmentReport(snapshot, athlete.id),
    match: matchRecord ? { id: matchId, category: matchRecord.category, status: matchRecord.status,
      labels: matchRecord.snapshots.map(row => row.name), result: matchRecord.result, ...(match ? { ...match.checkpoint.state,
        summary: match.summary } : {}), withdrawal: activity.withdrawals.find(row => row.matchId === matchId) ?? null } : null };
}

export function previewTrainingRisk(game, plan) {
  const { snapshot } = game;
  if (currentPhase(snapshot) !== 'plan') throw new RangeError('training is already scheduled');
  const { athlete } = readPlayable(game);
  const row = snapshot.development.athletes.find(item => item.athleteId === athlete.id);
  const source = snapshot.career.entities.athletes.find(item => item.id === athlete.id);
  const opened = openDevelopmentWeek(snapshot, { plans: plan ? [{ athleteId: athlete.id, plan }] : [] });
  const finished = finishTrainingWeek(opened.week);
  const outcome = finished.growth.find(item => item.athleteId === athlete.id);
  const condition = finished.athletes.find(item => item.athleteId === athlete.id).condition;
  const exposure = assessInjuryRisk(row.health, { athlete: source, absoluteWeek: outcome.input.absoluteWeek,
    condition, training: outcome.input.training, match: {}, load: outcome.load, recovery: outcome.input.recovery,
    seedContext: snapshot.career.settlement.seedContext, sources: { trainingId: plan ? 'training:preview-forecast' : null, matchTaskIds: [] } });
  const risk = Math.max(exposure.occurrence, exposure.aggravation);
  return risk >= .06 ? 'high' : risk >= .016 ? 'watch' : 'low';
}
