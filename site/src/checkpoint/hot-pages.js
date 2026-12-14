// PG4 extension for exact, forward-only career histories. Never used for intake
// of arbitrary JSON. A valid PG5 base and replayable requests remain authoritative.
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
  const remaining={...state},pages=[null],layout=[];
  for(const path of paths){
    const at=parentOf(remaining,path,true),name=path.at(-1),rows=at[name];
    const map=name==='loads';
    check(rows && (map?Object.getPrototypeOf(rows)===Object.prototype:Array.isArray(rows)),'invalid history stream');
    at[name]=map?{}:[];
    const start=pages.length;
    let pieces=[],bytes=2;
    function flush(){
      if(pieces.length){
        check(pages.length<MAX_PAGES,'history page count limit');
        pages.push((map?'{':'[')+pieces.join(',')+(map?'}':']'));
        pieces=[];bytes=2;
      }
    }
    for(const k of Object.keys(rows)){
      const value=text(rows[k]);
      check(typeof value==='string','invalid history member');
      const entry=map?text(k)+':'+value:value,n=utf8Bytes(entry);
      bounded(n+2);
      if(bytes+n+1>TARGET)flush();
      bytes+=n+(pieces.length?1:0);
      pieces.push(entry);
    }
    flush();
    layout.push(pages.length-start);
  }
  pages[0]=text(remaining);
  const meta={format:PAGE_FORMAT,layout,pages};
  return {...meta,bytes:measure(meta)};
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
