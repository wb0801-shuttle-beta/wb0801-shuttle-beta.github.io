// PG4 extension for exact, forward-only career histories. Never used for intake
// of arbitrary JSON. A valid PG5 base and replayable requests remain authoritative.
import {parseReplayRow} from '../core/replay-row.js';
import {check,seal,verifySeal} from './incremental-contract.js';
import {encodeCheckpoint,reconstructCheckpoint} from './archive-format.js';
import {JSON_LIMITS,parseStrictJSON,digestJSON,digestSnapshot,utf8Bytes} from './encoding.js';
import {BACKUP_MAX_BYTES} from './portable-backup.js';

export const PAGE_FORMAT='sd-pg4-ordered-history-v1';
const TARGET=512*1024, MAX_PAGES=4096;
// Fixed paths are part of the format. Do not follow paths supplied by a file.
// All other fields and the original positions of these keys stay in the hot page.
const paths=['receipts','development.loads','development.development.receipts',
  'development.career.entities.matches','draws','rankings.publications',
  'rankings.settlements','registration.entries'].map(s=>s.split('.'));
const text=JSON.stringify;
const bounded=n=>check(Number.isSafeInteger(n)&&n>0&&n<=JSON_LIMITS.maxBytes,'history page byte limit');
function parentOf(state,path,copy){
  let at=state;
  for(const key of path.slice(0,-1)){
    check(at && Object.hasOwn(at,key) && at[key] && !Array.isArray(at[key]),'missing history path');
    if(copy)at[key]={...at[key]};
    at=at[key];
  }
  return at;
}

export function encodePages(state){
  const remaining={...state},groups=[];
  for(const path of paths){
    const at=parentOf(remaining,path,true),name=path.at(-1),rows=at[name];
    const map=name==='loads';
    check(rows && (map?Object.getPrototypeOf(rows)===Object.prototype:Array.isArray(rows)),'invalid history stream');
    at[name]=map?{}:[];
    const keys=Object.keys(rows);
    const entries=keys.map(k=>{
      const raw=text(rows[k]);
      check(typeof raw==='string','invalid history member');
      return {raw,size:utf8Bytes(raw)};
    });
    groups.push({map,keys,entries});
  }
  return packGroups(text(remaining),groups);
}

function packGroups(hot,groups){
  const pages=[hot],layout=[];
  let total=utf8Bytes(hot);
  bounded(total);
  for(const {map,keys,entries} of groups){
    const start=pages.length;
    let pieces=[],bytes=2;
    function flush(){
      if(pieces.length){
        check(pages.length<MAX_PAGES,'history page count limit');
        pages.push((map?'{':'[')+pieces.join(',')+(map?'}':']'));
        total+=bytes-2;
        pieces=[];bytes=2;
      }
    }
    for(const [i,{raw,size}] of entries.entries()){
      const prefix=map?text(keys[i])+':':'';
      const n=map?size+utf8Bytes(prefix):size;
      bounded(n+2);
      if(bytes+n+1>TARGET)flush();
      bytes+=n+(pieces.length?1:0);
      pieces.push(prefix+raw);
    }
    flush();
    layout.push(pages.length-start);
    total+=Math.max(0,pages.length-start-1);
  }
  check(total>0&&total<=BACKUP_MAX_BYTES,'history aggregate budget');
  return {format:PAGE_FORMAT,layout,pages,bytes:total};
}

// Only the eight existing on-disk paths are special. Walk their common
// ancestors in JS property order, splicing exact JSON member bytes rather
// than serializing the entire growing season again. No value-dependent
// placeholders: even a user string spelling a history path is literal data.
const tree=new Map();
for (const [i,path] of paths.entries()) {
  let branch=tree;
  for (const key of path.slice(0,-1)) {
    if(!branch.has(key))branch.set(key,new Map());
    branch=branch.get(key);
  }
  branch.set(path.at(-1),i);
}
function assemble(state,groups) {
  const pieces=[];
  function visit(item,branch){
    pieces.push('{');
    let comma=false;
    for(const key of Object.keys(item)){
      const node=branch.get(key);
      const raw=node===undefined ? text(item[key]) : null;
      if(raw===undefined)continue;
      if(comma)pieces.push(',');
      pieces.push(text(key),':');
      comma=true;
      if(node===undefined)pieces.push(raw);
      else if(node instanceof Map)visit(item[key],node);
      else {
        const {map,keys,entries}=groups[node];
        pieces.push(map?'{':'[');
        for(let i=0;i<entries.length;i++){
          if(i)pieces.push(',');
          if(map)pieces.push(text(keys[i]),':');
          pieces.push(entries[i].raw);
        }
        pieces.push(map?'}':']');
      }
    }
    pieces.push('}');
  }
  visit(state,tree);
  return pieces.join('');
}

