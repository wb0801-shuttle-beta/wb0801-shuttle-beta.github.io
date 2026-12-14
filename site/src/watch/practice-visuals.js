import { personOnCourt,placeCourtSprite } from './pixel-camera.js';
import { screenFlight } from './story-shuttle.js';

// Render-only. A tournament level comes from the edition, never its title,
// current round, players or standings. Unknown levels borrow the unranked hall.
const halls={
  training:{wall:'#305251',panel:'#447364',rail:'#9acbb6',trim:'#f5d594',mat:'#2d705e',
    floor:['#186751','#278265','#278069'],edge:'#226953',apron:'#856448',base:'#523d32'},
  localHall:{wall:'#1b424b',panel:'#245766',rail:'#88cfc3',trim:'#caeee1',mat:'#297466',
    floor:['#1c6d59','#2c8366','#28795f'],edge:'#236651',apron:'#795f4c',base:'#483e36'},
  openHall:{wall:'#163c56',panel:'#24587e',rail:'#82c4df',trim:'#daefff',mat:'#18737a',
    floor:['#176768','#197c76','#19746b'],edge:'#155e5c',apron:'#285578',base:'#18374f'},
  tourHall:{wall:'#102843',panel:'#1c4267',rail:'#4ebdd3',trim:'#8ce1dc',mat:'#175e70',
    floor:['#14566b','#16767b','#1d686c'],edge:'#165463',apron:'#1e4468',base:'#101e39'},
  finalsHall:{wall:'#101d3a',panel:'#263656',rail:'#c49653',trim:'#ffdc8a',mat:'#216069',
    floor:['#15525b','#19736c','#155f60'],edge:'#174e58',apron:'#253458',base:'#121f39'},
};

export function venueTier(level) {
  switch(level) {
    case 'local': case 'regional': return 'localHall';
    case 'national': case 'future-series': case 'international-series': case 'international-challenge':
    case 'club-team': return 'openHall';
    case 'super-100': case 'super-300': case 'super-500': case 'super-750': case 'super-1000':
    case 'continental': case 'national-team': return 'tourHall';
    case 'olympics': case 'world-championships': case 'world-tour-finals': return 'finalsHall';
    default: return 'training';
  }
}

export function arenaPalette(arena,practice=false) {
  return halls[practice?'training':venueTier(arena?.level)];
}

function polygon(ctx,fill,points) {
  ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
  for(const p of points.slice(1))ctx.lineTo(p.x,p.y);
  ctx.closePath();ctx.fillStyle=fill;ctx.fill();
}

// A bevel and unobtrusive run-off area distinguish the mat from the sidelines.
// The official white lines are painted over it by the existing metric renderer.
export function drawArenaMat({ctx,camera,width,height,arena},practice) {
  const p=(x,y)=>camera.project({x,y});
  const a=arenaPalette(arena,practice);
  const floor=ctx.createLinearGradient(0,0,0,height);
  floor.addColorStop(0,a.wall);floor.addColorStop(.55,a.apron);
  floor.addColorStop(1,a.base);
  ctx.fillStyle=floor;ctx.fillRect(0,0,width,height);
  const band=(x0,x1,y0,y1,fill)=>polygon(ctx,fill,[p(x0,y0),p(x1,y0),p(x1,y1),p(x0,y1)]);
  // Side-floor planks and a pair of low rails follow perspective.
  for(let i=-13;i<=13;i++){
    if(Math.abs(i)<4)continue;
    band(-7.8,7.7,i,i+.99,i%2?'#061d2522':'#a7e8df09');
  }
  for(const side of [-1,1]){
    band(-8,7.7,side*5.6,side*6,'#081f2b55');
    band(-8,7.7,side*5.6,side*5.65,'#bfd6d633');
    band(-8,7.7,side*7.4,side*9,'#0a192657');
  }
  // Keep the playable floor and furniture clear. When the canvas is much
  // wider than the projected mat, deaden the outer planks with side pads.
  // No flags, sponsors or additional event labels are inferred here.
  if(width>camera.unit*16){
    const pad=(x,y)=>({x:width/2+x,y});
    for(const side of [-1,1]){
      const inner=side*camera.unit*5.3,outer=side*width/2;
      const top=pad(inner*.73,0),bottom=pad(inner*1.28,height);
      polygon(ctx,practice?'#1e3844bd':a.wall+'d9',[top,pad(outer,0),pad(outer,height),bottom]);
      polygon(ctx,a.rail+'59',[top,pad(inner*.73+side*2,0),pad(inner*1.28+side*3,height),bottom]);
    }
  }
  band(-7.33,7.4,-3.78,3.78,'#0c272a');
  band(-7.24,7.4,-3.75,3.75,a.mat);
  for(const side of [-1,1]){
    band(-7.2,7.4,side*3.67,side*3.73,'#a4d7bc44');
    if(a===halls.tourHall||a===halls.finalsHall){
      // Run-off markings stay outside the playing mat, well clear of the lines.
      for(const x of [-5.8,2.1]){
        band(x,x+3.6,side*4.6,side*4.66,a.rail);
        band(x,x+.6,side*4.8,side*4.92,a.trim);
        band(x+.72,x+1,side*4.8,side*4.92,a.rail);
      }
    }
    band(-7.2,7.4,side*3.09,side*3.20,'#06221b26');
    // Small stitched corners; none read as legal lines or landing marks.
    for(const x of [-6.92,6.92])band(x-.12,x+.12,side*3.36,side*3.62,'#a3d4ae65');
  }
}

