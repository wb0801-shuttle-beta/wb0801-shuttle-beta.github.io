import { expiringContracts,managementQuotes,sponsorQuote } from '../../src/athletics-preview/management.js';
import { controlledAthletes } from '../../src/athletics-preview/club-program.js';
import { OPERATIONS_RATES } from '../../src/athletics-preview/operations.js';
import { nextClubMilestones, readRewardDashboard, SEASON_CLOSE_TICKETS, SEASON_SWEEP_TICKETS } from '../../src/athletics-preview/rewards.js';
import { describeWeek, WEEKS_PER_SEASON } from '../../src/core/time.js';
import { btn, html, labels } from './ui-parts.js';

import { seasonArt,honourArt } from './career-art.js';
const titles={champion:'冠军','runner-up':'亚军',bronze:'铜牌','world-first':'世界第一'};
const amount=value=>value>0 ? '<b class="reward-gain">+'+value+' 券</b>' : '';
const date=({absoluteWeek})=>{
  const {season,weekOfSeason}=describeWeek(absoluteWeek);
  return `第 ${season} 季 · 第 ${weekOfSeason} 周`;
};

const trainingGoal=goal=>goal.key==='growth'||goal.key==='trainedWeeks';
const compactLabels={trainedWeeks:'训练周',growth:'能力成长',entries:'正式项目',wins:'正式胜场',champions:'冠军',international:'国际项目'};

// A single next step, not a second dashboard. Never re-rank the saved season array.
export function careerPulse({state,profile}) {
  const {program,clock,development}=state;
  if (!program?.clubId || program.phase!=='ready') return '';
  const {operations,rewards}=program;
  const crisis=operations?.management?.crisis;
  if (crisis?.ended) return '';
  const cue=(label,tab,urgent=false)=>btn('nav',label+'  ›','career-pulse'+(urgent?' urgent':''),'data-tab="'+tab+'"');
  const week=clock.absoluteWeek;
  if (crisis?.deadline) return cue('资金自救 · '+Math.max(0,crisis.deadline-week)+' 周内补足','club',true);
  const due=operations?.management && expiringContracts(state);
  if (due?.length) {
    const last=due[0].endsAtWeek-week;
    return cue(due.length+' 份合同近期到期 · '+(last===1?'本周可续约':'最早还剩 '+last+' 周'),'club',true);
  }
  // Link a recent live result to its actual offer, not a speculative cash
  // award. Critical contract/survival alerts and season close take priority.
  if(operations?.management && describeWeek(week).weekOfSeason!==WEEKS_PER_SEASON &&
      state.rankings?.settlements?.at(-1)?.at.absoluteWeek>=week-1) {
    const {subjects}=managementQuotes(state);
    const offer=sponsorQuote(state,subjects);
    const sponsor=operations.sponsor;
    const signed=sponsor?.until>week;
    const roles=new Set(subjects.map(row=>row.id));
    let played=false;
    for(let i=state.rankings.settlements.length-1;i>=0;i--) {
      const result=state.rankings.settlements[i];
      if(result.at.absoluteWeek<week-1) break;
      if(result.kind==='individual' && result.results.some(row=>roles.has(row.entrantId)&&row.validSportingResult)) {
        played=true; break;
      }
    }
    if(played || !signed) {
      const premium=offer.canApply&&offer.weekly>OPERATIONS_RATES.sponsor;
      const best=subjects.reduce((value,row)=>row.brands.reduce((n,b)=>Math.max(n,b.quote),value),0);
      const line=premium?'新主赞助报价 · '+offer.weekly+' TST/周':
        signed&&best?'代言邀请 · 最高 '+best+' TST/周':'';
      if(line) return btn('club-invitations',line+'  ›','career-pulse','data-tab="club"');
    }
  }
  if (operations && !(operations.sponsor?.until>week)) {
    return cue('基础赞助可签 · +'+OPERATIONS_RATES.sponsor+' TST/周','club',true);
  }
  if (!rewards) return '';
  if (describeWeek(week).weekOfSeason===WEEKS_PER_SEASON) {
    return cue('赛季收官 · 季末奖励 +'+SEASON_CLOSE_TICKETS+' 券','rewards');
  }
  if (rewards.operatingWeeks%4===3) return cue('本周结算 +1 券 · 查看赛季挑战','rewards');
  const unfinished=rewards.season.goals.filter(row=>!row.completedAt);
  if (!unfinished.length) return cue('六项挑战已达成 · 查看生涯成就','rewards');
  if (profile?.source && !controlledAthletes(state,profile.source.context).length) {
    // The main home button already leads to signing/legacy. Never follow it
    // with an impossible ask to train an empty roster or enter an event.
    const recruits=program.recruitment;
    return recruits && !recruits.balance && !recruits.candidates.length ?
      cue('再结算 '+(4-rewards.operatingWeeks%4)+' 周可得 1 张招募券','rewards') : '';
  }
  const goal=unfinished.filter(row=>!trainingGoal(row)||!development.activity)
    .sort((a,b)=>b.progress/b.target-a.progress/a.target)[0];
  if (!goal) return cue('已安排本周计划 · 查看赛季进度','rewards');
  return cue(compactLabels[goal.key]+' '+Math.max(0,goal.progress)+' / '+goal.target+
    ' · 达成 +'+goal.tickets+' 券',trainingGoal(goal)?'training':'events');
}

