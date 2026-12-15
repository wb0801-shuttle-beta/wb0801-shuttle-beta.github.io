import { mountOlympusRecovery } from './olympus-recovery.js';
import { requireWritableCareer } from './career-guard.js';
import { managementEnded } from '../../src/athletics-preview/management.js';
import { ATTRIBUTE_KEYS } from '../../src/core/attributes.js';
import {seasonWeeks} from './growth-journal.js';
import { applyTemplate, changeDraftRating, createDraft, draftRatingBounds, editDraft, resetDraft } from '../../src/core/creation-draft.js';
import { createWatch } from '../../src/watch/player.js';
import { bindCoach, openingOrder, matchCard } from './coach.js';
import { bindScoreboard, confirmWatchExit, createWatchBookmarks, playbackState, warmupFrame } from './watch-ui.js';
import { createReferee } from '../../src/watch/referee.js';
import { createAthleticsAudio } from '../../src/watch/athletics-audio.js';
import { seasonDetail } from './event-journey.js';
import { livingPin } from '../../src/world/mature-history.js';
import { olympusPin } from '../../src/world/living-history.js';
import { WRITER_EDITION, newStarterDescriptor } from '../../src/athletics-preview/profile.js';
import { activeTrial, knownTrials, messageFor, openTrial, restoreTrial, slotName, trialReference } from '../../src/athletics-preview/session.js';
import { entryActions, projectAction, readMedical, weekAction } from '../../src/athletics-preview/play.js';
import { athleteView, creationView, eventsView, fileView, focusOptions, founderLooks, homeView, navView, olympicDestination, rankingView, rosterPeople, rosterView, soundControls, teamView,
  tutorialTrail,trainingContinuation,trainingPlanText,trainingView, watchProjection, watchView, worldView,labelWeek } from './views.js';
import { appearanceOptions, decoratePixel, mountAppearanceCourt, previewFounder, previewFounding, previewLookOptions, setViewerStyle, visualStorage } from './pixel-ui.js';
import { projectPresentation,managedIds, pendingPlayerProjects, playerMatchAction, recoveryPlan, trainingRows } from '../../src/athletics-preview/career-view.js';
import { inspectInjuryTraining } from '../../src/training/injury.js';
import { TRAINING_INTENSITIES } from '../../src/training/conditioning.js';
import { clubView,clubWelcome,defaultClubName,openingView,practiceView,bookingPage } from './club-ui.js';
import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { playStory } from './story-ui.js';
import { recruitmentView, showSigningAward } from './recruitment-ui.js';
import { mountRecruitReveal } from './reveal-ui.js';
import { eventEntryPicker,eventEntryOption,entryReviewPicker,guidedOperations,operationsHelp,rosterControls,rosterSeatCommand,rosterSeatView } from './operations-ui.js';
import { canOpenLegacyRecruitment, RECRUIT_NAME_POLICY } from '../../src/athletics-preview/recruitment.js';
import { boundaryMedicalReview, disciplineStop, openDoubles, isWorldTrial, nextWorldCommand, pendingPlayerTeams, worldMatchStart, worldTeamAction, worldTeamEntry } from '../../src/world/career.js';
import { FOUNDER_LOOK_OPTIONS,atelierLookFromSeed as founderLookFromSeed } from '../../src/watch/pixel-identity.js';
import { createPairId,isPairCategory } from '../../src/core/identity.js';
import { readClubRoster } from '../../src/core/roster.js';
import { labels,btn as continueButton } from './ui-parts.js';
import { careerPulse, mountRewards, rewardNotice } from './rewards-ui.js';
import { managementCommandFromDataset,officeFeedback } from './management-ui.js';
import { successionOpportunity } from '../../src/athletics-preview/legacy.js';
import { selectAnnualSeason } from './legacy-ui.js';
import { mountClubScene } from './club-scene-ui.js';
import { trainingJournal, journalView } from './training-journal.js';
import { showWeekSummary } from './week-summary-ui.js';
import { practiceCue,trainingSupportText } from './training-story.js';
import { managementTraining } from '../../src/athletics-preview/management.js';

if (location.origin !== '127.0.0.1' && location.hostname !== '127.0.0.1' && location.hostname !== 'localhost' && location.hostname !== 'wb0801-shuttle-beta.github.io') throw new Error('OLYMPUS Beta is not available on this host');
const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const notice = document.querySelector('#notice');
const menu = document.querySelector('#career-menu');
const menuDialog = document.querySelector('#game-menu');
const file = document.querySelector('#backup-file');
const audio = createAthleticsAudio(visualStorage);
const voice = createReferee(globalThis,{ context:audio.context, destination:audio.voiceBus });
const controller = navigator.serviceWorker;
let trial, tab = 'home', selection, rating = 'WS', speed = 1;
let busy = false, updated = false, stopAfterSave = false, message = '', automatic = false;
let player, court, animation, lastStamp, playingClip = false;
let spectatorAssist = true;
const bookmarks = createWatchBookmarks();
let currentClip, resumedClip = false;
let selectedAthlete, profileFrom = 'roster', rosterFilter = {}, scheduleFilter = {}, worldFilter = {};
let draftWeek, readNotices = new Set();
let rankingFilter={},eventOrigin;
let recruitFilter={}, selectedCandidate, recruitScroll=0, revealPlayer;
const visualSeed=()=>crypto.randomUUID().replaceAll('-','');
const initialCreation=()=>{
  const appearanceSeed=visualSeed();
  return applyTemplate(createDraft({profile:{name:'',sex:'female',association:'MYS',
    hand:'right',adultHeight:173,appearanceSeed,founderLook:founderLookFromSeed('female',appearanceSeed)}}),'balanced');
};
let creation=isSecureContext ? initialCreation() : null, creationStep='cover', foundingDraft;
let lookTrait='hair', rosterSeat, entryProject, entryReview, profileReturn;
let story;
let rewardTimeout;
const recruitmentGate=(program,week)=>program?.clubId && ['recruitment-next','candidate-review'].includes(program.phase) &&
  (program.recruitment?.version || canOpenLegacyRecruitment(program,week));
const trainingDrafts = new Map(), resultModes = new Map();
const sound = () => ({ settings:audio.settings(),ready:audio.ready() });
let selectedVoice, enabledOnce = false;

async function enableAudio(force = false) {
  const ready = await audio.enable();
  if (!ready) {
    if (force) status('此浏览器暂未开启声音。可在观赛设置再次启用。');
    return;
  }
  const profile = audio.settings().voice;
  if (force || selectedVoice !== profile) {
    selectedVoice = profile;
    await voice.prepare(profile);
  }
  for (const control of document.querySelectorAll('[data-action="audio-enable"]')) {
    control.disabled = true;
    control.textContent = '声音已启用';
  }
  for (const control of document.querySelectorAll('[data-action="audio-disable"]')) control.disabled = false;
  if (force) status(profile === 'off' ? '声音已启用，裁判播报关闭。' : voice.status().status);
}

function prepareViews() {
  rankingFilter={};
  eventOrigin=undefined;
  selectedAthlete = undefined;
  rosterFilter = {};
  rosterSeat=entryProject=entryReview=undefined;
  profileReturn=undefined;
  scheduleFilter = {};
  worldFilter = {};
  recruitFilter={};
  selectedCandidate=undefined;
  recruitScroll=0;
  foundingDraft=undefined;
  resultModes.clear();
  draftWeek = undefined;
  trainingDrafts.clear();
  try { readNotices = new Set(JSON.parse(visualStorage.getItem('read-notices:'+trial.state.careerId) ?? '[]')); }
  catch { readNotices = new Set(); }
}

function status(text = '') {
  message = text;
  notice.textContent = text;
  notice.hidden = !text;
}
const ctx = () => trial.profile.source.context;
const options = extra => ({ managedAthleteIds: managedIds(trial), ...extra });
const choosePlay = (id, team, extra) => team ? worldTeamAction(trial.state,id,ctx(),options(extra)) :
  worldMatchStart(trial.state,ctx(),projectAction(trial.state,id,options(extra)));
const acknowledgement = (error, selection) => {
  const review = error.details;
  if (error.code !== 'confirmation-required' || !Array.isArray(review)) return null;
  const projection = watchProjection(trial, selection);
  const players = projection.members.flat();
  return players.filter((_,index) => review[index]?.match?.status === 'confirmation-required');
};

function clearPlayback(keepVoice = false) {
  story?.dispose();story=undefined;
  cancelAnimationFrame(animation);
  lastStamp = undefined;
  if (playingClip && tab !== 'watch') currentClip?.park();
  currentClip = undefined;
  resumedClip = false;
  player = null;
  showScore = null;
  court?.dispose();
  court = null;
  if (!keepVoice) voice.stop();
  audio.clipEnded();
  playingClip = false;
  delete main.dataset.playback;
}

let showScore;
function drawWatch() {
  if (!player || !court) return;
  const { frame, score, playing, lastPoint } = player.view();
  court.draw(frame);
  if (playingClip && playing) audio.observeFrame(frame);
  showScore(score,frame,lastPoint);
  return playing;
}

function refreshAllocation() {
  const {ratings,unallocated}=creation.allocation;
  main.querySelector('#budget').value='剩余 '+unallocated+' 点';
  main.querySelector('[data-action="creation-fill"]').disabled=!unallocated;
  for (const button of main.querySelectorAll('[data-action="creation-modes"],[data-action="creation-review-top"]')) {
    button.disabled=unallocated!==0;
  }
  for (const row of main.querySelectorAll('[data-rating-row]')) {
    const key=row.dataset.ratingRow;
    const {min,max}=draftRatingBounds(creation,key);
    row.querySelector('[data-rating-value]').value=String(ratings[key]);
    row.querySelector('meter').value=ratings[key];
    for (const action of row.querySelectorAll('button')) {
      action.disabled=Number(action.dataset.delta)<0 ? ratings[key]===min : ratings[key]===max;
    }
  }
}

function readCreationProfile(form) {
  const data=Object.fromEntries(new FormData(form));
  creation=editDraft(creation,{profile:{...creation.profile,...data}});
}

// The draft remains in memory, including partial input and the current allocation.
function changeCreationStep(next) {
  if (creationStep==='profile') readCreationProfile(main.querySelector('#creation-profile'));
  creationStep=next;
  navigate(tab==='successor'?'successor':'home');
}

function reviewCreation() {
  if (creationStep==='ratings' && !creation.allocation.unallocated) changeCreationStep('confirm');
}

function refreshLooks(focus) {
  const controls=main.querySelector('[data-look-controls]');
  previewFounder(main.querySelector('[data-creation-portrait]'),creation.profile);
  if (!controls) return;
  controls.innerHTML=founderLooks(creation.profile.founderLook,lookTrait,creation.profile.sex);
  previewLookOptions(controls,creation.profile);
  if (focus) controls.querySelector(focus)?.focus({preventScroll:true});
}

function showPicker(markup) {
  if (!markup) return;
  let dialog=main.querySelector('#player-picker');
  if (dialog?.open) {
    const template=document.createElement('template');
    template.innerHTML=markup;
    dialog.replaceChildren(...template.content.querySelector('dialog').childNodes);
    dialog.querySelector('h2').tabIndex=-1;
    dialog.querySelector('h2').focus();
  } else {
    main.insertAdjacentHTML('beforeend',markup);
    dialog=main.querySelector('#player-picker');
    dialog.addEventListener('close',()=>{
      if (!dialog.isConnected) return;
      dialog.remove();
      rosterSeat=entryProject=entryReview=undefined;
    });
    dialog.showModal();
  }
  decoratePixel(dialog,trial);
}

function updateRosterPeople(form) {
  rosterFilter=Object.fromEntries(new FormData(form));
  const list=main.querySelector('#roster-people');
  list.innerHTML=rosterPeople(trial,rosterFilter);
  decoratePixel(list,trial);
}

