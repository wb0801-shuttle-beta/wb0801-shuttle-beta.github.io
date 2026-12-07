import { ATTRIBUTE_DICTIONARY,ATTRIBUTE_KEYS,summarizeRatings } from '../../src/core/attributes.js';
import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { canOpenLegacyRecruitment,recruitSpecialties,rosterGaps } from '../../src/athletics-preview/recruitment.js';
import { btn,html,labelWeek,opt,portrait } from './views.js';
import { playerInformation,sexSymbol } from './player-ui.js';

const sexes={male:'男子',female:'女子'};
const categories={MS:'男单',WS:'女单',MD:'男双',WD:'女双',XD:'混双'};
const pools=[['random','随机'],['male','男子'],['female','女子']];
const pageSize=12;
const specialties=card=>card.athlete.specialties??recruitSpecialties(card.athlete.ratings,card.athlete.sex);
const format=value=>new Intl.NumberFormat('zh-CN').format(value);

function estimatedPotential({talent}) {
  const scores=Object.values(talent);
  const mid=Math.round(scores.reduce((sum,value)=>sum+value,0)/scores.length/5)*5;
  return Math.max(0,mid-7)+'–'+Math.min(100,mid+7);
}

function recruitTile(card,bulk){
  const {athlete,rarity,expiresAtWeek,storyId}=card;
  const face=`<span class="tile-top">${portrait(card.id)}<b class="rarity rarity-${rarity}">${rarity}</b></span>
    <span class="tile-name">${html(athlete.name)}${sexSymbol(athlete.sex)}</span>
    <small>${html(specialties(card).map(key=>categories[key]).join(' · '))}</small>
    <span class="tile-stats"><span>能力 <b>${summarizeRatings(athlete.ratings)}</b></span><span>潜力 <b>${estimatedPotential(athlete)}</b></span></span>
    <small>${html(labelWeek(expiresAtWeek))}到期${storyId?' · 好友':''}</small>`;
  return `<article class="recruit-tile rarity-edge-${rarity}" data-card="${html(card.id)}">
    ${bulk ? `<label class="candidate-open candidate-pick"><input type="checkbox" name="candidate" value="${html(card.id)}" aria-label="选中 ${html(athlete.name)}">
      ${face}<span class="candidate-check" aria-hidden="true"></span></label>`
      : `<button class="candidate-open" type="button" data-action="r-select" data-id="${html(card.id)}" aria-label="查看签约 ${html(athlete.name)}">${face}</button>`}</article>`;
}

function revealView({batch}) {
  return `<section class="card stack recruit-reveal" data-reveal="${html(batch.id)}"><div class="between"><h1>揭开新秀卡</h1>
    <button type="button" class="quiet" data-reveal-skip>跳过${batch.slots.length===10?'十连':''}</button></div>
    <div class="reveal-grid" aria-label="本批已确认的候选">${batch.slots.map(()=>'<div class="reveal-cell" data-reveal-cell>◇</div>').join('')}</div>
    <output data-reveal-progress>0 / ${batch.slots.length}</output><section id="ur-stage" hidden></section>
    <button type="button" class="primary" data-reveal-finish hidden>查看待签候选</button>
    <dialog class="bottom-sheet" aria-labelledby="ur-question"><div class="stack"><h2 id="ur-question">观看 UR 演出？</h2><p></p><div class="buttons">
    <button type="button" class="soft" data-skip-ur>直接查看结果</button><button type="button" class="primary" data-watch-ur>观看 UR</button></div></div></dialog></section>`;
}

function chips(field,choices,initial,label){
  return `<fieldset class="game-chips" aria-label="${label}">${choices.map(([value,name])=>
    `<label><input type="radio" name="${field}" value="${html(value)}" ${initial===value?'checked':''}><span>${html(name)}</span></label>`).join('')}</fieldset>`;
}

