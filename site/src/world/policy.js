import { ATTRIBUTE_KEYS } from '../core/attributes.js';
import { createEntityId, createPairId, isPairCategory } from '../core/identity.js';
import { createPhysique, readAthleteBody } from '../core/physique.js';
import { createRandomCursor, deriveTaskStream, RNG_ALGORITHM } from '../core/random.js';
import { prepareRetirement } from '../core/retirement.js';
import { describeWeek } from '../core/time.js';
import { M51_TOURNAMENT_TEMPLATES, readTournamentCalendar } from '../tournament/calendar.js';
import { WORLD_RULE } from '../tournament/ranking-rules.js';
import { inspectInjuryTraining, readInjuryRestrictions } from '../training/injury.js';
import { rosterEntrants } from '../athletics-preview/operations.js';

export const WORLD_PLAY_FORMAT = 'm6-career-preview-v2';
const LEGACY_WORLD_PLAY_FORMAT = 'm6-career-preview-v1';
const WORLD_POLICY = 'm6-small-world-v2';
const LEGACY_WORLD_POLICY = 'm6-small-world-v1';
// The calendar changes independently of population and training randomness.
const WORLD_RANDOM_NAMESPACE = LEGACY_WORLD_POLICY;
const french = { code:'FRA', name:'法国', venue:'巴黎' };
const venues = { MYS:'雪兰莪',CHN:'杭州',SGP:'新加坡',VCT:'金斯敦',FRA:'巴黎' };
const confederation = code => code === 'FRA' ? 'europe' : code === 'VCT' ? 'pan-america' : 'asia';
const ordering = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const stream = (career,tag) => createRandomCursor(RNG_ALGORITHM,deriveTaskStream(career.settlement.seedContext,'world',WORLD_RANDOM_NAMESPACE+':'+tag));
const rest = { direction:'recovery', focus:'reserve', intensity:'rest' };
export function worldPolicyFor(format) {
  if (format===WORLD_PLAY_FORMAT) return WORLD_POLICY;
  if (format===LEGACY_WORLD_PLAY_FORMAT) return LEGACY_WORLD_POLICY;
  return null;
}

export function worldEnabled(context) {
  const policy=worldPolicyFor(context.playProfile);
  return policy!==null && context.worldPolicy===policy;
}

export function seedPopulation(career, founder) {
  const { entities, nextSerial } = career;
  const europe = { id:createEntityId(career.careerId,'association',nextSerial.association++),code:french.code,name:french.name };
  entities.associations.push(europe);
  const home = entities.associations.find(row=>row.id===founder.associationId);
  const asia = entities.associations.find(row=>row.code===(home.code==='MYS' ? 'CHN' : 'MYS'));
  const groups = [home,asia,europe];
  entities.athletes = [founder];
  entities.pairs = [];
  for (const association of groups) for (const sex of ['female','male']) for (const cohort of [0,1]) {
    entities.athletes.push(namedAthlete(career, nextSerial.athlete++, association, sex, 1, cohort===0 ? 20 : 38));
  }
  entities.pairs = pairPopulation(career,entities.athletes,entities.pairs,new Set([founder.id]));
  return groups.map(row=>row.id);
}

function namedAthlete(career, serial, association, sex, week, age, seedKey=serial) {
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
  return { id,name:`${names[association.code][sex][position]} · ${serial}`,sex,hand,associationId:association.id,status:'active',bornAtWeek,appearance,
    physique:createPhysique({ sex,bornAtWeek,adultTargetHeightMm:random.integer(sex==='female'?1580:1660,sex==='female'?1810:1950) },week),
    ratings:Object.fromEntries(ATTRIBUTE_KEYS.map(key=>[key,random.integer(age>=37?42:46,age>=37?57:66)])),
    talent:Object.fromEntries(Object.keys(career.entities.athletes[0].talent).map(key=>[key,random.integer(54,82)])) };
}

function pairPopulation(career, athletes, existing, managed) {
  const eligible = athletes.filter(row=>row.status==='active' && !managed.has(row.id));
  const activeIds = new Set(eligible.map(row=>row.id));
  const result = existing.map(pair=>pair.status==='active' && pair.athleteIds.some(id=>!activeIds.has(id) && !managed.has(id)) ?
    { ...pair,status:'disbanded' } : pair);
  const seen = new Set(result.map(row=>row.id));
  for (const { id } of career.entities.associations) {
    const bySex = sex => eligible.filter(row=>row.associationId===id && row.sex===sex).map(row=>row.id);
    const male = bySex('male'), female = bySex('female');
    for (const [category, pairs] of [['MS',[]],['MD',[male.slice(0,2)]],['WD',[female.slice(0,2)]],
      ['XD',male.slice(0,2).map((man,index)=>[man,female[index]].filter(Boolean))]]) {
      for (const athleteIds of pairs) {
        if (athleteIds.length!==2) continue;
        const pairId = createPairId(career.careerId,category,...athleteIds);
        if (seen.has(pairId)) continue;
        seen.add(pairId);
        result.push({ id:pairId,category,athleteIds,status:'active' });
      }
    }
  }
  return result;
}