// Only live calendar nodes retain their projection. An open season is not a
// second session cache; leaving Events releases all its detail builders.
const fixtures=new WeakMap();
function renderEvents() {
  const folds=new Map();
  main.innerHTML=eventsView(trial,scheduleFilter,resultModes,folds);
  for(const row of main.querySelectorAll('details.fixture'))fixtures.set(row,folds.get(row.dataset.edition));
}

function expandFixture(row) {
  const render=fixtures.get(row)?.body;
  if(!render || !row.isConnected)return;
  if(!row.querySelector(':scope > .event-body')){
    row.insertAdjacentHTML('beforeend',render());
    decoratePixel(row,trial);
  }
  row.open=true;
}

// A deep link can target either the whole edition or one of its projects.
// Populate synchronously, then measure/focus (native toggle is asynchronous).
function locateFixture(id) {
  const key=CSS.escape(id);
  const selector=`[data-project="${key}"],[data-edition="${key}"]`;
  for(const row of main.querySelectorAll('details.fixture')){
    if(row.dataset.edition===id || fixtures.get(row)?.ids.includes(id)){
      expandFixture(row);
      return row.querySelector(selector)??row;
    }
  }
  return main.querySelector(selector);
}

function render(keepVoice = false) {
  clearPlayback(keepVoice);
  revealPlayer?.dispose();revealPlayer=undefined;
  const saved = activeTrial(visualStorage);
  nav.hidden = !trial;
  menu.hidden = !trial;
  const program=trial?.state.program;
  const gated=recruitmentGate(program,trial?.state.clock.absoluteWeek);
  const batch=program?.recruitment?.batch;
  document.body.dataset.gameCover=String(!trial&&creationStep==='cover'&&tab!=='files');
  const resources=document.querySelector('#career-resources');
  resources.hidden=!program?.clubId;
  const brand=document.querySelector('.brand');
  brand.setAttribute('aria-label',trial?'羽林之巅 · 返回首页':'羽林之巅 · 返回标题');
  if(!resources.hidden) {
    for (const button of resources.querySelectorAll('button')) button.disabled=Boolean(gated||batch);
    const week=labelWeek(trial.state.clock.absoluteWeek).replace('赛季','季').replaceAll(' ','');
    resources.querySelector('[data-mast-week]').textContent=week;
    resources.querySelector('[data-tab="events"]').setAttribute('aria-label',week+' · 赛事日历');
    resources.querySelector('[data-mast-cash]').textContent=Number(program.finance.balanceMinor).toLocaleString('zh-CN');
    resources.querySelector('[data-mast-tickets]').textContent=String(program.recruitment.balance??0);
  }
  if (tab==='home' && (gated || batch)) tab='recruitment';
  document.body.dataset.screen = trial ? tab : tab==='files' ? 'files' : creationStep;
  nav.innerHTML = trial ? navView(tab==='athlete'?profileFrom:tab,Boolean(program && (!program.clubId || gated || batch)),Boolean(program?.clubId)) : '';
  if ((!trial && tab !== 'files') || tab==='successor') {
    audio.setScene('menu');
    const successor=trial ? successionOpportunity(trial.state) : null;
    if (successor) {
      const {clubs,associations}=trial.state.development.career.entities;
      const club=clubs.find(row=>row.id===program.clubId);
      successor.country=associations.find(row=>row.id===club?.associationId);
    }
    main.innerHTML=creationView(Boolean(saved),creation,creationStep,successor);
    if (creationStep==='ratings') refreshAllocation();
    else if (creationStep!=='cover') refreshLooks();
    return;
  }
  audio.setScene(tab === 'watch' ? null : 'manage');
  if (tab === 'recruitment') {
    main.innerHTML=recruitmentView(trial,recruitFilter,selectedCandidate);
    const reveal=main.querySelector('[data-reveal]');
    if (reveal && !trial.pending().length && !trial.blocked && !updated) {
      revealPlayer=mountRecruitReveal(reveal,{...program.recruitment,audio,decorate:root=>decoratePixel(root,trial),
        finish:()=>void operate(()=>finishReveal(reveal.dataset.reveal))});
    }
    const contract=main.querySelector('#recruit-contract');
    if(contract){contract.addEventListener('cancel',event=>{event.preventDefault();returnToCandidates();});contract.showModal();}
  }
  else if (tab === 'club') main.innerHTML=clubView(trial);
  else if (tab === 'files') {
    main.innerHTML = fileView(trial,Boolean(saved),knownTrials(visualStorage).filter(row => row.slot !== trial?.slot));
    mountOlympusRecovery(main,appearanceOptions,trial?.slot);
  }
  else if (tab === 'events') renderEvents();
  else if (tab === 'roster') main.innerHTML = rosterControls(trial,Boolean(program && (!program.clubId || gated || batch)),rosterView(trial,rosterFilter));
  else if (tab === 'athlete') main.innerHTML = athleteView(trial,selectedAthlete,profileFrom);
  else if (tab === 'world') main.innerHTML = worldView(trial,worldFilter);
  else if (tab === 'rewards') mountRewards(main,trial);
  else if (tab === 'training') {
    if (draftWeek !== trial.state.clock.absoluteWeek) {
      draftWeek = trial.state.clock.absoluteWeek;
      trainingDrafts.clear();
    }
    main.innerHTML = trainingView(trial,trainingDrafts);
    // Keep the actionable team draft together. The selected athlete's
    // detailed journal follows the form instead of intercepting Tab.
    main.querySelector('.training-members')?.addEventListener('toggle',event=>{
      if (event.target.matches('details[data-member][open]')) showDrillReview(event.target.dataset.member);
    },true);
    refreshWarnings();
    const confirmation=main.querySelector('.training-statement');
    if(confirmation) {
      const continuation=trainingContinuation(trial);
      if(continuation) {
        confirmation.insertAdjacentHTML('afterend',continuation);
        main.querySelector('.training-room > button[data-tab="home"]')?.classList.replace('primary','quiet');
      }
    }
  }
  else if (tab === 'ranking') {
    main.innerHTML=rankingView(trial,rating,rankingFilter);
    // Keep the existing discipline tabs beside the Olympic table on a
    // deliberate deep link. Normal ranking visits still lead with the top 10.
    const race=rankingFilter.olympic && main.querySelector('details[data-olympic-race]');
    if(race) {
      main.querySelector('.ranking-tabs').after(race);
      race.open=true;
      race.querySelector('summary').insertAdjacentHTML('afterend',olympicDestination(trial,rating));
    }
  }
  else if (tab === 'team') main.innerHTML = chooseTeamView();
  else if (tab === 'watch') {
    const projection = watchProjection(trial,selection);
    if (projection.terminal) {
      tab = 'events';
      render(keepVoice);
      presentMatch(matchCard(trial,projection));
      return;
    }
    if (!projection.initial) audio.setScene('pre');
    const resume = selection.resume;
    delete selection.resume;
    // Don't reveal the saved interval, medical controls or score ahead of the replay.
    main.innerHTML = watchView(trial,selection,resume ? {...projection,initial:null,replaying:true} : projection,sound(),spectatorAssist);
    bindCoach(main,selection,()=>busy || updated || playingClip);
    if (projection.initial) mountClip(projection.initial,null,resume);
    else {
      const warmup=warmupFrame(trial,projection.members);
      if(warmup){
        court=mountAppearanceCourt(document.querySelector('#court'),trial,projection,selection.team);
        court.draw(warmup);
      }else document.querySelector('#court').hidden=true;
    }
    document.querySelector('#watch-speed').value = String(speed);
  } else if (tab==='club-welcome' && program?.clubId) {
    main.innerHTML=clubWelcome(trial);
  } else if (program && !program.clubId) {
    if(['intro','training','challenge'].includes(program.phase)){
      main.innerHTML=trainingView(trial,trainingDrafts,{tutorial:true});
      refreshWarnings();
    }else main.innerHTML=openingView(trial);
  } else {
    const archived=managementEnded(trial.state);
    const inManagementTeaching=!archived && program?.operations && program.phase==='training-next';
    main.innerHTML = (!archived && program?.operations ? guidedOperations(trial) : '')+(inManagementTeaching ? '' : homeView(trial,readNotices));
    if (program?.clubId && !archived) {
      const expiry=program.recruitment?.candidates?.filter(card=>card.expiresAtWeek===trial.state.clock.absoluteWeek+1).length;
      const shortcutTarget=main.querySelector('.hero') ?? main;
      shortcutTarget.insertAdjacentHTML(shortcutTarget===main ? (inManagementTeaching?'beforeend':'afterbegin') : 'afterend','<section class="club-shortcuts">'+
        (shortcutTarget.matches('.home-base')?'<h2 class="home-utilities">俱乐部事务</h2>':'')+
        (!program.operations && program.phase==='training-next' ? '<p>候选教学已完成。可在俱乐部账簿启用多人经营。</p>' : '')+
        (expiry ? '<p>有 '+expiry+' 位候选会在进入下一周时到期。</p>' : '')+
        '<div class="buttons"><button type="button" class="soft" data-action="nav" data-tab="club">俱乐部账簿</button>'+
        '<button type="button" class="soft" data-action="nav" data-tab="recruitment">球员招募</button>'+
        (!inManagementTeaching&&program.recruitment?.version?'<button type="button" class="soft" data-action="open-rewards">赛季与荣誉</button>':'')+
        '</div>'+(shortcutTarget.querySelector('[data-home-recovery]')?'':'<div data-career-pulse></div>')+'</section>');
      if (program.operations?.tutorial?.completed || program.mode==='direct-club' && program.operations) main.insertAdjacentHTML('beforeend',operationsHelp);
    }
  }
  main.querySelector('[data-career-pulse]')?.insertAdjacentHTML('beforeend',careerPulse(trial));
  if(tab==='home') mountClubScene(main,trial);
  if (!trial?.blocked && !trial?.pending?.().length) {
    const trail=tutorialTrail(program,tab);
    if(trail)(main.querySelector('.home-base .home-actions')??main).insertAdjacentHTML('afterbegin',trail);
    routeBackToEvent(program,gated,batch);
  }
  decoratePixel(main,trial);
  const foundation=main.querySelector('#m7-found');
  if (foundation) {
    if (foundingDraft) {
      for (const [name,value] of Object.entries(foundingDraft)) foundation.elements[name].value=value;
    }
    previewFounding(foundation,trial);
    const readFoundation=()=>{
      foundingDraft=Object.fromEntries(new FormData(foundation));
      foundation.querySelector('[data-found-name]').textContent=foundingDraft.name.trim()||defaultClubName(trial);
    };
    readFoundation();
    foundation.addEventListener('input',readFoundation);
  }
  if (updated && trial) status(messageFor({ status:'writer-updated' }));
  else if (trial?.blocked) status(messageFor({ status:trial.blocked }));
  else if (trial?.pending().length && !message) status(messageFor({ status:'pending' }));
}

// One ephemeral detour, not a navigation history or a copy of gameplay.
// A new career, different week, or unrelated destination invalidates it.
function rememberEvent(button) {
  if(tab!=='events')return;
  const card=button?.closest('.event-now');
  const heading=card?.querySelector('.event-heading h2');
  eventOrigin=heading ? {id:button.closest('[data-project]')?.dataset.project??card.dataset.edition,
    title:heading.textContent.trim(),week:trial.state.clock.absoluteWeek,filter:{...scheduleFilter}} : undefined;
}

function routeBackToEvent(program,gated,batch) {
  if(!eventOrigin || !trial)return;
  if (eventOrigin.week!==trial.state.clock.absoluteWeek || !['recruitment','roster','club','athlete'].includes(tab)) {
    eventOrigin=undefined;
    return;
  }
  if (gated || batch || tab==='athlete' || program?.operations?.management?.crisis.ended) return;
  const link=document.createElement('button');
  link.type='button';
  link.className='quiet fixture-back';
  link.dataset.action='back-to-fixture';
  link.textContent='‹ 返回赛事 · '+eventOrigin.title;
  main.prepend(link);
}

