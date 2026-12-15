// REVIVAL 02 · Feather League. See tools/draw-career-art.mjs for the grid.
// All symbols accompany text. Only fixed indices enter CSS.
const levels=[
  'local','regional','national','future-series','international-series','international-challenge','continental','club-team',
  'super-100','super-300','super-500','super-750','super-1000','world-tour-finals','world-championships','olympics',
  'national-team',
];
const honours=['champion','runner-up','world-first'];
const season=['tickets','achievement','challenge','entries','trainedWeeks','wins','growth','champions','international','recurring','tournament'];
const rooms=['court','gym','rehab'];

function image(x,y,wide=false){
  return '<span class="career-glyph'+(wide?' career-room':'')+'" aria-hidden="true" style="--tile-x:'+x+';--tile-y:'+y+'"></span>';
}
const glyphs=Array.from({length:32},(_,i)=>image(i%8,Math.floor(i/8)));
const badge=(list,key,start)=>{
  const index=list.indexOf(key);
  return index<0?'':glyphs[start+index];
};
export const eventBadge=edition=>badge(levels,edition?.level,0);
export const seasonArt=key=>badge(season,key,21);
// OLYMPUS: original 16 px ribbon and enamel. One, two and three engraved
// bars are legible without colour. No record data is interpolated into SVG.
const podium=['champion','runner-up','bronze'];
const medals=[
  ['#ffda63','#fff7c5','#c87817','#704018'],
  ['#cbdeec','#f8ffff','#7897b8','#29445c'],
  ['#ec9c61','#ffe2b4','#ba5e32','#602d28'],
].map(([metal,edge,shadow,ink],i)=>{
  const bars=Array.from({length:i+1},(_,j)=>'M'+(i===2?5+3*j:7-i*2+4*j)+(i===2?' 8h1v5h-1z':' 8h2v5h-2z')).join('');
  return `<svg class="career-glyph medal-${i+1}" aria-hidden="true" shape-rendering="crispEdges" style="background:none" viewBox="0 0 16 16">
    <path fill="#1e344e" d="M1 0h5v2h1v1h2V2h1V0h5v2h-1v2h-1v2h-1v1h1v1h1v5h-1v1h-1v1h-2v1H6v-1H4v-1H3v-1H2V8h1V7h1V6H3V4H2V2H1z"/>
    <path fill="#438cbe" d="M2 0h3v2h1v2h1v1H5V4H4V3H3V2H2z"/>
    <path fill="#6be2ce" d="M11 0h3v2h-1v1h-1v1h-1v1H9V4h1V2h1z"/>
    <path fill="${shadow}" d="M5 6h6v1h1v1h1v5h-1v1h-2v1H6v-1H4v-1H3V8h1V7h1z"/>
    <path fill="${metal}" d="M6 5h4v1h1v1h1v1h1v4h-1v1h-2v1H6v-1H4v-1H3V8h1V7h2z"/>
    <path fill="${edge}" d="M6 5h4v1H6zM4 7h2v1H4zm-1 1h1v2H3z"/>
    <path fill="${ink}" d="${bars}"/></svg>`;
});
export function honourArt(record){
  if(record?.voided||record?.voidedAt)return glyphs[20];
  const title=record?.title??record?.kind;
  if(record?.level==='olympics'||title==='bronze'){
    const place=podium.indexOf(title);
    if(place!==-1)return medals[place];
  }
  return badge(honours,title,17);
}

// The engine stores upgrade counts, not player-facing level numbers.
export function facilityArt(key,upgrades){
  const row=rooms.indexOf(key);
  return row<0||!Number.isInteger(upgrades)||upgrades<0||upgrades>3?'':image(2*upgrades,4+row,true);
}
