// Opening orders decorate one unstarted task. Live changes still require
// an existing manual, confirmed tactical interval in settlement.
import { ATTRIBUTE_DICTIONARY, ATTRIBUTE_KEYS } from '../../src/core/attributes.js';
import { TACTIC_TEMPLATES, matchAdvice, normalizeTactic } from '../../src/match/tactics.js';
import { DOUBLES_PLANS } from '../../src/match/doubles-court.js';
import { html, opt, portrait } from './ui-parts.js';
import { countryMark } from './country-mark.js';

const plans={rear:'后场持续进攻',front:'前场封网',counter:'防守反击',pressure:'速度压迫',rotate:'轮转进攻'};
const cues={
  power:'抢高点杀追身，争取主动。', placement:'拉开前后场，等对手回球不到位。', balanced:'先稳住回合，按来球调节节奏。',
  counter:'少冒险，多接一拍，等反击机会。', pressure:'提速抢点，压向反手。', rear:'后场连续下压，搭档抢第二拍。',
  front:'前场抢网，搭档补住身后。', rotate:'前后轮转，换位衔接进攻。'
};
const sliders={attack:'进攻倾向',tempo:'节奏',risk:'风险'};
const targets={dynamic:'自主判断',body:'追身压迫',backhand:'压制反手','front-back':'调动前后场','long-rally':'拉长回合'};
const title=(key,doubles)=>doubles?plans[key]:TACTIC_TEMPLATES[key]?.name;
const known=(key,doubles)=>typeof key==='string' && Object.hasOwn(doubles?DOUBLES_PLANS:TACTIC_TEMPLATES,key);

export function openingOrder(command,selection) {
  const draft=selection?.opening;
  if (!draft || !command) return command;
  const {side,doubles,preset,adjustments}=draft;
  const outer=command.action;
  if (![0,1].includes(side) || !known(preset,doubles)) return command;
  if (selection.team ? command.type!=='team' || command.editionId!==selection.id ||
      outer?.kind!=='child' || outer.index!==selection.child || outer.tieKey!==selection.tieKey :
      command.type!=='match' || command.projectId!==selection.id || command.slotKey!==selection.slotKey) return command;
  const start=selection.team?outer.action:outer;
  const rules=start?.arrangements;
  if (start?.kind!=='start' || rules?.tactics?.[side]?.mode!=='manual') return command;
  const arrangements={...rules};
  if (doubles) {
    arrangements.plans=(rules.plans??['rotate','rotate']).map((key,i)=>i===side?preset:key);
  } else {
    const order={template:preset,mode:'manual'};
    // Never take mode, authority or a roster from form data.
    for (const key of [...Object.keys(sliders),'target']) if (adjustments?.[key]!==undefined) order[key]=adjustments[key];
    normalizeTactic(order);
    arrangements.tactics=rules.tactics.map((row,i)=>i===side?{...row,...order}:row);
  }
  const action={...start,arrangements};
  return {...command,action:selection.team?{...outer,action}:action};
}

const entities=trial=>trial.state.development.career.entities;
const person=(trial,id)=>entities(trial).athletes.find(row=>row.id===id);
const association=(trial,id)=>entities(trial).associations.find(row=>row.id===id);
const mark=assoc=>countryMark(assoc?.code,assoc?.name);
export function identityLine(trial,projection,index) {
  const rep=projection.representatives?.[index];
  const club=rep?.kind==='club' && entities(trial).clubs.find(row=>row.id===rep.id);
  const nation=rep?.kind==='association' && association(trial,rep.id);
  const prefix=club?`<small class="court-representative"><span hidden data-official-crest="${html(club.id)}"></span>${html(club.name)}</small>`:
    nation?`<small class="court-representative">${mark(nation)}${html(nation.name)}</small>`:'';
  return prefix+projection.members[index].map(id=>{
    const athlete=person(trial,id);
    // A player's personal flag cannot stand in for an unverified team.
    const flag=Object.hasOwn(projection,'representatives')?'':mark(association(trial,athlete?.associationId));
    return `<span class="art-person">${flag}${portrait(id)}<span>${html(athlete?.name??'未确定')}</span></span>`;
  }).join('');
}

