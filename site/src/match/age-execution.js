import { AGE_CAPACITY_ID, readAgeCapacity } from '../core/age-capacity.js';

export const AGE_MATCH_PARAMETERS = Object.freeze({
  singles: 'm43-singles-age-execution-trial-v1',
  doubles: 'm43-doubles-age-execution-trial-v1',
  // Trial ceilings for the launch model, in its own m/s scale.
  // Skilled contact and a tactical aim still determine the unbounded launch.
  launch: Object.freeze({ smash: 42, kill: 32, drive: 31, 'counter-drive': 36, clear: 19.5, lift: 19, push: 25 }),
});

export function readMatchAgeModel(ageModel) {
  if (ageModel !== undefined && ageModel !== AGE_CAPACITY_ID) throw new TypeError('unsupported match age model');
  return ageModel;
}

export function validateAgeExecution(saved, absoluteWeek) {
  if (!Number.isSafeInteger(saved?.ageWeeks) || saved.ageWeeks < 0 || !Number.isFinite(saved?.longevity)) return false;
  try {
    const expected = readAgeCapacity({ bornAtWeek: absoluteWeek - saved.ageWeeks,
      talent: { longevity: saved.longevity } }, absoluteWeek);
    return JSON.stringify(saved) === JSON.stringify(expected);
  } catch {
    return false;
  }
}

export function staminaForEffort(player) {
  if (!player.ageExecution) return player.ratings.stamina;
  return Math.min(player.ageExecution.limits.stamina, player.ageExecution.motion.endurance * 100, player.ratings.stamina);
}

export function launchLimit(player, kind) {
  const nominal = AGE_MATCH_PARAMETERS.launch[kind];
  if (!player.ageExecution || nominal === undefined) return undefined;
  return nominal * player.ageExecution.motion.overheadPower;
}
