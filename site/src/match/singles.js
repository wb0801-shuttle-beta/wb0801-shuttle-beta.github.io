import { adjustTactics, initializeMatch, restoreMatch, runMatch, serializeMatch, stepMatch } from './engine.js';

export { MATCH_STATE_VERSION } from './engine.js';
export const createSingles = input => initializeMatch(input);
export const restoreSingles = json => restoreMatch(json, false);
export const serializeSingles = serializeMatch;
export const adjustSingles = adjustTactics;
export const stepSingles = (state, options) => stepMatch(state, options);
export const runSingles = (state, options) => runMatch(state, options);
