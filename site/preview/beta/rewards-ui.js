import { readRewardDashboard } from '../../src/athletics-preview/rewards.js';
import { describeWeek } from '../../src/core/time.js';
import { btn, html, labels } from './ui-parts.js';

const icon={recurring:'◈',tournament:'◆',challenge:'✓',achievement:'★'};
const titles={champion:'冠军','runner-up':'亚军','world-first':'世界第一'};
const amount=value=>value>0 ? '<b class="reward-gain">+'+value+' 券</b>' : '';
const date=({absoluteWeek})=>{
  const {season,weekOfSeason}=describeWeek(absoluteWeek);
  return `第 ${season} 季 · 第 ${weekOfSeason} 周`;
};

function awards(rows,empty) {
  return rows.length ? `<ul class="reward-rows">${rows.map(row=>`<li>
    <span class="reward-mark" aria-hidden="true">${icon[row.kind]??'◆'}</span>
    <div><b>${html(row.label)}</b><small>${date(row.at)}</small></div>${amount(row.tickets)}</li>`).join('')}</ul>` :
    `<p class="muted">${empty}</p>`;
}

function challenges(season) {
  return `<div class="reward-challenges">${season.goals.map(goal=>{
    const progress=Math.max(0,Math.min(goal.target,goal.progress));
    return `<article class="reward-challenge${goal.completedAt?' achieved':''}">
      <div class="between"><small>${goal.tier}</small>${amount(goal.tickets)}</div>
      <b>${html(goal.label)}</b>
      <progress aria-label="${html(goal.label)}" max="${goal.target}" value="${progress}"></progress>
      <small>${goal.completedAt?'✓ 已到账':`${progress} / ${goal.target}`}</small></article>`;
  }).join('')}</div>`;
}

function honours(rows) {
  if (!rows.length) return '<p class="muted">正式赛事的冠亚军会记录在这里。</p>';
  return `<ul class="reward-rows">${rows.map(row=>`<li><span class="reward-mark" aria-hidden="true">${row.title==='champion'?'◆':'◇'}</span>
    <div><b>${html(row.label)}</b><small>${date(row.at)}${row.category?' · '+html(labels[row.category]):''}</small></div>
    <span class="pill${row.title!=='runner-up'&&!row.voided?' gold':''}">${row.voided?'成绩已撤销':titles[row.title]}</span></li>`).join('')}</ul>`;
}

export function rewardsView(trial) {
  const dashboard=readRewardDashboard(trial.state);
  if (!dashboard) return `<section class="card stack"><h1>赛季与荣誉</h1><p>完成俱乐部成立和开局引导后开启。</p>
    ${btn('nav','返回首页','primary','data-tab="home"')}</section>`;
  const {season,nextRewardIn,balance}=dashboard;
  return `<section class="stack reward-room"><header class="reward-hero"><div><p class="eyebrow">第 ${season.season} 赛季</p>
    <h1>赛季与荣誉</h1><small>再经营 ${nextRewardIn} 周获得 1 张券</small></div>
    <div class="reward-ticket"><span aria-hidden="true">◇</span><b>${balance}</b><small>招募券</small></div></header>
    <section class="stack"><div class="between"><h2>赛季挑战</h2><span class="pill">${season.goals.filter(goal=>goal.completedAt).length} / 6</span></div>
      ${challenges(season)}</section>
    <details class="card"><summary>最近到账</summary>${awards(dashboard.recent,'本阶段还没有奖励到账。')}</details>
    <details class="card"><summary>生涯成就 <span class="pill">${dashboard.achievements.length}</span></summary>
      ${awards(dashboard.achievements,'从正式参赛、训练及签约开始积累成就。')}</details>
    <details class="card"><summary>荣誉殿堂 <span class="pill">${dashboard.honours.length}</span></summary>
      ${honours(dashboard.honours)}</details>
    ${dashboard.previousSeasons.length ? `<details class="card"><summary>往季挑战</summary><ul class="fact">${dashboard.previousSeasons.toReversed().map(row=>
      `<li>第 ${row.season} 赛季 · ${row.goals.filter(goal=>goal.completedAt).length}/6</li>`).join('')}</ul></details>` : ''}
    ${btn('nav','前往新秀招募','primary','data-tab="recruitment"')}</section>`;
}

export function rewardNotice(entries) {
  const first=entries?.[0];
  if (!first) return '';
  const tickets=entries.reduce((sum,row)=>sum+row.tickets,0);
  return `${first.label}${entries.length>1?'等 '+entries.length+' 项':''}${tickets?` · 招募券 +${tickets}`:''}`;
}
