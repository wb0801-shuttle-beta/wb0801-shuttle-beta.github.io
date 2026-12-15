import { seasonTwo,olympusSeason,calendarShape,fieldLimit,rankedSeat,qualificationCredit } from './competition-policy.js';
import { installLeague } from './living-history.js';
import { livingScope,federations,federationName } from './living-roster.js';
import { controlledAthletes } from '../athletics-preview/club-program.js';
import { latestAcuteInjury,medicalRestrictions } from '../training/medical-match.js';
import { olympicRace,settleSeats } from './olympic-race.js';
import { archiveIndex } from './mature-history.js';
import { historicPlayers } from './mature-seed.js';
import { ATTRIBUTE_KEYS } from '../core/attributes.js';
import { createEntityId, createPairId, isPairCategory } from '../core/identity.js';
import { createPhysique, readAthleteBody } from '../core/physique.js';
import { createRandomCursor, deriveTaskStream, RNG_ALGORITHM } from '../core/random.js';
import { prepareRetirement } from '../core/retirement.js';
import { describeWeek,isContractWeek } from '../core/time.js';
import { M51_TOURNAMENT_TEMPLATES, readTournamentCalendar } from '../tournament/calendar.js';
import { WORLD_RULE } from '../tournament/ranking-rules.js';
import { inspectInjuryTraining, readInjuryRestrictions } from '../training/injury.js';
import { rosterEntrants } from '../athletics-preview/operations.js';
import { lockedWorldTeamAthletes,scopeWorldTeams } from './teams.js';

export const WORLD_PLAY_FORMAT = 'm6-career-preview-v2';
export const FULL_WORLD_PLAY_FORMAT = 'full-game-world-v1';
const LEGACY_WORLD_PLAY_FORMAT = 'm6-career-preview-v1';
const WORLD_POLICY = 'm6-small-world-v2';
export const FULL_WORLD_POLICY = 'full-game-small-world-v1';
const LEGACY_WORLD_POLICY = 'm6-small-world-v1';
// The calendar changes independently of population and training randomness.
const WORLD_RANDOM_NAMESPACE = LEGACY_WORLD_POLICY;
const french = { code:'FRA', name:'法国', venue:'巴黎' };
const venues = { MYS:'雪兰莪',CHN:'杭州',SGP:'新加坡',VCT:'金斯敦',FRA:'巴黎' };
const confederation = code => ['FRA','DEN'].includes(code) ? 'europe' : ['VCT','USA'].includes(code) ? 'pan-america' : code==='AUS'?'oceania':'asia';
const ordering = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const stream = (career,tag) => createRandomCursor(RNG_ALGORITHM,deriveTaskStream(career.settlement.seedContext,'world',WORLD_RANDOM_NAMESPACE+':'+tag));
const rest = { direction:'recovery', focus:'reserve', intensity:'rest' };
export function worldPolicyFor(format) {
  if (format===FULL_WORLD_PLAY_FORMAT) return FULL_WORLD_POLICY;
  if (format===WORLD_PLAY_FORMAT) return WORLD_POLICY;
  if (format===LEGACY_WORLD_PLAY_FORMAT) return LEGACY_WORLD_POLICY;
  return null;
}

export function worldEnabled(context) {
  const policy=worldPolicyFor(context.playProfile);
  return policy!==null && context.worldPolicy===policy;
}

export function seedPopulation(career, founder, policy=WORLD_POLICY,circuit) {
  const { entities, nextSerial } = career;
  const europe = { id:createEntityId(career.careerId,'association',nextSerial.association++),code:french.code,name:french.name };
  entities.associations.push(europe);
  const home = entities.associations.find(row=>row.id===founder.associationId);
  const asia = entities.associations.find(row=>row.code===(home.code==='MYS' ? 'CHN' : 'MYS'));
  let groups = [home,asia,europe];
  const expanded = policy===FULL_WORLD_POLICY;
  entities.athletes = [founder];
  entities.pairs = [];
  const modern=livingScope(circuit);
  if(modern){
    if(nextSerial.athlete!==3)throw new Error('开局球员序号不一致');
    groups=installLeague(career,circuit);
    // Keep the player's association first for domestic and national selection.
    groups=[home,...groups.filter(a=>a.id!==home.id)];
  }else if(circuit){
    const people=historicPlayers(archiveIndex(circuit),career.careerId,groups);
    if(nextSerial.athlete!==3)throw new Error('开局球员序号不一致');
    entities.athletes.push(...people);
    nextSerial.athlete+=people.length;
  }else for (const association of groups) for (const sex of ['female','male']) {
    const ages = !expanded?[20,38]:association===home?[20,22,25,38]:[21,24];
    for (const age of ages) entities.athletes.push(namedAthlete(career,nextSerial.athlete++,association,sex,1,age));
  }
  entities.pairs = pairPopulation(career,entities.athletes,entities.pairs,new Set([founder.id]),expanded);
  if(expanded) {
    const names=modern?groups.map(a=>federations.find(f=>f[0]===a.code)[3]):['晨风羽球会','青峰羽球会','银翼羽球会'];
    for(const [i,association] of groups.entries())entities.clubs.push({
      id:createEntityId(career.careerId,'club',nextSerial.club++),name:names[i],associationId:association.id,
    });
    extendWorldClubTerms(career,new Set([founder.id]),1,groups.length);
  }
  return groups.map(row=>row.id);
}

