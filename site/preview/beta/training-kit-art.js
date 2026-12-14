// REVIVAL 02 · The practice lane. Original 96×80 ART-K1 overlays.
// A week-review illustration only: never feed the drill back into play or RNG.
// Paint the apparatus behind the real sprite. All marks use its hand transform.
const navy='#18354e',sky='#99dee0',white='#fffbed',sun='#ffcf60',red='#fa7954';
const brush=(ctx,left)=>(color,x,y,w,h)=>{
  ctx.fillStyle=color;
  ctx.fillRect(left?96-x-w:x,y,w,h);
};

function cone(p,x){
  p('#11394877',x-6,70,14,2);p(navy,x-5,68,11,2);
  p(navy,x-3,64,7,5);p(navy,x-2,60,5,5);
  p(red,x-1,61,3,6);p(white,x-1,64,3,2);p(red,x-3,67,7,2);
}

export function drillRoom(ctx,focus,step,left){
  const p=brush(ctx,left);
  switch(focus){
    case 'stamina':case 'footwork':case 'explosiveness':
      // Acceleration drills use hurdles, quick feet use the ladder lane.
      for(const x of [17,77]){
        if(focus==='explosiveness'){p(navy,x-9,62,19,3);p(sun,x-8,62,17,1);}
        cone(p,x);
      }
      if(focus==='footwork'){
        p(sun,20,74,56,1);p(sun,19,79,58,1);
        for(let x=20;x<=76;x+=8)p(sun,x,75,1,4);
      }
      break;
    case 'shotAwareness':case 'adaptability':case 'composure':
      // Mental work is a visualisation, not a made-up won point.
      p(navy,81,49,2,14);p(navy,76,61,12,2);
      p(navy,73,31,18,22);p('#246972',75,33,14,18);
      p(white,77,35,10,1);p(white,77,48,10,1);p(white,77,41,10,1);
      p(white,77,36,1,12);p(white,86,36,1,12);
      p(sun,79,45,2,2);p(sky,84,37,2,2);
      if(focus!=='composure')for(let i=0;i<4;i++)p(i===step-1?sun:sky,80+i,44-2*i,1,1);
      break;
    case 'netPlay':case 'deception':
      p(navy,0,47,23,13);p('#376178',1,50,20,9);
      for(let x=3;x<=19;x+=4)p('#7eb6bf',x,50,1,9);
      for(const y of [52,56])p('#7eb6bf',1,y,20,1);
      p(white,0,47,22,2);p(navy,20,46,4,23);p(sun,21,46,2,16);
      p(navy,17,68,10,2);
      break;
    case 'control':case 'consistency':
      p(navy,81,45,2,18);p(navy,75,61,14,2);
      for(const [color,r] of [[navy,9],[white,8],[red,6],[white,4],[red,2]]){
        p(color,82-r,42-Math.ceil(r*.6),2*r,2*Math.ceil(r*.6));
        p(color,82-Math.ceil(r*.6),42-r,2*Math.ceil(r*.6),2*r);
      }
      break;
    case 'smash':case 'drive':case 'defense':case 'serve':case 'returnServe':
      // A practice hopper; no scores or item counts.
      p(navy,73,65,18,2);p(navy,75,63,3,5);p(navy,85,63,3,5);
      p(navy,76,58,2,8);p(navy,85,58,2,8);
      p(navy,74,49,15,12);p(sky,75,52,13,7);
      for(const x of [77,81,85]){p('#2a6a7d',x,53,1,5);p(white,x-1,47,3,3);p(sun,x,50,1,1);}
      p(navy,73,50,17,2);p(sun,74,50,15,1);
      break;
  }
}

// The fourth sample is the unscaled front hit_2 racket anchor (10,33)
// plus the existing (+1,0) swing translation, for both male and female.
const smash=[[5,6],[8,11],[10,20],[11,33],[8,48],[4,64]];
const drive=[[4,39],[7,37],[10,35],[11,33],[8,32],[3,31]];
const lift=[[3,24],[6,27],[9,30],[11,33],[8,21],[5,10]];
const net=[[4,26],[7,27],[9,30],[11,33],[8,30],[4,37]];
const serve=[[10,22],[10,25],[11,29],[11,33],[8,29],[4,24]];
const paths={smash,drive,defense:lift,control:lift,consistency:drive,netPlay:net,deception:net,serve,returnServe:drive};

export function practiceFlight(ctx,focus,step,left){
  if(step<2||step>7||!Object.hasOwn(paths,focus))return;
  const path=paths[focus], [x,y]=path[step-2];
  const [px,py]=step===2?[x-(path[1][0]-x),y-(path[1][1]-y)]:path[step-3];
  const angle=Math.atan2(py-y,px-x),dx=Math.cos(angle),dy=Math.sin(angle);
  const p=brush(ctx,left);
  // Rotate the feather skirt, not the pixel grid. Keep the cork centred.
  for(const hull of [true,false]){
    for(let i=2;i<=8;i++){
      const w=i<5?1:i<7?2:3;
      const x0=Math.round(x+dx*i), y0=Math.round(y+dy*i);
      for(let j=-w;j<=w;j+=w){
        const cx=Math.round(x0-dy*j),cy=Math.round(y0+dx*j);
        const r=hull?2:1;
        if(cx<r||cy<r||cx>96-r||cy>80-r)continue;
        const tint=i===5 || i>=7 && j===0 ? sky : white;
        p(hull?navy:tint,cx-r,cy-r,2*r,2*r);
      }
    }
  }
  p(navy,x-3,y-2,6,4);p(navy,x-2,y-3,4,6);
  p(sun,x-2,y-1,4,2);p(sun,x-1,y-2,2,4);
}
