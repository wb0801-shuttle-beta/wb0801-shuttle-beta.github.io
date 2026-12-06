import { AGE_CAPACITY_ID } from '../core/age-capacity.js';
import { CATEGORIES } from '../core/identity.js';
import { describeWeek, isAbsoluteWeek, WEEKS_PER_SEASON } from '../core/time.js';
import { competitionParameters } from '../match/doubles.js';
import { DOUBLES_RULESET_ID, LAWS } from '../match/rules.js';

export const TOURNAMENT_CALENDAR_VERSION = 1;
export const TOURNAMENT_CATALOG_ID = 'm51-catalog-sandbox-v1';
export const TOURNAMENT_LEVELS = Object.freeze([
  'local', 'regional', 'national', 'future-series', 'international-series', 'international-challenge',
  'super-100', 'super-300', 'super-500', 'super-750', 'super-1000', 'world-tour-finals', 'continental',
  'world-championships', 'club-team', 'national-team', 'olympics',
]);

const CONFEDERATIONS = ['asia', 'europe', 'africa', 'oceania', 'pan-america'];
const REPRESENTATION = ['open', 'host-association', 'host-confederation', 'member-association',
  'club-lineup', 'national-selection', 'special-qualification'];
const RANKING = ['none', 'selection-order', 'qualified'];
const STAGES = ['qualifying', 'group', 'knockout', 'team-tie'];
const REQUIREMENTS = ['tour-finals', 'world-championships', 'olympic'];
const MAX_WINDOW = WEEKS_PER_SEASON * 200;
const key = value => typeof value === 'string' && /^[a-z0-9][a-z0-9.-]{0,63}$/.test(value);
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 100;
const inRange = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const asciiCompare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function frozen(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) frozen(child);
    Object.freeze(value);
  }
  return value;
}

function validateStages(stages) {
  if (!Array.isArray(stages) || !stages.length) throw new TypeError('invalid stage list');
  const stageKeys = new Set();
  for (const [index, stage] of stages.entries()) {
    const next = stages[index + 1];
    if (!key(stage?.key) || stageKeys.has(stage.key) || !STAGES.includes(stage.kind) || !inRange(stage.capacity, 2, 256) ||
        (stage.advance !== undefined && (!next || !inRange(stage.advance, 1, Math.min(
          stage.kind === 'group' ? stage.capacity : stage.capacity - 1, next.capacity)))) ||
        (stage.groups !== undefined && (stage.kind !== 'group' || !inRange(stage.groups, 1, stage.capacity / 2) ||
          stage.capacity % stage.groups !== 0 || (stage.advance !== undefined && stage.advance % stage.groups !== 0)))) {
      throw new TypeError('invalid tournament stage');
    }
    stageKeys.add(stage.key);
  }
}

function validateTemplate(template) {
  const { key: id, name, kind, level, venue, scope, sourceId, rulesProfileId, ruleSourceIds, weekOfSeason,
    cycle, entryWindow, eligibility, categories, stages, categoryStages, team } = template ?? {};
  if (!key(id) || !label(name) || !TOURNAMENT_LEVELS.includes(level) ||
      kind !== (['club-team', 'national-team'].includes(level) ? level : 'individual') ||
      !key(venue?.key) || !label(venue?.name) || !/^[A-Z]{3}$/.test(venue?.associationCode) ||
      !CONFEDERATIONS.includes(venue?.confederation) || !['sandbox', 'production'].includes(scope) ||
      (scope === 'production' && sourceId === TOURNAMENT_CATALOG_ID) ||
      !key(sourceId) || !key(rulesProfileId) || !Array.isArray(ruleSourceIds) || ruleSourceIds.some(id => !key(id)) ||
      new Set(ruleSourceIds).size !== ruleSourceIds.length || !inRange(weekOfSeason, 1, WEEKS_PER_SEASON) ||
      !inRange(cycle?.seasons, 1, 100) || !inRange(cycle?.firstSeason, 1, 1000) ||
      !inRange(entryWindow?.openWeeksBefore, 0, WEEKS_PER_SEASON) ||
      !inRange(entryWindow?.closeWeeksBefore, 0, entryWindow.openWeeksBefore) ||
      !REPRESENTATION.includes(eligibility?.representation) || !RANKING.includes(eligibility?.ranking) ||
      typeof eligibility?.bwfRankingEvent !== 'boolean' ||
      (eligibility.ranking !== 'none' && !inRange(eligibility.rankingWeeksBefore, entryWindow.closeWeeksBefore, WEEKS_PER_SEASON)) ||
      (eligibility.ranking === 'qualified' && !REQUIREMENTS.includes(eligibility.qualificationKind)) ||
      !Array.isArray(categories) || !categories.length || categories.some(category => !CATEGORIES.includes(category)) ||
      new Set(categories).size !== categories.length) throw new TypeError('invalid tournament template');
  if (kind === 'individual' ? team !== null : !team ||
      !Array.isArray(team.lineup) || !team.lineup.length || team.lineup.some(category => !categories.includes(category)) ||
      (team.matchesToWin !== null && !inRange(team.matchesToWin, 1, team.lineup.length)) ||
      (team.maxAppearances !== undefined && !inRange(team.maxAppearances, 1, team.lineup.length)) ||
      (team.playAll !== undefined && typeof team.playAll !== 'boolean')) {
    throw new TypeError('invalid team configuration');
  }
  validateStages(stages);
  for (const [category, categoryConfig] of Object.entries(categoryStages ?? {})) {
    if (!categories.includes(category)) throw new TypeError('invalid category stage override');
    validateStages(categoryConfig);
  }
}

