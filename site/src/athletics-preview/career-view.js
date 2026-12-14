import { readClubRoster } from '../core/roster.js';
import { CATEGORIES } from '../core/identity.js';
import { readDevelopmentReport } from '../training/development-week.js';
import { inspectInjuryTraining, readInjuryRestrictions } from '../training/injury.js';
import { readIndividualProject, readIndividualResults, readTeamEdition } from '../tournament/individual.js';
import { readRanking, readRankingCareer } from '../tournament/ranking.js';
import { eligibility, entryActions, projectAction, weekAction } from './play.js';
import { isWorldTrial, pendingPlayerTeams, registrationMenu, scheduleFor, selectableProject, worldObligations, worldTeamEntry } from '../world/career.js';

import { controlledAthletes } from './club-program.js';
import { readRetirementArchive } from './legacy.js';

const context = trial => trial.profile.source.context;
export const managedIds = trial=>controlledAthletes(trial.state,context(trial));
export const recoveryPlan = Object.freeze({ direction:'recovery', focus:'reserve', intensity:'rest' });
const activeEntries = ['pending','waitlisted','accepted','locked'];
const terminal = ['completed','cancelled','skipped'];
export const drawSlots = result => result?.stages.flatMap(stage => stage.rounds.flatMap(round => round.slots)) ?? [];

export function pendingPlayerProjects(trial) {
  const {state}=trial;
  if (!state.program?.clubId) return [];
  const owned=new Set(managedIds(trial));
  const week=state.clock.absoluteWeek;
  const current=scheduleFor(trial).filter(edition=>edition.absoluteWeek===week && edition.kind==='individual');
  return current.flatMap(edition=>edition.projects.flatMap(project=>{
    const entries=state.registration.entries.filter(row=>row.application.projectId===project.id && row.status==='locked' &&
      row.athleteIds.some(id=>owned.has(id)));
    if (!entries.length || terminal.includes(readIndividualProject(state,project.id)?.phase)) return [];
    const result=readIndividualResults(state,project.id);
    if (result && result.status!=='open') return [];
    const stillPlaying=entries.filter(row=>!result?.paths.find(path=>path.participant.id===row.participant?.id)?.eliminated);
    if (!stillPlaying.length) return [];
    const ids=new Set(stillPlaying.map(row=>row.participant?.id));
    const live=drawSlots(result).some(slot=>slot.status==='live' && slot.participantIds.some(id=>ids.has(id)));
    return [{edition,project,entries:stillPlaying,live,canWithdraw:!live && Boolean(state.program.operations)}];
  }));
}

export function playerMatchAction(trial,id) {
  const {state}=trial;
  const owned=new Set(managedIds(trial));
  const result=readIndividualResults(state,id);
  const entrants=new Set(result?.paths.filter(path=>path.participant.athleteIds.some(athlete=>owned.has(athlete)))
    .map(path=>path.participant.id));
  const ready=drawSlots(result).filter(slot=>['ready','live'].includes(slot.status) && slot.participantIds.some(person=>entrants.has(person)));
  const slotKey=(ready.find(slot=>slot.status==='live') ?? ready[0])?.key;
  return projectAction(state,id,{...(slotKey?{slotKey}:{}),managedAthleteIds:[...owned]});
}

export function rosterRows(trial) {
  const { career } = trial.state.development;
  const club = trial.state.program?.clubId ?? career.opening.clubId;
  const known = club ? new Map(readClubRoster(career,club).athletes.map(row => [row.athleteId,row])) : new Map();
  const names = new Map(career.entities.athletes.map(row => [row.id,row.name]));
  return career.entities.athletes.filter(athlete => managedIds(trial).includes(athlete.id)).map(athlete => {
    const registered = scheduleFor(trial).flatMap(edition => edition.projects.flatMap(project =>
      registrationMenu(trial,edition,project).filter(application => entryMembers(career,application.entrant).includes(athlete.id))
        .map(application => ({ edition,project,application }))));
    const row = known.get(athlete.id);
    const pairs = row?.pairs ?? career.entities.pairs.filter(pair => pair.status === 'active' && pair.athleteIds.includes(athlete.id))
      .map(pair => ({ category:pair.category, partnerId:pair.athleteIds.find(id => id !== athlete.id) }));
    return { athlete, specialties:row?.specialties ?? athlete.specialties ?? [], assigned:row?.assigned ?? [],
      fixtureCategories:trial.descriptor.preset ? [...new Set(registered.map(entry => entry.project.category))] : [],
      pairs:pairs.map(pair => ({ ...pair, partner:names.get(pair.partnerId) })), registered };
  });
}

