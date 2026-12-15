import { ATELIER_VERSION, atelierLookFromSeed, flagFor, PIXEL_VARIANT, resolveFounderLook, resolveVisualDNA } from '../../src/watch/pixel-identity.js';
import { loadPixelCatalog } from '../../src/watch/pixel-assets.js';
import { mountPixelCourt } from '../../src/watch/pixel-court.js';
import { cleanProgramCommand, controlledAthletes } from '../../src/athletics-preview/club-program.js';
import { mountWatchCourt } from '../../src/watch/court.js';
import { matchWardrobes, normalizeWardrobe } from '../../src/watch/pixel-wardrobe.js';
import { drawPracticeBackdrop,drawPracticeShuttle } from '../../src/watch/practice-visuals.js';

import { mountDrills } from './training-action.js';

export const pixelEnabled = document.documentElement.dataset.visual === PIXEL_VARIANT;
const preference = 'sd:olympus-beta:view';
const realm = 'sd:olympus-beta:';
const api = {
  getItem:key => localStorage.getItem(realm+key),
  setItem:(key,value) => localStorage.setItem(realm+key,value),
  removeItem:key => localStorage.removeItem(realm+key),
};
// M5.4 needs only the Storage API and enumeration of its own draft/outbox keys.
const storage = new Proxy(api,{
  ownKeys:() => Object.keys(localStorage).filter(key=>key.startsWith(realm)).map(key=>key.slice(realm.length)),
  getOwnPropertyDescriptor:() => ({ enumerable:true,configurable:true }),
});
export const visualStorage = pixelEnabled ? storage : localStorage;
export const appearanceOptions = pixelEnabled ? { database:"shuttle-dynasty-pg4-isolated-olympus-beta",storage,lightweight:true,olympusDevelopment:true } : {};
export const requestedStyle = () => pixelEnabled && localStorage.getItem(preference) !== 'classic';
export function setViewerStyle(next) { localStorage.setItem(preference,next); }
let catalogPromise, catalog;
const traceEnabled = pixelEnabled && new URLSearchParams(location.search).has('art-probe');

function load() {
  return catalogPromise ??= loadPixelCatalog().then(value => (catalog=value));
}

const gearKey = trial => 'sd:olympus-beta:kit:'+trial.state.careerId;
function gearOf(trial) {
  let stored;
  try { stored=JSON.parse(localStorage.getItem(gearKey(trial))); } catch { /* Reset local cosmetics only. */ }
  return normalizeWardrobe(trial.state.program?.wardrobe ?? stored,catalog.crests);
}
const athletesOf = trial=>[...trial.state.development.career.entities.athletes,...(trial.state.program?.friend?[trial.state.program.friend]:[])];
const founderIdentity=(trial,founder)=>resolveFounderLook(founder.sex,trial.descriptor.founderLook) ?? resolveVisualDNA(founder);
// Preserve the receipt's pinned face/hair. Only careers started with the new
// creator get personal accessories; use the same seed before/after signing.
function recruitDress(trial,dna,athlete) {
  if (!dna || trial.descriptor.founderLook?.version!==ATELIER_VERSION || !athlete?.appearance?.seed) return dna;
  const {sex,appearance}=athlete;
  const look=atelierLookFromSeed(sex,appearance.seed);
  return {...dna,atelier:resolveFounderLook(sex,look).atelier};
}
const signedDNA = (trial,byId) => {
  const identities=new Map(trial.state.program?.signatures?.filter(row=>row.source).map(row=>
    [row.athleteId,recruitDress(trial,row.source.visualDNA,byId.get(row.athleteId))]));
  const friend=trial.state.program?.friend;
  if (friend) identities.set(friend.id,recruitDress(trial,resolveVisualDNA(friend),friend));
  const founder=byId.get(trial.state.development.career.opening.athleteId);
  if (founder) identities.set(founder.id,founderIdentity(trial,founder));
  for (const {athleteId,look} of trial.state.program?.legacy?.lineage??[]) {
    const athlete=byId.get(athleteId);
    if (athlete) identities.set(athleteId,resolveFounderLook(athlete.sex,look) ?? resolveVisualDNA(athlete));
  }
  return identities;
};
const codesOf = trial => new Map(trial.state.development.career.entities.associations.map(row=>[row.id,row.code]));
const painter = (source,width,height) => {
  const image=document.createElement('canvas');
  image.width=width;image.height=height;image.getContext('2d').drawImage(source,0,0);
  return image;
};

