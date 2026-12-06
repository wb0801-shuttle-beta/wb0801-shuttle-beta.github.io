export const WEEKS_PER_SEASON = 52;

export function isAbsoluteWeek(week) {
  return Number.isSafeInteger(week) && week >= 1;
}

export function ageWeeksAt(bornAtWeek, absoluteWeek) {
  const ageWeeks = absoluteWeek - bornAtWeek;
  if (!Number.isSafeInteger(bornAtWeek) || !isAbsoluteWeek(absoluteWeek) ||
      !Number.isSafeInteger(ageWeeks) || ageWeeks < 0) throw new RangeError('invalid age interval');
  return ageWeeks;
}

export function describeWeek(absoluteWeek) {
  if (!isAbsoluteWeek(absoluteWeek)) throw new TypeError('invalid absolute week');
  const zeroBased = absoluteWeek - 1;
  return { season: Math.floor(zeroBased / WEEKS_PER_SEASON) + 1, weekOfSeason: zeroBased % WEEKS_PER_SEASON + 1 };
}

export function isClock(clock) {
  return isAbsoluteWeek(clock?.absoluteWeek) && Number.isSafeInteger(clock.lastEventOrder) && clock.lastEventOrder >= 0;
}

export function isCommitStamp(stamp) {
  return isAbsoluteWeek(stamp?.absoluteWeek) && Number.isSafeInteger(stamp.order) && stamp.order > 0;
}

function compare(a, b) { return a === b ? 0 : a < b ? -1 : 1; }

export function compareStamps(a, b) {
  if (!isCommitStamp(a) || !isCommitStamp(b)) throw new TypeError('invalid commit stamp');
  return compare(a.absoluteWeek, b.absoluteWeek) || compare(a.order, b.order);
}

export function isAtOrBeforeClock(stamp, clock) {
  if (!isCommitStamp(stamp) || !isClock(clock)) throw new TypeError('invalid stamp or clock');
  return stamp.absoluteWeek < clock.absoluteWeek ||
    (stamp.absoluteWeek === clock.absoluteWeek && stamp.order <= clock.lastEventOrder);
}

export function proposeCommit(clock) {
  if (!isClock(clock)) throw new TypeError('invalid clock');
  if (clock.lastEventOrder === Number.MAX_SAFE_INTEGER) throw new RangeError('commit order exhausted');
  const { absoluteWeek } = clock, order = clock.lastEventOrder + 1;
  return { clock: { absoluteWeek, lastEventOrder: order }, at: { absoluteWeek, order } };
}

export function proposeNextWeek(clock) {
  if (!isClock(clock)) throw new TypeError('invalid clock');
  if (clock.absoluteWeek === Number.MAX_SAFE_INTEGER) throw new RangeError('absolute week exhausted');
  return { absoluteWeek: clock.absoluteWeek + 1, lastEventOrder: 0 };
}

export function orderPlannedEvents(plans) {
  if (!Array.isArray(plans)) throw new TypeError('expected an array of plans');
  const ids = new Set();
  for (const p of plans) {
    if (typeof p?.id !== 'string' || !/^[a-zA-Z0-9:._/-]{1,160}$/.test(p.id) ||
        !isAbsoluteWeek(p.absoluteWeek) || !Number.isSafeInteger(p.sequence) || p.sequence < 0) {
      throw new TypeError('invalid planned event');
    }
    if (ids.has(p.id)) throw new TypeError('duplicate planned event ID');
    ids.add(p.id);
  }
  // Explicit sequence is caller-owned, with locale-independent ordering on ties.
  return plans.slice().sort((a, b) => compare(a.absoluteWeek, b.absoluteWeek) ||
    compare(a.sequence, b.sequence) || compare(a.id, b.id));
}

export function isContractWeek(week, startsAtWeek, endsAtWeek) {
  if (![week, startsAtWeek, endsAtWeek].every(isAbsoluteWeek) || endsAtWeek <= startsAtWeek) {
    throw new TypeError('invalid contract interval or week');
  }
  return startsAtWeek <= week && week < endsAtWeek;
}
