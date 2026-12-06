import { summarizeRatings } from '../../src/core/attributes.js';
import { html,labels,portrait } from './ui-parts.js';

const projects=(values,empty)=>html(values?.map(key=>labels[key]).join('／')||empty);

export function playerInformation(row,{portraitId=row.athlete.id,showAssigned=true,full=false}={}) {
  const {athlete,specialties,assigned,condition,pairs,locked}=row;
  const male=athlete.sex==='male';
  const detail=full && (pairs?.length || locked);
  return `<span class="player-id">${portrait(portraitId)}<strong>${html(athlete.name)}</strong>
    <span class="sex-symbol" role="img" aria-label="${male?'男子':'女子'}">${male?'♂':'♀'}</span></span>
    <span class="player-projects"><span>擅长 <b>${projects(specialties,'未标注')}</b></span>
      ${showAssigned?`<span>阵容 <b>${projects(assigned,'后备')}</b></span>`:''}</span>
    <span class="player-metrics"><span>能力 <b>${summarizeRatings(athlete.ratings)}</b></span>
      ${condition?`<span>体能 <b>${Math.round(condition.energy)}</b></span>`:''}</span>
    ${detail?`<small class="player-detail">${locked?'已锁定参赛':''}${pairs?.length?
      (locked?' · ':'')+'搭档 '+html(pairs.map(pair=>labels[pair.category]+' '+pair.partner).join('／')):''}</small>`:''}`;
}

export function playerButton(row,action,{extra='',full=false,showAssigned=true}={}) {
  return `<button type="button" class="player-row" data-action="${action}" data-id="${html(row.athlete.id)}" ${extra}>
    ${playerInformation(row,{full,showAssigned})}</button>`;
}

export function choiceList({choices,excluded=[],action,label='按姓名筛选',empty='没有合适人选。'}) {
  const cards=(items,allowed)=>items.map(item=>
    `<li data-player-search="${html(item.rows.map(row=>row.athlete.name).join(' '))}">${allowed?
      `<button type="button" class="player-choice" data-action="${action}" data-id="${html(item.id)}">
        ${item.rows.map(row=>`<span class="player-row">${playerInformation(row,{full:true})}</span>`).join('')}
        ${item.note?`<span class="choice-note">${html(item.note)}</span>`:''}</button>`:
      `<div class="player-choice ineligible">${item.rows.map(row=>`<span class="player-row">${playerInformation(row,{full:true})}</span>`).join('')}
        <span class="choice-note">${html(item.reason)}</span></div>`}</li>`).join('');
  return `<section class="stack" data-player-choices><label>${html(label)}<input type="search" data-choice-query></label>
    ${choices.length?`<ul class="player-choices">${cards(choices,true)}</ul><p data-choice-empty hidden>没有符合筛选的人选。</p>`:`<p>${html(empty)}</p>`}
    ${excluded.length?`<details><summary>查看不可选人选（${excluded.length}）</summary><ul class="player-choices">${cards(excluded,false)}</ul></details>`:''}</section>`;
}

export const closePicker=()=>`<form method="dialog"><button class="quiet">返回</button></form>`;
