import { mirrorMarkX, palettePairs, recolorPixels, rgb } from './pixel-identity.js';

import { extraSkin, extraHair, patternNames, paintFeatures, paintHair, paintBand, dress, weave, patternRacket } from './pixel-atelier.js';

const root = '/art-k1/';
const registries = ['asset_index','head_catalog','kit_catalog','legacy_kit_catalog','crest_registry','team_identity'];
function canvas(width,height) {
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height;
  return image;
}
function once(cache,key,load) {
  if (!cache.has(key)) cache.set(key,Promise.resolve().then(load).catch(error => { cache.delete(key); throw error; }));
  return cache.get(key);
}
const cropColors = (palette,source,target) => palettePairs(palette.source[source],target);

function tint(image,pairs,transform) {
  const output = canvas(image.width,image.height);
  const surface = output.getContext('2d',{ willReadFrequently:true });
  surface.drawImage(image,0,0);
  const raw = surface.getImageData(0,0,output.width,output.height);
  const colors=recolorPixels(raw.data,pairs);
  transform?.(raw.data,colors);
  raw.data.set(colors);
  surface.putImageData(raw,0,0);
  return output;
}

export async function loadPixelCatalog() {
  const [index,heads,kits,legacy,crests,teams] = await Promise.all(registries.map(async name => {
    const response = await fetch(root+'registry/'+name+'.json');
    if (!response.ok) throw new Error('ART-K1 registry unavailable: '+name);
    return response.json();
  }));
  if (index.version !== 'ART-K1.3-v01' || kits.footOrigin.join() !== '48,71' || legacy.version !== 1 || crests.version !== 2) {
    throw new Error('ART-K1 catalog version mismatch');
  }
  return createPixelAssets({ index,kits,heads,crests,teams });
}