function extendWorldClubTerms(career,managed,week,clubsCount=3) {
  const {entities,nextSerial}=career;
  const live=new Set(entities.athletes.filter(row=>row.status==='active').map(row=>row.id));
  entities.contracts=entities.contracts.map(row=>row.status==='active'&&!managed.has(row.athleteId) &&
    (!live.has(row.athleteId)||!isContractWeek(week,row.startsAtWeek,row.endsAtWeek))?{...row,status:'ended'}:row);
  const signed=new Set(entities.contracts.filter(row=>row.role==='athlete'&&row.status==='active'&&
    isContractWeek(week,row.startsAtWeek,row.endsAtWeek)).map(row=>row.athleteId));
  // Each association's original club is an AI club. A player's founded club
  // receives only contracts issued by the real signing transaction.
  const clubs=new Map(entities.clubs.slice(0,clubsCount).map(row=>[row.associationId,row.id]));
  for(const {id,associationId} of entities.athletes) {
    const clubId=clubs.get(associationId);
    if(!clubId||!live.has(id)||managed.has(id)||signed.has(id))continue;
    entities.contracts.push({id:createEntityId(career.careerId,'contract',nextSerial.contract++),
      athleteId:id,clubId,role:'athlete',status:'active',startsAtWeek:week,endsAtWeek:week+156,currency:'TST',salaryMinor:180});
  }
}

function namedAthlete(career, serial, association, sex, week, age, seedKey=serial, liveName=null) {
  const id = createEntityId(career.careerId,'athlete',serial);
  const random = stream(career,'person:'+seedKey);
  const bornAtWeek = week - 52*age;
  const position = random.integer(0,3);
  const names = {
    MYS:{ female:['艾妮','欣仪','思雯','雅琳'],male:['昊扬','俊杰','伊凡','凯文'] },
    CHN:{ female:['乔安','梁溪','方晴','许宁'],male:['何森','陈堃','程远','周润'] },
    SGP:{ female:['语萱','夏宁','嘉悦','晓雯'],male:['志恒','嘉诚','浩扬','家乐'] },
    VCT:{ female:['Amaya','Chloe','Alicia','Imani'],male:['Jaden','Noah','Isaac','Tyrese'] },
    FRA:{ female:['Camille','Lucie','Inès','Clara'],male:['Hugo','Louis','Jules','Noé'] },
  };
  // Appearance uses a dedicated derived source and consumes no athlete/competition draws.
  const appearance = { seed:deriveTaskStream(career.settlement.seedContext,'world',WORLD_RANDOM_NAMESPACE+':visual:'+seedKey).state,revision:1 };
  const hand = random.integer(1,7)===1 ? 'left' : 'right';
  return { id,name:liveName??`${names[association.code][sex][position]} · ${serial}`,sex,hand,associationId:association.id,status:'active',bornAtWeek,appearance,
    physique:createPhysique({ sex,bornAtWeek,adultTargetHeightMm:random.integer(sex==='female'?1580:1660,sex==='female'?1810:1950) },week),
    ratings:Object.fromEntries(ATTRIBUTE_KEYS.map(key=>[key,random.integer(age>=37?42:46,age>=37?57:66)])),
    talent:Object.fromEntries(Object.keys(career.entities.athletes[0].talent).map(key=>[key,random.integer(54,82)])) };
}

function pairPopulation(career, athletes, existing, managed, expanded=false,stable=false) {
  const eligible = athletes.filter(row=>row.status==='active' && !managed.has(row.id));
  const activeIds = new Set(eligible.map(row=>row.id));
  const result = existing.map(pair=>pair.status==='active' && pair.athleteIds.some(id=>!activeIds.has(id) && !managed.has(id)) ?
    { ...pair,status:'disbanded' } : pair);
  const seen = new Set(result.map(row=>row.id));
  // Retain a surviving partnership. A retirement used to shift the whole
  // association's indexing, pairing every trailing player a second time.
  const paired=new Set();
  if(stable)for(const pair of result)if(pair.status==='active')
    for(const id of pair.athleteIds)paired.add(pair.category+':'+id);
  for (const { id } of career.entities.associations) {
    const bySex = sex => eligible.filter(row=>row.associationId===id && row.sex===sex).map(row=>row.id);
    const male = bySex('male'), female = bySex('female');
    const available=(list,category)=>stable?list.filter(id=>!paired.has(category+':'+id)):list;
    const mixedMen=available(male,'XD'),mixedWomen=available(female,'XD');
    const adjacent = members => Array.from({length:Math.floor(members.length/2)},(_,index)=>members.slice(index*2,index*2+2));
    for (const [category, pairs] of [['MS',[]],['MD',expanded?adjacent(available(male,'MD')):[male.slice(0,2)]],
      ['WD',expanded?adjacent(available(female,'WD')):[female.slice(0,2)]],
      ['XD',(expanded?mixedMen:male.slice(0,2)).map((man,index)=>[man,mixedWomen[index]].filter(Boolean))]]) {
      for (const athleteIds of pairs) {
        if (athleteIds.length!==2) continue;
        const pairId = createPairId(career.careerId,category,...athleteIds);
        if (seen.has(pairId)) {
          if(expanded){
            const index=result.findIndex(row=>row.id===pairId);
            if(result[index].scope==='team-only')result[index]={id:pairId,category,athleteIds,status:'active'};
          }
          continue;
        }
        seen.add(pairId);
        result.push({ id:pairId,category,athleteIds,status:'active' });
      }
    }
  }
  return result;
}

