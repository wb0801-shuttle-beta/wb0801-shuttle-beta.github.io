import { openingConditions,validLivingPin } from '../world/living-history.js';
import { livingScope } from '../world/living-roster.js';
import { worldPin } from '../world/mature-history.js';
import { ATTRIBUTE_KEYS, starterAllocation } from '../core/attributes.js';
import { createDraft, STARTER_TEMPLATES } from '../core/creation-draft.js';
import { CATEGORIES, createEntityId, createPairId, isPairCategory } from '../core/identity.js';
import { createPhysique } from '../core/physique.js';
import { deriveTaskStream } from '../core/random.js';
import { createPlayable } from '../playable/game.js';
import { M51_TOURNAMENT_TEMPLATES, readTournamentCalendar } from '../tournament/calendar.js';
import { createIndividualLedger } from '../tournament/individual.js';
import { createRegistrationLedger } from '../tournament/registration.js';
import { WORLD_RULE } from '../tournament/ranking-rules.js';
import { createDevelopmentSnapshot } from '../training/development-week.js';
import { previewAssociations } from '../../preview/creation/worlds.js';
import { initialClubProgram,M7_MODES,M7_PROFILE } from './club-program.js';
import { RECRUITMENT_PROFILE } from './recruitment.js';
import { OPERATIONS_PROFILE } from './operations.js';
import { seedPopulation, FULL_WORLD_PLAY_FORMAT, WORLD_PLAY_FORMAT, worldPolicyFor, worldTemplates } from '../world/policy.js';
import { validFounderLook } from '../watch/pixel-identity.js';

export const PLAY_FORMAT = 'm54-athletics-preview-v1';
export const FULL_GAME_PROFILE = 'full-game-preview-v1';
export const DATABASE = 'shuttle-dynasty-pg4-isolated-m54-athletics';
export const WRITER_EDITION = 104;
export const RUNTIME = 'm54-exact-js-v1';
const randomToken = () => crypto.randomUUID().replaceAll('-', '');
const keys = (value, fields) => value && Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
const base = key => M51_TOURNAMENT_TEMPLATES.find(row => row.key === key);

export function starterDescriptor({ name, sex, association, hand, adultHeight, template, preset = false, world = false, ratings = null }) {
  const suggestion = STARTER_TEMPLATES[template];
  if (!suggestion) throw new RangeError('请选择初始属性模板');
  const distribution = ratings ?? Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, suggestion.ratings[key] + 3]));
  return { format: world ? WORLD_PLAY_FORMAT : PLAY_FORMAT, preset, profile: { name, sex, association, hand, adultHeight, ratings: distribution },
    tokens: { careerToken: randomToken(), futureSeed: randomToken(), presentationSeed: randomToken() } };
}

export function newStarterDescriptor({mode,recruitment=false,operations=false,fullGame=false,...setup}) {
  if (!M7_MODES.includes(mode)) throw new TypeError('请选择完整新手教学或直接建立俱乐部');
  const format=fullGame?FULL_GAME_PROFILE:operations?OPERATIONS_PROFILE:recruitment?RECRUITMENT_PROFILE:M7_PROFILE;
  return {...starterDescriptor({...setup,world:true,preset:false}),format,mode};
}

function addPreset(career, founder) {
  const { associations, athletes, pairs } = career.entities;
  const home = [founder];
  const away = [];
  for (const [side, association] of [[home, founder.associationId],
    [away, associations.find(row => row.code !== associations.find(assoc => assoc.id === founder.associationId).code).id]]) {
    for (const sex of ['female', 'male']) {
      while (side.filter(row => row.sex === sex).length < 2) {
        const id = createEntityId(career.careerId, 'athlete', career.nextSerial.athlete++);
        const seed = deriveTaskStream(career.settlement.seedContext, 'world', 'trial-appearance:' + id).state;
        const number = side.length + 1;
        const bornAtWeek = -18 * 52 + 1;
        const athlete = { ...founder, id, name: (side === home ? '青岚' : '星屿') + (sex === 'female' ? ' · 林' : ' · 周') + ['一','二','三','四'][number - 1],
          sex, associationId: association, bornAtWeek, appearance: { seed, revision: 1 },
          physique: createPhysique({ sex, bornAtWeek, adultTargetHeightMm: sex === 'female' ? 1700 : 1800 }, 1),
          ratings: Object.fromEntries(ATTRIBUTE_KEYS.map((key, index) => [key, 44 + (index + number * 3) % 13])) };
        athletes.push(athlete);
        side.push(athlete);
      }
    }
    for (const category of ['MD', 'WD', 'XD']) {
      const athleteIds = selectLineup(side, category);
      pairs.push({ id: createPairId(career.careerId, category, ...athleteIds), category, athleteIds, status: 'active' });
    }
  }
  return [home, away];
}

