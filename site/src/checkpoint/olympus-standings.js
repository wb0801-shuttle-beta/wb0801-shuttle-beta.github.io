// Ranking exclusions are sorted by credit ID. Do not recreate them from
// current rules: withdrawals, replacement evidence and reinstatements can
// change at the next publication. An edit script copies only equal records
// from the *immediately preceding* immutable list. New or changed rows are
// literal. Skips mean deletion; order and removals are both authoritative.
const check=ok=>{if(!ok)throw new RangeError('Olympus invalid ranking history');};
const equal=(a,b)=>a&&a.id===b.id&&a.reason===b.reason&&a.proof===b.proof&&
  Object.keys(a).join(',')==='id,reason,proof'&&Object.keys(b).join(',')==='id,reason,proof';
export function packStandings(prior,rows){
  let references=0;
  const encoded=rows.map(row=>{
    const previous=prior?.inactive??[],parts=[];
    let cursor=0;
    for(const item of row.inactive){
      while(cursor<previous.length&&previous[cursor].id<item.id)cursor++;
      if(!equal(previous[cursor],item)){
        parts.push(item);
        continue;
      }
      const last=parts.at(-1);
      if(Array.isArray(last)&&last[0]+last[1]===cursor)last[1]++;
      else parts.push([cursor,1]);
      cursor++;
    }
    const inactive={from:prior?.id??null,base:previous.length,count:row.inactive.length,parts};
    prior=row;
    references+=inactive.count;
    return {...row,inactive};
  });
  return {rows:encoded,references};
}

export function unpackStandings(prior,rows,references){
  const decoded=rows.map(row=>{
    const previous=prior?.inactive??[],{from,base,count,parts}=row.inactive;
    check(from===(prior?.id??null)&&base===previous.length&&Array.isArray(parts)&&
      Number.isSafeInteger(count)&&count>=0&&count<=references&&parts.length<=count);
    const inactive=[];
    let cursor=0;
    for(const part of parts){
      if(!Array.isArray(part)){
        check(typeof part?.id==='string'&&typeof part.reason==='string'&&Object.hasOwn(part,'proof'));
        inactive.push(part);
      }else{
        const [start,length]=part;
        check(part.length===2&&Number.isSafeInteger(start)&&start>=cursor&&
          Number.isSafeInteger(length)&&length>0&&start+length<=base&&inactive.length+length<=count);
        cursor=start+length;
        for(let i=start;i<cursor;i++)inactive.push(previous[i]);
      }
    }
    check(inactive.length===count);
    references-=count;
    return prior={...row,inactive};
  });
  check(references===0);
  return decoded;
}

// A career can run for months without being closed. Keep yesterday's exact
// exclusions shared in memory as well. Only plain, completely immutable
// old entries with scalar proof are eligible, never a user-supplied getter.
export function shareExclusions(prior,row){
  if(!prior||Object.isFrozen(row)||!Array.isArray(row.inactive)||!row.inactive.length)return row;
  let cursor=0,changed=false;
  const previous=prior.inactive;
  const inactive=row.inactive.map(item=>{
    while(cursor<previous.length&&previous[cursor].id<item.id)cursor++;
    const old=previous[cursor];
    if(!equal(old,item)||!Object.isFrozen(old)||!(old.proof===null||typeof old.proof==='string')||
       !['id','reason','proof'].every(k=>Object.hasOwn(Object.getOwnPropertyDescriptor(old,k),'value')))return item;
    changed=true;
    cursor++;
    return old;
  });
  return changed?{...row,inactive}:row;
}
