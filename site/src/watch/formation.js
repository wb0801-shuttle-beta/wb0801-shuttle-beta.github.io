// Read-only choreography. One short path per observed segment, never a second
// simulation: no ball prediction, random draws, score changes or playback state.
import {clamp, PARAMETERS} from '../match/parameters.js';
import {LAWS} from '../match/rules.js';
import {recoveryPosition} from '../match/motion.js';

const planFor=new WeakMap();
const vector=(x=0,y=0)=>({x,y});
const minus=(p,q)=>vector(p.x-q.x,p.y-q.y);
const add=(p,q,k=1)=>vector(p.x+q.x*k,p.y+q.y*k);
const size=p=>Math.hypot(p.x,p.y);
const scaled=(p,k)=>vector(p.x*k,p.y*k);
const bounded=(p,m)=>scaled(p,Math.min(1,m/(size(p)||1)));
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
const stop=Object.freeze(vector());
const edge=LAWS.court.doublesHalfWidth;

// Split off the contact lane, not off the shuttle. If both players are
// crossing, use the normal of their relative stride at its closest approach.
// A purely radial repulsion would reverse abruptly at the pass. The longer
// depth axis gives a front/back pairing some shoulder room down the line.
function clearance(a,b){
  const r=minus(a.pos,b.pos),v=minus(a.vel,b.vel);
  const gap=Math.hypot(r.x*.45,r.y);
  if(gap>=1.08)return stop;
  const look=clamp(-(r.x*v.x+r.y*v.y)/(v.x*v.x+v.y*v.y+.04),-.19,.19);
  const closest=add(r,v,look);
  const normal=size(closest)>.09?closest:r;
  const direction=vector(normal.x*.67,normal.y);
  const correction=Math.min(.78,1.08-gap);
  return scaled(direction,correction/(size(direction)||1));
}

function flightPath({stroke,end,nextStroke,durationMs}){
  // A second sample at the exact terminal time would give a zero interval.
  // Merge a tiny partial tick into its preceding stride instead.
  const knots=end.samples.filter(s=>!s.elapsedMs||s.elapsedMs<durationMs-PARAMETERS.tickMs/2);
  knots.push(end);
  const doubles=stroke.players.length===4;
  const actor=stroke.actor,receiving=nextStroke?.actor;
  const side=doubles?actor>>1:actor;
  const target=doubles?end.formations?.[side]?.targets:null;
  const home=!doubles&&recoveryPosition(stroke.players[actor],Math.sign(stroke.players[actor].pos.x),
    stroke.shot.from,stroke.shot.kind);
  const offsets=knots.map(({players,elapsedMs:ms,teamRoles,primary})=>{
    const left=durationMs-ms;
    const lean=smooth((ms-60)/280)*smooth(left/260);
    if(!doubles){
      // Follow the actual recovery line once the player has planted. Do not
      // start a receiver early or bias them towards an unseen destination.
      const shifts=[stop,stop],p=players[actor];
      const into=minus(home,p.pos);
      if(p.vel.x*into.x+p.vel.y*into.y>0)
        shifts[actor]=scaled(bounded(into,.58),.28*lean);
      return shifts;
    }
    const shifts=[];
    for(const a of [0,2]){
      const b=a+1,sending=(a>>1)===side;
      const lane=teamRoles?.[a>>1],pin=sending?actor:receiving;
      const free=smooth((sending?ms:left)/Math.min(300,durationMs));
      const room=clearance(players[a],players[b]);
      // At either end of a stroke, only the partner yields the contact lane.
      // The far pair shares space evenly. This is the same on both sides
      // of a segment boundary, including a live restore after a release.
      const share=pin===a?free*.5:pin===b?1-free*.5:.5;
      const release=receiving==null?smooth(left/Math.min(210,durationMs)):1;
      for(const slot of [a,b]){
        const p=players[slot],partner=players[slot^1],role=lane?.roles[slot];
        let offset=scaled(room,(slot===a?share:share-1)*release);
        if(lean&&lane){
          // Real outgoing targets already contain the chosen plan. A front
          // player closes the tape, a defender opens the wing. Opposite
          // support screens the uncovered channel and never chases the ball.
          const dir=Math.sign(p.pos.x);
          let step=stop;
          if(sending&&target?.[slot]){
            const move=minus(target[slot],p.pos);
            step=bounded(move,.68);
          }else if(!sending&&slot!==primary&&p.phase==='cover'){
            step=bounded(p.vel,.6);
          }
          if(role==='front'||role==='rear'){
            const cover=clamp((p.pos.y-partner.pos.y)*1.7,-1,1);
            step=add(step,vector(0,cover*.48));
          }else if(role==='left'||role==='right'){
            step=add(step,vector(0,(role==='left'?dir:-dir)*.34));
          }
          if(sending||slot!==primary)offset=add(offset,bounded(step,.9),lean*.26);
        }
        shifts[slot]=bounded(offset,.54);
      }
    }
    return shifts;
  });
  const path=knots.map(({players,elapsedMs:ms},i)=>({
    ms,players:players.map((p,slot)=>{
      let delta=offsets[i][slot];
      if(i&&i<knots.length-1){
        const adj=add(offsets[i-1][slot],offsets[i+1][slot]);
        delta=add(scaled(delta,.58),adj,.21);
      }
      if((i===0&&slot===actor)||(i===knots.length-1&&slot===receiving))delta=stop;
      const pos=add(p.pos,delta);
      pos.x=Math.sign(p.pos.x)*clamp(Math.abs(pos.x),.18,LAWS.court.halfLength+.85);
      pos.y=clamp(pos.y,-edge-.85,edge+.85);
      return {pos,vel:p.vel,delta:minus(pos,p.pos)};
    })
  }));
  for(let i=1;i<path.length-1;i++){
    const prev=path[i-1],next=path[i+1];
    path[i].players.forEach((p,j)=>{
      const change=minus(next.players[j].delta,prev.players[j].delta);
      p.vel=add(p.vel,bounded(scaled(change,1000/(next.ms-prev.ms)),1.8));
    });
  }
  return path;
}