function milestones(rewards) {
  const list=nextClubMilestones(rewards);
  if (!list.length) return '';
  return `<section class="season-next"><h2>下个里程碑</h2>
    <div class="season-ladders">${list.map(row=>
      `<div><span>${row.label}</span><b>${row.progress} / ${row.target}</b>${amount(row.tickets)||'<small>成就</small>'}</div>`).join('')}</div></section>`;
}

function awards(rows,empty) {
  return rows.length ? `<ul class="reward-rows">${rows.map(row=>`<li>
    <span class="reward-mark" aria-hidden="true">${seasonArt(row.kind)}</span>
    <div><b>${html(row.label)}</b><small>${date(row.at)}</small></div>${amount(row.tickets)}</li>`).join('')}</ul>` :
    `<p class="muted">${empty}</p>`;
}

function challenges(season,ended,committed) {
  return `<div class="reward-challenges">${season.goals.map(goal=>{
    const progress=Math.max(0,Math.min(goal.target,goal.progress));
    const linked=!goal.completedAt&&!ended;
    const element=linked?'button':'article';
    const target=trainingGoal(goal)?'training':'events';
    const action=linked?` type="button" data-action="nav" data-tab="${target}"`:'';
    const label=trainingGoal(goal)?(committed?'查看计划':'去训练'):'看赛事';
    return `<${element}${action} class="reward-challenge${goal.completedAt?' achieved':''}">
      <span class="between"><small>${seasonArt(goal.completedAt?'challenge':goal.key)}${goal.tier}</small>${amount(goal.tickets)}</span>
      <b>${html(goal.label)}</b>
      <progress aria-label="${html(goal.label)}" max="${goal.target}" value="${progress}"></progress>
      <small class="between">${goal.completedAt?'✓ 已到账':`${progress} / ${goal.target}`}
        ${linked?`<span class="challenge-link">${label} ›</span>`:''}</small></${element}>`;
  }).join('')}</div>`;
}

// A historical pairing is identified by the award itself, not today's roster.
// The dashboard is already ordered by settlement date; keep that order.
export function honourBook(rows,athletes) {
  const bySeason=new Map(),games=[],names=new Map(athletes.map(a=>[a.id,a.name]));
  const medals={champion:'金牌','runner-up':'银牌',bronze:'铜牌'};
  for (const row of rows) {
    const {season}=describeWeek(row.at.absoluteWeek);
    if (!bySeason.has(season)) bySeason.set(season,[]);
    bySeason.get(season).push(row);
    if (!row.voided && row.level==='olympics' && Object.hasOwn(medals,row.title)) games.push(row);
  }
  const list=key=>key==='games'?games:bySeason.get(key)??[];
  const entry=row=>{
    const people=(row.athleteIds??[]).map(id=>names.get(id)).filter(Boolean);
    const place=row.level==='olympics'?medals[row.title]??titles[row.title]:titles[row.title];
    return `<li><span class="reward-mark" aria-hidden="true">${honourArt(row)}</span>
      <div><b>${html(row.label)}</b>${people.length?`<span class="honour-names">${html(people.join(' / '))}</span>`:''}
      <small>${date(row.at)}${labels[row.category]?' · '+html(labels[row.category]):''}</small></div>
      <span class="pill${!['runner-up','bronze'].includes(row.title)&&!row.voided?' gold':''}">${row.voided?'成绩已撤销':html(place)}</span></li>`;
  };
  return {seasons:[...bySeason.keys()],medals:games.length,count:key=>list(key).length,
    page:key=>`<ul class="reward-rows">${list(key).map(entry).join('')}</ul>`};
}

