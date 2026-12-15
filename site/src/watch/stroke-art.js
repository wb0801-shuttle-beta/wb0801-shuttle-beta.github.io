import { dressRig } from './pixel-atelier.js';
// Original ART-K1 extension. The athlete's own crest, shirt, head and racket
// remain the source of truth. The additional pixel pieces are cached beside
// that exact tinted sprite; no timeline, random stream or persistent state.
const atlasBySprite = new WeakMap();
const ink='#142537';
const side=detail=>(detail.view==='rear'?1:-1)*(detail.left?-1:1);

// All parts except the two handed head views are vertical or face right.
// The stroke solver owns hand and cork positions; paint never nudges them.
function prepare({sprite,skin,uniform,view,left}) {
  const sheet=document.createElement('canvas');
  sheet.width=96;sheet.height=64;
  const c=sheet.getContext('2d');
  c.imageSmoothingEnabled=false;
  const [shade,mid,light,high=light]=skin??['#a96551','#d88e65','#f3b783','#ffdbab'];
  const kit=uniform?.kit;
  const [deep,shirt,sky]=kit?.primary??['#213e69','#3466a0','#4b91c6'];
  const [dark,shorts,edge]=kit?.pants??['#273346','#3d4e63','#586d7b'];
  const trim=kit?.trim?.[2]??'#ffe0a0';
  const palette={X:ink,s:shade,m:mid,l:light,i:high,t:trim,h:sky,p:shirt,d:deep,
    b:dark,g:shorts,a:edge,w:'#f5f8fb',r:'#b6d5df'};
  function stamp(x,y,rows) {
    for(let j=0;j<rows.length;j++)for(let i=0;i<rows[j].length;i++){
      const color=palette[rows[j][i]];
      if(color){c.fillStyle=color;c.fillRect(x+i,y+j,1,1);}
    }
  }
  // Knee sock / calf, cuffed sleeve, wrist, upper leg.
  stamp(0,0,['.XXXX.','XmlmsX','XmllsX','XmllsX','XmlmsX','XmmmsX','XrrrrX','XwwwrX','XrrraX','.XXXX.']);
  stamp(8,0,['..XXXX...','.XhhppXX.','XhhhpppdX','XhhppppdX','XhppppddX','XppppdddX','XtttttttX','.XdddddX.','..XXXXX..']);
  stamp(18,0,['.XXX.','XmlsX','XmimX','XmlmX','XmlsX','XmlsX','XrwrX','XrrrX','.XXX.']);
  stamp(24,0,['.XXXXX.','XaaggdX','XagggbX','XaggbbX','XaggbbX','XbbbbbX','XmmmsmX','.XmmsX.','..XXX..']);
  // An open balancing hand, conventional grip, index finger and thumb
  // pinching the feather rim, and a clenched fist at the end of a point.
  stamp(32,0,['..X.X..','.XiXiXX','XXlllml','XilllmX','XllmmX.','.XmssX.','..XXX..']);
  stamp(40,0,['..XXX..','.XiiiX.','XillllX','XmlllX.','XmmlmmX','.XsssX.','..XXX..']);
  stamp(48,0,['..XXXX.','.XiilX.','XmlXX..','XlllXX.','XmllmlX','.XmsXX.','..XX...']);
  stamp(56,0,['.XXXXX.','XlliliX','XlllllX','XmlmmsX','XmllmsX','.XsssX.','..XXX..']);
  // Shoe: ground plant and toe push. The sole (not the ankle) is the pivot.
  stamp(0,12,['.XXXXX.....','XapthXX....','XgwwrawXX..','XggarrrwwX.','XwwwwwwwwwX','.XXXXXXXXX.']);
  stamp(12,12,['.XXXX......','XapptXX....','XawwwrrX...','XwwgarawXX.','.XXwwwrrwwX','...XXXXXXX.']);
  // Tee hem, original trim colors, both authentic lower-kit variants.
  stamp(24,12,(sprite.costume?.skirt ?? (uniform?.bottom==='skirt'))?
    ['..XXXXXXXXXXXXXXX..','..XggagggagggaggX..','.XggaaggagaggaggX..','.XgaaggagagagagagX.',
     '.XgagggagagagaggbX.','XagagagagagagagabbX','XtttttttttttttttttX','XbbbbbbbbbbbbbbbbbX','XXXXXXXXXXXXXXXXXXX']:
    ['.XXXXXXXXXXXXXXXXX.','.XaagggggggggggbbX.','.XhggggggaggggggbX.','XghggggggbggggghgbX',
      'XghgggggbXbgggghgbX','XapbbbbXX.XXbbbppbX','XXXXXXX.....XXXXXXX']);
  // Shaft runs from the grip to the stamped string-bed centre.
  stamp(46,12,['XXXXX','XtttX','XdddX','XtttX','XaaaX','XrwX.','XrwX.','XrwX.','XrwX.','XrwX.',
      'XrwX.','XrwX.','XrwX.','XrwX.','XrwX.','XrwX.','XrwX.','XrwX.','XaaX.','.XX..']);
  // Three-quarter views are derived from the actual face/hair composition.
  // Warp columns around the centre and keep the source hairline. The rear
  // view reveals an ear/cheek, not a duplicate front-facing pair of eyes.
  for(const direction of [-1,1]){
    const x=direction<0?0:30;
    for(let u=0;u<26;u++){
      const q=(u+.5)/13-1;
      const shift=direction*(view==='front'?3.4:-2.7)*(1-q*q);
      const col=Math.min(27,Math.max(0,Math.floor(14+14*q-shift)));
      c.drawImage(sprite.head,left?27-col:col,0,1,28,x+u,34,1,28);
    }
    if(view==='rear'){
      c.save();c.translate(x+(direction<0?26:0),34);c.scale(direction,1);
      stamp(19,13,['...XX..','..XmlX.','.XmllXX','.XllliX','XmllmlX','XmsmmX.','.XssX..','..XX...']);
      c.restore();
    }
  }
  // Two tiny expression patches share the spare area on this athlete's
  // existing 96x64 motion sheet. Hair, headband, jaw and eyes remain theirs.
  if(view==='front'){
    const [victory,defeat]=[
      ['lllllll','XXXXXXX','XwwwwwX','lXXXXXl'],
      ['lllllll','llXXXll','lXlllXl','lllllll'],
    ];
    stamp(60,34,victory);
    stamp(68,34,defeat);
  }
  dressRig(c,sprite.costume,skin);
  atlasBySprite.set(sprite,sheet);
  return sheet;
}

