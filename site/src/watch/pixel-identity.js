export const VISUAL_VERSION = 'art-k1-dna-v1';
export const PIXEL_VARIANT = 'art-k1i1';
const frozenHeads = Object.freeze(['01','02','03','04','05','06','07','08']);
const frozenColors = Object.freeze(['01','02','03','04','05','06']);
export const FOUNDER_LOOK_VERSION='art-k1-founder-v1';
export const FOUNDER_LOOK_OPTIONS=Object.freeze({
  hair:frozenHeads,face:frozenHeads,hairColor:frozenColors,skin:frozenColors,
});
export const PATTERNS = Object.freeze(['kit.pattern.01','kit.pattern.02','kit.pattern.03','kit.pattern.04']);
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
  return look?.version===FOUNDER_LOOK_VERSION && Object.keys(look).length===5 &&
    Object.entries(FOUNDER_LOOK_OPTIONS).every(([key,options])=>options.includes(look[key]));
}

export function founderLookFromSeed(sex,seed) {
  const dna=resolveVisualDNA({sex,appearance:{seed,revision:1}});
  return {version:FOUNDER_LOOK_VERSION,...Object.fromEntries(
    Object.keys(FOUNDER_LOOK_OPTIONS).map(key=>[key,dna[key].slice(-2)]))};
}

export function resolveFounderLook(sex,look) {
  if (!validFounderLook(look) || !['male','female'].includes(sex)) return null;
  const body=sex==='female'?'F':'M';
  return {version:VISUAL_VERSION,body,face:body+'.face.'+look.face,hair:body+'.hair.'+look.hair,
    skin:'S'+look.skin,hairColor:'H'+look.hairColor,headVersion:1};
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