// Do not mount years of hidden pixel medals on the challenge screen. Release
// old rows on close and retain only the selected page until this view exits.
export function mountRewards(host,trial) {
  const dashboard=readRewardDashboard(trial.state);
  host.innerHTML=rewardsView(trial,dashboard,true);
  const panel=host.querySelector('[data-honour-book]');
  if (!panel || !dashboard.honours.length) return;
  const outlet=panel.querySelector('[data-awards]');
  const caption=panel.querySelector('[data-season-caption]');
  const [past,next,games]=panel.querySelectorAll('button');
  let book,index=0,olympic=false;
  const render=()=>{
    if (!panel.open) { outlet.replaceChildren(); return; }
    book??=honourBook(dashboard.honours,trial.state.development.career.entities.athletes);
    const key=olympic?'games':book.seasons[index];
    for (const [button,target] of [[past,index+1],[next,index-1]]) {
      button.hidden=olympic || book.seasons.length<2;
      const season=book.seasons[target];
      button.setAttribute('aria-disabled',String(!season));
      button.setAttribute('aria-label',season?'查看第 '+season+' 季':button===past?'已到最早一季':'已到最近一季');
    }
    games.hidden=!book.medals;
    games.textContent=olympic?'按赛季':'奥运 '+book.medals;
    games.setAttribute('aria-label',olympic?'返回第 '+book.seasons[index]+' 季':'查看历届奥运奖牌 '+book.medals+' 枚');
    caption.textContent=olympic?'历届奥运 · '+book.medals+' 枚':'第 '+key+' 季 · '+book.count(key)+' 项';
    outlet.innerHTML=book.page(key);
  };
  panel.addEventListener('toggle',render);
  for (const [button,step] of [[past,1],[next,-1]]) button.addEventListener('click',()=>{
    if (book?.seasons[index+step]) { index+=step; render(); }
  });
  games.addEventListener('click',()=>{olympic=!olympic;render();});
}

function honours(rows,trial,defer) {
  if (!rows.length) return '<p class="muted">正式赛事的奖牌会记录在这里。</p>';
  if (!defer) {
    const book=honourBook(rows,trial.state.development.career.entities.athletes);
    return book.seasons.map(book.page).join('');
  }
  return `<div class="honour-tools">
    <button type="button" hidden>‹</button><b aria-live="polite" data-season-caption></b>
    <button type="button" hidden>›</button><button type="button" hidden></button>
  </div><div data-awards></div>`;
}

export function rewardsView(trial,dashboard=readRewardDashboard(trial.state),defer=false) {
  if (!dashboard) return `<section class="card stack"><h1>赛季与荣誉</h1><p>完成俱乐部成立和开局引导后开启。</p>
    ${btn('nav','返回首页','primary','data-tab="home"')}</section>`;
  const {season,nextRewardIn,balance}=dashboard;
  const ended=trial.state.program.operations?.management?.crisis.ended;
  const completed=season.goals.filter(goal=>goal.completedAt).length;
  return `<section class="stack reward-room"><header class="reward-hero"><div><p class="eyebrow">第 ${season.season} 赛季</p>
    <h1>赛季与荣誉</h1><small>${ended?'生涯已结束':'再经营 '+nextRewardIn+' 周 +1 券 · 季末 +'+SEASON_CLOSE_TICKETS+' 券'}</small></div>
    <div class="reward-ticket">${seasonArt('tickets')}<b>${balance}</b><small>招募券</small></div></header>
    <section class="stack"><div class="between"><h2>赛季挑战</h2><span class="pill">${completed} / 6</span></div>
      <small class="season-sweep">六项全达成${completed===6?' · 已到账':'额外奖励'} +${SEASON_SWEEP_TICKETS} 券</small>
      ${challenges(season,ended,trial.state.development.activity)}</section>
    ${ended?'':milestones(trial.state.program.rewards)}
    <details class="card"><summary>最近到账</summary>${awards(dashboard.recent,'本阶段还没有奖励到账。')}</details>
    <details class="card"><summary>生涯成就 <span class="pill">${dashboard.achievements.length}</span></summary>
      ${awards(dashboard.achievements,'从正式参赛、训练及签约开始积累成就。')}</details>
    <details class="card" data-honour-book><summary>荣誉殿堂 <span class="pill">${dashboard.honours.length}</span></summary>
      ${honours(dashboard.honours,trial,defer)}</details>
    ${dashboard.previousSeasons.length ? `<details class="card"><summary>往季挑战</summary><ul class="fact">${dashboard.previousSeasons.toReversed().map(row=>
      `<li>第 ${row.season} 赛季 · ${row.goals.filter(goal=>goal.completedAt).length}/6</li>`).join('')}</ul></details>` : ''}
    ${ended?'':btn('nav','前往新秀招募','primary','data-tab="recruitment"')}</section>`;
}

export function rewardNotice(entries) {
  const first=entries?.[0];
  if (!first) return '';
  const tickets=entries.reduce((sum,row)=>sum+row.tickets,0);
  return `${first.label}${entries.length>1?'等 '+entries.length+' 项':''}${tickets?` · 招募券 +${tickets}`:''}`;
}
