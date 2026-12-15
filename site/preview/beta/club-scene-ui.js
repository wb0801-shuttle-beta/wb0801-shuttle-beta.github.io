import { readClubScene } from '../../src/athletics-preview/club-scene.js';
import { FACILITIES } from '../../src/athletics-preview/management.js';
import { describeWeek } from '../../src/core/time.js';
import { TRAINING_DIRECTIONS,TRAINING_INTENSITIES } from '../../src/training/conditioning.js';
import { btn,html,labels } from './ui-parts.js';
import { facilityArt,honourArt } from './career-art.js';

const cache=new WeakMap(), mounted=new WeakMap(), folded=new WeakSet();
const titles={champion:'冠军','runner-up':'亚军',bronze:'铜牌','world-first':'世界排名登顶'};

// A team portrait, not a simulation. Only committed weekly plans contribute to the count.
export function clubSceneArt(trial) {
  if (!trial?.state?.program?.clubId || trial.blocked) return null;
  const {state}=trial, prior=cache.get(state);
  if (prior && prior.revision===state.revision) return prior.art;
  const scene=readClubScene(trial);
  if (!scene || scene.archived) return null;
  const people=scene.wardrobe ? scene.players.toSorted((a,b)=>Number(b.founder)-Number(a.founder)).slice(0,2) : [];
  const plans=scene.players.filter(p=>p.plan).length;
  const upgrades=Object.entries(scene.facilities??{}).filter(([,level])=>level>0);
  const latest=scene.honours[0];
  const week=state.clock.absoluteWeek;
  const deal=state.program.operations?.sponsor;
  const sponsor=deal && deal.start<=week && week<deal.until && Number.isSafeInteger(deal.weekly) &&
    deal.weekly>0 && deal.name ? {name:deal.name,weekly:deal.weekly}:null;
  const awaiting=Boolean(state.program.operations && (!deal || deal.until<=week));
  const label=['俱乐部球馆',...people.map(p=>(p.founder?'创始':'签约')+'球员 '+p.name+
      (p.plan?'，本周安排：'+TRAINING_DIRECTIONS[p.plan.direction].label:'')),
    scene.players.length+' 名现役球员',
    plans?'全队本周已安排 '+plans+' 人':scene.players.length?
      (state.development.activity?.absoluteWeek===week?'本周训练已锁定':'本周暂无已确认计划'):'',
    ...upgrades.map(([key,level])=>FACILITIES[key].label+' '+(level+1)+' 级'),
    sponsor?'主赞助 '+sponsor.name+'，每周 '+sponsor.weekly+' TST':awaiting?'主赞助待签':'',
    latest?honourLine(latest):'',
  ].filter(Boolean).join('。');
  const art={hall:scene.facilities?scene.facilities.court+1:null,
    sponsor,awaiting,kit:Boolean(scene.wardrobe),ids:people.map(p=>p.id),plans,upgrades,honour:latest?.title??null,label,
    latest,week,name:scene.club.name,players:scene.players,facilities:scene.facilities,
    locked:state.development.activity?.absoluteWeek===week};
  cache.set(state,{revision:state.revision,art});
  return art;
}

// Small woven pennants. Only upgrades, never a computed club tier. A silver medal isn't a cup.
const motifs={
  court:'M1 2h10v7H1zM2 3v2h8V3zM2 6v2h3V6zM6 6v2h4V6z',
  gym:'M1 4h1V3h2v2h4V3h2v1h1v4h-1v1H8V7H4v2H2V8H1z',
  rehab:'M5 2h2v3h3v2H7v3H5V7H2V5h3z',
  champion:'M2 2h8v1h2v3h-2v1H8v1H7v2h2v1H3v-1h2V8H4V7H2V6H0V3h2zm0 2H1v1h1zm8 0v1h1V4z',
  'runner-up':'M2 1h3v2H4v1H3V3H2zm5 0h3v2H9v1H8V3H7zM4 5h4v1h1v4H8v1H4v-1H3V6h1z',
  bronze:'M1 1h3v1H3v1h2v1H3V3H2V2H1zM8 1h3v1h-1v1H9v1H7V3h1V2h1zM3 5h6v1h1v4H9v1H3v-1H2V6h1zM3 6v4h1V6zm2 0v4h1V6zm2 0v4h1V6z',
  'world-first':'M5 1h2v2h1v1h4v1h-1v1h-1v1H9v2h1v2H8v-1H7V9H5v1H4v1H2V9h1V7H2V6H1V5H0V4h4V3h1z',
};
function pennant(key,level=0) {
  const dots=Array.from({length:level},(_,i)=>'<rect x="'+(7+3*i-1.5*(level-1))+'" y="13" width="2" height="2"/>').join('');
  return '<svg class="club-flag '+key+'" viewBox="0 0 16 20" aria-hidden="true">'+
    '<path fill="#203950" d="M0 0h16v18h-3v1h-3v1H6v-1H3v-1H0z"/>'+
    '<path fill="currentColor" fill-rule="evenodd" transform="translate(2 1)" d="'+motifs[key]+'"/>'+dots+'</svg>';
}