export function worldTemplates(home, sex, policy=WORLD_POLICY) {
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

export function scopedWorldContext(state,context) {
  if (!worldEnabled(context)) return context;
  const { entities }=state.development.career;
  const associations=new Map(entities.associations.map(row=>[row.id,row.code]));
  const due=dueWorldEditions(state,context);
  return { ...context,
    representations:entities.athletes.map(row=>({ athleteId:row.id,associationId:row.associationId,nationality:associations.get(row.associationId),
      confederation:confederation(associations.get(row.associationId)),validFrom:1,validUntil:null,sourceId:context.worldPolicy+':representation' })),
    rankingSanctions:due.filter(row=>row.eligibility.bwfRankingEvent).map(row=>({ editionId:row.id,ruleId:WORLD_RULE,
      sourceId:context.worldPolicy+':rank:'+row.id,scope:'sandbox',testField:true,
      ...(row.level.startsWith('super-') ? { tourSeason:describeWeek(row.absoluteWeek).season } : {}) })),
    projectAuthorizations:due.flatMap(row=>row.projects.flatMap(project=>['no-entrants','insufficient-entrants'].map(reason=>
      ({ projectId:project.id,rulesProfileId:row.rulesProfileId,resolution:'skipped',reason,sourceId:context.worldPolicy+':field-review' })))),
  };
}

export function entrantApplication(career, edition, project, entrant, athleteIds) {
  const representative=career.entities.athletes.find(row=>row.id===athleteIds[0])?.associationId;
  return { projectId:project.id,entrant,submitter:edition.eligibility.representation==='open' ? null : { kind:'association',id:representative },
    preferredRoute:'main-only',injuryAcknowledgements:[] };
}

export function worldCandidates(state, context, edition, project, includePlayer, eligible, entrantId) {
  const { career, development }=state.development;
  const managed=new Set(context.managedAthleteIds);
  const active=career.entities.athletes.filter(row=>row.status==='active');
  const rows=new Map(development.athletes.map(row=>[row.athleteId,row]));
  const used=new Set(state.registration.entries.filter(row=>row.absoluteWeek===edition.absoluteWeek && row.status==='locked').flatMap(row=>row.athleteIds));
  const entries=isPairCategory(project.category) ? career.entities.pairs.filter(row=>row.status==='active' && row.category===project.category)
    .map(row=>({ entrant:{kind:'pair',id:row.id},athleteIds:row.athleteIds })) : active.filter(row=>row.sex===(project.category==='MS'?'male':'female'))
      .map(row=>({ entrant:{kind:'athlete',id:row.id},athleteIds:[row.id] }));
  const points=new Map((state.rankings.publications.at(-1)?.lists[project.category] ?? []).map(row=>[row.entrantId,row.points]));
  const candidate=entry=>entrantApplication(career,edition,project,entry.entrant,entry.athleteIds);
  const permitted=state.program?.operations ? new Set(rosterEntrants(state,project.category).map(row=>row.id)) : null;
  const ours=entries.find(entry=>entry.athleteIds.every(id=>managed.has(id)) && !entry.athleteIds.some(id=>used.has(id)) &&
    (!permitted || permitted.has(entry.entrant.id) && (!entrantId || entrantId===entry.entrant.id) && eligible(candidate(entry))));
  const player=includePlayer && ours ? candidate(ours) : null;
  if (includePlayer && (!player || !eligible(player))) return null;
  const ai=entries.filter(entry=>entry.athleteIds.every(id=>!managed.has(id) && !used.has(id) && rows.has(id) &&
    rows.get(id).condition.energy>=46 && rows.get(id).condition.fatigue<69 && readInjuryRestrictions(rows.get(id).health).match.eligible))
    .map(entry=>({ ...entry,application:candidate(entry), points:points.get(entry.entrant.id) ?? 0,
      preference:stream(career,`entry:${project.id}:${entry.entrant.id}`).integer(0,300)+entry.athleteIds.reduce((value,id)=>value+rows.get(id).condition.energy,0)/entry.athleteIds.length }))
    .filter(entry=>eligible(entry.application)).sort((a,b)=>b.points-a.points || b.preference-a.preference || ordering(a.entrant.id,b.entrant.id));
  const occupied=new Set(player ? ours.athleteIds : []);
  const field=player ? [player] : [];
  for (const entry of ai) {
    if (field.length===project.stages[0].capacity) break;
    if (entry.athleteIds.some(id=>occupied.has(id))) continue;
    entry.athleteIds.forEach(id=>occupied.add(id));
    field.push(entry.application);
  }
  return field;
}

export function aiTraining(state,context) {
  const { career,development }=state.development;
  const dense=dueWorldEditions(state,context).length>0;
  const athletes=new Map(career.entities.athletes.map(row=>[row.id,row]));
  return development.athletes.filter(row=>!context.managedAthleteIds.includes(row.athleteId)).map(row=>{
    const athlete=athletes.get(row.athleteId);
    const age=readAthleteBody(athlete,career.clock.absoluteWeek).ageYears;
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
  for (const associationId of context.populationGroups) for (const sex of ['female','male']) {
    const present=athletes.filter(row=>row.status==='active' && !managed.has(row.id) && row.sex===sex && row.associationId===associationId).length;
    const represented=athletes.filter(row=>row.status==='active' && managed.has(row.id) && row.id!==career.opening.athleteId &&
      row.sex===sex && row.associationId===associationId).length;
    const target=hiringFeedback ? Math.max(1,2-represented) : 2;
    for (let i=present; i<target; i++) {
      const key=hiringFeedback ? 'supply:'+week+':'+associations.get(associationId).code+':'+sex+':'+i : serial;
      const player=namedAthlete(career,serial++,associations.get(associationId),sex,week,18,key);
      athletes.push(player);
      born.push(player);
    }
    supply?.push({associationId,sex,present,represented,target,admitted:Math.max(0,target-present)});
  }
  if (!born.length && !retired.length && !supply) return null;
  return { nextCareer:{ ...career,nextSerial:{ ...career.nextSerial,athlete:serial },
    entities:{ ...career.entities,athletes,pairs:pairPopulation(career,athletes,career.entities.pairs,managed) } }, retired,born,...(supply ? {supply} : {}) };
}
