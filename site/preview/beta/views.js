import {careerRoute} from './career-target.js';
import { leagueChoices } from '../../src/world/living-history.js';
import { ATTRIBUTE_DICTIONARY, ATTRIBUTE_KEYS, summarizeRatings } from '../../src/core/attributes.js';
import { STARTER_TEMPLATES } from '../../src/core/creation-draft.js';
import { clubPoolFixture,entryFormat,fieldCount,tourRace } from './circuit-stage.js';
import { countryMark } from './country-mark.js';
import { eventBadge,honourArt } from './career-art.js';
import { readAthleteBody } from '../../src/core/physique.js';
import { CATEGORIES } from '../../src/core/identity.js';
import { worldOlympicRace } from '../../src/world/policy.js';
import { seasonTwo } from '../../src/world/competition-policy.js';
import { describeWeek,WEEKS_PER_SEASON } from '../../src/core/time.js';
import { TRAINING_DIRECTIONS, TRAINING_INTENSITIES } from '../../src/training/conditioning.js';
import { readIndividualProject, readIndividualResults, readTeamEdition } from '../../src/tournament/individual.js';
import { archiveAthlete,circuitHistory,knockoutBoard,routeGuide,personalPodium,teamBoard } from './event-journey.js';
import {growthJournal} from './growth-journal.js';
import { readRanking, readRankingCareer } from '../../src/tournament/ranking.js';
import { previewAssociations } from '../creation/worlds.js';
import { eligibility, entryActions, matchBoundary, projectAction, readMedical, weekAction } from '../../src/athletics-preview/play.js';
import { coachBand, identityLine } from './coach.js';
import { athleteCareer, careerNotices, entryStatus, nextCareerAction, weeklyEntries, projectPresentation, recoveryPlan,
  pendingPlayerProjects, playerMatchAction, roundLabel, trainingRows, publicAthlete, worldNews, managedIds, teamName } from '../../src/athletics-preview/career-view.js';
import { disciplineStop, registrationWindow, isWorldTrial, registrationMenu, scheduleFor, selectableProject, worldEntryAcuteBlock, worldEntryChoices, worldTeamEntry } from '../../src/world/career.js';
import { soundChannels } from '../../src/watch/athletics-audio.js';
import { FOUNDER_LOOK_OPTIONS } from '../../src/watch/pixel-identity.js';
import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { html,labels,btn,opt,portrait } from './ui-parts.js';
import { readCareerRecords,successionOpportunity } from '../../src/athletics-preview/legacy.js';
import { playerButton,playerInformation,playerCard } from './player-ui.js';
import { athleteLegacyView,worldLegacyView } from './legacy-ui.js';
import { managementOf, personalPrizeHistory, managementTraining } from '../../src/athletics-preview/management.js';
import { gainTitle, growthTrack, practiceCue, practiceTitle, topGain, trained, trainingMoment, conditionBands, trainingSupportText } from './training-story.js';
export {html,labels,btn,opt,portrait};
const phases = { unpublished: '等待签表', published: '待开赛', executing: '进行中', completed: '已完成',
  complete: '已完成', cancelled: '已取消', skipped: '未举行' };
const outcomes = { completed: '完赛', 'retirement-in-match': '因伤退赛', 'withdrawal-before-start': '赛前退出', 'no-show': '缺席',
  'other-interruption': '裁决', cancelled: '已取消', bye: '轮空', vacant: '空缺', 'vacancy-advance': '空缺晋级', 'not-held': '未举行' };
const completeProject=phase=>['completed','cancelled','skipped'].includes(phase);
const trainingName = key => ATTRIBUTE_DICTIONARY[key]?.name ?? ({ reserve: '恢复体能', deload: '减轻疲劳' })[key] ?? key;
const navTabs = [['home','首页'],['roster','球队'],['events','赛事'],['ranking','羽坛'],['club','经营']];
const heading = (title, eyebrow) => `<div class="stack">${eyebrow ? `<p class="eyebrow">${html(eyebrow)}</p>` : ''}<h1>${html(title)}</h1></div>`;
const badge = (text, gold = false) => `<span class="pill${gold ? ' gold' : ''}">${html(text)}</span>`;
const managed = managedIds;
const career = trial => trial.state.development.career;
const founder = trial => career(trial).entities.athletes.find(row => row.id === career(trial).opening.athleteId);
const athleteNames = (trial, ids) => ids.map(id => career(trial).entities.athletes.find(row => row.id === id)?.name ?? '未确定');
export const nameOf = (trial, ids) => athleteNames(trial,ids).join(' / ');
const membersWithPortraits = (trial,ids,flags=false) => ids.map(id =>
  `<span class="art-person">${portrait(id)}${flags ? `<span data-association="${html(id)}" hidden></span>` : ''}<span>${html(nameOf(trial,[id]))}</span></span>`).join('');
export const slotsOf = result => result?.stages?.flatMap(stage => stage.rounds.flatMap(round => round.slots)) ?? [];
export const labelWeek = week => { const date = describeWeek(week); return `第 ${date.season} 赛季 · 第 ${date.weekOfSeason} 周`; };
// Several scheduled names already repeat the host in the tournament title.
export function fixtureName(edition) {
  const city = edition.venue.name;
  const prefix = city + ' · ';
  return city && edition.name.startsWith(prefix + city) ? edition.name.slice(prefix.length) : edition.name;
}
const currentPublication = trial => trial.state.rankings.publications.at(-1)?.week === trial.state.clock.absoluteWeek;

// Original 16-unit sprites: pavilion, shirt, cup, feather shuttle and club case.
// One outline, a surface and a glint. Selected tabs change palette as well as position.
const navMarks = {
  home:['M7 1h2v1h2v1h2v1h2v1h1v2h-2v8H2V7H0V5h1V4h2V3h2V2h2z',
    'M7 3h2v1h2v1h2v1H3V5h2V4h2zM4 8h8v6h-2v-4H6v4H4z','M7 5h2v1H7zM4 8h8v1H4z'],
  roster:['M4 1h2v1h4V1h2v1h2v1h1v2h1v4h-3v6H3V9H0V5h1V3h1V2h2z',
    'M4 3h1v1h1v1h4V4h1V3h1v1h1v1h1v2h-2V6h-1v7H5V6H4v1H2V5h1V4h1z','M7 6h2v4h1v1H6v-1h1V8H6V7h1z'],
  events:['M3 1h10v2h3v4h-1v2h-3v1h-2v2h2v1h1v2H3v-2h1v-1h2v-2H4V9H1V7H0V3h3z',
    'M5 3h6v4h-1v1H9v1H7V8H6V7H5zM2 5h1v2H2zM13 5h1v2h-1zM6 13h4v1H6z','M5 3h2v3H5zM8 3h2v1H8z'],
  ranking:['M10 0h3v2h2v2h1v3h-2v2h-2v1h-2v1H8v2H7v2H5v1H2v-1H1v-1H0v-3h1V9h2V7h2V5h1V3h2V1h2z',
    'M10 2h2v2h-2v2H8v2H6V6h1V4h2V3h1zM13 4h1v2h-2v2h-2v1H8V8h1V7h1V6h2V5h1zM4 8h1v1h1v1h1v1H5v-1H4z',
    'M2 11h2v1h1v1H4v1H2zM10 2h1v1h-1z'],
  club:['M5 1h6v1h1v2h3v1h1v9h-1v1H1v-1H0V5h1V4h3V2h1z',
    'M6 3h4v1H6zM2 6h12v2H9V7H7v1H2zM2 10h4v1h4v-1h4v3H2z','M7 8h2v2H7zM2 6h3v1H2z'],
};
function navMark(id) {
  const [outline,surface,glint]=navMarks[id];
  return `<svg class="pixel-mark" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="${outline}"/><path fill="var(--mark)" d="${surface}"/>
    <path fill="var(--glint)" d="${glint}"/></svg>`;
}

// The six chapters show where the player is, not a proxy for completion or
// a way of advancing the tutorial. Only the real program phase moves the marker.
export function tutorialTrail(program,tab) {
  if (program?.mode!=='guided' || program.recruitment?.batch || program.operations?.tutorial?.completed ||
      !['home','training','recruitment','roster','club','events'].includes(tab)) return '';
  const chapter=({intro:1,training:1,challenge:2,foundation:3,'recruitment-next':4,
    'candidate-review':4,'training-next':5,'registration-next':6})[program.phase];
  if (!chapter) return '';
  const titles=['试训','好友挑战','成立俱乐部','新秀招募','经营入门','正式参赛'];
  const goal=chapter===4 && program.phase==='candidate-review'?'查看候选':titles[chapter-1];
  const after=titles[chapter]??'完成序章';
  return `<div class="intro-trail"><span>序章 <b>${chapter} / 6</b></span><strong>${goal}</strong>
    <i aria-hidden="true">${titles.map((_,i)=>'<i class="'+(i+1<chapter?'done':i+1===chapter?'now':'')+'"></i>').join('')}</i>
    <span>› ${after}</span></div>`;
}

export function navView(tab,opening=false,hasClub=true) {
  const tabs=opening ? navTabs.filter(([id])=>['home','roster'].includes(id)) : navTabs.filter(([id])=>hasClub||id!=='club');
  const current=({world:'ranking',watch:'events',team:'events',training:'roster',recruitment:'roster',rewards:'home','club-welcome':'home',files:'home'})[tab]??tab;
  return '<div class="nav-inner">' + tabs.map(([id,title]) =>
    `<button type="button" data-action="nav" data-tab="${id}"${id===current?' aria-current="page"':''}>
      ${navMark(id)}${title}</button>`).join('') + '</div>';
}

function founderChoice(name,label,options,value) {
  return `<fieldset class="game-chips founder-choice"><legend>${label}</legend>${options.map(([id,text])=>
    `<label><input type="radio" name="${name}" value="${id}"${id===value?' checked':''}><span>${text}</span></label>`).join('')}</fieldset>`;
}

export function creationView(hasSaved,draft,step,successor=null) {
  if(step==='cover') return `<section class="game-cover">
    <div class="cover-scene"><img class="cover-art" src="./aurora/cover.png" width="320" height="256" alt="山麓的训练馆外，球员望向远处的国际球场"></div>
    <div class="cover-start"><h1><img src="./aurora/wordmark-light.svg" width="380" height="96" alt="羽林之巅 Shuttle Dynasty"><span class="cover-beta">Beta</span></h1>
      <p>从训练馆到世界之巅</p>
      <div class="cover-actions">${btn(hasSaved?'resume':'creation-profile',hasSaved?'继续生涯':'创建创始球员','primary')}
        ${hasSaved?btn('creation-profile','创建创始球员','quiet'):''}
        <div>${btn('import','从完整备份恢复','quiet')}${btn('title-settings','游戏设置','quiet')}</div>
      </div></div></section>`;
  const {profile,allocation}=draft;
  // A check sheet, never a way to bypass the budget or create a save on entry.
  if (step==='confirm' && allocation.unallocated) step='ratings';
  const steps=[['appearance','外观','creation-appearance'],['profile','资料','creation-info'],
    ['ratings','能力','creation-ratings'],['confirm','确认']];
  const head=(title,back)=>`<ol class="creation-steps" aria-label="创建进度">${steps.map(([key,label,edit],i)=>{
    const caption=(i+1)+' '+label;
    return `<li${key===step?' aria-current="step"':''}>${step==='confirm'&&edit?
      btn(edit,caption,'quiet','aria-label="修改'+label+'"'):caption}</li>`;
  }).join('')}</ol>
    <div class="between"><h1>${title}</h1>${back}</div>`;
  const avatar=extra=>`<div class="creation-avatar">
    <svg aria-hidden="true" class="creation-court" viewBox="0 0 360 160" preserveAspectRatio="none">
      <path fill="#335975" d="M240 0H360V160H116Z"/>
      <path fill="#48799b" d="M290 0H360V144H177Z"/>
      <path fill="#b7ebe8" opacity=".18" d="M325 0h19L230 145h-52zm26 0h9v21l-88 124h-25z"/>
      <path fill="#24435e" d="M156 121v-6h20v-5h24v-5h22v-4h138v32H156Z"/>
      <path fill="#6db8c1" opacity=".65" d="M204 121h156v39H120z"/>
      <path fill="none" stroke="#d2faf4" stroke-width="1.4" opacity=".74" d="M154 160l69-35h137m-229 29h229m-154-20h154m-75-9l2 35"/>
      <path stroke="#caefef" stroke-width="4" stroke-dasharray="10 4" d="M248 14h53m18 0h44"/>
    </svg>
    <div><strong data-creation-name>${html(profile.name.trim()||'新秀球员')}</strong>
    <small>${successor?.age??16} 岁${step==='confirm'?' · '+(profile.sex==='male'?'男':'女')+' · '+(profile.hand==='left'?'左手':'右手'):''}</small>${extra}
    </div><span data-creation-portrait aria-label="球员造型" role="img"></span></div>`;
  if (step==='appearance') return `<section class="creation-stage card stack" data-creation-step="appearance">
    ${head('性别与外观',successor?btn('nav','返回俱乐部','quiet','data-tab="club"'):btn('brand-home','返回标题','quiet'))}
    ${avatar(btn('creation-portrait','随机外观'))}
    <div class="creation-custom">${founderChoice('sex','性别',[['female','女'],['male','男']],profile.sex)}
      <div class="founder-looks"><div data-look-controls></div></div></div>
    ${btn('creation-info','下一步 · 个人资料','primary')}</section>`;
  if (step==='ratings') {
    return `<section class="creation-stage card stack founder-ratings" data-creation-step="ratings">
      ${head('分配能力',btn('creation-info','返回资料','quiet'))}
      <div class="form-row"><label>初始属性模板<select id="creation-template" aria-label="初始属性模板">${opt(
        [['','自由分配'],...Object.entries(STARTER_TEMPLATES).map(([key,row])=>[key,row.name])],draft.templateId??'')}</select></label>
      ${btn('creation-reset','重置当前分配')}</div>
      <div class="creation-budget"><output id="budget" aria-live="polite"></output>${btn('creation-fill','自动分配剩余')}
        ${btn('creation-review-top','下一步','primary','aria-describedby="creation-hint"')}</div>
      <p class="muted" id="creation-hint">每项 30–65。用完剩余点数即可确认球员。</p>
      <div class="creation-attributes">${ATTRIBUTE_KEYS.map(key=>`<div class="creation-rating" data-rating-row="${key}">
        <span id="rating-title-${key}">${html(trainingName(key))}<meter min="0" max="65" value="${allocation.ratings[key]}" aria-hidden="true"></meter></span><div role="group" aria-labelledby="rating-title-${key}">
          ${[-5,-1].map(delta=>ratingButton(key,delta)).join('')}
          <output aria-label="${html(trainingName(key))}" data-rating-value></output>
          ${[1,5].map(delta=>ratingButton(key,delta)).join('')}
        </div></div>`).join('')}</div>
      ${btn('creation-modes','确认球员','primary','aria-describedby="creation-hint"')}
    </section>`;
  }
  if (step==='confirm') {
    const country=successor?successor.country:previewAssociations.find(row=>row.code===profile.association);
    const identity=country?countryMark(country.code,country.name)+html(country.name):'沿用俱乐部注册地';
    return `<section id="creation-modes" class="creation-stage card stack" data-creation-step="confirm">
      ${head('确认球员','<small>点上方步骤可修改</small>')}
      ${avatar(`<small class="creation-country">${identity}</small><small>成年身高 ${html(profile.adultHeight)} cm</small>`)}
      <ul class="creation-review" aria-label="初始能力">${ATTRIBUTE_KEYS.map(key=>
        `<li data-review-rating="${key}"><span>${html(trainingName(key))}</span><b>${allocation.ratings[key]}</b></li>`).join('')}</ul>
      <div class="creation-launch">${successor?
        `<p class="muted">五年合约 · 签约 ${successor.fee.toLocaleString('zh-CN')} TST · 周薪 ${successor.salary} TST</p>
        ${btn('successor-sign','签约并加入俱乐部','primary')}`:
        `<label style="grid-column:1 / -1">开局羽坛
        <select id="initial-league" style="width:100%;min-height:44px"><option value="">随机 · 十季真实赛史</option>
        ${leagueChoices().map((text,index)=>'<option value="'+index+'">'+html(text)+'</option>').join('')}</select></label>
        <h2>选择开局方式</h2>${btn('creation-start','完整新手教学','primary','data-mode="guided"')}
        ${btn('creation-start','直接建立俱乐部','soft','data-mode="direct-club"')}`}</div></section>`;
  }
  return `<form id="creation-profile" class="creation-stage card stack" data-creation-step="profile">
      ${head('个人资料',btn('creation-appearance','返回外观','quiet'))}
      ${avatar('')}
      <label>姓名<input name="name" required maxlength="36" autocomplete="off" value="${html(profile.name)}" placeholder="输入球员姓名"></label>
      ${successor ? '' : `<label>国家或地区<select name="association">${opt(previewAssociations.map(row=>[row.code,row.name]),profile.association)}</select></label>`}
      <div class="form-row">${founderChoice('hand','惯用手',[['right','右手'],['left','左手']],profile.hand)}
        <label>成年身高（cm）<input name="adultHeight" type="number" inputmode="numeric" min="150" max="205" value="${html(profile.adultHeight)}" required></label></div>
      <button type="submit" class="primary">下一步 · 分配能力</button>
    </form>`;
}