// One private replay window per latest-only engine. A session never supplies
// cache data. Only a newly verified local handle can be resumed; a sibling,
// re-open, interrupted write or stale descendant goes through the normal decoder.
// Guarding by sequence, revision or a backup's self-declared digest is unsafe.
export function createReplayWindow() {
  const rows=new WeakMap(),pending=new WeakMap();
  let current, timer;
  function drop() { current=timer=undefined; }
  // A canonical JSON round trip matters here: unnormalised objects can retain
  // aliases, negative zero or undefined members across a durable boundary.
  function member(value) {
    const known=rows.get(value);
    if (known) return known;
    const raw=text(value);
    check(typeof raw==='string','invalid history member');
    const parsed=parseReplayRow(raw);
    const result={parsed,raw,size:utf8Bytes(raw)};
    if (parsed && typeof parsed==='object') rows.set(parsed,result);
    return result;
  }
  function resume(handle) {
    if (!current || current.handle!==handle) return;
    const state=JSON.parse(current.hot);
    for (const [i,path] of paths.entries()) {
      const name=path.at(-1),stream=current.streams[i];
      parentOf(state,path,false)[name]=name==='loads'?{...stream}:stream.slice();
    }
    if(current.settled)state.development.career.settlement.receipts=current.settled.slice();
    return state;
  }
  async function prepare(state,paged) {
    const last=current;
    const remaining={...state},streams=[],groups=[];
    for (const path of paths) {
      const owner=parentOf(remaining,path,true),name=path.at(-1),source=owner[name];
      const map=name==='loads';
      check(source && (map?Object.getPrototypeOf(source)===Object.prototype:Array.isArray(source)),'invalid history stream');
      owner[name]=map?{}:[];
      const keys=Object.keys(source);
      const entries=keys.map(key=>member(source[key]));
      const normalized=map?Object.fromEntries(keys.map((k,i)=>[k,entries[i].parsed])):entries.map(e=>e.parsed);
      streams.push(normalized);
      groups.push({map,keys,entries});
    }
    // M1 receipts remain inside page zero on disk. In memory we can retain
    // detached, immutable members so a verified ruling does not have to replay
    // every shuttle of the match on every subsequent week opening.
    const source=remaining.development.career.settlement;
    let settled;
    if(Array.isArray(source?.receipts)){
      settled=source.receipts.map(row=>member(row).parsed);
      remaining.development.career.settlement={...source,receipts:[]};
    }
    const hot=text(remaining);
    const publications=streams[paths.findIndex(p=>p.at(-1)==='publications')];
    const previous=last?.publications;
    const publicationDigest=previous && previous.length===publications.length &&
      previous.every((p,i)=>p===publications[i])?last.publicationDigest:await digestJSON('publications',state.rankings.publications);
    let snapshot,digest,pageIndex;
    if (paged) {
      // Same ordered pages as encodePages, with exact local row bytes. Neither a
      // backup nor a durable read can enter with cached hashes or lengths.
      if(settled)remaining.development.career.settlement=source;
      snapshot=packGroups(settled?text(remaining):hot,groups);
      const {pages,layout,bytes}=snapshot;
      const hashes=[];
      for (const [i,page] of pages.entries()) {
        hashes.push(last?.pageIndex?.pages[i]===page?last.pageIndex.hashes[i]:await digestSnapshot(page));
      }
      digest=await digestJSON(PAGE_FORMAT,{layout,bytes,hashes});
      pageIndex={pages:[...pages],hashes};
    } else {
      snapshot=assemble(state,groups);
      digest=await digestSnapshot(snapshot);
    }
    const result={snapshot,digest,publicationDigest};
    pending.set(result,{hot,streams,settled,publications,publicationDigest,pageIndex});
    return result;
  }
  function remember(handle,result) {
    const data=pending.get(result);
    check(data,'unknown replay window');
    pending.delete(result);
    current={...data,handle};
    // The editable view already has a detached copy. Never pin another
    // season of decoded data for the rest of its lifetime after a burst.
    clearTimeout(timer);
    timer=setTimeout(drop,4000);
    timer.unref?.();
  }
  return {resume,prepare,remember};
}

