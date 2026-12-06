import { ATTRIBUTE_DICTIONARY,ATTRIBUTE_KEYS } from '../../src/core/attributes.js';
import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { canOpenLegacyRecruitment,recruitSpecialties,rosterGaps } from '../../src/athletics-preview/recruitment.js';
import { btn,html,labelWeek,opt,portrait } from './views.js';
import { playerInformation } from './player-ui.js';

const sexes={male:'男子',female:'女子'};
const categories={MS:'男单',WS:'女单',MD:'男双',WD:'女双',XD:'混双'};
const pageSize=12;
const specialties=card=>card.athlete.specialties??recruitSpecialties(card.athlete.ratings,card.athlete.sex);
const format=value=>new Intl.NumberFormat('zh-CN').format(value);

function estimatedPotential({talent}) {
  const scores=Object.values(talent);
  const mid=Math.round(scores.reduce((sum,value)=>sum+value,0)/scores.length/5)*5;
  return Math.max(0,mid-7)+'–'+Math.min(100,mid+7);
}

function cardFace(card) {
  const {athlete,rarity,expiresAtWeek,storyId}=card;
  return '<div class="between"><div class="player-row">'+playerInformation({athlete,specialties:specialties(card)},
    {portraitId:card.id,showAssigned:false})+'</div><b class="rarity rarity-'+rarity+'">'+rarity+'</b></div>'+
    '<div class="recruit-tags"><span class="pill">潜力估计 '+estimatedPotential(athlete)+'</span>'+
    (storyId?'<span class="pill gold">序章好友</span>':'')+'</div>'+
    '<small>'+html(labelWeek(expiresAtWeek))+'到期</small>'+
    '<details><summary>比较 15 项能力</summary><p>'+sexes[athlete.sex]+' · 18 岁 · '+(athlete.physique.heightMm/10).toFixed(1)+' cm · '+
    (athlete.hand==='left'?'左手':'右手')+'</p><dl class="recruit-skills">'+ATTRIBUTE_KEYS.map(key=>'<div><dt>'+
    html(ATTRIBUTE_DICTIONARY[key].name)+'</dt><dd>'+athlete.ratings[key]+'</dd></div>').join('')+'</dl></details>';
}

function revealView(state) {
  const {batch,candidates}=state;
  const cards=new Map(candidates.map(card=>[card.id,card]));
  return '<section class="card stack recruit-reveal" data-reveal="'+html(batch.id)+'" data-reveal-count="'+batch.slots.length+'">'+
    '<h1>招募结果</h1><div class="reveal-grid" aria-label="本批已确认的候选">'+batch.slots.map((slot,index)=>{
      const card=cards.get(slot.id);
      return '<div class="reveal-card"><div class="reveal-face" style="--reveal-delay:'+index*125+'ms">'+
        (card?portrait(card.id)+'<span>'+html(card.athlete.name)+'</span>':'<span>已处理</span>')+
        '<b class="rarity rarity-'+slot.rarity+'">'+slot.rarity+'</b></div></div>';
    }).join('')+'</div>'+btn('r-reveal-batch','跳过演出','soft','data-id="'+html(batch.id)+'"')+'</section>';
}

function signingView(trial,card) {
  const {program,development}=trial.state;
  const single=card.athlete.sex==='male'?'MS':'WS';
  const gaps=rosterGaps(development.career,program.clubId);
  const space=gaps.find(row=>row.category===single).remaining>0;
  const canPay=program.finance.balanceMinor>=M7_ECONOMY.fee+M7_ECONOMY.wage;
  const trainingOpen=Boolean(development.activity);
  const money=(label,value)=>'<div><dt>'+label+'</dt><dd>'+format(value)+' <small>'+M7_ECONOMY.currency+'</small></dd></div>';
  return '<section class="card stack"><h1>确认新秀签约</h1>'+cardFace(card)+
    '<dl class="finance-grid">'+money('初签费',M7_ECONOMY.fee)+money('每周薪资',M7_ECONOMY.wage)+
    money('当前余额',program.finance.balanceMinor)+'</dl>'+
    (canPay?'':'<p class="cash-warning">资金不足，需同时负担首周薪资。</p>')+
    (trainingOpen?'<p>请先结算已开始的训练周。</p>':'')+
    '<form id="r-sign" class="stack"><input type="hidden" name="candidateId" value="'+html(card.id)+'">'+
    '<label>合同期限<select name="years">'+opt([1,2,3,4,5].map(year=>[String(year),year+' 年']),'1')+'</select></label>'+
    '<label>阵容安排<select name="assignment">'+opt([['','暂未分配'],...(space?[[single,categories[single]]]:[])],'')+'</select></label>'+
    '<button type="submit" class="primary" '+(!canPay||trainingOpen?'disabled':'')+'>确认签约</button></form>'+
    btn('r-select','返回待签名单','quiet')+'</section>';
}

