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
  // Outside the regulation mat: a dovetailed gym floor, national banner
  // rails, cold tour LED ribs or a tiered championship rostrum. Coordinates
  // are on the *same* plane as the lines. No anonymous sponsor branding.
  const timber=a===halls.localHall||a===halls.training;
  const finals=a===halls.finalsHall;
  const olympic=finals && arena?.level==='olympics';
  for(const side of [-1,1]){
    const lane=(x1,x2,y1,y2,tint)=>band(x1,x2,side*y1,side*y2,tint);
    if(timber){
      for(let i=0;i<17;i++){
        const rim=3.5+.27*i;
        lane(-8,8,rim,rim+.27,['#76543f','#845f44','#825d46','#815a42','#775842'][i%5]);
        lane(-8,8,rim,rim+.024,'#533c35a3');
        for(let u=-7.8+(i*7%11)/4;u<8;u+=3.14){
          lane(u,u+.043,rim,rim+.27,'#48342f80');
          lane(u+.32,u+1.8,rim+.12,rim+.15,'#ffdfbd0d');
        }
      }
      // Reflected light from the far windows, interrupted at each mullion.
      for(let i=0;i<4;i++){
        const x=1.82+i*1.54;
        lane(x,x+1.3,3.76,7.98,'#ffe9be17');
        lane(x+.72,x+.78,3.76,7.98,'#472e2319');
      }
    }else{
      lane(-8,8,3.72,5.62,a.apron);
      lane(-8,8,3.75,3.85,'#122e4488');
      for(let i=-7;i<8;i+=2){
        lane(i,i+1.86,5.16,5.64,a.wall);
        lane(i,i+1.86,5.16,5.2,a.rail);
        if(a===halls.openHall){
          lane(i+.16,i+1.67,5.31,5.49,a.panel);
          lane(i+.16,i+.34,5.31,5.49,a.trim);
        }else{
          // Discrete light bars, pitched into a V on the final court.
          for(let j=0;j<7;j++){
            const x=i+.22+j*.21;
            const off=finals ? .04*Math.abs(j-3) : j%2*.03;
            lane(x,x+.15,5.26+off,5.44+off,finals?a.trim:(j%3?a.rail:a.panel));
          }
        }
      }
      if(olympic){
        // An inlaid feather on the run-off. It sits entirely past y=3.78,
        // never on the legal mat or in the white landing lines.
        lane(-8,8,3.80,5.64,'#273153');
        lane(-8,8,3.92,3.98,'#b78953');
        lane(-8,8,5.48,5.62,'#846442');
        for(const offset of [-4.8,1.9]){
          for(let k=0;k<4;k++){
            const x=offset+k*.56;
            const f=(x,y)=>p(x,side*y);
            polygon(ctx,['#365082','#407597','#438895','#e9b45d'][k],
              [f(x,4.21),f(x+.44,4.21),f(x+1.08,5.23),f(x+.42,5.23)]);
            if(k===3)polygon(ctx,'#ffe4a0',[f(x+.44,4.21),f(x+1.08,5.23),f(x+.69,5.23)]);
          }
        }
      }else if(finals){
        lane(-8,8,4.04,4.08,a.rail);
        for(let x=-6;x<=6;x+=3){
          polygon(ctx,'#4d639762',[p(x-.88,side*5.11),p(x,side*4.16),p(x+.88,side*5.11)]);
        }
      }
    }
    // Tiered side walls read as a frame in wide layouts; do not zoom out
    // to make room for them on phones.
    lane(-8,8,5.75,30,a.wall);
    lane(-8,8,5.75,5.82,a.rail);
    lane(-8,8,5.82,5.97,'#0c1c2f');
    for(let i=0;i<3;i++){
      const y=6.1+i*.8;
      lane(-8,8,y,y+.65,i%2?a.wall:a.panel);
      lane(-8,8,y+.5,y+.75,'#05162977');
      for(let x=-7.5;x<8;x+=1.2)lane(x,x+.045,y,y+.55,'#06162dcc');
    }
    lane(-8,8,6.1,30,'#07192b60');
    if(olympic&&p(6.7,-6.1).x>18){
      // Low-contrast textile under the camera gantry in wider views.
      for(let i=0;i<8;i++){
        const x=-8+i*2;
        polygon(ctx,i%2?'#1c3859':'#192e50',[p(x,side*6.1),p(x+1.8,side*6.1),p(x-3,side*16.4)]);
        lane(x,x+1.84,6.17,6.28,i%2?'#6ba8aa':'#405782');
        lane(x,x+.45,6.40,6.46,'#e0a45c');
      }
    }
  }
  band(-7.33,7.4,-3.78,3.78,'#0c272a');
  band(-7.24,7.4,-3.75,3.75,a.mat);
  for(const side of [-1,1]){
    band(-7.2,7.4,side*3.67,side*3.73,'#a4d7bc44');
    if(!olympic&&(a===halls.tourHall||a===halls.finalsHall)){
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
  box(0,0,width,h,'#7bacbd');
  box(0,h*.42,width,h*.58,'#94cacc');
  for(let x=3;x<width;x+=71){
    box(x,h*.27,32,3,'#d8e8df');box(x+9,h*.27-3,14,3,'#d8e8df');
  }
  for(let x=0;x<width;x+=4){
    const ridge=.53+.15*Math.sin(x*.05)+.07*Math.sin(x*.14);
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

// Olympic cauldron, twin sail trusses and cutaway pennants. Original ART-K1
// pixel motif, no rings, national claims, sponsors or invented scores.
// Called only at scenery-cache construction. The active rally has no update loop here.
function paintTorchHall(box,width,h,wall) {
  const center=Math.round(width/2);
  const base='#102444',ice='#90d1cb',gold='#edb05c',light='#ffe6a2';
  box(0,0,width,h,base);
  const scale=Math.max(1,Math.min(3,Math.floor((wall-2)/15)));
  for(const side of [-1,1]){
    const mark=(offset,y,w,t,c)=>box(center+(side<0?-offset-w:offset),y,w,t,c);
    const span=Math.floor(width/2);
    for(let x=0;x<span;x+=5){
      const y=Math.floor((1-Math.sin(x/span*Math.PI))*(h-4)*.72);
      mark(x,y,5,4,'#375881');mark(x,y,5,1,ice);
      if(x%15===0)mark(x+1,y+2,3,2,light);
    }
    // Two descending banners per side, at safe distance from the edition text.
    for(const [ratio,depth,cloth] of [[.75,.65,'#265667'],[.83,.50,'#46567d']]){
      const x=Math.round(span*ratio),w=Math.max(7,Math.round(span*.052));
      const end=Math.round(wall*depth);
      mark(x-1,0,w+2,end,base);
      mark(x,0,w,end,cloth);
      mark(x+1,0,1,end,gold);mark(x+w-2,0,1,end,gold);
      for(let j=0;j<3;j++)mark(x+Math.round(w/2)-1,3+3*j,2,2,j===1?ice:light);
      for(let j=0;j<Math.floor(w/2);j++)mark(x+j,end+j,w-2*j,1,j===0?gold:cloth);
    }
    for(let j=0;j<3;j++){
      const x=Math.round(width*.145)+j*7;
      mark(x,1,7,h-1,'#193757');mark(x+1,3,5,2,light);mark(x+1,6,5,2,ice);
    }
    // A stepped dark dais around the flame; no change to tiers or occupancy.
    for(let i=0;i<5;i++){
      const w=(i===3?7:7-i)*scale;
      mark(0,i*3*scale,w+1,3*scale,base);
      mark(w-1,i*3*scale,1,3*scale,i%2?gold:light);
    }
  }
  const flame=[
    '............','......o.....','.....oor....','..o..oyro...',
    '..rooyyroo..','..roywyyor..','..roywwyor..','...oywwyo...',
    '....oooo....','wwwwwwwwwwww','.yyyyyyyyyy.','...yyyyyy...',
    '.....ww.....','....yyyy....','..yyyyyyyy..',
  ];
  const color={w:'#fff6d6',y:'#ffcc68',o:'#ee8542',r:'#d14b3e'};
  for(let y=0;y<flame.length;y++)for(let x=0;x<12;x++){
    const tint=color[flame[y][x]];
    if(tint)box(center+(x-6)*scale,y*scale,scale,scale,tint);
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
        const hair=['#202532','#45332d','#281d2b','#72513b','#4d3847'][j%5];
        const dark='#0e2434';
        b(-5,8,11,4,dark);b(-4,6,9,5,dark);b(-3,6,7,4,coat);
        b(-2,6,5,1,'#ffffff57');b(0,6,2,2,skin);
        b(-3,1,7,4,hair);b(-2,0,5,2,hair);b(-2,2,5,4,skin);
        if(j%5===1)b(-3,3,2,4,hair);
        if(j%4===2){b(-3,1,7,1,coat);b(-4,2,6,1,coat);}
        else b(-2,1,2,2,hair);
        b(-1,3,1,1,dark);b(2,3,1,1,dark);
        if(j%4===1)b(0,5,2,1,'#efdbc6');
        if(j%6===2){b(4,4,1,4,skin);b(5,2,4,3,a.trim);}
        if(j%7===3){b(-5,4,2,4,skin);b(-4,5,9,2,a.rail);b(4,4,2,4,skin);}
        if(j%6===0){b(-3,8,3,1,skin);b(2,8,2,1,skin);}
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
    else if(arena?.level==='olympics')paintTorchHall(box,width,roof,wall);
    else if(!local)paintRig(ctx,box,width,roof,wall,a);
  }
  box(0,wall,width,rail,a.panel);box(0,wall,width,2,a.rail);
  // Recessed enamel fascia on a solid rail; leave the real names legible.
  box(0,wall+2,width,1,'#08213166');
  for(const k of [.33,.67]){
    box(width*k,wall+3,1,rail-6,'#082131b0');
    box(width*k+1,wall+3,1,rail-6,'#ffffff22');
  }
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
  const scale=Math.max(.65,Math.min(2,camera.unit/23,edge.x/44));
  if(edge.x<29*scale)return;
  for(const side of [-1,1]){
    const left=side<0;
    const x=Math.round(width/2+side*Math.min(width/2-15*scale,width/2-edge.x+27*scale));
    const y=Math.round(edge.y+2*scale);
    const box=(u,v,w,h,c)=>{
      const start=Math.round(x+(left?u:-u-w)*scale);
      const end=Math.round(x+(left?u+w:-u)*scale);
      const top=Math.round(y+v*scale),bottom=Math.round(y+(v+h)*scale);
      ctx.fillStyle=c;ctx.fillRect(start,top,Math.max(1,end-start),Math.max(1,bottom-top));
    };
    const dark='#0d2336',light='#b1ccd2',skin='#d9996e';
    box(-13,0,25,3,'#10283488');box(-11,-1,22,2,'#081e30a8');
    if(practice){
      // Wooden benches, kit bags and a standing tube of shuttles.
      box(-10,-4,2,5,dark);box(7,-4,2,5,dark);box(-12,-6,23,3,'#a86f45');
      box(-12,-6,23,1,'#d8b588');box(-7,-12,10,6,left?a.wall:'#8a4233');
      box(-6,-13,8,2,left?a.rail:a.trim);box(-5,-10,6,1,'#e7e1c4');
      box(6,-17,3,11,'#ece6cf');box(6,-17,3,3,a.panel);
      continue;
    }
    const seat=left?-22:-8;
    // Steel frame and the chair's two heights. Pale rims are deliberately
    // subdued; the only bright white shape in motion should be the shuttle.
    box(-9,seat,4,-seat,dark);box(-8,seat,1,-seat,light);
    box(4,seat,4,-seat,dark);box(5,seat,1,-seat,light);
    for(let v=seat+4;v<0;v+=5){box(-6,v,11,2,'#5d7f8e');box(-6,v,10,1,'#90a9ae');}
    box(-11,seat-10,4,12,dark);box(-10,seat-9,2,9,a.rail);
    box(-11,seat-1,19,4,dark);box(-10,seat-1,17,2,a.panel);box(-9,seat-1,16,1,a.rail);
    box(4,seat+6,10,2,dark);box(5,seat+6,8,1,'#698da0');
    if(left){
      box(-9,seat+2,16,10,dark);box(-8,seat+2,14,9,a.panel);
      box(-8,seat+2,14,1,a.trim);
      box(-5,seat+5,8,1,a.rail);box(-4,seat+7,6,1,a.rail);box(-3,seat+9,4,1,a.rail);
    }
    // Original low-contrast pixel officials: hairline, headset, rolled cuff,
    // a bent leg and a small tablet resting between the hands.
    const top=seat-22;
    box(-7,top+2,12,8,dark);box(-5,top,7,12,dark);box(-6,top+1,10,10,dark);
    box(-5,top+1,7,1,'#344159');box(-6,top+2,3,1,'#415068');
    box(-3,top+4,7,6,skin);box(-1,top+3,5,2,skin);box(4,top+6,2,2,skin);
    box(-2,top+9,5,1,'#b1755c');box(2,top+5,1,2,dark);
    box(-4,top+5,2,3,'#a06750');box(-5,top+5,2,2,skin);
    if(left){box(-5,top+3,1,4,a.rail);box(-6,top+5,3,3,dark);box(-5,top+6,1,1,a.trim);box(-4,top+8,6,1,dark);}
    box(-7,seat-12,10,11,dark);box(-6,seat-11,8,8,left?'#426691':'#37677d');
    box(-3,seat-11,5,1,a.trim);box(-2,seat-10,2,2,skin);
    box(-6,seat-4,13,4,dark);box(-5,seat-3,11,2,'#253c53');box(4,seat-3,5,9,dark);
    box(5,seat,2,4,'#2a455a');box(5,seat+4,7,2,'#b8cfd0');
    box(-6,seat-9,5,5,'#6085a0');box(-6,seat-6,5,1,a.rail);
    box(-3,seat-6,8,3,dark);box(-3,seat-6,7,2,skin);
    box(2,seat-9,10,4,dark);box(3,seat-9,8,2,'#aacfcf');box(4,seat-6,3,1,skin);
    // Die-cut camera bays in evening venues, kit racks in the two day halls.
    // Bounds are constrained by a live projected margin, never canvas width alone.
    const margin=camera.project({x:3.5,y:-3.76}).x;
    if(margin>=29*scale){
      const px=Math.round(width/2+side*(width/2-margin+16*scale));
      const py=Math.round(camera.project({x:4.2,y:0}).y);
      ctx.save();ctx.translate(px-x,py-y);
      box(-11,0,22,2,'#051d2d80');
      if(a===halls.tourHall||a===halls.finalsHall){
        for(let j=0;j<8;j++){
          box(-1-j,-16+j*2,2,2,'#11263b');box(j,-16+j*2,2,2,'#11263b');
        }
        box(-1,-16,2,16,'#20364c');box(-8,-23,14,8,dark);
        box(-8,-23,12,2,'#4b6277');box(5,-22,5,6,'#405970');
        box(9,-22,2,6,dark);box(9,-21,1,2,a.rail);box(-10,-20,3,3,'#416379');
        box(-4,-20,2,2,a.trim);
      }else{
        box(-10,-3,2,4,dark);box(7,-3,2,4,dark);
        box(-11,-5,21,3,a.panel);box(-10,-5,19,1,a.rail);
        box(-8,-11,11,6,dark);box(-6,-12,7,1,dark);box(-7,-10,9,3,'#964f48');
        box(-4,-10,2,5,'#d09267');box(4,-13,3,8,'#98b7c6');box(4,-13,3,2,a.trim);
      }
      ctx.restore();
    }
  }
}
// One projection for the two tours and the introductory friendly. Never draw
// a target before the flight has finished. The high-contrast broken tether is
// a height cue only; all trail samples precede the observed cork position.
export function drawPracticeShuttle({ctx,camera,assist},practice){
  if (practice?.frame.shuttle) paintFlight(ctx,camera,practice.frame.shuttle,assist,practice.t*practice.duration*1000,practice.frame.stroke.key);
}

export function paintFlight(ctx,camera,shuttle,assist=true,elapsedMs=0,key=''){
  const {project,unit}=camera;
  const {position,trail,tangent}=shuttle;
  const point=project(position),shadow=project({x:position.x,y:position.y});
  const [prev,next]=tangent?.map(project)??[shadow,point];
  const scale=Math.max(.82,Math.min(1.25,unit/21));
  ctx.save();
  const lift=Math.hypot(shadow.y-point.y,shadow.x-point.x);
  const radius=Math.min(4.5,Math.max(2.3,unit*.143))/(1+.05*position.h);
  ctx.beginPath();ctx.ellipse(shadow.x,shadow.y,radius,radius*.48,0,0,2*Math.PI);
  ctx.fillStyle='#082130dc';ctx.fill();
  if(assist&&lift>13){
    ctx.lineWidth=1;ctx.strokeStyle='#d7f8cfad';ctx.stroke();
    if(lift>24){
      ctx.fillStyle='#dcf6d789';
      const count=Math.min(7,Math.floor(lift/10));
      for(let j=1;j<count;j++){
        const t=j/count;
        ctx.fillRect(Math.round(shadow.x+(point.x-shadow.x)*t),Math.round(shadow.y+(point.y-shadow.y)*t),1.5,1.5);
      }
    }
  }
  if(assist&&trail?.length){
    let a=project(trail[0]);
    ctx.lineCap='round';
    for(let i=1;i<=trail.length;i++){
      const b=i===trail.length?point:project(trail[i]);
      ctx.strokeStyle='#fff6bf';ctx.globalAlpha=.14+.48*i/trail.length;
      ctx.lineWidth=scale*(.6+1.6*i/trail.length);
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
      a=b;
    }
    ctx.globalAlpha=1;
  }
  // Axial rotation is a material cue only: thread highlights decelerate
  // with time since impact. The cork stays on the real tangent and never
  // follows an added sine wave, even with every guide disabled.
  const torque=key==='smash'||key==='kill'?8:key==='net'||key==='block'?2.5:5.5;
  const spin=.42*torque*Math.log1p(elapsedMs/420);
  paintShuttle(ctx,point,Math.atan2(next.y-prev.y,next.x-prev.x),scale,spin);
  ctx.restore();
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
  // One packed transparent strip: four axial quarter turns, with a fixed
  // cork and silhouette so the light ribs spin without orbiting the hit.
  sprite.width=rows[0].length*4;
  sprite.height=rows.length;
  const ink=sprite.getContext('2d');
  rows.forEach((row,y)=>{
    for(let x=0;x<row.length;x++)if(row[x]!=='.'){
      for(let phase=0;phase<4;phase++){
        const key=row[x];
        const rib=(y+phase+Math.floor(x/4))%4;
        ink.fillStyle=key==='W'||key==='b'
          ? (x<8&&rib===0?'#84b4c8':rib===1?'#ffffff':colours[key]) : colours[key];
        ink.fillRect(phase*15+x,y,1,1);
      }
    }
  });
  return sprite;
}

export function paintShuttle(ctx,{x,y},angle,scale,spin=0){
  shuttleStamp??=makeShuttle();
  const zoom=Math.min(1.08,Math.max(.92,scale));
  ctx.translate(x,y);ctx.rotate(angle);ctx.scale(zoom,zoom);
  ctx.imageSmoothingEnabled=false;
  const phase=Math.floor(spin*4)&3;
  ctx.drawImage(shuttleStamp,phase*15,0,15,11,-12,-5.5,15,11);
}
