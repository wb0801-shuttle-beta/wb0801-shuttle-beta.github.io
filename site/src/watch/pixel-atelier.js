// REVIVAL 01. Original ART-K1 artwork, composited once in native coordinates.
// No world state, persistence, network request, or competition RNG.
export const extraSkin=[['#794437','#b97052','#df8962','#ffbf93'],['#402930','#693e33','#935940','#c98961']];
export const extraHair=[
  ['#23202b','#35262b','#623e38','#98604b'],['#3e2233','#672c44','#a04355','#dc8270'],
  ['#423747','#726174','#b79c97','#f5dac0'],['#122437','#173d51','#2c6975','#73b6ae'],
];
const ink='#202c40',ivory='#f6fbff';
const tape={'02':['#375573','#e2edf7','#ffffff'],'03':['#842742','#e24854','#ffa16b'],'04':['#10596d','#16adac','#84fff3']};
const shoes={'02':['#2e5267','#e9f5fa','#40c7bb','#fdffff'],'03':['#242238','#503155','#ff6344','#ffbd6a'],'04':['#292239','#615797','#ffd57d','#f9f1d0']};
const rackets={'02':['#59233a','#ee6262','#ffd798','#f9eeea'],'03':['#343361','#8971dd','#c7a1ff','#e4f2ff'],'04':['#604521','#dea43c','#fff09e','#fbf0c9']};
const brush=c=>(x,y,w,color,h=1)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
function stamp(draw,x,y,rows,colors,flip=false){
  for(const [v,row] of rows.entries())for(let u=0;u<row.length;u++){
    const color=colors[row[u]];
    if(color)draw(x+(flip?row.length-1-u:u),y+v,1,color);
  }
}

// Four cuts: tapered, round cheeks, square jaw, narrow oval.
// Half-widths start at the temple and end at the chin.
const jaws=[
  [10,10,10,9,9,8,7,6,5,3],
  [11,11,11,11,11,10,10,9,7,5],
  [11,11,11,11,10,10,10,9,8,7],
  [10,10,10,10,10,9,8,7,6,4,2],
];
export function paintFeatures(surface,dna,view,skin){
  const c=surface.getContext('2d'),d=brush(c);
  const [deep,mid,light,shine]=skin;
  const f=Number(dna.face.slice(-2))-9,front=view==='front',expression=dna.atelier?.expression;
  const colors={x:ink,b:'#412b39',w:ivory,i:'#6b574c',m:mid,h:shine,s:deep};
  if(f>=0){
    const widths=[6,8,9,10,10,11,11,11,11,11,11,11,...jaws[f]];
    for(const [i,r] of widths.entries()){
      const y=3+i;
      d(14-r,y,2*r,ink);
      if(i===0||i===widths.length-1)continue;
      d(15-r,y,r*2-2,deep);
      if(i<widths.length-2)d(15-r,y,r*2-3,mid);
      if(i<widths.length-3)d(17-r,y,2*r-5,light);
      if(i<7)d(18-r,y,r,shine);
    }
    for(const side of [false,true])stamp(d,side?23:1,12,['.xx.','xmmx','xhms','xlms','xmmx','.xx.'],
      {x:ink,h:shine,m:mid,s:deep,l:light},side);
    if(!front)return;
    for(const side of [false,true])stamp(d,side?16:7,11,[
        ['.bbb.','.....','.xxx.','xwibw','wwbbw','.ii..'],
        ['..bb.','.b...','.....','.xxx.','xwibx','.wib.'],
        ['bb...','.bbb.','.....','xxxx.','wbiw.','.ii..'],
        ['.bb..','...b.','xxxx.','bwibx','wbiwx','.ii..'],
      ][f],colors,side);
    d(14,17,1,mid);
    if(f===1)for(const x of [6,8,20,22])d(x,18,1,deep);
    if(f===2){d(10,12,1,light);d(9,11,1,light);}
    if(f===3){d(8,17,2,mid);d(19,17,2,mid);}
    stamp(d,12,19,[['....','.bb.'],['b..b','.bb.'],['...b','bbb.'],['....','bbbb']][f],colors);
  }
  if(!front||!expression||expression==='01')return;
  for(const side of [false,true]){
    const x=side?16:6;
    d(x,11,6,light,6);
    const rows=expression==='02'?['bb....','..bb..','....b.','.xxxx.','.wbbw.','..ii..']:
      expression==='03'||side?['..bb..','.b..b.','......','..xx..','.x..x.','......']:
      ['.bbb..','....b.','.xxx..','xwibx.','wwbbw.','.iii..'];
    stamp(d,x,11,rows,colors,side);
  }
  d(11,19,7,light,3);
  stamp(d,12,19,expression==='02'?['.....','.bbbb']:expression==='03'?['bbbbb','bwwwb','.bbb.']:['....b','.bbb.'],colors);
}

