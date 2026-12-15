import { CATEGORIES } from '../core/identity.js';
import { exact } from '../core/transaction-data.js';
import { describeWeek, isContractWeek, WEEKS_PER_SEASON } from '../core/time.js';

export const REWARDS_RULES = 'full-game-rewards-v1';
const championTickets = Object.freeze({
  local:1, regional:2, national:3, 'future-series':1, 'international-series':1, 'international-challenge':2,
  'super-100':2, 'super-300':3, 'super-500':4, 'super-750':5, 'super-1000':6, continental:6,
  'world-tour-finals':8, 'world-championships':10, olympics:15, 'club-team':3,
});
const majors = new Set(['super-500','super-750','super-1000','continental','world-tour-finals','world-championships','olympics']);
const rankedChallenges = new Set(Object.keys(championTickets).filter(level =>
  !['local','regional','national','club-team'].includes(level)));
const winsLadder = [[10,1],[50,2],[100,0],[250,5],[500,8],[1000,10],[2500,15],[5000,20]];
const titlesLadder = [[1,0],[5,2],[10,3],[25,5],[50,8],[100,12]];
const recruitLadder = [[10,2],[50,4],[100,6],[250,8],[500,12]];
const seasonsLadder = [[1,0],[3,2],[5,3],[10,5],[20,8],[30,10],[50,15],[100,20]];
export const SEASON_SWEEP_TICKETS = 5;
export const SEASON_CLOSE_TICKETS = 5;

export function nextClubMilestones(rewards) {
  const {lifetime}=rewards;
  return [
    ['胜场',lifetime.wins,winsLadder],['冠军',lifetime.titles,titlesLadder],
    ['新秀签约',lifetime.signings,recruitLadder],['完成赛季',lifetime.closedSeasons,seasonsLadder],
  ].flatMap(([label,progress,ladder])=>{
    const next=ladder.find(([target])=>target>progress);
    return next ? [{label,progress,target:next[0],tickets:next[1]}] : [];
  });
}

const lineupCommands = new Set(['club-single','club-replace-single','club-pair','club-unpair','r-sign']);
const reject = code => ({status:'rejected',code});

function managed(career, clubId, week, receipts, order=Infinity) {
  const separated=new Set();
  for (const receipt of receipts) {
    if (!['club-management-release','legacy-retire'].includes(receipt.command.type)) continue;
    const {absoluteWeek,order:receiptOrder}=receipt.at;
    if (absoluteWeek<week || (absoluteWeek===week && receiptOrder<=order)) separated.add(receipt.proof.athleteId);
  }
  return new Set([career.opening.athleteId, ...career.entities.contracts.filter(row => row.clubId===clubId &&
    row.role==='athlete' && row.status!=='voided' && isContractWeek(week,row.startsAtWeek,row.endsAtWeek))
    .map(row => row.athleteId)].filter(id=>!separated.has(id)));
}

function isOwned(event, clubId, members) {
  if (event.representative?.kind==='club') return event.representative.id===clubId;
  return event.athleteIds?.some(id=>members.has(id)) ?? false;
}

function calendar(state, editionId) {
  return state.registration.editions.find(row=>row.id===editionId) ??
    state.teamCompetitions?.find(row=>row.edition.id===editionId)?.edition ??
    state.teamEditions?.find(row=>row.id===editionId);
}

function makeSeason({career, clubId, week, ranked, settledSeasons, receipts}) {
  const {season, weekOfSeason}=describeWeek(week);
  const remaining=WEEKS_PER_SEASON-weekOfSeason+1;
  const members=managed(career,clubId,week,receipts).size;
  const scale=target=>Math.max(1,Math.ceil(target*remaining/WEEKS_PER_SEASON));
  const row=(key,label,tier,target,tickets)=>({key,label,tier,target,tickets,progress:0,completedAt:null});
  return {season,openedWeek:week,trainedWeeks:0,growth:{},entries:0,wins:0,champions:0,international:0,
    goals:[
      row('entries','完成正式个人项目','基础',scale(members>=4?10:4),2),
      row('trainedWeeks','完成有训练安排的周次','基础',scale(members>=4?30:18),2),
      row('wins','取得正式比赛胜场','进阶',scale(ranked?12:4),4),
      row('growth','球员累计能力成长','进阶',scale(members>=4?10:5),4),
      row('champions','取得正式赛事冠军','挑战',scale(settledSeasons>=3?3:1),6),
      row('international','完成国际赛事项目','挑战',scale(ranked?4:1),6),
    ]};
}

export function cleanRewardsCommand(command) {
  return exact(command,['type']) && command.type==='reward-enable' ? command : null;
}