function selectLineup(side, category) {
  const men = side.filter(row => row.sex === 'male').map(row => row.id);
  const women = side.filter(row => row.sex === 'female').map(row => row.id);
  return { MS: men.slice(0, 1), WS: women.slice(0, 1), MD: men, WD: women, XD: [men[1], women[1]] }[category];
}

export function createPlayProfile(descriptor) {return buildProfile(descriptor);}
function buildProfile(descriptor,circuit) {
  if ([M7_PROFILE,RECRUITMENT_PROFILE,OPERATIONS_PROFILE,FULL_GAME_PROFILE].includes(descriptor?.format)) {
    const fields=['format','preset','profile','tokens','mode'];
    if (Object.hasOwn(descriptor,'founderLook')) {
      if (![OPERATIONS_PROFILE,FULL_GAME_PROFILE].includes(descriptor.format) || !validFounderLook(descriptor.founderLook)) throw new TypeError('未知创始球员外观');
      fields.push('founderLook');
    }
    // Opt-in only for brand-new Focus careers. An E50 descriptor without this
    // field must reproduce its original schedule root and archived history.
    if (Object.hasOwn(descriptor,'eventOpening')) {
      if (descriptor.format!==FULL_GAME_PROFILE||descriptor.eventOpening!=='five-v1') throw new TypeError('未知开季赛历');
      fields.push('eventOpening');
    }
    if (Object.hasOwn(descriptor,'circuit')) {
      if(descriptor.eventOpening!=='five-v1'||(descriptor.circuit!==worldPin(descriptor.tokens)&&!validLivingPin(descriptor.circuit)))throw new TypeError('未知开局羽坛');
      fields.push('circuit');
    }
    if (!keys(descriptor,fields) || !M7_MODES.includes(descriptor.mode) || descriptor.preset!==false) {
      throw new TypeError('未知开局方式');
    }
    const {format,mode,profile,tokens}=descriptor;
    const {source}=buildProfile({format:format===FULL_GAME_PROFILE?FULL_WORLD_PLAY_FORMAT:WORLD_PLAY_FORMAT,preset:false,profile,tokens},descriptor.circuit);
    const {genesis,context}=source;
    return { source:{ ...source,id:format,
      genesis:{...genesis,program:initialClubProgram(genesis.development.career,mode)},
      context:{...context,openingProfile:M7_PROFILE,recovery:'latest-only',
        ...(format===FULL_GAME_PROFILE ? {fullGame:true} : {}),
        ...(descriptor.eventOpening==='five-v1'?{eventOpening:'five-v1',templates:worldTemplates(profile.association,profile.sex,context.worldPolicy,'five-v1',descriptor.circuit)} : {}),
        ...(format!==M7_PROFILE ? {recruitmentProfile:RECRUITMENT_PROFILE} : {}),
        ...([OPERATIONS_PROFILE,FULL_GAME_PROFILE].includes(format) ? {operationsProfile:OPERATIONS_PROFILE} : {})} } };
  }
  const worldPolicy=worldPolicyFor(descriptor?.format);
  if (!keys(descriptor, ['format','preset','profile','tokens']) || descriptor.format!==PLAY_FORMAT && !worldPolicy || typeof descriptor.preset !== 'boolean' ||
      worldPolicy && descriptor.preset ||
      !keys(descriptor.profile, ['name','sex','association','hand','adultHeight','ratings'])) throw new TypeError('未知试玩生涯格式');
  const { profile, tokens, preset } = descriptor;
  const { name, sex, hand, adultHeight } = profile;
  const association = previewAssociations.find(row => row.code === profile.association);
  if (!association || typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 36 ||
      !Number.isInteger(adultHeight)) throw new TypeError('请检查姓名、协会及身高');
  const draft = createDraft({ mode: 'free', worldId: 'qa-m22-qinglan', profile: { name, sex, hand, associationId: association.id,
    adultTargetHeightMm: adultHeight * 10, appearanceSeed: tokens.presentationSeed } });
  draft.allocation = starterAllocation(profile.ratings);
  const { career } = createPlayable(draft, tokens).snapshot;
  const founder = career.entities.athletes[0];
  if (worldPolicy) {
    const populationGroups=seedPopulation(career,founder,worldPolicy,circuit);
    const templates=worldTemplates(association.code,sex,worldPolicy);
    const context={ authority:'tournament-official',playProfile:descriptor.format,worldPolicy,
      ...(circuit?{circuit}:{}),templates,populationGroups,managedAthleteIds:[founder.id],teamAdmissions:[],teamAuthorizations:[] };
    const ledger=createIndividualLedger(createRegistrationLedger(career,career.settlement.seedContext.worldSnapshotId),
      createDevelopmentSnapshot(career,livingScope(circuit)?openingConditions(career,circuit):undefined),{ rankings:true });
    const genesis={ ...ledger,world:{ policy:worldPolicy,fields:[],population:[],...(circuit?{circuit}:{}) } };
    return { source:{ id:descriptor.format,kind:'sandbox',genesis,context } };
  }
  let sides;
  if (preset) {
    career.entities.athletes.length = 1;
    sides = addPreset(career, founder);
  } else {
    const opponent = career.entities.athletes[1];
    opponent.name = founder.sex === 'female' ? '青岚 · 周芮' : '青岚 · 周衡';
    sides = [[founder], [opponent]];
  }
  const categories = preset ? CATEGORIES : [sex === 'female' ? 'WS' : 'MS'];
  const personal = (key, name, week, ranked) => ({ ...base(ranked ? 'sg-future-series' : 'my-local-open'),
    key, name, weekOfSeason: week, categories, entryWindow: { openWeeksBefore: 0, closeWeeksBefore: 0 },
    eligibility: { representation: 'open', ranking: ranked ? 'selection-order' : 'none', rankingWeeksBefore: 0, bwfRankingEvent: ranked },
    stages: [{ key: 'main', kind: 'knockout', capacity: 2 }] });
  const team = { ...base('sudirman-cup'), key: 'm54-association-cup', name: '协会团体杯 · 测试阵容',
    weekOfSeason: 2, categories: CATEGORIES, rulesProfileId: 'm52b-gcr8-team-sandbox-v1',
    stages: [{ key: 'finals', kind: 'knockout', capacity: 2 }],
    team: { lineup: ['MS','WS','XD'], matchesToWin: 2, maxAppearances: 1 } };
  const templates = preset ? [personal('m54-five-open', '青岚五项公开赛 · 测试积分', 1, true), team] : [
    personal('m54-local-open', '青岚地方公开赛', 1, false),
    personal('m54-open-series', '青岚未来系列赛 · 测试积分', 2, true),
  ];
  const schedule = readTournamentCalendar({ fromWeek: 1, toWeek: 52, templates });
  const teamEditions = schedule.filter(row => row.kind !== 'individual');
  const context = { authority: 'tournament-official', playProfile: PLAY_FORMAT, templates,
    managedAthleteIds: sides[0].map(row => row.id),
    representations: career.entities.athletes.map(row => ({ athleteId: row.id, associationId: row.associationId,
      nationality: career.entities.associations.find(assoc => assoc.id === row.associationId).code, confederation: 'asia',
      validFrom: 1, validUntil: null, sourceId: 'm54-test-representation' })),
    rankingSanctions: schedule.filter(row => row.eligibility.bwfRankingEvent).map(row => ({
      editionId: row.id, ruleId: WORLD_RULE, sourceId: 'm54-test-points:' + row.id, scope: 'sandbox', testField: true })),
    projectAuthorizations: schedule.filter(row => row.kind === 'individual').flatMap(edition => edition.projects.flatMap(project =>
      ['no-entrants','insufficient-entrants'].map(reason => ({ projectId: project.id, rulesProfileId: edition.rulesProfileId,
        resolution: 'skipped', reason, sourceId: 'm54-test-field-review' })))),
    teamAdmissions: [], teamAuthorizations: [] };
  for (const edition of teamEditions) for (const side of sides) {
    const representative = { kind: 'association', id: side[0].associationId };
    const lineup = edition.team.lineup.map(category => selectLineup(side, category));
    context.teamAdmissions.push({ editionId: edition.id, rulesProfileId: edition.rulesProfileId, representative,
      athleteIds: side.map(row => row.id), sourceId: 'm54-test-team:' + representative.id });
    context.teamAuthorizations.push({ editionId: edition.id, rulesProfileId: edition.rulesProfileId, kind: 'submit-lineup',
      tieKey: 'finals-r1-s1', teamId: 'team:' + edition.id + ':' + representative.id, lineup, sourceId: 'm54-test-lineup:' + representative.id });
  }
  const applications = Object.fromEntries(schedule.filter(row => row.kind === 'individual').flatMap(edition => edition.projects.map(project => [
    project.id, sides.map(side => {
      const athleteIds = selectLineup(side, project.category);
      return { projectId: project.id, entrant: isPairCategory(project.category)
        ? { kind: 'pair', id: createPairId(career.careerId, project.category, ...athleteIds) }
        : { kind: 'athlete', id: athleteIds[0] }, submitter: null, preferredRoute: 'main-only', injuryAcknowledgements: [] };
    }),
  ])));
  const genesis = createIndividualLedger(createRegistrationLedger(career, career.settlement.seedContext.worldSnapshotId),
    createDevelopmentSnapshot(career), { rankings: true, teamEditions });
  return { source: { id: PLAY_FORMAT, kind: 'sandbox', genesis, context }, schedule, applications };
}
