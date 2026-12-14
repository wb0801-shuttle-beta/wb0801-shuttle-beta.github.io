// PG4 extension for exact, forward-only career histories. Never used for intake
// of arbitrary JSON. A valid PG5 base and replayable requests remain authoritative.
import {coldWorld,compressPage,expandPage,packedPage,expandedSize} from './cold-page.js';
import {parseReplayRow} from '../core/replay-row.js';
import {check,seal,verifySeal} from './incremental-contract.js';
import {encodeCheckpoint,reconstructCheckpoint} from './archive-format.js';
import {JSON_LIMITS,parseStrictJSON,digestJSON,digestSnapshot,utf8Bytes,snapshotHashBuffer} from './encoding.js';
import {BACKUP_MAX_BYTES} from './portable-backup.js';

export const PAGE_FORMAT='sd-pg4-ordered-history-v1';
// The 96 MiB encoded cap and 32 MiB single-page cap stay unchanged.
// Decoded data has a separate hard ceiling, including the uncompressed head.
const MAX_EXPANDED=2*BACKUP_MAX_BYTES;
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
  return packGroups(text(remaining),groups,coldWorld(state));
}

// Immutable row comparisons allow complete unchanged pages to retain both
// their storage bytes and SHA. Never trust an equality by key or row count.
// One implementation for wire bytes. The synchronous callers run without
// stops; the interactive path can pause only after a complete physical page.
async function drive(steps,pause) {
  for(let next=steps.next();;next=steps.next()){
    if(next.done)return next.value;
    const pending=pause();
    if(pending)await pending;
  }
}
function packGroups(...args) {
  const step=encodeSteps(false,...args).next();
  check(step.done,'unexpected page suspension');
  return step.value;
}
function* encodeSteps(sliced,hot,groups,cold=false,prior=[],record=[]) {
  const pages=[hot],layout=[];
  let total=utf8Bytes(hot),expanded=total;
  bounded(total);
  for(const [index,{map,keys,entries}] of groups.entries()){
    const start=pages.length,cache=record[index]=[];
    let first=0,bytes=2;
    function flush(end){
      if(end===first)return;
      check(pages.length<MAX_PAGES,'history page count limit');
      const old=prior[index]?.[cache.length];
      const same=old && old.cold===cold && old.bytes===bytes && old.entries.length===end-first &&
        old.entries.every((row,i)=>row===entries[first+i]&&(!map||old.keys[i]===keys[first+i]));
      let part=old;
      if(!same){
        const pieces=[];
        for(let i=first;i<end;i++)pieces.push((map?text(keys[i])+':':'')+entries[i].raw);
        const raw=(map?'{':'[')+pieces.join(',')+(map?'}':']');
        const payload=cold?compressPage(raw,bytes):raw;
        part={entries:entries.slice(first,end),keys:map?keys.slice(first,end):null,cold,bytes,payload,
          length:payload===raw?bytes:payload.length};
      }
      cache.push(part);pages.push(part.payload);
      total+=part.length-2;expanded+=bytes-2;
      first=end;bytes=2;
    }
    for(let i=0;i<entries.length;i++){
      const n=entries[i].size+(map?utf8Bytes(text(keys[i])+':'):0);
      bounded(n+2);
      if(bytes+n+1>TARGET){ flush(i); if(sliced)yield; }
      bytes+=n+(i>first?1:0);
    }
    flush(entries.length);
    if(sliced)yield;
    layout.push(pages.length-start);
    const separators=Math.max(0,pages.length-start-1);
    total+=separators;expanded+=separators;
  }
  check(total>0&&total<=BACKUP_MAX_BYTES,'history aggregate budget');
  check(expanded<=MAX_EXPANDED,'expanded history aggregate budget');
  return {format:PAGE_FORMAT,layout,pages,bytes:total};
}
// Only paths enter the wire format. These additional arrays are kept in
// page zero and at their original JSON positions for existing backups. A
// career that has never published a draw has no tournamentExecution.
const memoryPaths=paths.concat(['development.career.settlement.receipts',
  'registration.receipts','development.tournamentExecution.bindings',
  'development.tournamentExecution.projects','development.career.entities.history',
  'development.career.entities.registrations'].map(s=>s.split('.')));
const tree=new Map(),encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
for (const [i,path] of memoryPaths.entries()) {
  let branch=tree;
  for (const key of path.slice(0,-1)) {
    if(!branch.has(key))branch.set(key,new Map());
    branch=branch.get(key);
  }
  branch.set(path.at(-1),i);
}

