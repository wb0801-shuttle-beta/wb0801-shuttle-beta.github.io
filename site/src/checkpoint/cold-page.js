// SDC1 (local, deterministic), only for explicitly pinned REVIVAL02 worlds.
// No reliance on a platform-specific gzip implementation in replay digests.
// One independent cold page: literal blocks of 1..128 octets or a 4..131 byte
// match into a previous 64 KiB window. Do not nest or encode the editable head.
const marker='SDC1:', maxBlock=2*1024*1024;
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
export const coldWorld=state=>/^revival02:\d+:[a-f0-9]{64}(?::olympus1)?$/.test(state?.world?.circuit);
const b64=bytes=>{
  if(typeof bytes.toBase64==='function')return bytes.toBase64();
  let raw='';
  for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(raw);
};
function requireValid(condition){
  if(!condition)throw new RangeError('invalid compressed history');
}
export function compressPage(raw,size){
  if(size<4096||size>maxBlock)return raw;
  const src=encoder.encode(raw);
  requireValid(src.length===size);
  const seen=new Int32Array(32768), out=new Uint8Array(size);
  let i=0,start=0,at=0;
  function flush(){
    if(i===start)return;
    out[at++]=i-start-1;
    out.set(src.subarray(start,i),at);
    at+=i-start;
    start=i;
  }
  while(i<size){
    // Never reserve more output than raw, including the worst next literal.
    if(at+134>=size)return raw;
    let n=0,offset=0;
    if(i+3<size){
      const word=src[i]|src[i+1]<<8|src[i+2]<<16|src[i+3]<<24;
      const slot=Math.imul(word,0x9e3779b1)>>>17;
      const prev=seen[slot]-1;
      seen[slot]=i+1;
      offset=i-prev;
      if(prev>=0 && offset<=65535){
        const bound=Math.min(131,size-i);
        while(n<bound && src[prev+n]===src[i+n])n++;
      }
    }
    if(n>=4){
      flush();
      out[at++]=128+(n-4);
      out[at++]=offset&255;
      out[at++]=offset>>>8;
      i+=n;start=i;
    }else{
      i++;
      if(i-start===128)flush();
    }
  }
  flush();
  if(at*4>=size*3)return raw;
  const packed=marker+size+':'+b64(out.subarray(0,at));
  return packed.length<size ? packed : raw;
}

export const packedPage=page=>page.startsWith(marker);
export function expandedSize(page,remaining){
  const head=/^SDC1:([1-9]\d{3,6}):/.exec(page);
  const size=Number(head?.[1]);
  requireValid(size>=4096 && size<=maxBlock && size<=remaining && page.length<size);
  return size;
}
export function expandPage(page,remaining){
  const size=expandedSize(page,remaining);
  const encoded=page.slice(marker.length+String(size).length+1);
  requireValid(encoded.length%4===0);
  const input=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(encoded):
    Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  requireValid(b64(input)===encoded);
  const out=new Uint8Array(size);
  let read=0,at=0;
  while(read<input.length) {
    const code=input[read++];
    if(code<128){
      const n=code+1;
      requireValid(at+n<=size&&read+n<=input.length);
      out.set(input.subarray(read,read+n),at);
      read+=n;at+=n;
    }else{
      const n=code-124;
      requireValid(read+2<=input.length && at+n<=size);
      const offset=input[read++]|(input[read++]<<8);
      requireValid(offset && offset<=at);
      for(let j=0;j<n;j++){out[at]=out[at-offset];at++;}
    }
  }
  requireValid(at===size);
  return {raw:decoder.decode(out),extra:size-page.length};
}
