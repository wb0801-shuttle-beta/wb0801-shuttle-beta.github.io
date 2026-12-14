// A projection, not a second training log: no save/schema writes and no history
// scans on normal renders. Only a deliberate visit reads the selected season.
import { controlledAthletes } from '../../src/athletics-preview/club-program.js';
import { ATTRIBUTE_DICTIONARY } from '../../src/core/attributes.js';
import { DEVELOPMENT_TRIAL } from '../../src/core/development.js';
import { describeWeek, WEEKS_PER_SEASON } from '../../src/core/time.js';
import { createCondition, TRAINING_DIRECTIONS, TRAINING_INTENSITIES } from '../../src/training/conditioning.js';
import { growthFacts, practiceTitle, topGain, trained, weekSpotlight } from './training-story.js';
import { trainingIcon } from './training-art.js';
import { html, btn, portrait } from './ui-parts.js';

const name=key=>ATTRIBUTE_DICTIONARY[key].name;
const signed=value=>value==null?'—':(value>0?'+':'')+value.toFixed(3);
const contribution=micro=>micro==null?'—':(micro>0?'+':'')+micro/DEVELOPMENT_TRIAL.microPerPoint;
const source={training:'专项训练',match:'比赛',age:'年龄变化',disuse:'缺练',injury:'伤病'};

function kindOf(effect) {
  if (!effect.plan) return 'unplanned';
  if (effect.plan.intensity==='rest') return 'rest';
  if (effect.plan.direction==='recovery') return 'recovery';
  return trained(effect)?'practice':'inactive';
}

// Releases and retirement can precede the scheduled end date. Keep a player
// who completed this week but subsequently left, never an unrelated AI player.
function membership(state,context,week,closing) {
  const current=new Set(controlledAthletes(state,context));
  const then=new Set(context.managedAthleteIds);
  for (const c of state.development.career.entities.contracts) {
    if (c.clubId===state.program?.clubId && c.role==='athlete' &&
        c.startsAtWeek<=week && week<c.endsAtWeek) then.add(c.athleteId);
  }
  if ([...then].some(id=>!current.has(id))) {
    for (let i=closing-1;i>=0;i--) {
      const {command,proof}=state.receipts[i];
      if (command.type==='club-management-release') then.delete(proof.athleteId);
      if (command.type==='legacy-retire') then.delete(command.athleteId);
    }
  }
  return {current,then};
}

function openingCondition(trial,effect,previous,week) {
  const {athleteId,development}=effect;
  if (development.firstWeek!==week) {
    return previous?.development?.firstWeek===development.firstWeek?previous.condition:null;
  }
  const {source}=trial.profile;
  const initial=source.genesis.development.development.athletes.find(row=>row.athleteId===athleteId);
  if (initial?.development.firstWeek===week) return initial.condition;
  // Both signing routes initialize from createCondition(). Do not infer an
  // opening condition for an unknown player in a partial/legacy history.
  const p=trial.state.program;
  const signed=p?.signatures?.some(row=>row.athleteId===athleteId) ||
    p?.legacy?.lineage?.some(row=>row.athleteId===athleteId);
  return signed?createCondition():null;
}

export function trainingJournal(trial,week=trial.state.clock.absoluteWeek-1) {
  const {state}=trial, ledger=state.development.development;
  const latest=state.clock.absoluteWeek-1, first=ledger.firstWeek;
  if (!Number.isSafeInteger(week) || week<first || week>latest) return null;
  const receipt=ledger.receipts[week-first];
  if (receipt?.absoluteWeek!==week) return null;
  const closing=state.receipts.findLastIndex(r=>r.command.type==='advance-week' && r.proof.week===week);
  const close=state.receipts[closing];
  // The inner development ledger and outer career have distinct parent revisions.
  if (!close || close.proof.nextWeek!==week+1 || close.transactionId!==receipt.transactionId ||
      close.revision!==receipt.revision) return null;

  const {current,then}=membership(state,trial.profile.source.context,week,closing);
  const roster=new Set([...current,...then]);
  const athletes=new Map(state.development.career.entities.athletes.filter(a=>roster.has(a.id)).map(a=>[a.id,a]));
  const date=describeWeek(week);
  const start=Math.max(first,week-date.weekOfSeason+1);
  const history=new Map();
  // At most 52 settled weeks plus the previous condition at the boundary.
  // One pass per week irrespective of team size, no retained trial or cache.
  for (let w=Math.max(first,start-1);w<=week;w++) {
    const r=ledger.receipts[w-first];
    if (r?.absoluteWeek!==w) return null;
    const effects=new Map();
    for (const e of r.effects) {
      if (then.has(e.athleteId) && e.development?.lastAppliedWeek===w) effects.set(e.athleteId,e);
    }
    history.set(w,effects);
  }
  const rows=[];
  for (const id of roster) {
    const athlete=athletes.get(id);
    if (!athlete) continue;
    const member={id,name:athlete.name,departed:!current.has(id)};
    const effect=history.get(week).get(id);
    if (!effect) {
      const joined=ledger.athletes.find(a=>a.athleteId===id)?.development?.firstWeek;
      rows.push({...member,kind:joined>week?'new':'missing'});
      continue;
    }
    const before=openingCondition(trial,effect,history.get(week-1)?.get(id),week);
    const {skills,milestones,startWeek}=growthFacts(effect,ledger);
    let practiceWeeks=0;
    for (const s of skills) s.trainingMicros=0;
    for (let w=Math.max(start,effect.development.firstWeek);w<=week;w++) {
      const earlier=history.get(w).get(id);
      if (trained(earlier)) practiceWeeks++;
      for (const s of skills) {
        const micro=earlier?.changes[s.key]?.sourceMicros?.training;
        s.trainingMicros=Number.isSafeInteger(micro) && s.trainingMicros!==null?s.trainingMicros+micro:null;
      }
    }
    const best=topGain(effect);
    const feature=milestones[0] ?? skills.find(s=>s.key===best?.key) ??
      (trained(effect)?skills.find(s=>s.key===effect.plan.focus):undefined) ?? skills.find(s=>s.weekly!==0);
    rows.push({...member,kind:kindOf(effect),effect,before,skills,milestones,practiceWeeks,startWeek,best,feature});
  }
  return {week,latest,first,...date,rows};
}