function assertUniqueTemplates(templates) {
  if (!Array.isArray(templates)) throw new TypeError('invalid tournament catalog');
  const identities = new Set();
  for (const template of templates) {
    validateTemplate(template);
    if (identities.has(template.key)) throw new RangeError('duplicate tournament template key');
    identities.add(template.key);
  }
}

function occurs(template, season) {
  return season >= template.cycle.firstSeason && (season - template.cycle.firstSeason) % template.cycle.seasons === 0;
}

function editionWeek(template, season) {
  return (season - 1) * WEEKS_PER_SEASON + template.weekOfSeason;
}

function editionFor(template, season, absoluteWeek) {
  const { key: templateKey, weekOfSeason, name, kind, level, venue, sourceId, scope, rulesProfileId,
    ruleSourceIds, eligibility, categories, stages, categoryStages, team } = template;
  const templateId = 'event-template:' + templateKey;
  const id = 'event-edition:' + templateKey + ':' + season;
  const entryOpenWeek = Math.max(1, absoluteWeek - template.entryWindow.openWeeksBefore);
  const entryCloseWeek = Math.max(1, absoluteWeek - template.entryWindow.closeWeeksBefore);
  const rankingDateWeek = eligibility.ranking === 'none' ? null : Math.max(1, absoluteWeek - eligibility.rankingWeeksBefore);
  const projects = categories.map(category => ({
    id: 'event-project:' + templateKey + ':' + season + ':' + category,
    editionId: id, category,
    rulesetId: ['MS', 'WS'].includes(category) ? LAWS.id : DOUBLES_RULESET_ID,
    parametersId: competitionParameters(category, { ageModel: AGE_CAPACITY_ID }),
    stages: (categoryStages?.[category] ?? stages).map(({ key, kind, capacity, advance, groups }) => ({
      key, kind, capacity, ...(advance === undefined ? {} : { advance }), ...(groups === undefined ? {} : { groups }),
    })),
  }));
  return frozen({ version: TOURNAMENT_CALENDAR_VERSION, id, templateId, season, weekOfSeason, absoluteWeek,
    day: 'weekend', name, kind, level, venue: { key: venue.key, name: venue.name, associationCode: venue.associationCode,
      confederation: venue.confederation },
    sourceId, scope, rulesProfileId, ruleSourceIds: [...ruleSourceIds], entryOpenWeek, entryCloseWeek,
    eligibility: { representation: eligibility.representation, ranking: eligibility.ranking, rankingDateWeek,
      bwfRankingEvent: eligibility.bwfRankingEvent,
      qualificationKind: eligibility.qualificationKind ?? null },
    projects, team: team && { lineup: [...team.lineup], matchesToWin: team.matchesToWin,
      ...(team.maxAppearances === undefined ? {} : { maxAppearances: team.maxAppearances }),
      ...(team.playAll === undefined ? {} : { playAll: team.playAll }) } });
}

export function createTournamentEdition(template, season) {
  validateTemplate(template);
  if (!isAbsoluteWeek(season)) throw new RangeError('tournament season outside supported range');
  const absoluteWeek = editionWeek(template, season);
  if (!isAbsoluteWeek(absoluteWeek)) throw new RangeError('tournament season outside supported range');
  if (!occurs(template, season)) return null;
  return editionFor(template, season, absoluteWeek);
}

export function findTournamentProject(projectId, templates = M51_TOURNAMENT_TEMPLATES) {
  if (typeof projectId !== 'string') return null;
  const match = /^event-project:([a-z0-9][a-z0-9.-]{0,63}):([1-9][0-9]*):(MS|WS|MD|WD|XD)$/.exec(projectId);
  if (!match || !isAbsoluteWeek(Number(match[2]))) return null;
  assertUniqueTemplates(templates);
  const template = templates.find(row => row.key === match[1]);
  const season = Number(match[2]);
  if (!template || !isAbsoluteWeek(editionWeek(template, season))) return null;
  const edition = createTournamentEdition(template, season);
  const project = edition?.projects.find(row => row.id === projectId);
  return project ? { edition, project } : null;
}

