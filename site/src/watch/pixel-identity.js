export const VISUAL_VERSION = 'art-k1-dna-v1';
export const PIXEL_VARIANT = 'art-k1i1';
const frozenHeads = Object.freeze(['01','02','03','04','05','06','07','08']);
const frozenColors = Object.freeze(['01','02','03','04','05','06']);
export const FOUNDER_LOOK_VERSION='art-k1-founder-v1';
const legacyOptions=Object.freeze({
  hair:frozenHeads,face:frozenHeads,hairColor:frozenColors,skin:frozenColors,
});
// Never widen v1 or resolveVisualDNA: old recruit receipts include it.
export const ATELIER_VERSION='art-k1-founder-v2';
const ids=n=>Object.freeze(Array.from({length:n},(_,i)=>String(i+1).padStart(2,'0')));
const four=ids(4);
export const FOUNDER_LOOK_OPTIONS=Object.freeze({
  hair:ids(12),hairColor:ids(10),face:ids(12),skin:ids(8),expression:four,
  band:four,wrist:four,bottom:four,racket:four,shoes:four,
});
export const PATTERNS=Object.freeze(ids(8).map(n=>'kit.pattern.'+n));
export const BOTTOMS = Object.freeze(['shorts','skirt']);
export const RACKETS = Object.freeze(['R01','R02']);

function choice(ids, identity, domain) {
  let value = 2166136261;
  for (const char of domain + ':' + identity) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return ids[(value >>> 0) % ids.length];
}

// This mapping is a frozen legacy adapter for M5.4. Catalog changes cannot
// add, remove or reorder these choices. Missing IDs degrade to the old renderer.
export function resolveVisualDNA({ id, sex, appearance }) {
  if (!['male','female'].includes(sex)) return null;
  const body = sex === 'female' ? 'F' : 'M';
  const identity = (appearance?.seed ?? id) + ':' + (appearance?.revision ?? 1);
  return Object.freeze({ version:VISUAL_VERSION, body,
    face:body + '.face.' + choice(frozenHeads,identity,'face'),
    hair:body + '.hair.' + choice(frozenHeads,identity,'hair'),
    skin:'S' + choice(frozenColors,identity,'skin'),
    hairColor:'H' + choice(frozenColors,identity,'hairColor'),
    headVersion:1 });
}

export function validFounderLook(look) {
  const options=look?.version===FOUNDER_LOOK_VERSION?legacyOptions:
    look?.version===ATELIER_VERSION?FOUNDER_LOOK_OPTIONS:null;
  return Boolean(options && Object.hasOwn(look,'version') && Object.keys(look).length===Object.keys(options).length+1 &&
    Object.entries(options).every(([key,values])=>Object.hasOwn(look,key)&&values.includes(look[key])));
}

// Unlike frozen v1, mix high bits into low bits before selecting from
// four-item palettes. Otherwise FNV's low bits lock wrist and shoe choices.
function studioChoice(options,seed,trait){
  let h=2166136261;
  for(const char of 'atelier2:'+trait+':'+seed)h=Math.imul(h^char.charCodeAt(0),16777619);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return options[((h^(h>>>16))>>>0)%options.length];
}

export function atelierLookFromSeed(sex,seed) {
  const look={version:ATELIER_VERSION};
  for(const [name,options] of Object.entries(FOUNDER_LOOK_OPTIONS)){
    const set=name==='bottom'&&sex==='male'?['01','03']:options;
    look[name]=studioChoice(set,seed,name);
  }
  for(const key of ['band','wrist','expression']){
    if(studioChoice([false,true],seed,'bare:'+key))look[key]='01';
  }
  return look;
}

export function founderLookFromSeed(sex,seed) {
  const dna=resolveVisualDNA({sex,appearance:{seed,revision:1}});
  return {version:FOUNDER_LOOK_VERSION,...Object.fromEntries(
    Object.keys(legacyOptions).map(key=>[key,dna[key].slice(-2)]))};
}

export function resolveFounderLook(sex,look) {
  if (!validFounderLook(look) || !['male','female'].includes(sex)) return null;
  const body=sex==='female'?'F':'M';
  return {version:VISUAL_VERSION,body,face:body+'.face.'+look.face,hair:body+'.hair.'+look.hair,
    skin:'S'+look.skin,hairColor:'H'+look.hairColor,headVersion:1,
    ...(look.version===ATELIER_VERSION?{atelier:{expression:look.expression,band:look.band,wrist:look.wrist,
      bottom:look.bottom,racket:look.racket,shoes:look.shoes}}:{})};
}

export const rgb = hex => [1,3,5].map(index => Number.parseInt(hex.slice(index,index+2),16));
const keyOf = (r,g,b) => r*65536 + g*256 + b;
export const palettePairs = (sources, targets) => sources.map((hex,i) => [keyOf(...rgb(hex)), Array.isArray(targets[i]) ? targets[i] : rgb(targets[i])]);

export function recolorPixels(rgba, pairs) {
  const colors = new Map(pairs);
  const result = new Uint8ClampedArray(rgba);
  for (let i=0; i<rgba.length; i+=4) {
    if (!rgba[i+3]) continue;
    const to = colors.get(keyOf(rgba[i],rgba[i+1],rgba[i+2]));
    if (to) result.set(to,i);
  }
  return result;
}

export const mirrorMarkX = (x,width,left) => left ? 96-x-width : x;

export function poseOf(player,logicalMs) {
  const action = player.action;
  if (action?.phase === 'prepare') return 'hit_1';
  if (action?.phase === 'contact' || action?.phase === 'swing-recovery' && action.progress < .43) return 'hit_2';
  if (action?.phase === 'swing-recovery' && action.progress < .8) return 'hit_1';
  if (['move','reset-walk','accelerate','brake','lunge'].includes(player.motionHint)) return 'move_' + (Math.floor(logicalMs/114)%3+1);
  return 'idle';
}

const associationISO = { MYS:'MY', CHN:'CN', SGP:'SG', VCT:'VC', JPN:'JP', DEN:'DK' };
export const flagFor = code => associationISO[code] ?
  String.fromCodePoint(...[...associationISO[code]].map(letter => 0x1f1e6 + letter.charCodeAt(0)-65)) : null;