export function founderLooks(look,trait,sex='female') {
  const traits={hair:'发型',hairColor:'发色',face:'脸型',skin:'肤色',expression:'表情',
    band:'头带',wrist:'护腕',bottom:'下装',racket:'球拍',shoes:'球鞋'};
  const tape=['无','冰白','赤焰','薄荷'];
  const labels={
    hair:sex==='male'?['碎短','侧分','平头','短卷','中分','背梳','微长','短刺','高顶','蓬卷','侧刻','上翘']:
      ['波波','侧扎','齐刘海','短卷','中分','马尾','齐肩','丸子','双丸','双辫','侧卷','缎尾'],
    hairColor:['墨黑','靛灰','栗棕','赤铜','蜜金','银灰','咖啡','莓红','烟粉','夜青'],
    face:['经典','沉稳','笑眼','专注','方颌','柔和','雀斑','浓眉','尖颌','圆颊','棱角','鹅蛋'],
    skin:['瓷白','暖杏','浅棕','小麦','褐棕','深棕','琥珀','可可'],
    expression:['原貌','凝神','开怀','眨眼'],band:tape,wrist:tape,
    racket:['青羽','方焰','细紫','金菱'],shoes:['经典','冰锋','焰尾','星轨'],bottom:['短裤','球裙','拼边裤','百褶裙'],
  };
  return `<div class="look-tabs" role="group" aria-label="外观部位">${Object.entries(traits).map(([key,title])=>
    btn('look-tab',title,'soft',`data-trait="${key}" aria-pressed="${trait===key}"`)).join('')}</div>
    <div class="look-options" role="group" aria-label="${traits[trait]}">${FOUNDER_LOOK_OPTIONS[trait].map(value=>
    `<button type="button" class="soft" data-look-option data-action="look-option" data-trait="${trait}" data-value="${value}"
      aria-label="${traits[trait]} ${Number(value)} · ${labels[trait][Number(value)-1]}" aria-pressed="${look[trait]===value}"><span aria-hidden="true"></span>${labels[trait][Number(value)-1]}</button>`).join('')}</div>`;
}

function ratingButton(key,delta) {
  const amount=delta>0 ? '+'+delta : '−'+Math.abs(delta);
  return btn('creation-adjust',amount,'soft',`data-key="${key}" data-delta="${delta}" aria-label="${html(trainingName(key))} ${amount}"`);
}

function conditionView({ condition:current, health },showEnergy=true) {
  const values=[['体能',current.energy],['疲劳',current.fatigue],['竞技状态',current.form]];
  return `<div class="condition${showEnergy?'':' condition-pair'}">${values.slice(showEnergy?0:1).map(([name,value]) =>
    `<div><small>${name}</small><b>${Math.round(value)}</b></div>`).join('')}</div>
    ${health.stage !== 'healthy' ? `<p>${health.stage === 'returning' ? '复出期' : '伤病恢复期'}${health.match.status === 'blocked' ? ' · 暂不可参赛' : ' · 参赛需评估'}</p>` : ''}`;
}

function shortcut({ action, label, tab, id, team, arrival, category },kind = 'soft') {
  return btn(action,label,kind,(tab ? `data-tab="${html(tab)}" ` : '') + (id ? `data-id="${html(id)}" ` : '') +
    (action==='build-lineup'? `data-category="${html(category)}" ` : '')+
    (arrival ? `data-arrival="${html(arrival)}" ` : '')+(team ? 'data-team="true"' : ''));
}

function archivedHome(state,ended) {
  const club=state.development.career.entities.clubs.find(row=>row.id===state.program.clubId);
  const reason=ended.reason==='third-shortfall'?'俱乐部第三次出现资金缺口。':'自救期结束时，资金仍未达标。';
  return `<section class="hero stack">
    <p class="eyebrow">${html(club?.name??'俱乐部')} · ${html(labelWeek(ended.week))}结算</p>
    <h1>俱乐部生涯已结束</h1>
    <p>${reason}结算余额 <b>${state.program.finance.balanceMinor.toLocaleString('zh-CN')} TST</b></p>
    <small>这份生涯已封存，仍可查看记录或导出备份。</small>
    ${btn('export','导出完整备份','primary')}
  </section><section class="card stack"><h2>生涯回顾</h2>
    ${btn('nav','资金与合同记录','soft','data-tab="club"')}
    ${state.program.rewards?btn('nav','赛季与荣誉','soft','data-tab="rewards"'):''}
    ${btn('nav','生涯存档','soft','data-tab="files"')}</section>`;
}

// The summary carries deltas only. Use the same settled receipt for both
// endpoints; never infer a prior rating from a current roster or a forecast.
function previousEffect(trial,report) {
  const receipt=trial.state.development.development.receipts.at(-1);
  if (!report || receipt?.absoluteWeek!==report.week || report.week!==trial.state.clock.absoluteWeek-1) return null;
  return receipt.effects.find(row=>row.athleteId===report.athleteId);
}

// A retired player keeps the measurements recorded on retirement, including after a successor joins.
function athleteBodyLine({athlete,retired},week) {
  const atWeek=retired?.ageYears==null || retired.snapshot?.heightMm==null ?
    readAthleteBody(athlete,retired?.retiredAtWeek??week) : null;
  const age=retired?.ageYears??atWeek.ageYears;
  const height=retired?.snapshot?.heightMm??atWeek.heightMm;
  return `${age} 岁 · ${height==null?'身高未记录':(height/10).toFixed(1)+' cm'} · ${athlete.hand === 'left' ? '左手' : '右手'}`;
}

function recoveryCall(state) {
  const deadline=managementOf(state)?.crisis.deadline;
  if (!deadline) return '';
  const left=Math.max(0,deadline-state.clock.absoluteWeek);
  const cash=state.program.finance.balanceMinor.toLocaleString('zh-CN');
  return `<div data-home-recovery>
    <div><h2>资金自救 · 剩 ${left} 周</h2><p>余额 ${cash} TST</p></div>
    ${btn('nav','查看自救条件','primary','data-tab="club" data-recovery-source="home"')}
    ${left<=1?'<p>本周结算未达标，俱乐部生涯将结束。</p>':''}
  </div>`;
}

// One recommendation, not a second modal or a new action. A fixture outside this
// week is supporting information; a booked match is the focus of the call.
// Locked entries persist for the draw's history. They stop being player
// appointments once that participant has been eliminated, not when the
// final two AI players finish (which may be much later).
function resultForClub(info) {
  if (!info.mine.length || (info.result.status==='open' && info.mine.some(row=>!row.path.eliminated))) return '';
  const first=info.mine[0];
  return info.mine.length===1 && first.matches.length ? first.placement : '我方完赛';
}

function matchday(trial,project) {
  if (!project) return null;
  const next=playerMatchAction(trial,project.id);
  if(next?.type!=='match') return null;
  const info=projectPresentation(trial,project.id);
  const slot=info.matches.find(row=>row.key===next.slotKey);
  if (!slot || !info.mine.length) return null;
  const pool=clubPoolFixture(info,slot);
  const sides=(pool?.slot??slot).participantIds.map(id=>info.paths.get(id));
  if(sides.length!==2 || sides.some(p=>!p)) return null;
  const ours=sides.findIndex(p=>info.mine.some(row=>row.path===p));
  // A partner may still be waiting on another semifinal or a pool fixture.
  // Don't present an AI opponent's match as our manager's first-person task.
  if(ours===-1) return {waiting:true};
  const player=path=>'<span>'+path.athletes.map(a=>
    '<span>'+portrait(a.id)+'<b>'+html(a.name)+'</b></span>').join('')+'</span>';
  return {round:pool?.progress??roundLabel(info.result,slot.stageKey,slot.round),
    waiting:pool?.waiting,
    pair:'<div class="matchday-pair">'+player(sides[ours])+'<small>对</small>'+player(sides[1-ours])+'</div>'};
}

function homeCall({step,world,guide,recovery,next,upcoming,heading,time,title,status,match,duel}) {
  const finished=guide?.match;
  const closing=finished && step.kind==='advance';
  const hint=guide && !finished && step.kind==='registration'?'报名之前请核对参赛费用。':
    guide && !finished && step.kind==='advance'?'本周无法报名时，可推进至下一站。':'';
  const fixture=`<div class="home-visit">
    <div class="home-fixture">
      <p class="eyebrow"><b>${html(closing?'经营教学':heading)}</b>${html(closing?'正式参赛':time)}</p>
      <h1>${!closing&&next?eventBadge(next):''}${html(closing?'首场正式比赛已完成':title)}</h1>
      ${closing?'':`<p class="home-stage-status">${html(status)}</p>`}
    </div>
    ${next && step.tab!=='events'?btn('nav',duel?'查看签表':'打开赛事','quiet',
      `data-tab="events" data-time="${upcoming}" data-id="${html(match?.id??next.id)}"${duel?' data-arrival="draw"':''}`):''}
    ${closing?'':duel?.pair??''}
    ${hint?`<p class="home-lesson">${hint}</p>`:''}
  </div>`;
  const emphasis=recovery?'quiet':'primary';
  const decision=`<div class="home-decision">
    ${closing?btn('club-tutorial-finish','完成序章',emphasis):shortcut(step,emphasis)}
    ${world && (closing || step.kind!=='advance')?btn('world-week','完成本周并推进','quiet'):''}
  </div>`;
  // More than one match can be booked. Retain the finish action without making
  // it outrank a second live fixture or replacing its watch target.
  const finish=finished && !closing?btn('club-tutorial-finish','完成序章','quiet'):'';
  // The hall and its ribbon describe the club. When no fixture has been
  // booked, put the action before the upcoming event, in the tab order too.
  const future=next && !closing && !recovery && (upcoming!=='current' || step.kind==='training');
  return `<div class="home-actions${future?' home-future':''}" aria-label="本周安排" role="group">
    ${recovery}${future?decision+fixture:fixture+decision}${finish}
  </div>`;
}

// An invitation to inspect a lineup and its fee, never a blind commitment.
// Multi-project, team, injury, tournament and save-recovery decisions stay explicit.
function entryShortcut(entries,step) {
  if (step.kind!=='registration' || step.tab!=='events' || entries?.length!==1) return step;
  const [{project,edition,medical}]=entries;
  return {kind:step.kind,action:'entry-picker',id:project.id,
    label:labels[project.category]+(medical?' · 核对伤情':edition.level==='olympics'?' · 查看征召':' · 查看报名')};
}

