// Present only a settled effect belonging to this athlete and week. The current
// editor's preview is deliberately independent of the previous week's receipt.
import { ATTRIBUTE_DICTIONARY, ATTRIBUTE_KEYS, isCareerRating, ratingToTicks, RATING_SCALE } from '../../src/core/attributes.js';
import { TRAINING_INTENSITIES } from '../../src/training/conditioning.js';
import { trainingIcon } from './training-art.js';
import { describeWeek } from '../../src/core/time.js';
import { html } from './ui-parts.js';

const attribute=key=>ATTRIBUTE_DICTIONARY[key]?.name;
const sources={training:'专项训练',match:'比赛',age:'年龄变化',disuse:'缺练',injury:'伤病'};
const nature={
  smash:'后场下压更有威胁',netPlay:'网前手感更细腻',control:'落点控制更准',
  defense:'接杀和过渡更稳',drive:'平抽挡更利落',deception:'出手意图更难判断',
  explosiveness:'第一步启动更快',footwork:'急停、回位更顺',stamina:'更能应付长回合',
  shotAwareness:'更善于发现空档',adaptability:'更能跟上对手的变奏',consistency:'连续回球更稳',
  composure:'关键分更沉着',serve:'发球线路更好控制',returnServe:'接发抢点更有把握',
};

export function practiceTitle(plan) {
  if (!plan) return '未安排训练';
  if (plan.direction==='recovery') return plan.focus==='reserve'?'恢复体能':'缓解疲劳';
  if (plan.intensity==='rest') return '休息恢复';
  return attribute(plan.focus)+'专项';
}

// Same per-athlete calculation as the settlement. This modifies stimulus,
// not the resulting rating or the chance of a breakthrough.
export function trainingSupportText(factor,id,plan) {
  if(!factor || !plan) return '';
  const support=factor(id,plan);
  const percent=n=>Number((100*n).toFixed(2))+'%';
  return [plan.direction!=='recovery' && support?.stimulusBonus>0?
    '训练刺激 +'+percent(support.stimulusBonus):'',
    support?.recoveryBonus>0?'周末恢复支持 '+percent(support.recoveryBonus):''].filter(Boolean).join(' · ');
}

export function practiceCue(plan) {
  const title=practiceTitle(plan);
  const note=plan.direction==='recovery' ? '留出恢复时间，不练专项。' : plan.intensity==='rest' ?
    '恢复强度不会练专项。要练'+attribute(plan.focus)+'，请选择轻量或以上。' : ATTRIBUTE_DICTIONARY[plan.focus].training;
  return trainingIcon(plan)+'<div><strong>本周计划 · '+title+'</strong><small>'+html(note)+'</small></div>';
}

export function topGain(effect) {
  let best=null;
  for (const key of ATTRIBUTE_KEYS) {
    const change=effect?.changes?.[key];
    if (change?.delta>0 && change.after>change.before && (!best || change.delta>best.delta)) best={key,...change};
  }
  return best;
}

export function gainTitle(best) {
  if(!best)return '';
  return attribute(best.key)+(Math.floor(best.after)>Math.floor(best.before)?' 升至 '+Math.floor(best.after):' ↑');
}

export function weekSpotlight(effect,best) {
  const plan=effect.plan;
  const matches=trained(effect) && plan.focus===best.key && best.mainSource==='training';
  return matches ? practiceTitle(plan)+' · '+nature[best.key] :
    practiceTitle(plan)+' · '+attribute(best.key)+(best.mainSource==='match'?'从比赛中提升':'有进步');
}

const labelFor=plan=>practiceTitle(plan)+(plan && plan.intensity!=='rest'?' · '+TRAINING_INTENSITIES[plan.intensity].label:'');
export function growthTrack(best,week){
  // The bar spans one real point, not a fictional training tier or XP system.
  const base=best.after===100 ? 99 : Math.floor(best.after);
  return `<div class="training-track" data-highlight="${best.key}">
    <label>${attribute(best.key)} ${best.before} → <b data-growth-week="${week}" data-before="${best.before}">${best.after}</b></label>
    <meter min="${base}" max="${base+1}" value="${best.after}" aria-label="${attribute(best.key)}：${best.after}，目标 ${base+1}"></meter>
    <span>${base+1}</span></div>`;
}

