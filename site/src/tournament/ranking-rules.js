export const WORLD_RULE = 'bwf-ranking-5.3.3.1-v6.0';
export const TOUR_RULE = 'bwf-world-tour-5.2.2-v5.0';
export const ESTIMATE_RULE = 'bwf-gcr-5.1-v8.0';
export const RANKING_WINDOW = 52;
export const RANKING_LIMIT = 10;

const rows = {
  major: [14500, 12500, 10500, 8200, 6000, 3700, 1450, 750, 300, 150, 80],
  'world-tour-finals': [14000, 12000, 10000, 7800, 5700, 3500, 1400, 720, 280, 140, 75],
  'super-1000-high': [13500, 11500, 9500, 7400, 5400, 3300, 1350, 670, 270, 135, 70],
  'super-1000-mid': [12700, 10800, 9000, 7000, 5100, 3150, 1270, 630, 250, 125, 65],
  'super-1000': [12000, 10200, 8400, 6600, 4800, 3000, 1200, 600, 240, 120, 60],
  'super-750': [11000, 9350, 7700, 6050, 4320, 2660, 1060, 520, 210, 100, 50],
  'super-500': [9200, 7800, 6420, 5040, 3600, 2220, 880, 430, 170, 80, 40],
  'super-300': [7000, 5950, 4900, 3850, 2750, 1670, 660, 320, 130, 60, 30],
  'super-100': [5500, 4680, 3850, 3030, 2110, 1290, 510, 240, 100, 45, 30],
  'international-challenge': [4000, 3400, 2800, 2200, 1520, 920, 360, 170, 70, 30, 20],
  'international-series': [2500, 2130, 1750, 1370, 920, 550, 210, 100, 40, 20, 10],
  'future-series': [1700, 1420, 1170, 920, 600, 350, 130, 60, 20, 10, 5],
  'grade-4': [400, 330, 280, 200, 135, 80, 40, 15, 7, 4, 2],
};
const continental = { asia: 'super-1000', europe: 'super-500', 'pan-america': 'super-300',
  oceania: 'international-challenge', africa: 'international-challenge' };
const teamKinds = ['continental-team', 'sudirman-final', 'thomas-uber-continental', 'thomas-uber-final',
  'fisu-university-games', 'continental-multisport-team'];

export function pointsFor(table, place, detail) {
  const row = ['world-championships', 'olympics'].includes(table) ? rows.major : Object.hasOwn(rows, table) ? rows[table] : null;
  if (!row || !Number.isInteger(place) || place < 1 || place > 1024) return null;
  if (table === 'olympics' && place === 3 && detail === 'bronze') return 11500;
  if (table === 'world-tour-finals' && detail === 'group-third') return 8900;
  if (table === 'world-tour-finals' && detail === 'group-fourth') return 7800;
  return row[Math.ceil(Math.log2(place))];
}

export function worldEventRule(edition, sanction) {
  if (!sanction || sanction.editionId !== edition.id || sanction.ruleId !== WORLD_RULE ||
      typeof sanction.sourceId !== 'string' || !/^[a-z0-9][a-z0-9:._/-]{0,150}$/i.test(sanction.sourceId)) return null;
  if (edition.scope === 'sandbox' ? sanction.scope !== 'sandbox' : sanction.scope !== 'sanctioned') return null;
  const { level, kind, templateId, venue } = edition;
  if (kind === 'national-team') return teamKinds.includes(sanction.teamKind) &&
    (sanction.teamKind !== 'continental-multisport-team' || sanction.substitutionApproval)
    ? { kind: 'team', family: templateId, table: 'team', sourceId: sanction.sourceId, teamKind: sanction.teamKind } : null;
  if (kind !== 'individual') return null;
  if (!edition.eligibility.bwfRankingEvent && !(level === 'regional' && sanction.grade4)) return null;
  let table = level, family = templateId;
  if (level === 'continental') {
    table = continental[venue.confederation];
    family = (sanction.continentalMultisport ? 'continental-games:' : 'continental-championship:') + venue.confederation;
  } else if (level === 'world-championships') family = 'world-championships';
  else if (level === 'super-1000' && sanction.scale === 'elevated-high') table = 'super-1000-high';
  else if (level === 'super-1000' && sanction.scale === 'elevated-mid') table = 'super-1000-mid';
  else if (level === 'regional' && sanction.grade4 && sanction.openMembers >= 7) table = 'grade-4';
  if (pointsFor(table, 1) === null || table === 'major') return null;
  return { kind: table === 'grade-4' ? 'grade-4' : 'individual', family: `${family}:${level}`, table,
    sourceId: sanction.sourceId, firstDrawException: sanction.scope === 'sandbox' && sanction.testField === true,
    formatExceptionSourceId: typeof sanction.formatExceptionSourceId === 'string' &&
      /^[a-z0-9][a-z0-9:._/-]{0,150}$/i.test(sanction.formatExceptionSourceId) ? sanction.formatExceptionSourceId : null,
    tourSeason: /^super-/.test(level) && Number.isSafeInteger(sanction.tourSeason) &&
      [edition.season, edition.season + 1].includes(sanction.tourSeason) ? sanction.tourSeason : null };
}
