import { ageWeeksAt, WEEKS_PER_SEASON } from './time.js';

export const PHYSIQUE_TRIAL = Object.freeze({
  id: 'm23-height-ease-v1', minTargetMm: 1500, maxTargetMm: 2050,
  remainingAt16Mm: Object.freeze({ female: 10, male: 32 }), maxRemainingAt16Mm: 60,
});
export const GEOMETRY_TRIAL = Object.freeze({
  id: 'm23-neutral-geometry-v1', armSpanRatio: 1.01, shoulderRatio: 0.82, pelvisRatio: 0.52, armLengthRatio: 0.37,
});
const start = 16 * WEEKS_PER_SEASON;
const finish = 18 * WEEKS_PER_SEASON;
const interval = finish - start;

export function isTrialTargetHeight(mm) {
  return Number.isSafeInteger(mm) && mm >= PHYSIQUE_TRIAL.minTargetMm && mm <= PHYSIQUE_TRIAL.maxTargetMm;
}
export function isHeightModel(physique) {
  return physique?.growthModelId === PHYSIQUE_TRIAL.id && isTrialTargetHeight(physique.adultTargetHeightMm) &&
    Number.isSafeInteger(physique.remainingAt16Mm) && physique.remainingAt16Mm >= 1 &&
    physique.remainingAt16Mm <= PHYSIQUE_TRIAL.maxRemainingAt16Mm;
}

export function heightAtWeek(physique, bornAtWeek, absoluteWeek) {
  const age = ageWeeksAt(bornAtWeek, absoluteWeek);
  if (physique == null) return null;
  if (!Object.hasOwn(physique, 'growthModelId')) {
    return Number.isSafeInteger(physique.measuredAtWeek) && physique.measuredAtWeek <= absoluteWeek &&
      Number.isSafeInteger(physique.heightMm) && physique.heightMm > 0 ? physique.heightMm : null;
  }
  if (!isHeightModel(physique)) throw new RangeError('unsupported height profile');
  if (age < start) return null;
  if (age >= finish) return physique.adultTargetHeightMm;
  const remaining = Math.max(1, Math.round(physique.remainingAt16Mm * (finish - age) ** 2 / interval ** 2));
  return physique.adultTargetHeightMm - remaining;
}

export function createPhysique({ sex, bornAtWeek, adultTargetHeightMm }, absoluteWeek) {
  if (!Object.hasOwn(PHYSIQUE_TRIAL.remainingAt16Mm, sex) || !isTrialTargetHeight(adultTargetHeightMm)) {
    throw new RangeError('invalid trial stature or sex');
  }
  const model = { adultTargetHeightMm, growthModelId: PHYSIQUE_TRIAL.id, remainingAt16Mm: PHYSIQUE_TRIAL.remainingAt16Mm[sex] };
  const heightMm = heightAtWeek(model, bornAtWeek, absoluteWeek);
  return { ...model, heightMm, measuredAtWeek: heightMm === null ? null : absoluteWeek };
}

// Neutral, local body geometry in mm. M3 chooses posture, movement and legal racket contact.
export function readAthleteBody(athlete, absoluteWeek) {
  const ageWeeks = ageWeeksAt(athlete.bornAtWeek, absoluteWeek);
  const heightMm = heightAtWeek(athlete.physique, athlete.bornAtWeek, absoluteWeek);
  let geometry = null;
  if (heightMm !== null) {
    const shoulderHeightMm = Math.round(heightMm * GEOMETRY_TRIAL.shoulderRatio);
    const armLengthMm = Math.round(heightMm * GEOMETRY_TRIAL.armLengthRatio);
    geometry = {
      modelId: GEOMETRY_TRIAL.id, armSpanMm: Math.round(heightMm * GEOMETRY_TRIAL.armSpanRatio),
      shoulderHeightMm, pelvisHeightMm: Math.round(heightMm * GEOMETRY_TRIAL.pelvisRatio), armLengthMm,
      neutralOverheadReachMm: shoulderHeightMm + armLengthMm,
    };
  }
  return {
    athleteId: athlete.id, hand: athlete.hand, sex: athlete.sex, ageWeeks,
    ageYears: Math.floor(ageWeeks / WEEKS_PER_SEASON), ageWeek: ageWeeks % WEEKS_PER_SEASON + 1,
    heightMm, adultTargetHeightMm: athlete.physique?.adultTargetHeightMm ?? null, geometry,
    appearance: athlete.appearance ? { ...athlete.appearance } : null,
  };
}