export function trainingContinuation(trial) {
  const {program,development}=trial.state;
  if (!development.activity || program?.phase!=='ready' || !program.operations || program.operations.management?.crisis.ended ||
      program.recruitment?.batch || trial.blocked || trial.pending?.().length) return '';
  const entries=weeklyEntries(trial);
  if (!entries) return '';
  const step=nextCareerAction(trial,entries);
  if (step.kind==='lineup') return `<div class="training-route"><span>本周赛事<b>${labels[step.category]} · 尚未排阵</b></span>
    ${shortcut(step,'primary')}</div>`;
  const direct=entryShortcut(entries,step);
  const single=direct.action==='entry-picker';
  // Other matches may need AI advancement first; never bypass the tournament's
  // own draw order, tactics, nomination, or injury confirmation here.
  const label=step.kind==='registration' && step.tab==='events'?'选择本周赛事':
    ['match','live','team','registration','settlement'].includes(step.kind)?'查看本周对阵':'';
  if (!label) return '';
  return `<div class="training-route"><span>下一站<b>${html(single?fixtureName(entries[0].edition):
    step.kind==='registration'&&step.tab==='events'?entries.length+' 项可报名':'本周赛事')}</b></span>
    ${single?shortcut(direct,'primary'):btn('nav',label,'primary','data-tab="events" data-time="current"')}</div>`;
}

export function homeView(trial, read = new Set()) {
  const ended=trial.state.program?.operations?.management?.crisis.ended;
  if (ended) return archivedHome(trial.state,ended);
  const week = trial.state.clock.absoluteWeek;
  const athlete = founder(trial);
  const state = trial.state;
  const world = isWorldTrial(trial);
  const settled = new Set(state.rankings.settlements.map(row => row.id));
  // Route to the existing review screen only. Never retry a pending operation from Home.
  const review = !trial.blocked && trial.pending?.().length > 0;
  const available=weeklyEntries(trial);
  const step = nextCareerAction(trial,available);
  const proposed=review || trial.blocked || state.program?.recruitment?.batch || recoveryCall(state) ? step : entryShortcut(available,step);
  const schedule = scheduleFor(trial);
  const personal = step.id && schedule.find(row=>row.absoluteWeek===week &&
    (row.id===step.id || row.projects.some(project=>project.id===step.id)));
  const next = personal || (['registration','training'].includes(step.kind) && available?.[0]?.edition) ||
    schedule.find(row => row.absoluteWeek >= week &&
    (row.kind === 'individual' ? row.projects.some(project => !settled.has(project.id)) : !settled.has(row.id)));
  const notices = careerNotices(trial,available,step).map(row=>row.fixture?
    {...row,label:row.fixture+' · '+labels[row.category]+' 本周报名截止'}:row);
  const unread = notices.filter(row => !read.has(row.idKey)).length;
  const squad = trainingRows(trial,{currentWeekOnly:true});
  const readiness = squad.find(row => row.athlete.id === athlete.id);
  const club = career(trial).entities.clubs.find(row=>row.id===state.program?.clubId);
  const groups=new Map(),finished=[];
  if(next?.kind==='individual')for(const project of next.projects) {
    const status=entryStatus(trial,next,project);
    const tag=status.entries.some(entry=>entry.status==='locked')?'签位已锁定':status.window;
    if (world && tag==='签位已锁定' && next.absoluteWeek===week) {
      const position=resultForClub(projectPresentation(trial,project.id));
      if (position) { finished.push(labels[project.category]+' · '+position);continue; }
    }
    if(!groups.has(tag))groups.set(tag,[]);
    groups.get(tag).push(labels[project.category]);
  }
  const eventTime=next?.absoluteWeek===week?'本周末':next?labelWeek(next.absoluteWeek):'';
  const title=next ? fixtureName(next) : '训练周';
  const place=next?.venue.name;
  const header=place && title.startsWith(place+' · ') ? title.slice(place.length+3) : title;
  const venue=place && !header.includes(place) ? ' · '+place : '';
  const news = [...groups].map(([tag,categories])=>categories.join('、')+' · '+tag).join(' / ');
  const upcoming = next && next.absoluteWeek>week ? (next.absoluteWeek-week>8?'year':'future') : 'current';
  const match = world && ['live','match'].includes(step.kind) && personal?.projects?.find(project=>project.id===step.id);
  const lastEffect=previousEffect(trial,readiness?.report);
  const growth=topGain(lastEffect);
  const lastWeek=state.development.development.receipts.at(-1);
  let teamReview='';
  if (!review && !trial.blocked && state.program?.phase==='ready' && !state.program.recruitment?.batch &&
      lastWeek?.absoluteWeek===week-1 && squad.length) {
    const ids=new Set(squad.map(r=>r.athlete.id));
    const count=lastWeek.effects.filter(e=>ids.has(e.athleteId) && topGain(e)).length;
    teamReview=btn('training-review','上周全队回顾'+(count?' · '+count+' 人成长':'')+'  ›','soft journal-launch');
  }
  const ours=available?.filter(row=>row.edition.id===next?.id);
  const current=ours && next?.absoluteWeek===week && next.kind==='individual';
  const playable=current && ours.length ? (next.level==='olympics'?'待答复征召 · ':'我方可报 · ')+ours.map(row=>labels[row.project.category]).join('、'):'';
  const entered=groups.get('签位已锁定');
  const notice=current ? [entered?.length?'已报名 · '+entered.join('、'):'',playable,...finished].filter(Boolean).join(' / ') ||
    (groups.has('报名开放')?'我方暂无可报名阵容':'本站报名已结束'):news;
  const duel=matchday(trial,match);
  const calls=current && next.level==='olympics' && ours.length ? '另 '+ours.length+' 项征召待答复' : '';
  const status=duel?.waiting && !duel.pair?'等待对手':step.kind==='live' && !duel?.waiting?'比赛中':
    calls?'':duel?.waiting?'候场':'已报名';
  const stageStatus=step.kind==='rebuild'?'先补齐阵容，再参赛':match?
    [labels[match.category],duel?.round,status,calls].filter(Boolean).join(' · '):
    next ? (next.kind==='individual'?notice:'团体赛') : world?'本赛季赛事已结束':'暂无后续赛事';
  const guided=state.program?.phase==='registration-next' && state.program.operations?.tutorial;
  const hall=club && !review;
  const booked=match || (step.kind==='team' && personal);
  const heading=booked ? (step.kind==='live'?'赛场':'下一场'):
    next?.absoluteWeek>week?'下一站':next?'本周末':'本周';
  const date=next && describeWeek(next.absoluteWeek);
  const shortDate=next?.absoluteWeek>week && date.season===describeWeek(week).season;
  const time=!booked && next?.absoluteWeek===week ? (venue?place:''):
    (shortDate?'第 '+date.weekOfSeason+' 周':eventTime)+venue;
  return `<section class="hero home-court${hall?' home-base':''}${review ? ' review-pending' : ''}">
    <div class="club-name">${club?`<b>${html(club.name)}</b>`:html(labelWeek(week))}
      ${trial.descriptor.preset ? ' · 测试阵容' : ''}</div>
    <div class="home-stage">
      ${hall?'':`<div class="home-fixture">
        ${review ? `<p class="eyebrow">${html(labelWeek(week))}</p>
          <h1>已确认 ${trial.session.sequence} 笔操作</h1>` : `
        <p class="eyebrow">${next?'<b>赛历</b>':''}${html(eventTime+venue)}</p>
        <h1>${html(header)}</h1>
        <p class="home-stage-status">${html(stageStatus)}</p>`}
      </div>`}
      <div class="home-sprite" aria-hidden="true">
        <img class="home-hall" src="./aurora/hall.png" width="168" height="96" alt="">
        ${!club && readiness?`<span data-recruit-sprite="${html(athlete.id)}"></span>`:''}
      </div>
    </div>
    ${hall?homeCall({step:duel?.waiting?{...proposed,action:'advance-opponent',label:'推进至我方下一场'}:proposed,
      world,guide:guided&&!guided.completed?guided:null,recovery:recoveryCall(state),next,upcoming,
      heading,time,title:header,status:stageStatus,match,duel}):
    `<div class="home-actions">
      ${review ? btn('nav','前往生涯存档 → 核对原操作','primary','data-tab="files"') : `
      ${shortcut(step,'primary')}
      ${world && step.kind!=='advance' ? btn('world-week','完成本周并推进','quiet') : ''}
      ${next && step.tab!=='events' ? btn('nav','打开赛事','quiet',`data-tab="events" data-time="${upcoming}"`) : ''}`}
    </div>`}</section>
    <section class="card stack founder-strip">
      <div class="between"><h2 class="art-person">${portrait(athlete.id)}<span>${html(athlete.name)}</span></h2>
        <span class="founder-status">${badge('创始球员')} 能力 <b>${summarizeRatings(athlete.ratings)}</b></span></div>
      <div class="founder-info"><span>${athleteBodyLine(readiness??publicAthlete(trial,athlete.id),week)}</span>
        ${btn('athlete','球员档案','soft',`data-id="${html(athlete.id)}" data-from="home"`)}</div>
      ${readiness ? conditionView(readiness) : badge('已退役')}
      ${growth ? `<div class="last-growth"><span>上周 · ${html(practiceTitle(lastEffect.plan))}</span>
        ${growthTrack(growth,readiness.report.week)}</div>` : ''}
      ${teamReview}
      ${trial.descriptor.preset ? `<details class="art-roster"><summary>测试阵容</summary><ul class="fact">${career(trial).entities.athletes
        .filter(row => row.id !== athlete.id && managed(trial).includes(row.id)).map(row => `<li>${membersWithPortraits(trial,[row.id])}</li>`).join('')}</ul></details>` : ''}
    </section>
    <details class="card home-notices"><summary>待办与通知${unread ? `<b>${unread} 未读</b>` : ''}</summary>
      ${notices.length ? `<ul class="fact">${notices.map(row => `<li class="stack"><span>${html(row.label)} · ${read.has(row.idKey) ? '已读' : '未读'}</span>
        <div class="buttons">${shortcut({ ...row,label:'处理' })}${!read.has(row.idKey) ? btn('read-notice','标为已读','soft',`data-id="${html(row.idKey)}"`) : ''}</div></li>`).join('')}</ul>` : '<p class="muted">目前没有待处理通知。</p>'}</details>`;
}

const selection = (name,label,options) => `<label><span>${label}</span><select name="${name}" aria-label="${label}">${options}</select></label>`;

export function trainingPlanText(plan) {
  if (!plan) return '未安排';
  if (plan.intensity==='rest') return practiceTitle(plan);
  const group=TRAINING_DIRECTIONS[plan.direction].label,focus=trainingName(plan.focus);
  return (group===focus ? focus+'专项' : group+' · '+focus)+' · '+TRAINING_INTENSITIES[plan.intensity].label;
}

