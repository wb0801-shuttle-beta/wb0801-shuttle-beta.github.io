import {clubDraft,cashDraft} from './club-drafts.js';
import {rankSample} from '../checkpoint/olympus-cold.js';
import { CATEGORIES,createEntityId,isToken } from '../core/identity.js';
import { STARTER_PARAMETERS,starterAllocation } from '../core/attributes.js';
import { createDevelopmentState } from '../core/development.js';
import { createPhysique,isTrialTargetHeight } from '../core/physique.js';
import { prepareRetirement } from '../core/retirement.js';
import { exact } from '../core/transaction-data.js';
import { compareStamps, describeWeek, isContractWeek, WEEKS_PER_SEASON } from '../core/time.js';
import { validateDevelopmentSnapshot } from '../training/development-week.js';
import { createCondition } from '../training/conditioning.js';
import { createHealth } from '../training/injury.js';
import { validFounderLook } from '../watch/pixel-identity.js';
import { lockedWorldTeamAthletes } from '../world/teams.js';
import { availableCash,bookCash } from './operations.js';
import { M7_ECONOMY } from './club-program.js';

export const LEGACY_RULES = 'full-game-legacy-v1';
const major = new Set(['world-championships','olympics','continental','world-tour-finals','super-1000']);
const domestic = new Set(['local','regional','national']);
const levels={olympics:12,'world-championships':10,'world-tour-finals':8,'super-1000':7,
  continental:6,'super-750':6,'super-500':5,'super-300':4,'super-100':3,
  'international-challenge':3,'international-series':2,'future-series':2,national:2,regional:1,local:1,'club-team':3};
const byId=(a,b)=>a<b?-1:a>b?1:0;
const scored = record => record?.kind==='completed' ||
  record?.kind==='retirement-in-match' && Boolean(record.playedScore);
const seasonOf = stamp => describeWeek(stamp.absoluteWeek).season;

function recordSources(state) {
  const {entities}=state.development.career;
  const editions=new Map([...state.registration.editions,...(state.teamEditions??[]),
    ...(state.teamCompetitions??[]).map(row=>row.edition)].map(row=>[row.id,row]));
  const players=new Map(entities.athletes.map(row=>[row.id,row]));
  const pairs=new Map(entities.pairs.map(row=>[row.id,row]));
  const entrants=new Map(entities.registrations.map(row=>[row.id,row]));
  const events=new Map(entities.events.map(row=>[row.id,row]));
  const terminal=new Map();
  for (const draw of state.draws) {
    const stage=draw.plan.stages.at(-1);
    for (const [slot,match] of Object.entries(draw.matches)) terminal.set(match.task.matchId,
      {outcome:match.outcome,final:slot===stage.terminal,editionId:draw.plan.editionId});
  }
  for (const team of state.teamCompetitions??[]) {
    const stage=team.stages.at(-1);
    for (const tie of Object.values(team.ties)) {
      for (const child of tie.children) if (child.result) terminal.set(child.result.task.matchId,
        {outcome:child.result.outcome,final:tie.key===stage.terminal,editionId:team.edition.id,team:true});
    }
  }
  const matches=entities.matches.flatMap(row=>{
    const detail=terminal.get(row.id);
    if (!row.at || row.status!=='completed' && !scored(detail?.outcome)) return [];
    if (detail?.outcome && !scored(detail.outcome)) return [];
    const entries=row.entryIds.map(id=>entrants.get(id));
    if (entries.some(entry=>!entry)) return [];
    const sides=entries.map(({entrant,representative})=>({id:entrant.id,kind:entrant.kind,representative,
      athleteIds:entrant.kind==='pair' ? pairs.get(entrant.id)?.athleteIds??[] : [entrant.id]}));
    const event=events.get(row.eventId);
    const edition=editions.get(detail?.editionId ?? event?.id);
    const matchesWon=detail?.outcome?.winnerParticipantId;
    const winner=row.result?.winnerSide ?? (matchesWon && detail?.outcome?.lastOfficialRuling?.side!=null ?
      1-detail.outcome.lastOfficialRuling.side : null);
    return [{id:row.id,eventId:row.eventId,at:row.at,category:row.category,kind:detail?.outcome?.kind??'completed',
      sides,winner:winner===0||winner===1 ? winner : null,final:Boolean(detail?.final),team:Boolean(detail?.team),
      label:edition?.name??event?.name??'正式比赛',level:edition?.level??event?.level??null,
      games:row.result?.games??detail?.outcome?.playedScore?.games??[]}];
  }).sort((a,b)=>compareStamps(a.at,b.at)||byId(a.id,b.id));
  const rulings=state.rankings?.resultRulings??[];
  const titles=(state.rankings?.settlements??[]).flatMap(settlement=>{
    const edition=editions.get(settlement.editionId);
    if (!edition) return [];
    return settlement.events.filter(row=>['champion','runner-up','bronze'].includes(row.kind)).map(row=>({
      id:row.id,editionId:edition.id,entrantId:row.entrantId,athleteIds:row.athleteIds,category:row.category,
      level:edition.level,label:edition.name,at:settlement.at,kind:row.kind,representative:row.representative,
      voidedAt:rulings.find(rule=>rule.projectId===settlement.id && rule.participantId===row.participantId)?.at??null,
    }));
  });
  return {players,pairs,matches,titles,publications:state.rankings?.publications??[],editions};
}