function navigate(next) {
  if(next!=='ranking' && rankingFilter.olympic)rankingFilter={};
  automatic = false;
  rosterSeat=entryProject=entryReview=undefined;
  tab = next;
  if (next!=='recruitment') selectedCandidate=undefined;
  status();
  render();
  window.scrollTo({ top: 0 });
  main.focus({ preventScroll:true });
}

async function load(saved) {
  if (!saved) return;
  const opened = await openTrial(saved.descriptor,{ ...appearanceOptions,slot:saved.slot });
  trial?.close();
  trial = opened;
  prepareViews();
  navigate('home');
}

function officeProblem(error,note) {
  const {text,link}=officeFeedback(error,note);
  status(text);
  if (link) notice.insertAdjacentHTML('beforeend',link);
  (notice.querySelector('button')??main).focus({preventScroll:true});
  const box=notice.getBoundingClientRect();
  if (box.top<Math.max(0,document.querySelector('.mast').getBoundingClientRect().bottom) ||
      box.bottom>Math.min(innerHeight,nav.getBoundingClientRect().top)) window.scrollTo({top:0});
}

async function operate(run,action) {
  if (busy || updated) return;
  busy = true;
  if (trial) status('正在确认操作…');
  stopAfterSave = false;
  main.setAttribute('aria-busy','true');
  try { await run(); if (message === '正在确认操作…') status(); }
  catch (error) {
    const note=/^(invalid backup |backup integrity check failed)/i.test(error?.message)
      ? '备份文件不完整或未通过校验。请保留原文件，重新选择完整的 .sdc 备份。' : messageFor(error);
    // Another tab may have sealed the club while this profile still showed live actions.
    if (error?.code==='club-career-ended' && trial && managementEnded(trial.state)) navigate('home');
    const dialog=main.querySelector('dialog[open]');
    if (dialog) {
      let inline=dialog.querySelector('[data-operation-error]');
      if (!inline) {
        inline=document.createElement('p');
        inline.dataset.operationError='';
        inline.setAttribute('role','alert');
        dialog.querySelector('h2').after(inline);
      }
      inline.textContent=note;
    } else if (tab==='club' && ['club-management','club-sponsor','club-enable'].includes(action)) {
      officeProblem(error,note);
    } else status(note);
  }
  finally { busy = false; main.removeAttribute('aria-busy'); }
}

async function commit(command, capture = false, worldLimit = 1) {
  requireWritableCareer(trial.state);
  if (command.type!=='reward-enable' && trial.state.program?.clubId && trial.state.program.recruitment?.version &&
      !trial.state.program.rewards && !trial.pending().length && !trial.blocked) await commit({type:'reward-enable'});
  const parent=trial.session;
  const result = await trial.commit(command,{ capture, worldLimit });
  if (!['committed','already-confirmed'].includes(result.status)) {
    // Session reconciliation has already loaded the winning head. Retire this page's
    // stale prices before another tap; never replay the rejected management command.
    let note;
    if (result.status==='conflict' && tab==='club' && command.type.startsWith('club-management-') &&
        trial.session.slot===parent.slot && trial.session.id!==parent.id && trial.session.sequence>parent.sequence &&
        !updated && !trial.blocked && !managementEnded(trial.state) && !trial.pending().length) {
      render();
      main.focus({preventScroll:true});
      if (notice.getBoundingClientRect().top<Math.max(0,document.querySelector('.mast').getBoundingClientRect().bottom))
        window.scrollTo({top:0});
      note='另一页已更新，本页这次操作未执行。请核对余额与最新报价后再操作。';
    }
    if (['stale-parent','writer-updated','retired-effect-needs-review','retired-intent','logical-conflict'].includes(result.status)) render();
    throw Object.assign(new Error(note??messageFor(result)), { code:result.code ?? result.status, details:result.details });
  }
  const award=result.status==='committed' && rewardNotice(trial.state.receipts.at(-1)?.proof?.rewards);
  if (award) {
    const toast=document.querySelector('#reward-toast');
    toast.hidden=false;toast.textContent=award;
    clearTimeout(rewardTimeout);rewardTimeout=setTimeout(()=>{toast.hidden=true;},5200);
  }
  return result;
}

function entryChanged() {
  entryProject=entryReview=undefined;
  render();
  status('报名进度或伤情已变化，请重新选择阵容并核对。');
}

function checkedReview() {
  const panel=main.querySelector('#player-picker[open]');
  const ids=entryReview?.injuryReview.injuries.map(row=>row.athleteId);
  const checks=panel?.querySelectorAll('button[data-action="entry-medical-check"]');
  return ids?.length&&checks?.length===ids.length&&ids.every((id,i)=>
    checks[i].dataset.athlete===id&&checks[i].getAttribute('aria-pressed')==='true');
}

async function register(id,entrantId,reviewed) {
  if (weekAction(trial.state).action?.kind === 'publish') {
    if(reviewed)return entryChanged();
    await commit(weekAction(trial.state));
  }
  if (isWorldTrial(trial)) {
    let calledUp=false;
    if(entrantId) {
      if(entryProject!==id||!main.querySelector('#player-picker[open]'))return;
      const option=eventEntryOption(trial,id,entrantId);
      if(!option || reviewed&&JSON.stringify(option.choice)!==JSON.stringify(reviewed))return entryChanged();
      calledUp=option.edition.level==='olympics';
      if(option.choice.injuryReview&&!reviewed) {
        entryReview=option.choice;
        showPicker(entryReviewPicker(trial,option));
        return;
      }
    }
    try {
      await commit({ type:'world-field',projectId:id,includePlayer:true,...(entrantId ? {entrantId} : {}),
        ...(reviewed ? {injuryReview:reviewed.injuryReview} : {}) });
    } catch(error) {
      if(reviewed&&['world-entry-review-stale','stale-parent','logical-conflict','conflict'].includes(error.code))return entryChanged();
      throw error;
    }
    entryProject=entryReview=undefined;
    await prepareProject(id);
    resultModes.set(id,'draw');
    if (tab==='home' || tab==='training') {
      scheduleFilter={};
      tab='events';
    }
    render();
    locateFixture(id)?.scrollIntoView({block:'start'});
    status(calledUp?'已接受奥运征召。签表已自动生成。':'报名已确认。签表已自动生成。');
    return;
  }
  const apps = trial.profile.applications[id];
  for (let counter=0; counter<12 && !stopAfterSave; counter++) {
    const [command] = entryActions(trial.state,apps);
    if (!command) break;
    try { await commit(command); }
    catch (error) {
      render();
      throw error;
    }
  }
  render();
  status(stopAfterSave ? '报名流程在最近一次确认后暂停。' : '报名和资格已确认。现在可以发布签表。');
}

async function prepareProject(id) {
  let action=playerMatchAction(trial,id);
  while (!stopAfterSave && !updated && ['publish-draw','confirm-groups'].includes(action?.type)) {
    await commit(action);
    action=playerMatchAction(trial,id);
  }
}

async function advanceOpponent(id){
  // Never simulate a point involving a managed entrant. The next action
  // is re-resolved after every transaction, including structural advances.
  let saved=0;
  while (!stopAfterSave&&!updated&&saved<128) {
    const action=playerMatchAction(trial,id);
    if(action?.type==='confirm-groups'){await commit(action);saved++;continue;}
    if(action?.type!=='match')break;
    const {matches,mine}=projectPresentation(trial,id);
    const slot=matches.find(m=>m.key===action.slotKey);
    if(!slot||!mine.some(row=>!row.path.eliminated)||
        mine.some(row=>slot.participantIds.includes(row.path.participant.id)))break;
    await commit(worldMatchStart(trial.state,ctx(),action));
    if(++saved%3===0) await new Promise(resolve=>setTimeout(resolve,0));
  }
  resultModes.set(id,'draw');
  render();
  locateFixture(id)?.scrollIntoView({block:'start'});
  if(tab==='home') main.querySelector('.home-decision .primary')?.focus({preventScroll:true});
  status(saved?'已保存最新对阵，未模拟我方比赛。':'未推进，请核对当前签表。');
}

function askAboutMatches(pending,teams=[],offers=[],doubles=[]) {
  const entered=pending.length || teams.length;
  const national=offers.length && offers.every(row=>row.kind==='national-team');
  const games=doubles.some(row=>row.edition.level==='olympics'&&row.edition.eligibility.representation==='national-selection');
  const heading=entered ? '本周还有我的比赛' : games ? '奥运征召等你答复' : doubles.length ? '还有双打可报名' : national ? '国家队等你答复' : '本周团体赛仍可报名';
  const reviewing=offers.length||doubles.length;
  const proceed=entered ? (games?'模拟已报名赛事，谢绝其他征召并推进':
    reviewing?'模拟已报名赛事并跳过其他项目':'模拟剩余赛事并推进') :
    national||games ? '谢绝征召并推进' : '不报名，推进下一周';
  if (reviewing) scheduleFilter={};
  navigate('events');
  main.insertAdjacentHTML('beforeend',`<dialog id="week-match-review" class="bottom-sheet" aria-labelledby="week-match-title">
    <div class="stack"><h2 id="week-match-title">${heading}</h2><ul class="fact"></ul>
    <button type="button" class="${reviewing?'soft':'primary'}" data-action="resolve-week" data-mode="simulate">${proceed}</button>
    ${!offers.length&&!teams.length&&pending.length>0&&pending.every(row=>row.canWithdraw)?'<button type="button" class="quiet" data-action="resolve-week" data-mode="withdraw">确认退赛并推进</button>':''}
    <form method="dialog"><button type="submit" ${reviewing?'class="primary" autofocus':'class="soft"'}>${games?'返回选择奥运项目':doubles.length?'返回选择双打':offers.length?'查看出场阵容':'留在赛事页'}</button></form></div></dialog>`);
  const dialog=main.querySelector('#week-match-review');
  const athletes=trial.state.development.career.entities.athletes;
  for (const {edition,project,entries} of pending) {
    const line=document.createElement('li');
    line.textContent=edition.name+' · '+labels[project.category]+' · '+entries.flatMap(row=>row.athleteIds)
      .map(id=>athletes.find(row=>row.id===id)?.name).filter(Boolean).join('／');
    dialog.querySelector('ul').append(line);
  }
  for(const {project,choices} of doubles){
    const line=document.createElement('li');
    line.textContent=labels[project.category]+' · '+choices.map(row=>row.name+(row.injuryReview?'（需核对伤情）':'')).join('、')+(games?' · 征召待确认':' · 尚未报名');
    dialog.querySelector('ul').append(line);
  }
  if(games){
    const line=document.createElement('li');
    line.textContent='谢绝后将按资格榜递补，推进后不能补报。';
    dialog.querySelector('ul').append(line);
  }
  for (const edition of offers) {
    const line=document.createElement('li');
    line.textContent=edition.name+(edition.kind==='national-team'?' · 待答复':' · 尚未报名');
    dialog.querySelector('ul').append(line);
  }
  for (const {edition,entrant} of teams) {
    const line=document.createElement('li');
    const fielded=[...new Set(entrant.lineup.flat())];
    line.textContent=edition.name+' · '+fielded.map(id=>athletes.find(row=>row.id===id)?.name).filter(Boolean).join('／');
    dialog.querySelector('ul').append(line);
  }
  dialog.showModal();
}

async function settleEvents() {
  let action=weekAction(trial.state);
  while (!stopAfterSave && !updated && action.type==='ranking' && action.action.kind.startsWith('settle')) {
    await commit(action);
    action=weekAction(trial.state);
  }
}

