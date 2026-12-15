import { managementForecast } from '../../src/athletics-preview/management.js';
import { controlledAthletes } from '../../src/athletics-preview/club-program.js';
import { releaseExposure } from './management-ui.js';
import { readCareerRecords, readLegacyHistory, readRetirementArchive, retirementAvailability, successionOpportunity } from '../../src/athletics-preview/legacy.js';
import { describeWeek,WEEKS_PER_SEASON } from '../../src/core/time.js';
import { btn, html, labels, opt } from './ui-parts.js';
import { honourArt } from './career-art.js';

const awardNames={rookie:'最佳新秀',improved:'进步球员',club:'最佳俱乐部'};
const formatDay=week=>{
  const date=describeWeek(week);
  return `第 ${date.season} 季 · 第 ${date.weekOfSeason} 周`;
};
const ratio=value=>value===null?'—':Math.round(value*100)+'%';

export const successorDate=option=>formatDay(option.bornAtWeek+16*WEEKS_PER_SEASON);

function retirementNotice(trial,id) {
  const {state}=trial;
  const forecast=managementForecast(state);
  const succession=successionOpportunity(state);
  const last=trial.profile?.source && controlledAthletes(state,trial.profile.source.context).length===1;
  const wait=succession?.predecessor.id===id && succession.age<16;
  return (last?'<p>这是最后一名现役球员。建议先签下一名新秀。</p>':'')+
    (wait?'<p>下一代到'+successorDate(succession)+'才满 16 岁，退役不会提前开放传承。</p>':'')+
    (forecast?releaseExposure(state,id,forecast,true):'');
}

export function athleteLegacyView(trial,id,history=readCareerRecords(trial.state,id)) {
  const state=trial.state;
  if (!history) return '';
  const {record,numberOneWeeks,opponents}=history;
  const retirement=readRetirementArchive(state,id);
  return `<section class="card stack"><h2>${retirement?'退役纪念':'生涯成绩'}</h2>
    ${retirement?`<p>${html(formatDay(retirement.retiredAtWeek))} · ${retirement.ageYears} 岁退役</p>`:''}
    <div class="condition"><div><b>${record.wins}胜 ${record.losses}负</b><small>已决正式赛</small></div>
      <div><b>${ratio(record.winRate)}</b><small>胜率</small></div><div><b>${numberOneWeeks}</b><small>世界第一周数</small></div></div>
    ${opponents.length?`<details><summary>交手与宿敌</summary><ul class="reward-rows">${opponents.map(row=>`<li><span class="pill">${labels[row.category]}</span>
      <div><b>${html(row.names.join(' / '))}</b><small>${row.wins}胜 ${row.losses}负 · 胜率 ${ratio(row.winRate)}
        ${row.rank?' · 当前第 '+row.rank+' 名':''}${row.finals?' · '+row.finals+' 次决赛':''}</small>
        <small>${html(formatDay(row.lastPlayed.absoluteWeek))} · ${html(row.matches.at(-1).label)}</small></div>
      ${row.rival?'<span class="pill gold">宿敌</span>':''}</li>`).join('')}</ul></details>`:'<p class="muted">正式上场后会留下交手记录。</p>'}
    ${history.honours.length?`<details><summary>奖牌与历届荣誉</summary><ul class="reward-rows">${history.honours.map(row=>`<li>
      <span class="pill${row.kind==='champion'&&!row.voidedAt?' gold':''}">${honourArt(row)}${row.voidedAt?'已撤销':row.kind==='champion'?'冠军':row.kind==='bronze'?'铜牌':'亚军'}</span>
      <div><b>${html(row.label)}</b><small>${html(formatDay(row.at.absoluteWeek))}${row.category?' · '+labels[row.category]:''}</small></div></li>`).join('')}</ul></details>`:''}
    ${!state.program?.operations?.management?.crisis.ended&&!retirementAvailability(state,id)?`<details><summary>生涯决定</summary><p class="muted">退役会结束球员合约、移除阵容和搭档，并保留正式档案。</p>
      ${retirementNotice(trial,id)}
      ${btn('legacy-retire','结束选手生涯','quiet',`data-id="${html(id)}"`)}</details>`:''}</section>`;
}

function entrantNames(entities) {
  const names=new Map(entities.athletes.map(row=>[row.id,row.name]));
  for (const pair of entities.pairs) names.set(pair.id,pair.athleteIds.map(id=>names.get(id)).join(' / '));
  return names;
}

