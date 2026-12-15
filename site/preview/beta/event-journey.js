import { summarizeRatings } from '../../src/core/attributes.js';
import { livingScope } from '../../src/world/living-roster.js';
import { historicNames,openingSeason } from '../../src/world/living-history.js';
import { openingCircuit } from '../../src/world/mature-history.js';
import { roundLabel,teamName } from '../../src/athletics-preview/career-view.js';
import { personalPrizeHistory } from '../../src/athletics-preview/management.js';
import { clubPoolFixture,fieldCount,poolBoard,poolLetter } from './circuit-stage.js';
import { html,labels } from './ui-parts.js';

const games=rows=>rows?.map(g=>g.join(':')).join('  ·  ')||'';
const title=e=>e.title?(e.season===10?'上一季':(11-e.season)+' 季前')+' · 第'+e.localWeek+'周 · '+e.title:((e.season===10?'上一季':(11-e.season)+' 季前')+' · '+['未来系列赛','国际挑战赛','超级 300 邀请赛'][e.stop]);
const names=state=>{
  const byId=new Map(state.development.career.entities.athletes.map(a=>[a.id,a.name]));
  if(livingScope(state.world?.circuit))for(const p of historicNames(state))if(!byId.has(p.id))byId.set(p.id,p.name+'（退役）');
  return p=>html(p.athleteIds.map(id=>byId.get(id)||'已退役球员').join(' / '));
};
function seasonRows(state,events,category){
  const name=names(state);
  return events.filter(e=>e.category===category).toReversed().map(e=>'<details><summary><small>'+title(e)+'</small><strong>冠军 · '+name(e.champion)+'</strong></summary>'+
      '<ol class="fact">'+e.matches.map(m=>'<li><small>'+({16:'十六强',8:'八强',4:'半决赛',2:'决赛'}[m.size])+'</small> '+
        [m.a,m.b].map(side=>side===m.winner?'<b>'+name(side)+'</b>':name(side)).join(' 对 ')+
        '<p>'+games(m.games)+'</p></li>').join('')+'</ol></details>').join('');
}
// No hidden DOM for hundreds of past matches. Expand only the selected
// season, release its markup on collapse, and keep the list keyboard-native.
export function seasonDetail(state,category,season){
  return seasonRows(state,openingSeason(state,season),category);
}
export function circuitHistory(state,category) {
  const key=state.world?.circuit;
  if(!key)return '';
  const head='<details class="card rv-years"><summary>'+labels[category]+' · 开局前十季';
  if(livingScope(key))return head+' · 70 站</summary><p class="muted">每季 7 站，仅最近 52 周的有效成绩参与世界排名。</p>'+
    Array.from({length:10},(_,i)=>'<details data-past-season="'+(10-i)+'" data-past-category="'+category+'"><summary>'+
      (i===0?'上一季':(i+1)+' 季前')+' · 查冠军、签表与比分</summary><div></div></details>').join('')+'</details>';
  return head+'邀请赛</summary><p class="muted">每季举办一站，最近一季增至三站。仅最近 52 周的有效成绩参与世界排名。</p>'+
    seasonRows(state,openingCircuit(state).events,category)+'</details>';
}
export function archiveAthlete(state,id){
  if(livingScope(state.world?.circuit)&&!historicNames(state).some(p=>p.id===id))return '';
  const archive=openingCircuit(state);
  if(!archive)return '';
  const name=names(state),rows=[];
  let titles=0,wins=0,played=0;
  for(const e of archive.events.toReversed()){
    const entrant=e.entries.find(person=>person.athleteIds.includes(id));
    if(!entrant)continue;
    if(entrant===e.champion)titles++;
    const matches=e.matches.filter(m=>m.a===entrant||m.b===entrant);
    played+=matches.length;
    wins+=matches.filter(m=>m.winner===entrant).length;
    rows.push('<details><summary>'+labels[e.category]+' · '+title(e)+' · '+({1:'冠军',2:'亚军',3:'四强',5:'八强',9:'十六强'}[entrant.place])+(e.title?' · '+entrant.points+' 分':'')+'</summary>'+
      '<p>'+name(entrant)+'</p>'+matches.map(m=>'<p>'+ (m.winner===entrant?'胜':'负')+' '+name(m.a===entrant?m.b:m.a)+' · '+
        games(m.a===entrant?m.games:m.games.map(g=>[g[1],g[0]]))+'</p>').join('')+'</details>');
  }
  return rows.length?'<details class="card rv-years"><summary>开局前'+(archive.people?'巡回赛':'邀请赛')+' · '+titles+' 冠 · '+wins+' 胜 '+(played-wins)+' 负</summary>'+
      rows.join('')+'</details>':'';
}
export function personalPodium(state,project,path){
  if(!state.program?.operations)return '';
  const prizes=path.participant.athleteIds.flatMap(id=>personalPrizeHistory(state,id)).filter(row=>row.resultId===project.id);
  return prizes.length?' · 球员奖金 '+(prizes.length>1?'每人 ':'')+prizes[0].amount.toLocaleString('zh-CN')+' TST':'';
}
function h2h(state,category,own,other,exclude){
  const previous=[];
  if(!own||!other)return '';
  for(const e of openingCircuit(state)?.events??[])if(e.category===category)for(const m of e.matches) {
    if([m.a,m.b].some(x=>x.entrantId===own)&&[m.a,m.b].some(x=>x.entrantId===other))
      previous.push({won:m.winner.entrantId===own});
  }
  for(const row of state.rankings.settlements){
    if(row.id===exclude||row.category!==category||row.kind!=='individual')continue;
    const mine=row.results.find(p=>p.entrantId===own),op=row.results.find(p=>p.entrantId===other);
    if(!mine||!op)continue;
    for(const match of mine.matchEvidence)if(match.opponentId===op.participantId&&match.playedScore&&match.winnerId)
      previous.push({won:match.winnerId===mine.participantId});
  }
  const wins=previous.filter(m=>m.won).length;
  return previous.length?'交手 '+wins+' 胜 '+(previous.length-wins)+' 负':'暂无交手记录';
}
function scout(state,project,path,own,ranking){
  const player=id=>state.development.career.entities.athletes.find(a=>a.id===id);
  const id=path.participant.entrant.id;
  const rank=ranking?.find(r=>r.entrantId===id);
  const stats=path.participant.athleteIds.map(player).filter(Boolean);
  const score=stats.map(a=>summarizeRatings(a.ratings)??'—').join(' / ');
  const results=h2h(state,project.category,own,id,project.id);
  return '<li><strong>'+html(stats.map(a=>a.name).join(' / '))+'</strong> · '+(rank?'世界 #'+rank.position:'未排名')+
    '<p>综合 '+score+(own?' · '+results:'')+'</p></li>';
}
function journeyData(state,project,info) {
  const draw=state.draws.find(row=>row.plan.id===info.result.id);
  const seeds=new Map((draw?.plan.seeds??[]).map(s=>[s.participantId,s.number]));
  const mine=new Set(info.mine.map(r=>r.path.participant.id));
  const ownId=info.mine[0]?.path.participant.entrant.id;
  const ranking=state.rankings.publications.findLast(r=>r.week<=info.result.absoluteWeek)?.lists[project.category];
  return {seeds,mine,ranking,ownId};
}
function resolveFeed(source,slots) {
  if(source.kind==='entrant')return [source.id];
  if(source.kind==='group-rank')return slots.get(source.groupKey+':'+source.rank)??[];
  if(!['winner','qualifier','loser'].includes(source.kind))return [];
  const from=slots.get(source.key);
  if(!from)return [];
  if(from.decided&&source.kind==='loser')return from.outcome?.kind==='completed'&&from.winner?
    from.participantIds.filter(id=>id&&id!==from.winner):[];
  if(from.decided)return from.winner?[from.winner]:[];
  return from.inputs.flatMap(s=>resolveFeed(s,slots));
}
export function routeGuide(state,project,info,pending){
  if(!info.result||!info.mine.length||info.result.status==='complete')return '';
  const {seeds,mine,ranking,ownId}=journeyData(state,project,info);
  const slots=new Map(info.matches.map(m=>[m.key,m]));
  for(const table of info.result.groupConfirmation?.tables??[])for(const row of table.rows)
    if(row.position)slots.set(table.groupKey+':'+row.position,[row.participantId]);
  const path=info.mine[0].path;
  const pool=clubPoolFixture(info,pending);
  const inRound=pool?.slot??info.matches.find(m=>!m.decided&&m.inputs.some(s=>resolveFeed(s,slots).some(id=>mine.has(id))));
  const feed=(m,key)=>m?.inputs.find(s=>key?s.key!==key:!resolveFeed(s,slots).some(id=>mine.has(id)));
  const sibling=feed(inRound),rivals=sibling?resolveFeed(sibling,slots):[];
  const after=info.matches.find(m=>m.inputs.some(s=>s.key===inRound?.key&&['winner','qualifier'].includes(s.kind)));
  const nextFeed=feed(after,inRound?.key);
  const possible=nextFeed?resolveFeed(nextFeed,slots):[];
  const byes=info.matches.filter(m=>m.inputs.some(i=>i.kind==='bye')&&m.participantIds.some(id=>mine.has(id)));
  const following=info.mine[0].matches.filter(m=>m.slot.decided).map(m=>m.slot.groupKey ? poolLetter(m.slot.groupKey)+' 组'+(!m.slot.winner?'无胜方':mine.has(m.slot.winner)?'胜':'负') :
    m.slot.key==='medals-bronze'?info.mine[0].placement:
    m.round+(mine.has(m.slot.winner)?'晋级':m.slot.stageKey==='medals'&&m.slot.round===1&&
      info.matches.some(s=>s.key==='medals-bronze'&&s.participantIds.some(id=>mine.has(id)))?'转入铜牌赛':'止步')).join(' → ');
  const status=path.eliminated?(info.mine[0].matches.at(-1)?.slot.key==='medals-bronze'?
    info.mine[0].placement:'我方已淘汰'):inRound?roundLabel(info.result,inRound.stageKey,inRound.round)+' · '+(pending?.participantIds.some(id=>mine.has(id))?'我方出赛':'等待对手'):'等待赛果';
  const summary=pool ? pool.progress+(pool.waiting?' · 我方下场对 '+rivals.map(info.name).join(' / '):' · 我方出赛') : status;
  const jump=ids=>ids.filter(id=>info.paths.has(id)).map(id=>scout(state,project,info.paths.get(id),ownId,ranking)).join('');
  return '<div class="rv-route"><p><b>'+html(summary)+'</b> · '+fieldCount(project.category,info.paths.size)+'参赛'+
    (seeds.has(path.participant.id)?' · '+seeds.get(path.participant.id)+' 号种子':'')+(byes.length?' · 轮空晋级':'')+'</p>'+
    (following?'<small>'+html(following)+'</small>':'')+
    (rivals.length||possible.length?'<details><summary>对手分析'+(possible.length?' · 下轮可能遇到 '+html(possible.map(info.name).join(' 或 ')):'')+'</summary>'+
    (rivals.length?'<b>本轮</b><ul class="fact">'+jump(rivals)+'</ul>':'')+
    (possible.length?'<b>晋级后</b><ul class="fact">'+jump(possible)+'</ul>':'')+'</details>':'')+'</div>';
}