function activity(row) {
  const {effect,kind}=row;
  const plan=effect.plan;
  const label=kind==='rest'?'休息'+(plan.direction==='recovery'?' · '+practiceTitle(plan):''):
    kind==='recovery'?'恢复 · '+practiceTitle(plan)+' · '+TRAINING_INTENSITIES[plan.intensity].label:
    kind==='practice'?practiceTitle(plan)+' · '+TRAINING_INTENSITIES[plan.intensity].label:
    kind==='inactive'?'专项未执行':practiceTitle(plan);
  return label+(effect.matchCount?' · 出赛 '+effect.matchCount+' 场':'');
}

function takeaway({kind,effect,best}) {
  const {plan,health}=effect;
  if (kind==='practice') return best?weekSpotlight(effect,best).split(' · ').at(-1):'完成专项，能力暂未提升';
  if (kind==='recovery') return plan.focus==='reserve'?'轻负荷恢复体能':'以消除疲劳为主';
  if (kind==='rest') return '按计划休息，没有专项训练负荷';
  if (kind==='inactive') return '专项训练负荷为零';
  return health?.active?'当周未安排训练，周末仍有伤情':'当周未安排训练';
}

function progress(s) {
  const base=s.goal===null?99:s.goal-1;
  const relative=v=>Math.round(Math.max(0,Math.min(1,v-base))*1000)/10;
  const gap=s.goal===null?'已达上限':'距 '+s.goal+' 差 '+s.gap.toFixed(3);
  return '<div class="journal-target"><span>'+name(s.key)+' <b>'+s.after+'</b></span><span>'+gap+'</span>'+
    '<span class="journal-track" aria-hidden="true"><i style="--from:'+relative(s.before)+'%;width:'+relative(s.after)+'%"></i></span></div>';
}

function changes(row) {
  const skills=row.skills.filter(s=>s.weekly!==0 || s.trainingMicros || s.net || s.key===row.feature?.key);
  if (!skills.length) return '<p>尚无能力变化。</p>';
  const lines=skills.sort((a,b)=>Math.abs(b.weekly)-Math.abs(a.weekly)).map(s=>{
    const {sourceMicros}=row.effect.changes[s.key];
    const breakdown=Object.entries(sourceMicros).filter(([,v])=>v!==0)
      .map(([key,v])=>source[key]+' '+contribution(v));
    const why=breakdown.length>1?'<small class="journal-split">当周：'+breakdown.join(' · ')+'</small>':'';
    const goal=s.goal===null?'已达上限':'距 '+s.goal+' 差 '+s.gap.toFixed(3);
    const reason=s.weekly?source[s.mainSource]??'综合变化':'当周持平';
    return '<li data-growth-skill="'+s.key+'"><div><strong>'+name(s.key)+'</strong> '+s.before+' → '+s.after+
      '</div><span class="'+(s.weekly>0?'journal-gain':'')+'">'+signed(s.weekly)+'</span>'+
      '<small>'+reason+'</small><span>'+contribution(s.trainingMicros)+'</span><span>'+signed(s.net)+'</span>'+why+
      (s.weekly>0 && s.key!==row.feature?.key?'<small class="journal-split">'+goal+'</small>':'')+'</li>';
  }).join('');
  return '<details class="journal-ledger"><summary>能力明细 · 赛季训练与累计成长</summary>'+
    '<p>赛季训练只计当季专项训练贡献，含不足 0.001 的部分。累计净变从首次结算前算起，包含比赛、缺练等影响。</p>'+
    '<ul><li><b>能力 / 当周变化</b><b>当周净变</b><small>主因</small><b>赛季训练</b><b>累计净变</b></li>'+lines+'</ul></details>';
}

