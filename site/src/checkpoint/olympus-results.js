import {indexEffects,hasIndex,indexedStep} from './olympus-growth-index.js';
// The solver's end-of-week boundary. A live match, its pending medical review
// and every match of an unclosed week remain untouched. This is NOT an intake
// path for PG5: migration must begin with a confirmed, replay-verified E102 slot.
import {ATTRIBUTE_KEYS,isRatingVector,ratingToTicks} from '../core/attributes.js';
import {readEntitySerial} from '../core/identity.js';

const historical=new WeakMap();
const requireResult=(ok,text)=>{if(!ok)throw new RangeError('Olympus '+text);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const own=(v,k)=>Object.hasOwn(v,k);
const mode='olympus-results-v1';
export const isClosedGrowth=(row,week)=>historical.get(row)===week;
function sealGrowth(row,week) {
  const freeze=v=>{
    if(v && typeof v==='object'){
      for(const child of Object.values(v))freeze(child);
      Object.freeze(v);
    }
  };
  if(hasIndex(row)){
    freeze(row.plan);freeze(row.condition);freeze(row.load);
  }else freeze(row);
  historical.set(row,week);
  return row;
}

function managedHistory(state){
  const {career}=state.development;
  const ids=new Map([[career.opening.athleteId,1]]);
  const record=(id,week=1)=>ids.set(id,Math.min(ids.get(id)??Infinity,week));
  for(const row of career.entities.contracts)
    if(row.role==='athlete'&&row.clubId===state.program?.clubId)record(row.athleteId,row.startsAtWeek);
  for(const row of state.program?.signatures??[])if(!ids.has(row.athleteId))record(row.athleteId);
  for(const row of state.program?.legacy?.lineage??[])record(row.athleteId,row.at?.absoluteWeek);
  return ids;
}

// Changes visible in dossiers, annual growth and retirement are canonical.
// A sparse absent delta means exactly zero, never a rounded small change.
// The on-going remainder, disuse, health history, condition and RNG live on
// the current athlete object (and in the most recent full development week).
function pastEffect(row,managed,week) {
  if(managed.get(row.athleteId)<=week||isClosedGrowth(row,week)||row.injuryEvents?.length||
      row.health?.active||row.health?.returning)return row;
  const {athleteId,ratings,matchCount,plan,condition,load}=row;
  const changes={};
  for(const key of ATTRIBUTE_KEYS){
    const {delta}=row.changes[key];
    if(delta!==0)changes[key]={delta};
  }
  const effect={history:'ai-v1',athleteId,ratings,matchCount,plan,condition,load,changes};
  return sealGrowth(effect,week);
}
function slimProof(row){
  const {proof}=row;
  if(row.command.type==='ranking'){
    // Standings, credits and event details already live in rankings. Keep
    // rewards and the corresponding live events required by firstTitle.
    const {lists,partnerEvidence,inactive,tour,closedTour,results,credits,events,...keep}=proof;
    if(keep.rewards)keep.events=events??[];
    return {...row,proof:keep};
  }
  if(['training-plan','team-training'].includes(row.command.type)){
    const {plans,...keep}=proof;
    return {...row,proof:keep};
  }
  return row;
}
export function compactCareer(state,{resume=false}={}){
  const {development:snapshot,clock:{absoluteWeek:week}}=state;
  const {career,development}=snapshot;
  const from=state.resultHistory?.week??0;
  // The first isolated OLY draft left prior medical finishes in hot loads.
  // Re-home them at the first *new* operation. Never touch an open week.
  const sameWeek=week===from;
  if(sameWeek&&(!resume||!Object.values(snapshot.loads).some(load=>
      load.summary?.absoluteWeek<week&&load.summary?.result&&load.rulings?.some(r=>r.reviews?.some(x=>x.episode)))))
    return state;
  requireResult(from<=week&&Number.isSafeInteger(week)&&week>0,'invalid boundary');
  const managed=managedHistory(state);
  const loads={},settledMatches={...snapshot.settledMatches};
  const statuses=new Map(career.entities.matches.map(m=>[m.id,m]));
  for(const [id,load] of Object.entries(snapshot.loads)){
    const match=statuses.get(id);
    if(match?.status!=='completed'||!(match.at?.absoluteWeek<week)||!load.summary||
      snapshot.activity?.matchIds.includes(id)){
      loads[id]=load;
      continue;
    }
    requireResult(!own(settledMatches,id)&&load.summary.matchId===id&&same(load.summary.result,match.result),
      'terminal match mismatch');
    const acute=load.rulings?.some(r=>r.reviews?.some(x=>x.episode));
    settledMatches[id]={summary:load.summary,cursor:load.checkpoint.cursor,...(load.rulings?{rulings:load.rulings}:{}),
      ...(acute&&load.medical?{medical:load.medical}:{})};
    if(acute)validateMedical(settledMatches[id],development);

  }
  if(sameWeek)return {...state,development:{...snapshot,loads,settledMatches}};
  const growth=development.receipts.slice();
  for(let i=Math.max(0,from-development.firstWeek-1);i<growth.length-1;i++){
    const effects=indexEffects(growth[i].effects.map(e=>pastEffect(e,managed,growth[i].absoluteWeek)));
    for(const effect of effects)if(hasIndex(effect))sealGrowth(effect,growth[i].absoluteWeek);
    growth[i]={...growth[i],effects};
  }
  const receipts=state.receipts.slice();
  for(let i=state.resultHistory?.through??0;i<receipts.length;i++){
    const row=receipts[i];
    if(row.at.absoluteWeek<week)receipts[i]=slimProof(row);
  }
  const through=receipts.findLastIndex(r=>r.at.absoluteWeek<week)+1;
  return {...state,development:{...snapshot,loads,settledMatches,
    development:{...development,receipts:growth}},receipts,resultHistory:{format:mode,week,through}};
}

// A completed in-match injury is both an official match ruling and a
// published effect. Removing the old rally machine must never erase either.
function validateMedical(row,development,episodes){
  const {summary:s}=row;
  for(const ruling of row.rulings??[])for(const {athleteId,episode} of ruling.reviews){
    if(!episode)continue;
    const key=s.absoluteWeek+':'+athleteId;
    requireResult(!episodes?.has(key),'duplicate medical episode');
    episodes?.add(key);
    const receipt=development.receipts[s.absoluteWeek-development.firstWeek];
    const effect=receipt?.effects.find(e=>e.athleteId===athleteId);
    requireResult(episode.occurredWeek===s.absoluteWeek&&episode.source?.phase==='in-match'&&
      episode.source.matchTaskIds?.includes(s.taskId)&&row.medical?.players?.some(p=>p.athlete.id===athleteId)&&
      same(episode,effect?.health?.active),'inconsistent settled medical record');
  }
}

// Called after page digests and the root manifest have been checked. Rebind
// historical rows to this runtime; type labels alone never authorize them.
export function restoreResults(state){
  const meta=state.resultHistory,week=state.clock.absoluteWeek;
  const {career,development,loads,settledMatches}=state.development;
  requireResult(meta?.format===mode&&meta.week===week&&career.clock.absoluteWeek===week&&
    meta.through===state.receipts.findLastIndex(r=>r.at.absoluteWeek<week)+1&&
    state.careerId===career.careerId,'clock or identity mismatch');
  const matches=new Map(career.entities.matches.map(m=>[m.id,m]));
  const cursors=new Map(career.settlement.tasks.map(t=>[t.matchId,t.cursor]));
  const episodes=new Set();
  for(const [id,row] of Object.entries(settledMatches)){
    const m=matches.get(id),s=row.summary;
    requireResult(!own(loads,id)&&m?.status==='completed'&&m.at.absoluteWeek<week&&
       s.absoluteWeek===m.at.absoluteWeek&&s.matchId===m.id&&s.category===m.category&&same(s.result,m.result)&&
       same(row.cursor,cursors.get(id))&&s.toDraw===row.cursor.draws,
       'settled match mismatch');
    validateMedical(row,development,episodes);
  }
  // First-draft roots may still have closed episodes under hot .loads.
  // A live week has no published growth receipt yet and stays untouched.
  for(const row of Object.values(loads)){
    if(row.summary?.absoluteWeek<week&&row.rulings?.length)validateMedical(row,development,episodes);
  }
  const initial=new Set(career.settlement.initial.matchIds);
  for(const [id,m] of matches)if(['completed','live','suspended'].includes(m.status)&&
    !initial.has(id))requireResult(own(loads,id)!==own(settledMatches,id),'missing match');
  const managed=managedHistory(state);
  let previous=new Map();
  for(const receipt of development.receipts){
    const seen=new Map();
    for(const row of receipt.effects){
      const player=row.athleteId,prior=previous.get(player),indexed=hasIndex(row);
      requireResult(!seen.has(player)&&readEntitySerial(state.careerId,'athlete',player)!==null&&
        (indexed||isRatingVector(row.ratings)),'invalid growth ratings');
      seen.set(player,row);
      const episode=row.health?.active;
      if(episode?.source?.phase==='in-match'&&episode.occurredWeek===receipt.absoluteWeek)
        requireResult(episodes.delete(receipt.absoluteWeek+':'+player),'missing medical episode');
      if(row.history==='ai-v1'){
        requireResult(!(managed.get(player)<=receipt.absoluteWeek)&&receipt.absoluteWeek<week-1,'invalid growth history');
        if(indexed)requireResult(indexedStep(row,prior),'invalid growth history');
        else{
          const {ratings,changes}=row,before=prior?.ratings;
          requireResult(Object.keys(changes).every(k=>ATTRIBUTE_KEYS.includes(k)&&Number.isFinite(changes[k].delta)&&changes[k].delta!==0)&&
            ATTRIBUTE_KEYS.every(k=>!before||((ratingToTicks(ratings[k])-ratingToTicks(before[k]))/1000)===(changes[k]?.delta??0)),
            'invalid growth history');
        }
        sealGrowth(row,receipt.absoluteWeek);
      }
    }
    previous=seen;
  }
  requireResult(!episodes.size,'unpublished medical episode');
  return state;
}