// Regional hall: daylight on a stepped mountain skyline behind low bleachers.
function paintWindows(box,width,h,a) {
  box(0,0,width,h,'#83b7c8');
  box(0,h*.42,width,h*.58,'#aad6d3');
  for(let x=3;x<width;x+=71){
    box(x,h*.27,32,3,'#d8e8df');box(x+9,h*.27-3,14,3,'#d8e8df');
  }
  for(let x=0;x<width;x+=4){
    const ridge=.55+.14*Math.sin(x*.05)+.07*Math.sin(x*.14);
    box(x,h*ridge,4,h*(1-ridge)+1,'#699aaa');
    const trees=.77+.08*Math.sin(x*.09)+(x%28)*.002;
    box(x,h*trees,4,h*(1-trees)+1,'#3f747c');
  }
  const bays=Math.max(4,Math.round(width/60));
  for(let i=0;i<bays;i++){
    const x=Math.round(i*width/bays),span=Math.ceil(width/bays);
    box(x,0,5,h,a.wall);box(x+4,0,2,h,'#517581');
    box(x+span/2,0,2,h,'#42616b');
    box(x+6,5,span-6,2,'#39606a');
  }
  box(0,0,width,4,a.wall);box(0,h-3,width,4,'#284552');
  box(0,h-4,width,1,a.rail);
}

// Daytime championships: a skylight strip and two banks of split-tail flags.
// These are court colours, never fabricated associations or sponsor logos.
function paintPennants(box,width,h,a) {
  box(0,0,width,h,a.wall);
  for(let x=0;x<width;x+=36){
    box(x+2,0,31,h*.67,'#345d7b');
    box(x+4,1,27,h*.42,'#639cb8');
    box(x+5,2,23,2,'#a7d7dc');
  }
  box(0,h*.6,width,3,'#506c86');
  box(0,h*.6,width,1,'#b6dfe5');
  for(const side of [-1,1])for(let i=0;i<3;i++){
    const x=Math.round(width*(.5+side*.31)+side*(i-1)*15)-5;
    const y=Math.round(h*.36),accent=i===1?a.rail:a.panel;
    const size=Math.max(8,Math.round(h*.7))+(i===1?4:0);
    box(x-1,y-1,13,2,a.trim);
    box(x,y,11,size,'#122f4e');
    box(x+1,y,9,size-2,accent);
    box(x+4,y,3,size-4,i===1?a.panel:a.trim);
    for(let v=0;v<3;v++)box(x+2+v,y+size-2+v,7-2*v,1,accent);
  }
}

// International roofs share a truss. Finals use a raised, gold-edged central
// canopy with inward-facing banks of lights; neither is an animated effect.
function paintRig(ctx,box,width,h,wall,a) {
  const finals=a===halls.finalsHall;
  box(0,0,width,h,'#0b162a');
  const centre=Math.round(width/2), span=Math.round(width*(finals ? .21 : .1));
  for(const side of [-1,1]){
    const lampX=width*(.5+side*.34);
    polygon(ctx,finals?'#c4dfff1c':'#7acaff1c',[
      {x:lampX-10,y:h*.56},{x:lampX+10,y:h*.56},
      {x:centre+side*width*.18+30,y:wall},{x:centre+side*width*.18-30,y:wall}]);
    for(let i=0;i<3;i++){
      const x=lampX+side*(i-1)*13;
      box(x-5,h*.28,11,7,'#354c6a');
      box(x-4,h*.28+1,9,4,'#b7d3e7');
      box(x-2,h*.28+1,5,3,'#e9eee3');
    }
    for(let x=0;x<span;x+=5){
      const y=finals?Math.round(x/span*h*.49):0;
      const start=centre+(side<0?-x-5:x);
      box(start,y,5,3,a.panel);box(start,y+3,5,2,a.rail);
    }
  }
  if(!finals){
    // A continuous ice-blue tour gantry above a split LED fascia.
    for(let x=0;x<width;x+=14){
      box(x,h-3,12,2,x%28?a.rail:a.panel);
      box(x+5,1,3,2,'#426887');
    }
    const banner=Math.round((h+wall)*.5)-2;
    box(0,banner-1,width,6,a.wall);
    for(let x=3;x<width;x+=48){
      box(x,banner,43,4,a.panel);
      box(x,banner,23,2,a.rail);
      box(x+25,banner,5,2,a.trim);
    }
  }else{
    box(centre-span,h*.72,span*2,3,'#344871');
    box(centre-span,h*.72,span*2,1,a.rail);
    for(let x=6;x<width;x+=19)box(x,h-2,4,1,'#81a2cc');
  }
}

