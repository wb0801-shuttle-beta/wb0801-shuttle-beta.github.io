import {packStandings,unpackStandings} from './olympus-standings.js';
import {indexEffects} from './olympus-growth-index.js';
// Isolated Olympus direct saves. The fixed schema controls every property
// written by this decoder. A save is data, not a list of engine invocations.
// SHA-256 protects against accidental corruption, not deliberate re-signing.
import {foldPage,createShelf,bindShelf,isColdField} from './olympus-cold.js';
import {encodeRecords,decodeRecords} from './olympus-tables.js';
import {compactCareer,restoreResults} from './olympus-results.js';
import {validateDevelopmentSnapshot} from '../training/development-week.js';
import {isToken} from '../core/identity.js';
import {digestText,parseStrictJSON,utf8Bytes,JSON_LIMITS} from './encoding.js';
import {BACKUP_MAX_BYTES} from './portable-backup.js';

export const OLYMPUS_FORMAT='olympus-direct-1';
const HASH=/^[0-9a-f]{64}$/;
const rawLimit=JSON_LIMITS.maxBytes;
const maxManifest=4*1024*1024, maxPages=16384;
// Bound one input block, total wire size and aggregate expansion separately.
// Keep PG5's existing wire limit. Do not concatenate the expanded pages.
const expandedLimit=192*1024*1024;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const requireOk=(ok,text)=>{if(!ok)throw new RangeError('Olympus '+text);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Only fully frozen rows sealed inside this module qualify for fast page
// reuse. Any unknown reference (including an ordinary shallow freeze) is
// re-packed and checked. Cache lifetime is identical to its parent archive.
const frozen=new WeakSet(),reuse=new WeakMap();
// Seal the whole subtree; only track reusable roots rather than retaining
// WeakSet bookkeeping for every historical scalar array and pair.
export function protectResults(value,depth=0){
  if(!value||typeof value!=='object'||frozen.has(value))return value;
  if(Array.isArray(value)){
    for(let i=0;i<value.length;i++)protectResults(value[i],depth+1);
  }else{
    for(const k in value)if(Object.hasOwn(value,k)&&!isColdField(value,k))protectResults(value[k],depth+1);
  }
  if(depth<=5)frozen.add(value);
  return Object.freeze(value);
}
function unchanged(prior,part,map){
  if(!prior||prior.part.length!==part.length)return false;
  return part.every((v,i)=>map?v[0]===prior.part[i][0]&&v[1]===prior.part[i][1]:v===prior.part[i]);
}
const schema=[
  ['receipts',192],['registration.entries',192],['registration.receipts',256],
  ['registration.editions',52],['registration.slots',128],
  ['development.development.receipts',4],['development.development.athletes',256],
  ['development.settledMatches',48,true],['development.loads',8,true],
  ['development.career.settlement.receipts',384],['development.career.settlement.tasks',256],
  ['development.career.entities.matches',256],['development.career.entities.registrations',256],
  ['development.career.entities.history',256],['development.career.entities.events',128],
  ['development.career.entities.athletes',256],['development.career.entities.contracts',256],
  ['development.career.entities.pairs',256],['development.tournamentExecution.projects',128],
  ['development.tournamentExecution.bindings',128],['draws',8],['teamCompetitions',4],
  ['rankings.settlements',8],['rankings.publications',4],['rankings.adjustments',256],
  ['world.fields',128],['world.population',52],['program.finance.entries',256]
].map(([path,size,map=false])=>({path:path.split('.'),size,map}));
const standings=schema.findIndex(spec=>spec.path.join('.')==='rankings.publications');
const read=(state,path)=>path.reduce((o,k)=>o?.[k],state);
function replace(root,path,v) {
  const [first,...tail]=path;
  return {...root,[first]:tail.length?replace(root[first],tail,v):v};
}
// One-time PG5 migration compares every persisted value, including order,
// without assembling two copies of an entire long career as JSON strings.
export function sameSnapshotState(a,b){
  let left=a,right=b;
  for(const {path,size,map} of schema){
    const l=read(a,path),r=read(b,path);
    if(!l&&!r)continue;
    if(!l||!r||Array.isArray(l)===map||Array.isArray(r)===map)return false;
    const x=map?Object.entries(l):l,y=map?Object.entries(r):r;
    if(x.length!==y.length)return false;
    for(let i=0;i<x.length;i+=size)if(!same(x.slice(i,i+size),y.slice(i,i+size)))return false;
    left=replace(left,path,map?{}:[]);
    right=replace(right,path,map?{}:[]);
  }
  return same(left,right);
}
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  n=>n.toString(16).padStart(2,'0')).join('');
async function transform(input,decodeLength){
  const stream=decodeLength===undefined?new CompressionStream('gzip'):new DecompressionStream('gzip');
  const reader=new Blob([input]).stream().pipeThrough(stream).getReader();
  const limit=decodeLength??rawLimit;
  const chunks=[];let size=0;
  try {
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();throw new RangeError('Olympus block exceeds limit');}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  if(decodeLength!==undefined)requireOk(size===decodeLength,'truncated block');
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const part of chunks){bytes.set(part,offset);offset+=part.length;}
  return bytes;
}
function assertLayout(manifest) {
  const {version,sequence,week,revision,pages}=manifest;
  requireOk(version===OLYMPUS_FORMAT&&Number.isSafeInteger(sequence)&&sequence>=0&&
    Number.isSafeInteger(week)&&week>0&&isToken(revision)&&Array.isArray(pages)&&pages.length>0&&
    pages.length<=maxPages&&utf8Bytes(JSON.stringify(manifest))<=maxManifest,'manifest capacity');
  let last=-2,expanded=0,wire=0,references=0;
  for(const [index,page] of pages.entries()){
    const {field,count,raw,size,key}=page;
    if(page.codec==='ranked-inactive1'){
      requireOk(field===standings&&Number.isSafeInteger(page.references)&&page.references>=0&&
        (references+=page.references)<=4_194_304,'ranking reference capacity');
    }else requireOk(page.codec===undefined||page.codec==='columns1','unknown table version');
    requireOk(Number.isSafeInteger(field)&&field<schema.length&&
      (index===0?field===-1:field>=0&&field>=last)&&Number.isSafeInteger(count)&&
      count>0&&count<=(schema[field]?.size??1)&&HASH.test(key)&&
      [raw,size].every(n=>Number.isSafeInteger(n)&&n>0&&n<=rawLimit),'invalid page layout');
    expanded+=raw;wire+=4*Math.ceil(size/3)+1;last=field;
  }
  requireOk(expanded<=expandedLimit&&wire+utf8Bytes(JSON.stringify(manifest))+256<=BACKUP_MAX_BYTES,'archive exceeds capacity');
}
const rootId=manifest=>digestText(OLYMPUS_FORMAT,JSON.stringify(manifest));
export async function makeSnapshot(state,descriptor,previous){
  state=compactCareer(state);
  let hot=state;
  const data=[],cache=new Map(),old=reuse.get(previous);
  for(const [field,{path,size,map}] of schema.entries()){
    const rows=read(state,path);
    if(!rows)continue;
    const values=map?Object.entries(rows):rows;
    requireOk(Array.isArray(values),'invalid list');
    hot=replace(hot,path,map?{}:[]);
    for(let i=0;i<values.length;i+=size){
      const part=values.slice(i,i+size);
      data.push({field,count:part.length,part,offset:i,map,before:field===standings?values[i-1]:undefined});
    }
  }
  data.unshift({field:-1,count:1,part:hot});
  const blocks=new Map(),pages=[];
  const lookup=new Map(previous?.manifest.pages.map(p=>[p.digest,p]));
  for(const {field,count,part,offset,map,before} of data){
    const address=field+':'+offset;
    const saved=old?.get(address);
    if(field>=0&&unchanged(saved,part,map)&&saved.before===before&&
        (field!==standings||saved.page.codec==='ranked-inactive1')){
      pages.push(saved.page);blocks.set(saved.page.key,saved.bytes);cache.set(address,saved);
      continue;
    }
    const table=field===standings?packStandings(before,part):null;
    const bytes=encoder.encode(field===-1?JSON.stringify(part):encodeRecords(table?.rows??part,state.careerId));
    requireOk(bytes.length<=rawLimit,'block exceeds capacity');
    const digest=await hash(bytes),prior=lookup.get(digest);
    const encoded=prior?previous.blocks.get(prior.key):await transform(bytes);
    const key=prior?.key??await hash(encoded);
    blocks.set(key,encoded);
    const layout=field===-1?{}:table?{codec:'ranked-inactive1',references:table.references}:{codec:'columns1'};
    const page={field,count,raw:bytes.length,size:encoded.length,key,digest,...layout};
    pages.push(page);
    if(field>=0&&(!before||frozen.has(before))&&part.every(v=>frozen.has(map?v[1]:v)))
      cache.set(address,{part,page,before,bytes:encoded});
  }
  const manifest={version:OLYMPUS_FORMAT,descriptor,careerId:state.careerId,revision:state.revision,
    week:state.clock.absoluteWeek,sequence:state.receipts.length,pages};
  assertLayout(manifest);
  const result={id:await rootId(manifest),manifest,blocks};
  reuse.set(result,cache);
  return result;
}
function validateState(state,manifest,genesis){
  const {week,sequence,careerId,revision}=manifest;
  requireOk(state.careerId===careerId&&genesis.careerId===careerId&&state.worldId===genesis.worldId&&
    state.version===genesis.version&&state.clock.absoluteWeek===week&&
    state.receipts.length===sequence&&state.revision===revision&&
    same(state.development.career.settlement.seedContext,genesis.development.career.settlement.seedContext),
    'incompatible origin or clock');
  const tx=new Set(),revisions=new Set([genesis.revision]);
  let parent=genesis.revision;
  for(const row of state.receipts) {
    requireOk(row.parentRevision===parent&&isToken(row.revision)&&isToken(row.transactionId)&&
      !tx.has(row.transactionId)&&!revisions.has(row.revision),'broken ancestry');
    tx.add(row.transactionId);revisions.add(row.revision);parent=row.revision;
  }
  requireOk(parent===revision,'head mismatch');
  restoreResults(state);
  // Admit the immutable core once, including its strict M1 cursor checks.
  // Never rerun obsolete closed rally machines as part of this admission.
  protectResults(state.development.career);
  validateDevelopmentSnapshot(state.development,{verifyTaskReplay:false,checkCareerReplay:true});
}
export async function readSnapshot(archive,genesis,{cold=true}={}){
  const {manifest,id,blocks}=archive;
  assertLayout(manifest);
  requireOk(id===await rootId(manifest),'manifest checksum');
  let state;
  const shelf=createShelf(manifest.careerId),shared=new Map();
  for(const {field,count,raw,size,key,digest,codec,references} of manifest.pages){
    const bytes=blocks.get(key);
    requireOk(bytes instanceof Uint8Array&&bytes.length===size&&await hash(bytes)===key,'block checksum');
    const inflated=await transform(bytes,raw);
    requireOk(HASH.test(digest)&&await hash(inflated)===digest,'content checksum');
    const text=decoder.decode(inflated);
    const fieldName=field<0?'':schema[field].path.join('.');
    const strip=cold&&codec&&['rankings.publications','development.settledMatches'].includes(fieldName);
    const sealed=cold&&codec&&!strip;
    let value=codec?decodeRecords(text,manifest.careerId,shared,sealed):JSON.parse(text);
    if(sealed&&fieldName==='development.development.receipts'){
      value=value.map(receipt=>{
        const effects=indexEffects(receipt.effects);
        return effects===receipt.effects?receipt:Object.freeze({...receipt,effects:Object.freeze(effects)});
      });
    }
    // Exact engine JSON (unique keys, no non-finite numbers, no user-
    // supplied paths). Reject prototype keys before applying any map.
    if(!codec)requireOk(JSON.stringify(value)===text&&!/"(?:__proto__|constructor|prototype)":/.test(text),'invalid JSON');
    if(field===-1){
      state=value;
      for(const {path,map} of schema){
        const row=read(state,path);
        if(row!==undefined)requireOk(same(row,map?{}:[]),'nonempty placeholder');
      }
      continue;
    }
    const {path,map}=schema[field],dest=read(state,path);
    requireOk(dest&&Array.isArray(value)&&value.length===count,'page type');
    if(codec==='ranked-inactive1'){
      value=unpackStandings(dest.at(-1),value,references);
      // Copy only references for repeated immutable inactive records.
      for(const row of value)for(const item of row.inactive)protectResults(item,5);
    }
    if(strip)foldPage(shelf,fieldName,value,text,manifest.week);
    if(cold)for(const entry of value){
      const row=map?entry[1]:entry;
      if(sealed&&row&&typeof row==='object')frozen.add(row);
      else protectResults(row,5);
    }
    if(map)for(const [k,v] of value){
      requireOk(typeof k==='string'&&k.startsWith('match:')&&!Object.hasOwn(dest,k),'invalid match key');
      dest[k]=v;
    }
    else dest.push(...value);
  }
  validateState(state,manifest,genesis);
  if(!cold)return state;
  const out=protectResults(bindShelf(shelf,state));
  // The hashes checked above prove identity with these exact byte ranges.
  // Bind those ranges to immutable shells so the first post-restart commit
  // does not materialize archived match details to hash them a second time.
  let values,offset,field=-1;
  const cache=new Map();
  for(const p of manifest.pages){
    if(p.field===-1)continue;
    if(p.field!==field){
      field=p.field;offset=0;
      const spec=schema[field],v=read(out,spec.path);
      values=spec.map?Object.entries(v):v;
    }
    const part=values.slice(offset,offset+p.count);
    if(p.codec)cache.set(field+':'+offset,{page:p,part,bytes:blocks.get(p.key),
      before:field===standings?values[offset-1]:undefined});
    offset+=p.count;
  }
  reuse.set(archive,cache);
  return out;
}

