import { courtCamera,personOnCourt,placeCourtSprite } from './pixel-camera.js';
import { screenFlight } from './story-shuttle.js';

// Local practice broadcast dressing. Ranked games keep the existing renderer.
export function drawPracticeVenue(canvas,practice,people,kits,roster){
  if (!practice) return;
  const view=canvas.getBoundingClientRect();
  if (!view.width||!view.height) return;
  const ctx=canvas.getContext('2d');
  const camera=courtCamera(view.width,view.height), {project,unit}=camera;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  const apron=project({x:6.7,y:0}).y;
  ctx.save();
  paintStands(ctx,view.width,Math.max(16,apron-9),people);
  const shuttle=practice.frame.shuttle?.position;
  if(shuttle){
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
    paintShuttle(ctx,head,angle,Math.max(.86,Math.min(1.23,unit/19)));
  }
  ctx.restore();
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

function paintStands(ctx,width,depth,people){
  ctx.save();
  // Negative clipping subpaths are limited to the stand band.
  ctx.beginPath();ctx.rect(0,0,width,depth);ctx.clip();
  ctx.beginPath();ctx.rect(0,0,width,depth);
  for(const {placement:p} of people)if(p.y<depth)ctx.rect(p.x,p.y,p.width,p.height);
  ctx.clip('evenodd');
  ctx.fillStyle='#172c30';ctx.fillRect(0,0,width,depth);
  const rows=Math.max(2,Math.min(5,Math.floor(depth/12)));
  for(let row=0;row<rows;row++){
    const y=6+row*(depth-12)/rows;
    ctx.fillStyle=row%2?'#2b4c4d':'#243f44';ctx.fillRect(0,y,width,5);
    for(let i=0;i<Math.floor(width/13);i++){
      const x=7+i*13+(row%2)*4;
      if(Math.abs(x-width/2)<20)continue;
      ctx.fillStyle=['#516658','#835c49','#53677b','#69664d'][(i*7+row*3)%4];
      ctx.fillRect(x,y-2,3,3);ctx.fillRect(x-1,y+1,5,3);
    }
  }
  ctx.fillStyle='#3a5c53';ctx.fillRect(0,depth-12,width,12);
  ctx.fillStyle='#a5b68b';ctx.fillRect(0,depth-1,width,1);
  ctx.fillStyle='#ead7a3';ctx.font='700 9px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('飞羽训练馆',width/2,depth-6);
  ctx.restore();
}

function paintShuttle(ctx,{x,y},angle,scale){
  ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);
  ctx.lineWidth=.75;ctx.strokeStyle='#223a30';ctx.fillStyle='#fff9dc';
  ctx.beginPath();ctx.moveTo(0,-1.5);ctx.lineTo(-8,-4);ctx.lineTo(-7,-1.6);ctx.lineTo(-8,0);
  ctx.lineTo(-7,1.6);ctx.lineTo(-8,4);ctx.lineTo(0,1.5);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.strokeStyle='#9bad9b';ctx.beginPath();ctx.moveTo(-7,-1.5);ctx.lineTo(-.5,-.65);
  ctx.moveTo(-7,1.5);ctx.lineTo(-.5,.65);ctx.stroke();
  ctx.fillStyle='#f7cf75';ctx.beginPath();ctx.ellipse(.55,0,1.8,2.0,0,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#39483a';ctx.stroke();
}