// Only a successful advance may play this once. The actual final text
// remains in the accessibility tree; only the temporary counter changes.
function showWeekGrowth(week) {
  const value=main.querySelector('[data-growth-week="'+week+'"]');
  if (!value || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box=value.getBoundingClientRect();
  if (!box.height || box.top<0 || box.bottom>innerHeight || (!nav.hidden && box.bottom>nav.getBoundingClientRect().top)) return;
  const from=Math.round(Number(value.dataset.before)*1000), to=Math.round(Number(value.textContent)*1000);
  const counter=document.createElement('span'), stop=new AbortController();
  counter.dataset.growthCounter='';
  counter.setAttribute('aria-hidden','true');
  counter.textContent=value.dataset.before;
  value.after(counter);
  value.classList.add('visually-hidden');
  const start=performance.now();
  function finish() {
    stop.abort();
    counter.remove();
    value.classList.remove('visually-hidden');
  }
  for (const event of ['pointerdown','keydown','wheel','visibilitychange']) {
    document.addEventListener(event,finish,{passive:true,signal:stop.signal});
  }
  function tick() {
    if (stop.signal.aborted) return;
    const progress=(performance.now()-start)/300;
    if (progress>=1 || !value.isConnected) return finish();
    const next=((from+Math.round((to-from)*progress))/1000).toFixed(3);
    if (next!==counter.textContent) counter.textContent=next;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

async function advanceWorldWeek({mode}={}) {
  const week=trial.state.clock.absoluteWeek;
  const firstTraining=trial.state.program?.phase==='training';
  let closing;
  const pending=pendingPlayerProjects(trial);
  const teams=pendingPlayerTeams(trial);
  const offers=!mode ? (trial.state.teamEditions??[]).filter(edition=>
    edition.absoluteWeek===week && worldTeamEntry(trial,edition)?.canEnter) : [];
  const doubles=!mode ? openDoubles(trial,{includeCallUps:true}) : [];
  if (!mode && (pending.length||teams.length||offers.length||doubles.length)) {
    askAboutMatches(pending,teams,offers,doubles);return;
  }
  if (mode==='withdraw') {
    if (teams.length || !pending.every(row=>row.canWithdraw)) { askAboutMatches(pending,teams);return; }
    for (const row of pending) for (const entry of row.entries) {
      if (!pendingPlayerProjects(trial).some(current=>current.entries.some(item=>item.id===entry.id))) continue;
      await commit({type:'club-withdraw',projectId:row.project.id,participantId:entry.participant.id});
    }
  }
  let batchBoundary=false;
  const maxSteps=512; // Include full fields and team draws; retain the explicit continuation boundary.
  for (let i=0; i<maxSteps && trial.state.clock.absoluteWeek===week && !stopAfterSave && !updated; i++) {
    const command=nextWorldCommand(trial.state,ctx());
    const before = command.type==='advance-week' ? trial.state : null;
    try {
      const result=await commit(command,false,before?1:maxSteps-i);
      if(result.status==='committed')i+=result.confirmation.refs.length-1;
      if(before && result.status==='committed') closing={before,result};
    }
    catch (error) {
      if (error.code==='confirmation-required' && (command.type==='match' || command.type==='team' && command.action.kind==='child')) {
        selection=command.type==='team' ? {id:command.editionId,team:true,tieKey:command.action.tieKey,child:command.action.index} :
          {id:command.projectId,team:false,slotKey:command.slotKey};
        tab='watch';render();offerInjuryConfirmation(error);return;
      }
      render(); throw error;
    }
    batchBoundary=i+1>=maxSteps;
    status(`已确认本周 ${i+1} 步 · 窗口关闭后可继续。`);
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  const changed=trial.state.clock.absoluteWeek!==week;
  if (changed) { scheduleFilter={}; tab='home'; }
  render();
  if (changed) window.scrollTo({ top:0 });
  // A second tap always re-reads the confirmed head, remaining obligations,
  // and medical decisions. Never loop over interrupted requests or reissue
  // a world-field, payment, reward or a previous advance-week command.
  if(!changed&&batchBoundary&&!stopAfterSave&&!updated&&!managementEnded(trial.state)){
    const review=boundaryMedicalReview(trial.state,nextWorldCommand(trial.state,ctx()));
    if(review){
      selection=review.selection;
      tab='watch';render();offerInjuryConfirmation(review);return;
    }
    status('本周尚未结算，已保存当前进度。');
    notice.insertAdjacentHTML('beforeend',continueButton('world-week','继续完成本周','primary'));
    notice.querySelector('button').focus({preventScroll:true});
    window.scrollTo({top:0});
    return;
  }
  const summary=changed && !updated && !firstTraining && showWeekSummary(notice,trial,closing);
  if(summary) message=summary;
  else status(managementEnded(trial.state) ? '俱乐部生涯已结束，记录已封存。' :
    changed && firstTraining && trial.state.program?.phase==='challenge' ? '首次训练已完成。接下来是好友练习赛，不计入正式排名。' :
    changed ? '本周结算完成，已进入下一周。' : '保留最近确认进度，可以继续处理本周。');
  if (changed) showWeekGrowth(week);
}

function presentMatch(markup) {
  if (!markup || tab!=='events') return;
  main.querySelector('.final-whistle')?.remove();
  main.insertAdjacentHTML('afterbegin',markup);
  decoratePixel(main.querySelector('.final-whistle'),trial);
  window.scrollTo({top:0});
}

async function simulate(id, team, single) {
  automatic = false;
  clearPlayback();
  // A clip's outcome may have already been committed. A tap on Simulate
  // must never step into a different tie, child or draw slot.
  const watching=single && tab==='watch' && selection?.id===id && selection.team===team;
  if (single && !watching) selection=null;
  if (watching) selection.simSlot=team?selection.tieKey+'/'+selection.child:selection.slotKey;
  if (!watching && !team && isWorldTrial(trial)) await prepareProject(id);
  let saved = 0;
  let last;
  status('比赛进行中 · 每段结束后自动保存。');
  for (let counter=0; counter<128 && !stopAfterSave; counter++) {
    if (watching && watchProjection(trial,selection).terminal) break;
    last = single && !team && !selection?.simSlot ? worldMatchStart(trial.state,ctx(),playerMatchAction(trial,id)) :
      choosePlay(id,team,single && !team && selection?.simSlot ? {slotKey:selection.simSlot} : {});
    if (!last || single && last.type !== 'match' && last.action?.kind !== 'child') break;
    if (watching) last=openingOrder(last,selection);
    const action = team ? last.action.action : last.action;
    const slot = team ? last.action.tieKey + '/' + last.action.index : last.slotKey;
    const original = selection?.simSlot;
    if (single && original && slot !== original) break;
    if (single && !watching) selection = { id, team, slotKey:last.slotKey, child:last.action?.index, tieKey:last.action?.tieKey, simSlot:slot };
    try { await commit(last); }
    catch (error) {
      if (error.code === 'confirmation-required') {
        if (!watching) selection = { id,team,slotKey:last.slotKey,child:last.action?.index,tieKey:last.action?.tieKey };
        tab = 'watch';
        render();
        offerInjuryConfirmation(error);
        return;
      }
      render();
      throw error;
    }
    saved++;
    status(`比赛进行中 · 已保存 ${saved} 段。可离开页面，之后从已确认位置继续。`);
    if (single && action?.kind !== 'start' && watchProjection(trial,selection).terminal) break;
    await new Promise(resolve => setTimeout(resolve, 0));
    if (counter === 127) { status('本次已保存进度，可继续模拟。'); return; }
  }
  const report=single && selection && matchCard(trial,watchProjection(trial,selection));
  if (team && single) await confirmTeamResult(id,selection?.tieKey);
  await settleEvents();
  selection = null;
  tab = 'events';
  scheduleFilter = {};
  resultModes.set(id,'mine');
  render();
  presentMatch(report);
  status(stopAfterSave ? '已停在最近一次确认的比赛进度。' :
    team && trial.state.rankings.settlements.some(row=>row.id===id) ? '团体赛已结束，赛果已保存。' :
    single ? '本场已结束。可查看实际比分。' :
    !team && trial.state.rankings.settlements.some(row=>row.id===id) ? '本项目已完赛，赛果已确认。' :
    '本项目比赛已结束。请查看并确认赛果。');
}

function mountClip(initial, clip = null, resume = null) {
  const canvas = document.querySelector('#court');
  if (!canvas) return;
  clearPlayback(true);
  audio.setScene(null);
  court = mountAppearanceCourt(canvas,trial,watchProjection(trial,selection),selection.team);
  showScore = bindScoreboard(main);
  let server = initial.score.server;
  const athletes = trial.state.development.career.entities.athletes;
  player = resume?.player ?? createWatch(initial,{ replay:clip, snapContacts:true, labels:initial.players.map(row => athletes.find(athlete => athlete.id === row.id)?.name),
    onEvents(events) {
      voice.consume(events,server,speed);
      audio.observeEvents(events);
      server = events.findLast(event => event.kind === 'point')?.winner ?? server;
    } });
  player.setSpeed(speed);
  audio.setSpeed(speed);
  drawWatch();
  if (message==='进度已保存。') status();
  if (clip || resume) {
    const side=Number(canvas.dataset.localSide);
    if (!resume && side>=0) selection.livePlan=initial.plans?.[side]??initial.tactics[side].template;
    currentClip = resume ?? bookmarks.capture(trial,selection,initial.matchId,player);
    resumedClip = Boolean(resume);
    playingClip = true;
    playbackState(main,!resume && !document.hidden);
    for (const control of main.querySelectorAll('#tactics select,#tactics button')) control.disabled = true;
    if (!resume && !document.hidden) {
      player.play();
      animation = requestAnimationFrame(playFrame);
    }
  }
}

function playFrame(stamp) {
  if (!player || tab!=='watch' || document.hidden) return;
  const dt = lastStamp === undefined ? 0 : Math.min(80,stamp - lastStamp);
  lastStamp = stamp;
  player.advance(dt);
  if (drawWatch()) animation = requestAnimationFrame(playFrame);
  else {
    playingClip = false;
    render(true);
    if (tab === 'events') {
      status('比赛已结束，赛果已保存。');
      if (selection?.team) void operate(()=>finishWatchedTeam(selection.id));
    }
    else if (automatic) {
      const { initial } = watchProjection(trial,selection);
      const review = readMedical(trial.state,initial);
      if (review ? review.injuries.length === 0 : !initial.interval) void operate(() => watchNext());
    }
  }
}

function startPractice(watch=true) {
  if(trial.state.program.phase!=='challenge')return;
  clearPlayback();status();
  const {career}=trial.state.development;
  const founder=career.entities.athletes.find(row=>row.id===career.opening.athleteId);
  const friend=trial.state.program.friend;
  tab='practice';main.innerHTML=practiceView(founder,friend,spectatorAssist);decoratePixel(main,trial);
  story=playStory(main,trial,founder,friend,{audio,voice});
  if(!watch)story.result();
  window.scrollTo({top:0});
}

function offerInjuryConfirmation(error) {
  const acknowledge = acknowledgement(error,selection);
  if (!acknowledge?.length) { status(messageFor(error)); return; }
  const trigger = document.querySelector('#watch-next');
  trigger.textContent = '已了解伤病风险，确认参赛';
  selection.acknowledged = acknowledge;
  status(messageFor(error));
}

async function watchNext(extra = {}) {
  const { id,team,slotKey,acknowledged } = selection;
  const next = openingOrder(choosePlay(id,team,{ slotKey,acknowledged,...extra }),selection);
  if (next && team && (next.action?.kind!=='child' || next.action.tieKey!==selection.tieKey ||
      next.action.index!==selection.child)) {
    navigate('events');
    status('当前对阵已变化，请重新选择场次。');
    return;
  }
  if (!next) { navigate('events'); return; }
  if (playingClip) return;
  const action = team ? next.action.action : next.action;
  try {
    const result = await commit(next, action?.kind === 'advance');
    status('进度已保存。');
    if (result.clip?.batches?.length) mountClip(result.clip.initial,result.clip);
    else {
      render();
      if (team && tab==='events') await finishWatchedTeam(id);
      if (automatic && action?.kind === 'start' && tab === 'watch') {
        await watchNext();
      }
    }
  } catch (error) {
    if (error.code === 'confirmation-required') { offerInjuryConfirmation(error); return; }
    throw error;
  }
}

async function selectWatch(id, team) {
  const saved = await bookmarks.take(trial,id,team);
  if (!team && isWorldTrial(trial)) await prepareProject(id);
  const next = team ? choosePlay(id,true) : playerMatchAction(trial,id);
  if (!next || (team ? next.action.kind!=='child' : next.type!=='match')) { navigate('events');status('当前没有待开始的比赛。');return; }
  selection = { id,team,slotKey:next?.slotKey,tieKey:team ? next.action.tieKey : undefined,child:team ? next?.action?.index : undefined };
  if (saved?.matches(selection,watchProjection(trial,selection).initial?.matchId)) {
    selection.resume = saved;
    selection.livePlan=saved.livePlan;
  } else {
    voice.reset();
    audio.resetMatch();
  }
  navigate('watch');
}

// A clinched tie can be confirmed without starting another match. Single-match
// simulation and watching must keep the next playable child untouched.
async function confirmTeamResult(id,tieKey) {
  if (!isWorldTrial(trial) || stopAfterSave || updated) return false;
  const next=choosePlay(id,true);
  if (next?.action.kind!=='confirm-tie' || tieKey && next.action.tieKey!==tieKey) return false;
  await commit(next);
  return true;
}

async function finishWatchedTeam(id) {
  const report=main.querySelector('.final-whistle')?.outerHTML;
  if (!await confirmTeamResult(id,selection?.tieKey)) return;
  await settleEvents();
  render();
  presentMatch(report);
  status('团体赛已结束，赛果已保存。');
}

function reviewTeam(id) {
  scheduleFilter={};
  navigate('events');
  const card=main.querySelector('[data-edition="'+CSS.escape(id)+'"]');
  card?.querySelector('[data-action="world-team-enter"]')?.focus({preventScroll:true});
  if (card && card.getBoundingClientRect().bottom>window.innerHeight) card.scrollIntoView({block:'center'});
}

async function openTeam(id,join=false) {
  if (isWorldTrial(trial)) {
    if (!join && !pendingPlayerTeams(trial).some(row=>row.edition.id===id)) {
      reviewTeam(id);
      return;
    }
    const weekly=weekAction(trial.state);
    if (weekly.action?.kind==='publish') await commit(weekly);
    if (stopAfterSave || updated) return;
    if (join) await commit({type:'world-team-enter',editionId:id});
    if (stopAfterSave || updated) { render();return; }
  }
  selection={id,team:true};
  if (isWorldTrial(trial)) {
    await setupTeam(id,true);
    if (!choosePlay(id,true)) {
      await settleEvents();
      reviewTeam(id);
      return;
    }
  }
  navigate('team');
}

async function setupTeam(id, whole = false) {
  do {
    const next = choosePlay(id,true);
    if (!next || next.action.kind === 'child') break;
    await commit(next);
    if (!whole || next.action.kind === 'confirm-tie') break;
  } while (!stopAfterSave);
  render();
}

// The archive API confirms only a final result, not intermediate percentages.
// Keep the existing live region outside the busy content and release focus on every exit.
async function fileTransfer(label, detail, work) {
  const previous=document.activeElement;
  const locked=[main,nav,document.querySelector('.mast')].filter(node=>node && !node.inert);
  const hint=document.createElement('span');
  hint.textContent=detail;
  status(label);
  notice.dataset.transfer='';
  notice.append(hint);
  for (const node of locked) node.inert=true;
  try {
    // Leave a paint opportunity before the CPU-heavy replay of a long career.
    if (!document.hidden) await new Promise(resolve=>{
      const fallback=setTimeout(resolve,100);
      requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(fallback);resolve();}));
    });
    return await work();
  } finally {
    for (const node of locked) node.inert=false;
    delete notice.dataset.transfer;
    hint.remove();
    window.scrollTo({top:0});
    if (previous?.isConnected) previous.focus({preventScroll:true});
  }
}

async function download() {
  const text = await fileTransfer('正在生成完整备份。','请保留本页，生成后再保存文件。',()=>trial.download());
  const url = URL.createObjectURL(new Blob([text],{ type:'application/octet-stream' }));
  const link = Object.assign(document.createElement('a'),{ href:url, download:'shuttle-athletics.sdc' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),2000);
  status('完整备份已生成。请将文件保存到独立位置。');
}

function showRankList(filter) {
  if(tab!=='ranking')return;
  rankingFilter=filter;
  render();
  const title=main.querySelector('#top-ten');
  title?.focus({preventScroll:true});
  title?.scrollIntoView({block:'start'});
}

const shortcuts = {
  'ledger-page': data => {
    const books=main.querySelector('.club-ledger[open] [data-books]');
    if (!books || tab!=='club')return;
    books.innerHTML=bookingPage(trial.state,Number(data.page));
    const header=books.querySelector('.book-count');
    header?.focus({preventScroll:true});
    header?.scrollIntoView({block:'start'});
  },
  nav: (data,button) => {
    stopAfterSave=true;
    if(['recruitment','roster','club'].includes(data.tab))rememberEvent(button);
    const restore=tab==='athlete' && data.tab===profileReturn?.tab ? profileReturn : null;
    if (data.tab==='events' && (tab==='home' || tab==='training')) {
      scheduleFilter={time:data.time??'current'};
      if(tab==='home' && data.id) return shortcuts['find-fixture'](data);
    }
    const fromRecovery=tab==='home' && data.tab==='club' && data.recoverySource==='home';
    if(data.arrival==='candidates')recruitFilter={};
    navigate(data.tab);
    if(data.arrival) {
      const target=main.querySelector(data.arrival==='lineage'?'[data-action="successor-create"]':'#r-candidates-title');
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'center'});
    }
    if (fromRecovery) {
      const terms=main.querySelector('[data-recovery-terms]');
      if (terms && main.querySelector('[data-office="sponsor"] [data-action="club-sponsor"]:enabled')) {
        // Reuse the budget hint when available. The ledger stays next to the offer on both layouts.
        const hint=main.querySelector('[data-sponsor-guide]')??document.createElement('small');
        hint.dataset.sponsorGuide='';
        hint.textContent='基础赞助可在「资金账簿」下方查看。';
        terms.after(hint);
      }
      terms?.focus({preventScroll:true});
      // navigate() starts at the top. Keep it there on two-column screens.
      if (terms && (terms.nextElementSibling??terms).getBoundingClientRect().bottom>nav.getBoundingClientRect().top)
        terms.scrollIntoView({block:'center'});
    }
    if (restore) {
      const folds=main.querySelectorAll('details');
      restore.folds.forEach((open,i)=>{ if(folds[i]) folds[i].open=open; });
      window.scrollTo({top:restore.y});
      const item=main.querySelectorAll('[data-action="athlete"]')[restore.index];
      if (item?.dataset.id===selectedAthlete) item.focus({preventScroll:true});
    }
  },
  'brand-home': () => {
    if (!trial) creationStep='cover';
    navigate('home');
  },
  'title-settings': () => menu.click(),
  'section-jump': ({jump}) => {
    if (!['players','lineup','top-ten','my-ranking'].includes(jump)) return;
    const target=main.querySelector('#'+jump);
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'start'});
  },
  'squad-contracts': () => {
    stopAfterSave=true;
    navigate('club');
    const section=main.querySelector('[data-contracts=active]') ?? main.querySelector('[data-contracts=history]');
    if (!section) return;
    section.open=true;
    const title=section.querySelector('summary');
    title.focus({preventScroll:true});
    title.scrollIntoView({block:'center'});
  },
  'world-page': data => {
    worldFilter={...worldFilter,page:Number(data.page)};
    const expanded=main.querySelector('details')?.open;
    render();
    const folder=main.querySelector('details');
    if(folder)folder.open=expanded;
    const count=main.querySelector('#world-count');
    count?.focus({preventScroll:true});
    count?.scrollIntoView({block:'start'});
  },
  'rank-list': () => showRankList(rankingFilter.open?{}:{open:true}),
  'rank-page': data => showRankList({open:true,page:Number(data.page)||0,
    query:data.clear?'':rankingFilter.query}),
  rank: data => {
    rankingFilter=rankingFilter.olympic && main.querySelector('details[data-olympic-race][open]') ? {olympic:true} : {};
    rating=data.category; render();
    main.querySelector('[data-action="rank"][aria-pressed="true"]')?.focus({preventScroll:true});
  },
  'training-review': data => {
    const journal=trainingJournal(trial,data.week?Number(data.week):undefined);
    if (!journal) { status('没有找到这一周的完整训练记录。'); return; }
    if (tab!=='training') navigate('training');
    const room=main.querySelector('.training-room');
    if (!room) return;
    // Keep unsaved plan edits and disclosure state intact while browsing dates.
    const panel=main.querySelector('.growth-journal')??document.createElement('section');
    panel.className='growth-journal';
    panel.tabIndex=-1;
    panel.setAttribute('aria-label','全队成长回顾');
    panel.innerHTML=journalView(journal);
    if (!panel.isConnected) { room.hidden=true; room.after(panel); }
    decoratePixel(panel,trial);
    panel.focus({preventScroll:true});
    window.scrollTo({top:0});
  },
  'training-back': () => {
    const room=main.querySelector('.training-room');
    if (!room) return;
    main.querySelector('.growth-journal')?.remove();
    room.hidden=false;
    (room.querySelector('.drill-team')??main).focus({preventScroll:true});
    window.scrollTo({top:0});
  },
  'train-focus': data => {
    navigate('training');
    const member = main.querySelector('[data-plan="'+CSS.escape(data.id)+'"]')?.closest('details');
    if (member) {
      member.open = true;
      member.scrollIntoView({block:'start'});
      member.querySelector('summary')?.focus({preventScroll:true});
    }
  },
  athlete: (data,button) => {
    selectedAthlete=data.id;
    profileFrom=['world','ranking','home'].includes(data.from)?data.from:'roster';
    profileReturn={tab:profileFrom,y:window.scrollY,
      index:[...main.querySelectorAll('[data-action="athlete"]')].indexOf(button),
      folds:[...main.querySelectorAll('details')].map(el=>el.open)};
    navigate('athlete');
  },
  'roster-seat': data => {
    const {state}=trial;
    const index=Number(data.index);
    const group=readClubRoster(state.development.career,state.program.clubId).categories.find(row=>row.category===data.category);
    rosterSeat={category:data.category,index,memberId:group.slots[index]?.id,editing:false,first:null};
    showPicker(rosterSeatView(trial,rosterSeat));
  },
  'roster-edit': () => {
    rosterSeat={...rosterSeat,editing:true,first:null};
    showPicker(rosterSeatView(trial,rosterSeat));
  },
  'entry-medical-check': (_,button) => {
    if(!entryReview||!button.closest('#player-picker[open]'))return;
    const active=button.getAttribute('aria-pressed')!=='true';
    button.setAttribute('aria-pressed',String(active));
    button.textContent=active?'已'+button.textContent:button.textContent.slice(1);
    main.querySelector('#player-picker [data-action="entry-medical-confirm"]').disabled=!checkedReview();
  },
  'entry-picker': data => {
    entryReview=undefined;
    entryProject=data.id;
    showPicker(eventEntryPicker(trial,entryProject));
  },
  'read-notice': data => {
    readNotices.add(data.id);
    try { visualStorage.setItem('read-notices:'+trial.state.careerId, JSON.stringify([...readNotices].slice(-128))); }
    catch { /* Reading preferences do not change the authoritative save. */ }
    render();
    const summary = [...main.querySelectorAll('summary')].find(row => row.textContent.startsWith('待办与通知'));
    if (summary) summary.parentElement.open = true;
  },
  'suggest-member': ({id}) => fillTraining(row=>row.athlete.id===id?row.recommended:null),
  'suggest-training': () => fillTraining(row => row.recommended),
  'rest-training': () => fillTraining(() => recoveryPlan),
  'previous-training': () => fillTraining(row => row.previousAllowed ? row.previous : null),
  'build-lineup': ({category},button)=>{
    if (!Object.hasOwn(labels,category)) return;
    rememberEvent(button);
    navigate('roster');
    const selector='[data-action="roster-seat"][data-category="'+category+'"]';
    const target=main.querySelector(selector+':not(.filled)')??main.querySelector(selector);
    target?.focus({preventScroll:true});
    target?.closest('.roster-project')?.scrollIntoView({block:'center'});
  },
  discipline: ({category},button)=>{
    if(!Object.hasOwn(labels,category))return;
    const stop=disciplineStop(trial,category);
    if(!stop)return;
    const clear=button.getAttribute('aria-pressed')==='true';
    const soon=stop.edition.absoluteWeek<=trial.state.clock.absoluteWeek+8;
    scheduleFilter=clear?{}:{jump:true,kind:'individual',category,season:String(stop.season),time:stop.current?'current':soon?'future':'year'};
    navigate('events');
    const target=!clear && locateFixture(stop.project.id);
    const fixture=target && target.closest('details.fixture');
    const selected=main.querySelector('[data-action="discipline"][data-category="'+category+'"]');
    selected?.focus({preventScroll:true});
    if(!clear && target && target.getBoundingClientRect().bottom>nav.getBoundingClientRect().top)
      (fixture??target).scrollIntoView({block:'center'});
  },
  'reset-events': () => {
    scheduleFilter={time:scheduleFilter.time??'current'};
    navigate('events');
    main.querySelector('#schedule-filter')?.closest('details')?.querySelector('summary')?.focus({preventScroll:true});
  },
  'back-to-fixture': ()=>{
    if(eventOrigin && eventOrigin.week===trial.state.clock.absoluteWeek) shortcuts['find-fixture'](eventOrigin);
  },
  'find-fixture': ({id,time='current',season,filter,arrival})=>{
    if(arrival==='draw')resultModes.set(id,'draw');
    scheduleFilter={...(filter??{time,...(season?{season}:{})}),spotlight:id};
    navigate('events');
    const item=locateFixture(id);
    if(!item)return;
    const draw=arrival==='draw' && item.querySelector('details.event-results');
    if(draw) {
      draw.open=true;
      draw.querySelector('summary')?.focus({preventScroll:true});
      draw.scrollIntoView({block:'start'});
      return;
    }
    const title=item.querySelector(':scope > summary,h3,h2')??item;
    if(title.tagName!=='SUMMARY')title.tabIndex=-1;
    title.focus({preventScroll:true});
    // The first project alone is ambiguous: keep the event name in view.
    const frame=item.matches('.event-project:first-of-type')&&item.closest('.event-now');
    (frame||(title.tagName==='SUMMARY'?title:item)).scrollIntoView({block:'start'});
  },
  'locate-stop': ({id}) => {
    const row=locateFixture(id);
    const summary=row?.querySelector(':scope > summary');
    summary?.focus({preventScroll:true});
    summary?.scrollIntoView({block:'start'});
  },
  'season-step': ({season}) => {
    scheduleFilter={...scheduleFilter,season,jump:false,spotlight:undefined};
    render();
    const bar=main.querySelector('.season-switch');
    if(bar) {
      bar.tabIndex=-1;
      bar.focus({preventScroll:true});
      bar.scrollIntoView({block:'nearest'});
    }
  },
  'olympic-standings': ({category})=>{
    if(Object.hasOwn(labels,category))rating=category;
    rankingFilter={olympic:true};
    navigate('ranking');
    main.querySelector('details[data-olympic-race] > summary')?.focus({preventScroll:true});
  },
  'events-time': ({time}) => {
    scheduleFilter=scheduleFilter.jump?{time}:{...scheduleFilter,time,spotlight:undefined,
      ...(['current','future'].includes(time)?{season:''}:{})};
    render();
    main.querySelector('[data-action="events-time"][aria-pressed="true"]')?.focus({preventScroll:true});
  },
  'result-mode': ({id,mode}) => {
    // Preserve this calendar visit, not all projects viewed in previous weeks.
    const open = new Set([...main.querySelectorAll('.fixture[open]')].map(row=>row.dataset.edition));
    const selector = `[data-project="${CSS.escape(id)}"] [data-mode="${CSS.escape(mode)}"]`;
    const top = main.querySelector(selector)?.getBoundingClientRect().top;
    resultModes.set(id,mode);
    render();
    for (const row of main.querySelectorAll('.fixture')) if (open.has(row.dataset.edition)) expandFixture(row);
    const button = main.querySelector(selector);
    if (button && top!=null) window.scrollBy(0,button.getBoundingClientRect().top-top);
    button?.focus({preventScroll:true});
  },
  'recruit-help': data => {
    const help=main.querySelector('#recruit-help');help.hidden=!help.hidden;help.open=!help.hidden;
    main.querySelector('[data-action="'+data.action+'"]').setAttribute('aria-expanded',String(help.open));
  },
  'audio-enable': () => { enabledOnce = true; void enableAudio(true); },
  'audio-disable': () => {
    audio.disable();
    voice.stop();
    for (const control of document.querySelectorAll('[data-action="audio-enable"]')) {
      control.disabled = false;
      control.textContent = '启用声音';
    }
    for (const control of document.querySelectorAll('[data-action="audio-disable"]')) control.disabled = true;
    status('声音已静音。');
  },
  import: () => file.click(),
  new: () => {
    trial?.close(); trial=null;
    creation=initialCreation(); creationStep='cover'; lookTrait='hair';
    navigate('home');
  },
  'creation-profile': () => changeCreationStep('appearance'),
  'creation-appearance': () => changeCreationStep('appearance'),
  'creation-info': () => changeCreationStep('profile'),
  'creation-ratings': () => changeCreationStep('ratings'),
  'successor-create': () => {
    const opportunity=successionOpportunity(trial.state);
    if (!opportunity || opportunity.reason) return;
    creation=initialCreation();creationStep='appearance';lookTrait='hair';
    navigate('successor');
  },
  'creation-portrait': () => {
    creation=editDraft(creation,{profile:{...creation.profile,founderLook:founderLookFromSeed(creation.profile.sex,visualSeed())}});
    refreshLooks();
  },
  'look-tab': data => {
    lookTrait=data.trait;
    refreshLooks('[data-action="look-tab"][data-trait="'+lookTrait+'"]');
  },
  'look-option': data => {
    if (!FOUNDER_LOOK_OPTIONS[data.trait]?.includes(data.value)) return;
    creation=editDraft(creation,{profile:{...creation.profile,
      founderLook:{...creation.profile.founderLook,[data.trait]:data.value}}});
    refreshLooks('[data-look-option][data-value="'+data.value+'"]');
  },
  'creation-adjust': data => {
    creation=changeDraftRating(creation,data.key,Number(data.delta));
    refreshAllocation();
  },
  'creation-reset': () => {
    creation=resetDraft(creation);
    main.querySelector('#creation-template').value='';
    refreshAllocation();
  },
  'creation-fill': () => {
    while (creation.allocation.unallocated) {
      for (const key of ATTRIBUTE_KEYS) creation=changeDraftRating(creation,key,1);
    }
    refreshAllocation();
  },
  'creation-modes': reviewCreation,
  'creation-review-top': reviewCreation,
  'practice-start': () => startPractice(),
  'practice-result': () => startPractice(false),
  'practice-skip': () => story?.result(),
  'practice-pause': () => story?.toggle(),
  'watch-pause': () => {
    automatic = false;
    stopAfterSave = true;
    if (!playingClip) { status('已暂停，保留最近一次保存。'); return; }
    const wasPlaying = player.view().playing;
    cancelAnimationFrame(animation);
    lastStamp = undefined;
    if (wasPlaying) {
      player.pause();
      voice.stop();
      audio.clipEnded();
      playbackState(main,false);
    } else {
      const play = () => {
        if (document.hidden || updated) return;
        automatic = !resumedClip; // Continue the pictures only; stop at the saved boundary.
        stopAfterSave = false;
        playbackState(main,true);
        player.play();
        animation = requestAnimationFrame(playFrame);
      };
      if (!resumedClip) return play();
      void operate(async () => {
        if (!await currentClip.current()) {
          playingClip = false;
          navigate('events');
          status('比赛进度已变化，请重新选择观赛。');
          return;
        }
        play();
      });
    }
  },
};
async function recruit(command,message) {
  await commit(command.type==='r-draw' ? {...command,namePolicy:RECRUIT_NAME_POLICY} : command);
  render();
  if (message) status(message);
}