function annualResults(state,ranking,names=entrantNames(state.development.career.entities)) {
  // W53 publishes the table through W52. Suppress the provisional list only
  // while a live career is between those operations, never for old archives.
  const end=ranking.season*WEEKS_PER_SEASON;
  const latest=state.rankings?.publications?.at(-1);
  if (!ranking.publicationId && state.clock.absoluteWeek===end+1 &&
      latest?.week===end && latest.asOfWeek===end-1 && !state.program?.operations?.management?.crisis?.ended) {
    return `<div data-season="${ranking.season}"><p class="muted">第 ${ranking.season} 赛季年终榜尚未发布，年度评选暂未公布。</p></div>`;
  }
  const clubs=new Map(state.development.career.entities.clubs.map(row=>[row.id,row.name]));
  return `<div data-season="${ranking.season}">
      <ul class="reward-rows">${ranking.honorees.map(row=>`<li><span class="pill gold">${html(awardNames[row.kind]??labels[row.category]+'最佳')}</span>
        <b>${html(row.clubId?clubs.get(row.clubId):row.athleteIds.map(id=>names.get(id)).join(' / '))}</b></li>`).join('')||'<li>本季暂无可评选记录。</li>'}</ul>
      ${ranking.yearEndLeaders.length?`<h3>年终世界第一</h3><ul class="fact">${ranking.yearEndLeaders.map(row=>
        `<li>${labels[row.category]} · ${html(names.get(row.entrantId))} · ${row.points.toLocaleString('zh-CN')} 分</li>`).join('')}</ul>`:''}</div>`;
}

function validSeason(state,season) {
  return Number.isSafeInteger(season) && season>=1 && season<describeWeek(state.clock.absoluteWeek).season;
}

// The panel belongs to this render only. Keep the user's filters, focus and
// expanded sections intact; revisiting a season only reveals its cached rows.
export function selectAnnualSeason(state,picker) {
  const season=Number(picker.value);
  if (!validSeason(state,season)) return;
  const box=picker.closest('[data-annual-review]')?.querySelector('[data-annual-results]');
  if (!box) return;
  const key=String(season);
  if (![...box.children].some(row=>row.dataset.season===key)) {
    const {selected}=readLegacyHistory(state,{season});
    if (selected?.season!==season) return;
    box.insertAdjacentHTML('beforeend',annualResults(state,selected));
  }
  for (const row of box.children) row.hidden=row.dataset.season!==key;
}

export function worldLegacyView(trial,season) {
  const {state}=trial;
  const history=readLegacyHistory(state,{season:validSeason(state,season)?season:undefined});
  const names=entrantNames(state.development.career.entities);
  const best=(label,row)=>row?`<small>${label} · ${row.value} · ${html(row.entrantIds.map(id=>names.get(id)??'历史选手').join('、'))}</small>`:'';
  const ranking=history.selected;
  const closed=history.current-1;
  const selector=closed>1?`<label>回顾赛季<select id="legacy-season">
    ${opt(Array.from({length:closed},(_,i)=>[String(closed-i),`第 ${closed-i} 赛季`]),String(ranking.season))}
    </select></label>`:ranking?`<p class="eyebrow">第 ${ranking.season} 赛季</p>`:'';
  return `<section class="card stack"><h2>羽坛历史</h2>
    <details data-annual-review><summary>年度评选与年终榜首</summary>${selector}
      <div data-annual-results aria-live="polite">${ranking?annualResults(state,ranking,names):
        '<p class="muted">年度评选在赛季结束后公布。</p>'}</div></details>
    <details><summary>五项纪录</summary><ul class="reward-rows">${history.records.map(row=>`<li>
      <span class="pill">${labels[row.category]}</span><div>${best('重大赛事冠军',row.majorTitles)}${best('世界第一周数',row.numberOneWeeks)}
        ${best('最长连胜',row.streak)}${!row.majorTitles&&!row.numberOneWeeks&&!row.streak?'<small>暂无正式纪录</small>':''}</div></li>`).join('')}</ul></details>
    <details><summary>重大赛事历届冠军</summary><ul class="reward-rows">${history.recentMajorTitles.slice(0,20).map(row=>
      `<li><span class="pill gold">${row.category?labels[row.category]:'团体'}</span>
      <div><b>${html(row.label)}</b><small>${html(formatDay(row.at.absoluteWeek))} · ${html(names.get(row.entrantId)??row.athleteIds.map(id=>names.get(id)).join(' / '))}</small></div>
      ${row.voidedAt?'<span class="pill">已撤销</span>':''}</li>`).join('')||'<li>当前没有重大赛事冠军纪录。</li>'}</ul></details>
    <details><summary>名人堂与退役档案</summary>${history.hall.length?`<ul class="reward-rows">${history.hall.map(row=>
      `<li><span class="pill gold">名人堂</span><div><b>${html(row.name)}</b><small>${html(row.reasons.join(' · '))}</small></div>
      ${btn('athlete','档案','soft',`data-from="world" data-id="${html(row.athleteId)}"`)}</li>`).join('')}</ul>`:
      '<p class="muted">达到多项生涯门槛的退役球员会入选名人堂。</p>'}
    ${history.retired.length?`<ul class="reward-rows">${history.retired.slice(0,12).map(row=>`<li><span class="pill">退役</span>
      <div><b>${html(row.snapshot.name)}</b><small>${html(formatDay(row.retiredAtWeek))} · ${row.ageYears} 岁</small></div>
      ${btn('athlete','档案','soft',`data-from="world" data-id="${html(row.athleteId)}"`)}</li>`).join('')}</ul>`:''}</details></section>`;
}