function entryMembers(career, entrant) {
  return entrant.kind === 'athlete' ? [entrant.id] : career.entities.pairs.find(pair => pair.id === entrant.id)?.athleteIds ?? [];
}

export function trainingRows(trial) {
  const { development, activity, week } = trial.state.development;
  const currentWeek = trial.state.clock.absoluteWeek;
  const previous = development.receipts.at(-1);
  return rosterRows(trial).map(row => {
    const { athlete, registered } = row;
    const tracked = development.athletes.find(entry => entry.athleteId === athlete.id);
    const condition = week?.athletes.find(entry => entry.athleteId === athlete.id)?.condition ?? tracked.condition;
    const health = readInjuryRestrictions(tracked.health);
    const due = registered.filter(entry => entry.edition.absoluteWeek === currentWeek &&
      !terminal.includes(readIndividualProject(trial.state,entry.project.id)?.phase));
    const matchWeek = due.length > 0 || context(trial).teamAdmissions.some(entry => entry.athleteIds.includes(athlete.id) &&
        trial.profile.schedule.some(edition => edition.id === entry.editionId && edition.absoluteWeek === currentWeek));
    const locked = trial.state.registration.entries.some(entry=>entry.absoluteWeek===currentWeek && entry.status==='locked' &&
      entry.athleteIds.includes(athlete.id) && !terminal.includes(readIndividualProject(trial.state,entry.application.projectId)?.phase));
    const ready = health.stage === 'healthy' && condition.energy >= 55 && condition.fatigue < 55;
    const recommended = !ready ? recoveryPlan : matchWeek ? { direction:'preparation',focus:'serve',intensity:'light' } :
      { direction:'physical',focus:'footwork',intensity:'standard' };
    const last = previous?.absoluteWeek === currentWeek-1 ? previous.effects.find(entry => entry.athleteId === athlete.id)?.plan : null;
    const previousAllowed = last && inspectInjuryTraining(tracked.health,last).status === 'allowed';
    return { ...row, condition, health, matchWeek:matchWeek || locked, locked, recommended, previous:last ?? null, previousAllowed:Boolean(previousAllowed),
      plan:activity?.plans.find(entry => entry.athleteId === athlete.id)?.plan ?? null,
      report:readDevelopmentReport(trial.state.development,athlete.id) };
  });
}

function teamOffer(trial,edition) {
  if (edition.kind==='individual' || !worldTeamEntry(trial,edition)?.canEnter) return null;
  return {kind:'registration',action:'review-team',id:edition.id,
    label:edition.kind==='club-team'?'查看团体赛阵容':'查看国家队征召'};
}

