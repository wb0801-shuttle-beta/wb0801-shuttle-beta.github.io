export const PARAMETERS = Object.freeze({
  id: 'm35-singles-calibration-v1', tickMs: 40, sampleMs: 80, maxSteps: 18000, maxRallyStrokes: 160,
  maxFlightMs: 4000, minFlightMs: 220, recoveryDepth: 3.11, maxStepEnergy: 0.00165,
  neutralResetMs: 1800, intervalMs: 25000, betweenGamesMs: 42000, setupPace: 2.7,
  returnDelayMs: 48, lowHeight: 0.65, maxCrouch: 0.62, racketReach: 0.27,
  contactMinHeight: 0.14, serveBaseHeight: 0.99, shuttleTopOffset: 0.10,
  forcedThreshold: 0.61,
  motion: Object.freeze({ baseSpeed: 2.65, freshSpeedGain: 2.9, brakeBase: 5, footworkBrake: 0.073,
    startBase: 4.4, startExplosive: 0.084, awarenessDelayMs: 1.25, pelvisReferenceM: 0.88,
    shortServeRecoveryM: .82, shortRallyRecoveryM: .48 }),
  contact: Object.freeze({ overheadMin: 1.85, overheadBalance: 0.57, backhandLoss: 0.075, behindLoss: 0.11,
    netDepth: 2.35, lungeDepth: 0.14, overheadPreparationMs: 120, overheadExtension: .10,
    frontLungeTorsoFraction: .20, sideLungeTorsoFraction: .18, flatLaunchMaxDegrees: 13 }),
  execution: Object.freeze({ skillWeight: 0.0053, controlWeight: 0.0061, rareBase: 0.022, rareConsistency: 0.00055,
    serveShortChance: 0.72, pressureConsistency: 0.040, verticalSpread: 0.24 }),
  tactics: Object.freeze({ coverPaceMps: 4.2, coverReachM: .50, coverReactionS: .09, coverLeadS: .13,
    coverageWeight: .48, closeFraction: .66, deepFraction: .82, resetBalance: .66 }),
  reading: Object.freeze({ horizonsMs: Object.freeze([40, 100, 180, 300, 460, 660, 880]),
    commitGraceMs: 34, cueDurationMs: 105, friction: 1.8, gravity: 6.7,
    loftRecognitionHeight: 2.69, loftMinSpan: 1.05, loftFitMin: .024, loftFitMax: .34,
    overheadArmFraction: .95, prepareOffsetM: .30, prepareSideM: .31, waitMaxMs: 120,
    localFitMinSpeed: 1.2, localMinDeceleration: .35, localMaxDeceleration: 8,
    localForehandOffsetM: .11, localForwardOffsetM: .26, localReachAllowanceM: .24 }),
});
export const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
export const length = (x, y) => Math.hypot(x, y);
function shot(depth, width, durationMs, drag, shape, clearance, rise, spread, skill, cost) {
  return Object.freeze({ depth, width, durationMs, drag, shape, clearance, rise, spread, skill, cost });
}
export const SHOT_PARAMETERS = Object.freeze({
  'serve-short': shot(2.48, .70, 840, 0.8, 'aperture', .18, .76, .25, 'serve', .002),
  'serve-long': shot(6.06, .85, 1640, 1.8, 'lob', .8, 3.45, .52, 'serve', .004),
  clear: shot(6.00, 1.42, 1700, 2.1, 'lob', .82, 3.75, .57, 'control', .005),
  drop: shot(1.72, 1.47, 1050, 2.7, 'aperture', .23, .08, .57, 'control', .003),
  smash: shot(4.65, 1.62, 680, 5.3, 'descending', .16, .27, .82, 'smash', .011),
  drive: shot(5.10, 1.67, 900, 3.4, 'aperture', .20, .14, .62, 'drive', .005),
  net: shot(.98, 1.31, 800, 0.85, 'aperture', .18, .69, .47, 'netPlay', .002),
  lift: shot(5.88, 1.25, 1790, 1.9, 'lob', .90, 4.5, .67, 'defense', .005),
  block: shot(1.38, 1.20, 1070, 1.2, 'aperture', .28, .68, .55, 'defense', .003),
  push: shot(3.95, 1.53, 820, 2.2, 'aperture', .18, .33, .52, 'netPlay', .004),
  kill: shot(2.52, 1.10, 475, 4.1, 'descending', .09, .30, .64, 'netPlay', .007),
  'counter-drive': shot(4.98, 1.72, 750, 4.1, 'aperture', .17, .20, .68, 'drive', .006),
});
