import { ATTRIBUTE_KEYS, isCareerRating } from './attributes.js';
import { ageWeeksAt, WEEKS_PER_SEASON } from './time.js';

export const AGE_CAPACITY_ID = 'm43-age-capacity-trial-v1';

// onset and ramp are measured in years. Drops and youth allowances are on
// the curve's own scale (attribute points or fractions of maximum output).
const profile = (onset, ramp, drop, youth = 0) => Object.freeze({ onset, ramp, drop, youth });
const attributes = Object.freeze({
  smash: profile(26, 16.5, 29, 1.5),
  netPlay: profile(37, 21, 18),
  control: profile(39, 22, 15),
  defense: profile(28, 17, 32, 1.2),
  drive: profile(27, 16, 34, 1.6),
  deception: profile(42, 23, 13),
  explosiveness: profile(24.5, 13.5, 50, 6),
  footwork: profile(25.5, 14.5, 48, 5),
  stamina: profile(28, 17, 42, 7),
  shotAwareness: profile(43, 24, 12),
  adaptability: profile(38, 22, 17),
  consistency: profile(40, 22, 14),
  composure: profile(45, 24, 11),
  serve: profile(38, 21, 18),
  returnServe: profile(30, 17, 28, 1.0),
});
const motion = Object.freeze({
  speed: profile(27, 17, .32, .055),
  acceleration: profile(25, 15, .42, .080),
  braking: profile(28, 16, .29, .050),
  highReach: profile(24, 15, .38, .075),
  lowReach: profile(28, 17, .29, .045),
  endurance: profile(28, 18, .33, .075),
  overheadPower: profile(25, 15, .43, .085),
});
export const AGE_CAPACITY_TRIAL = Object.freeze({ id: AGE_CAPACITY_ID, maturityAge: 21, youthRamp: 8,
  neutralLongevity: 50, longevityOnsetYears: 3.4, longevityDropRange: .12, attributes, motion,
  alignment: Object.freeze({ fraction: .042, maxPointsPerWeek: .21 }) });

function loss(profile, age, longevity) {
  const { maturityAge, youthRamp, longevityOnsetYears, longevityDropRange } = AGE_CAPACITY_TRIAL;
  const individual = (longevity - 50) / 50;
  const relativeAge = Math.max(0, age - profile.onset - individual * longevityOnsetYears) / profile.ramp;
  const pressure = relativeAge ** 2 / (1 + relativeAge ** 2);
  const youth = Math.min(1, Math.max(0, (maturityAge - age) / youthRamp)) ** 2;
  return profile.drop * pressure * (1 - individual * longevityDropRange) + profile.youth * youth;
}

export function readAgeCapacity(athlete, absoluteWeek) {
  const ageWeeks = ageWeeksAt(athlete?.bornAtWeek, absoluteWeek);
  const longevity = athlete?.talent?.longevity ?? AGE_CAPACITY_TRIAL.neutralLongevity;
  if (!isCareerRating(longevity)) throw new RangeError('invalid longevity for age capacity');
  const age = ageWeeks / WEEKS_PER_SEASON;
  return {
    modelId: AGE_CAPACITY_ID, ageWeeks, longevity,
    limits: Object.fromEntries(ATTRIBUTE_KEYS.map(key =>
      [key, Math.round((100 - loss(attributes[key], age, longevity)) * 1000) / 1000])),
    motion: Object.fromEntries(Object.entries(motion).map(([key, item]) =>
      [key, Math.round((1 - loss(item, age, longevity)) * 1_000_000) / 1_000_000])),
  };
}