export function enableRewards(state,request,at) {
  const {program,development:{career}}=state;
  if (program?.rewards) return reject('rewards-already-enabled');
  if (!program?.clubId || !program.recruitment?.version) return reject('rewards-await-club');
  const rewards={rules:REWARDS_RULES,startedAt:at,sourceId:request.transactionId,operatingWeeks:0,
    lifetime:{wins:0,titles:0,signings:program.signatures.length,closedSeasons:0,athleteWins:{},rankedAthletes:{top10:[],first:[]}},
    season:makeSeason({career,clubId:program.clubId,week:at.absoluteWeek,ranked:false,settledSeasons:0,receipts:state.receipts}),
    previousSeasons:[],ledger:[]};
  return {patch:{program:{...program,rewards}},proof:{rules:REWARDS_RULES,season:rewards.season.season}};
}

function seasonProgress(rewards, at, credit) {
  const {season}=rewards;
  const growth=Math.floor(Object.values(season.growth).reduce((sum,n)=>sum+n,0)/1000);
  for (const goal of season.goals) {
    goal.progress=goal.key==='growth' ? growth : season[goal.key];
    if (goal.progress>=goal.target && !goal.completedAt) {
      goal.completedAt=at;
      credit(`season:${season.season}:challenge:${goal.key}`,goal.label,goal.tickets,'challenge');
    }
  }
  if (season.goals.every(row=>row.completedAt)) {
    credit(`season:${season.season}:full`,'赛季六项挑战全达成',SEASON_SWEEP_TICKETS,'challenge');
  }
}

function standings(rewards, publication, career, clubId, receipts, credit) {
  if (publication.asOfWeek<1) return;
  const members=managed(career,clubId,publication.asOfWeek,receipts);
  for (const event of publication.events) {
    if (event.origin!=='live' || event.kind!=='career-rank-high' || !isOwned(event,clubId,members)) continue;
    for (const [rank,tickets] of [[100,3],[50,3],[10,5],[3,5],[1,10]]) {
      if (event.position<=rank && (event.previousBest===null || event.previousBest>rank)) {
        credit(`rank:${rank}`,rank===1?'首次世界第一':`首次世界前 ${rank}`,tickets,'achievement',event.id);
      }
    }
    for (const [metric,position] of [['top10',10],['first',1]]) {
      if (event.position>position) continue;
      const keys=rewards.lifetime.rankedAthletes[metric];
      for (const id of event.athleteIds) if (members.has(id) && !keys.includes(id)) keys.push(id);
      for (const [target,tickets] of [[3,2],[5,4],[10,6]]) {
        if (keys.length>=target) credit(`athletes:${metric}:${target}`,
          `培养 ${target} 名${position===1?'世界第一':'世界前十'}球员`,tickets,'achievement',event.id);
      }
    }
  }
}

function results(rewards, settlement, state, career, clubId, credit) {
  const edition=calendar(state,settlement.editionId);
  if (!edition) return;
  const {level}=edition;
  const members=managed(career,clubId,settlement.at.absoluteWeek,state.receipts,settlement.at.order);
  const entries=new Set(), won=new Set();
  for (const event of settlement.events) {
    if (event.origin!=='live' || !isOwned(event,clubId,members)) continue;
    if (event.kind==='valid-event-result' && settlement.results.some(row=>row.participantId===event.participantId &&
        row.matchEvidence.some(match=>match.playedScore))) entries.add(event.entrantId);
    if (event.kind==='recorded-win' && !won.has(event.taskId)) {
      won.add(event.taskId);
      for (const id of event.athleteIds.filter(id=>members.has(id))) {
        const total=(rewards.lifetime.athleteWins[id] ?? 0)+1;
        rewards.lifetime.athleteWins[id]=total;
        if (total>=100) credit('first-athlete-100-wins','首次培养百胜球员',3,'achievement',event.id);
      }
    }
    if (event.kind!=='champion' && event.kind!=='runner-up') continue;
    const team=settlement.kind==='team';
    if (team && (level!=='club-team' || event.representative?.id!==clubId)) continue;
    const row=settlement.results?.find(item=>item.participantId===event.participantId);
    const fairTitle=team ? settlement.matches.some(match=>['completed','retirement-in-match'].includes(match.outcomeKind) &&
      match.tieKind!=='result-voided' && match.participants.some(side=>side.athleteIds.some(id=>event.athleteIds.includes(id)))) :
      Boolean(row?.validSportingResult && (event.kind==='champion' ? row.winTaskIds.length : row.matchEvidence.some(match=>match.playedScore)));
    if (!fairTitle) continue;
    if (event.kind==='champion') {
      const amount=championTickets[level] ?? 0;
      rewards.season.champions++;
      rewards.lifetime.titles++;
      credit(`trophy:${settlement.id}:${event.entrantId}`,`${edition.name}${event.category?' · '+event.category:''}冠军`,
        amount,'tournament',event.id,{category:event.category,athleteIds:event.athleteIds,editionId:edition.id,level});
      if (level==='world-championships') credit('world-champion','首次世界冠军',10,'achievement',event.id);
      if (level==='olympics') credit('olympic-champion','首次奥运金牌',15,'achievement',event.id);
    } else if (majors.has(level)) {
      credit(`runner-up:${settlement.id}:${event.entrantId}`,`${edition.name}亚军`,2,'tournament',event.id,
        {category:event.category,athleteIds:event.athleteIds,editionId:edition.id,level});
    }
  }
  for (const row of settlement.results ?? []) {
    if (row.placement>2 && row.placement<=4 && majors.has(level) && row.winTaskIds.length &&
        (!row.title||row.title==='bronze') && isOwned(row,clubId,members)) {
      credit(`semifinal:${settlement.id}:${row.entrantId}`,`${edition.name}${row.title==='bronze'?'铜牌':'四强'}`,1,'tournament',settlement.transactionId);
    }
  }
  // A club's six entries in one project are a single participation, not six challenges.
  if (entries.size) {
    rewards.season.entries++;
    if (rankedChallenges.has(level)) rewards.season.international++;
  }
  rewards.season.wins+=won.size;
  rewards.lifetime.wins+=won.size;
}