const crowns=[
  [[7,11,20,23],[5,24],[4,25],[4,25],[3,25],[3,25],[3,25],[3,24],[4,23]],
  [[9,12,15,18],[7,21],[4,23],[3,24],[2,25],[2,25],[2,26],[2,26],[3,25]],
  [[11,16],[8,19],[6,22],[5,23],[4,24],[3,25],[3,25],[3,25],[3,25]],
  [[6,10,16,18],[7,19],[5,22],[4,23],[3,25],[2,25],[2,25],[3,24],[3,24]],
];
const fringes=[
  [14,12,12,11,10,10,9,8,8,8,8,8,8,9,9,10,10,11,12,14],
  [15,13,11,12,11,10,9,10,10,9,10,11,10,9,11,12,10,11,13,15],
  [16,14,12,12,11,11,11,10,10,9,9,8,8,9,9,10,11,13,14,17],
  [13,12,11,10,9,9,9,9,10,11,11,10,10,11,12,10,10,12,13,15],
];
export function paintHair(surface,dna,view,hair) {
  const d=brush(surface.getContext('2d'));
  const [a,b,l,h]=hair, colors={x:ink,a,b,l,h,t:'#ffb960',w:ivory};
  const n=Number(dna.hair.slice(-2))-9,rear=view==='rear',female=dna.body==='F';
  const flip=n===2?!female:rear;
  const px=(x,y,w,color)=>d(flip?28-x-w:x,y,w,color);
  for(let y=0;y<9;y++){
    const span=crowns[n][y];
    for(let j=0;j<span.length;j+=2){
      const x=span[j],w=span[j+1]-x+1;
      px(x,y,w,ink);
      if(y)px(x+1,y,w-2,a);
      if(y>1)px(x+2,y,w-5,b);
    }
  }
  for(let x=3;x<=24;x++){
    const depth=rear?19+Math.min(3,Math.floor((10-Math.abs(14-x))/2)):fringes[n][Math.min(19,Math.max(0,x-4))];
    for(let y=8;y<=depth;y++){
      if(rear&&y>=16&&(x<5||x>22))continue;
      px(x,y,1,x===3||x===24||y===depth?ink:y>=depth-2||x>20||x<5?a:b);
    }
  }
  if(n===0){
    if(female)for(const side of [false,true])stamp(px,side?19:0,0,
      ['..xxxxx..','.xabbllx.','xablhhbbx','xblhlbaax','xbllbaabx','.xbbbbax.','..xtttx..'],colors,side);
    else for(let x=6;x<22;x+=4)stamp(px,x,0,['.xx.','xlbx','hlab','lbbb'],colors);
    stamp(px,5,4,['....lllllhhhl..','..llhlbbllbbbll','.llblbbbbbabbbl','lbba..a...a...b'],colors);
  }else if(n===1){
    const curl=['.xxx.','xlhlx','xblax','.bba.'];
    for(const [x,y] of [[2,5],[4,2],[8,1],[12,2],[16,0],[20,2],[22,5],[7,5],[11,6],[16,5]])stamp(px,x,y,curl,colors);
    if(female)for(const side of [false,true])stamp(px,side?23:0,9,
      ['.xx..','xbbx.','xlbax','xabax','.xlbx','.xttx','xlbax','xablx','.xllx','.xbal','xlbax','xbabx','.xttx','.xlbx','xllbx','xbbx.','xxx..'],colors,side);
    else if(rear)for(const x of [5,9,13,17,20])stamp(px,x,11,['.ll.','lbba','aaba'],colors);
  }else if(n===2){
    stamp(px,4,2,['.......llhhll...','.....lllhlllll..','...llhhllllbbb..','..llhlllbbba....','.llllbbbaa......',
      'llbbbaa.........','bbba............'],colors);
    if(female)for(const side of [false,true])stamp(px,side?22:0,8,
      ['..xbbx','.xblbx','.xblbx','.xblbx','.xblbx','.xbbbx','xblbax','xblbax','xblbax','xbbaax','xbbaax','xbaaxx','.xaax.','..xxx.'],colors,side);
    else stamp(px,21,6,['bbax.','bbax.','laaax','alaax','aallax','aaalx','lalax','alax.','.ax..','.x...'],colors);
  }else{
    stamp(px,4,0,['.xxxxx...xxx.....','..xbbbxxxblx.....','..xlbbbbblhxxxx..','x.xllbbbbllhhllx.',
      'xxbblhhllbbbblllx','.abbbbllhhlllbbb.','..abbabbllllbbba.','...a..a....aba...'],colors);
    if(female)stamp(px,rear?3:19,1,
      ['.xxxxx...','xblhllx..','xbabblbx.','xttx.bbx.','.xx..xlbx','.....xlbx','.....xblx','.....xblx','.....xblx','......xbx','......xax','......xax','.....xax.','....xxx..'],colors,rear);
    else stamp(px,6,5,['..lhllbb.......','.lllbbaaa..bb..','lhhba......a...','llba...........','bba............','aa.............','x..............'],colors);
  }
  if(rear){
    for(let x=6;x<21;x+=4)stamp(px,x,10+Math.floor(Math.abs(14-x)/5),['ll.','bl.','ba.','aa.','.a.'],colors);
    if(female&&n===3)stamp(px,10,10,['.xxxxxx.','xttttttx','xblhlbbx','xblblabx','xbalabab','xabllbax','xblllbax','xbbllbax','.xbllbax','.xblbax.','..xbbax.','..xaax..','..xxx...'],colors);
  }
}