// Emit the exact JSON.stringify order and escaping. Hot spans and separators
// never split a string literal. Members come from a JSON round trip, not a
// user-supplied proof, object identity or a caller's serialized cache.
function assemble(state,groups) {
  const parts=[];
  let span='';
  function flush() {
    if(span) parts.push(encoder.encode(span));
    span='';
  }
  function visit(item,branch){
    span+='{';
    let comma=false;
    for(const key of Object.keys(item)){
      const node=branch.get(key);
      const nested=node instanceof Map && item[key] && typeof item[key]==='object' && !Array.isArray(item[key]);
      const group=typeof node==='number' ? groups[node] : null;
      const raw=nested||group ? null : text(item[key]);
      if(raw===undefined)continue;
      if(comma)span+=',';
      span+=text(key)+':';
      comma=true;
      if(nested)visit(item[key],node);
      else if(!group)span+=raw;
      else {
        const {map,keys,entries}=group;
        span+=map?'{':'[';
        flush();
        for(let i=0;i<entries.length;i++){
          if(i)parts.push(',');
          if(map)parts.push(encoder.encode(text(keys[i])+':'));
          parts.push(entries[i].bytes);
        }
        span+=map?'}':']';
      }
    }
    span+='}';
  }
  visit(state,tree);
  flush();
  return parts;
}

// Capture detached bytes only. Most imports never materialize the legacy
// string. An earlier packet remains readable even after sibling writes/drop.
function deferredText(parts) {
  let serialized;
  return () => {
    if (parts) {
      serialized=parts.map(part=>part===','?',':decoder.decode(part)).join('');
      parts=undefined;
    }
    return serialized;
  };
}