function honourLine(record) {
  const name=record.title==='world-first'?'':record.label;
  const {season,weekOfSeason}=describeWeek(record.at.absoluteWeek);
  return ['第 '+season+' 季第 '+weekOfSeason+' 周',name,labels[record.category],titles[record.title]].filter(Boolean).join(' · ');
}

// Open only on request, using this revision's detached projection. No second ledger read.
function openHall(root,opener,art) {
  if (root.hasAttribute('aria-busy') || root.querySelector('#club-hall,dialog[open]')) return;
  const sheet=root.ownerDocument.createElement('dialog');
  sheet.id='club-hall';
  sheet.setAttribute('aria-labelledby','hall-heading');
  const status=art.plans?art.plans+' 人计划已确认':art.locked?'本周训练已锁定':'本周暂无已确认计划';
  const players=art.players.map(p=>{
    const direction=p.plan && TRAINING_DIRECTIONS[p.plan.direction]?.label;
    const intensity=p.plan && TRAINING_INTENSITIES[p.plan.intensity]?.label;
    const plan=[direction,intensity!==direction?intensity:''].filter(Boolean).join(' · ');
    return `<li><b>${html(p.name)}</b>${p.founder?'<small>创始球员</small>':p.rarity?'<small>初签 '+html(p.rarity)+'</small>':''}
      ${art.plans?'<span>'+html(plan||'未安排')+'</span>':''}</li>`;
  }).join('');
  const facilities=art.facilities?Object.entries(art.facilities).map(([key,count])=>
    `<li>${facilityArt(key,count)}<b>${html(FACILITIES[key].label)}</b><span>Lv.${count+1}</span></li>`).join(''):'';
  const {season,weekOfSeason}=describeWeek(art.week);
  sheet.innerHTML=`<header><div><p>俱乐部球馆 · 第 ${season} 季 · 第 ${weekOfSeason} 周</p>
      <h2 id="hall-heading">${html(art.name)}</h2></div>
      <form method="dialog"><button type="submit" autofocus>关闭</button></form></header>
    <div class="hall-facts" tabindex="0" role="region" aria-label="本周球队与设施">
      ${art.latest?'<p class="hall-honour">'+honourArt(art.latest)+'<span>最近荣誉 · '+html(honourLine(art.latest))+'</span></p>':'<p class="hall-empty">暂无荣誉记录</p>'}
      <h3>球队 · ${art.players.length} 人${players?'<small>'+status+'</small>':''}</h3>
      ${players?'<ul>'+players+'</ul>':'<p>暂无现役球员。</p>'}
      ${facilities?'<h3>训练设施</h3><ul class="hall-facilities">'+facilities+'</ul>':''}
    </div>
    <footer>${btn('nav','球队','soft','data-tab="roster"')}
      ${players?btn('nav','训练','primary','data-tab="training"'):''}
      ${btn('nav','经营','soft','data-tab="club"')}</footer>`;
  root.append(sheet);
  sheet.addEventListener('close',()=>{
    sheet.remove();
    if (opener.isConnected) opener.focus({preventScroll:true});
  },{once:true});
  sheet.showModal();
}

// Pixel props around the existing court, drawn here at the hall's native 168 × 96.
// Posts, wooden bench, towel, water bottle and a cart of shuttles are scenery only.
const sidelines=`<svg class="hall-sidelines" viewBox="0 0 168 96" preserveAspectRatio="none" aria-hidden="true">
  <path fill="#243b54" d="M0 0h7v8h5v4h4v3h-6v-3H6v48H0zM168 0h-7v8h-5v4h-4v3h6v-3h4v48h6z"/>
  <path fill="#537c9b" d="M2 0h2v57H2zM164 0h2v57h-2z"/>
  <path fill="#294960" d="M0 41h5v19H0zM163 41h5v19h-5z"/>
  <path fill="#5c4354" d="M0 70h21v2H0zM2 60h19v3h-1v6h-2v-6H6v6H4v-6H2z"/>
  <path fill="#c98152" d="M1 57h19v2h1v2H1z"/><path fill="#ffe0a5" d="M1 58h19v1H1z"/>
  <path fill="#246478" d="M4 56h6v8H4zM14 56v-4h1v-2h2v2h1v5h-4z"/>
  <path fill="#a6ebdc" d="M4 56h5v6H4zM15 53h2v3h-2z"/>
  <path fill="#26465a" d="M151 61h15v8h-1v4h-2v-4h-9v4h-2v-4h-1zM148 58h5v4h-2v-2h-3z"/>
  <path fill="#f6ffff" d="M153 59h2v2h-2zM155 57h2v3h-2zM157 59h2v2h-2zM160 58h2v3h-2zM163 59h2v2h-2z"/>
  <path fill="#8fc7cc" d="M151 62h15v1h-15zM153 64h2v3h-2zM157 64h2v3h-2zM161 64h2v3h-2z"/>
</svg>`;