const srcName=(input,numbers)=>input.kind==='loser'?'第 '+(numbers.get(input.key)??'—')+' 场负方':
  input.kind==='qualifier'?'资格赛第 '+(numbers.get(input.key)??'—')+' 场胜方':input.kind==='winner'?'第 '+(numbers.get(input.key)??'—')+' 场胜方':input.kind==='bye'?'轮空':input.kind==='vacancy'?'空缺':input.kind==='group-rank'?poolLetter(input.groupKey)+' 组第 '+input.rank+' 名':'待定';
const outcomeTitle=s=>({'retirement-in-match':'伤退','withdrawal-before-start':'赛前退出',bye:'轮空','structural-advance':'轮空晋级','vacancy-advance':'空缺晋级',vacant:'空缺',walkover:'对手退赛','cancelled':'取消','no-show':'缺席','other-interruption':'裁决','not-held':'未举行'})[s]||'';
function bracket(stages,renderSlot){
  const numbers=new Map(stages.flatMap(s=>s.rounds.flatMap(r=>r.slots)).map((m,i)=>[m.key,i+1]));
  return stages.map(stage=>'<div class="rv-bracket" tabindex="0" aria-label="可横向滚动的完整签表">'+stage.rounds.map(round=>
    '<section><h4>'+html(roundLabel({stages},stage.key,round.number))+' · '+round.slots.length+' 场</h4>'+
      round.slots.map(slot=>'<div class="rv-tie">'+renderSlot(slot,numbers)+'</div>').join('')+'</section>').join('')+'</div>').join('');
}
export function knockoutBoard(state,project,info) {
  const {seeds,mine,ranking,ownId}=journeyData(state,project,info);
  const slots=bracket(info.result.stages,(slot,numbers)=>{
    const score=slot.outcome?.playedScore?.games;
    const winner=slot.winner;
    const note=outcomeTitle(slot.outcome?.kind??slot.status);
    const text=note||(slot.decided?'已结束':slot.status==='live'?'比赛中':slot.status==='ready'?'待比赛':'待晋级');
    return '<div class="rv-court'+(slot.participantIds.some(id=>mine.has(id))?' rv-home':'')+'"><small>第 '+numbers.get(slot.key)+' 场 · '+text+'</small>'+
      slot.participantIds.map((id,i)=>'<div'+(id&&id===winner?' class="rv-won"':'')+'><span>'+
      (seeds.has(id)?'<i title="种子">['+seeds.get(id)+']</i> ':'')+
      (id?html(info.name(id)):html(srcName(slot.inputs[i],numbers)))+(mine.has(id)?' · 我方':'')+'</span><strong>'+
      (score?score.map(g=>g[i]).join(' '):id&&id===winner?'胜':'')+'</strong></div>').join('')+'</div>';
  });
  const results=new Map((info.settlement?.results??[]).map(r=>[r.participantId,r]));
  const credits=new Map((info.settlement?.credits??[]).map(r=>[r.entrantId,r.points]));
  const players=Array.from(info.paths.entries()).sort(([a],[b])=>(results.get(a)?.placement??999)-(results.get(b)?.placement??999)).map(([id,path])=>{
    const row=results.get(id);
    const points=row&&credits.get(row.entrantId);
    const place=info.result.stages.at(-1).key==='medals'&&row?.placement>0&&row.placement<=4?
      ({champion:'金牌','runner-up':'银牌',bronze:'铜牌'}[row.title]??'第四名'):
      row?.title==='champion'?'冠军':row?.title==='runner-up'?'亚军':row?.placement?'并列第 '+row.placement+' 名':'';
    return '<li>'+(seeds.has(id)?'<small>'+seeds.get(id)+' 号种子</small> ':'')+
      scout(state,project,path,mine.has(id)?null:ownId,ranking).replace(/^<li>|<\/li>$/g,'')+
      (row?'<p><b>'+place+'</b>'+(points!=null?' · '+points+' 分':'')+personalPodium(state,project,path)+'</p>':'')+'</li>';
  });
  return poolBoard(info,mine,project.category)+'<p class="muted">'+fieldCount(project.category,info.paths.size)+'参赛 · 方括号为种子 · 横滑看晋级路线</p>'+slots+
   '<details class="rv-years"><summary>'+(results.size?'完整名次与奖励':'全部参赛名单与实力')+' · '+players.length+'</summary><ul class="fact">'+players.join('')+'</ul></details>';
}
export function teamBoard(trial,team) {
  if(!team?.stages?.length)return '';
  const name=id=>teamName(trial,team.entrants.find(row=>row.id===id)?.representative);
  const mine=trial.state.world?.teamEntries?.find(row=>row.editionId===team.edition.id)?.id;
  const board=bracket(team.stages,(slot,numbers)=>{
    const outcome=slot.outcome;
    const text=outcomeTitle(outcome?.kind)||(outcome?'已结束':slot.status==='pending'?'待晋级':slot.tie?.lockedAt?'已定阵':'待定阵');
    return '<div class="rv-court'+(mine&&slot.participantIds.includes(mine)?' rv-home':'')+'"><small>第 '+numbers.get(slot.key)+' 场 · '+text+'</small>'+
      slot.participantIds.map((id,i)=>'<div'+(id&&id===outcome?.winner?' class="rv-won"':'')+'><span>'+
      (id?html(name(id)):html(srcName(slot.inputs[i],numbers)))+(id&&id===mine?' · 我方':'')+'</span><strong>'+
      (outcome?.reason==='withdrawal'?(id&&id===outcome.winner?'胜':'退赛'):(outcome?.wins?.[i]??''))+'</strong></div>').join('')+'</div>';
  });
  const results=Object.values(team.ties??{}).filter(t=>t.outcome?.wins).map(t=>'<details><summary>'+html(t.teamIds.map(name).join(' 对 '))+' · '+(t.outcome.reason==='withdrawal'?outcomeTitle(t.outcome.kind):t.outcome.wins.join(':'))+'</summary>'+
    t.children.map(m=>'<p>'+labels[m.category]+' · '+(games(m.result?.outcome?.playedScore?.games)||html(outcomeTitle(m.result?.outcome?.kind??m.status)||'待裁决'))+'</p>').join('')+'</details>');
  return '<details class="rv-years"><summary>团体签表 · '+team.entrants.length+' 队</summary>'+board+results.join('')+'</details>';
}

