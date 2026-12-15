import { ageYears,summarizeRatings,STARTER_PARAMETERS } from '../../src/core/attributes.js';
import { recruitSpecialties } from '../../src/athletics-preview/recruitment.js';
import { html,labels,portrait } from './ui-parts.js';

const projects=values=>html(values?.map(key=>labels[key]).join(' · ')||'');
export function sexSymbol(sex) {
  const male=sex==='male';
  return `<svg class="sex-symbol" viewBox="0 0 16 16" role="img" aria-label="${male?'男子':'女子'}"><g fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${male?'<circle cx="6.2" cy="9.8" r="3.7"/><path d="M8.8 7.2 13 3m-4 0h4v4"/>':'<circle cx="8" cy="5.6" r="3.7"/><path d="M8 9.3v5m-2.5-2.4h5"/>'}</g></svg>`;
}

// Keep the original scout interval; neither the hidden talent vector nor a
// grade's theoretical band belongs on a player card.
const scoutInputs=Object.keys(STARTER_PARAMETERS.talent);
export function estimatedPotential({talent}) {
  const scores=scoutInputs.map(key=>talent?.[key]);
  if (!scores.every(value=>Number.isFinite(value)&&value>=0&&value<=100)) return '';
  const mid=Math.round(scores.reduce((sum,value)=>sum+value,0)/scores.length/5)*5;
  return Math.max(0,mid-7)+'–'+Math.min(100,mid+7);
}

// Fixed marks, not a count of stars. Only authenticated card/contract origin sets this.
const emblems={
  R:'M2 4h12v4l-6 5-6-5z',
  SR:'M1 3l7 2 7-2-2 4-5 2-5-2zM4 9l4 2 4-2-4 5z',
  SSR:'M8 0l2.3 5.7L16 8l-5.7 2.3L8 16l-2.3-5.7L0 8l5.7-2.3z',
  UR:'M1 3l4 3 3-5 3 5 4-3-2 8H3zM3 12h10v2H3z'
};
function careerSummary(rankings,honours) {
  const best=field=>rankings.reduce((first,row)=>{
    const n=row[field]?.position;
    return Object.hasOwn(labels,row.category) && Number.isSafeInteger(n) && n>0 && (!first||n<first[field].position) ? row : first;
  },null);
  const current=best('current');
  const rank=current??best('best');
  const position=rank?labels[rank.category]+(current?' · 当前第 '+current.current.position:' · 最高第 '+rank.best.position)+' 名':'';
  const totals=['champion','runner-up','bronze'].flatMap((kind,i)=>{
    const count=honours.filter(row=>row.kind===kind&&!row.voidedAt).length;
    return count?[['冠军 ','亚军 ','铜牌 '][i]+count]:[];
  });
  return position||totals.length ? `<span class="player-record">${position?`<b>${position}</b>`:''}
    ${totals.length?`<span>${totals.join(' · ')}</span>`:''}</span>` : '';
}

export function playerCard({athlete,specialties},{prospect,week,deadline,signature,friend,body='',rankings=[],honours=[]}={}) {
  const source=prospect??(athlete.id && signature?.athleteId===athlete.id ? signature?.source : null);
  const grade=source?.rarity;
  const known=Object.hasOwn(emblems,grade);
  const estimate=known?estimatedPotential(athlete):'';
  const age=prospect&&Number.isSafeInteger(athlete.bornAtWeek)&&Number.isSafeInteger(week)&&week>0&&week>=athlete.bornAtWeek?
    ageYears(athlete.bornAtWeek,week)+' 岁':'';
  const mark=known?`<span class="player-grade" role="img" aria-label="初始招募 ${grade}">
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="${emblems[grade]}"/></svg><b>${grade}</b></span>`:'';
  const node=prospect?'span':'div';
  const title=prospect?'span':'h1';
  const pid=prospect?.id??athlete.id;
  const name=html(athlete.name);
  const sex=['female','male'].includes(athlete.sex)?sexSymbol(athlete.sex):'';
  // Only the immutable story template can supply an old scout recommendation.
  // Re-running the rule on current ratings would rewrite it after training.
  const storyAdvice=!prospect && !specialties?.length && known && friend?.id && source.storyId===friend.id &&
    grade===friend.rarity && summarizeRatings(friend.ratings)!=null ? recruitSpecialties(friend.ratings,friend.sex) : null;
  const events=projects((storyAdvice??specialties)?.filter(key=>Object.hasOwn(labels,key)));
  const scope=prospect?(athlete.specialties==null && events?'推荐 · ':''):(storyAdvice?'球探推荐 · ':'擅长项目 · ');
  const rating=summarizeRatings(athlete.ratings);
  return `<${node} class="player-card ${prospect?'scout-card':'career-card'}"${known?` data-grade="${grade}"`:''}
      ${prospect?`id="prospect-${html(pid)}"`:''}>
    <span class="player-face"><span class="player-portrait" aria-hidden="true">${portrait(pid)}<span>${html(Array.from(athlete.name??'')[0]??'')}</span></span>
      ${mark}${age?`<small class="player-age">${age}${prospect.storyId?' · 好友':''}</small>`:''}</span>
    <${title} class="tile-name">${prospect?'':`<span class="player-flag"><span data-association="${html(pid)}" hidden></span></span>`}<span>${name}</span>${sex}</${title}>
    ${body?`<span class="player-body">${html(body)}</span>`:''}
    ${events||known||prospect?`<span class="player-specialty">${scope}${events||'暂无记录'}</span>`:''}
    <span class="player-stats"><span>能力 <b>${rating??'未记录'}</b></span>${estimate?`<span>潜力估计 <b>${estimate}</b></span>`:''}</span>
    ${prospect?`<small class="player-deadline">${html(deadline)}到期</small>`:careerSummary(rankings,honours)}
  </${node}>`;
}

