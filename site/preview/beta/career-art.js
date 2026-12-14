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
export const honourArt=record=>record?.voided||record?.voidedAt ? glyphs[20] :
  badge(honours,record?.title??record?.kind,17);

// The engine stores upgrade counts, not player-facing level numbers.
export function facilityArt(key,upgrades){
  const row=rooms.indexOf(key);
  return row<0||!Number.isInteger(upgrades)||upgrades<0||upgrades>3?'':image(2*upgrades,4+row,true);
}
