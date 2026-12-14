import { describeWeek } from '../core/time.js';
import { isPairCategory } from '../core/identity.js';
import { entryActions, eligibility, projectAction,teamAction,weekAction } from '../athletics-preview/play.js';
import { readIndividualProject,readIndividualResults,readTeamEdition,worldEntryHealth } from '../tournament/individual.js';
import { controlledAthletes } from '../athletics-preview/club-program.js';
import { availableCash,estimatedTravel,rosterEntrants } from '../athletics-preview/operations.js';
import { latestAcuteInjury,medicalRestrictions } from '../training/medical-match.js';
import { conflictsWithWorldEntry,dueIndividualEditions,entrantApplication,FULL_WORLD_POLICY,scopedWorldContext,seasonSchedule,worldEnabled } from './policy.js';
import { playerTeamEligibility } from './teams.js';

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
    return entrants.flatMap(entrant=>{
      const pair=entrant.kind==='pair' && career.entities.pairs.find(row=>row.id===entrant.id && row.status==='active');
      const ids=entrant.kind==='pair' ? pair?.athleteIds : [entrant.id];
      return ids?.every(id=>managed.has(id))&&!conflictsWithWorldEntry(state,profile.source.context,edition,project,ids)
        ? [entrantApplication(career,edition,project,entrant,ids)] : [];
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
  for (const edition of dueIndividualEditions(state,context)) for (const project of edition.projects) {
    if (closed.has(project.id)) continue;
    if (!selected.has(project.id)) return { type:'world-field',projectId:project.id,includePlayer:false };
    const next=projectAction(state,project.id,{ resolve:true,managedAthleteIds:controlledAthletes(state,context) });
    if (!next) throw new RangeError('未完成项目缺少可信后续操作 · '+project.id);
    return context.worldPolicy===FULL_WORLD_POLICY?worldMatchStart(state,context,next):next;
  }
  for(const edition of state.teamEditions??[]){
    if(edition.absoluteWeek!==state.clock.absoluteWeek||closed.has(edition.id))continue;
    const next=worldTeamAction(state,edition.id,context,{managedAthleteIds:controlledAthletes(state,context)});
    if(next)return next;
  }
  return ordinary;
}

export function worldMatchStart(state,context,action) {
  if (context.worldPolicy!==FULL_WORLD_POLICY || action?.type!=='match' || action.action.kind!=='start') return action;
  const draw=readIndividualResults(state,action.projectId);
  const slot=draw.stages.flatMap(stage=>stage.rounds.flatMap(round=>round.slots)).find(row=>row.key===action.slotKey);
  const sides=slot.participantIds.map(id=>draw.paths.find(row=>row.participant.id===id).participant.athleteIds);
  const checked=worldMedicalStart(state,context,action.action,sides);
  // A confirmed withdrawal can leave a two-sided slot ready. Use only this
  // draw's participant IDs: a partner can still play in a different project.
  const current=state.draws.findLast(row=>row.plan.id===draw.id);
  if (slot.status==='ready' && action.drawId===draw.id && current.unavailable.length && checked.ruling?.kind!=='cancelled') {
    const absent=slot.participantIds.map(id=>current.unavailable.includes(id));
    const mixed=absent.some(Boolean) && checked.ruling?.kind==='withdrawal-before-start' &&
      checked.ruling.reason==='medical-ineligible' && !absent[checked.ruling.side];
    if (absent.every(Boolean) || mixed) return {...action,action:{kind:'ruling',ruling:{
      kind:'cancelled',reason:'no-eligible-entrants',officialId:'draw-availability-v1',side:null}}};
    if (absent.some(Boolean) && checked.kind==='start') return {...action,action:{kind:'ruling',ruling:{
      kind:'withdrawal-before-start',reason:'withdrawn',officialId:'draw-availability-v1',side:absent.indexOf(true)}}};
  }
  return {...action,action:checked};
}

function worldMedicalStart(state,context,start,sides) {
  const snapshot=state.development;
  const managed=new Set(controlledAthletes(state,context));
  const restrictions=sides.map(ids=>ids.map(id=>{
    const health=snapshot.development.athletes.find(row=>row.athleteId===id)?.health;
    return {id,status:medicalRestrictions(health,latestAcuteInjury(snapshot,id,state.clock.absoluteWeek),false).match.status};
  }));
  const blocked=restrictions.map(side=>side.some(row=>row.status==='blocked'));
  if (blocked.some(Boolean)) return {kind:'ruling',ruling:blocked.every(Boolean)?
    {kind:'cancelled',reason:'no-eligible-entrants',officialId:'medical-check-v1',side:null}:
    {kind:'withdrawal-before-start',reason:'medical-ineligible',officialId:'medical-check-v1',side:blocked.indexOf(true)}};
  const acknowledgements=restrictions.flat().filter(row=>row.status==='confirmation-required'&&!managed.has(row.id)).map(row=>row.id);
  return acknowledgements.length?{...start,acknowledged:[...new Set([...start.acknowledged,...acknowledgements])]}:start;
}

export function worldTeamEntry(trial,edition) {
  const {state,profile}=trial;
  if (profile.source.context.worldPolicy!==FULL_WORLD_POLICY) return null;
  const entry=playerTeamEligibility(state,profile.source.context,edition);
  if (!entry) return null;
  const travelCost=entry.canEnter && entry.kind==='club-team'?estimatedTravel(state,edition,entry.lineup.flat()):0;
  if (travelCost>0 && travelCost>availableCash(state.program)) {
    return {...entry,canEnter:false,reason:'可用资金不足以预留参赛费用',travelCost};
  }
  return {...entry,travelCost};
}

export function pendingPlayerTeams(trial) {
  return (trial.state.teamEditions??[]).flatMap(edition=>{
    const entered=worldTeamEntry(trial,edition);
    const result=readTeamEdition(trial.state,edition.id);
    return entered?.entered&&!result?.finish&&!result?.resolution?[{edition,entrant:entered}]:[];
  });
}

export function worldTeamAction(state,editionId,context,options) {
  if(context.worldPolicy!==FULL_WORLD_POLICY)return teamAction(state,editionId,context,options);
  const scoped=scopedWorldContext(state,context);
  const record=readTeamEdition(state,editionId);
  if(!record||record.finish||record.resolution)return null;
  if(record.phase==='unpublished'){
    const noField=scoped.teamAuthorizations.find(row=>row.editionId===editionId&&row.kind==='resolve-edition');
    if(noField)return {type:'team',editionId,action:{kind:'resolve-edition',resolution:noField.resolution,reason:noField.reason}};
  }
  const command=teamAction(state,editionId,scoped,options);
  const action=command?.action;
  if(action?.kind!=='child'||action.action.kind!=='start')return command;
  const sides=record.ties[action.tieKey].lineups.map(row=>row.lineup[action.index]);
  return {...command,action:{...action,action:worldMedicalStart(state,context,action.action,sides)}};
}

export function worldEntryChoices(trial,edition,project,{review=false}={}) {
  const {state,profile}=trial;
  const {career}=state.development,context=profile.source.context;
  const interactive=review&&state.program?.operations&&context.worldPolicy===FULL_WORLD_POLICY;
  return registrationMenu(trial,edition,project).flatMap(app=>{
    const gate=interactive ? worldEntryHealth(state,app,context) : eligibility(state,app,context);
    if(gate.status!=='eligible'&&!gate.injuryReview)return [];
    const ids=app.entrant.kind==='athlete' ? [app.entrant.id] : career.entities.pairs.find(row=>row.id===app.entrant.id).athleteIds;
    return [{id:app.entrant.id,name:ids.map(id=>career.entities.athletes.find(row=>row.id===id)?.name).join('／'),
      cost:estimatedTravel(state,edition,ids),...(gate.injuryReview?{injuryReview:gate.injuryReview}:{})}];
  });
}

// An earlier project can create a real same-week medical restriction while
// this project is still unpublished. A missing menu alone proves nothing.
export function worldEntryAcuteBlock(trial,edition,project) {
  const {state,profile}=trial,context=profile.source.context,week=state.clock.absoluteWeek;
  if(context.worldPolicy!==FULL_WORLD_POLICY||context.authority!=='tournament-official'||!state.program?.operations||
    edition.absoluteWeek!==week||state.rankings.publications.at(-1)?.week!==week||
    !(project.stages[0]?.capacity>0)||readIndividualProject(state,project.id)?.phase!=='unpublished'||
    state.registration.entries.some(row=>row.application.projectId===project.id))return false;
  const apps=registrationMenu(trial,edition,project);
  return apps.length>0&&apps.every(app=>{
    const gate=eligibility(state,app,context);
    if(gate.status!=='eligible'||estimatedTravel(state,edition,gate.athleteIds)>availableCash(state.program))return false;
    return gate.athleteIds.some(id=>{
      const acute=latestAcuteInjury(state.development,id,week);
      const row=acute&&state.development.development.athletes.find(r=>r.athleteId===id);
      return row&&medicalRestrictions(row.health,acute,false).match.status==='blocked';
    })&&worldEntryHealth(state,app,context).status==='ineligible';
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
  return dueIndividualEditions(state,profile.source.context).flatMap(edition=>edition.projects.filter(project=>!settled.has(project.id))
    .map(project=>({ edition,project,phase:readIndividualProject(state,project.id)?.phase ?? 'unpublished' })));
}