export function trainingView(trial,drafts=new Map(),{tutorial=false}={}) {
  const {program,development}=trial.state;
  const active=development.activity;
  const phase=tutorial?program.phase:null;
  const readyForChallenge=phase==='challenge';
  const rows=trainingRows(trial,{currentWeekOnly:true});
  if (!rows.length) {
    const option=successionOpportunity(trial.state);
    const ready=option && !option.reason;
    return `<section class="card stack"><h1>训练馆</h1><p>当前没有现役俱乐部球员。</p>
      ${ready?btn('nav','查看俱乐部传承','primary','data-tab="club"'):''}
      ${btn('nav','前往招募',ready?'soft':'primary','data-tab="recruitment"')}</section>`;
  }
  const editing=!active&&!readyForChallenge;
  const previous=rows.some(row=>row.previousAllowed);
  let statement='';
  if (!tutorial && active && program?.phase==='ready' && program.operations && !program.operations.management?.crisis.ended) {
    // An event can lock the week without a submitted plan. Do not label that a confirmation.
    const plans=rows.map(row=>row.plan).filter(Boolean);
    const amount=plans.filter(plan=>plan.intensity!=='rest').length*M7_ECONOMY.training;
    statement=`<section class="training-confirm training-statement" aria-label="本周训练状态">
      <div><b>${plans.length ? plans.length+' 人计划已确认' : '本周训练已锁定'}</b>
        <span>已定训练费 ${amount} ${html(M7_ECONOMY.currency)}</span></div>
      ${btn('nav','合同与资金','primary','data-tab="club"')}</section>`;
  }
  const guidedPlan={direction:'control',focus:'control',intensity:'standard'};
  const showCost=Boolean(program?.clubId);
  const estimate=rows.filter(({athlete})=>(drafts.get(athlete.id)??recoveryPlan).intensity!=='rest').length*M7_ECONOMY.training;
  const dialogue=tutorial?'<div class="dialogue">'+portrait(program.friend.id)+'<div><b>'+html(program.friend.name)+'</b><p>'+(
    readyForChallenge?'手感热起来了。来打一场！':phase==='training'?'计划已定，看看练得怎样。':'先练个专项。热身好了，咱们上场。')+'</p></div></div>':'';
  const actions=phase==='training'?btn('world-week','完成首次训练','primary'):readyForChallenge?
    '<div class="buttons">'+btn('practice-start','开始挑战','primary')+btn('practice-result','直接看结果','quiet')+'</div>':'';
  const guided=program?.phase==='training-next' && program.operations?.tutorial;
  const followUp=tutorial || !active ? '' : guided && !guided.accounts ?
    btn('nav','前往合同与资金','primary','data-tab="club"') :
    btn('nav',guided?'返回经营教学':'返回首页','primary','data-tab="home"');
  const quick=editing&&!tutorial?'<div class="training-quick">'+btn('suggest-training','推荐计划','soft','aria-label="按建议安排全队"')+
    btn('previous-training','沿用上周','soft','aria-label="沿用上周计划" '+(previous?'':'disabled'))+btn('rest-training','全队恢复')+'</div>':'';
  // Count only last week's effects for members who are still on this team.
  // A later signing with no receipt must not inherit a teammate's progress.
  const receipts=rows.map(row=>previousEffect(trial,row.report));
  const settled=receipts.filter(Boolean);
  const improved=settled.filter(topGain);
  const hasPrevious=development.development.receipts.at(-1)?.absoluteWeek===trial.state.clock.absoluteWeek-1;
  const activity=settled.filter(trained).length;
  const recapLink=!tutorial&&hasPrevious ?
    btn('training-review','全队回顾 · '+(improved.length?improved.length+' 人成长':activity?activity+' 人专项':'上周记录')+'  ›','drill-team') : '';
  const reviews=[];
  const separate=editing&&!tutorial;
  const factor=tutorial?null:managementTraining(trial.state);
  function playerPlan(row,index){
    const {athlete,condition,matchWeek,locked,report}=row;
    const draft=drafts.get(athlete.id)??(tutorial?guidedPlan:recoveryPlan);
    const effect=receipts[index];
    const best=topGain(effect);
    const recap=effect?'<div class="training-recap" data-report="'+html(athlete.id)+'" tabindex="-1" aria-label="'+
      html(athlete.name)+' 上周成长"'+(separate&&rows.length>1?' hidden':'')+'>'+
      (separate&&rows.length>1?'<h2>'+html(athlete.name)+' · 成长回顾</h2>':'')+
      trainingMoment(effect,report,development.development)+'</div>':'';
    if (separate&&recap) reviews.push(recap);
    const rec=row.recommended;
    const pick=separate&&row.advice?'<div class="between training-choice"><small>'+html(row.advice)+'</small>'+
      btn('suggest-member',rec.intensity==='rest'?'安排恢复':'练'+trainingName(rec.focus)+' · '+TRAINING_INTENSITIES[rec.intensity].label,
        'soft','data-id="'+html(athlete.id)+'" data-advice-key="'+[rec.direction,rec.focus,rec.intensity].join(':')+'"')+'</div>':'';
    const support=plan=>factor?'<small data-training-support>'+trainingSupportText(factor,athlete.id,plan)+'</small>':'';
    const editor=editing && pick+'<div data-plan="'+html(athlete.id)+'" class="training-editor">'+
      selection('direction','方向',opt(Object.entries(TRAINING_DIRECTIONS).map(([key,value])=>[key,value.label]),draft.direction))+
      selection('focus','专项',focusOptions(draft.direction,draft.focus))+
      selection('intensity','强度',opt(Object.entries(TRAINING_INTENSITIES).filter(([key])=>!tutorial||key!=='rest').map(([key,value])=>[key,value.label]),draft.intensity))+
      '<p class="muted" data-plan-warning aria-live="polite"></p></div>'+
      '<div class="training-cue" data-training-cue>'+practiceCue(draft)+'</div>'+support(draft);
    const role=tutorial?(readyForChallenge?'好友挑战':'首次训练'):
      (row.assigned.map(cat=>labels[cat]).join(' · ')||'未分配')+
      (locked?' · 赛事锁定':matchWeek?' · 本周有赛事':row.entryPossible?' · 本周有赛，未锁定':'');
    const identity='<span class="training-identity">'+portrait(athlete.id)+'<span><b>'+html(athlete.name)+'</b><small>'+html(role)+'</small></span></span>';
    const recent=best?(Math.floor(best.after)>Math.floor(best.before)?gainTitle(best):
      trainingName(best.key)+' +'+best.delta.toFixed(3)):effect?(effect.plan?.intensity==='rest'?'休息':
      effect.plan?.direction==='recovery'?'恢复':!effect.plan?'未排训练':'无提升'):
      hasPrevious && development.development.athletes.some(r=>r.athleteId===athlete.id &&
        r.development.firstWeek===trial.state.clock.absoluteWeek)?'尚未入队':'';
    const chip=recent?'<b class="growth-chip'+(best?'':' is-neutral')+'">上周 · '+recent+'</b>':'';
    const energy=Math.round(condition.energy);
    const planText=readyForChallenge?'首次训练完成':editing?trainingPlanText(draft):'本周 · '+trainingPlanText(row.plan);
    const fold=editing||rows.length>1;
    const summary='<span class="training-row-summary">'+identity+'<span><small data-training-plan>'+html(planText)+'</small>'+chip+
      '</span><span class="training-energy" aria-label="体能 '+energy+'"><b>'+energy+'</b><span>体能</span><meter min="0" max="100" value="'+energy+'" aria-hidden="true"></meter></span></span>';
    const cue=!readyForChallenge && row.plan && row.plan.intensity!=='rest' && row.plan.direction!=='recovery' ?
      '<div class="training-cue">'+practiceCue(row.plan)+'</div>' : '';
    const content=(tutorial?'':conditionBands(row))+(editing?editor:cue+support(row.plan))+(separate?'':recap);
    if (fold) return '<details class="training-member" name="training-squad" data-member="'+html(athlete.id)+'"'+(rows.length===1?' open':'')+'><summary aria-label="'+
      (editing?'调整 ':'查看 ')+html(athlete.name)+' 的计划">'+summary+'</summary>'+content+'</details>';
    return '<div class="training-member">'+summary+content+'</div>';
  }
  const body='<div class="training-members'+(rows.length>=4?' training-many':'')+'">'+rows.map(playerPlan).join('')+'</div>';
  return '<section class="stack training-room"><div class="training-banner"><div><h1>训练馆</h1><small'+(separate?' data-plan-tally':'')+'>'+rows.length+' 名球员</small></div>'+(recapLink||portrait(rows[0].athlete.id))+'</div>'+dialogue+
    (editing?'<form id="training-form" class="stack">'+quick+body+'<div class="training-confirm">'+(showCost?'<span>预计训练费 <b data-training-cost>'+estimate+' TST</b></span>':'')+
      '<button type="submit" class="primary">'+(tutorial?'开始首次训练':'确认本周计划')+'</button></div></form>'+reviews.join(''):statement+body+actions+followUp)+'</section>';
}

export function focusOptions(direction, focus) {
  return opt(Object.keys(TRAINING_DIRECTIONS[direction].focuses).map(key => [key,trainingName(key)]),focus);
}

export function rosterPeople(trial, {query='',category=''}={}) {
  const matches = trainingRows(trial,{currentWeekOnly:true}).filter(row => row.athlete.name.toLowerCase().includes(query.toLowerCase()) &&
    (!category || (category==='reserve' ? !row.assigned.length : [...row.assigned,...row.fixtureCategories].includes(category))));
  return matches.map(row=>`<li>${playerButton(row,'athlete')}</li>`).join('') || '<li>没有符合筛选的球员。</li>';
}

export function rosterView(trial, {query='',category=''}={}) {
  return `<section class="card stack squad-people" aria-label="球员名单"><h2>球员名单</h2><form id="roster-filter" class="form-row" role="search">
    <label>姓名<input type="search" name="query" value="${html(query)}"></label>
    ${selection('category','已安排项目',opt([['','全部项目'],...(trial.state.program?.operations?[['reserve','未分配后备']]:[]),...Object.entries(labels)],category))}</form>
    <ul class="player-choices" id="roster-people">${rosterPeople(trial,{query,category})}</ul></section>`;
}

// Titles, weekly development and published rankings arrive independently.
// Use only this player's latest settled effect, even for a retired player.
function dossierHighlights(honours,report) {
  const title=honours?.find(row=>!row.voidedAt && ['champion','runner-up','bronze'].includes(row.kind));
  const medal=title ? `<div class="dossier-medal${title.kind==='champion'?' is-gold':title.kind==='bronze'?' is-bronze':''}">
    ${honourArt(title)}
    <div><b>${html(labels[title.category])}${title.kind==='champion'?'冠军':title.kind==='bronze'?'铜牌':'亚军'}</b> <small>${html(labelWeek(title.at.absoluteWeek))}</small>
      <span>${html(title.label)}</span></div>
  </div>` : '';
  if (!report) return medal;
  const [key,change]=Object.entries(report.changes).reduce((top,item)=>
    Math.abs(item[1].delta)>Math.abs(top[1]?.delta??0)?item:top,[]);
  const highlight=change ? trainingName(key)+' '+(change.delta>0?'+':'')+change.delta.toFixed(3) : '能力维持';
  return medal+`<div class="dossier-growth">
    <svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
      <path d="M3 2h11v3h3v13H3z"/><path fill="#fff" d="M6 6h6v2H6zm0 4h8v2H6zm0 4h5v1H6z"/>
    </svg>
    <div><b>成长周报</b> <strong>${html(highlight)}</strong>
      <span>${html(labelWeek(report.week))} · ${report.matchCount} 场</span></div>
  </div>`;
}

export function athleteView(trial, id, from='roster') {
  const prizes=personalPrizeHistory(trial.state,id);
  const member = trainingRows(trial,{currentWeekOnly:true}).find(item => item.athlete.id === id);
  const row = member ?? publicAthlete(trial,id);
  if (!row) return rosterView(trial);
  const { athlete } = row;
  const record = athleteCareer(trial,row);
  const matchRows = record.appearances.map(entry => `<li><b>${html(entry.edition.name)} · ${html(labels[entry.project.category])}</b> · ${html(entry.placement)}
    ${entry.confirmed ? '' : ' · 待确认'}${entry.matches.map(match => `<p>${html(match.round)} · ${html(match.opponent ?? outcomes[match.slot.status] ?? '空缺')} · ${html(match.slot.outcome?.playedScore?.games.map(game => game.join(':')).join(' / ') || '无已完成局分')}</p>`).join('')}</li>`).join('') +
    record.teamAppearances.map(match => `<li><b>${html(match.edition.name)} · ${html(labels[match.category])}</b> · ${html(match.opponent)} ·
      ${html(outcomes[match.outcome.kind] ?? '已裁决')}${match.outcome.winnerParticipantId ? (match.won ? ' · 胜' : ' · 负') : ''}
      <p>${html(match.outcome.playedScore?.games.map(game => game.join(':')).join(' / ') || '无已完成局分')}</p></li>`).join('');
  const {program,development}=trial.state;
  const editable=member && !row.retired && program?.clubId && program.phase==='ready' && program.operations &&
    !program.operations.management?.crisis.ended && !program.recruitment?.batch && !development.activity &&
    !trial.blocked && !trial.pending?.().length;
  const back=btn('nav',({world:'返回羽坛',ranking:'返回排名',roster:'返回阵容',home:'返回首页'})[from],'quiet',`data-tab="${from}"`);
  const actions=editable ? `<div class="athlete-actions">${back}
    ${btn('train-focus','安排本周训练','primary',`data-id="${html(id)}" aria-label="安排 ${html(athlete.name)} 的本周训练"`)}</div>` : back;
  const history=readCareerRecords(trial.state,id);
  const signature=program?.signatures?.find(proof=>proof.athleteId===id);
  const batch=signature?.source?.batchId;
  const friend=batch && batch===program.recruitment?.guarantee?.batchId ? program.friend : null;
  const body=athleteBodyLine(row,trial.state.clock.absoluteWeek)+(row.retired?' · 已退役':'');
  return `${actions}<section class="card stack athlete-summary">
    ${playerCard(row,{signature,friend,body,rankings:record.rankings,honours:history?.honours})}
    <div class="stack dossier-track">
      ${dossierHighlights(history?.honours,record.history.at(-1))}
      ${row.condition ? conditionView(row) : ''}
      ${member && program?.phase==='ready' && !program.operations?.management?.crisis.ended && !program.recruitment?.batch && !trial.blocked ? careerRoute(trial,row,fixtureName) : ''}
      <div class="dossier-lineup">
        ${row.assigned.length||managed(trial).includes(id)?`<p>俱乐部项目 · ${html(row.assigned.map(key => labels[key]).join('、') || '暂未分配')}</p>`:''}
        ${row.fixtureCategories.length ? `<p>测试出场项目 · ${html(row.fixtureCategories.map(key => labels[key]).join('、'))}</p>` : ''}
        <p>搭档 · ${html(row.pairs.map(pair => labels[pair.category]+' '+pair.partner).join('、') || '暂无组合')}</p>
      </div>
    </div></section>
    <details class="card"><summary>专项能力</summary>${ATTRIBUTE_KEYS.map(key => `<div class="rating skill-meter"><span>${html(trainingName(key))}</span><meter min="0" max="100" value="${athlete.ratings[key]}" aria-hidden="true"></meter><b>${athlete.ratings[key].toFixed(1)}</b></div>`).join('')}</details>
    ${growthJournal(record.history)}
    ${archiveAthlete(trial.state,id)}
    <details class="card"><summary>生涯赛事与对手</summary>
      ${record.opponents.length ? '<p class="muted">本档交手记录 · '+html(record.opponents.join('、'))+'</p>' : ''}
      <ul class="fact">${matchRows || '<li>本档暂无赛事记录。</li>'}</ul></details>
    <details class="card"><summary>当前与最高排名</summary><ul class="fact">${record.rankings.map(rank => `<li>${html(labels[rank.category])} · 当前 ${rank.current?.position ?? '暂无'} · 生涯最高 ${rank.best?.position ?? '暂无'}</li>`).join('') || '<li>暂无已发布的有效排名。</li>'}</ul></details>
    ${record.awards.length ? `<details class="card"><summary>个人比赛奖金</summary><ul class="fact">${record.awards.map(award =>
      `<li>${html(labelWeek(award.at.absoluteWeek))} · ${html(award.currency)} ${(award.amountMinor/100).toFixed(2)} · ${html(award.matchId)}</li>`).join('')}</ul></details>` : ''}
    ${prizes.length ? `<details class="card"><summary>赛事奖金账簿</summary><ul class="fact">${prizes.map(prize=>
      `<li>${html(labelWeek(prize.week))} · ${html(prize.name)} · ${prize.amount.toLocaleString('zh-CN')} ${html(prize.currency)}</li>`).join('')}</ul></details>` : ''}
    ${athleteLegacyView(trial,id,history)}`;
}

// Restrict *rendered* portraits only. The official ranking, tied positions,
// player profile ids and all points stay untouched and fully searchable.
function rankWindow(trial,ranking,filter) {
  const size=10;
  const query=String(filter.query??'').trim();
  const needle=query.toLocaleLowerCase();
  const names=needle ? new Map(career(trial).entities.athletes.map(a=>[a.id,a.name.toLocaleLowerCase()])):null;
  const rows=!needle ? ranking.rows : ranking.rows.filter(item=>
    String(item.position)===needle || item.athleteIds.some(id=>names.get(id)?.includes(needle)));
  const pages=Math.ceil(rows.length/size);
  const page=Math.min(Math.max(0,Math.trunc(Number(filter.page)||0)),Math.max(0,pages-1));
  const search=`<form id="rank-search" role="search">
    <input type="search" name="query" aria-label="查球员或名次" placeholder="姓名、搭档或名次" value="${html(query)}">
    <button class="soft" type="submit">查找</button></form>`;
  const pager=pages>1?`<div class="rank-pages">
    ${btn('rank-page','上一页','quiet',`data-page="${page-1}" ${page===0?'disabled':''}`)}
    <span>${page+1} / ${pages}</span>
    ${btn('rank-page','下一页','quiet',`data-page="${page+1}" ${page+1===pages?'disabled':''}`)}</div>`:'';
  return {rows:rows.slice(page*size,(page+1)*size),pager,search};
}