export function worldTemplates(home, sex, policy=WORLD_POLICY, opening,circuit) {
  if (policy===FULL_WORLD_POLICY) return fullWorldTemplates(home,opening==='five-v1',circuit);
  const foundation = sex==='female' ? 'WS' : 'MS';
  const counterpart = foundation==='WS' ? 'MS' : 'WS';
  const legacy=policy===LEGACY_WORLD_POLICY;
  const singles=legacy ? [foundation] : ['MS','WS'];
  const regional=legacy ? [counterpart,foundation] : singles;
  const continental=legacy ? [foundation,counterpart] : singles;
  const options = [
    ['home-opening','地方开幕赛',1,'my-local-open',home,singles],
    ['future','未来系列赛',2,'sg-future-series','SGP',singles],
    ['region','区域公开赛',7,'my-regional-open',home,regional],
    ['national','全国锦标赛',13,'my-national-championship',home,singles],
    ['international','国际系列赛',17,'sg-international-series','SGP',['MD','WD']],
    ['continental','欧洲锦标赛',21,'eu-continental','FRA',continental],
    ['asia-open','亚洲巡回站',21,'my-super-100','MYS',['XD']],
    ['summer','地方夏季赛',26,'my-local-open',home,regional],
    ['challenge','国际挑战赛',31,'my-international-challenge','MYS',singles],
    ['europe-cycle','欧洲双年杯',35,'eu-continental','FRA',['XD'],2],
    ['autumn','区域秋季赛',41,'my-regional-open',home,singles],
    ['tour','超级300巡回站',46,'fr-super-300','FRA',['WD','MD']],
    ['year-end','国际年终站',50,'sg-future-series','SGP',singles],
  ];
  return options.map(([key,name,weekOfSeason,reference,host,categories,seasons])=>{
    const { categoryStages:_, ...base } = M51_TOURNAMENT_TEMPLATES.find(row=>row.key===reference);
    const rank = base.eligibility.bwfRankingEvent && base.level!=='continental';
    const ranking = rank ? 'selection-order' : 'none';
    const representation = base.level==='continental' ? 'host-confederation' :
      ['local','regional','national'].includes(base.level) ? 'host-association' : 'open';
    return { ...base,key:'m6-'+key,name:`${venues[host]} · ${name}`,weekOfSeason,sourceId:policy,
      scope:'sandbox',categories,cycle:{ seasons:seasons ?? 1,firstSeason:1 },
      venue:{ key:host.toLowerCase()+'-m6',name:venues[host],associationCode:host,confederation:confederation(host) },
      entryWindow:{ openWeeksBefore:0,closeWeeksBefore:0 },
      eligibility:{ representation,ranking,qualificationKind:null,bwfRankingEvent:rank,...(rank ? { rankingWeeksBefore:0 } : {}) },
      stages:[{ key:'main',kind:'knockout',capacity:base.level==='local' ? 4 : 2 }],team:null };
  });
}