// One private replay window per latest-only engine. A session never supplies
// cache data. Only a newly verified local handle can be resumed; a sibling,
// re-open, interrupted write or stale descendant goes through the normal decoder.
// Guarding by sequence, revision or a backup's self-declared digest is unsafe.
export function createReplayWindow() {
  const rows=new WeakMap(),pending=new WeakMap();
  let current, timer, hash;
  function drop() { current=timer=hash=undefined; }
  // A canonical JSON round trip matters here: unnormalised objects can retain
  // aliases, negative zero or undefined members across a durable boundary.
  function member(value,paged) {
    const known=rows.get(value);
    if (known) return known;
    const raw=text(value);
    check(typeof raw==='string','invalid history member');
    const parsed=parseReplayRow(raw);
    const bytes=encoder.encode(raw);
    const result=paged?
      {parsed,raw,size:bytes.length,get bytes(){return encoder.encode(raw);}}:
      {parsed,bytes,size:bytes.length,get raw(){return decoder.decode(bytes);}};
    if (parsed && typeof parsed==='object') rows.set(parsed,result);
    return result;
  }
  function resume(handle) {
    if (!current || current.handle!==handle) return;
    const state=JSON.parse(current.hot);
    for (const [i,path] of memoryPaths.entries()) {
      const name=path.at(-1),stream=current.streams[i];
      if(!stream)continue;
      parentOf(state,path,false)[name]=name==='loads'?{...stream}:stream.slice();
    }
    return state;
  }
  async function prepare(state,paged,pause) {
    const last=current;
    const remaining={...state},streams=[],groups=[];
    let pageZero;
    for (const [i,path] of memoryPaths.entries()) {
      // The exact eight on-disk streams have been stripped at this point.
      if(paged && i===paths.length)pageZero=text(remaining);
      if(i>=paths.length && !Array.isArray(path.reduce((obj,key)=>obj?.[key],state)))continue;
      const owner=parentOf(remaining,path,true),name=path.at(-1),source=owner[name];
      const map=name==='loads';
      check(source && (map?Object.getPrototypeOf(source)===Object.prototype:Array.isArray(source)),'invalid history stream');
      owner[name]=map?{}:[];
      const keys=Object.keys(source);
      let entries;
      if(pause&&paged){
        entries=[];
        for(let n=0;n<keys.length;n++){
          entries.push(member(source[keys[n]],paged));
          if(n%8===0){ const pending=pause(); if(pending)await pending; }
        }
      }else entries=keys.map(key=>member(source[key],paged));
      const normalized=map?Object.fromEntries(keys.map((k,i)=>[k,entries[i].parsed])):entries.map(e=>e.parsed);
      streams[i]=normalized;
      groups[i]={map,keys,entries};
    }
    const hot=text(remaining);
    const publications=streams[paths.findIndex(p=>p.at(-1)==='publications')];
    const previous=last?.publications;
    const publicationDigest=previous && previous.length===publications.length &&
      previous.every((p,i)=>p===publications[i])?last.publicationDigest:await digestJSON('publications',state.rankings.publications);
    let snapshot,digest,pageIndex,materialize,segments;
    if (paged) {
      // Same ordered pages as encodePages, with exact local row bytes. Neither a
      // backup nor a durable read can enter with cached hashes or lengths.
      hash=undefined;
      segments=[];
      const args=[pageZero,groups.slice(0,paths.length),coldWorld(state),last?.segments,segments];
      snapshot=pause?await drive(encodeSteps(true,...args),pause):packGroups(...args);
      const {pages,layout,bytes}=snapshot;
      const hashes=[];
      for (const [i,page] of pages.entries()) {
        hashes.push(last?.pageIndex?.pages[i]===page?last.pageIndex.hashes[i]:await digestSnapshot(page));
      }
      digest=await digestJSON(PAGE_FORMAT,{layout,bytes,hashes});
      pageIndex={pages:[...pages],hashes};
    } else {
      const parts=assemble(state,groups);
      hash??=snapshotHashBuffer();
      digest=await hash(parts);
      materialize=deferredText(parts);
    }
    const result=materialize ? {get snapshot(){return materialize();},digest,publicationDigest} : {snapshot,digest,publicationDigest};
    pending.set(result,{hot,streams,publications,publicationDigest,pageIndex,segments});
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
// Only deeply immutable, reconstructed local packets qualify. Other
// callers, external bytes and mutable packets always pay the full digest.
const sealedDigests=new WeakMap();
export async function digestPages(snapshot){
  if(sealedDigests.has(snapshot))return sealedDigests.get(snapshot);
  const {layout,pages,bytes}=snapshot;
  check(measure(snapshot)===bytes,'history aggregate differs');
  const hashes=[];
  // At most one page is UTF-8 encoded for the digest at any time.
  for(const page of pages)hashes.push(await digestSnapshot(page));
  return digestJSON(PAGE_FORMAT,{layout,bytes,hashes});
}
// Only local, canonical sealed history pages can take this fast route. Exact
// JSON round trip forbids duplicate keys, nonfinite numbers, whitespace and
// alternate encodings. Escaped Unicode goes through the original validator;
// otherwise a well-formed source cannot decode to unpaired surrogates.
// Verify nesting before constructing the result, ignoring braces in strings.
function exactPage(page,maxDepth){
  if(!page.isWellFormed()||page.includes('\\u')){
    const value=parseStrictJSON(page,{maxDepth});
    check(text(value)===page,'non-exact history page');
    return value;
  }
  let inString=false,depth=0;
  for(let i=0;i<page.length;i++){
    const c=page.charCodeAt(i);
    if(c===34)inString=!inString;
    else if(inString){if(c===92)i++;}
    else if(c===91||c===123)check(++depth<=maxDepth,'JSON exceeds depth limit');
    else if(c===93||c===125)depth--;
  }
  const value=JSON.parse(page);
  check(text(value)===page,'non-exact history page');
  return value;
}
export function decodePages(snapshot,verified=false){
  const step=decodeSteps(snapshot,verified,false).next();
  check(step.done,'unexpected decode suspension');
  return step.value;
}
export const decodeForeground=(snapshot,pause,verified=false)=>drive(decodeSteps(snapshot,verified,true),pause);
function* decodeSteps(snapshot,verified,sliced){
  const {layout,pages,bytes}=snapshot;
  if(!verified&&!sealedDigests.has(snapshot))check(measure(snapshot)===bytes,'history aggregate differs');
  const state=verified?JSON.parse(pages[0]):exactPage(pages[0],JSON_LIMITS.maxDepth);
  const cold=coldWorld(state);
  let allowance=MAX_EXPANDED-bytes;
  // Bound the whole inflated view before allocating the first cold block.
  let extra=0;
  for(const page of pages)if(packedPage(page)){
    check(cold,'unexpected compressed history');
    extra+=expandedSize(page,MAX_EXPANDED)-page.length;
    check(extra<=allowance,'expanded history aggregate budget');
  }
  const load=(page,depth)=>{
    if(packedPage(page)){
      check(cold,'unexpected compressed history');
      const {raw,extra}=expandPage(page,allowance);
      allowance-=extra;
      page=raw;
    }
    return verified?JSON.parse(page):exactPage(page,JSON_LIMITS.maxDepth-depth);
  };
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
      if(sliced)yield;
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
  const snapshot=Object.freeze({format:PAGE_FORMAT,layout:Object.freeze([...layout]),pages:Object.freeze(pages),bytes});
  const digest=await digestPages(snapshot);
  check(digest===header.snapshotDigest,'history digest mismatch');
  sealedDigests.set(snapshot,digest);
  decodePages(snapshot); // strict JSON and schema across the sealed boundaries
  return {id,header,snapshot};
}