// Small, original tier marks: foothill, double peak, tour wing and crown.
const marks={
  localHall: ['....#....','...#.#...','..#...#..','.#..#..#.','#########'],
  openHall:  ['..#...#..','.#.#.#.#.','#...#...#','..#...#..','.#######.'],
  tourHall:  ['###...###','..##.##..','.#######.','...###...','....#....'],
  finalsHall:['#...#...#','##.###.##','.#######.','..#####..','.#######.'],
};

function tierMark(box,tier,centre,y,rail,ink) {
  const unit=rail>=17?2:1;
  marks[tier].forEach((line,j)=>{
    for(let i=0;i<line.length;i++)if(line[i]==='#')
      box(centre+(i-4.5)*unit,y+(j-2.5)*unit,unit,unit,ink);
  });
}

export function drawPracticeBackdrop(layer){
  drawCourtBackdrop(layer,'飞羽训练馆');
}
export function drawCourtBackdrop({ctx,camera,width,arena},trainingLabel) {
  const tier=trainingLabel?'training':venueTier(arena?.level);
  const practice=tier==='training',a=halls[tier];
  const depth=Math.round(Math.max(28,camera.project({x:6.7,y:0}).y-10));
  const rail=Math.min(21,Math.max(14,Math.round(depth*.17)));
  const wall=depth-rail;
  ctx.save();
  ctx.beginPath();ctx.rect(0,0,width,depth);ctx.clip();
  const box=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));};
  box(0,0,width,depth,a.wall);
  if(practice) {
    // Warm-up hall: skylights and timber walls, not a full tournament crowd.
    box(0,0,width,wall,'#735a47');
    const bays=Math.max(4,Math.round(width/57));
    for(let i=0;i<bays;i++){
      const x=Math.round(i*width/bays),span=Math.ceil(width/bays);
      box(x,0,3,wall,'#483e36');box(x+3,0,2,wall,'#aa835a');
      box(x+7,4,span-11,wall*.6,'#485756');
      box(x+9,6,span-15,wall*.6-5,'#89c6c0');
      box(x+10,8,span-17,wall*.25,'#c2e2cd');
      box(x+span/2,5,2,wall*.6-2,'#476b65');
      box(x+7,wall*.6+3,span-11,2,'#e0b27b');
      box(x+6,wall*.78,span-6,1,'#ab845a');
    }
  } else {
    // Stepped, sectioned seating with an aisle at each third of the stand.
    const local=tier==='localHall',open=tier==='openHall',finals=tier==='finalsHall';
    const roof=local ? Math.floor(wall*.61) : Math.min(26,Math.max(10,Math.floor(wall*.26)));
    const rows=Math.max(1,Math.min(local?2:6,Math.round((wall-roof)/13)));
    const pitch=(wall-roof)/rows;
    if(local)paintWindows(box,width,roof,a);
    for(let row=0;row<rows;row++){
      const y=roof+pitch*row;
      const scale=Math.max(.8,Math.min(1.25,pitch/12))*(.89+.12*(row+1)/rows);
      box(0,y,width,pitch+1,row%2?a.wall:a.panel);
      box(0,y+pitch-3,width,3,'#0c2436');
      for(let i=0;i<width/(13*scale);i++){
        const x=(i+.37+(row%2)*.45)*13*scale;
        const j=(i*17+row*31+i*row*7)%97;
        if(j%(local?4:13)===0)continue;
        const b=(u,v,w,h,c)=>box(x+u*scale,y+v*scale,w*scale,h*scale,c);
        const skin=['#d7a57d','#efc394','#bd8058','#9d664c'][j%4];
        const coat=['#5b92ac','#ba814c','#489485','#b35e4c','#7c7ca3','#d3bc7b','#596f8d'][j%7];
        b(-4,6,9,5,'#0e2937');b(-3,6,7,4,coat);b(-2,1,5,5,skin);
        b(-2,1,5,2,j%3?'#1a2730':'#45332d');b(-3,2,2,2,'#19262f');
        b(0,4,1,1,'#33332e');b(2,4,1,1,'#33332e');
        if(j%6===2){b(4,4,1,4,skin);b(5,2,4,3,a.trim);}
      }
      if(row<rows-1)box(0,y,width,pitch,finals?'#09143270':'#05182733');
    }
    for(const side of [-1,1]){
      const x=width*(.5+side*(local ? .32 : .235)),dx=side*wall*.11;
      polygon(ctx,'#091c2b',[{x:x-6,y:roof},{x:x+6,y:roof},{x:x+dx+11,y:wall},{x:x+dx-11,y:wall}]);
      for(let i=0;i<rows*2;i++){
        const t=(i+.55)/(rows*2);
        box(x+dx*t-5-4*t,roof+t*(wall-roof),10+8*t,2,'#48616b');
      }
    }
    if(open)paintPennants(box,width,roof,a);
    else if(!local)paintRig(ctx,box,width,roof,wall,a);
  }
  box(0,wall,width,rail,a.panel);box(0,wall,width,2,a.rail);
  box(0,depth-2,width,2,'#102735');
  box(width*.35,wall+2,width*.30,rail-4,a.wall);
  for(const side of [-1,1])for(let i=0;i<3;i++){
    const x=width*(.5+side*.13)-side*i*5;
    box(x,wall+4,3,rail-8,i===0?a.trim:a.rail);
  }
  const sign=(label,x,space,ink)=>{
    ctx.font='700 '+Math.min(13,rail-4)+'px system-ui';
    ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(label,x,wall+rail*.5,space);
  };
  sign(trainingLabel||arena?.venue||'羽林之巅',width*.175,width*.31,'#ebf5e0');
  const label=trainingLabel?'训练场':(!practice&&arena?.levelName)||'SHUTTLE';
  sign(label,width*.825,width*.31,'#ebf5e0');
  if(!practice)tierMark(box,tier,width*.5,wall+rail*.5,rail,a.trim);
  ctx.restore();
  paintCourtside(ctx,camera,width,a,practice);
}