function createPixelAssets({ index,kits,heads,crests,teams }) {
  const archive = new Map(index.assets.map(row => [row.id+'@'+row.version,row]));
  const paths = new Map(index.assets.map(row => [row.path,row]));
  const images = new Map(), portraits = new Map(), sprites = new Map();
  const palette={...kits.palette,skin:[...kits.palette.skin,...extraSkin],hair:[...kits.palette.hair,...extraHair]};
  kits={...kits,palette,patterns:[...kits.patterns,
    ...patternNames.slice(4).map((name,i)=>({name,id:'kit.pattern.0'+(i+5),version:2}))]};
  const variants = new Map();
  const errors = new Set();

  async function get(path) {
    const row = paths.get(path);
    if (!row) throw new Error('ART-K1 asset missing or retired: ' + (path ?? '(unregistered)'));
    return once(images,path,async () => {
      const reply = await fetch(root+path);
      if (!reply.ok) throw new Error('ART-K1 asset unavailable: ' + row.id);
      const bitmap = await createImageBitmap(await reply.blob(),{ colorSpaceConversion:'none' });
      if (bitmap.width !== row.size[0] || bitmap.height !== row.size[1]) {
        bitmap.close();
        throw new Error('ART-K1 asset dimensions: ' + row.id);
      }
      return bitmap;
    });
  }

  function headLayer(dna,view) {
    const key=JSON.stringify([dna.face,dna.hair,dna.skin,dna.hairColor,dna.headVersion,
      dna.atelier?.expression,dna.atelier?.band,view]);
    if (!portraits.has(key)&&portraits.size>=256) portraits.delete(portraits.keys().next().value);
    return once(portraits,key,async () => {
      const skin = palette.skin[Number(dna.skin.slice(1))-1];
      const hair = palette.hair[Number(dna.hairColor.slice(1))-1];
      const [f,h] = await Promise.all([dna.face,dna.hair].map(id => Number(id.slice(-2))>8?null:get(archive.get(id+'.'+view+'@'+dna.headVersion)?.path)));
      const faceColors = cropColors(palette,'skin',skin);
      if (dna.skin !== 'S02') {
        const [a,b,c] = skin.map(rgb);
        faceColors.push(...palettePairs(['#955c50','#df957d'],[
          a.map((n,i) => Math.round(n*.7+b[i]*.3)),
          b.map((n,i) => Math.max(0,Math.min(255,Math.round(n*.65+c[i]*.35+[5,-3,-2][i])))),
        ]));
      }
      const face=f?tint(f,faceColors):canvas(28,28);
      const fringe=h?tint(h,cropColors(palette,'hair',hair)):canvas(28,28);
      if(!f||dna.atelier)paintFeatures(face,dna,view,skin);
      if(!h)paintHair(fringe,dna,view,hair);
      face.getContext('2d').drawImage(fringe,0,0);
      paintBand(face,dna,view);
      return face;
    });
  }

  function frame(dna,style,view,pose,left) {
    const key = `${dna.body}_${view}_${pose}`;
    const asset = kits.frames[key];
    const signature = JSON.stringify([dna,style,view,pose,left]);
    if (variants.has(signature)) return variants.get(signature);
    const kit=dress(dna.atelier,style);
    const entry = { image:null,costume:kit };
    variants.set(signature,entry);
    if (variants.size > 320) {
      const first = variants.keys().next().value;
      variants.delete(first);
      sprites.delete(first);
    }
    entry.ready = once(sprites,signature,async () => {
      // Each new knit uses the native short-sleeved pose as its mask.
      const base=kit.pattern>4?'kit.pattern.01':style.pattern;
      const record = archive.get(`${key}.${kit.skirt?'skirt':'shorts'}.${base}@${style.kitVersion}`);
      const crest = [...crests.crests,...crests.legacy_records].find(row => row.id === style.crest && row.version === style.crestVersion);
      const [sourceBody,sourceRacket,head] = await Promise.all([get(record?.path),get(asset.racket),headLayer(dna,view)]);
      const skin=palette.skin[Number(dna.skin.slice(1))-1];
      const body = tint(sourceBody,[...cropColors(palette,'skin',skin),
        ...['primary','secondary','trim','pants'].flatMap(part => cropColors(palette,part,style.kit[part]))],
        (bytes,out)=>weave(bytes,out,asset,style,skin,kit));
      const racket = tint(sourceRacket,cropColors(palette,'racket',palette.racket[Number(style.racket.slice(1))-1]));
      patternRacket(racket,asset,kit);
      const image = canvas(96,80), ctx = image.getContext('2d');
      function layer(surface,x,y) {
        if (left) {
          ctx.save();
          ctx.translate(96,0);
          ctx.scale(-1,1);
          ctx.drawImage(surface,x,y);
          ctx.restore();
        } else ctx.drawImage(surface,x,y);
      }
      // Split only the two swing poses. Portraits, other poses and the story
      // sequence still receive the original fully composed image.
      const swing=pose==='hit_1'||pose==='hit_2';
      if (!swing) layer(racket,0,0);
      layer(body,0,0);
      if (view === 'front' && crest) {
        const x = asset.headAttach[0]+crests.front_anchor_offset[0];
        const y = asset.headAttach[1]+crests.front_anchor_offset[1];
        const pixels = body.getContext('2d').getImageData(x,y,3,3).data;
        let light = 0;
        for (let i=0;i<pixels.length;i+=4) light += .2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
        const shade = light/9 > 138 ? 'dark' : 'light';
        const mark = await get(crest.marks['3_'+shade] ?? crest.marks['3']);
        ctx.drawImage(mark,mirrorMarkX(x,3,left),y);
      }
      if(swing) {
        // The service lean reveals the neck. Keep just that small kit crop
        // before the head is applied, not a second copy of the full sprite.
        const [cx,cy]=asset.headAttach;
        entry.torso=canvas(16,17);
        entry.torso.getContext('2d').drawImage(image,(left?96-cx:cx)-8,cy-3,16,17,0,0,16,17);
      }
      layer(head,...asset.headTop);
      if (swing) {
        entry.figure=canvas(96,80);
        entry.head=head; // Cached portrait re-layered above the service arms.
        entry.figure.getContext('2d').drawImage(image,0,0);
        entry.racket=racket;
        entry.anchors=asset;
        ctx.globalCompositeOperation='destination-over';
        layer(racket,0,0);
        ctx.globalCompositeOperation='source-over';
      }
      return image;
    }).then(image => { entry.image = image; return image; },error => { errors.add(error.message); return null; });
    return entry;
  }

  return {
    kits, heads, crests, teams, frame, issues:() => [...errors],
    portrait:dna => headLayer(dna,'front'),
    crestIcon(id,version) {
      const record = [...crests.crests,...crests.legacy_records].find(row => row.id === id && row.version === version);
      return record ? get(record.icons['32'] ?? record.icons['16']) : null;
    },
  };
}