function fullWorldTemplates(home,five,circuit) {
  const r2=seasonTwo(circuit);
  const singles=['MS','WS'], doubles=['MD','WD','XD'];
  const asia=home==='CHN'?'CHN':'MYS';
  // The first free week is W1 for a direct club and W2 for the tutorial.
  // Do not silently change archived editions when replaying an E50 career.
  const opening=five?[...singles,...doubles]:singles;
  // Small game fields keep season persistence within the existing save limits.
  const options = [
    ['home-opening','新季地方赛',1,'my-local-open',home,opening],
    ['future','新加坡未来系列赛',2,'sg-future-series','SGP',opening],
    ['club-doubles','地方双打杯',5,'my-local-open',home,doubles],
    ['region','区域个人公开赛',7,'my-regional-open',home,singles],
    ['early-series','国际混双系列赛',9,'sg-international-series','SGP',['XD']],
    ['national','全国锦标赛',13,'my-national-championship',home,['MS','WS','MD','WD']],
    ['challenge','国际挑战赛',16,'my-international-challenge','MYS',['MS','WS','XD']],
    ['spring-tour','超级 100 双打站',18,'my-super-100','MYS',['MD','WD']],
    ['continental-eu','欧洲锦标赛',21,'eu-continental','FRA',['MS','WS']],
    ['continental-asia','亚洲锦标赛',21,'eu-continental',asia,['MS','WS']],
    ['summer','地方夏季杯',24,'my-local-open',home,['MS','WS','XD']],
    ['tour-300','超级 300 巡回站',27,'fr-super-300','FRA',['MD','WD']],
    ['tour-500','超级 500 巡回站',30,'sg-super-500','SGP',singles],
    ['summer-games','奥林匹克运动会',33,'summer-games','FRA',[...singles,...doubles],4,4],
    ['tour-750','超级 750 巡回站',34,'fr-super-750','FRA',doubles],
    ['regional-doubles','区域双打公开赛',37,'my-regional-open',home,doubles],
    ['tour-1000','超级 1000 巡回站',40,'my-super-1000','MYS',singles],
    ['worlds','世界锦标赛',43,'world-championships','FRA',[...singles,...doubles]],
    ['late-future','国际秋季未来系列赛',46,'sg-future-series','SGP',doubles],
    ['finals','巡回赛总决赛',50,'world-tour-finals','CHN',[...singles,...doubles]],
  ];
  // In the two smaller continental pools all eligible singles were also
  // playing MD/WD, leaving no eligible XD after the two-entry limit. Keep
  // the same eligibility, ranking level and venues; W22 was unoccupied.
  if(r2)options.push(['national-doubles','全国锦标赛 · 双打周',14,'my-national-championship',home,doubles],
    ['continental-am','泛美锦标赛',21,'eu-continental','VCT',singles],
    ['continental-eu-doubles','欧洲锦标赛 · 双打周',22,'eu-continental','FRA',doubles],
    ['continental-am-doubles','泛美锦标赛 · 双打周',22,'eu-continental','VCT',doubles]);
  if(r2)for(const stop of options){
    if(['national','continental-eu','continental-am'].includes(stop[0])){stop[1]+=' · 单打周';stop[5]=[...singles];}
    if(['spring-tour','continental-asia'].includes(stop[0]))stop[5]=[...opening];
    if(stop[0]==='spring-tour')stop[1]='超级 100 巡回站';
    if(stop[0]==='tour-300')stop[5]=[...doubles];
  }
  const individual=options.map(([key,name,weekOfSeason,reference,host,categories,seasons=1,firstSeason=1])=>{
    const { categoryStages:_, ...base }=M51_TOURNAMENT_TEMPLATES.find(row=>row.key===reference);
    const domestic=['local','regional','national'].includes(base.level);
    const continental=base.level==='continental';
    const qualificationKind=base.eligibility.qualificationKind??null;
    const ranking=domestic||!r2&&continental?'none':qualificationKind?'qualified':'selection-order';
    const representation=olympusSeason(circuit)&&key==='summer-games'?'national-selection':
      continental?'host-confederation':domestic?'host-association':
      qualificationKind?'special-qualification':'open';
    const capacity=circuit?(weekOfSeason===2||['super-1000','world-championships'].includes(base.level)?8:4):base.level==='local'&&weekOfSeason===1?4:2;
    const venue=host==='VCT'?'金斯敦（圣文森特）':venues[host];
    return { ...base,key:'m6-'+key,name:`${venue} · ${name}`,weekOfSeason,sourceId:FULL_WORLD_POLICY,
      scope:'sandbox',categories,cycle:{seasons,firstSeason},
      venue:{key:host.toLowerCase()+'-m6',name:venue,associationCode:host,confederation:confederation(host)},
      entryWindow:{openWeeksBefore:0,closeWeeksBefore:0},
      eligibility:{representation,ranking,qualificationKind,bwfRankingEvent:!domestic&&(r2||!continental),
        ...(ranking!=='none'?{rankingWeeksBefore:qualificationKind?2:r2&&['super-750','super-1000'].includes(base.level)?1:0}:{})},
      ...(five && !circuit && key==='home-opening' ? {categoryStages:Object.fromEntries(doubles.map(category=>
        [category,[{key:'main',kind:'knockout',capacity:2}]]))} : {}),
      ...(r2?calendarShape(key,circuit):{stages:[{key:'main',kind:'knockout',capacity}]}),team:null };
  });
  const teamStops=[
    ['club-spring','俱乐部春季团体杯',11,'my-club-team-a',home,['MS','WS','XD'],1,1],
    ['club-autumn','俱乐部秋季团体杯',39,'my-club-team-b',home,['MS','WS','XD'],1,1],
    ['sudirman','苏迪曼杯',48,'sudirman-cup','CHN',['MS','WS','XD'],2,1],
    ['thomas','汤姆斯杯',48,'thomas-cup','CHN',['MS','MD','MS'],2,2],
    ['uber','尤伯杯',48,'uber-cup','CHN',['WS','WD','WS'],2,2],
  ].map(([key,name,weekOfSeason,reference,host,lineup,seasons,firstSeason])=>{
    const base=M51_TOURNAMENT_TEMPLATES.find(row=>row.key===reference);
    if(r2&&base.kind==='club-team')lineup=['MS','WS','XD','MD','WD'];
    if(r2&&key==='sudirman')lineup=['XD','MS','WS','MD','WD'];
    const venue=host==='VCT'?'金斯敦（圣文森特）':venues[host];
    return { ...base,key:'m6-'+key,name:`${venue} · ${name}`,weekOfSeason,sourceId:FULL_WORLD_POLICY,
      rulesProfileId:'m52b-gcr8-team-sandbox-v1',cycle:{seasons,firstSeason},
      venue:{key:host.toLowerCase()+'-m6',name:venue,associationCode:host,confederation:confederation(host)},
      entryWindow:{openWeeksBefore:0,closeWeeksBefore:0},categories:[...new Set(lineup)],
      stages:[{key:'finals',kind:'knockout',capacity:r2||circuit&&base.kind==='club-team'?4:2}],
      team:{lineup,matchesToWin:lineup.length===5?3:2,maxAppearances:lineup.length===5?2:lineup.includes('XD')?1:2} };
  });
  return [...individual,...teamStops];
}

