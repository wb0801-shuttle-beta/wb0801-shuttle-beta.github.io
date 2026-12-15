import { isCareerId, isToken } from '../core/identity.js';
import { commandKey, matchTaskId, exact, isRecord } from '../core/transaction-data.js';
import { checkTransactionRevision, validTransactionEnvelope } from '../core/transaction-revision.js';
import { deriveTaskStream } from '../core/random.js';
import { isClock, proposeCommit } from '../core/time.js';
import { openDevelopmentWeek, closeCurrentDevelopment, transitionDevelopmentPopulation, validateDevelopmentSnapshot } from '../training/development-week.js';
import { createIndividualDraw } from './draw.js';
import { confirmGroupTable, scoreDifferences } from './groups.js';
import { confirmDrawProgress, projectDraw } from './individual-results.js';
import { applyDrawMatch, reserveDrawMatchIds } from './match-execution.js';
import { acceptRegistration, inspectEligibility, proposeRegistration, REGISTRATION_VERSION } from './registration.js';
import { applyTeamCommand, cleanTeamCommand, openTeamWeek, teamCompetition, validateTeamEdition } from './teams.js';
import { applyRankingCommand, cleanRankingCommand, createRankingAuthority, createRankingState, rankingDrawEvidence, rankingWeekGate } from './ranking.js';
import { normalizeTrainingPlan } from '../training/conditioning.js';
import { aiTraining,dueIndividualEditions,dueWorldEditions,FULL_WORLD_POLICY,populationAtSeasonBoundary,
  scopedWorldContext,worldCandidates,worldEnabled } from '../world/policy.js';
import { admissionStages,fieldMinimum,seasonTwo } from '../world/competition-policy.js';
import { playerTeamEligibility } from '../world/teams.js';
import { latestAcuteInjury,medicalRestrictions } from '../training/medical-match.js';
import { applyProgramCommand,cleanProgramCommand,clubWeekClose,controlledAthletes,permitsWorldCommand } from '../athletics-preview/club-program.js';
import { cleanRecruitmentCommand } from '../athletics-preview/recruitment.js';
import { applyClubCommand,cleanClubCommand,endClubTerms,settleClubAction } from '../athletics-preview/operations.js';
import { cleanRewardsCommand, enableRewards, settleRewards } from '../athletics-preview/rewards.js';
import { applyLegacyCommand, cleanLegacyCommand } from '../athletics-preview/legacy.js';
import { managementEnded, managementTraining } from '../athletics-preview/management.js';
export { readTeamEdition } from './teams.js';

export const INDIVIDUAL_VERSION = 'm52a-individual-v2';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const reject = (code, details) => ({ status: 'rejected', code, ...(details === undefined ? {} : { details }) });
const key = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,383}$/i.test(value);
const active = s => s === 'live' || s === 'suspended';
const activeEntry = row => ['pending', 'waitlisted', 'accepted', 'locked'].includes(row.status);
const matchFields = {
  start: [['acknowledged'], ['arrangements']], advance: [[], ['stop']],
  tactic: [['side', 'template', 'expectedSeq'], []], ruling: [['ruling'], []],
};

export function createIndividualLedger(registration, development,
  { teamEditions = [], rankings = false, historyThroughWeek = 0, rankingScope = 'sandbox' } = {}) {
  validateDevelopmentSnapshot(development);
  const { career } = development;
  const worldId = career.settlement.seedContext.worldSnapshotId;
  if (registration?.version !== REGISTRATION_VERSION || registration.careerId !== career.careerId ||
      registration.worldId !== worldId || !isCareerId(career.careerId) || !isToken(registration.revision) || !isClock(career.clock)) {
    throw new TypeError('individual tournament requires an admitted M5 registration head and M4 development snapshot');
  }
  if (registration.entries.some(row => row.status === 'locked' && row.absoluteWeek < career.clock.absoluteWeek &&
      registration.editions.some(edition => edition.id === row.editionId && edition.kind === 'individual'))) {
    throw new RangeError('unresolved locked project predates the tournament ledger');
  }
  if (!Array.isArray(teamEditions) || new Set(teamEditions.map(row => row.id)).size !== teamEditions.length ||
      teamEditions.some(row => row.absoluteWeek < career.clock.absoluteWeek)) throw new RangeError('invalid team schedule');
  teamEditions.forEach(validateTeamEdition);
  return { version: INDIVIDUAL_VERSION, careerId: career.careerId, worldId, revision: registration.revision,
    clock: { ...career.clock }, registration: structuredClone(registration), development: structuredClone(development),
    draws: [], withdrawals: [], projectResolutions: [], editionCancellations: [], receipts: [],
    ...(teamEditions.length ? { teamEditions: structuredClone(teamEditions), teamCompetitions: [] } : {}),
    ...(rankings ? { rankings: createRankingState(historyThroughWeek, rankingScope) } : {}) };
}

const latestDraw = (state, projectId) => state.draws.findLast(row => row.plan.projectId === projectId);
const allSlots = plan => plan.stages.flatMap(stage => stage.rounds.flatMap(round => round.slots));
const projectResolution = (state, projectId) => state.projectResolutions.find(row => row.projectId === projectId);

function editionFor(state, projectId) {
  const edition = state.registration.editions.find(row => row.projects.some(project => project.id === projectId));
  const project = edition?.projects.find(row => row.id === projectId);
  return edition?.kind === 'individual' ? { edition, project } : null;
}

// The extra shape is opt-in. Legacy world fields (including AI-only and
// the original implicit-entrant form) retain their exact command bytes.
function validEntryReview(value) {
  const percent=n=>Number.isFinite(n)&&n>=0&&n<=100;
  return exact(value,['revision','week','projectId','entrantId','injuries'])&&isToken(value.revision)&&
    Number.isSafeInteger(value.week)&&value.week>0&&key(value.projectId)&&key(value.entrantId)&&
    Array.isArray(value.injuries)&&[1,2].includes(value.injuries.length)&&
    Array.from(value.injuries).every((row,i)=>exact(row,['athleteId','injuryId','healthReceipt','changedWeek',
      'stage','severity','region','progress','returnReadiness'])&&key(row.athleteId)&&key(row.injuryId)&&
      isToken(row.healthReceipt)&&Number.isSafeInteger(row.changedWeek)&&row.changedWeek>0&&
      key(row.stage)&&key(row.severity)&&key(row.region)&&percent(row.progress)&&percent(row.returnReadiness)&&
      (!i||value.injuries[i-1].athleteId<row.athleteId));
}