function measure({format,layout,pages}){
  check(format===PAGE_FORMAT&&Array.isArray(layout)&&layout.length===paths.length&&
    layout.every(n=>Number.isSafeInteger(n)&&n>=0)&&Array.isArray(pages)&&pages.length<=MAX_PAGES&&
    layout.reduce((s,n)=>s+n,1)===pages.length,'history page layout');
  let bytes=0;
  for(const [i,s] of pages.entries()){
    check(typeof s==='string'&&s.length<=JSON_LIMITS.maxBytes,'history page byte limit');
    const n=utf8Bytes(s);bounded(n);
    bytes+=i?n-2:n;
  }
  for(const count of layout)bytes+=Math.max(0,count-1);
  check(bytes>0&&bytes<=BACKUP_MAX_BYTES,'history aggregate budget');
  return bytes;
}
export async function digestPages(snapshot){
  const {layout,pages,bytes}=snapshot;
  check(measure(snapshot)===bytes,'history aggregate differs');
  const hashes=[];
  // At most one page is UTF-8 encoded for the digest at any time.
  for(const page of pages)hashes.push(await digestSnapshot(page));
  return digestJSON(PAGE_FORMAT,{layout,bytes,hashes});
}
export function decodePages(snapshot,verified=false){
  const {layout,pages,bytes}=snapshot;
  if(!verified)check(measure(snapshot)===bytes,'history aggregate differs');
  const load=(page,depth)=>{
    if(verified)return JSON.parse(page);
    const data=parseStrictJSON(page,{maxDepth:JSON_LIMITS.maxDepth-depth});
    check(text(data)===page,'non-exact history page');
    return data;
  };
  const state=load(pages[0],0);
  let index=1;
  for(const [i,path] of paths.entries()){
    const name=path.at(-1),map=name==='loads',at=parentOf(state,path,false),rows=at[name];
    check((map?text(rows)==='{}':Array.isArray(rows)&&!rows.length),'nonempty history placeholder');
    for(let j=0;j<layout[i];j++){
      const group=load(pages[index++],path.length);
      check(group&&(map?Object.getPrototypeOf(group)===Object.prototype:Array.isArray(group))&&Object.keys(group).length,'invalid history page');
      if(map){
        for(const k of Object.keys(group)){
          check(!Object.hasOwn(rows,k),'duplicate history member');
          Object.defineProperty(rows,k,{value:group[k],writable:true,enumerable:true,configurable:true});
        }
      }else for(const row of group)rows.push(row);
    }
  }
  return state;
}

export async function writePages(key,slot,{id,header,snapshot}){
  const {pages,layout,bytes}=snapshot;
  check(header.snapshotDigest===await digestPages(snapshot),'wrong history digest');
  const parts=[],chunks=new Map();
  for(const [index,page] of pages.entries()){
    const packet=await encodeCheckpoint(key,slot,{id,header:{index},snapshot:page});
    parts.push(packet.manifest);
    for(const [hash,part] of packet.chunks){
      const old=chunks.get(hash);
      check(!old||(old.length===part.length&&old.every((b,i)=>b===part[i])),'history chunk collision');
      if(!old)chunks.set(hash,part);
    }
  }
  const manifest=await seal(key,PAGE_FORMAT,{version:PAGE_FORMAT,id,slot,header,layout,bytes,parts});
  return {manifest,chunks:[...chunks]};
}
export async function readPages(key,slot,id,signed,load){
  check(await verifySeal(key,PAGE_FORMAT,signed)&&signed.body.version===PAGE_FORMAT&&
    signed.body.slot===slot&&signed.body.id===id,'invalid sealed history root');
  const {parts,layout,bytes,header}=signed.body;
  check(Array.isArray(parts)&&parts.length>0&&parts.length<=MAX_PAGES&&
    parts.reduce((total,p)=>total+p.body.bytes,0)<=BACKUP_MAX_BYTES+parts.length*2,'history allocation budget');
  const pages=[];
  for(const [index,part] of parts.entries()){
    const page=await reconstructCheckpoint(key,slot,id,part,load);
    check(page.header.index===index,'wrong history page position');
    pages.push(page.snapshot);
  }
  const snapshot={format:PAGE_FORMAT,layout,pages,bytes};
  check(await digestPages(snapshot)===header.snapshotDigest,'history digest mismatch');
  decodePages(snapshot); // strict JSON and schema across the sealed boundaries
  return {id,header,snapshot};
}
