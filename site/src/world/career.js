import { describeWeek } from '../core/time.js';
import { isPairCategory } from '../core/identity.js';
import { entryActions, eligibility, projectAction, weekAction } from '../athletics-preview/play.js';
import { readIndividualProject } from '../tournament/individual.js';
import { controlledAthletes } from '../athletics-preview/club-program.js';
import { estimatedTravel,lockedClubAthletes,rosterEntrants } from '../athletics-preview/operations.js';
import { dueWorldEditions, entrantApplication, seasonSchedule, worldEnabled } from './policy.js';

export function isWorldTrial(trial) {
  return worldEnabled(trial.profile.source.context);
}

export function worldSchedule(state,context,selectedSeason=describeWeek(state.clock.absoluteWeek).season) {
  return seasonSchedule(context,selectedSeason);
}

export function scheduleFor(trial, season) {
  return isWorldTrial(trial) ? worldSchedule(trial.state,trial.profile.source.context,season) : trial.profile.schedule;
}

export function registrationMenu(trial,edition,project) {
  if (!isWorldTrial(trial)) return trial.profile.applications[project.id] ?? [];
  const { state,profile }=trial;
  const { career }=state.development;
  const managed=new Set(controlledAthletes(state,profile.source.context));
  if (state.world.fields.some(row=>row.projectId===project.id)) return [];
  if (state.program?.operations) {
    const entrants=rosterEntrants(state,project.category);
    const locked=lockedClubAthletes(state);
    return entrants.flatMap(entrant=>{
      const pair=entrant.kind==='pair' && career.entities.pairs.find(row=>row.id===entrant.id && row.status==='active');
      const ids=entrant.kind==='pair' ? pair?.athleteIds : [entrant.id];
      return ids?.every(id=>managed.has(id) && !locked.has(id)) ? [entrantApplication(career,edition,project,entrant,ids)] : [];
    });
  }
  if (isPairCategory(project.category)) {
    return career.entities.pairs.filter(row=>row.status==='active' && row.category===project.category &&
      row.athleteIds.every(id=>managed.has(id))).map(row=>entrantApplication(career,edition,project,{kind:'pair',id:row.id},row.athleteIds));
  }
  const sex=project.category==='WS'?'female':'male';
  return career.entities.athletes.filter(row=>row.status==='active' && row.sex===sex && managed.has(row.id))
    .map(row=>entrantApplication(career,edition,project,{kind:'athlete',id:row.id},[row.id]));
}

export function nextWorldCommand(state, context) {
  const ordinary=weekAction(state);
  if (ordinary.type!=='advance-week') return ordinary;
  const closed=new Set(state.rankings.settlements.map(row=>row.id));
  const selected=new Set(state.world.fields.map(row=>row.projectId));
  for (const edition of dueWorldEditions(state,context)) for (const project of edition.projects) {
    if (closed.has(project.id)) continue;
    if (!selected.has(project.id)) return { type:'world-field',projectId:project.id,includePlayer:false };
    const next=projectAction(state,project.id,{ resolve:true,managedAthleteIds:controlledAthletes(state,context) });
    if (!next) throw new RangeError('未完成项目缺少可信后续操作 · '+project.id);
    return next;
  }
  return ordinary;
}

export function worldEntryChoices(trial,edition,project) {
  const {state,profile}=trial;
  const {career}=state.development;
  return registrationMenu(trial,edition,project).filter(app=>eligibility(state,app,profile.source.context).status==='eligible')
    .map(app=>{
      const ids=app.entrant.kind==='athlete' ? [app.entrant.id] : career.entities.pairs.find(row=>row.id===app.entrant.id).athleteIds;
      return {id:app.entrant.id,name:ids.map(id=>career.entities.athletes.find(row=>row.id===id)?.name).join('／'),
        cost:estimatedTravel(state,edition,ids)};
    });
}

export function selectableProject(trial,edition,project) {
  const apps=registrationMenu(trial,edition,project);
  if (!isWorldTrial(trial)) return entryActions(trial.state,apps)[0] ?? null;
  const allowed=apps.some(app=>eligibility(trial.state,app,trial.profile.source.context).status==='eligible');
  return allowed ? { type:'world-field',projectId:project.id,includePlayer:true } : null;
}

export function worldObligations(trial) {
  const { state,profile }=trial;
  const settled=new Set(state.rankings.settlements.map(row=>row.id));
  return dueWorldEditions(state,profile.source.context).flatMap(edition=>edition.projects.filter(project=>!settled.has(project.id))
    .map(project=>({ edition,project,phase:readIndividualProject(state,project.id)?.phase ?? 'unpublished' })));
}