const kitWindows={wrist:[31,40,13],bottom:[37,49,22],racket:[20,17,21],shoes:[33,51,30]};
function swatch(source,x,y,w,h=w) {
  const tile=document.createElement('canvas');
  tile.width=w;tile.height=h;
  tile.getContext('2d').drawImage(source,x,y,w,h,0,0,w,h);
  return tile;
}
export function previewFounder(mark,{sex,appearanceSeed,founderLook,hand}) {
  if (!pixelEnabled || !mark) return;
  const dna=resolveFounderLook(sex,founderLook) ?? resolveVisualDNA({sex,appearance:{seed:appearanceSeed,revision:1}});
  const signature=JSON.stringify(dna);
  mark.dataset.dna=signature;
  const body=mark.hasAttribute('data-creation-portrait');
  const crop=kitWindows[mark.closest('[data-look-option]')?.dataset.trait];
  const left=body&&hand==='left';
  mark.dataset.hand=left?'left':'right';
  void load().then(assets=>{
    if(!body&&!crop)return assets.portrait(dna);
    const [style]=matchWardrobes({identity:assets.teams,registry:assets.crests,managedSides:[true,false]});
    return assets.frame(dna,style,'front','idle',left).ready;
  }).then(image=>{
    if (!image || !mark.isConnected || mark.dataset.dna!==signature || (mark.dataset.hand==='left')!==left) return;
    mark.replaceChildren(crop?swatch(image,...crop):painter(image,body?96:28,body?80:28));
  }).catch(()=>{});
}

export function previewLookOptions(container,profile) {
  if (!pixelEnabled || !container) return;
  for (const option of container.querySelectorAll('[data-look-option]')) {
    const {trait,value}=option.dataset;
    previewFounder(option.querySelector('span'),{...profile,founderLook:{...profile.founderLook,[trait]:value}});
  }
}