// Position/points already have exact resident samples on closed pages.
// Only the first best publication needs its original player-ID order.
// No retained result cache: a withdrawal, new partner or new publication
// must be reflected immediately, including weeks with simultaneous #1s.
function playerStandings({publications},ids) {
  const firstWeeks=new Set(),latest=publications.at(-1)?.week;
  const ranking=CATEGORIES.flatMap(category=>[...ids].flatMap(entrantId=>{
    let peak,position,numberOneWeeks=0,current=null;
    for(const pub of publications) {
      const row=rankSample(pub,category,entrantId);
      if (!row) continue;
      if (!peak||row.position<position) {peak=pub;position=row.position;}
      if (row.position===1) {numberOneWeeks++;firstWeeks.add(pub.week);}
      if (pub.week===latest) current=row.position;
    }
    if (!peak) return [];
    const row=peak.lists[category].find(entry=>entry.entrantId===entrantId);
    const best={position,week:peak.week,asOfWeek:peak.asOfWeek,sourceId:peak.id,points:row.points,
      athleteIds:row.athleteIds};
    return [{category,entrantId,best,numberOneWeeks,current}];
  }));
  return {ranking,numberOneWeeks:firstWeeks.size};
}

function pairRank(index,category,entrantId) {
  return index.publications.at(-1)?.lists[category].find(row=>row.entrantId===entrantId)?.position??null;
}

function recordsFor(index,athleteId) {
  const athlete=index.players.get(athleteId);
  if (!athlete) return null;
  const ids=new Set([athleteId]);
  const partners=[];
  for (const pair of index.pairs.values()) if (pair.athleteIds.includes(athleteId)) {
    ids.add(pair.id);
    partners.push({pairId:pair.id,category:pair.category,status:pair.status,
      athleteIds:pair.athleteIds.filter(id=>id!==athleteId)});
  }
  const performances=index.matches.flatMap(match=>{
    const side=match.sides.findIndex(entrant=>entrant.athleteIds.includes(athleteId));
    return side<0?[]:[{...match,teamSide:side,won:match.winner===null?null:side===match.winner}];
  });
  const opponentMap=new Map();
  for (const match of performances) {
    const opponent=match.sides[1-match.teamSide];
    const key=`${match.category}:${opponent.id}`;
    const prior=opponentMap.get(key)??{id:opponent.id,category:match.category,athleteIds:opponent.athleteIds,
      wins:0,losses:0,withoutDecision:0,finals:0,important:0,played:0,matches:[]};
    prior.played++;
    if (match.won===true) prior.wins++;
    else if (match.won===false) prior.losses++;
    else prior.withoutDecision++;
    if (match.final) prior.finals++;
    if (major.has(match.level)) prior.important++;
    prior.matches.push({id:match.id,won:match.won,at:match.at,kind:match.kind,games:match.games,label:match.label});
    opponentMap.set(key,prior);
  }
  const opponents=[...opponentMap.values()].map(row=>{
    const last=row.matches.at(-1);
    const decided=row.wins+row.losses;
    return {...row,names:row.athleteIds.map(id=>index.players.get(id)?.name??'历史选手'),
      rank:pairRank(index,row.category,row.id),lastPlayed:last.at,
      winRate:decided?row.wins/decided:null,rival:row.played>=3 && row.wins>0 && row.losses>0 &&
        (row.important>0 || row.finals>0 || row.played>=5)};
  }).sort((a,b)=>Number(b.rival)-Number(a.rival)||b.played-a.played||b.important-a.important||byId(a.id,b.id));
  const {ranking,numberOneWeeks}=playerStandings(index,ids);
  const wins=performances.filter(row=>row.won===true).length;
  const losses=performances.filter(row=>row.won===false).length;
  const honours=index.titles.filter(row=>row.athleteIds.includes(athleteId)).toReversed();
  return {athlete,performances,record:{wins,losses,played:performances.length,winRate:wins+losses?wins/(wins+losses):null},
    opponents,ranking,numberOneWeeks,honours,partners};
}