export function nextCareerAction(trial) {
  const { state, profile } = trial;
  const week = state.clock.absoluteWeek;
  const command = weekAction(state);
  const current = scheduleFor(trial).filter(edition => edition.absoluteWeek === week);
  const individual = current.flatMap(edition => edition.kind === 'individual' ? edition.projects : []);
  if (command.action?.kind.startsWith('settle')) return { kind:'settlement', action:'settle-events', label:'查看最新赛果' };
  const live = individual.find(project => drawSlots(readIndividualResults(state,project.id)).some(slot => slot.status === 'live'));
  if (live && !isWorldTrial(trial)) return { kind:'live', action:'watch', id:live.id, label:'继续观赛' };
  const team = current.find(edition => edition.kind !== 'individual' && !readTeamEdition(state,edition.id)?.finish &&
    !readTeamEdition(state,edition.id)?.resolution);
  if (isWorldTrial(trial)) {
    const [personal]=pendingPlayerProjects(trial);
    if (personal) return {kind:personal.live?'live':'match',action:'watch',id:personal.project.id,
      label:personal.live?'继续观赛':'进入我的比赛'};
    const [teamEntry]=pendingPlayerTeams(trial);
    if (teamEntry) return {kind:'team',action:'team',id:teamEntry.edition.id,label:'进入团体赛'};
  }
  if (command.action?.kind === 'publish' && !isWorldTrial(trial)) return { kind:'publish', action:'week', label:'开启本周 · 发布榜单' };
  if (!state.development.activity) return { kind:'training', action:'nav', tab:'training', label:'安排本周训练' };
  if (isWorldTrial(trial)) {
    for (const edition of current) {
      const offer=teamOffer(trial,edition);
      if (offer) return offer;
    }
    const decisions=worldObligations(trial);
    if (decisions.some(({ edition,project })=>selectableProject(trial,edition,project))) {
      return { kind:'registration',action:'nav',tab:'events',label:'选择本周赛事' };
    }
    return { kind:'advance',action:'world-week',label:'完成本周并推进' };
  }
  for (const project of individual) {
    const phase = readIndividualProject(state,project.id)?.phase;
    if (terminal.includes(phase)) continue;
    const next = projectAction(state,project.id);
    if (next?.type === 'publish-draw') return { kind:'draw', action:'project', id:project.id, label:'发布签表' };
    if (next?.type === 'confirm-groups') return { kind:'group', action:'project', id:project.id, label:'确认小组排名' };
    if (next?.type === 'match') return { kind:'match', action:'watch', id:project.id, label:'进入比赛' };
    const apps = profile.applications[project.id];
    const action = entryActions(state,apps)[0];
    if (action && (action.entry.type !== 'apply' || eligibility(state,action.entry.application,context(trial)).status === 'eligible')) {
      return { kind:'registration', action:'register', id:project.id, label:'报名并确认签位' };
    }
    return { kind:'event', action:'nav', tab:'events', label:'查看赛事安排' };
  }
  if (team) return { kind:'team', action:'team', id:team.id, label:'查看阵容与对抗' };
  return { kind:'advance', action:'week', label:'结算训练并推进一周' };
}

export function entryStatus(trial, edition, project) {
  const week = trial.state.clock.absoluteWeek;
  const career = trial.state.development.career;
  const own = trial.state.registration.entries.filter(row => row.application.projectId === project.id &&
    entryMembers(career,row.application.entrant).some(id => managedIds(trial).includes(id)));
  const phase = readIndividualProject(trial.state,project.id)?.phase;
  const window = terminal.includes(phase) || ['published','executing'].includes(phase) ? '报名已结束' :
    week < edition.entryOpenWeek ? '未开放' : week > edition.entryCloseWeek ? '已截止' : '报名开放';
  return { entries:own, window };
}

export function careerNotices(trial) {
  const next = nextCareerAction(trial);
  const week = trial.state.clock.absoluteWeek;
  const result = [];
  if (['settlement','training','registration','live'].includes(next.kind)) {
    const settle = next.kind === 'settlement' ? weekAction(trial.state).action : null;
    result.push({ ...next, idKey:[week,next.kind,settle?.projectId ?? settle?.editionId ?? next.id].join(':'),
      label:next.kind === 'settlement' ? '赛事结束 · 赛果待确认' : next.label });
  }
  for (const edition of scheduleFor(trial)) {
    if (edition.entryCloseWeek !== week) continue;
    if (edition.kind !== 'individual') {
      if (next.id!==edition.id && isWorldTrial(trial)) {
        const offer=teamOffer(trial,edition);
        if (offer) result.push({...offer,idKey:week+':team:'+edition.id});
      }
      continue;
    }
    for (const project of edition.projects) {
      const { entries, window } = entryStatus(trial,edition,project);
      const allowed = registrationMenu(trial,edition,project).some(app =>
        entryMembers(trial.state.development.career,app.entrant).some(id => managedIds(trial).includes(id)) &&
        eligibility(trial.state,app,context(trial)).status === 'eligible');
      if (window !== '报名开放' || entries.some(entry => activeEntries.includes(entry.status)) || !allowed) continue;
      result.push({ idKey:week+':deadline:'+project.id, action:'nav', tab:'events', label:`${edition.name} · ${project.category} 本周报名截止` });
    }
  }
  return result;
}

