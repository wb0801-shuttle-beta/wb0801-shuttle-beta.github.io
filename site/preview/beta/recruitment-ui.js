import { ATTRIBUTE_DICTIONARY,ATTRIBUTE_KEYS } from '../../src/core/attributes.js';
import { managementOutlook } from '../../src/athletics-preview/management.js';
import { availableCash } from '../../src/athletics-preview/operations.js';
import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { canOpenLegacyRecruitment,recruitSpecialties,rosterGaps } from '../../src/athletics-preview/recruitment.js';
import { btn,html,labelWeek,opt,portrait } from './views.js';
import { playerInformation,playerCard,estimatedPotential } from './player-ui.js';

const sexes={male:'男子',female:'女子'};
const categories={MS:'男单',WS:'女单',MD:'男双',WD:'女双',XD:'混双'};
const pools=[['random','随机'],['male','男子'],['female','女子']];
const pageSize=12;
const specialties=card=>card.athlete.specialties??recruitSpecialties(card.athlete.ratings,card.athlete.sex);
const format=value=>new Intl.NumberFormat('zh-CN').format(value);

function recruitTile(card,bulk,week){
  const {athlete,rarity}=card;
  const face=playerCard({athlete,specialties:specialties(card)},{prospect:card,week,deadline:labelWeek(card.expiresAtWeek)});
  const description=`aria-describedby="prospect-${html(card.id)}"`;
  return `<article class="recruit-tile rarity-edge-${rarity}" data-card="${html(card.id)}">
    ${bulk ? `<label class="candidate-open candidate-pick"><input type="checkbox" name="candidate" value="${html(card.id)}" ${description} aria-label="选中 ${html(athlete.name)}">
      ${face}<span class="candidate-check" aria-hidden="true"></span></label>`
      : `<button class="candidate-open" type="button" data-action="r-select" data-id="${html(card.id)}" ${description} aria-label="查看签约 ${html(athlete.name)}">${face}</button>`}</article>`;
}

function revealView({batch}) {
  return `<section class="card stack recruit-reveal" data-reveal="${html(batch.id)}"><div class="between"><h1>揭开新秀卡</h1>
    <button type="button" class="quiet" data-reveal-skip>跳过${batch.slots.length===10?'十连':''}</button></div>
    <div class="reveal-grid" aria-label="本批已确认的候选">${batch.slots.map(()=>'<div class="reveal-slot"><div class="reveal-cell" data-reveal-cell></div></div>').join('')}</div>
    <output data-reveal-progress>0 / ${batch.slots.length}</output><section id="ur-stage" hidden></section>
    <button type="button" class="primary" data-reveal-finish hidden>查看待签候选</button>
    <dialog class="bottom-sheet" aria-labelledby="ur-question"><div class="stack"><h2 id="ur-question">观看 UR 演出？</h2><p></p><div class="buttons">
    <button type="button" class="soft" data-skip-ur>直接查看结果</button><button type="button" class="primary" data-watch-ur>观看 UR</button></div></div></dialog></section>`;
}

function chips(field,choices,initial,label){
  return `<fieldset class="game-chips" aria-label="${label}">${choices.map(([value,name])=>
    `<label><input type="radio" name="${field}" value="${html(value)}" ${initial===value?'checked':''}><span>${html(name)}</span></label>`).join('')}</fieldset>`;
}

// Keep the original live region and expiry. Only move the visual line when
// returning to a scrolled list would put the confirmed award above the screen.
export function showSigningAward(main,award) {
  const toast=document.querySelector('#reward-toast');
  const room=main.querySelector('.recruitment-room');
  if (!room || !award || toast.hidden || toast.textContent!==award) return;
  const receipt=toast.firstChild;
  let line;
  const cleanup=new MutationObserver(()=>{
    if (!room.isConnected && toast.firstChild===receipt) toast.hidden=true;
    if (toast.hidden || toast.firstChild!==receipt) {
      cleanup.disconnect();
      line?.remove();
    }
  });
  cleanup.observe(main,{childList:true});
  cleanup.observe(toast,{childList:true,attributeFilter:['hidden']});

  // Run after the existing focus restoration. Use the gap before a complete row:
  // a spanning item must not split a row, cover a control or trigger scrolling.
  requestAnimationFrame(()=>{
    if (!room.isConnected || toast.hidden || toast.firstChild!==receipt) return;
    const top=Math.max(0,document.querySelector('.mast').getBoundingClientRect().bottom);
    const rect=toast.getBoundingClientRect();
    if (rect.top>=top) return;
    const bottom=document.querySelector('#nav').getBoundingClientRect().top;
    const row=[...main.querySelectorAll('.recruit-tile')].find(tile=>{
      const y=tile.getBoundingClientRect().top;
      return y>top+rect.height+8 && y<=bottom;
    });
    if (!row) return;
    line=document.createElement('span');
    line.className='signing-award';
    line.setAttribute('aria-hidden','true');
    line.textContent=award;
    row.before(line);
  });
}