function scoutPlayers(trial,{members,initial}) {
  const {week,development}=trial.state.development;
  return members.map(ids=>ids.map(id=>{
    const athlete=person(trial,id);
    const current=initial?.players.find(row=>row.id===id);
    const condition=week?.athletes?.find(row=>row.athleteId===id)?.condition ??
      development.athletes.find(row=>row.athleteId===id)?.condition;
    return {athlete,energy:current?current.energy*100:condition?.energy};
  }));
}

function recommendation(squads,side,initial,doubles) {
  const own=squads[side],other=squads[1-side];
  const energy=Math.min(...own.map(p=>p.energy??100));
  if (initial?.observations?.[side]) {
    const advice=matchAdvice(initial.observations[side],energy/100);
    const reason={energy:'体能吃紧，减少冒险', 'own-faults':'主动失误偏多，先稳住',
      'observed-pace':'对手节奏快，先守再反击','observed-short':'对手多放短球，争取网前主动'}[advice.reason];
    if (reason) return {preset:doubles?({placement:'front',balanced:'rotate'})[advice.template]??advice.template:advice.template,reason};
  }
  const peak=(team,key)=>Math.max(...team.map(row=>row.athlete.ratings[key]));
  if (energy<56) return {preset:'counter',reason:'体能吃紧，减少冒险'};
  const pairs=[['smash','defense',doubles?'rear':'power'],['netPlay','netPlay',doubles?'front':'placement'],
    ['defense','smash','counter'],['drive','returnServe','pressure']];
  const [a,b,preset]=pairs.sort(([a,b],[c,d])=>peak(own,c)-peak(other,d)-(peak(own,a)-peak(other,b)))[0];
  if (peak(own,a)-peak(other,b)<2) return {preset:doubles?'rotate':'balanced',reason:'对位优势不明显，先试探'};
  const caption=(team,key)=>ATTRIBUTE_DICTIONARY[key].name+' '+Math.round(peak(team,key));
  return {preset,reason:'我方'+caption(own,a)+' 对上对手'+caption(other,b)};
}

function scoutDialog(squads,side,initial,doubles,preset,adjustments) {
  const groups=[squads[side],squads[1-side]],players=groups.flat();
  const score=initial?.score;
  const order=score?([side,1-side].map(i=>score.points[i]).join(' : ')):'0 : 0';
  const results=score?.games.map(game=>[game[side],game[1-side]].join(' : ')).join(' / ');
  const personal=groups.map((group,i)=>`<div><strong>${i?'对手':'我方'}</strong>
    ${group.map(({athlete:a,energy})=>`<div class="scout-player">${portrait(a.id)}<span>${html(a.name)}
    <small>${a.hand==='left'?'左':'右'}手 · 体能 ${Number.isFinite(energy)?Math.round(energy)+'%':'—'}</small></span></div>`).join('')}</div>`).join('');
  const observation=initial?.observations?.[side];
  const features=!initial && !doubles ? `<section class="scout-adjust">
    <h3>${title(preset,false)} · 赛前微调</h3>
    ${Object.entries(sliders).map(([key,name])=>{
      const value=Math.round((adjustments?.[key]??TACTIC_TEMPLATES[preset][key])*100);
      return `<label>${name}<input data-dial="${key}" type="range" value="${value}" min="0" max="100"><output>${value}</output></label>`;
    }).join('')}
    <label>落点策略<select data-dial="target">${opt(Object.entries(targets),adjustments?.target??TACTIC_TEMPLATES[preset].target)}</select></label>
    <button type="button" class="soft" data-reset-order>恢复当前打法默认设置</button>
  </section>`:'';
  return `<dialog class="scout-sheet" aria-label="战术与能力对比">
    <header><div><b>我方 ${order} 对手</b><small>${results?'局分 '+results:initial?'第 1 局':'赛前部署'}</small></div>
      <button class="primary" type="button" data-close-scout>${features?'确定':'返回'}</button></header>
    <section class="scout-people">${personal}</section>
    ${observation?`<p>我方累计 · 主动得分 ${observation.ownWinners} · 失误 ${observation.ownFaults}</p>`:''}
    ${features}
    <table><caption>球探报告 · 个人能力</caption><thead><tr><th>能力</th>${players.map(row=>`<th>${html(row.athlete.name)}</th>`).join('')}</tr></thead>
    <tbody>${ATTRIBUTE_KEYS.map(key=>{
      const values=players.map(row=>row.athlete.ratings[key]);
      return `<tr><th>${ATTRIBUTE_DICTIONARY[key].name}</th>${values.map(value=>`<td>${value===Math.max(...values)?'<b>'+Math.round(value)+'</b>':Math.round(value)}</td>`).join('')}</tr>`;
    }).join('')}</tbody></table>
  </dialog>`;
}

