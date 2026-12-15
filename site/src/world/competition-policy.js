// Scaled Beta fields, not an official allocation claim. Never infer this
// policy from the date, app version or number of players in an old career.
export const seasonTwo=circuit=>typeof circuit==='string'&&circuit.startsWith('revival02:');

export const olympusSeason=circuit=>seasonTwo(circuit)&&circuit.endsWith(':olympus1');

export function calendarShape(key,circuit) {
  const main=capacity=>({key:'main',kind:'knockout',capacity});
  if(['region','finals','worlds','summer-games'].includes(key))return {
    rulesProfileId:'m52b-gcr8-individual-sandbox-v1',
    stages:[{key:'pools',kind:'group',capacity:key==='region'?6:8,groups:2,advance:4},
      key==='summer-games'&&olympusSeason(circuit)?{...main(4),key:'medals'}:main(4)]
  };
  if(['future','early-series','challenge','spring-tour','tour-300','tour-500','late-future'].includes(key))
    return {stages:[{key:'qualification',kind:'qualifying',capacity:4,advance:2},main(8)]};
  const compact=['home-opening','club-doubles','summer','regional-doubles'].includes(key);
  return {stages:[main(key==='tour-1000'?16:compact?4:8)]};
}

export function fieldLimit(project) {
  const [first,main]=project.stages;
  return first.kind==='qualifying'?first.capacity+main.capacity-first.advance:first.capacity;
}
export function fieldMinimum(project) {
  const stage=project?.stages[0];
  return stage?.kind==='group'?Math.max(2*(stage.groups??1),stage.advance):2;
}

// Keep the original receipt order (the medically reviewed player must
// remain first). Direct seats go to the highest ranked entrants in this
// field; an unranked player joins the qualifying draw if oversubscribed.
export function admissionStages(state,edition,project,field,includePlayer) {
  const [first,main]=project.stages;
  if(first.kind!=='qualifying')return field.map(()=>first.key);
  const at=state.rankings.publications.find(pub=>pub.week===edition.eligibility.rankingDateWeek);
  const positions=new Map((at?.lists[project.category]??[]).map(r=>[r.entrantId,r.position]));
  const order=field.map(({entrant},i)=>({i,rank:positions.get(entrant.id)??Infinity}))
    .sort((a,b)=>a.rank-b.rank||(includePlayer?Number(a.i===0)-Number(b.i===0):0)||a.i-b.i);
  const direct=new Set(order.slice(0,main.capacity-first.advance).map(r=>r.i));
  return field.map((_,i)=>direct.has(i)?main.key:first.key);
}

export function rankedSeat(context,state,edition,project,id) {
  if(!seasonTwo(context.circuit)||!['super-750','super-1000'].includes(edition.level))return true;
  const table=state.rankings.publications.find(p=>p.week===edition.eligibility.rankingDateWeek);
  return (table?.lists[project.category]??[]).slice(0,fieldLimit(project)).some(row=>row.entrantId===id);
}
export function qualificationCredit(edition) {
  const [first,main]=edition.projects[0].stages;
  if(first.kind!=='qualifying')return {};
  return {qualifyingPlacements:{sourceId:'revival02:qualification-v1',byRound:{1:main.capacity+1}}};
}
