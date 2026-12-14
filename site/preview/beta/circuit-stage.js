import { html,labels } from './ui-parts.js';
import { describeWeek } from '../../src/core/time.js';
import { worldOlympicRace } from '../../src/world/policy.js';
import { seasonTwo } from '../../src/world/competition-policy.js';

export const poolLetter=key=>String.fromCharCode(64+Number(key.split('-g').at(-1)));
export function entryFormat(project) {
  const [stage,main]=project.stages;
  if(stage.kind==='group')return '分两组循环 · 每组前两名交叉打半决赛';
  if(stage.kind==='qualifying')return '正赛 '+main.capacity+' 席 · 排名前 '+(main.capacity-stage.advance)+' 直接入围，另 '+stage.advance+' 席从资格赛晋级';
  return '';
}
export function poolBoard(info,mine) {
  const {result,matches,name}=info,stage=result.stages[0];
  if(stage.kind!=='group')return '';
  const confirmed=result.groupConfirmation;
  const groups=stage.groups.map(group=>{
    const table=confirmed?.tables.find(t=>t.groupKey===group.key);
    // During play display only settled results, never a speculative position.
    const fixtures=matches.filter(m=>m.groupKey===group.key&&m.decided&&m.winner);
    const rows=table?.rows??group.participantIds.map(participantId=>{
      const played=fixtures.filter(m=>m.participantIds.includes(participantId));
      const wins=played.filter(m=>m.winner===participantId).length;
      return {participantId,wins,losses:played.length-wins};
    });
    const own=rows.some(row=>mine.has(row.participantId));
    const line=({participantId:id,position,wins,losses,gameDiff,pointDiff})=>{
      const status=position>0&&position<=2?' · 晋级':table&&position==null?' · 无有效名次':'';
      const diff=table?' · 净局 '+gameDiff+' / 净分 '+pointDiff:'';
      return '<li><strong>'+(position?position+'. ':'')+html(name(id))+(mine.has(id)?' · 我方':'')+'</strong>'+
        '<p>'+wins+' 胜 '+losses+' 负'+diff+'<b>'+status+'</b></p></li>';
    };
    const note=table?.omitted.length?'<p>已剔除 '+table.omitted.length+' 场无效赛果。</p>':'';
    return '<details'+(own?' open':'')+'><summary>'+poolLetter(group.key)+' 组 · '+rows.length+' 组参赛'+
      (own?' · 我方所在组':'')+'</summary><ul class="fact">'+rows.map(line).join('')+'</ul>'+note+'</details>';
  }).join('');
  return '<div class="rv-years"><strong>小组积分 · '+(confirmed?'已确认':'进行中，不预排名')+'</strong>'+
    '<p class="muted">每组前两名晋级，首名对另一组次名。'+(confirmed?'':'最终名次按有效赛果确认。')+'</p>'+groups+'</div>';
}
export function tourRace(trial,category,controlled) {
  const {state,profile}=trial;
  if(!seasonTwo(profile.source.context.circuit))return '';
  const {season,weekOfSeason}=describeWeek(state.clock.absoluteWeek);
  const limit=(season-1)*52+48;
  const published=state.rankings.publications.findLast(p=>p.tour?.season===season&&p.week<=limit);
  const standings=published?.tour?.lists?.[category]??[];
  const roster=new Set(controlled);
  const names=new Map(state.development.career.entities.athletes.map(row=>[row.id,row.name]));
  const own=entry=>entry.athleteIds.some(id=>roster.has(id));
  const line=(entry,i)=>'<li><b>'+entry.position+'. '+html(entry.athleteIds.map(id=>names.get(id)).join(' / '))+
    (own(entry)?' · 我方':'')+'</b><p>'+entry.points+' 分 · '+entry.tournaments+' 站</p></li>';
  const list=standings.filter((row,i)=>i<8||own(row)).map(line).join('');
  const locked=published?.week===limit;
  const notice=weekOfSeason<=48&&!locked?'第 48 周公布名单':'第 48 周已截榜';
  return gamesRace(state,category,own,names)+'<details class="card rv-years"><summary>'+labels[category]+' · 冲击总决赛 · '+notice+'</summary>'+
    '<p>第 50 周开赛。入围依据是本季超级系列赛积分，不是世界排名。八席，退役或拆对时依序递补。</p>'+
    (list?'<ul class="fact">'+list+'</ul>':'<p>还没有巡回积分。从第 18 周超级 100 站开始争取。</p>')+'</details>';
}

function gamesRace(state,category,own,names){
  const race=worldOlympicRace(state);
  if(!race)return '';
  const {season,start,cut,through,locked,lists}=race;
  const rows=lists[category];
  const why={unavailable:'组合或球员不在役／受限',quota:'协会名额已满',minimum:'还需一站实战',
    association:'需同协会搭档',partner:'搭档已有席位',reserve:'候补'};
  const text=row=>{
    const label=row.seat?(row.seat==='continental'?'洲际席':'积分席'):why[row.reason];
    const who=row.athleteIds.map(id=>names.get(id)).join(' / ');
    return '<li><strong>'+row.position+'. '+html(who)+(own(row)?' · 我方':'')+'</strong><p>'+
      row.points+' 分 · '+row.tournaments+' 站 · '+(row.seat&&!locked?'暂列':'')+label+'</p></li>';
  };
  const phase=locked?'锁榜 · '+rows.filter(r=>r.seat).length+' 席':
    state.clock.absoluteWeek>=cut?'缺少完整周榜，未锁定':'预测 · 尚未入围';
  const main=rows.filter(row=>row.seat||own(row)),others=rows.filter(row=>!row.seat&&!own(row));
  return '<details class="card rv-years"><summary>'+labels[category]+' · 奥运资格 · '+phase+'</summary>'+
    '<p>第 '+(season-1)+' 季第 31 周至第 '+season+' 季第 30 周，第 31 周截榜。'+
    (through<start?'尚无周期内成绩。':'已计入 '+describeWeek(through).season+' 季第 '+describeWeek(through).weekOfSeason+' 周之前及当周的赛果。')+'</p>'+
    (main.length?'<ul class="fact">'+main.map(text).join('')+'</ul>':'')+
    (others.length?'<details><summary>其余 '+others.length+' 名／组</summary><ul class="fact">'+others.map(text).join('')+'</ul></details>':'')+
    '<p class="muted">Beta 赛制 · 仅计有实战的积分单项赛，至少两站，取最高十站。同分依参赛站数、固定签序排序。'+
    '八席先取各洲合格首名，再按积分。每协会一席，第二席须同进'+(category.endsWith('S')?'前十六':'前八')+
    '。退役或拆对依序递补，入围后仍须报名。</p></details>';
}