export function readCareerRecords(state,athleteId) {
  return recordsFor(recordSources(state),athleteId);
}

function annualRecognition(state,index,season) {
  const end=season*WEEKS_PER_SEASON;
  const final=index.publications.find(row=>row.asOfWeek===end);
  if (describeWeek(state.clock.absoluteWeek).season<=season) return null;
  const matches=index.matches.filter(row=>seasonOf(row.at)===season && row.winner!==null);
  const titles=index.titles.filter(row=>seasonOf(row.at)===season && row.kind==='champion' &&
    (!row.voidedAt || row.voidedAt.absoluteWeek>end));
  const sportPerformance=(category)=>{
    const rows=new Map();
    const get=(entrantId,athleteIds)=>{
      if (!rows.has(entrantId)) rows.set(entrantId,{entrantId,athleteIds,wins:0,titleScore:0,sourceIds:[]});
      return rows.get(entrantId);
    };
    for (const match of matches) if (match.category===category) {
      const winner=match.sides[match.winner];
      const record=get(winner.id,winner.athleteIds);
      record.wins++;
      record.sourceIds.push(match.id);
    }
    for (const title of titles) if (title.category===category) {
      const record=get(title.entrantId,title.athleteIds);
      record.titleScore+=levels[title.level]??1;
      record.sourceIds.push(title.id);
    }
    return [...rows.values()].map(row=>{
      const rank=final?.lists[category].find(entry=>entry.entrantId===row.entrantId);
      return {...row,ranking:rank?.position??null,score:row.wins+row.titleScore*3+Math.floor(rank?.points/250||0)};
    }).sort((a,b)=>b.score-a.score||b.wins-a.wins||byId(a.entrantId,b.entrantId));
  };
  const ranked=CATEGORIES.map(category=>({category,rows:sportPerformance(category)}));
  const categories=ranked.flatMap(({category,rows})=>rows.length?[{kind:`best:${category}`,category,...rows[0]}]:[]);
  const newWins=new Map();
  for (const match of matches) for (const id of match.sides[match.winner].athleteIds) {
    const age=Math.floor((match.at.absoluteWeek-index.players.get(id)?.bornAtWeek)/WEEKS_PER_SEASON);
    if (age<22 && seasonOf(index.matches.find(first=>first.sides.some(side=>side.athleteIds.includes(id)))?.at??match.at)===season) {
      const row=newWins.get(id)??{athleteIds:[id],score:0,sourceIds:[]};
      row.score++;
      row.sourceIds.push(match.id);
      newWins.set(id,row);
    }
  }
  const rookie=[...newWins.entries()].sort(([a,x],[b,y])=>y.score-x.score||byId(a,b))[0]?.[1];
  const gains=new Map();
  for (const receipt of state.development.development.receipts) {
    if (describeWeek(receipt.absoluteWeek).season!==season) continue;
    for (const effect of receipt.effects) {
      const points=Object.values(effect.changes).reduce((sum,change)=>sum+Math.round(change.delta*1000),0);
      const row=gains.get(effect.athleteId)??{athleteIds:[effect.athleteId],score:0,sourceIds:[]};
      row.score+=points;
      row.sourceIds.push(receipt.transactionId);
      gains.set(effect.athleteId,row);
    }
  }
  const improved=[...gains.entries()].filter(([,row])=>row.score>0&&row.sourceIds.length>=4)
    .sort(([a,x],[b,y])=>y.score-x.score||byId(a,b))[0]?.[1];
  const organizations=new Map();
  for (const title of titles) if (title.representative?.kind==='club') {
    const id=title.representative.id;
    const row=organizations.get(id)??{clubId:id,score:0,sourceIds:[]};
    row.score+=levels[title.level]??1;
    row.sourceIds.push(title.id);
    organizations.set(id,row);
  }
  const club=[...organizations.values()].sort((a,b)=>b.score-a.score||byId(a.clubId,b.clubId))[0];
  const honorees=[...categories,...(rookie?[{kind:'rookie',...rookie}]:[]),
    ...(improved?[{kind:'improved',...improved}]:[]),...(club?[{kind:'club',...club}]:[])];
  return {season,rules:LEGACY_RULES,publicationId:final?.id??null,
    honorees:honorees.map(row=>({id:`annual:${season}:${row.kind}`,...row})),
    yearEndLeaders:CATEGORIES.flatMap(category=>final?.lists[category].filter(row=>row.position===1).map(row=>
      ({category,athleteIds:row.athleteIds,entrantId:row.entrantId,points:row.points,publicationId:final.id}))??[])};
}