// Source the destination from the real schedule. No automatic entry or
// invented cutoff when a world or an individual discipline has no draw.
export function olympicDestination(trial,category) {
  if(!isWorldTrial(trial)||!seasonTwo(trial.profile.source.context.circuit))return '';
  const race=worldOlympicRace(trial.state);
  if(!race)return '';
  const stop=scheduleFor(trial,race.season).find(e=>e.level==='olympics'&&e.absoluteWeek===race.event);
  const project=stop?.projects.find(p=>p.category===category);
  if(!project)return '';
  const current=trial.state.clock.absoluteWeek===race.event;
  const when=describeWeek(race.event);
  const title=current?'查看本周奥运'+labels[category]:'第 '+when.season+' 季第 '+when.weekOfSeason+' 周 · 奥运'+labels[category]+'赛历';
  return btn('find-fixture',title+' ›','soft race-target',
    'data-id="'+html(project.id)+'" data-time="'+(current?'current':'year')+'" data-season="'+when.season+'"');
}

export function rankingView(trial, category, filter={}) {
  const ranking = readRanking(trial.state, category, { athleteIds: managed(trial) });
  const members=new Map(trainingRows(trial,{currentWeekOnly:true}).map(row=>[row.athlete.id,row]));
  const rankPerson=id=>{
    const own=members.get(id);
    const person=own??publicAthlete(trial,id);
    return person?playerButton(person,'athlete',{extra:'data-from="ranking"',showAssigned:Boolean(own)}):membersWithPortraits(trial,[id]);
  };
  const list=ranking?.top.length && filter.open ? rankWindow(trial,ranking,filter) : null;
  const columns='<div class="rank-columns"><span>名次</span><span>球员 / 组合</span><span>积分</span></div>';
  const row = (entry,best) => `<li class="rank-row">
    <span class="rank-number">${entry.position==null?'<small>未排名</small>':'<strong>'+entry.position+'</strong>'}${entry.change ? `<small class="rank-${entry.change>0?'up':'down'}" aria-label="${entry.change>0?'上升':'下降'} ${Math.abs(entry.change)} 名">${entry.change>0?'↑':'↓'}${Math.abs(entry.change)}</small>` : ''}</span>
    <span class="rank-team">${entry.athleteIds.map(rankPerson).join('')}${best ? `<small class="rank-best">生涯最高第 ${best.position} 名</small>` : ''}</span>
    <b>${entry.points ?? '无积分'}</b></li>`;
  return `<div class="between ranking-title">${heading('世界排名',isWorldTrial(trial)?'':'隔离测试榜')}${isWorldTrial(trial)?btn('nav','羽坛球员与资讯','soft','data-tab="world"'):''}</div>
    <div class="ranking-tabs" aria-label="排名项目">${CATEGORIES.map(key => btn('rank',labels[key],'soft',
    `data-category="${key}" aria-pressed="${key === category}"`)).join('')}</div>
    <div class="grid wide-grid ranking-lists"><section class="card stack">
      <div class="between rank-switch"><h2 tabindex="-1" id="top-ten">${list?'完整榜单':'前十名'}</h2>
        ${ranking?.top.length?btn('rank-list',list?'看前十':'查完整榜','soft',`aria-pressed="${Boolean(list)}"`):''}
        ${btn('section-jump','我的排名 ↓','soft','data-jump="my-ranking"')}</div>
      ${ranking?.top.length ?
      `<p class="muted">${html(labelWeek(ranking.week))}发布 · ${ranking.rows.length} ${['MS','WS'].includes(category)?'人':'组'}</p>
        ${list?.search??''}
        ${list && !list.rows.length?'<p role="status">没有匹配的排名。</p>'+btn('rank-page','清除查询','soft','data-clear="true"'):
          columns+'<ul class="fact">'+(list?.rows??ranking.top).map(entry=>row(entry)).join('')+'</ul>'}
        ${list?.pager??''}` :
      '<p class="muted">暂无计分名次。计分赛事确认后将在下一周发布。</p>'}</section>
    <section class="card stack"><div class="between"><h2 tabindex="-1" id="my-ranking">我的球员与组合</h2>
      ${btn('section-jump',list?'完整榜单 ↑':'前十名 ↑','soft','data-jump="top-ten"')}</div>${ranking?.managed.length ?
      `${columns}<ul class="fact">${ranking.managed.map(entry => {
        const history = readRankingCareer(trial.state, category, entry.entrantId, ranking.week);
        return row(entry,history?.best);
      }).join('')}</ul>` : `<p class="muted">${ranking===null?'本项目尚未发布我方排名记录。':'本项目暂无我的球员或组合。'}</p>`}</section></div>
    ${tourRace(trial,category,managed(trial))}
    ${circuitHistory(trial.state,category)}`;
}

function scoreCard(names, score, outcome, winner) {
  const games = score?.games ?? [];
  const partial = score?.currentPoints ?? score?.points;
  const lines = games.length < 3 && !score?.complete && partial?.some(Boolean) ? [...games,partial] : games;
  return `<div class="score-card"><small>${html(outcomes[outcome] ?? phases[outcome] ?? (score ? '比赛记录' : '待比赛'))}</small>
    ${names.map((name, side) => `<div class="score-line"><span>${name.map(html).join('<br>')}${winner === side ? ' <b>胜</b>' : ''}</span>
      ${Array.from({length:3},(_,i) => {
        const points = lines[i];
        return points && i < games.length && points[side] > points[1-side] ? `<strong>${points[side]}</strong>` : `<i>${points?.[side] ?? '—'}</i>`;
      }).join('')}</div>`).join('')}</div>`;
}

function resultView(trial, project, info, mode = 'draw') {
  const { result, settlement, matches, mine, name, paths } = info;
  if (!result) return '';
  const card = slot => `<article class="stack"><small>${html(roundLabel(result,slot.stageKey,slot.round))}</small>${scoreCard(
    slot.participantIds.map(id => paths.get(id)?.athletes.map(row => row.name) ?? [id ? name(id) : '空缺／待定']),
    slot.outcome?.playedScore,slot.outcome?.kind ?? slot.status,slot.winner === null ? -1 : slot.participantIds.indexOf(slot.winner))}</article>`;
  const own = result.status === 'complete' ? `<div class="card stack" data-my-result${mine.some(row=>row.path.disposition==='champion')?' data-champion':''}><div class="between"><b>我方赛果</b>${badge(settlement ? '已确认' : '待确认',!settlement)}</div>
      ${mine.map(row => { const credit = settlement?.credits.find(item => item.entrantId === row.path.participant.entrant.id);
        return `<p>${html(row.name)} · <strong>${html(row.placement)}</strong>${credit?.points!=null ? ` · ${credit.points} 分` : ''}${personalPodium(trial.state,project,row.path)}</p>`;
      }).join('') || '<p>我方未参赛。</p>'}${!result.champion ? '<p>本项目无有效冠军。</p>' : ''}</div>` : '';
  const ownIds = new Set(mine.flatMap(row => row.matches.map(match => match.slot.key)));
  const scoped = mode === 'mine' ? matches.filter(slot => slot.decided && ownIds.has(slot.key)) : matches.filter(slot => slot.decided);
  const draw = mode === 'draw' ? knockoutBoard(trial.state,project,info) : '';
  return `${own}<div class="buttons" role="group" aria-label="赛果视图">${[['mine','我方赛果'],['all','全部赛果'],['draw','完整签表']].map(([key,label]) =>
    btn('result-mode',label,'soft',`data-id="${html(project.id)}" data-mode="${key}" aria-pressed="${mode === key}"`)).join('')}</div>
    ${mode === 'draw' ? draw : `<div class="score-list">${scoped.map(card).join('') || '<p class="muted">暂无本视图的已裁决赛果。</p>'}</div>`}`;
}

const entryLabels={pending:'待录取',waitlisted:'候补',accepted:'已录取',locked:'已报名',withdrawn:'已退赛',rejected:'未录取'};
const levelLabels={local:'地方赛',regional:'区域赛',national:'全国赛',continental:'洲际赛',
  'future-series':'未来系列赛','international-series':'国际系列赛','international-challenge':'国际挑战赛',
  'world-tour-finals':'巡回赛总决赛','world-championships':'世界锦标赛',olympics:'奥运会',
  'club-team':'俱乐部团体赛','national-team':'国家队团体赛'};

function projectView(trial, edition, project, mode, windowFor, spotlight, commonFormat) {
  const selected=project.id===spotlight;
  const { state, profile } = trial;
  const world = isWorldTrial(trial);
  const current = edition.absoluteWeek === state.clock.absoluteWeek;
  const apps = current ? registrationMenu(trial,edition,project) : [];
  const entries = current ? state.registration.entries.filter(row => row.application.projectId === project.id) : [];
  const own = entryStatus(trial,edition,project);
  const phase = readIndividualProject(state,project.id)?.phase;
  const complete = completeProject(phase);
  const next = current && (world ? playerMatchAction(trial,project.id) : projectAction(state,project.id));
  const application = apps.find(row => !entries.some(entry => entry.application.entrant.id === row.entrant.id)) ?? apps[0];
  const gate = current && application && eligibility(state,application,profile.source.context);
  const bits = `data-id="${html(project.id)}"`;
  const operations = state.program?.operations;
  const entering=operations && current && (!phase || phase==='unpublished') && !own.entries.length;
  const window=entering && profile.source.context.fullGame ? windowFor(edition,project) : null;
  const choices=window?.choices ?? (entering ? worldEntryChoices(trial,edition,project,{review:true}) : []);
  const currentDraw=next?readIndividualResults(state,project.id):null;
  const pending = slotsOf(currentDraw).find(slot => slot.key === next?.slotKey);
  // Only this ready slot is awaiting a walkover. Other projects, spectator
  // fixtures and the historical draw remain visible.
  const awaitingRuling=world && pending?.status==='ready' && own.entries.some(row=>
    row.status==='withdrawn' && row.participant && pending.participantIds.includes(row.participant.id));
  const round = pending && !awaitingRuling && roundLabel(currentDraw,pending.stageKey,pending.round);
  const matchup=awaitingRuling ? null : pending?.participantIds.map(id=>currentDraw.paths.find(row=>row.participant.id===id)?.athletes.map(row=>row.name).join('／'));
  const blockedEntry=current&&operations&&phase==='unpublished'&&!choices.length&&!own.entries.length&&
    worldEntryAcuteBlock(trial,edition,project);
  const stateLabel = awaitingRuling ? '待裁决' : blockedEntry ? '因伤暂不能报名' :
    window?.reason ? '暂不可报' :
    choices.length && edition.level==='olympics' ? '待答复征召' :
    choices.length && profile.source.context.eventOpening==='five-v1' ? '可报名' :
    phases[phase] ?? (own.entries.length ? '报名处理中' : choices.length || !operations && gate?.status === 'eligible' ? '可报名' : own.window);
  const activeMatchIds = new Set(operations && current && !complete ? state.draws.filter(draw => draw.plan.projectId === project.id)
    .flatMap(draw => Object.values(draw.matches)).filter(match => !match.decided)
    .flatMap(match => match.task.entries.map(row => row.id)) : []);
  const actions = [];
  const info=projectPresentation(trial,project.id);
  const playingOther=world && pending && info.mine.length && !info.mine.some(({path})=>pending.participantIds.includes(path.participant.id));
  const awaitingOpponent=playingOther && info.mine.some(({path})=>!path.eliminated);
  if (current && !complete) {
    if (!world && next?.type === 'publish-draw') actions.push(btn('project','发布签表','primary',bits));
    if (!world && next?.type === 'confirm-groups') actions.push(btn('project','确认小组排名','primary',bits));
    if (next?.type === 'match' && !awaitingRuling || world && ['publish-draw','confirm-groups'].includes(next?.type) && own.entries.some(row=>row.status==='locked')) {
      const live = ['advance','ruling'].includes(next.action?.kind);
      if(awaitingOpponent)actions.push(btn('advance-opponent','推进至我方下一场','primary',bits));
      actions.push(btn('watch',live ? '继续观赛' : playingOther ? '旁观本场' : '赛前部署 / 观赛',playingOther?'soft':'primary',bits),btn('simulate-match','模拟单场','soft',bits),
        btn('simulate-project','模拟整个项目','soft',bits));
    }
    if (choices.length) actions.push(btn('entry-picker',choices.some(row=>row.injuryReview)?
      '核对伤情与报名费用':edition.level==='olympics'?'查看征召与费用':'选择阵容并查看费用',actions.length?'soft':'primary',bits));
    if (window?.action==='roster') actions.push(btn('build-lineup','安排'+labels[project.category]+'阵容','soft','data-category="'+project.category+'"'));
    else if(window?.action)actions.push(btn('nav',window.action==='recruitment'?'招募球员':'查看资金','soft','data-tab="'+window.action+'"'));
    if (!operations && !next && (world ? selectableProject(trial,edition,project) : entryActions(state,apps).length)) {
      actions.push(btn('register',entries.length ? '继续处理报名' : '报名并确认签位','primary',bits));
    }
    if (!world && !next && phase === 'unpublished' && entries.length) actions.push(btn('field-review','确认参赛人数','soft',bits));
  }
  const result = resultView(trial,project,info,mode??(complete?'mine':'draw'));
  const guide=routeGuide(state,project,info,pending);
  const playing = next?.type === 'match';
  const entered = own.entries.some(row=>['locked','accepted','pending','waitlisted'].includes(row.status));
  // A missing-lineup shortcut must not precede the novice's one playable entry.
  const priority = entered ? (playing ? 4 : complete ? 2 : 3) : actions.length && !window?.action ? 1 : 0;
  const hint = window?.reason ? html(window.reason) : current && !phase && !choices.length && !own.entries.length ?
    gate?.blockers?.includes('injury-blocked') ? '当前伤情无法参赛' :
    !operations && gate?.status === 'needs-confirmation' ? '需确认伤病参赛' :
    !operations && gate?.status === 'eligible' ? '请选择参赛阵容' :
    own.window==='报名开放' ? '暂无符合资格的阵容' : '' : '';
  // A live slot already identifies both players. Only fold the separate
  // registration line when it cannot expose a withdrawal or a second entrant.
  const liveSide=pending?.status==='live' && own.entries.length===1 && own.entries[0].status==='locked' &&
    activeMatchIds.has(own.entries[0].participant?.id) && matchup?.every(Boolean)
      ? pending.participantIds.indexOf(own.entries[0].participant.id) : -1;
  const showEntries = liveSide===-1 && own.entries.length && !(result && own.entries.every(row=>row.status==='locked') &&
    (phase==='completed' || current && world && resultForClub(info)));
  // Registration is still a deliberate choice in the picker. Here identify
  // a sole eligible side, not five more identical available-status badges.
  const preview=choices.length && stateLabel==='可报名' && !choices.some(c=>c.injuryReview) ?
    (choices.length===1 ? choices[0].name : choices.length+(project.category.endsWith('D')?' 组可选':' 人可选')) : '';
  const markup = `<article class="event-project"${selected?' aria-current="true"':''} data-project="${html(project.id)}"><div class="event-project-heading">
    <h3>${labels[project.category]}</h3>${preview?
      `<small class="entry-options">${html(preview)}</small>`:
      `<div>${round ? badge(round,true) : ''}${badge(stateLabel)}</div>`}</div>
    ${choices.length&&!commonFormat&&entryFormat(project)?`<p class="event-entry-note">${html(entryFormat(project))}</p>`:''}
    ${showEntries ? `<ul class="event-entrants" aria-label="我方报名">${own.entries.map(row=>{
      const participantId = row.participant?.id;
      const withdraw = operations && current && !complete && row.status==='locked' &&
          !activeMatchIds.has(participantId) && !info.paths.get(participantId)?.eliminated;
      return `<li><div><strong>${html(nameOf(trial,row.athleteIds))}</strong> ${badge(entryLabels[row.status] ?? row.status)}</div>
        ${withdraw ? btn('club-withdraw','退出报名','event-quiet',bits+` data-participant="${html(participantId)}"`) : ''}</li>`;
    }).join('')}</ul>` : hint ? `<p class="event-entry-note">${hint}</p>` : ''}
    ${playingOther?'<small class="spectator-label">其他选手对阵</small>':''}
    ${matchup?.every(Boolean)?`<p class="event-matchup">${matchup.map((name,i)=>
      i===liveSide?'<span class="event-mine">我方 · '+html(name)+'</span>':'<span>'+html(name)+'</span>').join(' <small>对</small> ')}</p>`:''}
    ${guide}
    ${actions.length ? `<div class="event-actions" aria-label="比赛操作">${actions.join('')}</div>` : ''}
    ${result ? `<details class="event-results"${mode || complete ? ' open' : ''}><summary>完整签表与赛果 · ${fieldCount(project.category,info.paths.size)}</summary>${result}</details>` : ''}</article>`;
  // A link from a specific athlete or fixture is deliberate. Present that
  // project first without hiding the other entries (including live matches).
  return {priority:selected?5:priority,markup,project,missing:!selected && window?.action==='recruitment' && !entered && !result && !next &&
    actions.length===1 && !complete && !own.entries.length ? window.reason : ''};
}