// Receipts are contiguous, starting at the development ledger's firstWeek.
// A new signing may begin much later. Take exactly that athlete's first
// before-value, never today's roster or an arbitrary earlier player's data.
// Two endpoint lookups, not an entire career replay, even in a late save.
export function growthFacts(effect,ledger) {
  const {firstWeek,lastAppliedWeek}=effect.development??{};
  const offset=firstWeek-ledger?.firstWeek;
  const receipt=Number.isSafeInteger(offset)&&offset>=0 && firstWeek>=1 && firstWeek<=lastAppliedWeek ?
    ledger.receipts?.[offset] : null;
  const first=receipt?.absoluteWeek===firstWeek && receipt?.effects?.find(row=>
    row.athleteId===effect.athleteId && row.development?.firstWeek===firstWeek &&
    row.development.lastAppliedWeek===firstWeek);
  const delta=(a,b)=>(ratingToTicks(b)-ratingToTicks(a))/RATING_SCALE.ticksPerPoint;
  const skills=[];
  for (const key of ATTRIBUTE_KEYS) {
    const change=effect.changes?.[key];
    if (!change || !isCareerRating(change.before)||!isCareerRating(change.after)) continue;
    const {after,before,mainSource}=change;
    const start=first?.changes?.[key]?.before;
    const goal=after===RATING_SCALE.max?null:Math.floor(after)+1;
    skills.push({key,after,before,mainSource,goal,weekly:delta(before,after),
      gap:goal===null?null:delta(after,goal),net:isCareerRating(start)?delta(start,after):null});
  }
  return {skills,startWeek:first?firstWeek:null,
    milestones:skills.filter(s=>Math.floor(s.after)>Math.floor(s.before))};
}

export function trained(effect) {
  const plan=effect?.plan;
  return Boolean(plan && plan.intensity!=='rest' && plan.direction!=='recovery' &&
    ATTRIBUTE_KEYS.includes(plan.focus) && effect.load?.training>0);
}

const signed=n=>n===null?'—':(n>0?'+':'')+n.toFixed(3);
function shortDate(week) {
  const date=describeWeek(week);
  return '第'+date.season+'季第'+date.weekOfSeason+'周';
}

function progress(skill,week) {
  const {net,gap,goal,weekly}=skill;
  return '<div class="drill-progress">'+growthTrack(skill,week)+
    '<div class="drill-deltas"><span>当周 <b data-growth-weekly="'+weekly+'">'+signed(weekly)+'</b></span>'+
    (net===null?'<span>累计起点未记录</span>':'<span>累计 <b data-growth-net="'+net+'">'+signed(net)+'</b></span>')+
    '<span>'+(gap===null?'已达上限':'距 '+goal+' 差 '+gap.toFixed(3))+'</span></div></div>';
}

// Read at most three extra weeks; never scan a long career on render.
// Past that bound, state only the verified window rather than a fake streak.
function repeatMark(effect,ledger) {
  if (!trained(effect)||!ledger?.receipts) return '';
  const {firstWeek,lastAppliedWeek}=effect.development;
  let count=1;
  while(count<4 && lastAppliedWeek-count>=firstWeek) {
    const week=lastAppliedWeek-count;
    const receipt=ledger.receipts[week-ledger.firstWeek];
    if (receipt?.absoluteWeek!==week) break;
    const earlier=receipt.effects?.find(r=>r.athleteId===effect.athleteId);
    if (!trained(earlier) || earlier.plan.focus!==effect.plan.focus ||
        earlier.development?.firstWeek!==firstWeek || earlier.development.lastAppliedWeek!==week) break;
    count++;
  }
  if (count<2) return '';
  const label=count===4?'近 4 周都练'+attribute(effect.plan.focus):attribute(effect.plan.focus)+'连练 '+count+' 周';
  return '<small class="drill-repeat">'+label+'</small>';
}