function cleanCommand(command) {
  if (!isRecord(command)) return null;
  const { type, projectId } = command;
  if (typeof type==='string' && type.startsWith('m7-')) return cleanProgramCommand(command);
  if (type==='club-withdraw') return exact(command,['type','projectId','participantId']) && key(projectId) && key(command.participantId) ? command : null;
  if (typeof type==='string' && type.startsWith('club-')) return cleanClubCommand(command);
  if (typeof type==='string' && type.startsWith('r-')) return cleanRecruitmentCommand(command);
  if (type==='reward-enable') return cleanRewardsCommand(command);
  if (type==='legacy-retire'||type==='legacy-join') return cleanLegacyCommand(command);
  if (type==='world-team-enter') return exact(command,['type','editionId'])&&key(command.editionId)?command:null;
  if (type === 'team') return cleanTeamCommand(command, validMatchAction);
  if (type === 'ranking') return cleanRankingCommand(command);
  if (type === 'ranked-registration') return exact(command, ['type', 'entry']) &&
    ['apply', 'amend', 'select', 'lock', 'withdraw'].includes(command.entry?.type) ? structuredClone(command) : null;
  if (type === 'advance-week') return exact(command, ['type']) ? { type } : null;
  if(type==='world-field'&&exact(command,['type','projectId','includePlayer','entrantId','injuryReview'])&&
      command.includePlayer===true&&key(projectId)&&key(command.entrantId)&&validEntryReview(command.injuryReview))
    return structuredClone(command);
  if (type === 'world-field' && (exact(command,['type','projectId','includePlayer']) ||
      exact(command,['type','projectId','includePlayer','entrantId']) && command.includePlayer===true && key(command.entrantId)) &&
      key(projectId) && typeof command.includePlayer==='boolean') return command;
  if (type === 'training-plan' && exact(command, ['type', 'athleteId', 'plan']) && key(command.athleteId)) {
    try { return { type, athleteId: command.athleteId, plan: normalizeTrainingPlan(command.plan) }; }
    catch { return null; }
  }
  if (type === 'team-training' && exact(command, ['type', 'plans']) && Array.isArray(command.plans) && command.plans.length &&
      command.plans.every(row => exact(row, ['athleteId', 'plan']) && key(row.athleteId)) &&
      new Set(command.plans.map(row => row.athleteId)).size === command.plans.length) {
    try {
      const plans = command.plans.map(row => ({ athleteId:row.athleteId, plan:normalizeTrainingPlan(row.plan) }));
      plans.sort((a,b) => a.athleteId < b.athleteId ? -1 : a.athleteId > b.athleteId ? 1 : 0);
      return { type, plans };
    } catch { return null; }
  }
  if (type === 'cancel-edition' && exact(command, ['type', 'editionId', 'reason']) && key(command.editionId) &&
      ['event-cancelled', 'venue-closed'].includes(command.reason)) return { type, editionId: command.editionId, reason: command.reason };
  if (!key(projectId)) return null;
  if (['publish-draw', 'confirm-groups'].includes(type) && exact(command, ['type', 'projectId'])) return { type, projectId };
  if (type === 'resolve-project' && exact(command, ['type', 'projectId', 'resolution', 'reason']) &&
      (command.resolution === 'cancelled' && command.reason === 'official-cancellation' ||
       command.resolution === 'skipped' && ['no-entrants', 'insufficient-entrants'].includes(command.reason))) {
    return { type, projectId, resolution: command.resolution, reason: command.reason };
  }
  if (type === 'redraw' && exact(command, ['type', 'projectId', 'reason', 'oldDrawId', 'reserveEntryId', 'withdrawnParticipantId']) &&
      key(command.oldDrawId) && ['authorized-correction', 'authorized-substitution'].includes(command.reason) &&
      (command.reason === 'authorized-correction' ? command.reserveEntryId === null && command.withdrawnParticipantId === null :
        key(command.reserveEntryId) && key(command.withdrawnParticipantId))) {
    const { reason, oldDrawId, reserveEntryId, withdrawnParticipantId } = command;
    return { type, projectId, reason, oldDrawId, reserveEntryId, withdrawnParticipantId };
  }
  if (type === 'withdraw' && exact(command, ['type', 'projectId', 'participantId']) && key(command.participantId)) {
    return { type, projectId, participantId: command.participantId };
  }
  if (type !== 'match' || !exact(command, ['type', 'projectId', 'drawId', 'slotKey', 'action']) ||
      !key(command.drawId) || !key(command.slotKey) || !validMatchAction(command.action)) return null;
  return { type, projectId, drawId: command.drawId, slotKey: command.slotKey, action: structuredClone(command.action) };
}

function validMatchAction(action) {
  if (!isRecord(action)) return false;
  const fields = Object.hasOwn(matchFields, action.kind) && matchFields[action.kind];
  return fields && fields[0].every(field => Object.hasOwn(action, field)) &&
    Object.keys(action).every(field => field === 'kind' || fields.flat().includes(field));
}

// Use a membership test for the common, fresh-controller case only. On any
// possible retry look up the actual stored command, including its current
// payload. No command, proof or result is derived from this index.
const heads=new WeakMap(),sealed=new WeakSet();
function appendReceipt(rows,receipt){
  const previous=heads.get(rows);
  const index=previous??{tokens:new Set(),parents:new Set()};
  function insert(row){
    if(!sealed.has(row)){
      // A frozen imported shell can have cold fields (especially proof).
      // Index only its three concrete identity columns; never expand proof.
      if(!Object.isFrozen(row)||!['transactionId','revision','parentRevision'].every(
        key=>typeof Object.getOwnPropertyDescriptor(row,key)?.value==='string'))row=Object.freeze({...row});
      sealed.add(row);
    }
    index.tokens.add(row.transactionId);
    index.tokens.add(row.revision);
    index.parents.add(row.parentRevision);
    return row;
  }
  const next=previous?[...rows]:rows.map(insert);
  // Move, do not alias, the index: retries on older heads must not see any
  // child receipts. Unindexed and branched heads use the original scan.
  if(previous)heads.delete(rows);
  next.push(insert(receipt));
  heads.set(next,index);
  return Object.freeze(next);
}

function previousReceipt(state, request) {
  const index=heads.get(state.receipts);
  const known = (!index||index.tokens.has(request.transactionId))&&
    state.receipts.find(receipt => receipt.transactionId === request.transactionId);
  if (known) return known.parentRevision === request.parentRevision && known.revision === request.revision && same(known.command, request.command)
    ? { status: 'already-processed', revision: known.revision } : reject('transaction-conflict');
  if(index&&!index.parents.has(request.parentRevision))return null;
  const semantic = state.receipts.find(receipt => receipt.parentRevision === request.parentRevision && same(receipt.command, request.command));
  return semantic ? { status: 'already-processed', revision: semantic.revision } : null;
}

function authorization(context, field, check) {
  const rows = (context[field] ?? []).filter(row => check(row) && key(row.sourceId));
  return rows.length === 1 ? rows[0] : null;
}

// One short-lived membership check per draw update. Old, still-locked
// entries only contribute a scalar status. Exact duplicate/malformed
// inputs retain the original first-participant resolution on a hit.
function withdrawalIds(registration){
  const ids=new Set();
  for(const entry of registration.entries)if(entry.status==='withdrawn')ids.add(entry.participant?.id);
  return ids;
}
function withdrawn(state, target, participantId, ids) {
  const registered = (!ids||ids.has(participantId))&&state.registration.entries.find(entry => entry.participant?.id === participantId);
  return registered?.status === 'withdrawn' || state.withdrawals.some(row => row.editionId === target.editionId &&
    (row.participantId === participantId || row.scope === 'edition' && target.participants.find(person => person.id === participantId)
      ?.athleteIds.some(id => row.athleteIds.includes(id))));
}

function registrationContext(state, context) {
  return { ...context, career: state.development.career, ...(state.rankings ? {
    rankingAuthority: createRankingAuthority(state, context),
    health: Object.fromEntries(state.development.development.athletes.map(row => [row.athleteId, row.health])),
  } : {}) };
}

export function inspectRankedRegistration(state, entry, context) {
  return inspectEligibility(state.registration, entry, registrationContext(state, scopedWorldContext(state,context)));
}