function signingView(trial,card) {
  const {program,development}=trial.state;
  const {athlete}=card;
  const single=athlete.sex==='male'?'MS':'WS';
  const space=rosterGaps(development.career,program.clubId).find(row=>row.category===single).remaining>0;
  const canPay=program.finance.balanceMinor>=M7_ECONOMY.fee+M7_ECONOMY.wage;
  const trainingOpen=Boolean(development.activity);
  const money=(label,value)=>`<div><dt>${label}</dt><dd>${format(value)} <small>${M7_ECONOMY.currency}</small></dd></div>`;
  return `<dialog id="recruit-contract" class="bottom-sheet" aria-labelledby="contract-heading"><div class="stack">
    <div class="between"><h2 id="contract-heading">新秀合约</h2>${btn('r-select','关闭','quiet')}</div>
    <div class="player-row">${playerInformation({athlete,specialties:specialties(card)},{portraitId:card.id,showAssigned:false})}</div>
    <div class="between"><span>球探估计 <b>${estimatedPotential(athlete)}</b></span><b class="rarity rarity-${card.rarity}">${card.rarity}</b></div>
    <details><summary>查看 15 项能力</summary><dl class="recruit-skills">${ATTRIBUTE_KEYS.map(key=>`<div><dt>${html(ATTRIBUTE_DICTIONARY[key].name)}</dt><dd>${athlete.ratings[key]}</dd></div>`).join('')}</dl></details>
    <dl class="finance-grid">${money('初签费',M7_ECONOMY.fee)}${money('每周薪资',M7_ECONOMY.wage)}${money('签后余额',program.finance.balanceMinor-M7_ECONOMY.fee)}</dl>
    ${canPay?'':'<p class="cash-warning">资金不足，需同时负担首周薪资。</p>'}${trainingOpen?'<p>请先结算已开始的训练周。</p>':''}
    <form id="r-sign" class="stack"><input type="hidden" name="candidateId" value="${html(card.id)}">
    <h3>合同期限</h3>${chips('years',[1,2,3,4,5].map(year=>[String(year),year+' 年']),'1','合同期限')}
    <h3>阵容安排</h3>${chips('assignment',[['','暂未分配'],...(space?[[single,categories[single]]]:[])],'','阵容安排')}
    <div class="buttons"><button type="submit" class="primary" ${!canPay||trainingOpen?'disabled':''}>确认签约</button>
    ${btn('r-discard-one','摒弃此人','soft','data-id="'+html(card.id)+'"')}</div></form></div></dialog>`;
}

