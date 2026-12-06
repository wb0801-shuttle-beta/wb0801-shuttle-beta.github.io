import { CATEGORIES, isPairCategory } from './identity.js';
import { isContractWeek } from './time.js';

export const MAX_ROSTER_PER_CATEGORY = 3;

export function athleteFitsCategory(athlete, category) {
  return category === 'XD' || (['MS', 'MD'].includes(category) && athlete.sex === 'male') ||
    (['WS', 'WD'].includes(category) && athlete.sex === 'female');
}

export function pairFitsCategory(first,second,category) {
  return Boolean(first && second && first.id!==second.id && athleteFitsCategory(first,category) &&
    athleteFitsCategory(second,category) && (category!=='XD' || first.sex!==second.sex));
}

// For internal roster and recruitment displays. Event entry eligibility is handled separately.
export function readClubRoster(career, clubId, prospectiveCategory = null) {
  if (!career.entities.clubs.some(club => club.id === clubId)) throw new TypeError('unknown club');
  if (prospectiveCategory !== null && !CATEGORIES.includes(prospectiveCategory)) throw new TypeError('unknown category');
  const rows = (career.roster ?? []).filter(row => row.clubId === clubId);
  const pairById = new Map(career.entities.pairs.map(pair => [pair.id, pair]));
  const pool = new Map();
  function summary(athleteId) {
    if (!pool.has(athleteId)) pool.set(athleteId, { assigned: new Set(), pairs: [] });
    return pool.get(athleteId);
  }
  for (const contract of career.entities.contracts) {
    if (contract.clubId === clubId && contract.role === 'athlete' && contract.status === 'active' &&
        isContractWeek(career.clock.absoluteWeek, contract.startsAtWeek, contract.endsAtWeek)) summary(contract.athleteId);
  }
  if (career.opening?.clubId === clubId) summary(career.opening.athleteId);
  const categories = CATEGORIES.map(category => {
    const slots = rows.filter(row => row.category === category).map(row => ({ ...row.member }));
    for (const slot of slots) {
      if (!isPairCategory(category)) summary(slot.id).assigned.add(category);
      else {
        const [first, second] = pairById.get(slot.id).athleteIds;
        for (const [athleteId, partnerId] of [[first, second], [second, first]]) {
          const view = summary(athleteId);
          view.assigned.add(category);
          view.pairs.push({ category, pairId: slot.id, partnerId });
        }
      }
    }
    return { category, slots, remaining: MAX_ROSTER_PER_CATEGORY - slots.length };
  });
  const athletes = career.entities.athletes.filter(athlete => athlete.status === 'active' && pool.has(athlete.id)).map(athlete => {
    const view = pool.get(athlete.id);
    const assigned = CATEGORIES.filter(category => view.assigned.has(category));
    const projected = CATEGORIES.filter(category => view.assigned.has(category) ||
      (category === prospectiveCategory && athleteFitsCategory(athlete, category)));
    const multiplePairsByCategory = assigned.filter(isPairCategory).map(category => ({
      category, count: view.pairs.filter(pair => pair.category === category).length,
    })).filter(item => item.count > 1);
    return { athleteId: athlete.id, specialties: [...(athlete.specialties ?? [])], assigned, projected,
      multiProject: projected.length > 1, multiplePairsByCategory, pairs: view.pairs };
  });
  return { categories, athletes, unassigned: athletes.filter(row => row.assigned.length === 0).map(row => row.athleteId) };
}