// Only a current, controlled entry may request this review. Re-derive the
// complete requirement from admitted medical receipts, never from the UI.
// Same-week match rulings have not yet been carried into the weekly ledger.
function inspectEntryHealth(state,app,trusted) {
  const week=state.clock.absoluteWeek;
  const snapshot=state.development;
  const health={...trusted.health};
  const current={...trusted,health};
  let gate=inspectEligibility(state.registration,app,trusted);
  const acuteSources=new Map();
  for(const id of gate.athleteIds??[]) {
    const episode=latestAcuteInjury(snapshot,id,week);
    if(!episode)continue;
    const ruling=Object.values(snapshot.loads).flatMap(load=>load.rulings??[])
      .find(r=>r.reviews.some(row=>row.athleteId===id&&row.episode===episode));
    const source=ruling&&snapshot.career.settlement.receipts.findLast(r=>
      r.command.type==='rule-match'&&commandKey(state.careerId,r.command)===ruling.key);
    if(!source||!health[id])return {status:'ineligible'};
    acuteSources.set(id,source.transactionId);
    health[id]={...health[id],active:episode,returning:null,lastAppliedWeek:episode.occurredWeek};
  }
  if(acuteSources.size)gate=inspectEligibility(state.registration,app,current);
  if(gate.status!=='needs-confirmation')return {status:gate.status};
  const injuries=[];
  for(const athleteId of [...gate.needsConfirmation].sort()) {
    const row=health[athleteId],episode=row.active??row.history.at(-1);
    const healthReceipt=acuteSources.get(athleteId)??snapshot.development.receipts
      .findLast(r=>r.effects.some(effect=>effect.athleteId===athleteId))?.transactionId;
    if(!episode||!healthReceipt)return {status:'ineligible'};
    const {stage,severity,region,progress,returnReadiness}=medicalRestrictions(row,null,false);
    injuries.push({athleteId,injuryId:episode.id,healthReceipt,changedWeek:episode.lastChangedWeek,
      stage,severity,region,progress,returnReadiness});
  }
  const injuryReview={revision:state.revision,week,projectId:app.projectId,entrantId:app.entrant.id,injuries};
  const application={...app,injuryAcknowledgements:injuries.map(row=>row.athleteId)};
  if(!validEntryReview(injuryReview)||inspectEligibility(state.registration,application,current).status!=='eligible')
    return {status:'ineligible'};
  return {status:gate.status,injuryReview,application,current};
}

export function worldEntryHealth(state,app,context) {
  const trusted=registrationContext(state,scopedWorldContext(state,context));
  const {status,injuryReview}=inspectEntryHealth(state,{...app,injuryAcknowledgements:[]},trusted);
  return {status,injuryReview};
}

function registrationUpdate(state, registration, request, role, command, context, reviewed) {
  const seed = state.development.career.settlement.seedContext;
  const tag = `m52a:${request.transactionId}:${role}`;
  const envelope = { careerId: state.careerId, transactionId: deriveTaskStream(seed, 'world', tag + ':tx').state,
    revision: deriveTaskStream(seed, 'world', tag + ':rev').state, parentRevision: registration.revision, command };
  const trusted = reviewed ?? registrationContext(state, context);
  const candidate = proposeRegistration(registration, envelope, trusted);
  return candidate.status === 'candidate' ? acceptRegistration(registration, candidate.proposal, trusted) : candidate;
}

function rankedRegistration(state, request, context) {
  const { entry } = request.command;
  if (!state.rankings) return reject('ranking-disabled');
  if (worldEnabled(context)) return reject('world-field-required');
  const previous = state.registration.entries.find(row => row.id === entry.entryId);
  if (entry.type === 'withdraw' && previous?.status === 'locked') return reject('locked-withdrawal-requires-tournament-command');
  const updated = registrationUpdate(state, state.registration, request, 'ranked-entry', entry, context);
  if (updated.status !== 'accepted') return reject(updated.code ?? updated.status, updated.eligibility);
  return { patch: { registration: updated.state }, proof: updated.state.receipts.at(-1) };
}

function registerWorldTeam(state,request,context,at) {
  if (context.worldPolicy!==FULL_WORLD_POLICY) return reject('world-team-not-available');
  const edition=state.teamEditions?.find(row=>row.id===request.command.editionId);
  const team=playerTeamEligibility(state,context,edition);
  if (!team?.canEnter) return reject('world-team-not-eligible',team?.reason);
  const {id,representative,athleteIds,lineup,nomination}=team;
  const entry={editionId:edition.id,id,representative,athleteIds,lineup,at,
    ...(nomination?{nomination}:{})};
  return {patch:{world:{...state.world,teamEntries:[...(state.world.teamEntries??[]),entry]}},proof:entry};
}

// A dry run of the same AI selection as the official field transaction.
// All managed athletes are excluded from the AI, so the first valid opponent
// is independent of which eligible managed entrant the manager chooses.
export function worldHasOpponent(state,context,edition,project) {
  const scoped={...scopedWorldContext(state,context),managedAthleteIds:controlledAthletes(state,context)};
  const trusted=registrationContext(state,scoped);
  const eligible=app=>inspectEligibility(state.registration,app,trusted).status==='eligible';
  return worldCandidates(state,scoped,edition,project,false,eligible).length>=fieldMinimum(project)-1;
}

function formWorldField(state,request,context) {
  const { projectId,includePlayer,entrantId }=request.command;
  if (!worldEnabled(context) || !state.world || state.world.fields.some(row=>row.projectId===projectId)) return reject('world-field-unavailable');
  const edition=dueIndividualEditions(state,context).find(row=>row.projects.some(project=>project.id===projectId));
  const project=edition?.projects.find(row=>row.id===projectId);
  if (!project || state.rankings.publications.at(-1)?.week!==state.clock.absoluteWeek) return reject('world-field-not-open');
  const trusted=registrationContext(state,context);
  const {injuryReview}=request.command;
  if(injuryReview&&(!state.program?.operations||context.worldPolicy!==FULL_WORLD_POLICY||
      injuryReview.revision!==state.revision||injuryReview.week!==state.clock.absoluteWeek||
      injuryReview.projectId!==projectId||injuryReview.entrantId!==entrantId))return reject('world-entry-review-stale');
  let checked;
  const eligible=app=>{
    if(!injuryReview||app.entrant.id!==entrantId)
      return inspectEligibility(state.registration,app,trusted).status==='eligible';
    checked??=inspectEntryHealth(state,app,trusted);
    return same(checked.injuryReview,injuryReview);
  };
  const field=worldCandidates(state,context,edition,project,includePlayer,eligible,entrantId);
  if(injuryReview&&(!checked?.application||field?.[0]?.entrant.id!==entrantId))return reject('world-entry-review-stale');
  if (!field) return reject('world-player-ineligible');
  if(seasonTwo(context.circuit)&&includePlayer&&field.length<fieldMinimum(project))return reject('world-field-too-small');
  const admission=admissionStages(state,edition,project,field,includePlayer);
  let registration=state.registration;
  const confirmed=[];
  for (const [i,original] of field.entries()) {
    const reviewed=i===0 ? checked : undefined;
    const application=reviewed?.application??original;
    let next=registrationUpdate(state,registration,request,`field-${i}:apply`,{ type:'apply',application },context,reviewed?.current);
    if (next.status!=='accepted') return reject(next.code ?? next.status,next.eligibility);
    const entryId=next.state.receipts.at(-1).entryId;
    next=registrationUpdate(state,next.state,request,`field-${i}:select`,{ type:'select',entryId,decision:'accepted',stageKey:admission[i] },context,reviewed?.current);
    if (next.status!=='accepted') return reject(next.code ?? next.status,next.eligibility);
    next=registrationUpdate(state,next.state,request,`field-${i}:lock`,{ type:'lock',entryId },context,reviewed?.current);
    if (next.status!=='accepted') return reject(next.code ?? next.status,next.eligibility);
    registration=next.state;
    confirmed.push(entryId);
  }
  if (!registration.editions.some(row=>row.id===edition.id)) registration={ ...registration,editions:[...registration.editions,edition] };
  const evidence={ projectId,editionId:edition.id,week:edition.absoluteWeek,includePlayer,entries:confirmed };
  const development=state.development.activity ? state.development : openDevelopmentWeek(state.development,{ plans:aiTraining(state,context) });
  return { patch:{ registration,development,world:{ ...state.world,fields:[...state.world.fields,evidence] } },proof:evidence };
}

