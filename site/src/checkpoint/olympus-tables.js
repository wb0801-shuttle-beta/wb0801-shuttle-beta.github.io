// Result page format (before gzip); one dictionary per bounded page. Many
// years of competitions repeat the same 128-bit owner in every identity,
// the same columns in every result and the same entrants across events.
// Keep exactly one copy of each string, header and identity in that page.
// A row begins with 0 for a list, a positive index for its ordered columns,
// or -1 to quote a negative integer. A negative integer alone is a string.
import {JSON_LIMITS} from './encoding.js';
import {isCareerId} from '../core/identity.js';

const check=ok=>{if(!ok)throw new RangeError('Olympus record table mismatch');};
const maxItems=2_000_000;
const reserved=new Set(['__proto__','prototype','constructor']);
export function encodeRecords(rows,careerId){
  check(isCareerId(careerId));
  const token=careerId.slice(5);
  const strings=[],columns=[],words=new Map(),headers=new Map();
  function intern(text){
    const seen=words.get(text);
    if(seen!==undefined)return seen;
    const index=strings.push(text.replaceAll('~','~~').replaceAll(token,'~#'))-1;
    words.set(text,index);
    return index;
  }
  function encode(v){
    if(v===null||typeof v==='boolean')return v;
    if(typeof v==='string')return -1-intern(v);
    if(typeof v==='number'){
      check(Number.isFinite(v));
      return v<0&&Number.isInteger(v)?[-1,v]:v;
    }
    const isList=Array.isArray(v);
    if(isList){
      const row=new Array(v.length+1);
      row[0]=0;
      for(let i=0;i<v.length;i++)row[i+1]=encode(v[i]);
      return row;
    }
    const keys=Object.keys(v),name=JSON.stringify(keys);
    let head=headers.get(name);
    if(!head){
      check(keys.every(k=>!reserved.has(k)));
      head=columns.push(keys.map(intern));
      headers.set(name,head);
    }
    const row=new Array(keys.length+1);
    row[0]=head;
    for(let i=0;i<keys.length;i++)row[i+1]=encode(v[keys[i]]);
    return row;
  }
  const table=encode(rows);
  return JSON.stringify([strings,columns,table]);
}
export function decodeRecords(text,careerId,shared,seal=false) {
  check(isCareerId(careerId));
  const token=careerId.slice(5);
  const payload=JSON.parse(text);
  check(Array.isArray(payload)&&payload.length===3);
  const [strings,columns,tree]=payload;
  check(Array.isArray(strings)&&strings.length<maxItems&&Array.isArray(columns)&&columns.length<maxItems);
  let chars=JSON_LIMITS.maxBytes;
  const words=strings.map(s=>{
    check(typeof s==='string'&&s.isWellFormed());
    const word=!s.includes('~')?s:s.replace(/~[~#]/g,c=>c==='~~'?'~':token);
    check((chars-=word.length)>=0);
    // Intern only common identity strings within this one bounded read.
    if(shared&&word.length>=20&&word.includes(token)){
      const found=shared.get(word);
      if(found!==undefined)return found;
      if(shared.size<65536)shared.set(word,word);
    }
    return word;
  });
  const keys=columns.map(fields=>{
    check(Array.isArray(fields)&&fields.length<=4096);
    const row=fields.map(index=>{
      check(Number.isSafeInteger(index)&&index>=0&&index<words.length&&!reserved.has(words[index]));
      check((chars-=words[index].length)>=0);
      return words[index];
    });
    check(new Set(row).size===row.length);
    return row;
  });
  let items=maxItems;
  chars=JSON_LIMITS.maxBytes;
  function decode(value,depth){
    check(--items>0&&depth<JSON_LIMITS.maxDepth);
    if(value===null||typeof value==='boolean')return value;
    if(typeof value==='number'){
      check(Number.isFinite(value));
      if(value>=0||!Number.isInteger(value))return value;
      const s=words[-1-value];
      check(s!==undefined&&(chars-=s.length)>=0);
      return s;
    }
    check(Array.isArray(value)&&value.length>0&&value.length<=maxItems);
    const head=value[0];
    if(head===-1){
      check(value.length===2&&Number.isInteger(value[1])&&value[1]<0);
      return value[1];
    }
    if(head===0){
      const list=new Array(value.length-1);
      for(let i=1;i<value.length;i++)list[i-1]=decode(value[i],depth+1);
      return seal?Object.freeze(list):list;
    }
    const fields=keys[head-1];
    check(Number.isSafeInteger(head)&&fields?.length===value.length-1);
    const result={};
    for(let i=0;i<fields.length;i++){
      const key=fields[i];
      check((chars-=key.length)>=0);
      result[key]=decode(value[i+1],depth+1);
    }
    return seal?Object.freeze(result):result;
  }
  check(Array.isArray(tree)&&tree[0]===0);
  return decode(tree,0);
}