export function readTournamentCalendar({ fromWeek, toWeek, templates = M51_TOURNAMENT_TEMPLATES }) {
  if (!isAbsoluteWeek(fromWeek) || !isAbsoluteWeek(toWeek) || toWeek < fromWeek || toWeek - fromWeek > MAX_WINDOW) {
    throw new RangeError('invalid calendar query range');
  }
  assertUniqueTemplates(templates);
  const first = describeWeek(fromWeek).season;
  const last = describeWeek(toWeek).season;
  const editions = [];
  for (let season = first; season <= last; season++) {
    for (const template of templates) {
      const absoluteWeek = editionWeek(template, season);
      if (fromWeek <= absoluteWeek && absoluteWeek <= toWeek && occurs(template, season)) {
        editions.push(editionFor(template, season, absoluteWeek));
      }
    }
  }
  return editions.sort((a, b) => a.absoluteWeek - b.absoluteWeek || asciiCompare(a.id, b.id));
}

export function readTournamentSchedule(currentWeek, { pastWeeks = 52, futureWeeks = 52, templates } = {}) {
  if (!isAbsoluteWeek(currentWeek) || !inRange(pastWeeks, 0, MAX_WINDOW) || !inRange(futureWeeks, 0, MAX_WINDOW) ||
      !isAbsoluteWeek(currentWeek + futureWeeks)) throw new RangeError('invalid schedule query range');
  const editions = readTournamentCalendar({ fromWeek: Math.max(1, currentWeek - pastWeeks),
    toWeek: currentWeek + futureWeeks, templates });
  return { currentWeek, history: editions.filter(row => row.absoluteWeek < currentWeek),
    current: editions.filter(row => row.absoluteWeek === currentWeek), future: editions.filter(row => row.absoluteWeek > currentWeek) };
}

const knockout = capacity => [{ key: 'main', kind: 'knockout', capacity }];
const qualifying = (capacity, main, advance = 4) =>
  [{ key: 'qualification', kind: 'qualifying', capacity, advance }, ...knockout(main)];
const groupKnockout = (capacity, advance, groups) => [{ key: 'groups', kind: 'group', capacity, advance, groups }, ...knockout(advance)];
const tieDraw = capacity => [{ key: 'ties', kind: 'team-tie', capacity }];

const venues = {
  selangor: { key: 'selangor', name: '雪兰莪', associationCode: 'MYS', confederation: 'asia' },
  kualaLumpur: { key: 'kuala-lumpur', name: '吉隆坡', associationCode: 'MYS', confederation: 'asia' },
  singapore: { key: 'singapore', name: '新加坡', associationCode: 'SGP', confederation: 'asia' },
  paris: { key: 'paris', name: '巴黎', associationCode: 'FRA', confederation: 'europe' },
  hangzhou: { key: 'hangzhou', name: '杭州', associationCode: 'CHN', confederation: 'asia' },
};
const domestic = representation => ({ representation, ranking: 'none', bwfRankingEvent: false });
const openTour = { representation: 'member-association', ranking: 'selection-order', rankingWeeksBefore: 4, bwfRankingEvent: true };
const qualified = qualificationKind => ({ representation: 'special-qualification', ranking: 'qualified',
  qualificationKind, rankingWeeksBefore: 8, bwfRankingEvent: true });
const generalCompetition = 'bwf-gcr-5.1-v8.0';
const worldTour = 'bwf-world-tour-5.2.2-v5.0';

function fixture(key, name, level, weekOfSeason, config = {}) {
  return { key, name, level, weekOfSeason, sourceId: TOURNAMENT_CATALOG_ID, scope: 'sandbox',
    venue: venues.kualaLumpur, kind: 'individual', cycle: { seasons: 1, firstSeason: 1 },
    rulesProfileId: 'm51-domestic-sandbox-v1', ruleSourceIds: [], entryWindow: { openWeeksBefore: 5, closeWeeksBefore: 1 },
    eligibility: domestic('host-association'), categories: CATEGORIES, stages: knockout(16), team: null, ...config };
}

function tour(key, name, level, weekOfSeason, stages, venue, config) {
  return fixture(key, name, level, weekOfSeason, { stages, venue, eligibility: openTour,
    rulesProfileId: worldTour, ruleSourceIds: [generalCompetition, worldTour], ...config });
}

function nationalTeam(key, name, weekOfSeason, firstSeason, categories) {
  return fixture(key, name, 'national-team', weekOfSeason, {
    kind: 'national-team', rulesProfileId: 'm51-national-team-sandbox-v1', eligibility: domestic('national-selection'),
    venue: venues.hangzhou, cycle: { seasons: 2, firstSeason }, categories, stages: tieDraw(16),
    team: { lineup: categories, matchesToWin: null },
  });
}