function strip(art) {
  const {facilities:f,sponsor}=art;
  const court=f?'<b>训练场 <em>Lv.'+(f.court+1)+'</em></b>':'';
  const business=sponsor?html(sponsor.name)+' · '+sponsor.weekly.toLocaleString('zh-CN')+' TST/周':
    art.awaiting?'主赞助待签':'';
  return (art.hall?'':sidelines)+'<div class="hall-signs">'+court+(business?'<b>'+business+'</b>':'')+'<i>查看球馆 ›</i></div>';
}

function planLine({plans,players,locked}) {
  const one=plans===1 && players.find(p=>p.plan);
  const detail=one?TRAINING_DIRECTIONS[one.plan.direction]?.label:'';
  const status=!players.length?'暂无现役球员':plans?'本周安排 '+plans+' 人'+(detail?' · '+html(detail):''):
    locked?'本周训练已锁定':'训练待安排';
  return `<span class="hall-caption${plans?' club-plans':''}">${players.length && plans!==players.length?players.length+' 人 · ':''}${status}</span>`;
}

function toggleScene(root,hall,button) {
  hall.hidden=folded.has(root);
  hall.parentElement.classList.toggle('club-scene-folded',hall.hidden);
  button.setAttribute('aria-expanded',String(!hall.hidden));
  button.textContent=hall.hidden?'展开球馆':'收起球馆';
}

// Run once before decoratePixel. Its existing signedDNA, wardrobe and idle pose remain authoritative.
export function mountClubScene(root,trial) {
  // homeView has already checked its outbox. Never enumerate storage again to draw the hall.
  const home=root.querySelector('.home-court:not(.review-pending)');
  const hall=home?.querySelector('.home-hall')?.parentElement;
  const name=home?.querySelector('.club-name');
  if (!hall || !name) return;
  const art=clubSceneArt(trial);
  if (!art || mounted.get(hall)===art) return;
  mounted.set(hall,art);
  // Only the confirmed wardrobe may opt this screen into the existing crest and sprite renderer.
  name.querySelector('[data-celebration-crest]')?.remove();
  if (art.kit) name.insertAdjacentHTML('afterbegin','<span data-celebration-crest aria-hidden="true"></span>');
  name.querySelector('.hall-caption')?.remove();
  name.querySelector('b')?.insertAdjacentHTML('afterend',planLine(art));
  hall.id='club-scene';
  hall.classList.add('club-scene');
  hall.classList.toggle('club-pair',art.ids.length===2);
  hall.removeAttribute('aria-hidden');
  hall.setAttribute('role','img');
  hall.setAttribute('aria-label',art.label);
  hall.querySelectorAll('.club-panorama,[data-recruit-sprite],.club-rack,.hall-sidelines,.hall-signs').forEach(el=>el.remove());
  // Keep the original training hall underneath while the optional panorama decodes.
  hall.insertAdjacentHTML('beforeend',
    (art.hall?'<span aria-hidden="true" class="club-panorama" data-court="'+art.hall+'"></span>':'')+
    art.ids.map(id=>'<span data-recruit-sprite="'+html(id)+'"></span>').join('')+
    '<div class="club-rack">'+art.upgrades.map(([key,level])=>pennant(key,level)).join('')+
    (art.honour?pennant(art.honour):'')+'</div>'+
    strip(art));
  // A sibling, not a button inside role=img. Both share one grid cell.
  hall.parentElement.querySelector('.club-scene-open')?.remove();
  const opener=root.ownerDocument.createElement('button');
  opener.type='button';
  opener.className='club-scene-open';
  opener.setAttribute('aria-label','查看球馆');
  opener.setAttribute('aria-haspopup','dialog');
  opener.addEventListener('click',()=>openHall(root,opener,art));
  hall.after(opener);
  let button=name.querySelector('.club-scene-toggle');
  if (!button) {
    button=root.ownerDocument.createElement('button');
    button.type='button';
    button.className='club-scene-toggle';
    button.setAttribute('aria-controls',hall.id);
    button.addEventListener('click',()=>{
      if (folded.has(root)) folded.delete(root); else folded.add(root);
      toggleScene(root,hall,button);
    });
    name.append(button);
  }
  toggleScene(root,hall,button);
}
