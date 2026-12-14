// Decode an immutable invitational archive, pinned only by brand new careers.
// No synthetic settlements or training/club records enter a player's save.
import { livingScope } from './living-roster.js';
import { livingCredits,livingCircuit } from './living-history.js';
export { livingPin } from './living-history.js';
import { CATEGORIES, createPairId, createEntityId, isPairCategory } from '../core/identity.js';
import { gameWinner } from '../match/rules.js';
import { archiveVersion,archiveSeasons } from './mature-seed.js';
import { circuits } from './mature-results.js';
import { pointsFor,RANKING_WINDOW } from '../tournament/ranking-rules.js';
const pin=i=>archiveVersion+':'+i+':'+circuits[i][0];
export const worldPin=tokens=>pin(parseInt(tokens.futureSeed.slice(-2),16)%circuits.length);
export function archiveIndex(key){
  const index=circuits.findIndex((_,i)=>pin(i)===key);
  if(index<0)throw new TypeError('开局羽坛版本不匹配');
  return index;
}
const frozen=value=>{
  if(!value||typeof value!=='object'||Object.isFrozen(value))return value;
  Object.values(value).forEach(frozen);
  return Object.freeze(value);
};
let last;
export function openingCircuit(state){
  const key=state.world?.circuit;
  if(!key)return null;
  if(livingScope(key))return livingCircuit(state);
  if(last?.key===key&&last.career===state.careerId)return last;
  const index=archiveIndex(key);
  const bytes=atob(circuits[index][1]);
  const events=[],credits=[];
  let pos=0;
  const read=()=>bytes.charCodeAt(pos++);
  while(pos<bytes.length) {
    const season=read(),i=read(),stop=read(),size=read();
    const category=CATEGORIES[i], table=['future-series','international-challenge','super-300'][stop];
    const week=(season-1-archiveSeasons)*52+[7,24,44][stop]+i;
    const id='pre:'+season+':'+category+':'+stop;
    const entries=Array.from({length:size},()=>{
      const athleteIds=Array.from({length:isPairCategory(category)?2:1},()=>createEntityId(state.careerId,'athlete',read()+3));
      const entrantId=athleteIds.length===1?athleteIds[0]:createPairId(state.careerId,category,...athleteIds);
      return {athleteIds,entrantId};
    });
    const matches=[];
    let round=entries;
    while(round.length>1) {
      const next=[];
      for(let m=0;m<round.length;m+=2){
        const games=Array.from({length:read()},()=>[read(),read()]);
        const a=round[m],b=round[m+1];
        const wins=games.filter(g=>gameWinner(g)===0).length;
        if(![2,3].includes(games.length)||Math.max(wins,games.length-wins)!==2)throw new TypeError('历史赛果无效');
        const winner=wins===2?a:b;
        (winner===a?b:a).place=round.length/2+1;
        matches.push({a,b,games,winner,size:round.length});
        next.push(winner);
      }
      round=next;
    }
    round[0].place=1;
    events.push({id,season,category,stop,table,week,entries,matches,champion:round[0]});
    if(week>-RANKING_WINDOW)entries.forEach(({athleteIds,entrantId,place},k)=>{
      credits.push({id:id+':'+k,editionId:id,category,entrantId,athleteIds,week,place,
        family:'historical:'+table,table,points:pointsFor(table,place),kind:'individual',
        expiresAfterWeek:week+RANKING_WINDOW-1,tourSeason:null});
    });
  }
  last=frozen({career:state.careerId,key,index,events,credits});
  return last;
}
export function openingCredits(state,asOfWeek){
  if(!state.world?.circuit||asOfWeek>=RANKING_WINDOW)return [];
  if(livingScope(state.world.circuit))return livingCredits(state,asOfWeek);
  return openingCircuit(state).credits.filter(c=>asOfWeek<=c.expiresAfterWeek);
}