const schedules = new WeakMap();
export function seasonSchedule(context,season) {
  let cache=schedules.get(context.templates);
  if (!cache) schedules.set(context.templates,cache=new Map());
  if (!cache.has(season)) {
    const fromWeek=(season-1)*52+1;
    cache.set(season,readTournamentCalendar({ fromWeek,toWeek:fromWeek+51,templates:context.templates }));
    if (cache.size>3) cache.delete(cache.keys().next().value);
  }
  return cache.get(season);
}

export function dueWorldEditions(state,context) {
  const week=state.clock.absoluteWeek;
  return seasonSchedule(context,describeWeek(week).season).filter(row=>row.absoluteWeek===week);
}

export function dueIndividualEditions(state,context) {
  return dueWorldEditions(state,context).filter(row=>row.kind==='individual');
}

export function scopedWorldContext(state,context,command=null) {
  if (!worldEnabled(context)) return context;
  const { entities }=state.development.career;
  const associations=new Map(entities.associations.map(row=>[row.id,row.code]));
  const due=dueIndividualEditions(state,context);
  const expanded=context.worldPolicy===FULL_WORLD_POLICY;
  // Qualification is checked on entry, not during each subsequent rally.
  const needRace=!command||command.type==='world-field'||command.type==='ranked-registration'||!olympusSeason(context.circuit);
  const qualifications=expanded?worldQualifications(state,due,context,command,needRace):[];
  // A ranking alone is insufficient: federation-issued names must also
  // agree with both members' actual registration identities.
  const nominations=qualifications.flatMap(row=>row.athleteIds?.map(athleteId=>({
    projectId:row.projectId,athleteId,sourceId:row.sourceId
  }))??[]);
  return { ...context,...(nominations.length?{nominations}:{}),
    representations:entities.athletes.map(row=>({ athleteId:row.id,associationId:row.associationId,nationality:associations.get(row.associationId),
      confederation:confederation(associations.get(row.associationId)),validFrom:1,validUntil:null,sourceId:context.worldPolicy+':representation' })),
    rankingSanctions:due.filter(row=>row.eligibility.bwfRankingEvent).map(row=>({ editionId:row.id,ruleId:WORLD_RULE,
      sourceId:context.worldPolicy+':rank:'+row.id,scope:'sandbox',testField:true,
      ...(seasonTwo(context.circuit)?qualificationCredit(row):{}),
      ...(row.level.startsWith('super-') ? { tourSeason:describeWeek(row.absoluteWeek).season } : {}) })),
    projectAuthorizations:due.flatMap(row=>row.projects.flatMap(project=>['no-entrants','insufficient-entrants'].map(reason=>
      ({ projectId:project.id,rulesProfileId:row.rulesProfileId,resolution:'skipped',reason,sourceId:context.worldPolicy+':field-review' })))),
    ...(expanded?{qualifications,...scopeWorldTeams(state,context)}:{}),
  };
}