function teamScore(trial,team,tie) {
  if (!tie) return '';
  const sides=tie.teamIds.map(id=>teamName(trial,team.entrants.find(row=>row.id===id)?.representative));
  const wins=tie.outcome?.wins ?? [0,0];
  if (!tie.outcome) for (const child of tie.children) {
    const winner=child.result?.outcome?.winnerParticipantId;
    const side=winner ? child.result.task.participantIds.indexOf(winner) : -1;
    if (side>=0) wins[side]++;
  }
  const title=trial.state.rankings.settlements.find(row=>row.id===team.edition.id)?.titles
    ?.find(row=>row.title==='champion');
  const prize=trial.state.program?.finance?.entries.find(row=>row.reason==='team-prize' && row.reference===team.edition.id);
  const withdrew=tie.outcome?.reason==='withdrawal';
  const reason=withdrew?team.withdrawals.filter(row=>tie.teamIds.includes(row.teamId)).map(row=>
    html(sides[tie.teamIds.indexOf(row.teamId)])+' · '+(row.sourceId.endsWith(':travel')?'替补出行费用不足':'伤后无合资格替补')+'，本轮退赛。').join(' '):'';
  const entry=trial.state.world?.teamEntries?.find(row=>row.editionId===team.edition.id);
  const submitted=tie.lineups[tie.teamIds.indexOf(entry?.id)]?.lineup;
  const changed=submitted?.flatMap((ids,i)=>ids.every(id=>entry.lineup[i].includes(id))?[]:
    [labels[team.edition.team.lineup[i]]+' · '+html(nameOf(trial,ids))+' 替补出场']);
  return `<p class="event-matchup"><span>${html(sides[0])}</span> <strong aria-label="团体比分">${withdrew?'退赛裁决':wins.join(' : ')}</strong> <span>${html(sides[1])}</span></p>
    ${reason?'<p>'+reason+'</p>':''}
    ${changed?.length?'<p>'+changed.join(' · ')+'</p>':''}
    ${title?'<p>冠军 · '+html(teamName(trial,title.representative))+'</p>':''}
    ${prize?'<p>团体赛奖金 +'+prize.amountMinor.toLocaleString('zh-CN')+' TST</p>':''}`;
}

function fixtureTier(edition) {
  if (edition.kind!=='individual') return 'team';
  if (['world-tour-finals','world-championships','olympics'].includes(edition.level)) return 'major';
  if (edition.level.startsWith('super-')) return 'tour';
  if (['future-series','international-series','international-challenge','continental'].includes(edition.level)) return 'international';
  return 'local';
}

function disciplineStrip(trial,filter,windowFor) {
  if (!trial.state.program?.operations||!trial.profile.source.context.fullGame) return '';
  const {state}=trial;
  return '<div class="discipline-strip" role="group" aria-label="各项目最近一站">'+CATEGORIES.map(category=>{
    const stop=disciplineStop(trial,category);
    if(!stop)return '';
    const {current,project,edition,caption}=stop;
    const chosen=filter.category===category && filter.kind==='individual';
    let tag=caption;
    if(current){
      const phase=readIndividualProject(state,project.id)?.phase;
      const entered=entryStatus(trial,edition,project).entries.some(row=>row.status==='locked');
      const path=!completeProject(phase)&&!entered&&windowFor(edition,project);
      tag=completeProject(phase)?phases[phase]:entered?
        (resultForClub(projectPresentation(trial,project.id))?'我方出局':'已报名'):path.choices.length?(edition.level==='olympics'?'待答复':'可报名'):
        path.action==='roster'?'查阵容':path.action==='recruitment'?'待招募':path.reason?'暂不可报':caption;
    }
    return `<button type="button" class="soft" data-action="discipline" data-category="${category}" aria-pressed="${chosen}"
      aria-label="${labels[category]} · ${tag} · ${html(fixtureName(edition))}"><b>${labels[category]}</b><small>${tag}</small></button>`;
  }).join('')+'</div>';
}

// Keep all five category statuses visible. Several empty slots leading to the
// same recruitment screen need one destination, not four duplicate buttons.
function compactProjects(rows) {
  const gaps=rows.filter(row=>row.missing);
  if (gaps.length<2) return rows.map(row=>row.markup).join('');
  return rows.filter(row=>!row.missing).map(row=>row.markup).join('')+
    `<div class="event-bench"><div><h3>补齐阵容后再报名</h3>
      ${btn('nav','招募球员','soft','data-tab="recruitment"')}</div>
      ${gaps.map(({project,missing})=>`<p data-project="${html(project.id)}"><b>${labels[project.category]}</b>
        <span>${html(missing)}</span></p>`).join('')}</div>`;
}

const regions={asia:'亚洲',europe:'欧洲',africa:'非洲',oceania:'大洋洲',americas:'美洲'};
// The future calendar can promise a format and a published cutoff, not an
// invitation or a particular opponent. Group matching formats only.
function eventPreview(edition,projects,circuit,spotlight) {
  const selected=projects.find(p=>p.id===spotlight);
  const {representation,qualificationKind,rankingDateWeek}=edition.eligibility;
  const sameSeason=week=>describeWeek(week).season===describeWeek(edition.absoluteWeek).season;
  const date=week=>sameSeason(week)?'第 '+describeWeek(week).weekOfSeason+' 周':labelWeek(week);
  const gate=representation==='host-association'?'限主办协会':representation==='host-confederation'?'限主办洲':
    rankingDateWeek ? date(rankingDateWeek)+(qualificationKind==='olympic'&&seasonTwo(circuit)?'奥运资格榜':
      qualificationKind==='tour-finals'?'巡回积分榜':'世界排名') : '';
  const formats=new Map();
  for (const project of projects) {
    const [first,main]=project.stages;
    const format=first.kind==='qualifying' ? '资格赛 → '+main.capacity+' 签正赛' :
      first.kind==='group' ? first.groups+' 组循环 → '+first.advance+' 强淘汰赛' :
      first.capacity+' 签淘汰赛';
    if(!formats.has(format))formats.set(format,[]);
    formats.get(format).push(project);
  }
  const open=edition.entryOpenWeek===edition.entryCloseWeek ? date(edition.entryOpenWeek)+' 当周' :
    date(edition.entryOpenWeek)+' 至 '+date(edition.entryCloseWeek);
  return `<div class="event-body event-preview">
    <div><b>报名时间</b><span>${html(open)}</span></div>
    ${gate?`<div><b>参赛依据</b><span>${html(gate)}</span></div>`:''}
    ${[...formats].map(([format,group])=>{
      const target=group.includes(selected);
      const title=formats.size===1 ? (target?labels[selected.category]:'赛制') : group.map(p=>labels[p.category]).join('、');
      return `<div><b${target?' data-target-project="'+html(selected.id)+'"':''}>${title}</b><span>${html(format)}</span></div>`;
    }).join('')}
  </div>`;
}

// Locate the next real event and the season's headliners within the visible
// selection. The shortcuts do not infer participation, eligibility or results.
function seasonStops(ordered,week) {
  const labels={national:'全国赛',olympics:'奥运会','world-championships':'世锦赛','world-tour-finals':'总决赛'};
  const next=ordered.find(e=>e.absoluteWeek>=week);
  const seen=new Set();
  const stops=ordered.filter(e=>{
    if(!labels[e.level]||seen.has(e.level))return e===next;
    seen.add(e.level);
    return true;
  });
  if(stops.length<2)return '';
  return '<div class="season-stops" role="group" aria-label="定位赛历">'+stops.map(e=>{
    const date=describeWeek(e.absoluteWeek);
    const label=e===next&&e.absoluteWeek===week?'本周':labels[e.level]??'下站';
    return `<button type="button" class="quiet" data-action="locate-stop" data-id="${html(e.id)}"
      aria-label="定位第 ${date.weekOfSeason} 周 · ${html(fixtureName(e))}"${e===next?' data-next-stop':''}>
      <small>第 ${date.weekOfSeason} 周</small><b>${label}</b></button>`;
  }).join('')+'</div>';
}