async function finishReveal(batchId) {
  if (trial.state.program.recruitment.batch?.id!==batchId) return;
  await commit({type:'r-reveal-batch',batchId});
  try { sessionStorage.removeItem('shuttle:beta:reveal:'+batchId); } catch { /* Cosmetic only. */ }
  recruitFilter={};
  recruitScroll=0;
  navigate('recruitment');
  main.querySelector('#r-candidates-title')?.focus();
}

function returnToCandidates() {
  const candidate=selectedCandidate;
  const tiles=()=>[...main.querySelectorAll('.candidate-open[data-action="r-select"]')];
  const index=tiles().findIndex(tile=>tile.dataset.id===candidate);
  selectedCandidate=undefined;
  render();
  window.scrollTo({top:recruitScroll});
  const remaining=tiles();
  const same=remaining.find(tile=>tile.dataset.id===candidate);
  // Closing restores the same card. A completed decision shifts the next card into its place.
  const target=same ?? remaining[Math.min(index,remaining.length-1)] ??
    main.querySelector('#r-candidates-title') ?? main.querySelector('#r-intro-title');
  target?.focus({preventScroll:true});
  if (!same && target) requestAnimationFrame(()=>{
    if (target.isConnected && document.activeElement===target) target.scrollIntoView({block:'nearest',inline:'nearest'});
  });
}