function clubTeam(key, name, weekOfSeason) {
  return fixture(key, name, 'club-team', weekOfSeason, {
    kind: 'club-team', rulesProfileId: 'm51-club-team-sandbox-v1', eligibility: domestic('club-lineup'),
    stages: tieDraw(16), team: { lineup: CATEGORIES, matchesToWin: 3 },
  });
}

// Illustration dates and stages belong to this isolated game calendar.
export const M51_TOURNAMENT_TEMPLATES = frozen([
  fixture('my-local-open', '雪兰莪地方公开赛', 'local', 1, { venue: venues.selangor,
    entryWindow: { openWeeksBefore: 2, closeWeeksBefore: 0 }, stages: knockout(8) }),
  fixture('my-regional-open', '半岛区域公开赛', 'regional', 8, { venue: venues.selangor }),
  fixture('my-national-championship', '马来西亚锦标赛', 'national', 24, { stages: qualifying(16, 32) }),
  fixture('sg-future-series', '新加坡未来系列赛样本站', 'future-series', 14, { venue: venues.singapore,
    stages: qualifying(16, 32), eligibility: openTour, rulesProfileId: generalCompetition, ruleSourceIds: [generalCompetition] }),
  fixture('sg-international-series', '新加坡国际系列赛样本站', 'international-series', 15, { venue: venues.singapore,
    stages: qualifying(16, 32), eligibility: openTour, rulesProfileId: generalCompetition, ruleSourceIds: [generalCompetition] }),
  fixture('my-international-challenge', '吉隆坡国际挑战赛样本站', 'international-challenge', 10, {
    stages: qualifying(16, 32), eligibility: openTour, rulesProfileId: generalCompetition, ruleSourceIds: [generalCompetition] }),
  tour('my-super-100', '吉隆坡超级 100 样本站', 'super-100', 7, qualifying(16, 32), venues.kualaLumpur,
    { categoryStages: { MS: qualifying(32, 48, 8) } }),
  tour('fr-super-300', '巴黎超级 300 样本站', 'super-300', 14, qualifying(16, 32), venues.paris,
    { categoryStages: { MS: qualifying(32, 32) } }),
  tour('sg-super-500', '新加坡超级 500 样本站', 'super-500', 18, qualifying(16, 32), venues.singapore,
    { categoryStages: { MS: qualifying(32, 32) } }),
  tour('fr-super-750', '巴黎超级 750 样本站', 'super-750', 27, knockout(32), venues.paris),
  tour('my-super-1000', '吉隆坡超级 1000 样本站', 'super-1000', 34, knockout(32), venues.kualaLumpur),
  tour('world-tour-finals', '世界巡回赛总决赛样本', 'world-tour-finals', 50, groupKnockout(8, 4, 2), venues.hangzhou,
    { eligibility: qualified('tour-finals') }),
  fixture('eu-continental', '欧洲个人锦标赛样本', 'continental', 20, { venue: venues.paris, stages: knockout(32),
    eligibility: { ...openTour, representation: 'host-confederation' }, rulesProfileId: 'm51-continental-sandbox-v1',
    ruleSourceIds: [generalCompetition] }),
  fixture('world-championships', '世界锦标赛样本', 'world-championships', 42, { venue: venues.paris,
    stages: groupKnockout(32, 16), categoryStages: { MS: groupKnockout(48, 16), WS: groupKnockout(48, 16) },
    eligibility: qualified('world-championships'), rulesProfileId: 'm51-world-championships-sandbox-v1',
    ruleSourceIds: [generalCompetition, 'bwf-world-championships-5.3.9-v4.0', 'bpac-world-championships-2027-2026-11-26'] }),
  clubTeam('my-club-team-a', '马来西亚俱乐部团体春季杯', 13),
  clubTeam('my-club-team-b', '马来西亚俱乐部团体秋季杯', 39),
  nationalTeam('sudirman-cup', '苏迪曼杯样本', 46, 1, CATEGORIES),
  nationalTeam('thomas-cup', '汤姆斯杯样本', 46, 2, ['MS', 'MD']),
  nationalTeam('uber-cup', '尤伯杯样本', 46, 2, ['WS', 'WD']),
  fixture('summer-games', '奥运会样本', 'olympics', 31, { venue: venues.paris, cycle: { seasons: 4, firstSeason: 4 },
    stages: groupKnockout(32, 16), eligibility: qualified('olympic'), rulesProfileId: 'm51-olympic-allocation-pending',
    ruleSourceIds: ['bwf-la28-5.4.1.1-v1.1'] }),
]);