function drillScene(effect) {
  if (!trained(effect)) return trainingIcon(null);
  const id=html(effect.athleteId);
  return '<span class="drill-scene" data-drill="'+id+'" data-focus="'+effect.plan.focus+'" aria-hidden="true">'+
    trainingIcon(effect.plan)+'</span>';
}

export function trainingMoment(effect,report,ledger) {
  if (!effect || !report || effect.athleteId!==report.athleteId ||
      effect.development?.lastAppliedWeek!==report.week) return '';
  const {plan}=effect, best=topGain(effect), active=trained(effect);
  const {skills,milestones,startWeek}=growthFacts(effect,ledger);
  const featured=skills.find(s=>s.key===best?.key) ?? (active&&skills.find(s=>s.key===plan.focus));
  const advice=({'injury-recovery':'先养伤，别急着加量。','gradual-return':'刚回到训练场，先从轻量练习开始。',
    'reduce-load':'建议减量或恢复。'})[report.advice];
  const title=best ? (best.mainSource==='match'?'比赛 · ':'')+nature[best.key] :
    report.declined.length?'留意'+attribute(report.declined[0].attribute)+'的变化':'能力保持稳定';
  const note=active ? ATTRIBUTE_DICTIONARY[plan.focus].training :
    plan && plan.direction!=='recovery' && plan.intensity!=='rest'?'本次未练专项':'';
  const activity=active || !plan || plan.direction==='recovery' || plan.intensity==='rest'?labelFor(plan):'未完成专项';
  const changes=skills.filter(row=>row.weekly!==0 || row.net);
  const lines=changes.map(row=>'<li data-skill="'+row.key+'"><span><b>'+attribute(row.key)+'</b> '+
    (row.weekly?sources[row.mainSource]??'':'')+'</span><span>'+row.before+' → '+row.after+'</span><b>'+signed(row.net)+'</b></li>').join('');
  const steps=milestones.map(row=>'<strong>'+gainTitle(row)+'</strong>').join('');
  return `<div class="training-moment">${drillScene(effect)}<div>
    <small>上周 · ${html(activity)}${effect.matchCount?' · 出赛 '+effect.matchCount+' 场':''}</small>
    <strong>${title}</strong><p>${note}${note&&advice?'。':''}${advice??''}</p></div></div>
    ${steps?'<div class="drill-medals"><span>能力突破</span>'+steps+'</div>':''}
    ${featured?progress(featured,report.week):''}
    <details class="training-details"><summary>成长记录 · ${shortDate(report.week)} ${repeatMark(effect,ledger)}</summary>
      <p>${startWeek?'累计自'+shortDate(startWeek)+'起，计入比赛等所有变化。':'累计起点未记录，只显示当周变化。'}</p>
      ${lines?'<ul class="drill-log"><li><span>能力 / 主因</span><span>当周变化</span><span>累计</span></li>'+lines+'</ul>':'<p>暂无能力变化。</p>'}
    </details>`;
}

// Current condition, not previous settlement or the unsaved draft.
export function conditionBands({condition,health}) {
  const bars=[['energy','体能'],['fatigue','疲劳'],['form','状态']].map(([field,label])=>{
    const value=condition[field];
    return '<span data-condition="'+field+'">'+label+' <b>'+Math.round(value)+'</b>'+
      '<meter min="0" max="100" value="'+value+'" aria-label="'+label+' '+value+'"></meter></span>';
  });
  const caution=health?.stage==='active'?'养伤中':health?.stage==='returning'?'恢复训练中':'';
  return '<div class="drill-condition" role="group" aria-label="当前状态">'+bars.join('')+'</div>'+
    (caution?'<small class="drill-health">'+caution+'</small>':'');
}