function promoteReserve(state, target, current, request, context) {
  const { reserveEntryId, withdrawnParticipantId } = request.command;
  const original = current.plan.participants.find(row => row.id === withdrawnParticipantId);
  const reserve = state.registration.entries.find(row => row.id === reserveEntryId);
  if (!original || !withdrawn(state, current.plan, original.id) || reserve?.status !== 'waitlisted' ||
      reserve.application.projectId !== target.project.id) return reject('replacement-ineligible');
  const list = authorization(context, 'reserveLists', row => row.projectId === target.project.id && row.drawId === current.plan.id);
  if (!list || !Array.isArray(list.entryIds) || new Set(list.entryIds).size !== list.entryIds.length ||
      Array.from(list.entryIds).some(id => !state.registration.entries.some(entry => entry.id === id &&
        entry.application.projectId === target.project.id))) return reject('reserve-list-required');
  const trusted = registrationContext(state, context);
  const firstEligible = list.entryIds.map(id => state.registration.entries.find(row => row.id === id)).find(row => row.status === 'waitlisted' &&
    inspectEligibility(state.registration, row.application, trusted,
      { ignoreEntryId: row.id, finalize: true }).status === 'eligible');
  if (firstEligible?.id !== reserveEntryId) return reject('reserve-order-conflict');
  const admitted = registrationUpdate(state, state.registration, request, 'reserve-select',
    { type: 'select', entryId: reserve.id, decision: 'accepted', stageKey: original.stageKey }, context);
  if (admitted.status !== 'accepted') return reject('replacement-ineligible', admitted);
  const locked = registrationUpdate(state, admitted.state, request, 'reserve-lock', { type: 'lock', entryId: reserve.id }, context);
  return locked.status === 'accepted' ? { ...locked, reserveEvidence: { sourceId: list.sourceId, entryIds: [...list.entryIds] } } :
    reject('replacement-ineligible', locked);
}

function publish(state, request, context, target, current, at) {
  const { command } = request;
  const { edition, project } = target;
  const redraw = command.type === 'redraw';
  if (!redraw && current) return reject('draw-already-confirmed');
  if (redraw && (!current || command.oldDrawId !== current.plan.id || current.finish || Object.keys(current.matches).length)) return reject('redraw-after-task');
  const approval = redraw && authorization(context, 'redrawAuthorizations', row => row.projectId === project.id &&
    row.drawId === command.oldDrawId && row.reason === command.reason && row.rulesProfileId === edition.rulesProfileId &&
    row.reserveEntryId === command.reserveEntryId && row.withdrawnParticipantId === command.withdrawnParticipantId);
  if (redraw && !approval) return reject('redraw-authorization-required');
  let registration = state.registration, reserveEvidence = null;
  if (command.reason === 'authorized-substitution') {
    const promoted = promoteReserve(state, target, current, request, context);
    if (promoted.status !== 'accepted') return promoted;
    registration = promoted.state;
    reserveEvidence = promoted.reserveEvidence;
  }
  const withdrawnEntries=withdrawalIds(registration);
  const participants = registration.entries.filter(row => row.status === 'locked' && row.application.projectId === project.id)
    .map(row => row.participant).filter(row => !withdrawn({ ...state, registration }, { editionId: edition.id, participants: [row] }, row.id,withdrawnEntries));
  const ids = new Set(participants.map(row => row.id));
  if (state.rankings && edition.eligibility.ranking !== 'none' && !state.rankings.publications.some(pub =>
    pub.week === edition.eligibility.rankingDateWeek && pub.week <= state.clock.absoluteWeek)) return reject('ranking-cutoff-not-published');
  const rankingEvidence = state.rankings ? rankingDrawEvidence(state, edition, project, participants,
    { comparison: context.playProfile === 'm54-athletics-preview-v1' || worldEnabled(context) ? 'cutoff-points-v1' : undefined }) :
    (context.rankingEvidence ?? []).filter(row => ids.has(row.participantId));
  const entryParticipants = new Map(participants.map(row => [row.registrationId, row.id]));
  const admissionOrder = state.rankings ? [...new Set(registration.receipts.filter(row => row.command.type === 'select' &&
    row.command.decision === 'accepted' && entryParticipants.has(row.entryId)).map(row => entryParticipants.get(row.entryId)))] :
    context.admissionOrder?.[project.id];
  const membershipEvidence = (context.membershipEvidence ?? []).filter(row => ids.has(row.participantId));
  let plan;
  try {
    plan = createIndividualDraw({ careerId: state.careerId, seedContext: state.development.career.settlement.seedContext,
      edition, project, participants, rankingEvidence, membershipEvidence, admissionOrder,
      version: redraw ? current.plan.version + 1 : 1 });
  } catch (error) { return reject('invalid-draw-input', error.message); }
  const slots = allSlots(plan);
  const held = reserveDrawMatchIds(state.development, slots.length);
  const athletes = new Map(state.development.career.entities.athletes.map(row => [row.id, row]));
  const roster = Object.fromEntries(plan.participants.map(person => [person.id, person.athleteIds.map(id => {
    const athlete = athletes.get(id);
    if (!athlete) throw new TypeError('unproven athlete in locked participant');
    return { id, name: athlete.name };
  })]));
  const record = { plan: structuredClone(plan), reserve: Object.fromEntries(slots.map((slot, i) => [slot.key, held.matchIds[i]])), matches: {},
    roster, authorization: approval ? { previousDrawId: current.plan.id, reason: command.reason, sourceId: approval.sourceId, reserveEvidence } : null,
    publishedAt: at, startedAt: null, advancements: {}, unavailable: [], finish: null, resolution: null };
  return { patch: { registration, development: held.snapshot, draws: [...state.draws, record] },
    proof: { drawId: plan.id, rankingEvidence, membershipEvidence, admissionOrder: admissionOrder ?? null,
      plan: record.plan, reserved: record.reserve, authorization: record.authorization } };
}

function submitWithdrawal(state, request, context, target, draw, at) {
  const { command } = request;
  if (draw?.finish) return reject('project-finalized');
  const registration = state.registration.entries.find(row => row.participant?.id === command.participantId &&
    row.application.projectId === command.projectId);
  if (!registration) return reject('unknown-participant');
  if (registration.status !== 'locked') return reject('participant-already-withdrawn');
  const participant = registration.participant;
  const approval = authorization(context, 'withdrawalAuthorizations', row => row.projectId === command.projectId &&
    row.participantId === participant.id && row.rulesProfileId === target.edition.rulesProfileId && ['project', 'edition'].includes(row.scope));
  if (!approval) return reject('withdrawal-authorization-required');
  const affected = approval.scope === 'project' ? participant.athleteIds : approval.athleteIds;
  if (!Array.isArray(affected) || !affected.length || new Set(affected).size !== affected.length ||
      Array.from(affected).some(id => !participant.athleteIds.includes(id))) return reject('withdrawal-athletes-required');
  const rows = state.registration.entries.filter(entry => entry.status === 'locked' && entry.editionId === target.edition.id &&
    (entry.id === registration.id || approval.scope === 'edition' && entry.athleteIds.some(id => affected.includes(id)) &&
      !latestDraw(state, entry.application.projectId)?.finish && !projectResolution(state, entry.application.projectId)));
  if (state.draws.some(row => !(row.finish&&row.plan.absoluteWeek<state.clock.absoluteWeek) &&
      Object.values(row.matches).some(match => active(match.status) &&
      match.task.entries.some(entry => rows.some(affectedEntry => affectedEntry.participant.id === entry.id))))) return reject('live-participant');
  const recorded = closeEntries(state, request, context, target.edition, rows, approval.sourceId);
  if (recorded.status === 'rejected') return recorded;
  const record = { editionId: target.edition.id, projectId: command.projectId, participantId: participant.id,
    athleteIds: affected.slice().sort(), scope: approval.scope, sourceId: approval.sourceId, at,
    affectedEntryIds: rows.map(row => row.id) };
  return { patch: { registration: recorded, withdrawals: [...state.withdrawals, record] }, proof: record };
}

