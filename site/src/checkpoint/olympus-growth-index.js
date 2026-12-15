// Sparse AI weeks only. Preserve exact milli-rating ticks, signed deltas and
// original key order. Never substitute an absent ability, guess an unknown
// shape, or change player/medical weeks. Buffers are private and fixed.
import {ATTRIBUTE_KEYS as keys,RATING_SCALE,isRatingVector} from '../core/attributes.js';
const slots=new WeakMap(),n=keys.length,scale=RATING_SCALE.ticksPerPoint;
export const hasIndex=row=>slots.has(row);
// Only indexEffects can create a slot. Its exact field/order checks prove
// all current values are in range and exactly expressible as milli-points.
// Across adjacent weeks compare those ticks, not reconstructed objects.
export function indexedStep(row,prior){
  const now=slots.get(row);
  if(!now)return false;
  if(!prior)return true;
  const before=slots.get(prior);
  const vector=before?null:prior.ratings;
  if(!before&&!isRatingVector(vector))return false;
  for(let i=0;i<n;i++){
    const was=before?before.ticks[before.offset+i]:Math.round(vector[keys[i]]*scale);
    if(now.ticks[now.offset+i]-was!==now.ticks[now.offset+n+i])return false;
  }
  return true;
}
function ratings(){
  const {ticks,offset}=slots.get(this);
  const row={};
  for(let i=0;i<n;i++)row[keys[i]]=ticks[offset+i]/scale;
  return Object.freeze(row);
}
function changes(){
  const {ticks,offset}=slots.get(this);
  const row={};
  for(let i=0;i<n;i++){
    const delta=ticks[offset+n+i];
    if(delta)row[keys[i]]=Object.freeze({delta:delta/scale});
  }
  return Object.freeze(row);
}
const getRatings={get:ratings,enumerable:true},getChanges={get:changes,enumerable:true};
const names=['history','athleteId','ratings','matchCount','plan','condition','load','changes'];
function exact(obj,expected){
  if(!obj||typeof obj!=='object'||Array.isArray(obj))return false;
  const actual=Object.keys(obj);
  return actual.length===expected.length&&expected.every((key,i)=>actual[i]===key);
}
function intern(map,value){
  if(!value||typeof value!=='object')return value;
  const key=JSON.stringify(value);
  if(!map.has(key))map.set(key,value);
  return map.get(key);
}
export function indexEffects(effects){
  if(!effects.some(row=>row.history==='ai-v1'&&!hasIndex(row)))return effects;
  const ticks=new Int32Array(effects.length*n*2),plans=new Map(),loads=new Map();
  return effects.map((v,index)=>{
    if(v.history!=='ai-v1'||hasIndex(v)||!exact(v,names)||!exact(v.ratings,keys)||
      !v.changes||typeof v.changes!=='object'||Array.isArray(v.changes))return v;
    const offset=index*n*2,fields=Object.keys(v.changes);
    let j=0;
    for(let i=0;i<n;i++){
      const name=keys[i],value=v.ratings[name];
      const tick=ticks[offset+i]=Math.round(value*scale);
      if(!Number.isSafeInteger(tick)||value<0||value>100||value!==tick/scale)return v;
      if(fields[j]!==name)continue;
      j++;
      const d=v.changes[name];
      if(!exact(d,['delta']))return v;
      const change=Math.round(d.delta*scale);
      if(!change||Math.abs(change)>100*scale||d.delta!==change/scale)return v;
      ticks[offset+n+i]=change;
    }
    if(j!==fields.length)return v;
    const row={history:v.history,athleteId:v.athleteId};
    Object.defineProperty(row,'ratings',getRatings);
    row.matchCount=v.matchCount;row.plan=intern(plans,v.plan);
    row.condition=v.condition;row.load=intern(loads,v.load);
    Object.defineProperty(row,'changes',getChanges);
    slots.set(row,{ticks,offset});
    return Object.freeze(row);
  });
}
