// A read-only ART-K1 action rig, expressed in the sprite's own coordinates:
// [0,0] is the foot anchor; +x faces viewer right and +y points down. The
// racket face, grip, elbow and free hand returned to the painter are CSS px.
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const ease=n=>{const t=clamp(n);return t*t*(3-2*t);};
const mix=(a,b,t)=>a+(b-a)*t;
const lerp=(p,q,t)=>({x:mix(p.x,q.x,t),y:mix(p.y,q.y,t)});
const bezier=(a,b,c,d,t)=>{
  const u=1-t;
  return u*u*(u*a+3*t*b)+t*t*(3*u*c+t*d);
};
const axes=({placement:{foot,width,height},view,left})=>{
  const sx=width/96,sy=height/80;
  return {sx,sy,sign:(view==='rear'?1:-1)*(left?-1:1),
    screen:(x,y)=>({x:foot.x+x*sx,y:foot.y+y*sy})};
};

// Non-contact animation is driven only by velocity, phase, the player's
// current duty and the already-awarded point. Never infer a point from a fall.
export function stancePose(detail){
  const {player,logicalMs=0,landing}=detail;
  const {sign,screen}=axes(detail);
  const {x=0,y=0}=player.velocity??{};
  // Between points presentation compresses the walk, not the leg cadence.
  const strideMs=player.footwork?.strideMs??logicalMs;
  const strideRate=player.motionHint==='reset-walk' ? .014 : .022;
  const phase=strideMs*strideRate+(player.slot??0)*2.2;
  const pace=clamp(Math.hypot(x,y)/4);
  const run=pace||(!player.footwork&&player.motionHint==='reset-walk'?.37:0);
  const stride=Math.sin(phase)*run;
  const brake=player.footwork?.brake||player.motionHint==='brake';
  const turn=clamp(y/3,-1,1);
  const duty=player.footwork?.duty;
  const guard=duty==='receive'?1:duty==='cover'?.55:0;
  // React only to an adjudication. Partners acknowledge it a few frames
  // apart. This is sampled from the same 0..1 point clock as the landing:
  // pause/fast-forward and a terminal redraw cannot repeat or delay the cue.
  const awarded=landing&&(landing.winner===0||landing.winner===1);
  const won=awarded?landing.winner===player.side:undefined;
  const t=awarded?landing.progress:0;
  const lag=(player.slot&1)*.075;
  const reaction=t>0&&t<1?ease((t-lag)/.24)*(1-ease((t-.57)/.43)):0;
  const fist=won?reaction:0,slump=won?0:reaction;
  const pump=fist?fist*ease((t-lag-.08)/.21)*(1-ease((t-lag-.36)/.24)):0;
  const nod=reaction?(slump*3.3-fist*.55-pump*1.8):0;
  const lean=turn*(brake?-2.6:4.7)-slump*sign*3;
  const lift=0;
  const breath=.09*Math.sin(strideMs*.006+(player.slot??0));
  const bend=clamp(.18+breath+run*.32-.23*Math.abs(stride)+(brake?.38:0)+guard*.2+slump*.42-fist*.26);
  const height=4*bend-lift;
  const grip=screen(lean+sign*(14+stride*3+2*pump),-26+height+5*stride-5*guard+7*slump-4*pump);
  const head=screen(lean+sign*(20+6*stride+slump*10+run*2+4*fist),-43+height+stride*7+run*3+25*slump-guard*5-5*pump);
  const freeHand=screen(lean-sign*(15-3*stride+fist*3+2*pump-4*slump),-19+height-6*stride-15*fist-17*pump+4*slump-guard*4);
  return {grip,head,freeHand,lean,lift,bend,stride,nod,reaction,twist:turn*.65+stride*.16,
    spread:clamp(turn*(brake?.82:.42)+sign*guard*.24,-1,1),energy:run,
    style:landing?'point':run>.08?'run':'idle',won,slice:sign*(.32+stride*.28)};
}

// Backswing waypoint, tangential travel through contact, finish waypoint,
// trunk turn, upstroke and racket face. An abbreviated brush must not look
// like a smash with fewer particles. Coordinates are mirrored for the
// striking plane independently of which arm holds the racket.
const patterns={
  //               wind X/Y  | tangent | end X/Y | turn lift slice
  clear:          [ 46,-49,   -9,-19,   -14,-49,    .88,3,.28],
  smash:          [ 51,-50,  -16, -6,   -31,-15,   1,   8,.86],
  drop:           [ 43,-55,   -7, -8,     5,-44,    .75,1,.95],
  drive:          [ 42,-34,  -18, -3,   -15,-35,    .76,0,.44],
  'counter-drive':[ 36,-30,  -21, -6,   -21,-38,    .92,0,.64],
  push:           [ 27,-28,   -5, -6,    14,-39,    .39,0,.32],
  lift:           [ 33, -1,   -6,-18,     3,-65,    .72,0,.64],
  net:            [ 25,-30,   -4, -3,    15,-37,    .37,0,.82],
  block:          [ 26,-38,   -3,  4,    24,-25,    .32,0,.22],
  kill:           [ 38,-57,  -10, 11,    -6, -4,    .97,2,.85],
};