async function changeSeat(id) {
  const seat=rosterSeat;
  const command=rosterSeatCommand(trial,seat,id);
  if (!command) { showPicker(rosterSeatView(trial,seat)); return; }
  await commit(command);
  rosterSeat=undefined;
  render();
  const newMember=command.athleteIds ? createPairId(trial.state.careerId,seat.category,...command.athleteIds) : id;
  const row='[data-action="roster-seat"][data-category="'+seat.category+'"]';
  const target=newMember && main.querySelector(row+'[data-member="'+CSS.escape(newMember)+'"]');
  (target || main.querySelector(row+'[data-index="'+seat.index+'"]'))?.focus({preventScroll:true});
  const next=trial.profile.source.context.fullGame && disciplineStop(trial,seat.category);
  status(next?'阵容已保存。'+labels[seat.category]+' · '+next.caption+'可查看本站，报名需另行确认。':'阵容已保存。');
}

// Successful club actions replace the original button. Restore focus to a
// non-submitting owner instead of the newly rendered hire/dismiss button.
function focusOfficeReceipt(key) {
  if (!key || tab!=='club' || updated || trial?.blocked || menuDialog.open ||
      trial?.state.program?.operations?.management?.crisis.ended) return;
  const panel=main.querySelector('[data-office="'+key+'"]');
  const target=panel?.matches('details')?panel.querySelector(':scope > summary'):panel;
  if (!target) return;
  target.focus({preventScroll:true});
  const box=target.getBoundingClientRect();
  if (box.top<Math.max(0,document.querySelector('.mast').getBoundingClientRect().bottom) ||
      box.bottom>nav.getBoundingClientRect().top) target.scrollIntoView({block:'center'});
}