// A service plant never drifts with a shoulder turn. The lifted foot tucks in
// on a run while its partner extends; during a lunge the lead foot reaches
// farther. Both the ink on the floor and the actual shoe use these coordinates.
export function soleAt({stride=0,spread=0,lift=0,style},dir) {
  if(style==='serve-short'||style==='serve-long')spread=0;
  const tuck=Math.max(0,stride*dir);
  const reach=Math.max(0,spread*dir);
  return {x:48+dir*(7+8*reach+3*Math.abs(spread)-4*tuck),
    y:71-lift-tuck*6, tuck};
}

function part(ctx,sheet,u,v,w,h,ax,ay,bx,by,width,extra=1) {
  const x=bx-ax,y=by-ay;
  const length=Math.hypot(x,y);
  if(length<.1)return;
  // Rotate a native pixel strip between anchors, extending through each
  // joint by one sprite pixel. This avoids seams at sub-pixel device ratios.
  ctx.save();
  ctx.transform(y/length,-x/length,x/length,y/length,ax,ay);
  ctx.drawImage(sheet,u,v,w,h,-width*.5,-extra,width,length+extra*2);
  ctx.restore();
}

export function paintService(ctx,detail,pose) {
  const {placement:{x,y,width,height},sprite,uniform,left}=detail;
  if(!sprite?.figure||!sprite.racket||!sprite.anchors||!sprite.head)return;
  const sheet=atlasBySprite.get(sprite)??prepare(detail);
  const {headAttach:[cx,cy],headTop:[,hy],racketHead:[u,v]}=sprite.anchors;
  const sx=width/96,sy=height/80,sign=side(detail);
  const {lean=0,twist=0,lift=0,stride=0,spread=0,bend=0,slice=0,energy=0}=pose;
  const center=left?96-cx:cx;
  const turn=Math.abs(twist), drop=bend*4-lift;
  const hip=48+lean*.20+spread*1.6;
  const waist=cy+14+drop;
  const shoulderY=cy+4+drop;
  const shoulderX=center+lean*.62;
  const gripX=(pose.grip.x-x)/sx,gripY=(pose.grip.y-y)/sy;
  const headX=(pose.head.x-x)/sx,headY=(pose.head.y-y)/sy;
  const freeX=(pose.freeHand.x-x)/sx,freeY=(pose.freeHand.y-y)/sy;
  ctx.save();
  ctx.globalAlpha=detail.opacity??1;
  ctx.imageSmoothingEnabled=false;
  ctx.translate(x,y);ctx.scale(sx,sy);
  function leg(dir) {
    const shoe=soleAt(pose,dir);
    const kneeX=hip+dir*(6+3*bend+1.6*shoe.tuck)+spread*3+twist*(1+energy);
    const kneeY=waist+7-2.4*shoe.tuck-2*bend;
    part(ctx,sheet,0,0,6,10,kneeX,kneeY,shoe.x,shoe.y-3,6,1);
    part(ctx,sheet,24,0,7,9,hip+dir*4,waist+2,kneeX,kneeY+1,8,1);
    ctx.save();
    ctx.translate(shoe.x,shoe.y);ctx.scale(dir,1);
    ctx.drawImage(sheet,shoe.tuck>.3?12:0,12,11,6,-4,-6,11,6);
    ctx.restore();
  }
  const step=stride>0?1:-1;
  leg(step);leg(-step);
  const skirt=(sprite.costume?.skirt ?? (uniform?.bottom==='skirt'));
  ctx.drawImage(sheet,24,12,19,skirt?9:7,hip-9.5,waist+.5,19,skirt?9:7);

  function arm(dir,handX,handY,handTile) {
    const ax=shoulderX+dir*(6-2*turn);
    const joint=dir===sign&&pose.elbow;
    const elbowX=joint?(joint.x-x)/sx:(ax+handX)*.5+dir*3;
    const elbowY=joint?(joint.y-y)/sy:(shoulderY+handY)*.5+3-energy*1.5;
    part(ctx,sheet,18,0,5,9,ax,shoulderY,elbowX,elbowY,6,1.5);
    if(!sprite.costume?.sleeveless)part(ctx,sheet,8,0,9,9,ax,shoulderY,ax+(elbowX-ax)*.65,shoulderY+(elbowY-shoulderY)*.65,8,2);
    part(ctx,sheet,dir===sign&&sprite.costume?.band?66:18,0,5,9,elbowX,elbowY,handX,handY,5.5,1.5);
    ctx.drawImage(sheet,handTile,0,7,7,handX-3.5,handY-3.5,7,7);
  }
  const pinching=pose.shuttle&&Math.abs(freeX-(pose.shuttle.x-x)/sx)<7&&freeY<(pose.shuttle.y-y)/sy;
  const freeTile=pose.won&&pose.reaction>.2?56:pinching?48:32;
  const behind=turn>.22&&twist*sign*(detail.view==='rear'?1:-1)>0;
  if(behind)arm(-sign,freeX,freeY,freeTile);
  // The torso layer carries the real front crest. A single shear leans the
  // neck over the weight-bearing leg; front/back heads retain their DNA.
  const narrow=1-turn*.16;
  const shear=(hip-shoulderX)/10;
  ctx.save();
  ctx.transform(narrow,0,shear,1,shoulderX,shoulderY);
  if(sprite.torso)ctx.drawImage(sprite.torso,-8,-7,16,18);
  else ctx.drawImage(sprite.figure,center-8,cy-3,16,17,-8,-7,16,18);
  ctx.restore();
  if(!behind)arm(-sign,freeX,freeY,freeTile);
  arm(sign,gripX,gripY,40);
  ctx.save();
  ctx.translate(center+lean+twist,cy+drop+(pose.nod||0));
  ctx.rotate((lean*.013+twist*.067)*(pose.style==='smash'?1.35:1));
  if(turn>=.42)ctx.drawImage(sheet,twist<0?0:30,34,26,28,-13,hy-cy,26,28);
  else {
    ctx.scale((left?-1:1)*(1-turn*.12),1);
    ctx.drawImage(sprite.head,-14,hy-cy);
    if(detail.view==='front'&&pose.reaction>.52)
      ctx.drawImage(sheet,pose.won?60:68,34,7,4,-3,hy-cy+18,7,4);
  }
  ctx.restore();
  // Keep the native racket palette and the centre of the string bed.
  // Rotate around that centre, never around the grip. Face slice changes
  // apparent width but not shaft length or the cork's contact pixel.
  part(ctx,sheet,46,12,5,20,gripX,gripY,headX,headY,Math.max(3.2,1.85/sx),.25);
  ctx.translate(headX,headY);
  ctx.rotate(Math.atan2(headY-gripY,headX-gripX)+Math.PI*.5);
  const face=13*(1-.59*Math.abs(slice));
  ctx.drawImage(sprite.racket,u-6,v-7,13,15,-face/2,-7.5,face,15);
  ctx.restore();
}
