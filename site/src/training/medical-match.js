import { ratingFromTicks, RATING_SCALE } from '../core/attributes.js';
import { evaluateInMatchInjury, INJURY_LEVELS, INJURY_REGIONS, readInjuryRestrictions } from './injury.js';
import { confirmedPlayerReadiness, readIndividualMatchWork } from './week.js';

export const MATCH_MEDICAL_PROTOCOL = 'm51-first-interval-medical-trial-v1';
export const medicalRuling = ruling => ['medical-continued', 'retirement-in-match'].includes(ruling.kind);

export function latestAcuteInjury(snapshot, athleteId, absoluteWeek) {
  if (snapshot.settledMatches && absoluteWeek < snapshot.career.clock.absoluteWeek) {
    for (const row of Object.values(snapshot.settledMatches)) {
      if (row.summary.absoluteWeek !== absoluteWeek) continue;
      for (const ruling of row.rulings ?? []) {
        const injury = ruling.reviews?.find(r => r.athleteId === athleteId)?.episode;
        if (injury) return injury;
      }
    }
  }
  for (const load of Object.values(snapshot.loads)) {
    if (load.checkpoint.state.absoluteWeek !== absoluteWeek) continue;
    for (const receipt of (load.rulings ?? [])) {
      const injury = receipt.reviews?.find(row => row.athleteId === athleteId)?.episode;
      if (injury) return injury;
    }
  }
  return null;
}

export function createMedicalMatchContext(snapshot, state) {
  return { id: MATCH_MEDICAL_PROTOCOL, players: state.players.map(player => {
    const athlete = snapshot.career.entities.athletes.find(row => row.id === player.id);
    const current = snapshot.development.athletes.find(row => row.athleteId === player.id);
    return { athlete: { id: athlete.id, bornAtWeek: athlete.bornAtWeek,
      ratings: { stamina: athlete.ratings.stamina }, talent: { physicalPotential: athlete.talent.physicalPotential } },
    condition: { ...confirmedPlayerReadiness(snapshot.week, player.id) }, health: structuredClone(current.health),
    alreadyAcute: Boolean(latestAcuteInjury(snapshot, player.id, state.absoluteWeek)) };
  }) };
}

export function hasMedicalReview(load, state) {
  return load.medical?.id === MATCH_MEDICAL_PROTOCOL && state.interval === 'mid-game' && state.score.games.length === 0;
}

export function awaitingMedicalReview(load, state) {
  return hasMedicalReview(load, state) && !load.rulings?.some(row => row.reviews?.length);
}

export function evaluateMatchMedicalReview(load, state, collector) {
  if (!hasMedicalReview(load, state)) throw new RangeError('no medical review at this cutoff');
  const { absoluteWeek, taskId, seq, timeMs, seedContext } = state;
  const partial = collector.interrupt(state);
  return load.medical.players.map(({ athlete, condition, health, alreadyAcute }, index) => {
    const player = partial.players[index];
    if (player?.athleteId !== athlete.id || health.athleteId !== athlete.id) throw new RangeError('different medical participant');
    const work = readIndividualMatchWork(player, condition);
    const exposure = { movementM: player.movementM, strokes: player.strokes, shots: player.shots };
    const evidence = { athlete, absoluteWeek, condition, load: { training: 0, match: work.load },
      recovery: condition.energy * (1 - condition.fatigue / 130), sources: { trainingId: null, matchTaskIds: [taskId] },
      exposure, seedContext };
    const review = evaluateInMatchInjury(health, evidence, { matchTaskId: taskId, seq, timeMs, alreadyAcute });
    return { ...review, side: player.side };
  });
}

export const reportedInjuries = records => records.filter(row => row.episode).map(({ athleteId, episode, random }) => ({
  athleteId, injuryId: episode.id, severity: episode.severity, region: episode.region, taskId: random.taskId,
}));

export const mandatoryRetirementSides = records =>
  new Set(records.filter(row => ['severe', 'moderate'].includes(row.episode?.severity)).map(row => row.side));

export function verifyRulingReviews(ruling, load, state, collector, records) {
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
  if (!Array.isArray(records)) return false;
  if (!medicalRuling(ruling)) return records.length === 0 && !ruling.medical.length;
  if (!same(evaluateMatchMedicalReview(load, state, collector), records) || !same(reportedInjuries(records), ruling.medical)) return false;
  const mandatory = mandatoryRetirementSides(records);
  if (ruling.kind === 'medical-continued') return !mandatory.size;
  if (mandatory.size > 1) return ruling.side === null;
  if (mandatory.size === 1) return mandatory.has(ruling.side);
  return records.some(row => row.episode && row.side === ruling.side);
}

export function medicalRestrictions(health, acute, acknowledged) {
  const current = !acute ? health : { ...health, active: acute, returning: null, lastAppliedWeek: acute.occurredWeek };
  return readInjuryRestrictions(current, { acknowledged });
}

export function applyRegionalMatchLimit(player, region, impact) {
  const ratings = { ...player.ratings };
  for (const [key, demand] of Object.entries(INJURY_REGIONS[region].skills)) {
    if (key !== 'stamina') ratings[key] = ratingFromTicks(Math.round(ratings[key] * (1 - impact * demand) * RATING_SCALE.ticksPerPoint));
  }
  return { ...player, ratings };
}

export function applyMedicalContinuation(state, reviews) {
  return { ...state, players: state.players.map(player => {
    const episode = reviews.find(row => row.athleteId === player.id)?.episode;
    if (!episode) return player;
    const activities = Object.values(INJURY_REGIONS[episode.region].activities);
    return applyRegionalMatchLimit(player, episode.region, Math.max(...activities) * INJURY_LEVELS[episode.severity].impact * .25);
  }) };
}
