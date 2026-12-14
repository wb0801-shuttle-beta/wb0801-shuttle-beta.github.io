// A cache can recognize these particular JSON round trips; Object.isFrozen
// alone could match a shallow caller-owned object, accessor or proxy.
// Membership says nothing about validity: first use always verifies evidence.
const normalized=new WeakSet();
export function isReplayRow(item) { return normalized.has(item); }

export function parseReplayRow(raw) {
  const record=JSON.parse(raw);
  function lock(value) {
    if(value && typeof value==='object'){
      for(const child of Object.values(value))lock(child);
      Object.freeze(value);
    }
  }
  lock(record);
  if(record && typeof record==='object')normalized.add(record);
  return record;
}
