// One immutable template is decoded at a time. The career stores a hash pin,
// never a copy of 520 historical weeks. The opening ranking touches only season
// ten; the other nine seasons stay packed until the archive is actually viewed.
import {CATEGORIES,createEntityId,createPairId,isPairCategory} from '../core/identity.js';
import {ATTRIBUTE_KEYS} from '../core/attributes.js';
import {createPhysique} from '../core/physique.js';
import {gameWinner} from '../match/rules.js';
import {pointsFor,RANKING_WINDOW} from '../tournament/ranking-rules.js';
import {federations,archiveTables} from './living-roster.js';
import {archivePacks} from './living-results.js';

const seasons=10, weeks=seasons*52;
const pin=i=>'revival02:'+i+':'+archivePacks[i][0];
export const livingPin=(tokens,index=parseInt(tokens.futureSeed.slice(-2),16)%archivePacks.length)=>pin(index);
// Policy version is deliberately independent from the historical results digest.
// E102 and Olympus read exactly the same opening league, never the other's rules.
export const olympusPin=(tokens,index)=>livingPin(tokens,index)+':olympus1';
const indexFor=key=>archivePacks.findIndex((_,i)=>pin(i)===key||pin(i)+':olympus1'===key);
export const validLivingPin=key=>indexFor(key)>=0;
// Each caption lists the actual defending world champions in one discipline.
// Captions are compiled from the closing season, not assigned by scenario.
export const leagueChoices=()=>archivePacks.map(([, ,title],i)=>(i+1)+' · '+title);
const check=ok=>{if(!ok)throw new TypeError('羽坛开局历史与版本不符');};
function frozen(v){
  if(!v||typeof v!=='object'||Object.isFrozen(v))return v;
  Object.values(v).forEach(frozen);
  return Object.freeze(v);
}
let current;
function unpack(key,careerId) {
  if(current?.key===key&&current.career===careerId)return current;
  const index=indexFor(key);
  check(index!==-1);
  const [number,rows,data]=JSON.parse(archivePacks[index][1]);
  check(number===index&&data.length===seasons);
  const people=rows.map(([serial,slot,f,name,sex,born,debut,retiredAt,gained,declined])=>({
    serial,slot,id:createEntityId(careerId,'athlete',serial),code:federations[f][0],name,sex:sex?'male':'female',
    bornAtWeek:born-weeks,debut,retiredAt,gained,declined,
  }));
  const bySerial=new Map(people.map(p=>[p.serial,p]));
  const rowsActive=rows.filter(p=>!p[7]).sort((a,b)=>a[1]-b[1]);
  check(bySerial.size===people.length&&rowsActive.length===federations.reduce((sum,f)=>sum+f[2]*2,0));
  current={key,career:careerId,index,data,people:frozen(people),bySerial,rowsActive};
  return current;
}
export function installLeague(career,key){
  const {entities,nextSerial,careerId}=career,archive=unpack(key,careerId);
  const groups=federations.map(([code,name])=>{
    const existing=entities.associations.find(a=>a.code===code);
    if(existing)return existing;
    const added={id:createEntityId(careerId,'association',nextSerial.association++),name,code};
    entities.associations.push(added);
    return added;
  });
  for(const row of archive.rowsActive){
    const [serial,,f]=row;
    const [left,seed,adultTargetHeightMm,talent,ratings]=row.slice(10);
    const {id,name,sex,bornAtWeek}=archive.bySerial.get(serial);
    const [technicalHeadroom,learningEfficiency,physicalPotential,longevity]=talent;
    entities.athletes.push({id,name,sex,hand:left?'left':'right',status:'active',associationId:groups[f].id,
      bornAtWeek,appearance:{seed,revision:1},physique:createPhysique({sex,bornAtWeek,adultTargetHeightMm},1),
      ratings:Object.fromEntries(ATTRIBUTE_KEYS.map((k,i)=>[k,ratings[i]/1000])),
      talent:{technicalHeadroom,learningEfficiency,physicalPotential,longevity}});
  }
  // Retired serials are permanently reserved: a future rookie may not inherit
  // a former champion's cross-season identity, medals or head-to-head.
  nextSerial.athlete=archive.people.at(-1).serial+1;
  return groups;
}
export function openingConditions(career,key){
  const {rowsActive,bySerial}=unpack(key,career.careerId);
  return Object.fromEntries(rowsActive.map(row=>{
    const [energy,fatigue,form]=row[15];
    return [bySerial.get(row[0]).id,{energy,fatigue,form}];
  }));
}
function decodeSeason(archive,season){
  const data=atob(archive.data[season-1]);
  let pos=0;
  const read=()=>{check(pos<data.length);return data.charCodeAt(pos++);};
  const events=[];
  while(pos<data.length){
    const localWeek=read(),i=read(),stop=read(),size=read();
    const category=CATEGORIES[i],spec=archiveTables[stop];
    check(category&&spec&&localWeek===spec[0]+i&&size===spec[3]&&events.length===stop*5+i);
    const week=(season-1-seasons)*52+localWeek,id='pre2:'+season+':'+category+':'+stop;
    const seen=new Set();
    const entries=Array.from({length:size},()=>{
      const people=Array.from({length:isPairCategory(category)?2:1},()=>{
        const p=archive.bySerial.get(read()*256+read());
        check(p&&p.debut<=week+weeks&&(!p.retiredAt||p.retiredAt>week+weeks)&&!seen.has(p));
        seen.add(p);return p;
      });
      check(people[0].code===people.at(-1).code&&people.filter(p=>p.sex==='male').length===
        (category==='XD'?1:category[0]==='M'?people.length:0));
      const athleteIds=people.map(p=>p.id);
      const entrantId=athleteIds.length===1?athleteIds[0]:createPairId(archive.career,category,...athleteIds);
      return {athleteIds,entrantId};
    });
    let round=entries;
    const matches=[];
    while(round.length>1){
      const next=[];
      for(let j=0;j<round.length;j+=2){
        const a=round[j],b=round[j+1],games=Array.from({length:read()},()=>[read(),read()]);
        const side=gameWinner(games.at(-1));
        check((games.length===2||games.length===3)&&side!==null&&
          games.every(g=>g[0]<=21&&g[1]<=21&&gameWinner(g)!==null)&&games.filter(g=>gameWinner(g)===side).length===2);
        const winner=side===0?a:b;
        (winner===a?b:a).place=round.length/2+1;
        matches.push({a,b,games,winner,size:round.length});next.push(winner);
      }
      round=next;
    }
    round[0].place=1;
    for(const e of entries)e.points=pointsFor(spec[1],e.place);
    events.push({id,season,category,localWeek,stop,table:spec[1],title:spec[2],week,entries,matches,champion:round[0]});
  }
  check(events.length===archiveTables.length*CATEGORIES.length);
  return frozen(events);
}
function closingSeason(a){
  if(!a.recent){
    a.recent=decodeSeason(a,seasons);
    a.credits=frozen(a.recent.flatMap(({id,category,table,week,entries})=>
      entries.map(({athleteIds,entrantId,place,points},i)=>({id:id+':'+i,editionId:id,category,entrantId,athleteIds,week,
        place,points,family:'historical:'+table,table,kind:'individual',expiresAfterWeek:week+RANKING_WINDOW-1,tourSeason:null}))));
  }
  return a.recent;
}
// Read-only history for the actual athlete or pair, never for an unranked
// entrant. Result weeks are pre-career offsets, not live receipt stamps.
export function openingBest(state,category,id){
  const key=state.world?.circuit;
  if(!key?.startsWith('revival02:'))return null;
  const a=unpack(key,state.careerId);
  const parts=id.split(':');
  const serials=isPairCategory(category)?parts.slice(3):parts.slice(2);
  a.peaks??=JSON.parse(archivePacks[a.index][3]);
  const peak=a.peaks[category+':'+serials.join(':')];
  if(!peak||parts[1]!==state.careerId.slice(5)||(isPairCategory(category)?parts[0]!=='pair'||parts[2]!==category:parts[0]!=='athlete'))return null;
  const [position,week,points]=peak;
  return {publicationId:'pre2:rank:'+a.index+':'+(week+weeks),week,position,points};
}
export function livingCredits(state,asOfWeek){
  const a=unpack(state.world.circuit,state.careerId);
  closingSeason(a);
  return a.credits.filter(c=>asOfWeek<=c.expiresAfterWeek);
}
export function openingSeason(state,season){
  const a=unpack(state.world.circuit,state.careerId);
  check(Number.isInteger(season)&&season>=1&&season<=seasons);
  if(a.full)return a.full.events.filter(e=>e.season===season);
  return season===seasons?closingSeason(a):decodeSeason(a,season);
}
export function historicNames(state){
  return unpack(state.world.circuit,state.careerId).people;
}
export function livingCircuit(state){
  const a=unpack(state.world.circuit,state.careerId);
  if(!a.full){
    const recent=closingSeason(a);
    const events=Array.from({length:seasons-1},(_,i)=>decodeSeason(a,i+1)).flat().concat(recent);
    a.full=frozen({key:a.key,index:a.index,career:a.career,events,people:a.people,credits:a.credits});
  }
  return a.full;
}