export function recruitmentView(trial, {sex='', category='', page=0, bulk=false}={}, selected) {
  const {program,development}=trial.state;
  const state=program?.recruitment;
  if (!program?.clubId) return '';
  if (!state.version && !canOpenLegacyRecruitment(program,trial.state.clock.absoluteWeek)) return '<section class="card stack"><h1>历史开局招募</h1>'+
    '<p>好友已超过完整的 18 岁待签窗口。此档可按原进度继续与备份。</p>'+
    btn('nav','返回首页','soft','data-tab="home"')+'</section>';
  if (!state.version) return '<section class="card stack"><h1>启用招募</h1>'+
    '<p>启用会沿用已有确认档、首赠券和好友资料。原存档记录继续可核对。</p>'+btn('r-activate','启用招募','primary')+'</section>';
  if (state.batch) return revealView(state);
  const chosen=state.candidates.find(row=>row.id===selected);
  if (chosen) return signingView(trial,chosen);

  const guided=program.phase==='recruitment-next';
  const review=program.phase==='candidate-review';
  const poolNames=[['random','随机'],['male','男子'],['female','女子']];
  const leader=guided ? '<div class="dialogue">'+portrait(program.friend.id)+'<p><strong>'+html(program.friend.name)+
    '</strong>「我也报名了。看看你会抽到谁！」</p></div>' : '';
  const special=state.guarantee.status==='reserved-for-r-m1' && !review ?
    btn('r-special',guided?'好友十连 · 10 券':'专属 SSR 十连 · 10 券','primary',state.balance<10?'disabled':'') : '';
  const normal=guided||review?'':'<form id="r-draw" class="stack"><label>卡池<select name="pool">'+opt(poolNames,'random')+
    '</select></label><div class="buttons"><button type="submit" name="count" value="1" class="soft" '+(state.balance<1?'disabled':'')+
    '>单抽 · 1 券</button><button type="submit" name="count" value="10" class="soft" '+(state.balance<10?'disabled':'')+
    '>十连 · 10 券</button></div></form>';
  const latestBatch=state.candidates.at(-1)?.batchId;
  const filtered=state.candidates.filter(row=>(!sex||row.athlete.sex===sex) && (!category||specialties(row).includes(category)))
    .sort((a,b)=>Number(b.batchId===latestBatch)-Number(a.batchId===latestBatch));
  const pageIndex=Math.min(Math.max(0,page),Math.max(0,Math.ceil(filtered.length/pageSize)-1));
  const cards=filtered.slice(pageIndex*pageSize,(pageIndex+1)*pageSize);
  const gaps=rosterGaps(development.career,program.clubId);
  const school=review ? btn('r-finish-intro','继续教学','soft') : '';
  return '<section class="card stack"><div class="between"><h1>球员招募</h1>'+school+'</div>'+leader+
    '<div class="recruit-balance"><span class="pill gold">招募券 <strong>'+state.balance+'</strong> 张</span>'+
    '<label>UR 保底 · 还差 '+(50-state.pity[2])+' 抽<progress max="50" value="'+state.pity[2]+'"></progress></label></div>'+
    special+normal+
    '<details><summary>招募规则</summary><p>基础概率 R 60%／SR 30%／SSR 9%／UR 1%。'+
    '三池共享 SR+ 10 抽、SSR+ 30 抽、UR 50 抽保底。实际长期分布受保底影响。专属十连含一名 SSR。</p>'+
    '<p>有效候选默认待签，四周到期。摒弃不可撤回；每满十人返一张券（'+state.discardRemainder+'/10）。</p></details></section>'+
    '<section class="card stack"><div class="between"><h2 id="r-candidates-title" tabindex="-1">待签候选 ('+state.candidates.length+')</h2>'+
    (cards.length?btn('r-bulk',bulk?'退出批量':'批量摒弃','quiet','aria-pressed="'+String(bulk)+'"'):'')+'</div>'+
    '<details'+(sex||category?' open':'')+'><summary>筛选及阵容空位</summary><p>'+gaps.map(({category,remaining})=>categories[category]+' '+remaining).join(' · ')+'</p>'+
    '<form id="r-filter" class="form-row"><label>性别<select name="sex" aria-label="候选性别">'+opt([['','全部'],...Object.entries(sexes)],sex)+
    '</select></label><label>擅长项目<select name="category">'+opt([['','全部'],...Object.entries(categories)],category)+
    '</select></label><button type="submit" class="soft">筛选</button></form></details>'+
    (cards.length?'<form id="r-pending-discard" class="stack" data-bulk="'+(bulk?'on':'off')+'">'+
      '<button type="submit" class="soft recruit-bulk-submit" disabled>批量摒弃选中</button><div class="recruit-list">'+cards.map(card=>
      '<article class="recruit-card stack" data-card="'+html(card.id)+'">'+
      (card.batchId===latestBatch && cards[0]===card?'<small>本批新秀优先</small>':'')+cardFace(card)+
      '<div class="buttons">'+btn('r-select','查看签约','primary','data-id="'+html(card.id)+'"')+
      btn('r-discard-one','摒弃此人','soft','data-id="'+html(card.id)+'"')+'</div>'+
      '<label class="recruit-select"><input type="checkbox" name="candidate" value="'+html(card.id)+'"> 选入批量摒弃'+
      '<span class="visually-hidden"> '+html(card.athlete.name)+'</span></label></article>').join('')+
      '</div></form>':'<p>当前没有符合条件的候选。</p>')+
    (filtered.length>pageSize?'<div class="buttons">'+btn('r-page','上一页','soft','data-page="'+(pageIndex-1)+'" '+(pageIndex===0?'disabled':''))+
      btn('r-page','下一页','soft','data-page="'+(pageIndex+1)+'" '+((pageIndex+1)*pageSize>=filtered.length?'disabled':''))+'</div>':'')+'</section>';
}