// The cutoff ranking itself never changes after publication. On Games week
// allocate through the original ordered reserve list, with the same minimum,
// continental, association and partner requirements as the initial call-up.
export function worldOlympicRace(state,context,command=null) {
  const race=olympicRace(state,confederation);
  if(!race?.locked||race.event!==state.clock.absoluteWeek||!olympusSeason(context?.circuit))return race;
  const edition=dueIndividualEditions(state,context).find(e=>e.level==='olympics');
  if(!edition)return race;
  const {entities}=state.development.career;
  const managed=new Set(controlledAthletes(state,context));
  const participants=new Map(state.development.development.athletes.map(a=>[a.athleteId,a]));
  const unfit=new Map();
  const current={...state,registration:{...state.registration,entries:state.registration.entries.filter(
    entry=>entry.absoluteWeek===race.event)}};
  function check(id){
    if(unfit.has(id))return unfit.get(id);
    const athlete=participants.get(id),player=managed.has(id);
    const match=athlete&&medicalRestrictions(athlete.health,
      latestAcuteInjury(state.development,id,race.event),false).match;
    const reason=!match||match.status==='blocked'||!player&&!match.eligible?'medical':
      !player&&(athlete.condition.energy<46||athlete.condition.fatigue>=69)?'fatigue':null;
    unfit.set(id,reason);
    return reason;
  }
  const lists={...race.lists};
  for(const project of edition.projects){
    const {category,id}=project;
    const entrants=race.lists[category];
    if(state.world.fields.some(f=>f.projectId===id)){
      // Later court activity cannot displace a confirmed entrant.
      const locked=new Set(current.registration.entries.filter(e=>e.application.projectId===id)
        .map(e=>e.application.entrant.id));
      lists[category]=entrants.map(row=>locked.has(row.entrantId)?
        {...row,seat:row.seat??'alternate',reason:null,confirmed:true}:
        {...row,seat:null,reason:row.seat?'declined':row.reason});
      continue;
    }
    const roster=state.program?.operations?new Set(rosterEntrants(state,category).map(r=>r.id)):null;
    const offer=(confirm=false,chosen=null)=>settleSeats(entrants,category,entities,state.rankings.restrictions,
      race.event,confederation,row=>{
        const ids=row.athleteIds;
        if(ids.some(a=>managed.has(a))){
          if(confirm&&chosen!==row.entrantId)return 'declined';
          if(!ids.every(a=>managed.has(a))||roster&&!roster.has(row.entrantId))return 'lineup';
        }
        if(conflictsWithWorldEntry(current,context,edition,project,ids))return 'conflict';
        return ids.map(check).find(Boolean);
      });
    let selected=offer();
    if(command?.type==='world-field'&&command.projectId===id){
      const accepted=command.includePlayer&&selected.find(row=>row.seat&&row.athleteIds.every(a=>managed.has(a))&&
        (!command.entrantId||command.entrantId===row.entrantId));
      // A request for a reserve outside the call-up may not manufacture
      // its own qualification by declining a higher-ranked clubmate.
      if(!command.includePlayer||accepted)selected=offer(true,accepted?.entrantId??null);
    }
    lists[category]=selected.map((row,index)=>row.seat&&!entrants[index].seat?{...row,seat:'alternate'}:row);
  }
  return {...race,lists};
}
export const worldConfederation=confederation;

function worldQualifications(state,due,context,command,needRace) {
  const r2=seasonTwo(context.circuit);
  const athleteById=new Map(state.development.career.entities.athletes.map(row=>[row.id,row]));
  return due.flatMap(edition=>{
    const {rankingDateWeek,qualificationKind:kind}=edition.eligibility;
    if (!kind) return [];
    const publication=state.rankings.publications.find(row=>row.week===rankingDateWeek);
    if (!publication) return [];
    if(r2&&kind==='olympic'){
      if(!needRace)return [];
      const race=worldOlympicRace(state,context,command);
      if(!race?.locked||race.event!==edition.absoluteWeek||race.publicationId!==publication.id)return [];
      return edition.projects.flatMap(project=>race.lists[project.category].filter(row=>row.seat).map(row=>({
        projectId:project.id,entrantId:row.entrantId,kind,publicationId:race.publicationId,
        ...(olympusSeason(context.circuit)?{athleteIds:row.athleteIds}:{}),
        sourceId:'revival02:games:'+race.start+'-'+race.through+':'+project.category+':'+row.seat+':'+row.position
      })));
    }
    const lists=kind==='tour-finals'?publication.tour?.lists:publication.lists;
    return edition.projects.flatMap(project=>{
      const admitted=[];
      const associations=new Set();
      for (const row of lists?.[project.category]??[]) {
        if (r2 ? admitted.length>=fieldLimit(project) : row.position>12) break;
        const members=row.athleteIds.map(id=>athleteById.get(id));
        if (members.some(athlete=>athlete?.status!=='active')) continue;
        if (r2&&members.length===2&&!state.development.career.entities.pairs.some(
          pair=>pair.id===row.entrantId&&pair.status==='active')) continue;
        if (kind==='olympic') {
          const association=members[0].associationId;
          if (associations.has(association)||members.some(athlete=>athlete.associationId!==association)) continue;
          associations.add(association);
        }
        admitted.push({projectId:project.id,entrantId:row.entrantId,kind,publicationId:publication.id,
          sourceId:`${FULL_WORLD_POLICY}:qualification:${project.id}`});
      }
      return admitted;
    });
  });
}

export function conflictsWithWorldEntry(state,context,edition,project,ids) {
  const teams=context.worldPolicy===FULL_WORLD_POLICY ?
    lockedWorldTeamAthletes(state,edition.absoluteWeek,{includeFinished:true}) : null;
  return ids.some(id=>{
    if (teams?.has(id)) return true;
    const locked=state.registration.entries.filter(row=>row.absoluteWeek===edition.absoluteWeek &&
      row.status==='locked' && row.athleteIds.includes(id));
    if (context.worldPolicy!==FULL_WORLD_POLICY) return locked.length>0;
    // The same hall can host two disciplines in sequence. Individual and team
    // match start still reject a person who is already on a live court.
    return locked.length>=2 || locked.some(row=>row.venueKey!==edition.venue.key || row.category===project.category);
  });
}

export function entrantApplication(career, edition, project, entrant, athleteIds) {
  const representative=career.entities.athletes.find(row=>row.id===athleteIds[0])?.associationId;
  return { projectId:project.id,entrant,submitter:edition.eligibility.representation==='open' ? null : { kind:'association',id:representative },
    preferredRoute:project.stages[0].kind==='qualifying'?'main-or-qualifying':'main-only',injuryAcknowledgements:[] };
}