export function strikePose(detail){
  const {swing,placement:{foot},player:{action},sprite}=detail;
  const ready=stancePose(detail);
  const {sx,sy,sign,screen}=axes(detail);
  const contact=swing.contact??swing.head;
  const dx=(contact.x-foot.x)/sx,dy=(contact.y-foot.y)/sy;
  const style=action.key??'drive';
  const [windX,windY,throughX,throughY,finishX,finishY,power,jump,face]=patterns[style]??patterns.drive;
  const backhand=action.hittingSide==='backhand'||(!action.hittingSide && sign*dx < -1);
  const direction=backhand?-sign:sign;
  const prep=action.phase==='prepare';
  const t=prep?clamp(action.progress):1;
  const follow=action.phase==='swing-recovery'?clamp(action.progress):0;
  const across=clamp(Math.abs(dx)/32);
  const low=clamp((1.14-action.racketContact.h)/.88);
  const soft=style==='net'||style==='block'||style==='push';
  const wind=ease(t/.58)*(1-ease((t-.58)/.42));
  const hit=ease(t)*(1-ease(follow));
  const finish=Math.sin(Math.PI*follow);
  const load=ease(t/.62)*(1-ease((follow-.36)/.64));
  // Turn shoulders into the lane before committing. Keep the face clear
  // of a chest-height contact and plant the shoe on the receiving side.
  const leanAway=clamp(1-Math.abs(dx)/18)*clamp(1-Math.abs(dy+41)/17);
  const lean=clamp(ready.lean*(1-load)+direction*(6*across+3*low-9*leanAway)*hit
    +direction*(3*wind-2.5*finish)*power,-8,8);
  const twist=clamp(ready.twist*(1-load)+direction*power*(load-1.75*ease(follow/.55)*load),-1,1);
  const lift=ready.lift*(1-load)+clamp(jump+Math.max(0,(-dy-67)*.39),0,9)*ease((t-.38)/.62)*(1-ease(follow/.62));
  const bend=clamp(ready.bend*(1-load)+wind*.46+hit*(.12+.76*low+(soft?.24:0))+
    finish*(style==='smash'?.48:.21));
  const spread=clamp(ready.spread*(1-load)+direction*load*(.22+.46*across+.68*low+(soft?.21:0)),-1,1);
  // Two tangent-matched cubic segments. At t=1 the face must equal the
  // actual projected cork, not the apparent maximum reach of a sprite.
  const at=screen(direction*windX,windY);
  const tx=direction*sx*throughX,ty=sy*throughY;
  let head;
  if(prep){
    head={x:bezier(ready.head.x,at.x,contact.x-tx,contact.x,t),
      y:bezier(ready.head.y,at.y,contact.y-ty,contact.y,t)};
  }else if(follow===0)head=contact;
  else{
    const f=clamp(follow/.55);
    const end=screen(direction*finishX,finishY);
    // Soft returns stay close to the tape. On a full swing the racket
    // accelerates across the body then unwinds into the ready position.
    const hold=soft?.72:style==='drop'?.46:0;
    const target=lerp(end,contact,hold);
    const faceEnd=screen(direction*(finishX-2),finishY);
    const path=lerp(faceEnd,contact,hold);
    head={x:bezier(contact.x,contact.x+1.1*tx,path.x,target.x,f),
      y:bezier(contact.y,contact.y+1.1*ty,path.y,target.y,f)};
    head=lerp(head,ready.head,ease((follow-.55)/.45));
  }

  // In the screen plane a straight, foreshortened racket would often
  // disappear. Fold the elbow on body shots, extend only on actual reaches.
  const [cx,cy]=sprite.anchors.headAttach;
  const ax=(detail.left?48-cx:cx-48)+lean*.62+sign*(6-2*Math.abs(twist));
  const ay=cy+4-71+4*bend-lift;
  const hx=(head.x-foot.x)/sx-ax,hy=(head.y-foot.y)/sy-ay;
  const span=Math.hypot(hx,hy);
  const reach=clamp(span-18,0,22);
  const ratio=reach/Math.max(span,1);
  const fold=clamp(1-span/26);
  const cross=backhand?-.55:1;
  const gx=ax+hx*ratio+sign*fold*11*cross;
  const gy=ay+hy*ratio+fold*7;
  const bendArm=clamp(8-reach*.29,1.6,8);
  const elbow=screen((ax+gx)/2+sign*bendArm,(ay+gy)/2+bendArm*(backhand?1.05:.72));
  const grip=lerp(ready.grip,screen(gx,gy),load);
  const overhead=action.pose==='overhead'||action.racketContact.h>1.89;
  const freeHand=lerp(ready.freeHand,screen(-sign*(14+5*wind+6*low+across*3)+lean*.6,
    ay+6-wind*(overhead?17:5)+finish*3-low*6),load);
  return {style,grip,head,freeHand,elbow,lean,lift,bend,twist,spread,
    stride:ready.stride*(1-load),slice:mix(ready.slice,direction*face*(1-1.65*finish),load),
    energy:power*hit,backhand};
}
