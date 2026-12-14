// A projection of confirmed club facts only. No timers, preferences, storage or game actions.
import { isContractWeek } from '../core/time.js';
import { RARITIES } from './recruitment.js';
import { cleanProgramCommand,controlledAthletes } from './club-program.js';
import { FACILITIES,clubContracts,managementOf,managementEnded } from './management.js';
import { clubHonours } from './rewards.js';

function kit(club,wardrobe) {
  if (!wardrobe) return null;
  const {crest,pattern,primary,secondary}=wardrobe;
  const gear={crest,pattern,primary,secondary};
  return cleanProgramCommand({type:'m7-found',name:club.name,...gear}) ? gear : null;
}

// The first trophy after enabling rewards on an old career is not necessarily
// its first title. Require both the original live settlement and the milestone.
function firstTitle(state,history) {
  const first=history.findLast(h=>h.title==='champion');
  if (!first || first.voided) return null;
  const milestone=state.program.rewards?.ledger?.find(r=>r.id==='titles:1' && r.kind==='achievement');
  if (!milestone) return null;
  const row=state.receipts.find(r=>r.transactionId===milestone.sourceId);
  if (row?.command.type!=='ranking' || !row.proof.rewards?.some(r=>r.id===milestone.id && r.sourceId===row.transactionId) ||
      !row.proof.rewards.some(r=>r.kind==='tournament' && r.id.startsWith('trophy:') && r.sourceId===first.id) ||
      !row.proof.events?.some(e=>e.origin==='live' && e.kind==='champion' && e.id===first.id)) return null;
  return {title:first,transactionId:row.transactionId};
}

export function readClubScene(trial) {
  const {state}=trial;
  const {program,development:{career,activity}}=state;
  if (!program?.clubId) return null;
  const club=career.entities.clubs.find(c=>c.id===program.clubId);
  if (!club) return null;
  const archived=managementEnded(state);
  const levels=managementOf(state)?.facilities;
  const facilities=levels && Object.keys(FACILITIES).every(key=>Number.isInteger(levels[key]) &&
    levels[key]>=0 && levels[key]<=FACILITIES[key].costs.length) ? levels : null;
  const managed=new Set(controlledAthletes(state,trial.profile.source.context));
  // A renewal is confirmed immediately but only takes effect at its start week.
  const contracts=new Map(clubContracts(state)
    .filter(c=>isContractWeek(state.clock.absoluteWeek,c.startsAtWeek,c.endsAtWeek))
    .map(c=>[c.athleteId,c.id]));
  // Rarity belongs to the original signing, not a later renewal. Keep the
  // historical contract link, including ended terms, and never infer a tier.
  const signatures=new Map((program.signatures??[]).map(s=>[s.contractId,s]));
  const rarity=new Map();
  for (const c of career.entities.contracts) {
    if (c.clubId!==club.id || c.role!=='athlete' || !contracts.has(c.athleteId)) continue;
    const signed=signatures.get(c.id);
    if (signed?.athleteId===c.athleteId && RARITIES.includes(signed.source?.rarity))
      rarity.set(c.athleteId,signed.source.rarity);
  }
  const plans=!archived && activity?.absoluteWeek===state.clock.absoluteWeek ? activity.plans : [];
  const players=career.entities.athletes.flatMap(({id,name,status})=>{
    const founder=id===career.opening.athleteId;
    const contractId=contracts.get(id)??null;
    if (status!=='active'||!managed.has(id)||(!founder&&!contractId)) return [];
    return [{id,name,founder,contractId,rarity:rarity.get(id)??null,
      plan:plans.find(p=>p.athleteId===id)?.plan??null}];
  });
  const history=clubHonours(state);
  // Decouple nested identity, training and history values from the playable state.
  return structuredClone({club:{id:club.id,name:club.name},archived,wardrobe:kit(club,program.wardrobe),
    facilities,players,honours:history.filter(h=>!h.voided),firstChampion:firstTitle(state,history)?.title.id??null});
}

// Call only after a confirmed single-step commit with the preceding revision.
// The consumer de-duplicates IDs. A render, restore or skipped revision is not an event.
export function readClubMoment(trial,previousRevision) {
  const {state}=trial;
  if (!previousRevision || !state.program?.clubId || trial.blocked || managementEnded(state)) return null;
  const row=state.receipts.at(-1);
  if (!row || row.parentRevision!==previousRevision || row.revision!==state.revision) return null;
  const {command,proof,transactionId:id}=row;
  if (command.type==='club-management-upgrade') {
    const {facility,level,ledger}=proof;
    if (facility!==command.facility || !Object.hasOwn(FACILITIES,facility) ||
        managementOf(state)?.facilities?.[facility]!==level ||
        !state.program.finance.entries.some(e=>e.id===ledger && e.reason==='facility' && e.reference===facility)) return null;
    return {kind:'facility-upgrade',id,facility,level};
  }
  if (command.type==='ranking' && proof.rewards?.some(r=>r.id==='titles:1')) {
    const first=firstTitle(state,clubHonours(state));
    if (first?.transactionId===id) {
      const {id:honourId,level,category}=first.title;
      return {kind:'first-champion',id,honourId,level,category};
    }
  }
  return null;
}