export function worldCandidates(state, context, edition, project, includePlayer, eligible, entrantId) {
  const { career, development }=state.development;
  const managed=new Set(context.managedAthleteIds);
  const active=career.entities.athletes.filter(row=>row.status==='active');
  const rows=new Map(development.athletes.map(row=>[row.athleteId,row]));
  const entries=isPairCategory(project.category) ? career.entities.pairs.filter(row=>row.status==='active' && row.category===project.category)
    .map(row=>({ entrant:{kind:'pair',id:row.id},athleteIds:row.athleteIds })) : active.filter(row=>row.sex===(project.category==='MS'?'male':'female'))
      .map(row=>({ entrant:{kind:'athlete',id:row.id},athleteIds:[row.id] }));
  const expanded=context.worldPolicy===FULL_WORLD_POLICY;
  const cutOff=expanded&&edition.eligibility.rankingDateWeek!==null?state.rankings.publications.find(
    row=>row.week===edition.eligibility.rankingDateWeek):state.rankings.publications.at(-1);
  const lists=expanded&&edition.eligibility.qualificationKind==='tour-finals'?cutOff?.tour?.lists:cutOff?.lists;
  const points=new Map((lists?.[project.category]??[]).map(row=>[row.entrantId,row.points]));
  const candidate=entry=>entrantApplication(career,edition,project,entry.entrant,entry.athleteIds);
  const r2=seasonTwo(context.circuit);
  const allowed=entry=>rankedSeat(context,state,edition,project,entry.entrant.id);
  const permitted=state.program?.operations ? new Set(rosterEntrants(state,project.category).map(row=>row.id)) : null;
  const ours=entries.find(entry=>entry.athleteIds.every(id=>managed.has(id)) && allowed(entry)&&!conflictsWithWorldEntry(state,context,edition,project,entry.athleteIds) &&
    (!permitted || permitted.has(entry.entrant.id) && (!entrantId || entrantId===entry.entrant.id) && eligible(candidate(entry))));
  const player=includePlayer && ours ? candidate(ours) : null;
  if (includePlayer && (!player || !eligible(player))) return null;
  // If all five events share a hall, avoid assigning the very same AI
  // athletes a second start while equally ranked partners are still fresh.
  // This reserves real free pairs for later draws; no new entrants are created.
  const used=context.eventOpening==='five-v1' && edition.projects.length===5
    ? new Set(state.registration.entries.filter(row=>row.editionId===edition.id && row.status==='locked').flatMap(row=>row.athleteIds))
    : null;
  const early=r2&&['future-series','international-series','international-challenge','local','regional'].includes(edition.level);
  // Lower stops favour developing players. Never invent entrants or force
  // a tired AI into the field.
  const elite=new Set(early?(lists?.[project.category]??[]).slice(0,8).map(row=>row.entrantId):[]);
  const ai=entries.filter(entry=>allowed(entry)&&!conflictsWithWorldEntry(state,context,edition,project,entry.athleteIds) &&
    entry.athleteIds.every(id=>!managed.has(id) && rows.has(id) && rows.get(id).condition.energy>=46 &&
      rows.get(id).condition.fatigue<69 && readInjuryRestrictions(rows.get(id).health).match.eligible))
    .map(entry=>({ ...entry,application:candidate(entry), prior:used?entry.athleteIds.filter(id=>used.has(id)).length:0, points:points.get(entry.entrant.id) ?? 0,
      preference:stream(career,`entry:${project.id}:${entry.entrant.id}`).integer(0,300)+entry.athleteIds.reduce((value,id)=>value+rows.get(id).condition.energy,0)/entry.athleteIds.length }))
    .filter(entry=>r2||eligible(entry.application)).sort((a,b)=>Number(elite.has(a.entrant.id))-Number(elite.has(b.entrant.id)) ||
      (context.circuit&&(!r2||early)?a.prior-b.prior:0) || b.points-a.points || a.prior-b.prior || b.preference-a.preference || ordering(a.entrant.id,b.entrant.id));
  const occupied=new Set(player ? ours.athleteIds : []);
  const field=player ? [player] : [];
  for (const entry of ai) {
    if (field.length===fieldLimit(project)) break;
    if (entry.athleteIds.some(id=>occupied.has(id)) || r2&&!eligible(entry.application)) continue;
    entry.athleteIds.forEach(id=>occupied.add(id));
    field.push(entry.application);
  }
  return field;
}

const leagueDrills=[['attack','smash'],['net','netPlay'],['control','control'],['physical','stamina'],
  ['defense','defense'],['physical','footwork'],['fast','drive'],['serveReturn','serve'],
  ['mental','composure'],['tactics','shotAwareness'],['physical','explosiveness'],['serveReturn','returnServe'],
  ['attack','deception'],['control','consistency'],['tactics','adaptability']];
