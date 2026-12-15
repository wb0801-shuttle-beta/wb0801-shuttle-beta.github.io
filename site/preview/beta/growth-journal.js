// Use the settled week ledger, not a projection or an assumed 52 unbroken
// training weeks. AI histories may omit unchanged attributes.
import { ATTRIBUTE_DICTIONARY, RATING_SCALE } from '../../src/core/attributes.js';
import { TRAINING_DIRECTIONS } from '../../src/training/conditioning.js';
import { describeWeek } from '../../src/core/time.js';
import { html } from './ui-parts.js';

const scale=RATING_SCALE.ticksPerPoint;
const name=key=>ATTRIBUTE_DICTIONARY[key]?.name??({reserve:'恢复体能',deload:'减轻疲劳'})[key]??key;
const fmt=(k,v)=>html(name(k))+' '+(v>0?'+':'')+(v/scale).toFixed(3);
function net(rows){
  const totals=new Map();
  for(const row of rows)for(const [k,{delta}] of Object.entries(row.changes)){
    if(delta)totals.set(k,(totals.get(k)??0)+Math.round(delta*scale));
  }
  return [...totals].filter(([,v])=>v).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
}

export function growthJournal(history){
  const seasons=new Map();
  for(const row of history){
    const {season}=describeWeek(row.week);
    if(!seasons.has(season))seasons.set(season,[]);
    seasons.get(season).push(row);
  }
  return '<details class="card growth-journal"><summary>成长与训练记录</summary>'+
    ([...seasons].reverse().map(([season,rows])=>{
      const changes=net(rows);
      const matches=rows.reduce((sum,row)=>sum+row.matchCount,0);
      const focus=changes.length?'变化最大 · '+fmt(...changes[0]):'能力维持';
      return '<details data-journal="'+season+'" name="training-years"><summary><b>第 '+season+' 赛季</b>'+
        '<span>'+rows.length+' 周 · '+matches+' 场</span><small>'+focus+'</small></summary><div></div></details>';
    }).join('')||'<p class="muted">暂无已确认周报。</p>')+'</details>';
}

// Only materialize a single season on disclosure. No extra save data, no
// writes, and no assumptions about the first week of a signing or retirement.
export function seasonWeeks(receipts,id,season){
  const rows=[];
  for(const receipt of receipts){
    const date=describeWeek(receipt.absoluteWeek);
    if(date.season!==season)continue;
    const effect=receipt.effects.find(e=>e.athleteId===id);
    if(!effect)continue;
    const {plan,matchCount}=effect;
    const title=!plan?'未安排专项':plan.direction==='recovery'?html(name(plan.focus)):
      html(TRAINING_DIRECTIONS[plan.direction].label+'／'+name(plan.focus));
    const values=net([effect]);
    const lead=values.length?fmt(...values[0]):'能力维持';
    const tail=values.slice(1).map(([k,v])=>fmt(k,v)).join('、');
    const line='第 '+date.weekOfSeason+' 周 · '+title+'<small>'+matchCount+' 场 · '+lead+'</small>';
    rows.push('<li>'+(tail?'<details><summary>'+line+'</summary><p class="muted">'+tail+'</p></details>':line)+'</li>');
  }
  return rows.length?'<ul class="fact">'+rows.reverse().join('')+'</ul>':'';
}