const workloads = {
  // Like simulation, this commits transactions. The ordinary operation lock
  // also clears the stop flag left behind by navigating back to the calendar.
  'advance-opponent': ({id})=>advanceOpponent(id),
  'practice-finish': async () => {
    while (!updated && trial.state.program.phase==='challenge') await commit({type:'m7-practice',template:'balanced'});
    if(trial.state.program.phase==='foundation')navigate('home');
  },
  'creation-start': async ({mode}) => {
    if (trial || creationStep!=='confirm' || creation.allocation.unallocated ||
      !['guided','direct-club'].includes(mode) || !main.querySelector('#creation-modes')) return;
    const {appearanceSeed,founderLook,...profile}=creation.profile;
    const made=newStarterDescriptor({...profile,adultHeight:Number(profile.adultHeight),
      ratings:creation.allocation.ratings,template:creation.templateId??'balanced',mode,fullGame:true});
    made.tokens.presentationSeed=appearanceSeed;
    made.founderLook=founderLook;
    made.eventOpening='five-v1';
    const choice=main.querySelector('#initial-league')?.value;
    const isolate=appearanceOptions.lightweight===true&&appearanceOptions.olympusDevelopment===true&&
      ['127.0.0.1','localhost','wb0801-shuttle-beta.github.io'].includes(location.hostname);
    made.circuit=(isolate?olympusPin:livingPin)(made.tokens,choice?Number(choice):undefined);
    const opened=await openTrial(made,{...appearanceOptions,create:true,slot:slotName()});
    trial=opened;
    prepareViews();
    rating=profile.sex==='female' ? 'WS' : 'MS';
    navigate('home');
  },
  'club-enable': () => recruit({type:'club-enable'},'经营功能已确认。'),
  'club-invitations': () => {
    stopAfterSave=true;
    navigate('club');
    const panel=main.querySelector('[data-office="partnerships"]');
    if(panel) {
      panel.open=true;
      focusOfficeReceipt('partnerships');
    }
  },
  'club-management': async data => {
    const command=managementCommandFromDataset(data);
    if (!command) return;
    await commit(command);render();status('俱乐部经营记录已更新。');
    focusOfficeReceipt(({hire:'coaches','hire-retired':'coaches',dismiss:'coaches',upgrade:'facilities',
      renew:'contracts',release:'contracts',endorse:'partnerships','end-endorsement':'partnerships',
      sponsor:'partnerships',product:'products'})[data.kind]);
  },
  'legacy-retire': async ({id}) => {
    const athlete=trial.state.development.career.entities.athletes.find(row=>row.id===id);
    if (!athlete || !confirm('结束 '+athlete.name+' 的选手生涯？这项操作会解除阵容与合约。')) return;
    await commit({type:'legacy-retire',athleteId:id});
    render();status('退役已确认，生涯档案已保存。');
  },
  'successor-sign': async () => {
    if (tab!=='successor'||creationStep!=='confirm'||creation.allocation.unallocated) return;
    const {profile}=creation;
    await commit({type:'legacy-join',profile:{name:profile.name,sex:profile.sex,hand:profile.hand,
      adultTargetHeightMm:Number(profile.adultHeight)*10,appearanceSeed:profile.appearanceSeed,look:profile.founderLook},
    ratings:creation.allocation.ratings});
    navigate('roster');status('传承球员已签约，可以安排项目与训练。');
  },
  'club-sponsor': async () => {
    await recruit({type:'club-sponsor'},'主要赞助已确认，周结算时入账。');
    focusOfficeReceipt('sponsor');
  },
  'club-read-roster': async () => { await commit({type:'club-review-roster'}); navigate('training'); },
  'club-read-accounts': async () => { await commit({type:'club-review-accounts'}); navigate('home'); },
  'club-tutorial-events': async () => { await commit({type:'club-tutorial-events'});navigate('events'); },
  'club-tutorial-finish': async () => { await commit({type:'club-tutorial-finish'});navigate('home');status('已完成序章，可以自由行动。'); },
  'roster-choice': ({id}) => {
    if (isPairCategory(rosterSeat.category) && !rosterSeat.first) {
      rosterSeat={...rosterSeat,first:id};
      showPicker(rosterSeatView(trial,rosterSeat));
      return;
    }
    return changeSeat(id);
  },
  'roster-remove': () => changeSeat(),
  'entry-choice': ({id}) => register(entryProject,id),
  'entry-medical-confirm': () => {
    if(checkedReview())return register(entryProject,entryReview.id,entryReview);
  },
  'club-withdraw': data => recruit({type:'club-withdraw',projectId:data.id,participantId:data.participant},'已退出，未出行的预留已释放。'),
  'r-activate': () => recruit({type:'r-activate'},'招募已启用，沿用原有券余额。'),
  'r-special': () => recruit({type:'r-draw',pool:'random',count:10,special:true}),
  'r-discard-one': data => {
    if (confirm('摒弃这位候选？此操作无法撤回。')) return commit({type:'r-discard',ids:[data.id]}).then(()=>{
      returnToCandidates();status('候选已摒弃。');
    });
  },
  'r-reveal-batch': data => finishReveal(data.id),
  'r-finish-intro': async () => { await commit({type:'r-finish-intro'}); navigate('home'); },
  'r-select': data => {
    if (!data.id) { returnToCandidates(); return; }
    recruitScroll=window.scrollY;
    selectedCandidate=data.id;
    render();window.scrollTo({top:recruitScroll});
  },
  'r-bulk': () => {
    const y=window.scrollY;
    recruitFilter={...recruitFilter,bulk:!recruitFilter.bulk};
    render();
    window.scrollTo({top:y});
    main.querySelector('[data-action="r-bulk"]')?.focus({preventScroll:true});
  },
  'r-discard-confirm': async () => {
    const dialog=main.querySelector('#r-bulk-confirm');
    if (!dialog?.open) return;
    const ids=new FormData(main.querySelector('#r-pending-discard')).getAll('candidate');
    if (!ids.length) return;
    dialog.close();
    const y=window.scrollY;
    await recruit({type:'r-discard',ids},'所选候选已摒弃。');
    window.scrollTo({top:y});
    const bulk=main.querySelector('[data-action="r-bulk"]');
    if (bulk) bulk.focus({preventScroll:true});
    else (main.querySelector('#r-candidates-title') ?? main.querySelector('#r-intro-title'))?.focus();
  },
  'r-page': data => { recruitFilter={...recruitFilter,page:Number(data.page)}; navigate('recruitment'); },
  resume: () => load(activeTrial(visualStorage)), reload: async () => { await trial.reload(); render(); status('已重读最近确认的进度。'); },
  'open-slot': data => load(trialReference(data.slot,visualStorage)),
  export: download, retry: async () => { const result = await trial.retry(); render(); status(['committed','already-confirmed'].includes(result.status)
    ? '已按原请求核对并确认。' : result.status === 'no-action' ? '没有待核对请求。' : messageFor(result)); },
  week: async () => { const command = weekAction(trial.state); await commit(command); render(); status(command.type === 'advance-week'
    ? '本周训练和恢复已结算。' : '赛事记录及榜单状态已保存。'); },
  'world-week': advanceWorldWeek,
  'open-rewards': async () => {
    if (!trial.state.program?.rewards && trial.state.program?.recruitment?.version) await commit({type:'reward-enable'});
    navigate('rewards');
  },
  'resolve-week': data => {
    if (!main.querySelector('#week-match-review[open]')) return;
    main.querySelector('#week-match-review').close();
    return advanceWorldWeek(data);
  },
  'settle-events': async () => { await settleEvents();navigate('events');status('最新赛果已确认。'); },
  watch: data => selectWatch(data.id,data.team==='true'),
  'review-team': ({id}) => reviewTeam(id),
  team: ({id}) => openTeam(id),
  'world-team-enter': ({id}) => openTeam(id,true),
  register: data => register(data.id),
  project: async data => { await commit(choosePlay(data.id,false)); render(); },
  'field-review': async data => { await commit(choosePlay(data.id,false,{ resolve:true })); render(); },
  'simulate-match': data => simulate(data.id,data.team === 'true' || tab === 'watch' && selection.team,true),
  'simulate-project': data => simulate(data.id,data.team === 'true',false),
  'team-next': () => setupTeam(selection.id,true),
  'watch-next': () => { automatic = true; return watchNext(); },
  'skip-clip': async () => {
    if (tab!=='watch' || !playingClip) return;
    automatic=false;
    player.pause();
    cancelAnimationFrame(animation);
    if (resumedClip && !await currentClip.current()){
      playingClip=false;
      navigate('events');
      status('比赛进度已变化，请重新选择观赛。');
      return;
    }
    // Reveal only the saved boundary, never skip a decision or a medical check.
    playingClip=false;
    render();
    window.scrollTo({top:0});
    if (tab==='events' && selection?.team) await finishWatchedTeam(selection.id);
    else if (tab==='watch') {
      const {initial}=watchProjection(trial,selection);
      const review=readMedical(trial.state,initial);
      if (review?.injuries.length===0 && initial?.interval) await watchNext();
    }
  },
  'medical-retire': data => watchNext({ retire:Number(data.side) }),
};

function chooseTeamView() { return teamView(trial,selection.id,choosePlay(selection.id,true)); }

function draftOf(element) {
  return Object.fromEntries(['direction','focus','intensity'].map(key => [key,element.querySelector(`[name="${key}"]`).value]));
}

function fillTraining(planFor) {
  const cards = new Map([...main.querySelectorAll('[data-plan]')].map(row => [row.dataset.plan,row]));
  for (const row of trainingRows(trial,{currentWeekOnly:true})) {
    const card = cards.get(row.athlete.id), plan = planFor(row);
    if (!card || !plan) continue;
    const focus = card.querySelector('[name="focus"]');
    card.querySelector('[name="direction"]').value = plan.direction;
    focus.innerHTML = focusOptions(plan.direction,plan.focus);
    card.querySelector('[name="intensity"]').value = plan.intensity;
    trainingDrafts.set(row.athlete.id,plan);
  }
  refreshWarnings();
}

function showDrillReview(id) {
  for (const report of main.querySelectorAll('.training-room>[data-report]')) {
    report.hidden=report.dataset.report!==id;
  }
  return main.querySelector('[data-report="'+CSS.escape(id)+'"]');
}

function refreshWarnings() {
  const cards = main.querySelectorAll('[data-plan]');
  if (!cards.length) return;
  const health = new Map(trial.state.development.development.athletes.map(row => [row.athleteId,row.health]));
  const factor=managementTraining(trial.state);
  let blocked = false,cost=0,practice=0;
  for (const card of cards) {
    const plan=draftOf(card);
    const restriction = inspectInjuryTraining(health.get(card.dataset.plan),plan);
    const invalid = restriction.status !== 'allowed';
    card.querySelector('[data-plan-warning]').textContent = invalid ? '伤病限制 · 当前最高强度为'+TRAINING_INTENSITIES[restriction.maxIntensity].label : '';
    const member=card.closest('.training-member');
    member?.querySelector('[data-training-plan]')?.replaceChildren(trainingPlanText(plan));
    const cue=member?.querySelector('[data-training-cue]');
    const cueKey=plan.direction+':'+plan.focus+':'+plan.intensity;
    const pick=member?.querySelector('[data-advice-key]');
    if(pick) {
      const applied=pick.dataset.adviceKey===cueKey;
      pick.disabled=applied;
      if(!pick.dataset.label) pick.dataset.label=pick.textContent;
      pick.textContent=applied?'已选建议':pick.dataset.label;
    }
    member?.querySelector('[data-training-support]')?.replaceChildren(trainingSupportText(factor,card.dataset.plan,plan));
    if (cue && cue.dataset.trainingCue!==cueKey) {
      cue.dataset.trainingCue=cueKey;
      cue.innerHTML=practiceCue(plan);
    }
    if(plan.intensity!=='rest')cost+=M7_ECONOMY.training;
    if(plan.intensity!=='rest' && plan.direction!=='recovery') practice++;
    blocked ||= invalid;
  }
  main.querySelector('[data-plan-tally]')?.replaceChildren('专项 '+practice+' 人 · 恢复 '+(cards.length-practice)+' 人');
  main.querySelector('#training-form [type="submit"]').disabled = blocked;
  main.querySelector('[data-training-cost]')?.replaceChildren(cost+' TST');
}

