import { describeWeek } from '../core/time.js';
import { isPairCategory } from '../core/identity.js';
import { entryActions, eligibility, projectAction,teamAction,weekAction } from '../athletics-preview/play.js';
import { readIndividualProject,readIndividualResults,readTeamEdition,worldEntryHealth,worldHasOpponent } from '../tournament/individual.js';
import { controlledAthletes } from '../athletics-preview/club-program.js';
import { availableCash,estimatedTravel,lockedClubAthletes,rosterEntrants } from '../athletics-preview/operations.js';
import { latestAcuteInjury,medicalRestrictions } from '../training/medical-match.js';
import { conflictsWithWorldEntry,dueIndividualEditions,entrantApplication,FULL_WORLD_POLICY,scopedWorldContext,seasonSchedule,worldConfederation,worldEnabled } from './policy.js';
import { fieldLimit,fieldMinimum,rankedSeat,seasonTwo } from './competition-policy.js';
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

// At a week-batch boundary, a managed player's pending start decision
// supersedes the generic continuation button. Read only: no request is
// generated, no consent added, and no existing match state is touched.
export function boundaryMedicalReview(state,command) {
  const team=command?.type==='team'&&command.action.kind==='child';
  const start=team?command.action.action:command?.type==='match'?command.action:null;
  if(start?.kind!=='start')return null;
  const selection=team?{id:command.editionId,team:true,tieKey:command.action.tieKey,child:command.action.index}:
    {id:command.projectId,team:false,slotKey:command.slotKey};
  let members;
  if(team){
    const tie=readTeamEdition(state,selection.id).ties[selection.tieKey];
    members=tie.lineups.map(side=>side.lineup[selection.child]).flat();
  }else{
    const draw=readIndividualResults(state,selection.id);
    const slot=draw.stages.flatMap(stage=>stage.rounds.flatMap(round=>round.slots)).find(row=>row.key===selection.slotKey);
    members=slot.participantIds.flatMap(id=>draw.paths.find(row=>row.participant.id===id).participant.athleteIds);
  }
  const snapshot=state.development;
  const details=members.map(id=>{
    const tracked=snapshot.development.athletes.find(row=>row.athleteId===id);
    return medicalRestrictions(tracked.health,latestAcuteInjury(snapshot,id,state.clock.absoluteWeek),start.acknowledged.includes(id));
  });
  return !details.some(r=>r.match.status==='blocked')&&details.some(r=>r.match.status==='confirmation-required')?
    {selection,code:'confirmation-required',details}:null;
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
  if(context.circuit&&(record.edition.kind==='club-team'||seasonTwo(context.circuit))){
    const permissions=scoped.teamAuthorizations.filter(row=>row.editionId===editionId);
    // Both unfieldable sides must be witnessed before adjudicating. After a
    // reload the saved withdrawal is already excluded from this authorizer.
    const absent=permissions.find(row=>row.kind==='withdraw-team');
    if(absent)return {type:'team',editionId,action:{kind:'withdraw-team',teamId:absent.teamId}};
    const ruling=permissions.find(row=>row.kind==='rule-tie');
    if(ruling)return {type:'team',editionId,action:{kind:'rule-tie',tieKey:ruling.tieKey,reason:'withdrawal'}};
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
    if(!rankedSeat(context,state,edition,project,app.entrant.id))return [];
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
  if(trial.state.program?.operations && trial.profile.source.context.fullGame){
    return registrationWindow(trial,edition,project).choices.length ?
      {type:'world-field',projectId:project.id,includePlayer:true} : null;
  }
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

// Display a calendar stop, not an eligibility promise. Team fixtures do not
// substitute for a competition where the manager can enter this actual pair.
export function disciplineStop(trial,category) {
  const week=trial.state.clock.absoluteWeek;
  // A region-limited stop can sort ahead of the club's actual route.
  // Never direct an Asian manager to an ineligible Pan-American bracket,
  // or overlook a registration already confirmed for the managed squad.
  const home=seasonTwo(trial.state.world?.circuit)&&trial.descriptor?.profile?.association;
  const continent=home&&worldConfederation(home);
  const stops=schedule=>{
    const relevant=edition=>edition.kind==='individual'&&edition.absoluteWeek>=week&&
      edition.projects.some(project=>project.category===category);
    const first=schedule.find(relevant);
    if(!continent||first?.eligibility.representation!=='host-confederation')return first;
    const chosen=schedule.find(e=>e.absoluteWeek===week&&e.projects.some(p=>p.category===category&&
      trial.state.world.fields.some(f=>f.week===week&&f.includePlayer&&f.projectId===p.id)));
    return chosen??schedule.find(e=>relevant(e)&&(e.eligibility.representation!=='host-confederation'||e.venue.confederation===continent));
  };
  const edition=stops(scheduleFor(trial)) ?? (isWorldTrial(trial)&&stops(scheduleFor(trial,describeWeek(week).season+1)));
  if (!edition) return null;
  const project=edition.projects.find(project=>project.category===category);
  const {season,weekOfSeason}=describeWeek(edition.absoluteWeek);
  const current=week===edition.absoluteWeek;
  const caption=current?'本周':season===describeWeek(week).season?'第'+weekOfSeason+'周':'下季'+weekOfSeason+'周';
  return {edition,project,season,caption,current};
}

// One decision for event cards, pickers and the skip-week confirmation. Never
// offer a fake match for a lone entrant or ask to skip an unaffordable trip.
export function registrationWindow(trial,edition,project) {
  const {state,profile:{source:{context}}}=trial;
  const {category}=project;
  const no=(reason,action=null)=>({choices:[],reason,action});
  const open=state.program?.operations && context.worldPolicy===FULL_WORLD_POLICY &&
    edition.absoluteWeek===state.clock.absoluteWeek && edition.kind==='individual' &&
    !state.world.fields.some(row=>row.projectId===project.id);
  if(!open) return no('');
  if(!['ready','registration-next'].includes(state.program.phase))return no('先完成开局教学。');
  const slots=rosterEntrants(state,category);
  if(!slots.length) {
    const members=new Set(controlledAthletes(state,context));
    const men={MS:1,WS:0,MD:2,WD:0,XD:1}[category],women=(isPairCategory(category)?2:1)-men;
    const athletes=state.development.career.entities.athletes.filter(a=>a.status==='active'&&members.has(a.id));
    const missing=rows=>[['male',men,'男'],['female',women,'女']].flatMap(([sex,n,label])=>{
      const left=n-rows.filter(a=>a.sex===sex).length;
      return left>0?[left+' 名'+label+'球员']:[];
    });
    const need=missing(athletes);
    if(need.length)return no('还差 '+need.join('、')+'。','recruitment');
    const locked=lockedClubAthletes(state);
    if(missing(athletes.filter(a=>!locked.has(a.id))).length)return no('球员已锁定。请在报名前排好兼项阵容。');
    return no(isPairCategory(category)?'先选两人搭档，再回到本站报名。':'先选一名出场球员。','roster');
  }
  const apps=registrationMenu(trial,edition,project);
  if(!apps.length)return no('同馆每人每周最多两项，不可跨馆或与团体赛冲突。','roster');
  const choices=worldEntryChoices(trial,edition,project,{review:true});
  if(!choices.length){
    const blockers=new Set(apps.flatMap(app=>eligibility(state,app,context).blockers??[]));
    if(apps.every(app=>!rankedSeat(context,state,edition,project,app.entrant.id)))return no(
      '本站取世界榜前 '+fieldLimit(project)+' 席。参加系列赛、挑战赛或低级别巡回站争取积分。');
    if(blockers.has('qualification-evidence-required')){
      if(!seasonTwo(context.circuit))return no('尚未取得本站资格。');
      return no(edition.eligibility.qualificationKind==='tour-finals'?'本站按第 48 周巡回榜取前八席，参加超级系列赛累积巡回积分。':
        edition.eligibility.qualificationKind==='olympic'?'第 31 周锁定奥运资格榜。须实战两站，受协会名额限制。可在羽坛查阅。':'本站取第 41 周世界榜前八席。');
    }
    if(blockers.has('outside-host-association')||blockers.has('outside-host-confederation'))return no('本站限主办协会或所属大洲参赛。');
    if(blockers.has('injury-blocked')||worldEntryAcuteBlock(trial,edition,project))return no('当前伤情无法参赛。');
    return no('暂无符合本站资格的阵容。','roster');
  }
  const funded=choices.filter(row=>row.cost<=availableCash(state.program));
  if(!funded.length)return no('可用资金不足，需预留至少 '+Math.min(...choices.map(row=>row.cost)).toLocaleString('zh-CN')+' TST。','club');
  if(!worldHasOpponent(state,context,edition,project))return no(fieldMinimum(project)>2?'小组赛需至少四组，当前人数不足，不会预扣费用。':'本站暂无符合资格的对手，不会预扣费用。');
  return {choices:funded,reason:'',action:null};
}

// Ordinary singles stay opt-in. An earned Olympic invitation must never be
// silently declined when the manager advances a week, even in singles.
export function openDoubles(trial,{includeCallUps=false}={}) {
  const {state,profile:{source:{context}}}=trial;
  if(!state.program?.operations||context.worldPolicy!==FULL_WORLD_POLICY)return [];
  return dueIndividualEditions(state,context).flatMap(edition=>edition.projects.flatMap(project=>{
    if(!isPairCategory(project.category)&&!(includeCallUps&&edition.level==='olympics'&&
      edition.eligibility.representation==='national-selection'))return [];
    const {choices}=registrationWindow(trial,edition,project);
    return choices.length?[{edition,project,choices}]:[];
  }));
}
