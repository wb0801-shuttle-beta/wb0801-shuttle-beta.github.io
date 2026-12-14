// A local, optimization-only witness for a previously, fully replayed match.
// Never exported to a checkpoint or read from a backup. The owning module keeps
// its own instance; constructing a bank elsewhere cannot prime the validator.
import {compressPage} from '../checkpoint/cold-page.js';

const maxInput=2*1024*1024;
const encoder=new TextEncoder();
const miss=Object.freeze({hit:false,confirm(){}});
const reuse=Object.freeze({hit:true,confirm(){}});
export function sameTerminalBytes(a,b) {
  if(!(a instanceof Uint8Array)||a.length!==b.length)return false;
  for(let i=0;i<b.length;i++)if(a[i]!==b[i])return false;
  return true;
}

export function terminalBank({maxItems=512,maxBytes=8*1024*1024}={}) {
  const cache=new Map();
  let bytes=0,active,version,generation;
  function clear(){
    cache.clear();
    bytes=0;
    active=version=undefined;
    generation={};
  }
  function check(career,match,rules,evidence){
    try {
      if(active!==career || version!==rules){
        clear();
        active=career;
        version=rules;
      }
      if(evidence.length>maxInput){clear();return miss;}
      const prior=cache.get(match);
      if(!prior && (cache.size>=maxItems || bytes>=maxBytes))return miss;
      // The canonical input is always a JSON array. Literal bytes start with
      // '['; compressed bytes start with 'SDC1:', so they never alias. This is
      // byte equality over losslessly encoded evidence, NOT a partial hash.
      if(!evidence.startsWith('['))return miss;
      const n=encoder.encode(evidence).byteLength;
      if(n>maxInput){clear();return miss;}
      const data=encoder.encode(compressPage(evidence,n));
      if(sameTerminalBytes(prior,data))return reuse;
      if(bytes-(prior?.length??0)+data.length>maxBytes)return miss;
      const issued=generation;
      return {hit:false,confirm(){
        if(issued!==generation||cache.get(match)!==prior)return;
        if(!prior&&cache.size>=maxItems)return;
        const next=bytes-(prior?.length??0)+data.length;
        if(next>maxBytes)return;
        try{cache.set(match,data);bytes=next;}catch{clear();}
      }};
    } catch {
      // A failed allocation or unavailable codec can only force a full replay.
      clear();
      return miss;
    }
  }
  return Object.freeze({check,clear});
}
