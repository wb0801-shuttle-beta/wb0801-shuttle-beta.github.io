// Show one real next step, not a list of tasks or an invented mission.
// A pair's position belongs to that partnership, not its two members separately.
import {describeWeek} from '../../src/core/time.js';
import {rosterEntrants} from '../../src/athletics-preview/operations.js';
import {pendingPlayerProjects} from '../../src/athletics-preview/career-view.js';
import {registrationWindow,scheduleFor} from '../../src/world/career.js';
import {worldOlympicRace} from '../../src/world/policy.js';
import {seasonTwo,fieldLimit} from '../../src/world/competition-policy.js';
import {html,btn,labels} from './ui-parts.js';

const special=['super-750','super-1000'];
export function qualificationNote(race,entry,week) {
  if(week>=race.cut&&!race.locked)return '周榜不齐，资格未锁定';
  if(entry?.seat)return race.locked?'已获席位，仍须报名':'暂列席位内，尚未锁榜';
  const why={lineup:'请核对搭档与阵容',conflict:'本周项目冲突',medical:'因伤受限',fatigue:'疲劳受限',declined:'本站未报名',association:'双打须同协会',unavailable:'本期受限',quota:'协会名额已满',
    partner:'搭档已有席位',reserve:'候补'};
  if(why[entry?.reason])return (race.locked?'':'暂列 · ')+why[entry.reason];
  if(race.locked)return '已截榜，本项未获席位';
  const remaining=2-(entry?.tournaments??0);
  return remaining>0?'距最低门槛还差 '+remaining+' 站计分实战':'继续争取积分';
}

function entrantOf(row,state,category) {
  const ids=new Set(row.pairs.filter(p=>p.category===category).map(p=>p.pairId));
  return rosterEntrants(state,category).find(r=>r.kind==='athlete'?r.id===row.athlete.id:ids.has(r.id))?.id;
}

export function careerTarget(trial,row) {
  const {state}=trial,week=state.clock.absoluteWeek;
  if(!row||row.retired||!state.program?.operations||!seasonTwo(state.world?.circuit))return null;
  const {season}=describeWeek(week);
  const choices=row.assigned.flatMap(category=>{
    const id=entrantOf(row,state,category);
    return id?[{category,id}]:[];
  });
  if(!choices.length)return {status:'lineup'};
  const race=worldOlympicRace(state,trial.profile.source.context);
  const list=state.rankings.publications.at(-1)?.lists;
  const schedule=scheduleFor(trial);
  const stops=editions=>editions.filter(e=>e.kind==='individual'&&e.absoluteWeek>=week)
    .flatMap(edition=>edition.projects.flatMap(project=>{
      const choice=choices.find(c=>c.category===project.category);
      if(!choice)return [];
      const {category,id}=choice;
      const rank=list?.[category]?.find(r=>r.entrantId===id);
      const score=race?.lists[category]?.find(r=>r.entrantId===id);
      return [{edition,project,category,id,score,rank,race}];
    }));
  const here=stops(schedule);
  const current=here.filter(s=>s.edition.absoluteWeek===week);
  // A locked entry persists even after elimination. Only point to a live path.
  const pending=pendingPlayerProjects(trial).find(item=>item.entries.some(e=>e.athleteIds.includes(row.athlete.id)));
  if(pending)return {project:pending.project,edition:pending.edition,category:pending.project.category,
    time:'current',season,status:'entered'};
  for(const stop of current){
    const option=registrationWindow(trial,stop.edition,stop.project).choices.find(c=>c.id===stop.id);
    if(option)return {...stop,time:'current',season,status:'offer',option};
  }
  const future=rows=>rows.find(({edition,project,rank,score})=>{
    if(edition.absoluteWeek<=week||!edition.eligibility.bwfRankingEvent)return false;
    // Invitations are never inferred from a previous edition or another partner.
    if(edition.eligibility.qualificationKind==='olympic')return race?.locked&&score?.seat;
    if(edition.eligibility.representation!=='open')return false;
    return !special.includes(edition.level)||rank?.position<=fieldLimit(project);
  });
  const next=future(here)??future(stops(scheduleFor(trial,season+1)));
  return next?{...next,time:next.edition.absoluteWeek-week<=8?'future':'year',
    season:describeWeek(next.edition.absoluteWeek).season,status:'target'}:null;
}

export function careerRoute(trial,row,nameOf) {
  const target=careerTarget(trial,row);
  if(!target)return '';
  if(target.status==='lineup')return btn('nav','先安排出场项目','soft','data-tab="roster" data-career-target');
  const {category,project,edition,option,status,time,season,race,score,rank}=target;
  const week=trial.state.clock.absoluteWeek;
  const date=describeWeek(edition.absoluteWeek);
  const when=time==='current'?'本周':(season===describeWeek(week).season?'第 ':'下季第 ')+date.weekOfSeason+' 周';
  const recovery=row.recommended.direction==='recovery';
  const title=status==='entered'?'已报名':status==='offer'?option.injuryReview?'须评估伤情':edition.eligibility.qualificationKind==='olympic'?'核对征召':'本周可报名':
    (recovery?'先恢复 · ':'')+(rank?'下一站积分赛':'争取世界排名');
  const note=status==='entered'?'查看本站签表与赛果':
    race?'奥运资格 · '+qualificationNote(race,score,week):
    option?(option.injuryReview?'报名需确认风险':(recovery?'建议先恢复 · ':'')+'预计差旅 '+option.cost.toLocaleString('zh-CN')+' TST'):
    '目标赛历 · 资格以当周为准';
  return `<div class="dossier-growth" data-career-target>
    <svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
      <path d="M2 17h16v2H2zM4 2h2v15H4zM7 3h6v2h5v7h-6v-2H7z"/>
      <path fill="#fff" d="M8 4h2v2H8zm2 2h2v2h-2z"/>
    </svg>
    <div><b>${html(labels[category])} · ${html(title)}</b><span>${html(note)}</span>
      ${btn('find-fixture',(status==='offer'?'':when+' · ')+nameOf(edition)+' →','quiet schedule-link',
        `data-id="${html(project.id)}" data-time="${time}" data-season="${season}"`)}</div></div>`;
}