function closeOperatingWeek(rewards,state,next,career,clubId,at,credit) {
  const week=at.absoluteWeek;
  const effects=next.patch.development?.development.receipts.at(-1)?.absoluteWeek===week
    ? next.patch.development.development.receipts.at(-1).effects : [];
  const members=managed(state.development.career,clubId,week,state.receipts);
  const clubEffects=effects.filter(row=>members.has(row.athleteId));
  if (clubEffects.some(row=>row.plan?.intensity && row.plan.intensity!=='rest')) rewards.season.trainedWeeks++;
  for (const row of clubEffects) {
    const delta=Object.values(row.changes ?? {}).reduce((sum,change)=>sum+Math.round((change.delta ?? 0)*1000),0);
    if (delta) rewards.season.growth[row.athleteId]=(rewards.season.growth[row.athleteId] ?? 0)+delta;
  }
  rewards.operatingWeeks++;
  if (rewards.operatingWeeks%4===0) credit(`week:${week}:operating`,'四周俱乐部经营奖励',1,'recurring');
  const date=describeWeek(week);
  seasonProgress(rewards,at,credit);
  if (date.weekOfSeason!==WEEKS_PER_SEASON) return;
  rewards.lifetime.closedSeasons++;
  credit(`season:${date.season}:close`,`第 ${date.season} 赛季结束奖励`,SEASON_CLOSE_TICKETS,'recurring');
  rewards.previousSeasons.push({...rewards.season,closedAt:at});
  rewards.season=makeSeason({career,clubId,week:week+1,ranked:rewards.lifetime.rankedAthletes.top10.length>0,
    settledSeasons:rewards.lifetime.closedSeasons,receipts:state.receipts});
}

export function settleRewards(state,next,request,at) {
  const prior=state.program?.rewards;
  if (prior?.rules!==REWARDS_RULES || next.status==='rejected') return next;
  const {type,action}=request.command;
  if (!['advance-week','ranking'].includes(type) && !lineupCommands.has(type) ||
    type==='ranking' && !['settle-project','settle-team','publish'].includes(action.kind)) return next;
  const program=next.patch.program ?? state.program;
  const {career}=(next.patch.development ?? state.development);
  const clubId=program.clubId;
  // Only the current season and lifetime counters are edited in place.
  const rewards={...prior,lifetime:structuredClone(prior.lifetime),season:structuredClone(prior.season),
    previousSeasons:prior.previousSeasons.slice(),ledger:prior.ledger.slice()};
  const awarded=[];
  const known=new Set(prior.ledger.map(row=>row.id));
  const credit=(id,label,tickets,kind,sourceId=request.transactionId,details={})=>{
    if (known.has(id)) return;
    known.add(id);
    awarded.push({id,label,tickets,kind,at,sourceId,...details});
  };
  const ladder=(rows,value,key,label)=> {
    for (const [goal,amount] of rows) if (value>=goal) credit(`${key}:${goal}`,label(goal),amount,'achievement');
  };

  if (type==='advance-week') closeOperatingWeek(rewards,state,next,career,clubId,at,credit);
  if (type==='r-sign') {
    rewards.lifetime.signings++;
    if (!state.program.signatures.length) credit('first-signing','首次成功签约',1,'achievement');
  }
  if (lineupCommands.has(type)) {
    if (CATEGORIES.every(category=>career.roster.some(row=>row.clubId===clubId && row.category===category))) {
      credit('five-projects','首次集齐五项阵容',5,'achievement');
    }
  }
  if (type==='ranking' && action.kind==='publish') standings(rewards,next.patch.rankings.publications.at(-1),career,clubId,state.receipts,credit);
  if (type==='ranking' && action.kind!=='publish') results(rewards,next.patch.rankings.settlements.at(-1),{...state,...next.patch},career,clubId,credit);
  if (type!=='advance-week') seasonProgress(rewards,at,credit);

  ladder(winsLadder,rewards.lifetime.wins,'wins',count=>`俱乐部累计 ${count} 场正式胜利`);
  ladder(titlesLadder,rewards.lifetime.titles,'titles',count=>`俱乐部累计 ${count} 个赛事冠军`);
  ladder(recruitLadder,rewards.lifetime.signings,'signings',count=>`累计签约 ${count} 名新秀`);
  ladder(seasonsLadder,rewards.lifetime.closedSeasons,'seasons',count=>`完成 ${count} 个经营赛季`);
  if (!awarded.length && rewards.operatingWeeks===prior.operatingWeeks &&
      JSON.stringify(rewards.season)===JSON.stringify(prior.season) &&
      JSON.stringify(rewards.lifetime)===JSON.stringify(prior.lifetime)) return next;
  const total=awarded.reduce((sum,row)=>sum+row.tickets,0);
  rewards.ledger.push(...awarded);
  return {...next,patch:{...next.patch,program:{...program,rewards,
    recruitment:total ? {...program.recruitment,balance:program.recruitment.balance+total} : program.recruitment}},
    proof:{...next.proof,...(awarded.length ? {rewards:awarded} : {})}};
}