export function previewFounding(form,trial) {
  if (!form) return;
  const controls=[...form.querySelectorAll('[data-crest-choice]')];
  const sync=()=>{
    for (const choice of controls) choice.setAttribute('aria-pressed',String(choice.value===form.elements.crest.value));
  };
  form.addEventListener('click',event=>{
    const pair=event.target.closest('[data-kit-pair]');
    if(pair){
      form.elements.primary.value=pair.dataset.kitPair;
      form.elements.secondary.value=pair.dataset.accent;
      form.elements.primary.dispatchEvent(new Event('input',{bubbles:true}));
      return;
    }
    const pattern=event.target.closest('[data-pattern-choice]');
    if(pattern){
      form.elements.pattern.value=pattern.value;
      for (const choice of form.querySelectorAll('[data-pattern-choice]'))choice.setAttribute('aria-pressed',String(pattern===choice));
      form.elements.pattern.dispatchEvent(new Event('input',{bubbles:true}));
    }
    const choice=event.target.closest('[data-crest-choice]');
    if (!choice) return;
    form.elements.crest.value=choice.value;
    sync();
    form.elements.crest.dispatchEvent(new Event('input',{bubbles:true}));
  });
  sync();
  for (const choice of form.querySelectorAll('[data-pattern-choice]'))choice.setAttribute('aria-pressed',String(choice.value===form.elements.pattern.value));
  if (!pixelEnabled) return;
  const founder=athletesOf(trial).find(row=>row.id===trial.state.development.career.opening.athleteId);
  const dna=founderIdentity(trial,founder);
  let sequence=0;
  void load().then(assets=>{
    if (!form.isConnected) return;
    const update=async ()=>{
      const version=++sequence;
      const gear=Object.fromEntries(new FormData(form));
      const [style]=matchWardrobes({identity:assets.teams,registry:assets.crests,gear,managedSides:[true,false]});
      for(const choice of form.querySelectorAll('[data-kit-pair]'))
        choice.setAttribute('aria-pressed',String(choice.dataset.kitPair===gear.primary&&choice.dataset.accent===gear.secondary));
      for(const choice of form.querySelectorAll('[data-pattern-choice]')){
        const tile=choice.querySelector('span');
        if(!tile)continue;
        void assets.frame(dna,{...style,pattern:choice.value},'front','idle',false).ready.then(image=>{
          if(image&&tile.isConnected&&version===sequence)tile.replaceChildren(swatch(image,36,40,24,16));
        });
      }
      const [sprite,crest]=await Promise.all([
        assets.frame(dna,style,'front','idle',founder.hand==='left').ready,
        assets.crestIcon(style.crest,style.crestVersion)
      ]);
      if (!form.isConnected || version!==sequence) return;
      if (sprite) form.querySelector('[data-found-player]').replaceChildren(painter(sprite,96,80));
      if (crest) form.querySelector('[data-found-crest]').replaceChildren(painter(crest,crest.width,crest.height));
    };
    for (const choice of controls) {
      Promise.resolve(assets.crestIcon(choice.value,2)).then(image=>{
        if (image && choice.isConnected) choice.prepend(painter(image,image.width,image.height));
      }).catch(()=>{});
    }
    form.addEventListener('input',e=>{if(e.target.name!=='name')void update().catch(()=>{});});
    return update();
  }).catch(()=>{});
}