function hallOfFame(index,archives) {
  return archives.flatMap(archive=>{
    const profile=recordsFor(index,archive.athleteId);
    if (!profile) return [];
    const titles=profile.honours.filter(row=>row.kind==='champion'&&!row.voidedAt);
    const reasons=[];
    if (titles.some(row=>major.has(row.level))) reasons.push('重大赛事冠军');
    if (profile.numberOneWeeks>=12) reasons.push('至少 12 周世界第一');
    if (titles.filter(row=>!domestic.has(row.level)&&row.category).length>=6) reasons.push('至少六座国际冠军');
    if (archive.ageYears>=32 && profile.record.wins>=100 && new Set(profile.performances.filter(row=>row.won)
      .map(row=>seasonOf(row.at))).size>=5) reasons.push('长青百胜');
    if (reasons.length<2) return [];
    return [{athleteId:archive.athleteId,name:profile.athlete.name,retiredAtWeek:archive.retiredAtWeek,reasons,
      sourceIds:[...titles.map(row=>row.id),...profile.ranking.map(row=>row.best.sourceId)]}];
  });
}

function recordsByProject(index) {
  return CATEGORIES.map(category=>{
    const bestTitles=new Map(), mostWeeks=new Map(), streaks=new Map();
    for (const row of index.titles) if (row.category===category && row.kind==='champion' &&
        major.has(row.level) && !row.voidedAt) {
      bestTitles.set(row.entrantId,(bestTitles.get(row.entrantId)??0)+1);
    }
    for (const publication of index.publications) for (const row of publication.lists[category]) {
      if (row.position===1) mostWeeks.set(row.entrantId,(mostWeeks.get(row.entrantId)??0)+1);
    }
    for (const match of index.matches) if (match.category===category && !match.team && match.winner!==null) {
      const winner=match.sides[match.winner].id, loser=match.sides[1-match.winner].id;
      const achieved=streaks.get(winner)??{current:0,max:0};
      achieved.current++;
      achieved.max=Math.max(achieved.current,achieved.max);
      streaks.set(winner,achieved);
      if (streaks.has(loser)) streaks.get(loser).current=0;
    }
    const lead=rows=>{
      const max=Math.max(0,...rows.values());
      return max ? {value:max,entrantIds:[...rows].filter(([,value])=>value===max).map(([id])=>id)} : null;
    };
    return {category,majorTitles:lead(bestTitles),numberOneWeeks:lead(mostWeeks),
      streak:lead(new Map([...streaks].map(([id,row])=>[id,row.max])))};
  });
}

export function readLegacyHistory(state,{season}={}) {
  const index=recordSources(state);
  const current=describeWeek(state.clock.absoluteWeek).season;
  const closed=season&&season<current ? season : current-1;
  const archive=[...(state.world?.population??[]).flatMap(row=>row.retired),...(state.program?.legacy?.retired??[])];
  return {rules:LEGACY_RULES,current,selected:closed>0?annualRecognition(state,index,closed):null,
    recentMajorTitles:index.titles.filter(row=>major.has(row.level)&&row.kind==='champion').toReversed(),
    hall:hallOfFame(index,archive),records:recordsByProject(index),retired:archive.toReversed()};
}

export function cleanLegacyCommand(command) {
  if (command.type==='legacy-join') {
    if (!exact(command,['type','profile','ratings']) ||
        !exact(command.profile,['name','sex','hand','adultTargetHeightMm','appearanceSeed','look'])) return null;
    const {profile}=command;
    if (typeof profile.name!=='string' || !profile.name.trim() || profile.name.length>36 ||
        !['male','female'].includes(profile.sex) || !['left','right'].includes(profile.hand) ||
        !isTrialTargetHeight(profile.adultTargetHeightMm) || !isToken(profile.appearanceSeed) ||
        !validFounderLook(profile.look)) return null;
    try {
      const ratings=starterAllocation(command.ratings);
      return ratings.status==='complete' ? {type:command.type,profile:{...profile,name:profile.name.trim()},ratings:ratings.ratings}:null;
    } catch {return null;}
  }
  return exact(command,['type','athleteId']) && command.type==='legacy-retire' &&
    typeof command.athleteId==='string' && /^[\w:/-]{1,175}$/.test(command.athleteId) ? command : null;
}