export function eventsView(trial, filter = {}, modes = new Map(), folds) {
  const { state } = trial;
  const week = state.clock.absoluteWeek;
  const {season,weekOfSeason}=describeWeek(week);
  const world = isWorldTrial(trial);
  const time = filter.time || 'current';
  const archive=world && (time==='year'||time==='past');
  const chosenSeason=archive && Number(filter.season)>0 && Number(filter.season)<=season+Number(time==='year') ?
    Number(filter.season) : season;
  const seasonCount=season+Number(world&&time==='year');
  const crossesYear=world && time==='future' && weekOfSeason+8>WEEKS_PER_SEASON;
  const all = crossesYear ? [...scheduleFor(trial),...scheduleFor(trial,season+1)] : scheduleFor(trial,chosenSeason);
  // Share the same decision within this one render, never across revisions.
  const windows=new Map();
  const windowFor=(edition,project)=>{
    if(!windows.has(project.id))windows.set(project.id,registrationWindow(trial,edition,project));
    return windows.get(project.id);
  };
  const schedule = all.filter(row => !filter.kind || (filter.kind === 'individual') === (row.kind === 'individual'))
    .filter(row => (!filter.level || row.level===filter.level) && (!filter.region || row.venue.confederation===filter.region) &&
      (!filter.category || row.projects.some(project=>project.category===filter.category)))
    .filter(row => time === 'year' || (time === 'current' ? row.absoluteWeek === week :
      time === 'future' ? row.absoluteWeek > week && row.absoluteWeek <= week+8 : row.absoluteWeek < week));
  const club = career(trial).entities.clubs.find(row=>row.id===state.program?.clubId);
  const roster = new Set(managed(trial));
  const active = state.registration.entries.filter(row => ['locked','accepted','pending','waitlisted'].includes(row.status) &&
    row.athleteIds.some(id=>roster.has(id)));
  const byEdition=new Map();
  for(const row of active) {
    if(!byEdition.has(row.editionId))byEdition.set(row.editionId,new Set());
    byEdition.get(row.editionId).add(row.application.projectId);
  }
  const step = time==='current'?weekAction(state):null;
  const pending=time==='current'||active.some(row=>row.absoluteWeek===week && row.status==='locked') ? pendingPlayerProjects(trial):[];
  const booked=new Set(pending.flatMap(row=>row.entries));
  const obligations = active.filter(row => row.status==='locked' && (row.absoluteWeek>week ||
    row.absoluteWeek===week && (!world || booked.has(row))));
  for (const row of state.world?.teamEntries??[]) {
    if (row.at.absoluteWeek!==week)continue;
    const team=readTeamEdition(state,row.editionId);
    if (!team?.finish && !team?.resolution) obligations.push({editionId:row.editionId,absoluteWeek:week});
  }
  const settlement = step?.type === 'ranking' && step.action.kind.startsWith('settle');
  // Move the club's current fixtures first, never reorder the calendar itself.
  const due = new Set(obligations.map(row=>row.editionId));
  const ordered = time==='past' ? [...schedule].reverse() : time==='current' ?
    schedule.toSorted((a,b)=>Number(due.has(b.id))-Number(due.has(a.id))) : schedule;
  const card = edition => {
    const current = edition.absoluteWeek === week;
    const projects = edition.projects.filter(project=>!filter.category||project.category===filter.category);
    const myCount=projects.filter(project=>byEdition.get(edition.id)?.has(project.id)).length;
    const level = edition.levelName ?? levelLabels[edition.level] ??
      (edition.level.startsWith('super-') ? '超级 '+edition.level.slice(6) : edition.level);
    const host = edition.name.includes(edition.venue.name) ? '' : ' · '+edition.venue.name;
    const type = level + (edition.kind === 'individual' ? ' · 个人赛' : '') + host;
    const title = html(fixtureName(edition));
    const attrs = `data-edition="${html(edition.id)}" data-tier="${fixtureTier(edition)}"`;
    // A season can contain hundreds of full results. Render only the rows
    // that are opened. The closure belongs to this one render, never a save.
    const body=()=>{
      if(edition.kind==='individual' && edition.absoluteWeek>week && trial.profile.source.context.fullGame &&
         world && !byEdition.has(edition.id))return eventPreview(edition,projects,trial.profile.source.context.circuit,filter.spotlight);
      const team = edition.kind !== 'individual' && readTeamEdition(state,edition.id);
      const teamEntry=current && edition.kind!=='individual' && worldTeamEntry(trial,edition);
      // A calendar placeholder is not a draw. Publishing it here would lock out the player's team.
      const showDraw=team && !(team.phase==='unpublished' && teamEntry);
      const tie = team && (Object.values(team.ties ?? {}).find(t=>!t.outcome)??Object.values(team.ties ?? {}).at(-1));
      const formats=current && edition.kind==='individual' && !myCount && projects.length>1 ?
        new Set(projects.map(entryFormat)) : null;
      const commonFormat=formats?.size===1 && formats.values().next().value;
      const projected = edition.kind==='individual' ? compactProjects(projects.map(project=>
        projectView(trial,edition,project,modes.get(project.id),windowFor,filter.spotlight,commonFormat)).toSorted((a,b)=>b.priority-a.priority)) :
        '<p class="event-entry-note">'+edition.team.lineup.map(category=>html(labels[category])).join(' · ')+'</p>';
      return `<div class="event-body">
        ${current && edition.kind==='individual' && edition.projects.length===5 && trial.profile.source.context.eventOpening==='five-v1' && !myCount?
          '<p class="event-entry-note">每人限两项，双打需先安排搭档。</p>':''}
        ${commonFormat?`<p class="event-entry-note">${html(commonFormat)}</p>`:''}
        ${current || time==='past' ? '' : `<p class="event-future">报名截止 · ${html(labelWeek(edition.entryCloseWeek))}${myCount ? ` · 我方 ${myCount} 项` : ''}</p>`}
        ${showDraw ? `<div class="event-project"><div class="event-project-heading"><h3>团体对抗</h3>
          ${badge(phases[team.phase] ?? team.phase)}${team.finish ? badge(state.rankings.settlements.some(row => row.id === edition.id) ? '已确认' : '待确认',true) : ''}</div>
          ${current && !team.finish && !team.resolution && (!world || teamEntry?.entered) ? `<div class="event-actions">${btn('team','查看阵容与对抗','primary',`data-id="${html(edition.id)}"`)}</div>` : ''}
          ${teamScore(trial,team,tie)}
          ${teamBoard(trial,team)}
          ${tie?.children.length ? `<details class="event-results"><summary>对抗赛果</summary><div class="score-list">${tie.children.map(child => child.result?.outcome ?
            scoreCard(tie.lineups.map(row => athleteNames(trial,row.lineup[child.index])),child.result.outcome.playedScore,
              child.result.outcome.kind,child.result.task.participantIds.indexOf(child.result.outcome.winnerParticipantId)) :
            `<p>${labels[child.category]} · ${html(outcomes[child.status] ?? '待开赛')}</p>`).join('')}</div></details>` : ''}</div>`
          : teamEntry ? `<div class="event-project"><div class="event-project-heading">
            <h3>${teamEntry.kind==='club-team'?'俱乐部阵容':'国家队征召'}</h3>
            ${badge(teamEntry.entered?'已参加':teamEntry.canEnter?'可参赛':'等待资格')}</div>
            ${teamEntry.lineup?.length ? `<ul class="event-entrants">${teamEntry.lineup.map((ids,i)=>
              `<li><strong>${labels[edition.team.lineup[i]]}</strong><span>${html(nameOf(trial,ids))}</span></li>`).join('')}</ul>` :
              `<p class="event-entry-note">${html(teamEntry.reason ?? '本周没有完整合资格阵容。')}</p>`}
            ${teamEntry.reason && teamEntry.lineup?.length ? `<p class="event-entry-note">${html(teamEntry.reason)}</p>` : ''}
            ${teamEntry.kind==='national-team'&&teamEntry.canEnter?'<p class="event-entry-note">由代表队安排出场并承担旅费。只可调整我方球员的战术；不接受可在推进时谢绝。</p>':''}
            ${teamEntry.travelCost > 0 ? `<p class="event-entry-note">预计预留 ${teamEntry.travelCost.toLocaleString('zh-CN')} TST</p>` : ''}
            ${teamEntry.canEnter && !teamEntry.entered ? `<div class="event-actions">${btn('world-team-enter',
              teamEntry.kind==='club-team'?'确认阵容并参赛':'接受征召','primary',`data-id="${html(edition.id)}"`)}</div>` :
              teamEntry.entered ? btn('team','进入团体赛事','primary',`data-id="${html(edition.id)}"`) :
              teamEntry.kind==='club-team' && !teamEntry.lineup.length ? btn('nav','调整出场阵容','soft','data-tab="roster"') : ''}</div>`
          : projected || '<p class="event-entry-note">团体安排将在赛事周显示。</p>'}
        ${current ? `<details class="event-rules"><summary>赛事与报名信息</summary><p>报名截止 · ${html(labelWeek(edition.entryCloseWeek))}${edition.eligibility.rankingDateWeek ?
          ' · 截止榜为第 '+edition.eligibility.rankingDateWeek+' 周' : ''}</p></details>` : ''}</div>`;
    };
    if (time==='current') return `<section class="card event-edition event-now" ${attrs}>
      <header class="event-heading">${eventBadge(edition)}<p class="eyebrow">${html(type)}</p><h2>${title}</h2></header>${body()}</section>`;

    const date=describeWeek(edition.absoluteWeek);
    const joined=myCount ? '我方 '+myCount+' 项' :
      state.world?.teamEntries?.some(row=>row.editionId===edition.id) ? '我方参赛' : '';
    const deadline=edition.absoluteWeek>week && edition.entryCloseWeek!==edition.absoluteWeek ?
      ' · 第 '+describeWeek(edition.entryCloseWeek).weekOfSeason+' 周截止' : '';
    const prefix=date.season!==season&&!crossesYear?'第 '+date.season+' 季 · ':'';
    const summary = prefix+(edition.kind==='individual' ?
      level+' · '+projects.map(project=>labels[project.category]).join('、')+host : type+(filter.category?' · '+labels[filter.category]:''));
    folds?.set(edition.id,{ids:projects.map(row=>row.id),body});
    return `<details class="event-edition fixture" ${attrs}>
      <summary><span class="fixture-week"><b>${String(date.weekOfSeason).padStart(2,'0')}</b>${current ? '本周' : crossesYear && date.season>season ? '下季' : '周'}</span>
        <span class="fixture-name"><strong>${eventBadge(edition)}${title}</strong><small>${html(summary+deadline)}${joined ? ` · <b>${joined}</b>` : ''}</small></span>
      </summary>${folds?'':body()}</details>`;
  };
  const selected=[({individual:'个人赛',team:'团体赛'})[filter.kind],labels[filter.category],
    levelLabels[filter.level]??filter.level?.replace('super-','超级 '),regions[filter.region]].filter(Boolean);
  const filterCount=selected.length;
  const raceWindow=world && seasonTwo(trial.profile.source.context.circuit) &&
    (time==='year' || time==='current' && schedule.some(e=>e.level==='olympics')) && worldOlympicRace(state);
  const race=raceWindow && (chosenSeason===season || chosenSeason===raceWindow.season) && raceWindow;
  const jump=race ? btn('olympic-standings','第 '+race.season+' 季奥运资格'+
    (race.locked?' · 已锁榜':' · 查看进度')+' ›','quiet race-stop',filter.category?'data-category="'+html(filter.category)+'"':'') : '';
  const seasonNav=archive && seasonCount>1 ? `<div class="season-switch">
    ${btn('season-step','‹ 上季','quiet',chosenSeason>1?'data-season="'+(chosenSeason-1)+'"':'disabled')}
    <b>第 ${chosenSeason} 季 · ${chosenSeason>season?'下季预览':ordered.length+' 站'}</b>
    ${btn('season-step','下季 ›','quiet',chosenSeason<seasonCount?'data-season="'+(chosenSeason+1)+'"':'disabled')}</div>`:'';

  return `<div class="event-toolbar"><div class="event-page-heading">
    <h1>赛事</h1><div class="event-club">${club ? `<span data-celebration-crest aria-hidden="true"></span>${html(club.name)}` : html(labelWeek(week))}</div></div>
    <div class="event-tabs event-tabs-full" role="group" aria-label="赛事时间">${[['current','本周'],['future','近期'],['year','全年'],['past','历史赛果']].map(([id,label])=>
      btn('events-time',label,'soft',`data-time="${id}" aria-pressed="${time===id}"`)).join('')}</div>
    <div class="event-utilities"><details><summary>筛选赛历${filterCount ? ' '+filterCount : ''}</summary>
      <form id="schedule-filter" class="form-row">${selection('kind','赛事分类',opt([['','全部'],['individual','个人赛'],['team','团体赛']],filter.kind))}
      ${selection('category','项目',opt([['','全部'],...Object.entries(labels)],filter.category))}
      ${selection('level','等级',opt([['','全部'],...[...new Set(all.map(edition=>edition.level))].map(key=>[key,levelLabels[key]??key.replace('super-','超级 ')])],filter.level))}
      ${selection('region','地区',opt([['','全部'],...Object.entries(regions)
        .filter(([id])=>all.some(row=>row.venue.confederation===id))],filter.region))}
      ${archive && seasonCount>1 ? selection('season','赛季',opt(Array.from({length:seasonCount},(_,i)=>[String(i+1),`第 ${i+1} 赛季`]),String(chosenSeason))) : ''}</form></details>
      <details><summary>我方计划 ${obligations.length || ''}</summary>${obligations.length ? `<ul class="fact">${obligations.map(row=>{
        const edition=scheduleFor(trial,describeWeek(row.absoluteWeek).season).find(edition=>edition.id===row.editionId);
        const caption=(edition ? fixtureName(edition) : '赛事')+' · '+(labels[row.category]??'团体赛')+' · '+labelWeek(row.absoluteWeek);
        return '<li>'+(edition?btn('find-fixture',caption,'quiet schedule-link','data-id="'+html(row.application?.projectId??row.editionId)+
          '" data-time="'+(row.absoluteWeek===week?'current':'year')+'" data-season="'+describeWeek(row.absoluteWeek).season+'"'):html(caption))+'</li>';
      }).join('')}</ul>` : '<p>暂无已确认的参赛安排。</p>'}</details></div></div>
    ${filterCount?`<div class="schedule-choice"><b>${html(selected.join(' · '))}</b>${btn('reset-events','清除筛选','quiet')}</div>`:''}
    ${time==='current'||filter.jump?disciplineStrip(trial,filter,windowFor):''}
    ${time==='current' && settlement ? `<section class="card event-next"><strong>已有项目完赛</strong>${btn('settle-events','更新已确认赛果','soft')}</section>` : ''}
    ${time==='current' ? '' : seasonNav || (!ordered.length?'':`<p class="fixture-count">${crossesYear?'第 '+season+' 至 '+(season+1):'第 '+chosenSeason} 赛季 · ${time==='future'?'未来 8 周':time==='year'?'年度赛历':'历史赛果'} · ${ordered.length} 站</p>`)}
    ${time==='year' ? seasonStops(ordered,week) : ''}${jump}
    ${ordered.length ? `<div class="event-list">${ordered.map(card).join('')}</div>` : `<section class="card"><p>${time==='current' ? '本周暂无符合筛选的赛事。' : '此筛选暂无赛事。'}</p></section>`}
    ${time==='current' && !currentPublication(trial) && !world ? `<section class="card event-next"><strong>本周报名排名</strong>${btn('week','发布本周排名','soft')}</section>` : ''}
    ${time==='current' && world ? `<div class="event-week">${pending.length?'<small>我方还有 '+pending.length+' 个项目待赛</small>':''}${btn('world-week','完成本周并推进','primary')}</div>` : ''}`;
}