export function playerInformation(row,{portraitId=row.athlete.id,showAssigned=true,showEnergy=true,full=false}={}) {
  const {athlete,specialties,assigned,condition,pairs,locked}=row;
  const detail=full && (pairs?.length || locked);
  return `<span class="player-id">${portrait(portraitId)}<strong>${html(athlete.name)}</strong>
    ${sexSymbol(athlete.sex)}</span>
    <span class="player-projects">${showAssigned?`<span class="actual-projects" aria-label="实际阵容">${assigned?.length?assigned.map(key=>`<b class="assignment-tag">${labels[key]}</b>`).join(''):'<span class="reserve-tag">未分配</span>'}</span>`:''}
      ${specialties?.length?`<small>擅长 ${projects(specialties)}</small>`:''}</span>
    <span class="player-metrics"><span>能力 <b>${summarizeRatings(athlete.ratings)}</b></span>
      ${condition&&showEnergy?`<span>体能 <b>${Math.round(condition.energy)}</b></span>`:''}</span>
    ${detail?`<span class="player-detail">${locked?'<small class="locked-tag">赛事锁定</small>':''}${pairs?.map(pair=>`<small>${labels[pair.category]}搭档 <b>${html(pair.partner)}</b></small>`).join('')??''}</span>`:''}`;
}

export function playerButton(row,action,{extra='',full=false,showAssigned=true}={}) {
  return `<button type="button" class="player-row" data-action="${action}" data-id="${html(row.athlete.id)}" ${extra}>
    ${playerInformation(row,{full,showAssigned})}</button>`;
}

export function choiceList({choices,excluded=[],action,label='按姓名筛选',empty='没有合适人选。',showEnergy=action==='entry-choice'}) {
  const cards=(items,allowed)=>items.map(item=>
    `<li data-player-search="${html(item.rows.map(row=>row.athlete.name).join(' '))}">${allowed?
      `<button type="button" class="player-choice" data-action="${action}" data-id="${html(item.id)}">
        ${item.rows.map(row=>`<span class="player-row">${playerInformation(row,{full:true,showEnergy})}</span>`).join('')}
        ${item.note?`<span class="choice-note">${html(item.note)}</span>`:''}</button>`:
      `<div class="player-choice ineligible">${item.rows.map(row=>`<span class="player-row">${playerInformation(row,{full:true,showEnergy})}</span>`).join('')}
        <span class="choice-note">${html(item.reason)}</span></div>`}</li>`).join('');
  const filter=choices.length+excluded.length>1?
    `<label>${html(label)}<input type="search" data-choice-query></label>`:'';
  return `<section class="stack" data-player-choices>${filter}
    ${choices.length?`<ul class="player-choices">${cards(choices,true)}</ul><p data-choice-empty hidden>没有符合筛选的人选。</p>`:`<p>${html(empty)}</p>`}
    ${excluded.length?`<details><summary>查看不可选人选（${excluded.length}）</summary><ul class="player-choices">${cards(excluded,false)}</ul></details>`:''}</section>`;
}

export const closePicker=()=>`<form method="dialog"><button class="quiet">返回</button></form>`;