export function recruitmentView(trial,{sex='',category='',page=0,bulk=false,pool='random'}={},selected){
  const {program,development}=trial.state;
  const state=program?.recruitment;
  if(!program?.clubId)return '';
  if(!state.version&&!canOpenLegacyRecruitment(program,trial.state.clock.absoluteWeek))return `<section class="card stack"><h1>历史开局招募</h1><p>好友已超过完整的 18 岁待签窗口。此档可按原进度继续与备份。</p>${btn('nav','返回首页','soft','data-tab="home"')}</section>`;
  if(!state.version)return `<section class="card stack"><h1>启用招募</h1><p>启用会沿用已确认的招募券余额及好友资料。</p>${btn('r-activate','启用招募','primary')}</section>`;
  if(state.batch)return revealView(state);
  const chosen=state.candidates.find(row=>row.id===selected);
  const guided=program.phase==='recruitment-next',review=program.phase==='candidate-review';
  const special=state.guarantee.status==='reserved-for-r-m1'&&!review?
    btn('r-special',guided?'好友十连 · 10 券':'专属 SSR 十连 · 10 券','primary',state.balance<10?'disabled':''):'';
  const normal=guided||review?'':`<form id="r-draw" class="stack">${chips('pool',pools,pool,'卡池')}
    <div class="buttons"><button type="submit" name="count" value="1" class="soft" ${state.balance<1?'disabled':''}>单抽 · 1 券</button>
    <button type="submit" name="count" value="10" class="primary" ${state.balance<10?'disabled':''}>十连 · 10 券</button></div></form>`;
  const latestBatch=state.candidates.at(-1)?.batchId;
  const filtered=state.candidates.filter(row=>(!sex||row.athlete.sex===sex)&&(!category||specialties(row).includes(category)))
    .sort((a,b)=>Number(b.batchId===latestBatch)-Number(a.batchId===latestBatch));
  const pageIndex=Math.min(Math.max(0,page),Math.max(0,Math.ceil(filtered.length/pageSize)-1));
  const cards=filtered.slice(pageIndex*pageSize,(pageIndex+1)*pageSize);
  const gaps=rosterGaps(development.career,program.clubId);
  return `<section class="card stack recruitment-room"><div class="recruit-hero"><div><h1>新秀招募</h1><b>${state.balance} <small>张招募券</small></b></div>${btn('recruit-help','规则','quiet')}</div>
    ${guided?`<div class="dialogue">${portrait(program.friend.id)}<p><b>${html(program.friend.name)}</b>「我也报名了。一起看看！」</p></div>`:''}
    <label>UR 保底 · 还差 ${50-state.pity[2]} 抽<progress max="50" value="${state.pity[2]}"></progress></label>${special}${normal}
    <details id="recruit-help" hidden><summary>招募规则</summary><p>基础概率 R 60%／SR 30%／SSR 9%／UR 1%。三池共享 SR+ 10 抽、SSR+ 30 抽、UR 50 抽保底。实际长期分布受保底影响。专属十连含一名 SSR。</p>
    <p>候选默认待签，四周到期。摒弃不可撤回，每满十人返一张券（${state.discardRemainder}/10）。</p></details>
    ${review?btn('r-finish-intro','继续教学','soft'):''}</section>
    <section class="card stack"><div class="between"><h2 id="r-candidates-title" tabindex="-1">待签候选 (${state.candidates.length})</h2>
    ${cards.length?btn('r-bulk',bulk?'退出批量':'批量摒弃','quiet','aria-pressed="'+String(bulk)+'"'):''}</div>
    <details${sex||category?' open':''}><summary>筛选及阵容空位</summary><p>${gaps.map(({category,remaining})=>categories[category]+' '+remaining).join(' · ')}</p>
    <form id="r-filter" class="form-row"><label>性别<select name="sex" aria-label="候选性别">${opt([['','全部'],...Object.entries(sexes)],sex)}</select></label>
    <label>擅长项目<select name="category">${opt([['','全部'],...Object.entries(categories)],category)}</select></label><button type="submit" class="soft">筛选</button></form></details>
    ${cards.length?`<form id="r-pending-discard" class="stack" data-bulk="${bulk?'on':'off'}">
    ${bulk?`<div class="recruit-bulk-bar"><output aria-live="polite" data-bulk-count>已选 0 人</output><button type="submit" class="primary recruit-bulk-submit" disabled>摒弃所选</button></div>`:''}
    <div class="recruit-list">${cards.map(card=>recruitTile(card,bulk)).join('')}</div></form>`:'<p>当前没有符合条件的候选。</p>'}
    ${bulk?`<dialog id="r-bulk-confirm" class="bottom-sheet" aria-labelledby="bulk-review-title"><div class="stack">
      <h2 id="bulk-review-title">摒弃候选</h2><p data-discard-summary></p><div class="buttons">
      <form method="dialog"><button type="submit" class="soft">继续挑选</button></form>
      ${btn('r-discard-confirm','确认摒弃','primary')}</div></div></dialog>`:''}
    ${filtered.length>pageSize?`<div class="buttons">${btn('r-page','上一页','soft','data-page="'+(pageIndex-1)+'" '+(pageIndex===0?'disabled':''))}${btn('r-page','下一页','soft','data-page="'+(pageIndex+1)+'" '+((pageIndex+1)*pageSize>=filtered.length?'disabled':''))}</div>`:''}</section>${chosen?signingView(trial,chosen):''}`;
}