export function roundLabel(result, stageKey, number) {
  const stage = result.stages.find(row => row.key === stageKey);
  if (!stage) return `第 ${number} 轮`;
  if (stage.kind === 'group') return '小组赛';
  if (stage.key.includes('qual')) return `资格赛第 ${number} 轮`;
  const round = stage.rounds.find(row => row.number === number);
  return ({1:'决赛',2:'半决赛',4:'八强',8:'十六强',16:'三十二强'})[round?.slots.length] ?? `第 ${number} 轮`;
}

export function projectPresentation(trial, projectId, athletes = managedIds(trial)) {
  const result = readIndividualResults(trial.state,projectId);
  const settlement = trial.state.rankings.settlements.find(row => row.id === projectId) ?? null;
  const matches = drawSlots(result);
  const paths = new Map((result?.paths ?? []).map(row => [row.participant.id,row]));
  const slotByKey = new Map(matches.map(slot => [slot.key,slot]));
  const name = id => paths.get(id)?.athletes.map(row => row.name).join(' / ') ?? '待确定';
  const mine = (result?.paths ?? []).filter(path => path.participant.athleteIds.some(id => athletes.includes(id))).map(path => {
    const last = path.encounters.at(-1);
    const round = last && roundLabel(result,last.stageKey,last.round);
    const final = last && slotByKey.get(last.slotKey);
    const eliminated = path.eliminated && last;
    const placement = path.disposition === 'champion' ? '冠军' :
      eliminated && final?.winner && final.key === result.stages.at(-1).terminal &&
        ['completed','retirement-in-match'].includes(final.outcome?.kind) ? '亚军' :
      eliminated ? `止步${round}` : last ? `已到${round}` : '暂无赛果';
    return { path, name:name(path.participant.id), placement,
      matches:path.encounters.map(encounter => ({ encounter, slot:slotByKey.get(encounter.slotKey),
        opponent:encounter.opponentId ? name(encounter.opponentId) : null, round:roundLabel(result,encounter.stageKey,encounter.round) })) };
  });
  return { result, settlement, matches, paths, mine, name };
}