function toBase64(bytes){
  let s='';
  for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(s);
}
export async function exportSnapshot({manifest,id,blocks}){
  assertLayout(manifest);
  requireOk(id===await rootId(manifest),'manifest checksum');
  const lines=[JSON.stringify({id,manifest})];
  for(const p of manifest.pages){
    const bytes=blocks.get(p.key);
    requireOk(bytes?.length===p.size&&p.key===await hash(bytes),'block checksum');
    lines.push(toBase64(bytes));
  }
  const wire=lines.join('\n');
  requireOk(utf8Bytes(wire)<=BACKUP_MAX_BYTES,'capacity');
  return wire;
}
export async function parseSnapshot(text,descriptor){
  requireOk(typeof text==='string'&&text.length<=BACKUP_MAX_BYTES,'capacity');
  const header=text.indexOf('\n');
  requireOk(header>0&&header<=maxManifest+256,'bad header');
  const {id,manifest}=parseStrictJSON(text.slice(0,header),{maxBytes:maxManifest+256});
  assertLayout(manifest);
  requireOk(same(manifest.descriptor,descriptor)&&id===await rootId(manifest),'source mismatch');
  const blocks=new Map();
  let start=header+1;
  for(const page of manifest.pages){
    const end=start+4*Math.ceil(page.size/3);
    requireOk(end<=text.length&&(end===text.length||text[end]==='\n'),'invalid frame size');
    const encoded=text.slice(start,end);
    const binary=atob(encoded);
    requireOk(binary.length===page.size&&btoa(binary)===encoded,'invalid encoding');
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    requireOk(await hash(bytes)===page.key,'block checksum');
    blocks.set(page.key,bytes);
    start=end+1;
  }
  requireOk(start===text.length+1,'trailing data');
  return {id,manifest,blocks};
}