function leagueTraining(athlete,row,week,age,dense){
  if(row.condition.energy<56||row.condition.fatigue>=54)return rest;
  const serial=Number(athlete.id.split(':').at(-1));
  const [direction,focus]=leagueDrills[(week+serial)%leagueDrills.length];
  const plan={direction,focus,intensity:dense||age>=34||row.condition.fatigue>42?'light':'standard'};
  return inspectInjuryTraining(row.health,plan).status==='allowed'?plan:rest;
}
export function aiTraining(state,context) {
  const { career,development }=state.development;
  const dense=dueWorldEditions(state,context).length>0;
  const athletes=new Map(career.entities.athletes.map(row=>[row.id,row]));
  return development.athletes.filter(row=>!context.managedAthleteIds.includes(row.athleteId)).map(row=>{
    const athlete=athletes.get(row.athleteId);
    const age=readAthleteBody(athlete,career.clock.absoluteWeek).ageYears;
    if(livingScope(context.circuit))return {athleteId:athlete.id,plan:leagueTraining(athlete,row,career.clock.absoluteWeek,age,dense)};
    const random=stream(career,`training:${career.clock.absoluteWeek}:${row.athleteId}`);
    const focus=['footwork','explosiveness','stamina'][random.integer(0,2)];
    const preference=row.condition.energy<56 || row.condition.fatigue>=54 ? rest : dense ?
      { direction:'preparation',focus:'serve',intensity:'light' } :
      { direction:'physical',focus,intensity:age>=34 ? 'light' : 'standard' };
    const plan=inspectInjuryTraining(row.health,preference).status==='allowed' ? preference : rest;
    return { athleteId:row.athleteId,plan };
  });
}

export function populationAtSeasonBoundary(snapshot, context, hiringFeedback=false) {
  const { career,development }=snapshot;
  const week=career.clock.absoluteWeek;
  if (week===1 || describeWeek(week).weekOfSeason!==1) return null;
  const managed=new Set(context.managedAthleteIds);
  const tracked=new Map(development.athletes.map(row=>[row.athleteId,row]));
  const associations=new Map(career.entities.associations.map(row=>[row.id,row]));
  const retired=[], born=[];
  const athletes=career.entities.athletes.map(athlete=>{
    if (athlete.status!=='active' || managed.has(athlete.id)) return athlete;
    const age=readAthleteBody(athlete,week).ageYears, row=tracked.get(athlete.id);
    if (age<30) return athlete;
    const typical=Object.values(athlete.ratings).reduce((sum,n)=>sum+n,0)/ATTRIBUTE_KEYS.length;
    const chance=Math.min(94,Math.max(2,(age-31)*8)+(row.health.active?10:0)+(typical<47?12:0));
    if (stream(career,`retire:${week}:${athlete.id}`).integer(1,100)>chance) return athlete;
    const history=development.receipts.flatMap(receipt=>{
      const effect=receipt.effects.find(item=>item.athleteId===athlete.id);
      return effect ? [{ absoluteWeek:receipt.absoluteWeek,ratings:effect.ratings }] : [];
    });
    const decision=prepareRetirement(athlete,week,'ai',{ ratingHistory:history });
    retired.push(decision.archive);
    return decision.athlete;
  });
  let serial=career.nextSerial.athlete;
  const supply=hiringFeedback ? [] : null;
  const expanded=context.worldPolicy===FULL_WORLD_POLICY;
  for (const associationId of context.populationGroups) for (const sex of ['female','male']) {
    const present=athletes.filter(row=>row.status==='active' && !managed.has(row.id) && row.sex===sex && row.associationId===associationId).length;
    const represented=athletes.filter(row=>row.status==='active' && managed.has(row.id) && row.id!==career.opening.athleteId &&
      row.sex===sex && row.associationId===associationId).length;
    const modern=livingScope(context.circuit),code=associations.get(associationId).code;
    const baseline=modern?federations.find(f=>f[0]===code)[2]:(expanded&&associationId===context.populationGroups[0]?4:2)*(context.circuit?2:1);
    const target=hiringFeedback ? Math.max(expanded?2:1,baseline-represented) : baseline;
    for (let i=present; i<target; i++) {
      const key=hiringFeedback ? 'supply:'+week+':'+associations.get(associationId).code+':'+sex+':'+i : serial;
      let name=null;
      if(modern){
        const occupied=new Set(athletes.filter(a=>a.status==='active').map(a=>a.name));
        for(let n=0;n<64;n++){
          const option=federationName(code,sex,serial+n);
          if(!occupied.has(option)){name=option;break;}
        }
        if(!name)name=federationName(code,sex,serial)+' · '+serial;
      }
      const player=namedAthlete(career,serial++,associations.get(associationId),sex,week,18,key,name);
      athletes.push(player);
      born.push(player);
    }
    supply?.push({associationId,sex,present,represented,target,admitted:Math.max(0,target-present)});
  }
  if (!born.length && !retired.length && !supply) return null;
  const nextCareer={...career,nextSerial:{...career.nextSerial,athlete:serial},entities:{...career.entities,athletes,
    pairs:pairPopulation(career,athletes,career.entities.pairs,managed,expanded,livingScope(context.circuit))}};
  if(expanded)extendWorldClubTerms(nextCareer,managed,week,context.populationGroups.length);
  return {nextCareer,retired,born,...(supply?{supply}:{})};
}
