import { BOTTOMS, PATTERNS, RACKETS, rgb } from './pixel-identity.js';

const palette = (value,weights) => weights.map(weight => {
  const color = rgb(value).map(n => Math.round(weight < 0 ? n*(1+weight) : n+(255-n)*weight));
  return '#' + color.map(n => n.toString(16).padStart(2,'0')).join('');
});
const color = (value,fallback) => /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
const choose = (ids,value,defaultValue) => ids.includes(value) ? value : defaultValue;
export const DEFAULT_GEAR = Object.freeze({ pattern:PATTERNS[0], kitVersion:2, bottom:'shorts',
  primary:'#3466a0',secondary:'#e0e8ed',crest:'crest.eagle',crestVersion:2,racket:'R01' });

export function normalizeWardrobe(gear, registry) {
  const version = gear?.crestVersion === 1 ? 1 : 2;
  const inventory = (version === 1 ? registry.legacy_records : registry.crests).map(row => row.id);
  return {
    pattern:choose(PATTERNS,gear?.pattern,DEFAULT_GEAR.pattern), kitVersion:gear?.kitVersion === 1 ? 1 : 2,
    bottom:choose(BOTTOMS,gear?.bottom,DEFAULT_GEAR.bottom), racket:choose(RACKETS,gear?.racket,DEFAULT_GEAR.racket),
    primary:color(gear?.primary,DEFAULT_GEAR.primary), secondary:color(gear?.secondary,DEFAULT_GEAR.secondary),
    crest:choose(inventory,gear?.crest,version === 1 ? 'crest.wave' : DEFAULT_GEAR.crest), crestVersion:version,
  };
}

function lab(hex) {
  const [r,g,b] = rgb(hex).map(v => v/255).map(v => v > .04045 ? ((v+.055)/1.055)**2.4 : v/12.92);
  const tr = x => x > .008856 ? Math.cbrt(x) : 7.787*x+16/116;
  const x=tr((.4124*r+.3576*g+.1805*b)/.95047), y=tr(.2126*r+.7152*g+.0722*b);
  const z=tr((.0193*r+.1192*g+.9505*b)/1.08883);
  return [116*y-16,500*(x-y),200*(y-z)];
}

function distance(a,b) {
  const aa = lab(a.primary[1]), bb = lab(b.primary[1]);
  return Math.hypot(...aa.map((v,i) => v-bb[i]));
}
const withKit = (gear,kit) => ({ ...gear, kit });

function custom(gear,base,reverse = false) {
  const a = reverse ? gear.secondary : gear.primary, b = reverse ? gear.primary : gear.secondary;
  return { ...base, id:reverse ? 'custom.away' : 'custom.home', primary:palette(a,[-.30,0,.29,.57]),
    secondary:palette(b,[-.36,0,.27]) };
}

export function matchWardrobes({ identity, registry, gear, nations, managedSides }) {
  const team = (index) => {
    const national = nations && nations[index];
    const nationalCode = national === 'MYS' ? 'MAS' : national;
    const demo = identity.teams.find(row => row.id === (national ?
      'nation.'+nationalCode : index ? 'club.demo.ember' : 'club.demo.tide'));
    const home = demo?.home ?? identity.fallbacks[index];
    const away = demo?.away ?? identity.fallbacks[1-index];
    if (national) return { gear:{ ...DEFAULT_GEAR, crest:null }, home,away };
    const own = managedSides?.[index];
    const style = normalizeWardrobe(own ? gear : { ...DEFAULT_GEAR, crest:index ? 'crest.flame' : 'crest.eagle', racket:index ? 'R02' : 'R01' },registry);
    return { gear:style,home:own ? custom(style,home) : home,away:own ? custom(style,away,true) : away };
  };
  const a = team(0), b = team(1);
  const choices = [b.home,b.away,...identity.fallbacks];
  const away = choices.find(row => distance(a.home,row) >= 32) ??
    choices.reduce((best,row) => distance(a.home,row) > distance(a.home,best) ? row : best);
  return [withKit(a.gear,a.home),withKit(b.gear,away)];
}