export function paintBand(surface,dna,view) {
  const tint=tape[dna.atelier?.band];
  if(!tint)return;
  const c=surface.getContext('2d'),d=brush(c);
  const [dark,base,light]=tint;
  c.save();c.globalCompositeOperation='source-atop';
  d(2,8,24,dark,3);d(3,8,22,base,2);d(6,8,11,light);
  for(const x of [2,23]){d(x,9,3,dark,3);d(x,9,2,base,2);}
  if(view==='front'){
    d(17,8,2,dark);d(16,9,2,dark);d(19,8,1,dark);d(18,9,1,dark);
  }
  c.restore();
  if(view==='rear')stamp(d,18,9,['.xx..','xhhx.','xbbx.','.xlhx','.xblx','xbx.x','xx...'],{x:ink,l:light,h:base,b:dark});
}

// Use source masks, not tinted color comparisons (players can make their
// shirt colors deliberately match the skin/outline).
const fromHex=value=>[1,3,5].map(i=>Number.parseInt(value.slice(i,i+2),16));
const knit=new Set([0x213e69,0x3466a0,0x4b91c6,0x81c8e0,0x635e49,0xc2c2ad,0xe8e8d3]);
const skinMask=new Set([0xa96551,0xd88e65,0xf3b783,0xffdbab]);
const bootMask=new Set([0x273346,0x3d4e63,0x586d7b,0xe2a25d,0xe8e8d3]);
const pack=(p,i)=>p[i]*65536+p[i+1]*256+p[i+2];
export const patternNames=['经典','撞色','斜纹','拼色','凌羽','破晓','折光','风翼'];
export function dress(atelier,style) {
  const pattern=Number(style.pattern.slice(-2));
  return {
    personal:!!atelier,pattern,palette:style.kit,sleeveless:pattern===5||pattern===8,
    skirt:atelier?['02','04'].includes(atelier.bottom):style.bottom==='skirt',
    inset:atelier?.bottom==='03',pleats:atelier?.bottom==='04',
    boot:shoes[atelier?.shoes],band:tape[atelier?.wrist],hoop:rackets[atelier?.racket],
  };
}
export function weave(bytes,out,asset,style,skin,kit) {
  if(kit.pattern<=4&&!kit.inset&&!kit.pleats&&!kit.band&&!kit.boot)return;
  const [cx,cy]=asset.headAttach,[gx,gy]=asset.grip;
  const [shadow,base,highlight]=style.kit.primary.map(fromHex);
  const [dark,panel,shine]=style.kit.secondary.map(fromHex);
  const trim=fromHex(style.kit.trim[2]);
  const skinRgb=skin.map(fromHex),bands=kit.band?.map(fromHex),shoe=kit.boot?.map(fromHex);
  const laces=[];
  if(shoe)for(let y=62;y<70;y++)for(let x=24;x<72;x++){
    const i=4*(96*y+x);
    if(bytes[i+3]&&pack(bytes,i)===0xe2a25d)laces.push([x,y]);
  }
  const dir=Math.sign(gx-cx);
  // Raised and extended wrists bend along different axes; never paint the
  // fingers, head or contact anchor. The motion rig uses a separate cuff.
  const high=gy<cy-7,extended=!high&&Math.abs(gx-cx)>18;
  for(let y=cy-13;y<72;y++)for(let x=20;x<76;x++){
    const i=4*(96*y+x);
    if(!bytes[i+3])continue;
    const mask=pack(bytes,i), dx=x-cx,dy=y-cy,k=Math.abs(dx);
    let col;
    if(kit.pattern>4 && dy>=0 && dy<=16 && knit.has(mask)){
      if(k>=8&&dy<=10){
        col=kit.sleeveless?skinRgb[dy<5?2:1]:dy>6?panel:base;
      }else{
        switch(kit.pattern){
          case 5: {
            const v=dy+Math.floor(k*.76);
            col=v===9?trim:v===10?dark:v===7||v===8?panel:k>5?shadow:base;
            break;
          }
          case 6: {
            const v=dx+dy-(dy>=9?3:0);
            col=v===5?trim:v>=6&&v<=8?panel:v===9?dark:v>9?shadow:base;
            break;
          }
          case 7: {
            const v=Math.floor((dy+dx+16)/5),u=Math.floor((dy-dx+16)/5);
            col=dy<5?base:[base,highlight,panel,shadow][(u*3+v)%4];
            break;
          }
          case 8: {
            const v=dy+Math.floor(k*.9);
            col=k<=1?base:v===12||v===15?shine:v===13||v===16?panel:k>=6?shadow:base;
            break;
          }
        }
        if(k===7&&kit.sleeveless&&dy<10)col=panel;
      }
    }else if((kit.inset||kit.pleats)&&dy>=18&&dy<=24&&(mask===0x273346||mask===0x3d4e63||mask===0x586d7b)){
      if(kit.inset&&k>=5&&k+dy>=25)col=k===6?panel:highlight;
      if(kit.pleats)col=dy===23?trim:k%4===1?panel:k%4===0?shadow:base;
    }
    if(bands&&skinMask.has(mask)){
      const across=(gx-x)*dir;
      const along=high?y-gy:extended?Math.round((across+(y-gy)*.45)*.9):across;
      if(along>=3&&along<=5&&(high?Math.abs(x-gx)<=4:Math.abs(y-gy)<=6))
        col=bands[along===3?0:along===4?2:1];
    }
    if(shoe&&y>=62&&bootMask.has(mask)){
      for(const [lx,ly] of laces){
        const vx=(x-lx)*Math.sign(lx-48),vy=y-ly;
        if(vy<0||vy>3||vx< -4||vx>6)continue;
        const panel=kit.boot===shoes['02']?vx===vy-1||vx===vy:
          kit.boot===shoes['03']?vx+vy>2:Math.abs(vx)===1||Math.abs(vx)===2;
        col=vy===3?shoe[3]:panel?shoe[2]:vx< -1?shoe[0]:shoe[1];
      }
    }
    if(col)out.set(col,i);
  }
}