// Cubic Hermite in metres. Tangents are measured velocities in metres per
// second. This removes the hinge every 80 ms without tying turns to FPS.
function stride(path,slot,ms){
  let i=Math.min(path.length-2,Math.floor(ms/PARAMETERS.sampleMs));
  const a=path[i],b=path[i+1],p=a.players[slot],q=b.players[slot];
  if(ms===a.ms)return {pos:p.pos,vel:vector(p.vel.x,p.vel.y)};
  if(ms===b.ms)return {pos:q.pos,vel:vector(q.vel.x,q.vel.y)};
  const dt=b.ms-a.ms,u=(ms-a.ms)/dt,seconds=dt*.001;
  const d=minus(q.pos,p.pos),v=scaled(p.vel,seconds),w=scaled(q.vel,seconds);
  const pos=add(add(add(p.pos,d,smooth(u)),v,u*(1-u)*(1-u)),w,u*u*(u-1));
  const vel=add(add(scaled(d,6*u*(1-u)/seconds),p.vel,(1-u)*(1-3*u)),q.vel,u*(3*u-2));
  return {pos,vel};
}

// Reset routes used to cross in a straight line. Both partners now arc on
// opposite shoulders. Choose the passing lane once per route, not per frame.
function resetPaths({end}){
  const routes=end.routes,paths=routes.map(()=>null);
  // During an end swap players walk on the same side of the net post as
  // recorded. Split opposing traffic into two lanes. When partners take
  // the same exit, stagger their pace rather than walking through each other.
  if(routes.every(r=>r.waypoints.length===4)){
    const turns=routes.map(({waypoints:[p,via,,q]})=>{
      const y=Math.sign(via.y)*(edge+(p.x*via.y>0 ? .78 : .10));
      const points=[p,vector(p.x,y),vector(q.x,y),q];
      const before=Math.abs(y-p.y)+Math.abs(p.x),after=Math.abs(y-q.y)+Math.abs(q.x);
      return {points,distance:before+after,tape:before/(before+after),lead:0};
    });
    if(routes.length===4)for(const a of [0,2]){
      const p=turns[a],q=turns[a+1];
      if(p.points[1].y*q.points[1].y>0){
        p.lead=p.tape<q.tape ? .072 : -.072;
        q.lead=-p.lead;
      }
    }
    return turns;
  }
  if(routes.length!==4)return paths;
  for(const a of [0,2]){
    const [p,q]=routes.slice(a,a+2).map(r=>r.waypoints);
    if(p.length!==2||q.length!==2)continue;
    const start=minus(p[0],q[0]),finish=minus(p[1],q[1]),d=minus(finish,start);
    const t=clamp(-(start.x*d.x+start.y*d.y)/(d.x*d.x+d.y*d.y||1),0,1);
    const closest=add(start,d,t);
    if(t===0||t===1||size(closest)>1.35)continue;
    const normal=size(closest)>.001?closest:vector(-d.y,d.x);
    const radius=1.05+.59*Math.abs(normal.x)/(size(normal)||1);
    const bend=scaled(normal,.5*Math.max(0,radius-size(closest))/(size(normal)||1));
    paths[a]={t,bend};
    paths[a+1]={t,bend:scaled(bend,-1)};
  }
  return paths;
}