function mountWardrobe(root,trial) {
  const panel=root.querySelector('[data-wardrobe]');
  if (!panel || !catalog) return;
  const gear=gearOf(trial);
  panel.hidden=false;
  const form=panel.querySelector('form');
  const pattern=form.elements.pattern;
  for (const row of catalog.kits.patterns) pattern.add(new Option(row.name,row.id));
  for (const row of catalog.crests.crests) form.elements.crest.add(new Option(row.name,row.id));
  for (const key of ['pattern','bottom','crest','primary','secondary','racket']) form.elements[key].value=gear[key];
  const showCrest=(id,version) => Promise.resolve(catalog.crestIcon(id,version)).then(image=>{
    if (image && panel.isConnected) panel.querySelector('[data-club-mark]').replaceChildren(painter(image,image.width,image.height));
  });
  void showCrest(gear.crest,gear.crestVersion).catch(()=>{});
  form.addEventListener('change',() => { void showCrest(form.elements.crest.value,2).catch(()=>{}); });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const options=Object.fromEntries(new FormData(form));
    localStorage.setItem(gearKey(trial),JSON.stringify(normalizeWardrobe(options,catalog.crests)));
    panel.querySelector('[data-style-status]').textContent='球衣已保存至此浏览器。';
  });
}
export function decoratePixel(root,trial) {
  if (!pixelEnabled || !trial) return;
  void load().then(assets => {
    if (!root.isConnected || root.querySelector('[data-wardrobe] form select[name="pattern"] option')) return;
    const athletes=new Map(athletesOf(trial).map(row=>[row.id,row]));
    const recruitment=trial.state.program?.recruitment;
    const identities=signedDNA(trial,athletes);
    for (const candidate of recruitment?.candidates??[]) {
      athletes.set(candidate.id,candidate.athlete);
      identities.set(candidate.id,recruitDress(trial,candidate.visualDNA,candidate.athlete));
    }
    const crestMarkers=root.querySelectorAll('[data-official-crest]');
    for (const marker of crestMarkers) {
      const rep=verifiedClub(trial,assets);
      if (!rep || rep.id!==marker.dataset.officialCrest) continue;
      void Promise.resolve(assets.crestIcon(trial.state.program.wardrobe.crest,2)).then(image=>{
        if (!image || !marker.isConnected) return;
        marker.replaceChildren(painter(image,image.width,image.height));
        marker.hidden=false;
      }).catch(()=>{});
    }
    const associations=codesOf(trial);
    for (const mark of root.querySelectorAll('[data-portrait]')) {
      const athlete=athletes.get(mark.dataset.portrait);
      const dna=identities.get(mark.dataset.portrait) ?? (athlete && resolveVisualDNA(athlete));
      if (!dna) continue;
      void assets.portrait(dna).then(image=>{
        if (!mark.isConnected) return;
        mark.replaceChildren(painter(image,28,28));
        mark.dataset.dna=JSON.stringify(dna);
        mark.hidden=false;
      }).catch(()=>{});
    }
    for (const mark of root.querySelectorAll('[data-recruit-sprite]')) {
      const id=mark.dataset.recruitSprite, athlete=athletes.get(id), dna=identities.get(id) ?? (athlete && resolveVisualDNA(athlete));
      if (!athlete||!dna)continue;
      const [style]=matchWardrobes({identity:assets.teams,registry:assets.crests,gear:gearOf(trial),managedSides:[true,false]});
      void assets.frame(dna,style,'front','idle',athlete.hand==='left').ready.then(image=>{
        if (image&&mark.isConnected)mark.replaceChildren(painter(image,96,80));
      }).catch(()=>{});
    }
    mountDrills(root,id=>{
      const athlete=athletes.get(id);
      const dna=identities.get(id) ?? resolveVisualDNA(athlete);
      const [style]=matchWardrobes({identity:assets.teams,registry:assets.crests,gear:gearOf(trial),managedSides:[true,false]});
      const left=athlete.hand==='left';
      return {left,pose:name=>assets.frame(dna,style,'front',name,left).ready};
    });
    for (const marker of root.querySelectorAll('[data-association]')) {
      // A match badge belongs to its locked representative, not the profile.
      if (!marker.closest('[data-live-side]')) showAssociation(marker,associations.get(athletes.get(marker.dataset.association)?.associationId));
    }
    const crest=root.querySelector('[data-celebration-crest]');
    if (crest) {
      const wardrobe=gearOf(trial);
      void Promise.resolve(assets.crestIcon(wardrobe.crest,wardrobe.crestVersion)).then(image=>{
        if (image&&crest.isConnected) crest.replaceChildren(painter(image,image.width,image.height));
      }).catch(()=>{});
    }
    mountWardrobe(root,trial);
    const renderer = root.querySelector('[data-action="visual-mode"]');
    if (renderer) {
      renderer.hidden=false;renderer.value=requestedStyle() ? 'pixel' : 'classic';
    }
  }).catch(()=>{
    const note=root.querySelector('[data-art-status]');
    if (note) { note.hidden=false;note.textContent='像素资源无法读取，使用经典画面。'; }
  });
}

function showAssociation(marker,code) {
  marker.textContent=flagFor(code) ?? code ?? '';
  marker.setAttribute('aria-label',code ?? '');
  marker.hidden=!code;
}

function verifiedClub(trial,assets) {
  const {program,development}=trial.state;
  const club=development.career.entities.clubs.find(row=>row.id===program?.clubId);
  const gear=program?.wardrobe;
  const verified=club && gear && cleanProgramCommand({...gear,type:'m7-found',name:club.name}) &&
    assets.crests.crests.some(row=>row.id===gear.crest && row.version===2);
  return verified?club:null;
}