function closeEntries(state, request, context, edition, rows, sourceId) {
  let registration = state.registration;
  for (const [index, row] of rows.entries()) {
    const recorded = registrationUpdate(state, registration, request, 'exit-' + index,
      { type: 'withdraw', entryId: row.id }, { ...context, lockedWithdrawals: [{ entryId: row.id,
        rulesProfileId: edition.rulesProfileId, sourceId }] });
    if (recorded.status !== 'accepted') return reject('registration-withdrawal-rejected', recorded);
    registration = recorded.state;
  }
  return registration;
}

function effectiveField(project, entries) {
  if (project.stages[0].kind === 'group') return entries.filter(row => row.stageKey === project.stages[0].key).length;
  const main = project.stages.at(-1);
  const qualifying = project.stages.find(row => row.kind === 'qualifying');
  return entries.filter(row => row.stageKey === main.key).length +
    (qualifying ? Math.min(qualifying.advance, entries.filter(row => row.stageKey === qualifying.key).length) : 0);
}

function closeProjects(state, request, context, edition, projects, disposition, approval, at) {
  const live = projects.some(project => Object.values(latestDraw(state, project.id)?.matches ?? {}).some(match => active(match.status)));
  if (live) return reject('live-matches-require-ruling');
  const ids = new Set(projects.map(project => project.id));
  const rows = state.registration.entries.filter(row => ids.has(row.application.projectId) && activeEntry(row));
  const registration = closeEntries(state, request, context, edition, rows, approval.sourceId);
  if (registration.status === 'rejected') return registration;
  const resolutions = projects.map(project => ({ projectId: project.id, editionId: edition.id, at,
    ...disposition, sourceId: approval.sourceId, rankingDisposition: 'awaiting-event-rules',
    releasedEntries: rows.filter(row => row.application.projectId === project.id).map(row => ({ entryId: row.id, priorStatus: row.status })) }));
  const changed = new Map(resolutions.map(row => [latestDraw(state, row.projectId)?.plan.id, row]));
  const draws = state.draws.map(row => changed.has(row.plan.id) ? { ...row, resolution: changed.get(row.plan.id) } : row);
  return { patch: { registration, draws, projectResolutions: [...state.projectResolutions, ...resolutions] }, proof: resolutions };
}

function resolveProject(state, request, context, target, draw, at) {
  const { command } = request;
  const { edition, project } = target;
  if (draw?.finish) return reject('project-finalized');
  const approval = authorization(context, 'projectAuthorizations', row => row.projectId === project.id &&
    row.rulesProfileId === edition.rulesProfileId && row.resolution === command.resolution && row.reason === command.reason);
  if (!approval) return reject('project-authorization-required');
  if (command.resolution === 'skipped') {
    if (draw || state.clock.absoluteWeek !== edition.absoluteWeek) return reject('project-skip-outside-unpublished-week');
    const entries = state.registration.entries.filter(entry => entry.application.projectId === project.id && entry.status === 'locked');
    const count = effectiveField(project, entries);
    const minimum = project.stages[0].kind === 'group' ? Math.max(2 * (project.stages[0].groups ?? 1), project.stages[0].advance) : 2;
    if (count >= minimum || command.reason !== (count === 0 ? 'no-entrants' : 'insufficient-entrants')) return reject('skip-evidence-mismatch');
  }
  return closeProjects(state, request, context, edition, [project], { scope: 'project', resolution: command.resolution,
    reason: command.reason }, approval, at);
}

function cancelEdition(state, request, context, at) {
  const { command } = request;
  const edition = state.registration.editions.find(row => row.id === command.editionId && row.kind === 'individual');
  if (!edition || state.clock.absoluteWeek > edition.absoluteWeek) return reject('edition-not-cancellable');
  if (state.editionCancellations.some(row => row.editionId === edition.id)) return reject('edition-already-cancelled');
  const approval = authorization(context, 'editionAuthorizations', row => row.editionId === edition.id &&
    row.rulesProfileId === edition.rulesProfileId && row.reason === command.reason);
  if (!approval) return reject('edition-authorization-required');
  const remaining = edition.projects.filter(project => !projectResolution(state, project.id) && !latestDraw(state, project.id)?.finish);
  if (!remaining.length) return reject('edition-finalized');
  const closed = closeProjects(state, request, context, edition, remaining, { scope: 'edition', resolution: 'cancelled',
    reason: command.reason }, approval, at);
  if (closed.status === 'rejected') return closed;
  const cancellation = { editionId: edition.id, at, reason: command.reason, sourceId: approval.sourceId,
    projects: remaining.map(project => project.id) };
  return { patch: { ...closed.patch, editionCancellations: [...state.editionCancellations, cancellation] },
    proof: { cancellation, projectResolutions: closed.proof } };
}

function taskFor(target, current, slot) {
  const { edition, project } = target;
  const matchId = current.reserve[slot.key];
  const stage = project.stages.find(row => row.key === slot.stageKey);
  return { id: matchTaskId(matchId), matchId, projectId: project.id, stageKey: stage.key, slotKey: slot.key, category: project.category,
    absoluteWeek: edition.absoluteWeek, rulesetId: project.rulesetId, parametersId: project.parametersId,
    participantIds: [...slot.participantIds], entries: slot.participantIds.map(id => current.plan.participants.find(row => row.id === id)),
    stage: { ...stage }, source: { drawId: current.plan.id, drawVersion: current.plan.version, editionId: edition.id,
      templateId: edition.templateId, scope: edition.scope, rulesProfileId: edition.rulesProfileId, rankPolicy: edition.eligibility.ranking } };
}

function confirmIndividualGroups(state, current, at) {
  const stage = current?.plan.stages[0];
  if (stage?.kind !== 'group' || current.plan.absoluteWeek !== at.absoluteWeek) return reject('no-current-group-stage');
  if (current.groupConfirmation) return reject('groups-already-confirmed');
  const slots = projectDraw(current).stages[0].rounds.flatMap(round => round.slots);
  if (slots.some(slot => !slot.decided)) return reject('groups-incomplete');
  const tables = stage.groups.map(group => {
    const fixtures = slots.filter(slot => slot.groupKey === group.key);
    const missing = id => fixtures.some(slot => slot.participantIds.includes(id) && !slot.outcome?.playedScore?.complete);
    const matches = fixtures.map(slot => {
      const { outcome, participantIds, key } = slot;
      const ruling = outcome?.lastOfficialRuling;
      const forfeited = ruling?.side === 0 || ruling?.side === 1 ? [participantIds[ruling.side]] : [];
      const disqualified = [...new Set([...forfeited, ...current.unavailable.filter(id => participantIds.includes(id) && missing(id))])];
      return { key, participantIds, winner: outcome?.winnerParticipantId ?? null, disqualified,
        ...scoreDifferences(outcome?.playedScore) };
    });
    return confirmGroupTable({ group, matches, unavailable: current.unavailable, policyId: current.plan.rulesProfileId, kind: 'individual',
      seedContext: state.development.career.settlement.seedContext, taskKey: `${current.plan.id}:table:${group.key}` });
  });
  const groupConfirmation = { at, tables };
  const next = { ...current, groupConfirmation };
  return { patch: { draws: state.draws.with(state.draws.indexOf(current), next) }, proof: { drawId: current.plan.id, groupConfirmation } };
}

