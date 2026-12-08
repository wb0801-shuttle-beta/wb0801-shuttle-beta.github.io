import { readCareerRecords, readLegacyHistory, readRetirementArchive, retirementAvailability } from '../../src/athletics-preview/legacy.js';
import { describeWeek } from '../../src/core/time.js';
import { btn, html, labels } from './ui-parts.js';

const awardNames={rookie:'最佳新秀',improved:'进步球员',club:'最佳俱乐部'};
const formatDay=week=>{
  const date=describeWeek(week);
  return `第 ${date.season} 季 · 第 ${date.weekOfSeason} 周`;
};
const ratio=value=>value===null?'—':Math.round(value*100)+'%';

export function athleteLegacyView(trial,id) {
  const state=trial.state;
  const history=readCareerRecords(state,id);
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
    ${history.honours.length?`<details><summary>冠亚军与历届荣誉</summary><ul class="reward-rows">${history.honours.map(row=>`<li>
      <span class="pill${row.kind==='champion'&&!row.voidedAt?' gold':''}">${row.voidedAt?'已撤销':row.kind==='champion'?'冠军':'亚军'}</span>
      <div><b>${html(row.label)}</b><small>${html(formatDay(row.at.absoluteWeek))}${row.category?' · '+labels[row.category]:''}</small></div></li>`).join('')}</ul></details>`:''}
    ${!retirementAvailability(state,id)?`<details><summary>生涯决定</summary><p class="muted">退役会结束球员合约、移除阵容和搭档，并保留正式档案。</p>
      ${btn('legacy-retire','结束选手生涯','quiet',`data-id="${html(id)}"`)}</details>`:''}</section>`;
}

export function worldLegacyView(trial,season) {
  const {state}=trial;
  const history=readLegacyHistory(state,{season});
  const {entities}=state.development.career;
  const names=new Map(entities.athletes.map(row=>[row.id,row.name]));
  for (const pair of entities.pairs) names.set(pair.id,pair.athleteIds.map(id=>names.get(id)).join(' / '));
  const clubs=new Map(entities.clubs.map(row=>[row.id,row.name]));
  const best=(label,row)=>row?`<small>${label} · ${row.value} · ${html(row.entrantIds.map(id=>names.get(id)??'历史选手').join('、'))}</small>`:'';
  const ranking=history.selected;
  return `<section class="card stack"><h2>羽坛历史</h2>
    <details><summary>年度评选与年终榜首</summary>${ranking?`<p class="eyebrow">第 ${ranking.season} 赛季</p>
      <ul class="reward-rows">${ranking.honorees.map(row=>`<li><span class="pill gold">${html(awardNames[row.kind]??labels[row.category]+'最佳')}</span>
        <b>${html(row.clubId?clubs.get(row.clubId):row.athleteIds.map(id=>names.get(id)).join(' / '))}</b></li>`).join('')||'<li>本季暂无可评选记录。</li>'}</ul>
      ${ranking.yearEndLeaders.length?`<h3>年终世界第一</h3><ul class="fact">${ranking.yearEndLeaders.map(row=>
        `<li>${labels[row.category]} · ${html(names.get(row.entrantId))} · ${row.points.toLocaleString('zh-CN')} 分</li>`).join('')}</ul>`:''}`:
      '<p class="muted">年度评选在赛季结束后公布。</p>'}</details>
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