export function patternRacket(surface,asset,kit) {
  if(!kit.hoop)return;
  const c=surface.getContext('2d'),d=brush(c),[cx,cy]=asset.racketHead;
  const [shadow,accent,edge,mesh]=kit.hoop;
  const rim=kit.hoop===rackets['02']?[3,4,5,5,6,6,6,6,6,6,6,5,5,4,2]:
    kit.hoop===rackets['03']?[2,3,4,5,5,5,5,5,5,5,5,5,4,3,2]:
      [2,3,4,5,5,6,6,6,6,6,5,5,4,3,2];
  c.clearRect(cx-6,cy-7,13,15);
  for(const [j,r] of rim.entries()){
    const y=cy-7+j;
    d(cx-r,y,2*r+1,ink);
    if(j===0||j===14)continue;
    d(cx-r+1,y,r*2-1,j<5?edge:accent);
    if(j<=1||j>=13)continue;
    for(let i=2-r;i<=r-2;i++){
      const cross=kit.hoop===rackets['04']?(i+j)%3===0||(i-j)%3===0:
        kit.hoop===rackets['03']?i%3===0||j%3===0:i%2===0||j%2===0;
      d(cx+i,y,1,cross?mesh:shadow);
    }
  }
}

// E74's articulated renderer redraws the limbs from a different atlas.
// Stamp the same gear on its cached motion sheet, not the playing surface.
export function dressRig(c,kit,skin){
  if(!kit)return;
  const d=brush(c);
  if(kit.boot){
    const [s,b,h,w]=kit.boot;
    const upper=kit.boot===shoes['02']?['XsbwhXX....','XssbhhbXX..','XssbbhhbbX.']:
      kit.boot===shoes['03']?['XsbbwXX....','XssbwhhXX..','XssbbbhhhX.']:
      ['XshbhXX....','XshbhbbXX..','XshbhbbbbX.'];
    stamp(d,0,12,['.XXXXX.....',...upper,'XwwwwwwwwwX','.XXXXXXXXX.'],{X:ink,s,b,h,w});
    stamp(d,12,12,['.XXXX......','XsbhbXX....','XsshbbwX...','XssbhbbhXX.','.XXwwhwwwwX','...XXXXXXX.'],{X:ink,s,b,h,w});
  }
  if(skin&&(kit.personal||kit.sleeveless))stamp(d,18,6,['XmlsX','XmmsX'],{X:ink,m:skin[1],l:skin[2],s:skin[0]});
  if(kit.band){
    const [a,b,h]=kit.band;
    c.drawImage(c.canvas,18,0,5,9,66,0,5,9);
    stamp(d,66,5,['XhahX','XhbbX','XaaaX'],{X:ink,a,b,h});
  }
  if(kit.inset||kit.pleats){
    const {primary,secondary,trim}=kit.palette,colors={b:primary[1],s:primary[0],h:secondary[1],t:trim[2]};
    if(kit.pleats)stamp(d,24,13,[
      '...bsbhbbsbhbsbb...','..bbsbhbbsbhbsbbb..','..bbsbhbbsbhbsbbb..','.bbhsbhbbsbhbshbbb.',
      '.bbhsbhbbsbhbshbbb.','.ttttttttttttttttt.','.sssssssssssssssss.'],colors);
    else for(const side of [false,true])stamp(d,side?38:24,13,['..bhb','.bhbb','.bhbb','.hhbb','.hbs.'],colors,side);
  }
  if(kit.hoop){
    d(47,13,3,kit.hoop[1]);d(47,15,3,kit.hoop[2]);d(47,17,1,kit.hoop[0],12);
  }
}