function performMatch(state, request, target, current, capture, at) {
  if (!current || target.edition.absoluteWeek !== state.development.career.clock.absoluteWeek) return reject('match-week-conflict');
  const { command } = request;
  if (command.drawId !== current.plan.id) return reject('draw-version-conflict');
  const { index, stages } = projectDraw(current);
  const slot = index.get(command.slotKey);
  const kind = command.action.kind;
  if (!slot || !['ready', 'live', 'suspended'].includes(slot.status)) return reject('slot-not-ready');
  if (slot.groupKey && slot.status === 'ready' &&
    stages[0].rounds.flatMap(round => round.slots).find(row => !row.decided)?.key !== slot.key) return reject('group-match-order-conflict');
  if (kind === 'start' ? slot.status !== 'ready' : kind !== 'ruling' && slot.status !== 'live') return reject('slot-status-conflict');
  const task = current.matches[slot.key]?.task ?? taskFor(target, current, slot);
  const people = task.entries.flatMap(entry => entry.athleteIds);
  if (slot.status === 'ready' && state.draws.some(row => !(row.finish&&row.plan.absoluteWeek<state.clock.absoluteWeek) &&
      Object.values(row.matches).some(match => active(match.status) &&
      match.task.entries.some(entry => entry.athleteIds.some(id => people.includes(id)))))) return reject('athlete-already-playing');
  const ruling = command.action.ruling;
  const checkPresence=slot.status==='ready'||(ruling?.kind==='cancelled'&&ruling.reason==='no-eligible-entrants');
  const absent = checkPresence?task.entries.map((entry, side) => withdrawn(state, current.plan, entry.id) || current.unavailable.includes(entry.id)
    ? side : null).filter(side => side !== null):[];
  if (ruling?.kind === 'cancelled' && ruling.reason === 'event-cancelled') return reject('edition-cancellation-requires-edition-command');
  if (ruling?.kind === 'cancelled' && ruling.reason === 'no-eligible-entrants' && (slot.status !== 'ready' || absent.length !== 2)) {
    // A player may be injured in a parallel discipline after both draws were
    // published. Verify the other side independently; a warning isn't a block.
    const mixed=current.publishedAt && absent.length===1 && ruling.side===null &&
      ruling.officialId==='draw-availability-v1';
    const unavailable=target.edition.sourceId===FULL_WORLD_POLICY && slot.status==='ready' &&
      task.entries.every((entry,side)=>(mixed && absent.includes(side)) || entry.athleteIds.some(id=>medicalRestrictions(
        state.development.development.athletes.find(row=>row.athleteId===id)?.health,
        latestAcuteInjury(state.development,id,target.edition.absoluteWeek),false).match.status==='blocked'));
    if (!unavailable) return reject('match-cancellation-evidence-required');
  }
  if (!absent.length && slot.status === 'ready' && command.action.ruling?.kind === 'withdrawal-before-start' &&
      command.action.ruling.reason === 'withdrawn') return reject('withdrawal-authorization-required');
  if (absent.length && slot.status === 'ready' && ruling?.kind !== 'cancelled') {
    if (!ruling || absent.length !== 1 || ruling.kind !== 'withdrawal-before-start' || ruling.side !== absent[0]) {
      return reject('entrant-withdrawn');
    }
  }
  const result = executeMatch(state, task, command.action, request, capture);
  if (result.status === 'rejected') return result;
  const { development, record, clip } = result;
  const next = { ...current, startedAt: current.startedAt ?? at, matches: { ...current.matches, [slot.key]: record } };
  return { patch: { development, draws: state.draws.with(state.draws.indexOf(current), next) },
    proof: { matchId: task.matchId, status: record.status, outcome: record.outcome }, clip };
}

function executeMatch(state, task, action, request, capture) {
  let executed;
  const stamp = { transactionId: request.transactionId, revision: request.revision };
  try {
    executed = applyDrawMatch(state.development, task, { ...action, ...stamp }, { capture });
    if (action.kind === 'advance' && executed.status === 'medical-review' && executed.review.injuries.length === 0) {
      executed = applyDrawMatch(state.development, task, { ...stamp, kind: 'ruling', ruling: {
        kind: 'medical-continued', officialId: 'medical-check-v1', reason: 'medical-cleared', side: null,
      } }, { capture });
    }
  }
  catch (error) { return reject('match-command-invalid', error.message); }
  if (!executed.snapshot || !['started', 'accepted'].includes(executed.status)) return reject(executed.code ?? executed.status, executed.restrictions ?? executed.review);
  const match = executed.snapshot.career.entities.matches.find(row => row.id === task.matchId);
  const decided = ['completed', 'adjudicated', 'cancelled'].includes(match.status);
  const outcome = executed.outcome ?? null;
  if (decided && !outcome) throw new TypeError('terminal match missing an adjudicated outcome');
  const status = decided ? outcome.kind : match.status;
  return { development: executed.snapshot, record: { task, status, decided, outcome }, clip: executed.clip };
}

function advanceWeek(state, request, context) {
  const week = state.development.career.clock.absoluteWeek;
  const world = worldEnabled(context);
  if (world && dueIndividualEditions(state,context).some(edition=>edition.projects.some(project=>
    !state.world.fields.some(field=>field.projectId===project.id)))) return reject('world-events-pending');
  const due = state.registration.editions.filter(edition => edition.kind === 'individual' && edition.absoluteWeek === week)
    .flatMap(edition => edition.projects).filter(project => !projectResolution(state, project.id));
  const unfinished = due.filter(project => latestDraw(state, project.id) && !latestDraw(state, project.id).finish);
  if (unfinished.length) return reject('unfinished-draw', unfinished.map(project => project.id));
  const unpublished = due.filter(project => !latestDraw(state, project.id));
  if (unpublished.length) return reject('unpublished-project', unpublished.map(project => project.id));
  const teamPending = (state.teamEditions ?? []).filter(edition => {
    if (edition.absoluteWeek !== week) return false;
    const current = teamCompetition(state, edition.id);
    return !current?.finish && !current?.resolution;
  });
  if (teamPending.length) return reject('unfinished-team-edition', teamPending.map(edition => edition.id));
  const rankGate = rankingWeekGate(state);
  if (rankGate) return rankGate;
  let snapshot = state.development;
  try {
    if (!snapshot.activity) snapshot = openDevelopmentWeek(snapshot,world ? { plans:aiTraining(state,context) } : undefined);
    const trainingSupport = managementTraining(state);
    const committed = closeCurrentDevelopment(snapshot, request, trainingSupport);
    if (committed.status !== 'accepted') return reject(committed.code ?? committed.status);
    snapshot=committed.snapshot;
  } catch (error) { return reject('week-close-rejected', error.message); }
  const expiry=state.program?.operations ? endClubTerms(snapshot,state.program) : null;
  if (expiry) snapshot=expiry.snapshot;
  const seasonContext=expiry?.ended ? {...context,managedAthleteIds:controlledAthletes({program:state.program,clock:snapshot.career.clock,development:snapshot},
    {...context,managedAthleteIds:[snapshot.career.opening.athleteId]})} : context;
  const transition=world && populationAtSeasonBoundary(snapshot,seasonContext,Boolean(state.program?.operations));
  const confirmedTerms=expiry?.ended ? {clubTerms:expiry.ended} : {};
  const teamEditions=context.worldPolicy===FULL_WORLD_POLICY?
    dueWorldEditions({clock:snapshot.career.clock},context).filter(edition=>edition.kind!=='individual'):[];
  const teamPatch=teamEditions.length?{teamEditions:[...(state.teamEditions??[]),...teamEditions],
    ...(!state.teamCompetitions?{teamCompetitions:[]}:{})}:{};
  const teamProof=teamEditions.length?{teamCalendar:teamEditions.map(edition=>edition.id)}:{};
  if (transition) {
    snapshot=transitionDevelopmentPopulation(snapshot,transition.nextCareer,transition.retired,transition.born);
    const population={ week:snapshot.career.clock.absoluteWeek,retired:transition.retired,admitted:transition.born.map(row=>row.id),
      ...(transition.supply ? {supply:transition.supply} : {}) };
    return { patch:{ development:snapshot,world:{ ...state.world,population:[...state.world.population,population] },...teamPatch },
      proof:{ week,nextWeek:population.week,population,...confirmedTerms,...teamProof } };
  }
  return { patch: { development: snapshot,...teamPatch }, proof: { week, nextWeek: snapshot.career.clock.absoluteWeek,...confirmedTerms,...teamProof } };
}