export function readRewardDashboard(state) {
  const rewards=state.program?.rewards;
  if (rewards?.rules!==REWARDS_RULES) return null;
  return {
    nextRewardIn:4-rewards.operatingWeeks%4,
    balance:state.program.recruitment.balance,
    season:structuredClone(rewards.season),
    previousSeasons:structuredClone(rewards.previousSeasons),
    lifetime:structuredClone(rewards.lifetime),
    recent:structuredClone(rewards.ledger.slice(-12).reverse()),
    achievements:structuredClone(rewards.ledger.filter(row=>row.kind==='achievement').reverse()),
    honours:clubHonours(state),
  };
}

// This screen asks the same chronological question for hundreds of
// settlements. Build a per-read index, never shared across mutable branches.
function historicalMembership(career,clubId,receipts){
  const exits=new Map(),contracts=new Map();
  for(const {command,at,proof} of receipts){
    if(command.type!=='club-management-release'&&command.type!=='legacy-retire')continue;
    const prior=exits.get(proof.athleteId);
    if(!prior||at.absoluteWeek<prior.absoluteWeek||(at.absoluteWeek===prior.absoluteWeek&&at.order<prior.order))
      exits.set(proof.athleteId,at);
  }
  for(const row of career.entities.contracts){
    if(row.clubId!==clubId||row.role!=='athlete'||row.status==='voided')continue;
    if(!contracts.has(row.athleteId))contracts.set(row.athleteId,[]);
    contracts.get(row.athleteId).push(row);
  }
  return (week,order=Infinity)=>({has(id){
    const exit=exits.get(id);
    if(exit&&(exit.absoluteWeek<week||exit.absoluteWeek===week&&exit.order<=order))return false;
    return id===career.opening.athleteId||Boolean(contracts.get(id)?.some(
      row=>isContractWeek(week,row.startsAtWeek,row.endsAtWeek)));
  }});
}

export function clubHonours(state) {
  const {program,development:{career}}=state;
  if(!state.rankings?.settlements?.length&&!state.rankings?.publications?.length)return [];
  const membersAt=historicalMembership(career,program.clubId,state.receipts);
  const titles=(state.rankings?.settlements ?? []).flatMap(settlement=>{
    const edition=calendar(state,settlement.editionId);
    if (!edition) return [];
    const members=membersAt(settlement.at.absoluteWeek,settlement.at.order);
    return settlement.events.filter(event=>['champion','runner-up','bronze'].includes(event.kind) &&
      isOwned(event,program.clubId,members)).map(event=>({
      id:event.id,at:event.at,label:edition.name,level:edition.level,category:event.category,
      athleteIds:event.athleteIds,title:event.kind,voided:state.rankings.resultRulings.some(rule=>
        rule.projectId===settlement.id && rule.participantId===event.participantId),
    }));
  });
  const firsts=(state.rankings?.publications ?? []).flatMap(publication=>publication.asOfWeek<1?[]:publication.events
    .filter(event=>event.kind==='career-rank-high' && event.position===1 &&
      isOwned(event,program.clubId,membersAt(publication.asOfWeek)))
    .map(event=>({id:event.id,at:event.at,label:'世界排名登顶',category:event.category,athleteIds:event.athleteIds,title:'world-first',
      voided:false})));
  return [...titles,...firsts].sort((a,b)=>b.at.absoluteWeek-a.at.absoluteWeek || b.at.order-a.at.order);
}