export function retirementAvailability(state,athleteId) {
  const {program,development}=state;
  const {career}=development;
  const year=state.clock.absoluteWeek;
  const target=career.entities.athletes.find(row=>row.id===athleteId);
  const founder=career.opening.athleteId===athleteId && Boolean(state.world?.policy==='full-game-small-world-v1');
  if (!program?.clubId || program.phase!=='ready' || target?.status!=='active' || !founder &&
      !career.entities.contracts.some(row=>row.clubId===program.clubId && row.role==='athlete' && row.athleteId===athleteId &&
      row.status==='active' && isContractWeek(year,row.startsAtWeek,row.endsAtWeek))) return 'legacy-no-active-contract';
  if (development.activity || state.registration.entries.some(row=>row.absoluteWeek>=year &&
      ['pending','waitlisted','accepted','locked'].includes(row.status) && row.athleteIds.includes(athleteId)) ||
      lockedWorldTeamAthletes(state).has(athleteId) ||
      (state.teamCompetitions??[]).some(row=>row.edition.absoluteWeek>=year && !row.finish && !row.resolution &&
        row.entrants.some(team=>team.athleteIds.includes(athleteId)))) return 'legacy-court-or-week-locked';
  return null;
}

export function successionOpportunity(state) {
  const {program,development:{career},clock}=state;
  if (state.world?.policy!=='full-game-small-world-v1'||program?.phase!=='ready'||!program.clubId) return null;
  const previous=program.legacy?.lineage?.at(-1)?.athleteId??career.opening.athleteId;
  const predecessor=career.entities.athletes.find(row=>row.id===previous);
  const bornAtWeek=predecessor.bornAtWeek+24*WEEKS_PER_SEASON;
  const age=Math.floor((clock.absoluteWeek-bornAtWeek)/WEEKS_PER_SEASON);
  const reason=predecessor.status!=='retired'?'legacy-predecessor-active':age<16?'legacy-under-age':
    state.development.activity?'legacy-court-or-week-locked':availableCash(program)<M7_ECONOMY.fee+M7_ECONOMY.wage?'legacy-signing-cash':null;
  return {predecessor,age,bornAtWeek,reason,fee:M7_ECONOMY.fee,salary:M7_ECONOMY.wage};
}

function addSuccessor(state,request,at) {
  const option=successionOpportunity(state);
  if (!option || option.reason) return {status:'rejected',code:option?.reason??'legacy-unavailable'};
  const {program,development}=state, {profile,ratings}=request.command;
  const career=clubDraft(development.career,{append:['athletes','contracts']});
  const club=career.entities.clubs.find(row=>row.id===program.clubId);
  const athleteId=createEntityId(career.careerId,'athlete',career.nextSerial.athlete++);
  const contractId=createEntityId(career.careerId,'contract',career.nextSerial.contract++);
  const {name,sex,hand,adultTargetHeightMm,appearanceSeed,look}=profile;
  const appearance={seed:appearanceSeed,revision:1};
  career.entities.athletes.push({id:athleteId,name,sex,hand,status:'active',associationId:club.associationId,bornAtWeek:option.bornAtWeek,
    appearance,physique:createPhysique({sex,bornAtWeek:option.bornAtWeek,adultTargetHeightMm},at.absoluteWeek),
    ratings,talent:{...STARTER_PARAMETERS.talent},specialties:[]});
  career.entities.contracts.push({id:contractId,athleteId,clubId:club.id,role:'athlete',status:'active',
    startsAtWeek:at.absoluteWeek,endsAtWeek:at.absoluteWeek+5*WEEKS_PER_SEASON,currency:M7_ECONOMY.currency,salaryMinor:option.salary});
  const tracked={athleteId,condition:createCondition(),development:createDevelopmentState(athleteId,at.absoluteWeek),
    health:createHealth(athleteId,at.absoluteWeek)};
  const population=development.populationChange?.week===at.absoluteWeek ? development.populationChange :
    {week:at.absoluteWeek,retired:[],entered:[]};
  const snapshot={...development,career,development:{...development.development,
    athletes:[...development.development.athletes,tracked].sort((a,b)=>byId(a.athleteId,b.athleteId))},
    ...(development.development.receipts.length?{populationChange:{...population,entered:[...population.entered,athleteId]}}:{})};
  validateDevelopmentSnapshot(snapshot,{verifyTaskReplay:false});
  const finance=cashDraft(program.finance),ledgerId=bookCash(finance,-option.fee,'recruitment',at,contractId);
  const legacy=program.legacy??{rules:LEGACY_RULES,retired:[]};
  const record={athleteId,predecessorId:option.predecessor.id,look,contractId,at};
  return {patch:{development:snapshot,program:{...program,finance,
    legacy:{...legacy,lineage:[...(legacy.lineage??[]),record]}}},proof:{...record,ledgerId}};
}