function setTrainingPlan(state, command, context) {
  const plans = command.plans ?? [{ athleteId: command.athleteId, plan: command.plan }];
  if (context.playProfile !== 'm54-athletics-preview-v1' && !worldEnabled(context) ||
      plans.some(row => !context.managedAthleteIds.includes(row.athleteId))) return reject('training-plan-not-authorized');
  try {
    const complete=worldEnabled(context) ? [...plans,...aiTraining(state,context)] : plans;
    return { patch: { development: openDevelopmentWeek(state.development, { plans:complete }) }, proof: { plans:complete } };
  } catch (error) { return reject('training-plan-unavailable', error.message); }
}

function settleProgress(state, next, at) {
  // Recompute only the touched draws. The previous version of a redraw, and
  // any project that already has a confirmed final decision, stay immutable.
  const candidate = { ...state, ...next.patch };
  const week = candidate.development.career.clock.absoluteWeek;
  const opening = week > state.clock.absoluteWeek ? proposeCommit(candidate.development.career.clock) : null;
  const teamCompetitions = opening && openTeamWeek(candidate, opening.at);
  if (!next.patch.draws && !next.patch.withdrawals && !opening) return next;
  const lifecycle = [];
  let withdrawnEntries;
  const draws = candidate.draws.map((record,index) => {
    if (record.finish || record.resolution ||
        (!(opening && record.plan.absoluteWeek === week) && !next.patch.withdrawals &&
          (state.draws[index]===record || state.draws.includes(record))) ||
        record !== latestDraw(candidate, record.plan.projectId)) return record;
    const groupStage = record.plan.stages[0];
    const retired = groupStage.kind === 'group' ? Object.values(record.matches).flatMap(row => {
      const ruling = row.outcome?.lastOfficialRuling;
      return row.task.stageKey === groupStage.key && ruling &&
        (ruling.kind === 'retirement-in-match' || ruling.reason === 'disqualification')
        ? [row.task.participantIds[ruling.side]] : [];
    }) : [];
    withdrawnEntries??=withdrawalIds(candidate.registration);
    const unavailable = record.plan.participants.filter(row => withdrawn(candidate, record.plan, row.id,withdrawnEntries) || retired.includes(row.id))
      .map(row => row.id);
    const eligibility = same(record.unavailable, unavailable) ? record : { ...record, unavailable };
    const progress = record.plan.absoluteWeek === week ? confirmDrawProgress(eligibility, opening?.at ?? at) :
      { record: eligibility, decisions: [], finish: null };
    if (eligibility !== record || progress.record !== record) {
      lifecycle.push({ drawId: record.plan.id, unavailable, decisions: progress.decisions, finish: progress.finish });
    }
    return progress.record;
  });
  return { ...next, patch: { ...next.patch, draws, ...(teamCompetitions ? { teamCompetitions } : {}) },
    openingClock: opening && (teamCompetitions || lifecycle.some(row => row.decisions.length || row.finish)) ? opening.clock : null,
    proof: lifecycle.length || teamCompetitions ? { result: next.proof, lifecycle,
      ...(teamCompetitions ? { teamProgress: teamCompetitions.filter(row => !candidate.teamCompetitions.includes(row))
        .map(row => ({ editionId: row.edition.id, advancements: row.advancements, finish: row.finish })) } : {}) } : next.proof };
}

