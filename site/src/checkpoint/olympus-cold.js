// A cold shelf keeps archived detail in the same lossless column grammar as
// disk, without turning thousands of unvisited matches into live JS graphs.
// No asynchronous side effects from property access. Cold pages share a
// bounded cache per career; current/unsettled records stay ordinary objects.
import {shareExclusions} from './olympus-standings.js';
import {decodeRecords,encodeRecords} from './olympus-tables.js';

const shelf=new WeakMap(),archives=new WeakMap(),samples=new WeakMap();
export const isColdField=(object,key)=>shelf.get(object)?.fields.includes(key)??false;
export function readHistoryStats(state){
  const cache=archives.get(state);
  return cache?{pages:cache.pages,cached:cache.hot.size,reads:cache.reads,chars:cache.chars}:null;
}
function fetch(cache,page){
  const recent=cache.hot.get(page);
  if(recent)return recent;
  if(cache.hot.size>=2)cache.hot.delete(cache.hot.keys().next().value);
  cache.reads++;
  const rows=decodeRecords(page.text,cache.careerId,null,true);
  cache.hot.set(page,rows);
  return rows;
}
// No closures over the input row/array. Those objects are free to be GC'd.
function cell(cache,page,row,col){
  return function(){return fetch(cache,page)[row][col];};
}
export function createShelf(careerId){
  return {careerId,pages:0,reads:0,chars:0,hot:new Map()};
}
function column(cache,page,row,key,summary){
  if(summary)return function(){return fetch(cache,page)[row][1].summary[key];};
  return function(){return fetch(cache,page)[row][key];};
}
// Move decoded detail out of live memory while each page is still local.
// The canonical, checksummed column text is the backing store, so import
// never re-encodes or materializes a second copy of the entire history.
export function foldPage(cache,path,rows,text,week){
  let fields;
  if(path==='rankings.publications')fields=['lists','partnerEvidence'];
  else if(path==='development.settledMatches')fields=['players'];
  else return;
  const page={text};
  let kept=false;
  for(let i=0;i<rows.length;i++){
    const summary=path==='development.settledMatches',record=summary?rows[i][1].summary:rows[i];
    if(summary?record.absoluteWeek>=week-2:record.week>=week-55)continue;
    if(fields.some(key=>!Object.hasOwn(record,key)))continue;
    if(!kept){cache.pages++;cache.chars+=text.length;kept=true;}
    if(fields[0]==='lists')samples.set(record,indexPublication(record));
    for(const key of fields)Object.defineProperty(record,key,{enumerable:true,configurable:false,get:column(cache,page,i,key,summary)});
    shelf.set(record,{cache,fields});
  }
}
export function bindShelf(cache,state){
  archives.set(state,cache);
  return state;
}
function indexPublication(row){
  const index=new Map();
  for(const [category,rows] of Object.entries(row.lists)){
    const ids=[],points=new Float64Array(rows.length),positions=new Array(rows.length);
    for(const [i,entry] of rows.entries()){
      ids.push(entry.entrantId);
      points[i]=entry.points;
      positions[i]=entry.position;
    }
    index.set(category,{ids,points,positions});
  }
  return index;
}
// Rank dossiers need only position + points per historical publication.
// Do not inflate all partners and every credit ID just to find a career high.
export function rankSample(publication,category,id){
  const index=samples.get(publication);
  if(!index)return publication?.lists[category]?.find(row=>row.entrantId===id);
  const col=index.get(category),i=col?.ids.indexOf(id)??-1;
  return i>=0?{position:col.positions[i],points:col.points[i]}:undefined;
}
function pack(cache,refs,fields,batch){
  for(let offset=0;offset<refs.length;offset+=batch){
    const group=refs.slice(offset,offset+batch);
    const page={text:encodeRecords(group.map(({row})=>fields.map(key=>row[key])),cache.careerId)};
    cache.pages++;cache.chars+=page.text.length;
    for(const [i,{row,install}] of group.entries()){
      const out={...row};
      if(fields.includes('lists'))samples.set(out,indexPublication(row));
      fields.forEach((key,j)=>Object.defineProperty(out,key,{enumerable:true,configurable:false,get:cell(cache,page,i,j)}));
      shelf.set(out,{cache,fields});
      install(Object.freeze(out));
    }
  }
}
export function foldHistory(state){
  const week=state.clock.absoluteWeek;
  if(week<5||!state.rankings||!state.development?.settledMatches)return state;
  const first=Object.keys(state.development.settledMatches)[0];
  let cache=archives.get(state)??shelf.get(state.development.settledMatches[first]?.summary)?.cache??
    shelf.get(state.rankings.publications[0])?.cache;
  cache??={careerId:state.careerId,pages:0,reads:0,chars:0,hot:new Map()};
  const settled={...state.development.settledMatches},publications=state.rankings.publications.slice();
  const stats=[],rank=[];
  for(const id of Object.keys(settled)){
    const record=settled[id],row=record.summary;
    if(!shelf.has(row)&&row.absoluteWeek<week-2&&Array.isArray(row.players))
      stats.push({row,install:summary=>{settled[id]={...record,summary};}});
  }
  for(let i=0;i<publications.length;i++){
    const row=publications[i]=shareExclusions(publications[i-1],publications[i]);
    if(!shelf.has(row)&&row.week<week-55&&Array.isArray(row.partnerEvidence))
      rank.push({row,install:v=>{publications[i]=v;}});
  }
  pack(cache,stats,['players'],32);
  pack(cache,rank,['lists','partnerEvidence'],2);
  const done={...state,development:{...state.development,settledMatches:settled},
    rankings:{...state.rankings,publications}};
  archives.set(done,cache);
  return done;
}