function teamUniforms(trial,projection,nations,assets) {
  const club=verifiedClub(trial,assets),gear=trial.state.program?.wardrobe;
  const managedSides=projection.members.map((_,i)=>{
    const rep=projection.representatives?.[i];
    return Boolean(club && rep?.kind==='club' && rep.id===club.id);
  });
  // Keep the existing contrast choice, but never present a demo club or a
  // browser-local cosmetic as the identity of an actual team.
  const identity={...assets.teams,teams:assets.teams.teams.filter(row=>row.id.startsWith('nation.'))};
  const uniforms=matchWardrobes({identity,registry:assets.crests,nations,managedSides,gear});
  return uniforms.map((style,i)=>managedSides[i]?style:{...style,crest:null});
}

export function mountAppearanceCourt(canvas,trial,projection,team,{practice=false}={}) {
  let nations;
  if (team && pixelEnabled) {
    const codes=codesOf(trial);
    nations=projection.representatives?.map(rep=>rep.kind==='association'?codes.get(rep.id):null);
    for (const marker of canvas.closest('.live-match')?.querySelectorAll('[data-live-side] [data-association]')??[]) {
      const side=marker.closest('[data-live-side]').dataset.liveSide;
      showAssociation(marker,projection.members[side]?.includes(marker.dataset.association)?nations?.[side]:null);
    }
  }
  const classic = () => { canvas.dataset.renderer='classic';return mountWatchCourt(canvas); };
  if (!requestedStyle() && !(practice&&pixelEnabled)) return classic();
  let view=classic(), disposed=false, recent, story, isPixel=false;
  void load().then(assets=>{
    if (disposed) return;
    const athletes=athletesOf(trial);
    const identities=signedDNA(trial,new Map(athletes.map(row=>[row.id,row])));
    const roster=new Map(athletes.map(row=>[row.id,identities.get(row.id) ?? resolveVisualDNA(row)]));
    let uniforms;
    if (team) uniforms=teamUniforms(trial,projection,nations,assets);
    else {
      const owned=controlledAthletes(trial.state,trial.profile.source.context);
      const managedSides=projection.members.map(ids=>ids.some(id=>owned.includes(id)));
      uniforms=matchWardrobes({identity:assets.teams,registry:assets.crests,gear:gearOf(trial),managedSides});
      // Kit contrast is visual. Demo opponent crests are not athlete identities.
      if (!practice) uniforms=uniforms.map((style,i)=>managedSides[i] && verifiedClub(trial,assets)?style:{...style,crest:null});
    }
    view.dispose();
    view=mountPixelCourt(canvas,{ assets,roster,uniforms,
      backdrop:practice?drawPracticeBackdrop:undefined,
      shuttleLayer:practice?layer=>drawPracticeShuttle(layer,story,assets.kits,roster):undefined,
      trace:!practice&&traceEnabled ? ({ frame,people })=>{
      canvas.dispatchEvent(new CustomEvent('pixel-sample',{ bubbles:true,detail:{
        seq:frame.sequence,logicalMs:frame.logicalMs,rally:frame.rally,stroke:frame.stroke?.key,
        points:frame.score.points,shuttle:frame.shuttle?.position,uniforms:uniforms.map(row=>[row.kit.id,row.crest,row.crestVersion]),
        viewFrame:frame,wardrobes:uniforms,
        people:people.map(({ player,view,pose,left,image,foot,band,placement })=>({ id:player.athleteId,
          dna:roster.get(player.athleteId),view,pose,left,ready:Boolean(image),foot,band,placement,position:player.position,role:player.role })),
      } }));
    } : null });
    isPixel=true;
    if (recent) view.draw(practice?{...recent,shuttle:null,stroke:null}:recent);
  }).catch(()=>{});
  return { draw(frame,shot) { recent=frame;story=shot;view.draw(practice&&isPixel?{...frame,shuttle:null,stroke:null}:frame); },dispose() { disposed=true;recent=null;story=null;view.dispose(); } };
}