function condition({before,effect}) {
  const lines=[['energy','体能'],['fatigue','疲劳'],['form','竞技状态']].map(([key,label])=>{
    const end=effect.condition[key], prior=before?.[key];
    const direction=prior==null?'':end>prior?' ↑':end<prior?' ↓':'';
    return '<span>'+label+direction+'<b>'+(prior==null?'':prior+' → ')+end+'</b></span>';
  });
  const byMatch=effect.matchCount?' · 训练负荷 '+effect.load.training+' / 比赛负荷 '+effect.load.match:'';
  return '<small class="journal-caption">全周状态'+byMatch+'</small><div class="journal-body">'+lines.join('')+'</div>';
}

function member(row) {
  const id=html(row.id);
  const identity='<span class="journal-who"><b>'+html(row.name)+'</b>'+(row.departed?'<small>已离队</small>':'')+'</span>';
  if (!row.effect) return '<div class="journal-absent" data-result="'+row.kind+'">'+portrait(row.id)+identity+
    '<span>'+(row.kind==='new'?'当时尚未入队':'无当周结算记录')+'</span></div>';
  const {effect,feature,best,kind}=row;
  const medal=row.milestones.map(s=>name(s.key)+' 升至 '+Math.floor(s.after)).join('、');
  const text=medal || (feature?.weekly?name(feature.key)+' '+signed(feature.weekly):
    kind==='practice'?'完成训练':'能力持平');
  const scene=kind==='practice'?'<span class="drill-scene" data-drill="'+id+'" data-focus="'+effect.plan.focus+
    '" aria-hidden="true">'+trainingIcon(effect.plan)+'</span>':'';
  const detail=kind==='practice'?TRAINING_DIRECTIONS[effect.plan.direction].label+' · '+ATTRIBUTE_DICTIONARY[effect.plan.focus].training:
    best && best.mainSource==='match'?name(best.key)+'主要从比赛中提升。':'';
  const changed=row.skills.filter(s=>s.weekly>0);
  const others=changed.filter(s=>s.key!==feature?.key).sort((a,b)=>b.weekly-a.weekly);
  const extra=others.slice(0,2).map(s=>name(s.key)+' '+signed(s.weekly));
  if (others.length>2) extra.push('另有 '+(others.length-2)+' 项提升');
  return '<details class="journal-member" data-result="'+kind+'" data-player="'+id+'">'+
    '<summary>'+portrait(row.id)+'<span>'+identity+'<small>'+activity(row)+'</small></span>'+
    '<b class="'+(medal?'journal-medal':best?'journal-gain':'')+'">'+text+'</b>'+
    (feature?progress(feature):'')+'</summary>'+
    '<div class="journal-detail"><div class="journal-drill">'+scene+'<div><strong>'+takeaway(row)+'</strong>'+
    (detail?'<p>'+detail+'</p>':'')+'<small>本赛季已练专项 '+row.practiceWeeks+' 周</small></div></div>'+
    (extra.length?'<p class="journal-gain">'+extra.join(' · ')+'</p>':'')+
    condition(row)+changes(row)+'</div></details>';
}

export function journalView(journal) {
  const {week,latest,first,season,weekOfSeason,rows}=journal;
  const step=(to,label)=>btn('training-review',label,'soft','data-week="'+to+'"'+(to<first||to>latest?' disabled':''));
  const count=kind=>rows.filter(r=>r.kind===kind).length;
  const improved=rows.filter(r=>r.best).length;
  const played=rows.filter(r=>r.effect?.matchCount).length;
  const recovery=count('recovery')+count('rest');
  const totals=[count('practice')+' 人专项',recovery?recovery+' 人恢复或休息':'',played?played+' 人出赛':'',
    improved+' 人成长'].filter(Boolean);
  const lastSeason=describeWeek(latest).season;
  const previousSeason=season>describeWeek(first).season?step(Math.max(first,week-WEEKS_PER_SEASON),'上一季'):'';
  const nextSeason=season<lastSeason && week+WEEKS_PER_SEASON<latest?step(week+WEEKS_PER_SEASON,'下一季'):'';
  return '<header><h1>全队成长</h1>'+btn('training-back','返回训练馆','soft')+'</header>'+
    '<div class="journal-date">'+step(week-1,'‹ 前一周')+'<b>第 '+season+' 季 · 第 '+weekOfSeason+' 周</b>'+step(week+1,'后一周 ›')+'</div>'+
    (previousSeason||week!==latest?'<div class="journal-jump">'+previousSeason+nextSeason+
      (week!==latest?step(latest,'回到最新'):'')+'</div>':'')+
    '<p class="journal-tally">'+totals.join(' · ')+'</p><div class="journal-list">'+rows.map(member).join('')+'</div>';
}