document.addEventListener('click', event => {
  const action = event.target.closest('button[data-action]')?.dataset;
  if (!action || notice.hasAttribute('data-transfer')) return;
  if (shortcuts[action.action]) {
    if (busy && !['watch-pause'].includes(action.action)) { status('正在保存，稍后可以切换页面。'); return; }
    if(menuDialog.contains(event.target)&&['nav','new'].includes(action.action))menuDialog.close();
    const button=event.target.closest('button[data-action]');
    if (tab==='watch' && playingClip && ['nav','brand-home','new'].includes(action.action) &&
        watchProjection(trial,selection).terminal) {
      if (player.view().playing) shortcuts['watch-pause']();
      resumedClip=true; // Continue must recheck the confirmed head after the interruption.
      confirmWatchExit(main,()=>{
        playingClip=false; // No live boundary: don't park an unreachable bookmark.
        shortcuts[action.action](action,button);
      });
      return;
    }
    shortcuts[action.action](action,button);
  } else if (workloads[action.action]) void operate(() => workloads[action.action](action),action.action);
});
document.addEventListener('pointerup',event => {
  if (enabledOnce || !event.isTrusted || !audio.settings().enabled || event.target.closest('[data-action^="audio-"]')) return;
  enabledOnce = true;
  void enableAudio();
});
document.addEventListener('keydown',event => {
  if (!enabledOnce && event.isTrusted && ['Enter',' '].includes(event.key) && audio.settings().enabled) {
    enabledOnce = true;
    void enableAudio();
  }
});
menu.addEventListener('click',() => {
  if(busy||menuDialog.open)return;
  menuDialog.querySelector('.game-menu-actions').hidden=!trial;
  menuDialog.querySelector('#game-menu-title').textContent=trial?'游戏菜单':'游戏设置';
  menuDialog.querySelector('[data-menu-sound]').closest('details').open=!trial;
  menuDialog.querySelector('[data-menu-sound]').innerHTML=soundControls(sound(),'menu-voice');
  menuDialog.showModal();
});

main.addEventListener('toggle',({target})=>{
  if (target.matches('details.fixture') && fixtures.has(target)) {
    if(target.open)expandFixture(target);
    else target.querySelector(':scope > .event-body')?.remove();
    return;
  }
  if(!trial||!target.matches('details[data-past-season]'))return;
  const {pastSeason,pastCategory}=target.dataset;
  target.querySelector(':scope > div').innerHTML=target.open?seasonDetail(trial.state,pastCategory,Number(pastSeason)):'';
},true);
main.addEventListener('toggle',({target})=>{
  if(trial&&tab==='athlete'&&target.matches('details[data-journal]')){
    target.querySelector(':scope > div').innerHTML=target.open?
      seasonWeeks(trial.state.development.development.receipts,selectedAthlete,Number(target.dataset.journal)):'';
  }
},true);

document.addEventListener('change',event => {
  if (event.target.id==='legacy-season' && tab==='world') {
    selectAnnualSeason(trial.state,event.target);
    return;
  }
  const { name, value, form } = event.target;
  if (event.target.dataset.action === 'spectator-assist') {
    spectatorAssist=event.target.checked;
    const canvas=main.querySelector('#court');
    if(canvas)canvas.dataset.assist=spectatorAssist?'on':'off';
    const hint=main.querySelector('#practice-caption');
    if(hint)hint.hidden=!spectatorAssist;
    if(tab==='watch')drawWatch();
    if(tab==='practice')story?.redraw();
    return;
  }
  if (event.target.dataset.action === 'visual-mode') {
    setViewerStyle(value);
    if (player) {
      court?.dispose();
      court=mountAppearanceCourt(document.querySelector('#court'),trial,watchProjection(trial,selection),selection.team);
      drawWatch();
    } else render();
    return;
  }
  if (event.target.id === 'watch-speed') {
    speed = Number(value); player?.setSpeed(speed); audio.setSpeed(speed);
    if (speed > 2) voice.stop();
    return;
  }
  if (event.target.hasAttribute('data-sound-voice')) {
    audio.update({ voice:value });
    voice.stop();
    if (audio.settings().enabled) { enabledOnce = true; void enableAudio(); }
    return;
  }
  if (form?.id === 'training-form') {
    const plan = event.target.closest('[data-plan]');
    if (name === 'direction') plan.querySelector('[name="focus"]').innerHTML = focusOptions(value);
    trainingDrafts.set(plan.dataset.plan,draftOf(plan));
    refreshWarnings();
  }
  if (form?.id === 'schedule-filter') {
    scheduleFilter = {...scheduleFilter,jump:false,spotlight:undefined,...Object.fromEntries(new FormData(form))};
    render();
    const details=main.querySelector('#schedule-filter')?.closest('details');
    if(details) {
      details.open=true;
      details.querySelector('select[name="'+CSS.escape(name)+'"]')?.focus({preventScroll:true});
    }
  }
  if (form?.id==='r-pending-discard' && name==='candidate') {
    const count=form.querySelectorAll('input:checked').length;
    form.querySelector('[data-bulk-count]').textContent='已选 '+count+' 人';
    form.querySelector('.recruit-bulk-submit').disabled=!count;
  }
  if(form?.id==='r-draw'&&name==='pool')recruitFilter={...recruitFilter,pool:value};
  if (form?.id==='roster-filter' && name==='category') updateRosterPeople(form);
  if (event.target.id==='creation-template') {
    creation=value ? applyTemplate(creation,value) : resetDraft(creation);
    refreshAllocation();
  }
  if (name==='sex' && event.target.closest('[data-creation-step="appearance"]')) {
    // Both sprite sets use the same trait codes. Switch sheets, not the draft.
    creation=editDraft(creation,{profile:{...creation.profile,sex:value}});
    refreshLooks();
  }
  if (form?.id==='creation-profile' && name==='hand') {
    readCreationProfile(form);
    refreshLooks();
  }
});
document.addEventListener('input',event => {
  if(event.target.form?.id==='creation-profile'&&event.target.name==='name'){
    main.querySelector('[data-creation-name]').textContent=event.target.value.trim()||'新秀球员';
  }
  const { soundLevel } = event.target.dataset;
  if (soundLevel) audio.update({ levels:{ ...audio.settings().levels,[soundLevel]:Number(event.target.value) } });
  if (event.target.form?.id==='roster-filter' && event.target.name==='query') updateRosterPeople(event.target.form);
  if (event.target.hasAttribute('data-choice-query')) {
    const choices=event.target.closest('[data-player-choices]');
    const term=event.target.value.trim().toLocaleLowerCase();
    for(const row of choices.querySelectorAll('[data-player-search]')) {
      row.hidden=!row.dataset.playerSearch.toLocaleLowerCase().includes(term);
    }
    const empty=choices.querySelector('[data-choice-empty]');
    if(empty) empty.hidden=Boolean(choices.querySelector('li:not([hidden]) > button'));
  }
});
document.addEventListener('submit',event => {
  if (event.target.id === 'wardrobe' || event.target.method==='dialog') return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.target));
  if (event.target.id === 'rank-search') {
    if(!busy)showRankList({open:true,query:data.query});
    return;
  }
  if (event.target.id === 'roster-filter') { updateRosterPeople(event.target); return; }
  if (event.target.id === 'world-filter' && !busy) { worldFilter = data; render(); return; }
  if (event.target.id === 'r-filter' && !busy) { recruitFilter = {...recruitFilter,...data,page:0}; render(); return; }
  void operate(async () => {
    if (event.target.id==='creation-profile') {
      if (!data.name.trim()) { status('请输入球员姓名。'); return; }
      event.target.elements.namedItem('name').value=data.name.trim();
      changeCreationStep('ratings');
    } else if (event.target.id==='m7-found') {
      await commit({type:'m7-found',...data,name:data.name.trim()||defaultClubName(trial)});
      if(trial.state.world?.circuit&&trial.state.program.phase==='ready'&&weekAction(trial.state).action?.kind==='publish')await commit(weekAction(trial.state));
      foundingDraft=undefined;
      navigate('club-welcome');
      status();
    } else if (event.target.id==='r-draw') {
      await recruit({type:'r-draw',pool:data.pool,count:Number(event.submitter?.value??1),special:false});
    } else if (event.target.id==='r-pending-discard') {
      const ids=new FormData(event.target).getAll('candidate');
      const dialog=main.querySelector('#r-bulk-confirm');
      if (ids.length && dialog) {
        dialog.querySelector('[data-discard-summary]').textContent='将摒弃 '+ids.length+' 位候选。其余候选继续保留。';
        dialog.showModal();
      }
    } else if (event.target.id==='r-sign') {
      await commit({type:'r-sign',candidateId:data.candidateId,years:Number(data.years),assignment:data.assignment||null});
      returnToCandidates();
      status('签约成功。可在阵容查看新球员。');
      showSigningAward(main,rewardNotice(trial.state.receipts.at(-1)?.proof?.rewards));
    } else if (event.target.id === 'training-form') {
      const plans = [...event.target.querySelectorAll('[data-plan]')].map(card => ({ athleteId:card.dataset.plan, plan:draftOf(card) }));
      if(trial.state.program?.phase==='intro'){
        await commit({type:'m7-training',plan:plans[0].plan});
        await advanceWorldWeek();
        return;
      }
      await commit(plans.length === 1 ? { type:'training-plan', ...plans[0] } : { type:'team-training', plans });
      render();
      status('本周训练已确认。');
      window.scrollTo({top:0});
      (main.querySelector('.training-route button')??main.querySelector('.training-statement [data-tab="club"]'))?.focus({preventScroll:true});
    } else if (event.target.id === 'tactics') {
      if (playingClip) return;
      automatic = false;
      await watchNext({ tactic:{ side:Number(event.submitter.dataset.side),template:data.template } });
    }
  });
});
file.addEventListener('cancel', () => {
  if (!busy && !updated && !trial?.blocked && !trial?.pending().length) status('已取消选择，未导入备份。');
});
file.addEventListener('change', () => {
  const backup = file.files[0];
  file.value = '';
  if (!backup) return;
  void operate(async () => {
    if (backup.size > 96 * 1024 * 1024 + 8192) throw new RangeError('backup exceeds intake budget');
    const restored = await fileTransfer('正在核验完整备份。','生涯越长，核验越久。请保留本页，不必重复选择。',
      async()=>restoreTrial(await backup.text(),appearanceOptions));
    trial?.close();
    trial = restored;
    prepareViews();
    navigate('home');
    status(trial.state.program ? '已核对并继续最新确认进度。' : '已恢复到独立存档。原有生涯保留。');
  });
});
document.addEventListener('visibilitychange',() => {
  if(story){if(document.hidden){story.pause();audio.suspend();}else if(audio.ready())audio.setScene(null);return;}
  if (document.hidden) audio.suspend();
  else if (audio.ready()) audio.setScene(tab === 'watch' ? null : trial ? 'manage' : 'menu');
  if (document.hidden && playingClip) {
    player.pause();
    lastStamp=undefined;
    playbackState(main,false);
    cancelAnimationFrame(animation);
    voice.stop();
  } else if (trial && !busy && !playingClip) void operate(async () => {
    const before = trial.session.id;
    await trial.reload();
    if (before !== trial.session.id) {
      if(entryReview)return entryChanged();
      render(); status('已同步最新的确认进度。');
    }
  });
});

let controlled = Boolean(controller?.controller);
controller?.addEventListener('controllerchange', () => {
  if (controlled) { updated = true; stopAfterSave = true; status(messageFor({ status:'writer-updated' })); }
  controlled = true;
});
controller?.addEventListener('message', event => {
  if (event.data?.kind === 'writer-epoch' && event.data.epoch > WRITER_EDITION) {
    updated = true;
    stopAfterSave = true;
    status(messageFor({ status:'writer-updated' }));
  }
});
if (controller && isSecureContext) {
  controller.register('./sw.js',{ type:'module', updateViaCache:'none' }).catch(() => status('离线入口尚未建立。'));
}
if (!isSecureContext) {
  main.innerHTML='<section class="card stack"><h1>请使用可信的试玩地址</h1>'+
    '<p>请从已提供的 HTTPS 完整地址重新打开，再访问存档及离线功能。</p></section>';
} else {
  try {
    const saved = activeTrial(visualStorage);
    if (saved) await load(saved); else render();
  } catch (error) {
    main.innerHTML = fileView(null,false);
    mountOlympusRecovery(main,appearanceOptions,undefined,true);
    status(messageFor(error));
  }
}