// The shortest signing is 52 weeks, so the same costs apply over the entire
// outlook for all five terms. Existing travel holds are already deducted.
function signingOutlook(state) {
  const horizon=managementOutlook(state,M7_ECONOMY.training);
  if(!horizon) return '';
  const ongoing=M7_ECONOMY.wage+M7_ECONOMY.training;
  const net=horizon.rows[0].change-ongoing;
  const cash=horizon.rows.map((row,i)=>row.available-M7_ECONOMY.fee-(i+1)*ongoing);
  const gap=cash.findIndex(value=>value<0);
  const after=gap<0?cash.length+' 周后预计可用 '+format(cash.at(-1))+' TST':
    labelWeek(horizon.rows[gap].week)+'预计差 '+format(-cash[gap])+' TST';
  return '<small class="'+(gap<0?'muted':'cash-warning')+'" data-signing-outlook>若签下并全队训练，本周待结算 '+
    (net>0?'+':'')+format(net)+' TST · '+after+'。不含未签收入、新赛旅费或救助。</small>';
}

function signingView(trial,card) {
  const {program,development}=trial.state;
  const {athlete}=card;
  const single=athlete.sex==='male'?'MS':'WS';
  const space=rosterGaps(development.career,program.clubId).find(row=>row.category===single).remaining>0;
  const remaining=availableCash(program)-M7_ECONOMY.fee;
  const canPay=remaining>=M7_ECONOMY.wage;
  const ended=program.operations?.management?.crisis.ended;
  const trainingOpen=Boolean(development.activity);
  const money=(label,value)=>`<div><dt>${label}</dt><dd>${format(value)} <small>${M7_ECONOMY.currency}</small></dd></div>`;
  return `<dialog id="recruit-contract" class="bottom-sheet" aria-labelledby="contract-heading"><div class="stack">
    <div class="between"><h2 id="contract-heading">新秀合约</h2>${btn('r-select','关闭','quiet')}</div>
    <div class="stack contract-offer">
    <div class="player-row">${playerInformation({athlete,specialties:specialties(card)},{portraitId:card.id,showAssigned:false})}</div>
    <div class="between"><span>球探估计 <b>${estimatedPotential(athlete)}</b></span><b class="rarity rarity-${card.rarity}">${card.rarity}</b></div>
    <dl class="finance-grid">${money('初签费',M7_ECONOMY.fee)}${money('每周薪资',M7_ECONOMY.wage)}${money('签后可用',remaining)}</dl>
    ${ended?'<p>生涯已结束，仅可查看。</p>':!canPay?
      '<p class="cash-warning">扣除参赛预留后，签约及首周薪资还差 '+format(M7_ECONOMY.wage-remaining)+' TST。</p>':
      trainingOpen?'<p>本周计划已确认，结算后才能签约。</p>':signingOutlook(trial.state)}
    <details><summary>查看 15 项能力</summary><dl class="recruit-skills">${ATTRIBUTE_KEYS.map(key=>`<div><dt>${html(ATTRIBUTE_DICTIONARY[key].name)}</dt><dd>${athlete.ratings[key]}</dd></div>`).join('')}</dl></details>
    </div>
    <form id="r-sign" class="stack"><input type="hidden" name="candidateId" value="${html(card.id)}">
    <h3>合同期限</h3>${chips('years',[1,2,3,4,5].map(year=>[String(year),year+' 年']),'1','合同期限')}
    <h3>阵容安排</h3>${chips('assignment',[['','暂未分配'],...(space?[[single,categories[single]]]:[])],'','阵容安排')}
    <div class="buttons"><button type="submit" class="primary" ${!canPay||trainingOpen||ended?'disabled':''}>确认签约</button>
    ${ended?'':btn('r-discard-one','摒弃此人','soft','data-id="'+html(card.id)+'"')}</div></form></div></dialog>`;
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
  const reserved=state.guarantee.status==='reserved-for-r-m1'&&!review;
  const promote=reserved&&!guided&&program.mode==='direct-club';
  const enough=state.balance>=10;
  const sexLabel=state.guarantee.oppositeTo==='male'?'女子':'男子';
  const special=reserved?`
    ${promote?`<div id="r-pledge"><strong>必得一名${sexLabel} SSR</strong>
      <small>${enough?'随机池 · 限一次':'还差 '+(10-state.balance)+' 券'}</small></div>`:''}
    ${btn('r-special',guided?'好友十连 · 10 券':'专属 SSR 十连 · 10 券','primary',
      (enough?'':'disabled ')+(promote?'aria-describedby="r-pledge"':''))}`:'';
  const normal=guided||review?'':`<form id="r-draw" class="stack">
    ${promote?'<div class="regular-pool"><strong>常规招募</strong><small>不占用专属名额</small></div>':''}
    ${chips('pool',pools,pool,'卡池')}
    <div class="buttons"><button type="submit" name="count" value="1" class="${!enough&&state.balance?'primary':'soft'}" ${state.balance<1?'disabled':''}>单抽 · 1 券</button>
    <button type="submit" name="count" value="10" class="${!reserved&&enough?'primary':'soft'}" ${enough?'':'disabled'}>十连 · 10 券</button></div></form>`;
  const empty=state.candidates.length===0;
  const room=`<section class="card stack recruitment-room">
    <div class="recruit-hero">
      <div><h1 id="r-intro-title" tabindex="-1">新秀招募</h1>
        <b>${state.balance} <small>张招募券</small></b>
        ${empty&&!review?'<small>新秀可保留 4 周</small>':''}
      </div>
      ${empty&&!review?'<div class="scout-deck" aria-hidden="true"><img src="./aurora/mark-light.svg" alt=""></div>':''}
      ${btn('recruit-help','规则','quiet','aria-controls="recruit-help" aria-expanded="false"')}
    </div>
    <details id="recruit-help" hidden><summary>招募规则</summary><p>基础概率 R 60%／SR 30%／SSR 9%／UR 1%。三池共享 SR+ 10 抽、SSR+ 30 抽、UR 50 抽保底。实际长期分布受保底影响。专属十连含一名 SSR。</p>
    <p>候选默认待签，四周到期。摒弃不可撤回，每满十人返一张券（${state.discardRemainder}/10）。</p></details>
    ${guided?`<div class="dialogue">${portrait(program.friend.id)}<p><b>${html(program.friend.name)}</b>「我也报名了。一起看看！」</p></div>`:''}
    ${review?'':`<div class="recruit-balance">
      <label>UR 保底 · 还差 ${50-state.pity[2]} 抽<progress max="50" value="${state.pity[2]}"></progress></label>
      <small>三池共享 <span>SR+ ≤ ${10-state.pity[0]} 抽</span><span>SSR+ ≤ ${30-state.pity[1]} 抽</span></small>
    </div>`}
    ${special}${normal}${review?btn('r-finish-intro','继续教学',empty?'primary':'soft'):''}</section>`;
  // A filter with no matches is not an empty roster. Only hide the entire
  // candidate desk once the last actual candidate is signed or released.
  if(empty) return room;
  const latestBatch=state.candidates.at(-1).batchId;
  const filtered=state.candidates.filter(row=>(!sex||row.athlete.sex===sex)&&(!category||specialties(row).includes(category)))
    .sort((a,b)=>Number(b.batchId===latestBatch)-Number(a.batchId===latestBatch));
  const pageIndex=Math.min(Math.max(0,page),Math.max(0,Math.ceil(filtered.length/pageSize)-1));
  const cards=filtered.slice(pageIndex*pageSize,(pageIndex+1)*pageSize);
  const gaps=rosterGaps(development.career,program.clubId);
  return `${room}
    <section class="card stack"><div class="between"><h2 id="r-candidates-title" tabindex="-1">待签候选 (${state.candidates.length})</h2>
    ${cards.length?btn('r-bulk',bulk?'退出批量':'批量摒弃','quiet','aria-pressed="'+String(bulk)+'"'):''}</div>
    <details${sex||category?' open':''}><summary>筛选及阵容空位</summary><p>${gaps.map(({category,remaining})=>categories[category]+' '+remaining).join(' · ')}</p>
    <form id="r-filter" class="form-row"><label>性别<select name="sex" aria-label="候选性别">${opt([['','全部'],...Object.entries(sexes)],sex)}</select></label>
    <label>擅长项目<select name="category">${opt([['','全部'],...Object.entries(categories)],category)}</select></label><button type="submit" class="soft">筛选</button></form></details>
    ${cards.length?`<form id="r-pending-discard" class="stack" data-bulk="${bulk?'on':'off'}">
    ${bulk?`<div class="recruit-bulk-bar"><output aria-live="polite" data-bulk-count>已选 0 人</output><button type="submit" class="primary recruit-bulk-submit" disabled>摒弃所选</button></div>`:''}
    <div class="recruit-list">${cards.map(card=>recruitTile(card,bulk,trial.state.clock.absoluteWeek)).join('')}</div></form>`:'<p>当前没有符合条件的候选。</p>'}
    ${bulk?`<dialog id="r-bulk-confirm" class="bottom-sheet" aria-labelledby="bulk-review-title"><div class="stack">
      <h2 id="bulk-review-title">摒弃候选</h2><p data-discard-summary></p><div class="buttons">
      <form method="dialog"><button type="submit" class="soft">继续挑选</button></form>
      ${btn('r-discard-confirm','确认摒弃','primary')}</div></div></dialog>`:''}
    ${filtered.length>pageSize?`<div class="buttons">${btn('r-page','上一页','soft','data-page="'+(pageIndex-1)+'" '+(pageIndex===0?'disabled':''))}${btn('r-page','下一页','soft','data-page="'+(pageIndex+1)+'" '+((pageIndex+1)*pageSize>=filtered.length?'disabled':''))}</div>`:''}</section>${chosen?signingView(trial,chosen):''}`;
}