// Tiny original pixel props, not player sprites: never drawn inside the court.
function paintCourtside(ctx,camera,width,a,practice){
  const edge=camera.project({x:0,y:-3.05});
  const scale=Math.max(.72,Math.min(1.85,camera.unit/23,edge.x/40));
  if(edge.x<26*scale)return;
  for(const side of [-1,1]){
    const left=side<0;
    const x=Math.round(width/2+side*Math.min(width/2-13*scale,width/2-edge.x+26*scale));
    const y=Math.round(edge.y+3*scale);
    const box=(u,v,w,h,c)=>{
      ctx.fillStyle=c;
      ctx.fillRect(Math.round(x+(left?u:-u-w)*scale),Math.round(y+v*scale),
        Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
    };
    const dark='#0d2635',light='#98b5b9',skin='#cf9166';
    box(-12,0,23,3,'#102834ae');
    if(practice){
      // Wooden benches, kit bags and a standing tube of shuttles.
      box(-10,-4,2,5,dark);box(7,-4,2,5,dark);box(-12,-6,23,3,'#a86f45');
      box(-12,-6,23,1,'#d8b588');box(-7,-12,10,6,left?a.wall:'#8a4233');
      box(-6,-13,8,2,left?a.rail:a.trim);box(-5,-10,6,1,'#e7e1c4');
      box(6,-17,3,11,'#ece6cf');box(6,-17,3,3,a.panel);
      continue;
    }
    const seat=left?-23:-8;
    // Chair, steps and footrest.
    box(-8,seat,3,-seat,dark);box(-7,seat,1,-seat,light);
    box(4,seat,3,-seat,dark);box(4,seat,1,-seat,light);
    for(let v=seat+4;v<0;v+=5)box(-6,v,11,2,'#7498a2');
    box(-10,seat-10,3,12,dark);box(-10,seat-1,18,3,a.panel);
    box(-10,seat-1,18,1,a.rail);
    // Seated official in profile and the score pad.
    box(-6,seat-11,9,10,dark);box(-4,seat-10,7,7,'#286184');
    box(-5,seat-3,12,3,'#162835');box(5,seat,3,6,'#172631');box(5,seat+5,6,2,'#e7e6d5');
    box(-5,seat-19,9,8,'#132230');box(-4,seat-17,8,6,skin);box(3,seat-15,2,2,skin);
    box(-5,seat-17,3,3,'#242939');box(2,seat-15,1,1,'#2d2b2c');
    box(-3,seat-10,4,2,'#e8d49a');box(-4,seat-8,4,4,'#398197');
    box(-1,seat-6,7,2,skin);box(5,seat-7,5,2,'#e4e6dc');
    if(left){
      box(-9,seat+2,13,10,a.panel);box(-9,seat+2,13,1,a.trim);
      box(-6,seat+5,7,1,a.rail);box(-5,seat+7,5,1,a.rail);
    }
  }
}
export function drawPracticeShuttle({ctx,camera,ratio,people},practice,kits,roster){
  const shuttle=practice?.frame.shuttle?.position;
  if(shuttle){
    const {project,unit}=camera;
    ctx.save();
    let head=project(shuttle), angle=Math.PI/4;
    const tip=(slot,foot,pose)=>racketTip(people,roster,kits,slot,foot,pose,camera,ratio,practice.frame.score.occupiedEnds);
    if (practice.phase==='ready') {
      const held=tip(practice.server,null,'hit_1')??head, strike=tip(practice.server,null,'hit_2')??held;
      const t=practice.serveSwing;
      head={x:held.x+(strike.x-held.x)*t,y:held.y+(strike.y-held.y)*t};
      angle=Math.atan2(strike.y-held.y,strike.x-held.x);
    }
    if (practice.phase==='flight') {
      const {t,striker,nextPlayer,next,sampleFlight,originFoot,contactFoot}=practice;
      const sample=progress=>project(sampleFlight(progress));
      const start=tip(striker,originFoot,'hit_2')??sample(0);
      const end=(next?tip(nextPlayer,contactFoot,'hit_2'):null)??sample(1);
      const flight=screenFlight(sample,start,end,t);
      head=flight.position;angle=flight.angle;
      const shadow=project({x:shuttle.x,y:shuttle.y});
      ctx.fillStyle='#102920b8';ctx.beginPath();ctx.ellipse(shadow.x,shadow.y,3,1.25,0,0,Math.PI*2);ctx.fill();
    }
    paintShuttle(ctx,head,angle,Math.max(.78,Math.min(1.05,unit/22)));
    ctx.restore();
  }
}

function racketTip(people,roster,kits,slot,foot,pose,camera,ratio,ends){
  const detail=people.find(row=>row.player.slot===slot);
  if(!detail)return;
  const body=roster.get(detail.player.athleteId)?.body;
  const {view,left}=detail;
  const placement=foot?placeCourtSprite(personOnCourt(camera,{...detail.player,position:foot},ends),ratio,kits.framePx,kits.footOrigin):detail.placement;
  const [x,y]=kits.frames[`${body}_${view}_${pose}`]?.racketHead??[];
  if(x===undefined)return;
  return {x:placement.x+placement.width*(left?96-x:x)/96,y:placement.y+placement.height*y/80};
}

// Original ART-K1 stamp. The cork is centred on the projected contact; the
// feather tips trail the measured tangent, including on the practice court.
// Create one tiny sprite on first use, never one per player, match or angle.
let shuttleStamp;
function makeShuttle() {
  const rows=[
    '.###...........',
    '#WWW##.........',
    '.#WWWW##.......',
    '.#bbWWWW#####..',
    '#WWbbbbb#BGWG#.',
    '#WWWWWWW#BGGGG#',
    '#bbbbbbb#BOGG#.',
    '.#WWWWbb#####..',
    '.#WWbb##.......',
    '#Wbb##.........',
    '.###...........',
  ];
  const colours={'#':'#14283d',W:'#fcffff',b:'#a6dee5',B:'#47859d',G:'#ffce57',O:'#df9139'};
  const sprite=document.createElement('canvas');
  sprite.width=rows[0].length;
  sprite.height=rows.length;
  const ink=sprite.getContext('2d');
  rows.forEach((row,y)=>{
    for(let x=0;x<row.length;x++)if(row[x]!=='.'){
      ink.fillStyle=colours[row[x]];
      ink.fillRect(x,y,1,1);
    }
  });
  return sprite;
}

export function paintShuttle(ctx,{x,y},angle,scale){
  shuttleStamp??=makeShuttle();
  const zoom=Math.min(1.08,Math.max(.92,scale));
  ctx.translate(x,y);ctx.rotate(angle);ctx.scale(zoom,zoom);
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(shuttleStamp,-12,-5.5);
}
