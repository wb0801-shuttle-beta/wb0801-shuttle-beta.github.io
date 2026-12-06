import { ATTRIBUTE_KEYS, STARTER_PARAMETERS, starterAllocation } from './attributes.js';
import { validateCareer } from './career.js';
import { createEntityId, isToken } from './identity.js';
import { createCareerRandomness } from './random.js';
import { WEEKS_PER_SEASON } from './time.js';
import { exact } from './transaction-data.js';
import { initializeSettlement } from './transactions.js';
import { createPhysique, isTrialTargetHeight } from './physique.js';

const PROFILE = ['name', 'sex', 'associationId', 'hand', 'adultTargetHeightMm', 'appearanceSeed'];
const OPTION = ['mode', 'futureSeed', 'presentationSeed', 'ratings', 'profile'];
const MODES = ['guided', 'free', 'direct-club'];
const text = value => typeof value === 'string' && value.trim().length > 0;

// Only used at the creation boundary. During a career, current ratings may legally diverge.
export function validateInitialCreation(state, expectedRatings) {
  const check = validateCareer(state);
  if (!check.ok) return check;
  const issues = [];
  const initial = state.opening?.initialRatings;
  const player = state.entities.athletes.find(athlete => athlete.id === state.opening?.athleteId);
  if (!initial || !player?.ratings) return { ok: false, issues: [{ code: 'missing-initial-player' }] };
  const same = (first, second) => ATTRIBUTE_KEYS.every(key => first[key] === second[key]);
  if (!same(initial, player.ratings)) issues.push({ code: 'creation-rating-mismatch', path: 'entities.athletes' });
  try {
    if (!same(initial, starterAllocation(expectedRatings).ratings)) {
      issues.push({ code: 'creation-allocation-mismatch', path: 'opening.initialRatings' });
    }
  } catch {
    issues.push({ code: 'creation-allocation-mismatch', path: 'opening.initialRatings' });
  }
  return { ok: issues.length === 0, issues };
}

// The world loader supplies a validated, career-scoped materialization of the initial world.
export function initializeCareer(world, options) {
  if (!exact(world, ['worldSnapshotId', 'historySeed', 'baseline']) || !isToken(world.historySeed) ||
      !validateCareer(world.baseline).ok || Object.hasOwn(world.baseline, 'opening') || Object.hasOwn(world.baseline, 'settlement')) {
    throw new TypeError('expected an unopened, career-scoped world snapshot');
  }
  const direct = options?.mode === 'direct-club';
  if (!MODES.includes(options?.mode) || !exact(options, direct ? [...OPTION, 'clubName'] : OPTION) ||
      (direct && !text(options.clubName))) throw new TypeError('invalid opening options');
  const { profile } = options;
  const fields = [...PROFILE, ...['kitRef', 'designRef'].filter(key => Object.hasOwn(profile ?? {}, key))];
  if (!exact(profile, fields) || !text(profile.name) || !['male', 'female'].includes(profile.sex) ||
      !['left', 'right'].includes(profile.hand) || !isToken(profile.appearanceSeed) ||
      !isTrialTargetHeight(profile.adultTargetHeightMm) ||
      !world.baseline.entities.associations.some(row => row.id === profile.associationId)) throw new TypeError('invalid opening profile');
  const allocation = starterAllocation(options.ratings);
  if (allocation.status !== 'complete') throw new RangeError('starter budget must be fully allocated');
  const seedContext = { worldSnapshotId: world.worldSnapshotId, futureSeed: options.futureSeed };
  const rng = createCareerRandomness(seedContext, options.presentationSeed);
  const career = structuredClone(world.baseline);
  const { entities, nextSerial, careerId } = career;
  const athleteId = createEntityId(careerId, 'athlete', nextSerial.athlete++);
  const openedAtWeek = career.clock.absoluteWeek;
  const bornAtWeek = openedAtWeek - STARTER_PARAMETERS.age * WEEKS_PER_SEASON;
  const appearance = { seed: profile.appearanceSeed, revision: 1 };
  for (const key of ['kitRef', 'designRef']) {
    if (Object.hasOwn(profile, key)) appearance[key] = profile[key];
  }
  entities.athletes.push({
    id: athleteId, name: profile.name.trim(), sex: profile.sex, hand: profile.hand, status: 'active',
    bornAtWeek,
    associationId: profile.associationId, appearance,
    physique: createPhysique({ sex: profile.sex, bornAtWeek, adultTargetHeightMm: profile.adultTargetHeightMm }, openedAtWeek),
    ratings: allocation.ratings, talent: { ...STARTER_PARAMETERS.talent }, specialties: [],
  });
  let clubId = null;
  if (direct) {
    clubId = createEntityId(careerId, 'club', nextSerial.club++);
    entities.clubs.push({ id: clubId, name: options.clubName.trim(), associationId: profile.associationId });
  }
  career.rng = rng;
  career.roster ??= [];
  const opening = {
    mode: options.mode, phase: direct ? 'club-created' : 'prologue', athleteId, clubId, openedAtWeek,
    prologueCategory: direct ? null : profile.sex === 'male' ? 'MS' : 'WS',
    historySeed: world.historySeed, parametersId: STARTER_PARAMETERS.id, scaleId: STARTER_PARAMETERS.scaleId,
    initialRatings: { ...allocation.ratings },
  };
  const state = { ...initializeSettlement(career, seedContext), opening };
  const verification = validateInitialCreation(state, options.ratings);
  if (!verification.ok) throw new TypeError('invalid opening profile: ' + verification.issues[0].path);
  return state;
}