export function worldView(trial, filter={}) {
  const { athletes,associations }=career(trial).entities;
  const names=new Map(associations.map(row=>[row.id,row.name]));
  const rows=athletes.filter(row=>(!filter.association || filter.association===row.associationId) &&
    (!filter.query || row.name.toLowerCase().includes(filter.query.toLowerCase())) &&
    (!filter.status || filter.status===row.status));
  const news=worldNews(trial);
  // Localize only verified event prefixes. Names, doubles partners and unrecognized dispatches stay intact.
  const newsIds=new Set(news.map(item=>item.id));
  const fixtures=new Map();
  for (const edition of trial.state.registration.editions) {
    for (const project of edition.projects) if (newsIds.has(project.id)) {
      fixtures.set(project.id,{edition,category:project.category});
    }
  }
  for (const edition of trial.state.teamEditions ?? []) if (newsIds.has(edition.id)) fixtures.set(edition.id,{edition});
  const [lead,...archive]=news.map(({week,id,message})=>{
    const {edition,category}=fixtures.get(id) ?? {};
    const date=labelWeek(week).replace('赛季','季').replaceAll(' ','');
    const prefix=edition && edition.name+' · ';
    if (!prefix || !message.startsWith(prefix)) return `<small>${html(date)}</small><p>${html(message)}</p>`;
    const type=category ? labels[category] : '团体赛';
    const result=message.slice(prefix.length);
    const score=category && result.startsWith(category+' · ') ? result.slice(category.length+3) : result;
    return `<small>${html(date)} · ${html(type)}</small><strong>${html(fixtureName(edition))}</strong><p>${html(score)}</p>`;
  });
  const size=12;
  const pages=Math.ceil(rows.length/size);
  const page=Math.min(Math.max(0,Math.trunc(Number(filter.page)||0)),Math.max(0,pages-1));
  const visible=rows.slice(page*size,(page+1)*size);
  return `<div class="between ranking-title"><h1>羽坛</h1>${btn('nav','返回排名','soft','data-tab="ranking"')}</div>
    <div class="world-overview">
      <section class="world-wire"><div class="event-heading"><h2>羽坛通讯</h2>
        ${lead || '<p>赛事及赛季名册确认后才会出现记录。</p>'}</div>
        ${archive.length ? `<details><summary>更多快讯 · ${archive.length} 则</summary>
          <ul>${archive.map(story=>`<li>${story}</li>`).join('')}</ul></details>` : ''}
      </section>
      <form id="world-filter" role="search">
        <input type="search" name="query" aria-label="球员姓名" placeholder="球员姓名" value="${html(filter.query ?? '')}">
        <div class="form-row">${selection('association','协会',opt([['','全部协会'],...associations.map(row=>[row.id,row.name])],filter.association))}
          ${selection('status','球员状态',opt([['','全部状态'],['active','现役'],['retired','已退役']],filter.status))}</div>
        <button type="submit" class="primary">筛选球员</button>
      </form>
    </div>
    <section class="card world-people"><h2 id="world-count" tabindex="-1">球员 · ${rows.length}</h2><ul class="fact">${visible.map(row=>
      `<li class="between"><div>${membersWithPortraits(trial,[row.id],true)}<p class="muted">${html(names.get(row.associationId))} · ${row.status==='retired'?'已退役':'现役'}</p></div>
      ${btn('athlete','球员档案','soft',`data-id="${html(row.id)}" data-from="world"`)}</li>`).join('') || '<li>暂无符合查询的球员。</li>'}</ul>
      ${pages>1?`<div class="world-pages">${btn('world-page','上一页','soft',`data-page="${page-1}" ${page===0?'disabled':''}`)}
        <span>${page+1} / ${pages}</span>${btn('world-page','下一页','soft',`data-page="${page+1}" ${page+1===pages?'disabled':''}`)}</div>`:''}
    </section>${worldLegacyView(trial)}`;
}

export function soundControls({ settings, ready }, voiceId) {
  const names = [['en-female','英语女声'],['zh-female','普通话女声'],['off','关闭播报']];
  return `<div class="stack"><div class="buttons">${btn('audio-enable',ready ? '声音已启用' : '启用声音','soft',ready ? 'disabled' : '')}
    ${btn('audio-disable','全部静音','soft',settings.enabled ? '' : 'disabled')}</div>
    <label>裁判语音<select id="${voiceId}" data-sound-voice>${opt(names,settings.voice)}</select></label>
    <div class="grid settings-grid">${Object.entries(soundChannels).map(([key,label]) => `<label>${html(label)}
      <input type="range" min="0" max="100" step="1" value="${settings.levels[key]}" data-sound-level="${key}"></label>`).join('')}</div></div>`;
}

export function watchView(trial, selection, projection, sound, spectatorAssist=true) {
  const { initial, match, members } = projection;
  const games = initial?.score.games ?? [];
  const side = members.findIndex(ids => ids.some(id => managed(trial).includes(id)));
  const sides=side!==-1 ? [0,1].map(i=>i===side?'我方':'对手') :
    members.map(ids=>Array.from(nameOf(trial,ids)).slice(0,3).join(''));
  const medical = initial && readMedical(trial.state,initial);
  const interval = Boolean(initial?.interval);
  const canAdjust = !medical && interval && side !== -1 && initial.tactics[side].mode === 'manual';
  const applied = canAdjust && career(trial).settlement.receipts.some(({ command }) => command.type === 'set-match-tactic' &&
    command.matchId === initial.matchId && command.seq === initial.seq && command.side === side);
  const edition=scheduleFor(trial).find(row=>selection.team ? row.id===selection.id :
    row.projects?.some(project=>project.id===selection.id));
  const round=!selection.team && match && roundLabel(readIndividualResults(trial.state,selection.id),match.stageKey,match.round);
  return `<section class="card stack live-match">
      <header class="watch-heading">${btn('nav','返回赛事','quiet','data-tab="events"')}
        <div><small>${html(edition?.name)}</small><h1>${html(projection.title)}${round?' · '+html(round):''}</h1></div>
        <span class="pill gold" data-watch-state>${initial?'比赛中':'赛前热身'}</span></header>
      <div class="live-scoreboard" role="group" aria-label="比赛计分板">
        <span class="visually-hidden" aria-hidden="true" id="watch-score">${(initial?.score.points ?? [0,0]).join(' : ')}</span>
        <div class="live-scorehead"><span>球员</span><span>局</span><span>分</span></div>
        ${members.map((ids,index)=>`<div class="live-scoreline" data-live-side="${index}" data-side-name="${html(sides[index])}">
          <span class="live-team"><b><i role="img" aria-label="发球方" ${initial?.score.server===index?'':'hidden'}></i></b>
          <span>${identityLine(trial,projection,index)}</span></span>
          <span data-live-games>${initial?.score.gameWins[index]??0}</span>
          <span data-live-points>${initial?.score.points[index]??0}</span></div>`).join('')}
      </div>
      <p class="muted" id="watch-games">${games.length ? '已结束局分 · ' + games.map(pair => pair.join(' : ')).join(' / ') : '三局两胜 · 15 分制'}</p>
      ${coachBand(trial,selection,projection,side,canAdjust,applied)}
      <canvas class="court" id="court" data-local-side="${side}" role="img" aria-label="羽毛球场实时画面" data-assist="${spectatorAssist?'on':'off'}" data-venue="${html(edition?.venue?.name)}" data-level="${html(edition?.level)}" data-level-name="${html(edition?.levelName ?? levelLabels[edition?.level] ?? (edition?.level?.startsWith('super-')?'超级 '+edition.level.slice(6):''))}"></canvas>
      <div class="buttons watch-controls"><button class="primary" id="watch-next" data-action="watch-next">${medical ? '确认间歇检查' :
        initial ? interval ? '继续下一段' : '继续比赛' : '进入比赛'}</button>
        ${btn('watch-pause','暂停','soft','hidden')}${btn('simulate-match','模拟单场','soft',`data-id="${html(selection.id)}"`)}
        <select aria-label="播放速度" id="watch-speed"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></div>
      ${medical?.injuries.length ? `<p id="medical-review">医疗检查 · ${medical.injuries.map(row => html(nameOf(trial,[row.athleteId]))+' '+html(row.region)).join(' / ')}</p>
        <p>${medical.mustRetire ? '按当前伤病规程必须终止相关球员的比赛。' : '检查允许继续比赛，可在确认后继续或选择退赛。'}</p>
        ${!medical.mustRetire && medical.injuries.some(row => row.side === side) ?
          btn('medical-retire','确认伤退','quiet',`data-side="${side}"`) : ''}` : ''}
      ${match?.outcome ? `<p>${html(outcomes[match.outcome.kind] ?? match.outcome.kind)}</p>` : ''}
      <p data-art-status hidden></p><details><summary>观赛设置</summary><label><input type="checkbox" data-action="spectator-assist" ${spectatorAssist?'checked':''}> 赛场辅助提示</label><select data-action="visual-mode" aria-label="比赛画面" hidden>
        <option value="pixel">像素画面</option><option value="classic">经典画面</option></select>${soundControls(sound,'watch-voice')}</details>
    </section>`;
}

export function teamView(trial, id, next) {
  const team = readTeamEdition(trial.state,id);
  const tie = team.ties?.[next?.action.tieKey]??Object.values(team.ties ?? {}).at(-1);
  return `${btn('nav','返回赛事','quiet','data-tab="events"')}${heading(team.edition.name,'团体赛')}
    <section class="card stack"><h2>出场顺序</h2>${teamScore(trial,team,tie)}${teamBoard(trial,team)}
      <ul class="fact">${team.edition.team.lineup.map((category,index) => `<li><b>${labels[category]}</b> ·
        ${tie?.lineups.every(Boolean) ? html(tie.lineups.map(row => nameOf(trial,row.lineup[index])).join(' 对 ')) : '等待提交阵容'} ·
        ${html(outcomes[tie?.children[index]?.status] ?? (tie?.children[index]?.status === 'decided' ? '完赛' : '待进行'))}</li>`).join('')}</ul>
      ${next?.action.kind === 'child' ? `<div class="buttons">${btn('watch','赛前部署 / 观赛','primary',`data-id="${html(id)}" data-team="true"`)}
        ${btn('simulate-match','模拟单场','soft',`data-id="${html(id)}" data-team="true"`)}
        ${btn('simulate-project','模拟完整对抗','soft',`data-id="${html(id)}" data-team="true"`)}</div>` :
      next ? btn('team-next',next.action.kind === 'publish' ? '发布团体签表' : next.action.kind === 'confirm-tie' ? '确认团体赛果' : '确认并锁定阵容','primary') :
      '<p>团体赛事已结束，赛果可在赛事页查看。</p>'}
    </section>`;
}

export function watchProjection(trial, selection) {
  if (selection.team) {
    const record = readTeamEdition(trial.state,selection.id);
    const tie = record.ties && (selection.tieKey ? record.ties[selection.tieKey] : Object.values(record.ties)[0]);
    const child = tie?.children[selection.child ?? tie.children.find(row => !['decided','not-held'].includes(row.status))?.index];
    const match = child?.result;
    // Warm-up has no match task yet. Use the locked entrants in court order,
    // never a player's home association. A live task must agree with that tie.
    const members=tie?.lineups?.map(row=>row?.lineup?.[child?.index] ?? []) ?? [[],[]];
    const {edition}=record,task=match?.task;
    const kind=edition.kind==='club-team'?'club':edition.kind==='national-team'?'association':null;
    const sides=tie?.teamIds?.map(id=>record.entrants?.find(row=>row.id===id));
    const confirmed=kind && child && tie.lockedAt && child.category===edition.team.lineup[child.index] &&
      sides?.length===2 && sides[0]!==sides[1] &&
      (!match || (task?.source?.editionId===edition.id && task.source.teamKind===edition.kind &&
        task.source.tieKey===tie.key && task.category===child.category)) &&
      sides.every((side,i)=>{
        const rep=side?.representative,ids=members[i],entry=task?.entries?.[i];
        return rep?.kind===kind && side.sourceId && side.id==='team:'+edition.id+':'+rep.id &&
          ids?.length===(child.category.endsWith('D')?2:1) && new Set(ids).size===ids.length &&
          ids.every(id=>side.athleteIds?.includes(id) && side.membershipSources?.[id]) &&
          (!match || (entry?.representative?.kind===kind && entry.representative.id===rep.id &&
            entry.athleteIds?.length===ids.length && ids.every((id,j)=>id===entry.athleteIds[j])));
      });
    return { title: labels[child?.category] ?? record.edition.name, match,
      initial: matchBoundary(trial.state,match?.task?.id), members,
      representatives:confirmed?sides.map(side=>side.representative):null,
      terminal: !child || ['decided','not-held'].includes(child.status) };
  }
  const result = readIndividualResults(trial.state,selection.id);
  const match = slotsOf(result).find(row => row.key === selection.slotKey);
  return { title: labels[result.category], match, initial: matchBoundary(trial.state,match?.taskId),
    members: match?.participantIds.map(id => result.paths.find(path => path.participant.id === id).participant.athleteIds) ?? [[],[]],
    terminal: !match || match.decided };
}

export function fileView(trial, hasSaved, others = [], sound = null) {
  return `${heading('生涯存档')}${trial ? `<section class="card stack save-slot">
    <div class="between"><h2>${html(founder(trial).name)}</h2>${badge('当前生涯')}</div>
    <p>${html(labelWeek(trial.state.clock.absoluteWeek))} · 已确认 ${trial.session.sequence} 笔操作</p>
    ${btn('export','导出完整备份','primary')}
    <details class="save-repair"${trial.blocked || trial.pending?.().length?' open':''}>
      <summary>核对或重读进度</summary>
      <p>上次操作中断时，先核对原操作。需要重新载入时，再重读已确认生涯。</p>
      <div class="buttons">${btn('retry','核对原操作')}${btn('reload','重读已确认生涯')}</div></details></section>
    <details class="card" data-wardrobe hidden><summary>试玩球衣与徽章</summary>
      <form class="stack" id="wardrobe"><div class="between"><p class="muted">本地示例配色。协会队服按原创配色及国旗识别。</p><span data-club-mark></span></div>
        <div class="form-row"><label>球衣图案<select name="pattern" aria-label="球衣图案"></select></label>
        <label>徽章<select name="crest" aria-label="徽章"></select></label>
        <label>主色<input type="color" name="primary"></label><label>副色<input type="color" name="secondary"></label>
        <label>下装<select name="bottom" aria-label="下装"><option value="shorts">短裤</option><option value="skirt">运动裙</option></select></label>
        <label>球拍<select name="racket" aria-label="球拍"><option value="R01">青色</option><option value="R02">玫紫</option></select></label></div>
        <button class="primary" type="submit">保存球衣</button><output data-style-status aria-live="polite"></output>
      </form></details>` : ''}
    ${sound ? `<details class="card"><summary>声音与音量</summary>${soundControls(sound,'files-voice')}</details>` : ''}
    <section class="card stack"><h2>恢复或另开生涯</h2><p class="muted">同一生涯会保留已核实的最新进度，导入旧备份不会回退。请保留原文件。</p>
    <p class="muted">如果核验中断，重新打开游戏，先核对生涯和周次。需要时再选原备份。</p>
    ${btn('import','选择 .sdc 备份')}${btn('new','回到标题，另开生涯','quiet')}${!trial && hasSaved ? btn('resume','继续存档','primary') : ''}</section>
    ${others.length ? `<section class="card stack"><h2>其它本地生涯</h2>${others.map(row =>
      btn('open-slot',row.name,'soft',`data-slot="${html(row.slot)}"`)).join('')}</section>` : ''}`;
}