export function readRetirementArchive(state,athleteId) {
  return state.program?.legacy?.retired.find(row=>row.athleteId===athleteId) ??
    state.world?.population.flatMap(row=>row.retired).find(row=>row.athleteId===athleteId) ?? null;
}

export function applyLegacyCommand(state,request,at) {
  if (request.command.type==='legacy-join') return addSuccessor(state,request,at);
  const {athleteId}=request.command;
  const blocked=retirementAvailability(state,athleteId);
  if (blocked) return {status:'rejected',code:blocked};
  const {program,development}=state;
  const career=clubDraft(development.career);
  const legacy=program.legacy??{rules:LEGACY_RULES,retired:[]};
  const history=readCareerRecords(state,athleteId);
  const settledRows=history.performances.filter(row=>row.winner!==null);
  const {athlete,archive}=prepareRetirement(history.athlete,at.absoluteWeek,'player',{
    ratingHistory:development.development.receipts.flatMap(row=>{
      const effect=row.effects.find(item=>item.athleteId===athleteId);
      return effect ? [{absoluteWeek:row.absoluteWeek,ratings:effect.ratings}] : [];
    }),
    rankingHighs:history.ranking.map(row=>({category:row.category,rank:row.best.position,absoluteWeek:row.best.week,sourceId:row.best.sourceId})),
    honors:history.honours.filter(row=>!row.voidedAt).map(row=>({name:`${row.label} · ${row.kind==='champion'?'冠军':row.kind==='bronze'?'铜牌':'亚军'}`,
      absoluteWeek:row.at.absoluteWeek,sourceId:row.id})),
    record:settledRows.length?{wins:history.record.wins,losses:history.record.losses,sourceIds:settledRows.map(row=>row.id)}:null,
    opponents:history.opponents.filter(row=>row.athleteIds.length===1).map(row=>({athleteId:row.athleteIds[0],wins:row.wins,
      losses:row.losses,sourceIds:row.matches.map(match=>match.id)})),
  });
  career.entities.athletes=career.entities.athletes.map(row=>row.id===athleteId?athlete:row);
  const endedPairs=new Set(career.entities.pairs.filter(row=>row.status==='active' && row.athleteIds.includes(athleteId)).map(row=>row.id));
  career.entities.pairs=career.entities.pairs.map(row=>endedPairs.has(row.id)?{...row,status:'disbanded'}:row);
  const endedTerms=[];
  career.entities.contracts=career.entities.contracts.map(row=>{
    if (row.athleteId!==athleteId || row.role!=='athlete' || row.status!=='active') return row;
    endedTerms.push(row.id);
    return {...row,status:'ended'};
  });
  career.roster=career.roster.filter(row=>row.member.id!==athleteId && !endedPairs.has(row.member.id));
  const next={...development,career,development:{...development.development,
    athletes:development.development.athletes.filter(row=>row.athleteId!==athleteId)}};
  const last=development.development.receipts.at(-1);
  if (last) {
    const previous=development.populationChange?.week===at.absoluteWeek?development.populationChange:{week:at.absoluteWeek,entered:[],retired:[]};
    next.populationChange={...previous,entered:previous.entered.filter(id=>id!==athleteId),
      retired:[...previous.retired,...(last.effects.some(row=>row.athleteId===athleteId)?[athleteId]:[])]};
  }
  validateDevelopmentSnapshot(next,{verifyTaskReplay:false});
  const management=program.operations?.management;
  const operations=management?{...program.operations,management:{...management,deals:management.deals.map(row=>
    row.status==='active' && (row.members.includes(athleteId) || endedPairs.has(row.subjectId)) ?
      {...row,status:'ended',endedAt:at} : row)}}:program.operations;
  return {patch:{development:next,program:{...program,operations,legacy:{...legacy,retired:[...legacy.retired,archive]}}},
    proof:{rules:LEGACY_RULES,athleteId,archivedAt:at,endedTerms,endedPairs:[...endedPairs]}};
}