function plan(state, raw, context, capture) {
  if (!validTransactionEnvelope(raw) || state?.version !== INDIVIDUAL_VERSION || raw.careerId !== state.careerId) return reject('invalid-envelope');
  const command = cleanCommand(raw.command);
  if (!command) return reject('invalid-command');
  const request = { ...raw, command };
  const official = ['publish-draw', 'redraw', 'withdraw', 'resolve-project', 'cancel-edition', 'confirm-groups'].includes(command.type) || command.action?.kind === 'ruling';
  const officialTeam = command.type === 'team' && (['publish', 'lock-lineup', 'confirm-tie', 'confirm-groups', 'rule-tie', 'resolve-edition',
    'withdraw-team', 'replace-lineup', 'void-tie-result'].includes(command.action.kind) || command.action.action?.kind === 'ruling');
  if ((official || officialTeam || command.type === 'ranking') && context.authority !== 'tournament-official') return reject('official-required');
  const known = previousReceipt(state, request);
  if (known) return known;
  const index=heads.get(state.receipts);
  const revisionError = checkTransactionRevision(state,index&&!index.tokens.has(request.revision)?
    [state.receipts[0]]:state.receipts,request);
  if (revisionError) return reject(revisionError);
  // Do not rerun global qualification/lineup selection during every stroke,
  // training confirmation, or club edit. Commands that admit, authorize,
  // publish, or settle entries still use the full current official context.
  const local=command.type.startsWith('club-')||command.type.startsWith('m7-')||command.type.startsWith('r-')||
    ['match','advance-week','team-training','training-plan','reward-enable','legacy-retire','legacy-join'].includes(command.type)||
    command.type==='team'&&command.action.kind==='child';
  if(!local)context=scopedWorldContext(state,context,command);
  if (state.program) context={...context,managedAthleteIds:controlledAthletes(state,context)};
  const timing = proposeCommit(state.clock);
  let next;
  if (command.type.startsWith('club-') && command.type!=='club-withdraw') next=applyClubCommand(state,request,timing.at,context);
  else if (command.type.startsWith('m7-') || command.type.startsWith('r-')) {
    try { next=applyProgramCommand(state,request,timing.at,context,capture); }
    catch(error) { return reject('m7-operation-failed',error.message); }
  } else if (command.type==='reward-enable') next=enableRewards(state,request,timing.at);
  else if (command.type==='legacy-retire'||command.type==='legacy-join') {
    try { next=applyLegacyCommand(state,request,timing.at); }
    catch(error) { return reject('legacy-operation-failed',error.message); }
  }
  else if (!permitsWorldCommand(state,command)) return reject('m7-prologue-required');
  else if (command.type === 'advance-week') {
    try { next=clubWeekClose(state,advanceWeek(state,request,context)); }
    catch(error) { return reject('m7-operation-failed',error.message); }
  }
  else if (command.type==='world-field') next=formWorldField(state,request,context);
  else if (command.type==='world-team-enter') next=registerWorldTeam(state,request,context,timing.at);
  else if (command.type === 'training-plan' || command.type === 'team-training') next = setTrainingPlan(state, command, context);
  else if (command.type === 'cancel-edition') next = cancelEdition(state, request, context, timing.at);
  else if (command.type === 'ranking') {
    try { next = applyRankingCommand(state, request, timing.at, context); }
    catch (error) { return reject('invalid-ranking-command', error.message); }
  }
  else if (command.type === 'ranked-registration') next = rankedRegistration(state, request, context);
  else if (command.type === 'team') {
    try {
      next=applyTeamCommand(state,request,context,timing.at,(...args)=>executeMatch(...args,capture));
      const development=next.patch?.development;
      if(context.worldPolicy===FULL_WORLD_POLICY&&command.action.kind==='publish'&&development&&!development.activity){
        next.patch.development=openDevelopmentWeek(development,{plans:aiTraining(state,context)});
      }
    }
    catch (error) { return reject('invalid-team-command', error.message); }
  }
  else {
    const target = editionFor(state, command.projectId);
    if (!target) return reject('unconfirmed-edition');
    const current = latestDraw(state, command.projectId);
    if (state.clock.absoluteWeek > target.edition.absoluteWeek) return reject('edition-past');
    if (projectResolution(state, command.projectId)) return reject('project-resolved');
    if (command.type === 'publish-draw' || command.type === 'redraw') next = publish(state, request, context, target, current, timing.at);
    else if (command.type === 'withdraw') next = submitWithdrawal(state, request, context, target, current, timing.at);
    else if (command.type==='club-withdraw') {
      const entry=state.registration.entries.find(row=>row.application.projectId===command.projectId && row.participant?.id===command.participantId);
      if (!state.program?.operations || !entry || !entry.athleteIds.every(id=>context.managedAthleteIds.includes(id))) {
        return reject('club-roster-not-owned');
      }
      const approval={projectId:command.projectId,participantId:command.participantId,rulesProfileId:target.edition.rulesProfileId,
        scope:'project',sourceId:'club-sandbox-withdrawal:'+request.transactionId};
      next=submitWithdrawal(state,request,{...context,withdrawalAuthorizations:[approval]},target,current,timing.at);
    }
    else if (command.type === 'resolve-project') next = resolveProject(state, request, context, target, current, timing.at);
    else if (command.type === 'confirm-groups') next = confirmIndividualGroups(state, current, timing.at);
    else next = performMatch(state, request, target, current, capture, timing.at);
  }
  if (next.status === 'rejected') return next;
  next=settleClubAction(state,next,request,timing.at,context);
  if (next.status==='rejected') return next;
  next = settleProgress(state, next, timing.at);
  next = settleRewards(state,next,request,timing.at);
  return { status: 'candidate', proposal: { request, at: timing.at, proof: next.proof }, next,
    clock: command.type === 'advance-week' ? next.openingClock ?? next.patch.development.career.clock : timing.clock };
}

export function readIndividualProject(state, projectId) {
  const target = editionFor(state, projectId);
  if (!target) return null;
  const current = latestDraw(state, projectId);
  const resolution = projectResolution(state, projectId);
  const phase = resolution?.resolution ?? (current?.finish ? 'completed' : current?.startedAt ? 'executing' : current ? 'published' : 'unpublished');
  return structuredClone({ projectId, editionId: target.edition.id, absoluteWeek: target.edition.absoluteWeek, phase,
    drawId: current?.plan.id ?? null, lockedEntries: state.registration.entries.filter(entry =>
      entry.application.projectId === projectId && entry.status === 'locked').length,
    startedAt: current?.startedAt ?? null, finalDecision: current?.finish ?? null, resolution: resolution ?? null });
}

function planFresh(state, request, context, capture) {
  // Gate fresh retirements only. Existing receipts must still verify through
  // acceptIndividual, including retirements confirmed by older clients.
  if (request?.command?.type==='legacy-retire' && state?.program && managementEnded(state) &&
      validTransactionEnvelope(request) && request.careerId===state.careerId) {
    return previousReceipt(state,request) ?? reject('club-career-ended');
  }
  return plan(state, request, context, capture);
}

export function proposeIndividual(state, request, context = {}) {
  const result = planFresh(state, request, context, false);
  return result.status === 'candidate' ? { status: result.status, proposal: result.proposal } : result;
}

// The preview scheduler needs a view of the next legal decision without
// running a second disposable simulation. It may only use this as a proposal:
// acceptIndividual still recomputes and verifies each receipt at submission.
function plannedState(state,result,indexed=false) {
  const { request: { transactionId, parentRevision, revision, command }, at, proof } = result.proposal;
  const receipt = { transactionId, parentRevision, revision, command, at, proof };
  const receipts=indexed?appendReceipt(state.receipts,receipt):[...state.receipts,receipt];
  return { ...state, ...result.next.patch, revision, clock: result.clock, receipts };
}

export function projectIndividual(state,request,context={}) {
  if(request?.command?.type==='legacy-retire')return reject('invalid-week-operation');
  const result=plan(state,request,context,false);
  return result.status==='candidate'?{status:'candidate',projected:plannedState(state,result,true)}:result;
}

// A fresh input is a command, not a receipt: no external proof or result is
// accepted here. The engine computes the only possible output in this call.
// Persisted proposals still go through acceptIndividual, including replay.
export function applyFreshIndividual(state, request, context = {}, { capture = false } = {}) {
  const result = planFresh(state, request, context, capture);
  return result.status === 'candidate' ? publishPlan(state, result, capture,true) : result;
}

function publishPlan(state, result, capture,indexed=false) {
  return { status: 'accepted', state: plannedState(state,result,indexed), ...(capture ? { clip: result.next.clip ?? null } : {}) };
}

export function acceptIndividual(state, proposal, context = {}, { capture = false } = {}) {
  if (!exact(proposal, ['request', 'at', 'proof'])) return reject('invalid-proposal');
  const result = plan(state, proposal.request, context, capture);
  if (result.status !== 'candidate') return result;
  if (!same(result.proposal, proposal)) return reject('proposal-mismatch');
  return publishPlan(state, result, capture);
}

export function verifyIndividualLedger(saved, genesis, contextAt = () => ({})) {
  if (saved?.version !== INDIVIDUAL_VERSION || genesis?.version !== INDIVIDUAL_VERSION || genesis.receipts.length ||
      !Array.isArray(saved.receipts) || typeof contextAt !== 'function') throw new TypeError('invalid individual tournament ledger');
  let state = genesis;
  for (const { transactionId, parentRevision, revision, command, at, proof } of saved.receipts) {
    const request = { careerId: state.careerId, transactionId, parentRevision, revision, command };
    const result = acceptIndividual(state, { request, at, proof }, contextAt(at, { transactionId, parentRevision, revision, command, at, proof }));
    if (result.status !== 'accepted') throw new RangeError('unconfirmed tournament receipt: ' + result.code);
    state = result.state;
  }
  if (!same(saved, state)) throw new RangeError('unconfirmed tournament state');
  return state;
}

export function readIndividualResults(state, projectId, { version } = {}) {
  const current = version === undefined ? latestDraw(state, projectId) :
    state.draws.find(row => row.plan.projectId === projectId && row.plan.version === version);
  if (!current) return null;
  const { index, ...view } = projectDraw(current);
  return structuredClone(view);
}
