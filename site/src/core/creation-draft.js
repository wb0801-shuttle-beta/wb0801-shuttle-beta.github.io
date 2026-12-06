import { ATTRIBUTE_KEYS, resetStarterAllocation, STARTER_PARAMETERS, starterAllocation } from './attributes.js';
import { initializeCareer } from './new-career.js';

export const TEMPLATE_PARAMETERS = Object.freeze({ id: 'm22-trial-45-v1', reserve: 45 });
function template(name, description, points) {
  const ratings = Object.fromEntries(ATTRIBUTE_KEYS.map((key, index) => [key, points[index]]));
  if (starterAllocation(ratings).unallocated !== TEMPLATE_PARAMETERS.reserve) throw new Error('incorrect template reserve');
  return Object.freeze({ name, description, ratings: Object.freeze(ratings) });
}

export const STARTER_TEMPLATES = Object.freeze({
  balanced: template('全能型', '控球、耐力与稳定性较均衡，假动作留有提升空间。',
    [45, 44, 52, 45, 41, 39, 43, 48, 52, 50, 46, 53, 48, 43, 41]),
  attack: template('进攻型', '杀球、起动与步法突出，受压防守和变线较弱。',
    [60, 39, 44, 35, 48, 38, 59, 53, 45, 45, 39, 47, 45, 48, 45]),
  placement: template('拉吊型', '擅长控球、伪装与空档判断，平抽与爆发力较弱。',
    [38, 55, 59, 38, 32, 58, 34, 51, 45, 56, 52, 50, 40, 38, 44]),
  counter: template('防守反击型', '防守、耐力和抗压突出，主动下压与开球较弱。',
    [36, 41, 48, 61, 40, 34, 40, 51, 57, 51, 52, 50, 57, 34, 38]),
  frontcourt: template('双打前场型', '网前、平抽挡和接发突出，后场杀球与耐力较弱。',
    [31, 62, 47, 43, 60, 53, 54, 40, 33, 47, 41, 42, 39, 48, 50]),
});

const metadata = ['mode', 'worldId', 'profile', 'clubName'];
function requireEditing(draft) {
  if (draft?.status !== 'editing') throw new TypeError('creation draft is locked');
}

export function createDraft({ mode, worldId, profile, clubName = '' }) {
  return { mode, worldId, profile: { ...profile }, clubName,
    status: 'editing', allocation: resetStarterAllocation(), templateId: null };
}

export function editDraft(draft, changes) {
  requireEditing(draft);
  if (!changes || Object.keys(changes).some(key => !metadata.includes(key))) throw new TypeError('invalid draft changes');
  return { ...draft, ...changes, profile: Object.hasOwn(changes, 'profile') ? { ...changes.profile } : draft.profile };
}

export function draftRatingBounds(draft, key) {
  const { ratings, unallocated } = draft.allocation;
  if (!Object.hasOwn(ratings, key)) throw new RangeError('unknown attribute');
  return { min: STARTER_PARAMETERS.min, max: Math.min(STARTER_PARAMETERS.max, ratings[key] + unallocated) };
}

export function setDraftRating(draft, key, value) {
  requireEditing(draft);
  if (!Number.isSafeInteger(value)) throw new RangeError('expected a whole rating');
  const { min, max } = draftRatingBounds(draft, key);
  const next = Math.max(min, Math.min(max, value));
  if (next === draft.allocation.ratings[key]) return draft;
  return { ...draft, allocation: starterAllocation({ ...draft.allocation.ratings, [key]: next }) };
}

export function changeDraftRating(draft, key, delta) {
  if (!Number.isSafeInteger(delta)) throw new RangeError('expected a whole rating change');
  return setDraftRating(draft, key, draft.allocation.ratings[key] + delta);
}

export function applyTemplate(draft, id) {
  requireEditing(draft);
  if (!Object.hasOwn(STARTER_TEMPLATES, id)) throw new RangeError('unknown starter template');
  return { ...draft, allocation: starterAllocation(STARTER_TEMPLATES[id].ratings), templateId: id };
}

export function resetDraft(draft) {
  requireEditing(draft);
  return { ...draft, allocation: resetStarterAllocation(), templateId: null };
}

export function confirmCreation(draft, world, { futureSeed, presentationSeed }) {
  if (draft?.status === 'confirmed') return draft;
  requireEditing(draft);
  if (draft.worldId !== world?.worldSnapshotId) throw new TypeError('draft world does not match');
  const result = initializeCareer(world, {
    mode: draft.mode, futureSeed, presentationSeed, ratings: draft.allocation.ratings, profile: draft.profile,
    ...(draft.mode === 'direct-club' ? { clubName: draft.clubName } : {}),
  });
  return { ...draft, status: 'confirmed', result };
}