export function coachBand(trial,selection,projection,side,canAdjust,applied) {
  const {initial,members,replaying}=projection;
  if (side<0 || members.some(group=>!group.length)) return '';
  const doubles=members[side].length>1;
  const current=initial?.plans?.[side]??initial?.tactics[side].template;
  const opening=!initial&&!replaying;
  const live=opening?selection.opening?.preset??(doubles?'rotate':'balanced'):current??selection.livePlan;
  if (!known(live,doubles)) return '';
  const active=opening?selection.opening?.adjustments:initial?.tactics?.[side];
  const custom=!doubles && active && [...Object.keys(sliders),'target'].some(k=>active[k]!==undefined&&active[k]!==TACTIC_TEMPLATES[live][k]);
  const badge=`<span data-playbook>${title(live,doubles)}${custom?' · 微调':''}</span>`;
  const chip=`<div class="court-plan"><span>我方战术 · ${badge}</span><button type="button" class="quiet" data-action="skip-clip">快进至间歇</button></div>`;
  if (replaying || !opening && !canAdjust) return chip;
  const squads=scoutPlayers(trial,projection);
  if (squads.flat().some(row=>!row.athlete)) return chip;
  const suggestion=recommendation(squads,side,initial,doubles);
  const choices=Object.keys(doubles?DOUBLES_PLANS:TACTIC_TEMPLATES).map(key=>[key,title(key,doubles)]);
  const advice=`<div class="court-advice"><span>${html(suggestion.reason)}</span>
    <button type="button" class="quiet" data-adopt="${suggestion.preset}">建议 · ${title(suggestion.preset,doubles)}</button></div>`;
  return `<section class="court-coach" data-side="${side}" data-size="${members[side].length}" data-plan="${live}">
    <div class="coach-title"><strong>${opening?'赛前战术':'当前打法'} · ${badge}</strong>
      <button type="button" class="soft" data-scout>${opening&&!doubles?'对手分析与微调':'对手分析'}</button></div>
    ${opening?`<div class="opening-choices">${choices.map(([key,name])=>`<button type="button" class="soft" data-preset="${key}" aria-pressed="${key===live}">${name}</button>`).join('')}</div>`:
      `<form id="tactics" class="stack"><label>间歇战术<select name="template" aria-label="间歇战术" ${applied?'disabled':''}>${opt(choices,live)}</select></label>
        <button class="soft" type="submit" data-side="${side}" ${applied?'disabled':''}>${applied?'已应用至后续比赛':'应用至后续比赛'}</button></form>`}
    <p class="coach-cue">${cues[live]}</p>
    ${applied?'':advice}
    ${scoutDialog(squads,side,initial,doubles,live,active)}
  </section>${chip}`;
}

