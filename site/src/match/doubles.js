import { CATEGORIES, createPairId, isPairCategory } from '../core/identity.js';
import { DOUBLES_PLANS } from './doubles-court.js';
import { DOUBLES_RULESET_ID } from './rules.js';
import { adjustTactics, initializeMatch, matchParameters, restoreMatch, runMatch, serializeMatch, stepMatch } from './engine.js';
import { createSingles, restoreSingles, runSingles, stepSingles } from './singles.js';

const eligibility = { MS:'male', WS:'female', MD:'male/male', WD:'female/female', XD:'female/male' };

export function createDoubles(input) {
  const { category, careerId, athletes, entryIds, firstRight = [], plans = ['rotate','rotate'],
    coordination = [0,0], tactics = [{},{}] } = input;
  if (!isPairCategory(category) || !Array.isArray(athletes) || athletes.length !== 4) throw new TypeError('doubles eligibility');
  if (!Array.isArray(entryIds) || entryIds.length !== 2 || entryIds[0] === entryIds[1] ||
      !entryIds.every(id => typeof id === 'string' && /^[A-Za-z0-9:_./-]{1,140}$/.test(id))) throw new TypeError('invalid entry IDs');
  const entries = [0,1].map(i => {
    const members = athletes.slice(i * 2, i * 2 + 2);
    if (members.map(p => p?.sex).sort().join('/') !== eligibility[category]) throw new TypeError('doubles eligibility');
    const athleteIds = members.map(p => p.id).sort();
    return { entryId: entryIds[i], athleteIds, pairId: createPairId(careerId,category,...athleteIds) };
  });
  if (!Array.isArray(firstRight) || firstRight.length > 3 || !firstRight.every(row => Array.isArray(row) && row.length === 2) ||
      !Array.isArray(plans) || plans.length !== 2 || !plans.every(key => Object.hasOwn(DOUBLES_PLANS,key)) ||
      !Array.isArray(tactics) || tactics.length !== 2 ||
      !Array.isArray(coordination) || coordination.length !== 2 || !coordination.every(v => Number.isFinite(v) && v >= 0 && v <= 1)) {
    throw new TypeError('invalid doubles arrangements');
  }
  const openingSlots = Array.from({ length:3 }, (_,game) => entries.map((entry,i) => {
    const id = firstRight[game]?.[i] ?? entry.athleteIds[0];
    if (!entry.athleteIds.includes(id)) throw new TypeError('first right-court athlete outside entry');
    return athletes.findIndex(p => p.id === id);
  }));
  const configured = tactics.map((option,i) => {
    const { template, tempo, attack, target } = DOUBLES_PLANS[plans[i]];
    return { template, tempo, attack, target, ...option };
  });
  return initializeMatch({ ...input, tactics: configured }, { category, careerId, plans: [...plans],
    coordination: [...coordination], entries, openingSlots });
}

export const stepDoubles = (state, options) => stepMatch(state, options, true);
export const runDoubles = (state, options) => runMatch(state, options, true);
export const restoreDoubles = json => restoreMatch(json, true);
export const serializeDoubles = serializeMatch;
export const adjustDoubles = adjustTactics;

export function competitionParameters(category, { ageModel } = {}) {
  if (!CATEGORIES.includes(category)) throw new TypeError('unknown event category');
  return matchParameters(isPairCategory(category), ageModel);
}

export function createCompetition(input) {
  if (isPairCategory(input.category)) return createDoubles(input);
  if (!['MS','WS'].includes(input.category) || !Array.isArray(input.athletes) || input.athletes.length !== 2 ||
      !input.athletes.every(p => p?.sex === eligibility[input.category])) throw new TypeError('singles eligibility');
  return { ...createSingles(input), category: input.category };
}

export function stepCompetition(state, options) {
  return state.rulesetId === DOUBLES_RULESET_ID ? stepDoubles(state,options) : stepSingles(state,options);
}
export function runCompetition(state, options) {
  return state.rulesetId === DOUBLES_RULESET_ID ? runDoubles(state,options) : runSingles(state,options);
}

export function restoreCompetition(json) {
  const { rulesetId } = JSON.parse(json);
  return rulesetId === DOUBLES_RULESET_ID ? restoreDoubles(json) : restoreSingles(json);
}