function walk(route,path,t,ms,raw){
  if(t>=1)return {pos:raw,vel:stop};
  const crossing=path?.points;
  const points=crossing||route.waypoints;
  const distance=crossing?path.distance:route.distance;
  const pace=crossing?1+Math.PI*path.lead*Math.cos(Math.PI*t):1;
  let length=(crossing?t+Math.sin(Math.PI*t)*path.lead:t)*distance,delta,origin;
  for(let i=1;i<points.length;i++){
    origin=points[i-1];
    delta=minus(points[i],origin);
    if(length<=size(delta)||i===points.length-1)break;
    length-=size(delta);
  }
  const v=scaled(delta,1000*pace*distance/ms/(size(delta)||1));
  if(crossing)return {pos:add(origin,delta,length/(size(delta)||1)),vel:v};
  if(!path)return {pos:raw,vel:v};
  const {bend,t:split}=path;
  const span=t<split?split:split-1;
  const u=1+(t-split)/span;
  const pos=add(raw,bend,smooth(u));
  pos.x=Math.sign(raw.x)*Math.max(.18,Math.abs(pos.x));
  return {pos,vel:add(v,bend,6*u*(1-u)*1000/(ms*span))};
}

export function footwork(segment,t,slot,position,velocity,role,mode,primary,brake,doubles){
  const partner=doubles?slot^1:null;
  const flight=segment?.kind==='flight',setup=segment?.kind==='setup';
  if(!flight&&!setup)return Object.freeze({position,velocity,partner,mode:null,role:null,primary:false,duty:'set',brake:false});
  let path=planFor.get(segment);
  if(!path){
    path=setup?resetPaths(segment):flightPath(segment);
    planFor.set(segment,path);
  }
  const moving=setup?walk(segment.end.routes[slot],path[slot],t/(segment.durationMs||1),segment.presentationMs||1,position):stride(path,slot,t);
  const striker=flight&&slot===segment.stroke.actor;
  const receiving=flight&&slot===(segment.nextStroke&&segment.durationMs-t<=120?segment.nextStroke.actor:primary);
  const duty=setup?(t===segment.durationMs?'set':'reset'):striker?(t<160?'strike':'recover'):receiving?'receive':'cover';
  return Object.freeze({position:Object.freeze(moving.pos),velocity:Object.freeze(moving.vel),duty,role,mode:mode??null,
    primary:receiving,partner,brake,
    // A 42-second interval may only occupy 2.6 screen seconds. Step to the
    // visible movement, not a clock that runs sixteen times too quickly.
    strideMs:setup?t*segment.presentationMs/(segment.durationMs||1):undefined});
}
