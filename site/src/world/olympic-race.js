// MASTER P7.7. Scaled 8-seat GAME competition, not a simulation of a
// published LA28 allocation. No projection is used as entry evidence.
import { describeWeek,WEEKS_PER_SEASON as YEAR } from '../core/time.js';
import { isPairCategory,CATEGORIES } from '../core/identity.js';
import { worldTable } from '../tournament/ranking-math.js';

export function olympicWindow(week){
  const season=Math.ceil(describeWeek(week).season/4)*4;
  const cut=(season-1)*YEAR+31,start=cut-YEAR,event=cut+2;
  return week<start||week>event?null:{season,start,cut,event};
}

export function settleSeats(rows,category,entities,restrictions,week,continent,availability=null){
  const players=new Map(entities.athletes.map(p=>[p.id,p]));
  const flags=new Map(entities.associations.map(a=>[a.id,a.code]));
  const pairs=new Set(entities.pairs.filter(p=>p.status==='active').map(p=>p.id));
  const blocked=new Set(restrictions.filter(r=>r.startsWeek<=week&&r.endsWeek>week).map(r=>r.athleteId));
  const doubles=isPairCategory(category);
  const table=rows.map(row=>{
    const members=row.athleteIds.map(id=>players.get(id));
    const associationId=members[0]?.associationId;
    const code=flags.get(associationId);
    const region=code&&continent(code);
    const reason=!region||members.some(p=>p?.associationId!==associationId)?'association':
      members.some(p=>p.status!=='active'||blocked.has(p.id))||doubles&&!pairs.has(row.entrantId)?'unavailable':
      row.tournaments<2?'minimum':availability?.(row)??null;
    return {...row,associationId,region,reason,seat:null};
  });
  const perAssociation=new Map(),regions=new Set(),used=new Set();
  let seats=0;
  // First reserve at most one earned place per represented region. Empty
  // regions get no fictional competitor. Remaining places go by race order.
  for(const representative of [true,false])for(const row of table){
    if(row.seat||row.reason||representative&&regions.has(row.region))continue;
    const count=perAssociation.get(row.associationId)??0;
    if(row.athleteIds.some(id=>used.has(id)))row.reason='partner';
    else if(count>=2||count===1&&row.position>(doubles?8:16))row.reason='quota';
    else if(seats>=8)row.reason='reserve';
    else{
      row.seat=representative?'continental':'rank';
      perAssociation.set(row.associationId,count+1);
      regions.add(row.region);
      row.athleteIds.forEach(id=>used.add(id));
      seats++;
    }
  }
  return table;
}

const cache=new WeakMap();
export function olympicRace(state,continent){
  const week=state.clock.absoluteWeek;
  const window=olympicWindow(week);
  if(!window)return null;
  const {rankings}=state,entities=state.development.career.entities;
  const previous=cache.get(state);
  if(previous?.continent===continent&&previous.week===week&&previous.revision===state.revision)return previous.value;
  const {start,cut}=window;
  const published=rankings.publications.filter(p=>p.week>=start&&p.week<=Math.min(cut,week)&&p.asOfWeek===p.week-1);
  const issued=published.at(-1);
  const locked=issued?.week===cut&&published.length===YEAR+1&&published.every((p,i)=>p.week===start+i);
  const through=issued?.asOfWeek??start-1;
  const credits=[],editions=[];
  for(const s of rankings.settlements){
    if(s.kind!=='individual'||!s.admitted||!s.editionMarker||s.editionMarker.week<start||s.editionMarker.week>through)continue;
    editions.push(s.editionMarker);
    const played=new Set(s.results.filter(r=>r.matchEvidence.some(m=>m.playedScore)).map(r=>r.entrantId));
    for(const row of s.credits)if(played.has(row.entrantId)&&row.week===s.editionMarker.week)credits.push(row);
  }
  // The same point tables, adjustment proofs, best-ten and expiry rules as
  // the regular tour. Opening credits, walkovers and team points are absent.
  const {lists}=worldTable(credits,editions,through,{adjustments:rankings.adjustments});
  const value={...window,through,locked,publicationId:issued?.id??null,
    lists:Object.fromEntries(CATEGORIES.map(category=>[category,
      settleSeats(lists[category],category,entities,rankings.restrictions,Math.min(week,cut),continent)]))};
  cache.set(state,{continent,week,value,revision:state.revision});
  return value;
}