export function athleteCareer(trial, row) {
  const id = row.athlete.id;
  const rankings = CATEGORIES.flatMap(category => {
    const current = readRanking(trial.state,category,{ athleteIds:[id],top:0 });
    const ids = new Set(current?.managed.map(entry => entry.entrantId) ?? []);
    if (category===(row.athlete.sex==='female'?'WS':'MS')) ids.add(id);
    for (const pair of trial.state.development.career.entities.pairs) {
      if (pair.category === category && pair.athleteIds.includes(id)) ids.add(pair.id);
    }
    return [...ids].flatMap(entrantId => {
      const record = readRankingCareer(trial.state,category,entrantId);
      return record?.current || record?.best ? [{ category, ...record }] : [];
    });
  });
  const historical=isWorldTrial(trial) ? trial.state.registration.editions : scheduleFor(trial);
  const ownDraws=new Set(trial.state.draws.filter(draw=>draw.plan.participants.some(person=>person.athleteIds.includes(id))).map(draw=>draw.plan.projectId));
  const appearances = historical.flatMap(edition => edition.projects.filter(project=>ownDraws.has(project.id)).flatMap(project => {
    const view = projectPresentation(trial,project.id,[id]);
    return view.mine.filter(path => path.matches.length).map(path => ({ ...path, edition,project,confirmed:Boolean(view.settlement) }));
  }));
  // A new season has a new calendar, but older team results still belong to the athlete.
  const teamAppearances = (trial.state.teamEditions ?? []).flatMap(edition => {
    const record = readTeamEdition(trial.state,edition.id);
    return Object.values(record?.ties ?? {}).flatMap(tie => tie.children.flatMap(child => {
      const side = tie.lineups.findIndex(lineup => lineup?.lineup[child.index]?.includes(id));
      if (side < 0 || !child.result?.outcome) return [];
      const other = tie.lineups[1-side].lineup[child.index];
      const { outcome, task } = child.result;
      return [{ edition, category:child.category, outcome,
        opponentIds:other, opponent:other.map(opponent => trial.state.development.career.entities.athletes.find(a => a.id === opponent)?.name).join(' / '),
        won:outcome.winnerParticipantId === task.participantIds[side] }];
    }));
  });
  const opponents = new Map(appearances.flatMap(row => row.matches.filter(match => match.slot.outcome?.playedScore && match.opponent)
    .map(match => [match.encounter.opponentId,match.opponent])));
  for (const match of teamAppearances) if (match.outcome.playedScore) opponents.set(match.opponentIds.toSorted().join('/'),match.opponent);
  const history = trial.state.development.development.receipts.flatMap(receipt => {
    const entry = receipt.effects.find(effect => effect.athleteId === id);
    return entry ? [{ week:receipt.absoluteWeek, ...entry }] : [];
  });
  const awards = trial.state.development.career.entities.awards.filter(award =>
    award.beneficiary.kind === 'athlete' && award.beneficiary.id === id);
  return { rankings, appearances, teamAppearances, opponents:[...opponents.values()], history, awards };
}

export function publicAthlete(trial,id) {
  const snapshot=trial.state.development;
  const athlete=snapshot.career.entities.athletes.find(row=>row.id===id);
  if (!athlete) return null;
  const tracked=snapshot.development.athletes.find(row=>row.athleteId===id);
  const retired=readRetirementArchive(trial.state,id)??undefined;
  return { athlete, retired, condition:tracked?.condition,health:tracked && readInjuryRestrictions(tracked.health),
    specialties:athlete.specialties ?? [],assigned:[],fixtureCategories:[],
    pairs:snapshot.career.entities.pairs.filter(row=>row.status==='active' && row.athleteIds.includes(id)).map(pair=>({ category:pair.category,
      partner:snapshot.career.entities.athletes.find(row=>row.id===pair.athleteIds.find(member=>member!==id))?.name })) };
}

export function teamName(trial,representative) {
  const entities=trial.state.development.career.entities;
  const group=representative?.kind==='club'?entities.clubs:entities.associations;
  return group.find(row=>row.id===representative?.id)?.name ?? '待定';
}

export function worldNews(trial) {
  const { state }=trial;
  const editions=new Map(state.registration.editions.map(row=>[row.id,row]));
  const teams=new Map((state.teamEditions??[]).map(row=>[row.id,row]));
  const settled=state.rankings.settlements.flatMap(row=>{
    if (row.kind==='team') {
      const edition=teams.get(row.editionId);
      const winner=row.titles.find(title=>title.title==='champion');
      if (!edition || !winner) return [];
      return [{week:edition.absoluteWeek,id:row.id,
        message:edition.name+' · '+teamName(trial,winner.representative)+'夺冠'}];
    }
    const edition=editions.get(row.editionId);
    if (!edition) return [];
    const result=state.draws.findLast(item=>item.plan.projectId===row.id);
    const champion=result?.finish?.champion;
    const names=result?.roster[champion]?.map(athlete=>athlete.name).join(' / ');
    return [{ week:edition.absoluteWeek,id:row.id, message:names ? `${edition.name} · ${result.plan.category} · ${names}夺冠` : `${edition.name} · 已确认，无有效冠军` }];
  });
  const changes=state.world?.population.map(row=>({ week:row.week,id:'population:'+row.week,
    message:`赛季名册已确认 · ${row.retired.length} 人退役，${row.admitted.length} 名新秀入册` })) ?? [];
  return [...settled,...changes].sort((a,b)=>b.week-a.week).slice(0,20);
}
