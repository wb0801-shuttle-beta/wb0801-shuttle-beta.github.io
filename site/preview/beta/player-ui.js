import { summarizeRatings } from '../../src/core/attributes.js';
import { html,labels,portrait } from './ui-parts.js';

const projects=values=>html(values?.map(key=>labels[key]).join(' · ')||'');
export function sexSymbol(sex) {
  const male=sex==='male';
  return `<svg class="sex-symbol" viewBox="0 0 16 16" role="img" aria-label="${male?'男子':'女子'}"><g fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${male?'<circle cx="6.2" cy="9.8" r="3.7"/><path d="M8.8 7.2 13 3m-4 0h4v4"/>':'<circle cx="8" cy="5.6" r="3.7"/><path d="M8 9.3v5m-2.5-2.4h5"/>'}</g></svg>`;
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
  return `<section class="stack" data-player-choices><label>${html(label)}<input type="search" data-choice-query></label>
    ${choices.length?`<ul class="player-choices">${cards(choices,true)}</ul><p data-choice-empty hidden>没有符合筛选的人选。</p>`:`<p>${html(empty)}</p>`}
    ${excluded.length?`<details><summary>查看不可选人选（${excluded.length}）</summary><ul class="player-choices">${cards(excluded,false)}</ul></details>`:''}</section>`;
}

export const closePicker=()=>`<form method="dialog"><button class="quiet">返回</button></form>`;