export function bindCoach(main,selection,busy) {
  const board=main.querySelector('.court-coach');
  if (!board) return;
  const side=Number(board.dataset.side),doubles=board.dataset.size==='2';
  const dialog=board.querySelector('dialog'),interval=board.querySelector('#tactics select');
  let preset=board.dataset.plan;
  const knobs=[...dialog.querySelectorAll('[data-dial]')];
  const paint=()=>{
    const adjustments={};
    for(const control of knobs){
      const field=control.dataset.dial;
      const value=field==='target'?control.value:Number(control.value)/100;
      if (field!=='target') control.nextElementSibling.value=control.value;
      if (value!==TACTIC_TEMPLATES[preset][field]) adjustments[field]=value;
    }
    const adjusted=Object.keys(adjustments).length>0;
    selection.opening={side,doubles,preset,...(adjusted?{adjustments}:{})};
    for(const label of main.querySelectorAll('[data-playbook]'))label.textContent=title(preset,doubles)+(adjusted?' · 微调':'');
    for(const button of board.querySelectorAll('[data-preset]'))button.setAttribute('aria-pressed',String(button.dataset.preset===preset));
    if (knobs.length) dialog.querySelector('h3').textContent=title(preset,false)+' · 赛前微调';
    board.querySelector('.coach-cue').textContent=adjusted?'以微调参数开场 · '+targets[adjustments.target??TACTIC_TEMPLATES[preset].target]:cues[preset];
  };
  const choose=next=>{
    if (!known(next,doubles) || busy()) return;
    if (interval) {
      if (interval.disabled) return;
      interval.value=next;
      const pending=next!==board.dataset.plan;
      board.querySelector('.coach-cue').textContent=(pending?'待应用 · ':'')+cues[next];
      // Do not silently discard an unconfirmed order on Continue or Simulate.
      for(const button of main.querySelectorAll('#watch-next,[data-action="simulate-match"]')) button.disabled=pending;
      board.classList.toggle('coach-pending',pending);
      return;
    }
    preset=next;
    for(const knob of knobs){
      const key=knob.dataset.dial,value=TACTIC_TEMPLATES[next][key];
      knob.value=key==='target'?value:String(Math.round(value*100));
    }
    paint();
  };
  board.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if (!button || busy()) return;
    if (button.hasAttribute('data-scout')) { dialog.showModal();dialog.scrollTop=0; }
    else if (button.hasAttribute('data-close-scout')) dialog.close();
    else if (button.hasAttribute('data-reset-order')) choose(preset);
    else if (button.dataset.preset || button.dataset.adopt) choose(button.dataset.preset??button.dataset.adopt);
  });
  interval?.addEventListener('change',()=>choose(interval.value));
  for(const knob of knobs) knob.addEventListener('input',paint);
}

const endings={completed:'完赛','retirement-in-match':'因伤退赛','withdrawal-before-start':'赛前退出',
  'no-show':'缺席','other-interruption':'裁决',cancelled:'取消','not-held':'未举行'};
export function matchCard(trial,projection) {
  const {match,members,title,terminal}=projection;
  const result=match?.outcome;
  if (!terminal || !result) return '';
  const winner=(match.participantIds??match.task?.participantIds??[]).indexOf(result.winnerParticipantId);
  const score=result.playedScore,games=score?.games??[],partial=score?.currentPoints??score?.points;
  const wins=members.map((_,side)=>games.filter(game=>game[side]>game[1-side]).length);
  const scores=games.map(pair=>pair.join(' : '));
  if (!score?.complete && partial?.some(Boolean)) scores.push(partial.join(' : ')+'（未完）');
  return `<section class="card final-whistle" aria-label="赛后结果"><header>${html(title)} · 赛后结果<span>${endings[result.kind]??'已裁决'}</span></header>
    <div>${members.map((ids,side)=>`<div class="final-team">${identityLine(trial,projection,side)}
      ${winner===side?'<strong>胜</strong>':''}</div>`).join(`<b>${games.length?wins.join(' : '):'对阵'}</b>`)}</div>
    ${scores.length?`<p>${scores.join('　/　')}</p>`:''}</section>`;
}
