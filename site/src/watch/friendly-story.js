import { inServiceCourt, serviceLane } from '../match/rules.js';
import { WATCH_FRAME_VERSION } from './frame.js';

// A scored practice performance. The ordered destinations are visual cues only.
const ends = [-1,1];
const script = [
  {winner:0, reason:'吊球落在网前，先得一分', shots:[['serve-short',2.42,-1.02],['net',-1.79,-.55],['lift',5.08,1.23],['clear',-5.09,1.05],['drop',1.53,-1.62]]},
  {winner:1, reason:'好友后场杀球扳平', shots:[['serve-short',2.43,.94],['drive',-2.85,1.38],['lift',5.06,-.74],['smash',-4.21,-2.08]]},
  {winner:0, reason:'挑球越过好友，落在底线内', shots:[['serve-short',-2.44,-.92],['lift',4.78,-1.04],['clear',-4.97,.60],['clear',4.18,.91],['drop',-1.92,-1.25],['lift',6.27,1.71]]},
  {winner:0, reason:'杀球落地，挑战结束', shots:[['serve-short',2.44,-.92],['lift',-4.86,.65],['drop',1.95,1.32],['net',-1.75,.67],['lift',4.84,-1.41],['clear',-4.98,1.10],['smash',4.12,-1.80]]},
];
const timing={ 'serve-short':[.64,1.02,.44,.14,'短发球'],net:[.58,1.36,.36,.12,'搓网'],
  lift:[1.52,1.24,2.65,.25,'挑球'],drive:[.56,1.54,.43,.30,'平抽'],
  clear:[1.54,2.36,2.16,.22,'高远球'],drop:[1.02,2.40,.07,.17,'吊球'],
  smash:[.56,2.59,0,.36,'杀球'] };
const prepareTime=1.23, settleTime=1.35, windup=.5;
const initial=[[-3.10,.85],[3.20,-.85]];
const mix=(a,b,t)=>a+(b-a)*t;
const point=(a,b,t)=>({x:mix(a[0],b[0],t),y:mix(a[1],b[1],t)});
const ease=t=>t*t*(3-2*t);
const catchFeet=(x,y,end)=>[Math.max(-6.5,Math.min(6.5,x+end*.32)),y*.91];
const toward=(from,to,f)=>[mix(from[0],to[0],f),mix(from[1],to[1],f)];
export const challengeLength = script.reduce((sum,rally)=>sum+prepareTime+settleTime+rally.shots.reduce((n,[key])=>n+timing[key][0],0),0);

export function friendlyFrame(seconds,person,previousSeconds=seconds) {
  let logicalMs=Math.round(seconds*1000);
  let remain=seconds, feet=initial, points=[0,0], server=0;
  for (const [rallyIndex,rally] of script.entries()) {
    const lane=serviceLane({ends,server,points});
    const receiver=1-server;
    const stance=[];
    stance[server]=[ends[server]*3.08,lane.serverY*.91];
    stance[receiver]=[ends[receiver]*3.31,lane.receiverY*1.03];
    if (remain<prepareTime){
      const t=Math.min(1,remain/(prepareTime-windup));
      const contact={x:stance[server][0]-ends[server]*.29,y:stance[server][1],h:timing['serve-short'][1]};
      return result(feet.map((start,i)=>point(start,stance[i],ease(t))),t<1?'reset-walk':'idle',null,null,
        t>=1?`${person[server].name} · ${lane.side==='left'?'左':'右'}区发球`:'双方就位',false,
        {rallyIndex,phase:'ready',server,lane,t,service:t>=1?{slot:server,contact,progress:(remain-prepareTime+windup)/windup}:null});
    }
    remain-=prepareTime;
    feet=stance;
    let from=[stance[server][0]-ends[server]*.29,stance[server][1]];
    for (const [shotIndex,[key,x,y]] of rally.shots.entries()) {
      const striker=shotIndex%2?receiver:server, nextPlayer=1-striker;
      const next=rally.shots[shotIndex+1];
      const to=[x,y], [duration,height,arc,decay,label]=timing[key];
      if (shotIndex===0 && (!inServiceCourt({x,y},ends[receiver],lane.receiverY)||
          !stance.every(([sx,sy],side)=>inServiceCourt({x:sx,y:sy},ends[side],side===server?lane.serverY:lane.receiverY,true))))
        throw new Error('Practice serve must use the legal diagonal');
      const target=[];
      // Step back toward a base that leaves the opponent's likely reply covered.
      target[striker]=[mix(from[0],ends[striker]*3.24,.73),from[1]*.30];
      const contact=catchFeet(x,y,ends[nextPlayer]);
      target[nextPlayer]=next?contact:toward(feet[nextPlayer],contact,.64);
      if (remain<duration){
        // When a browser step crosses contact, sample its exact instant once.
        // Keep the script clock independent, even for non-dividing refresh rates.
        if (previousSeconds < seconds-remain-1e-8 && remain < .081) {
          logicalMs=Math.round((seconds-remain)*1000);
          remain=0;
        }
        const t=remain/duration;
        const arrival=next?timing[next[0]][1]:0;
        const fall=key==='drop'?4.1:key==='smash'?1.48:1;
        const sampleFlight=progress=>practiceFlight(from,to,height,arrival,arc,decay,fall,progress);
        const ball=sampleFlight(t);
        const receiverProgress=Math.max(0,(t-.075)/.925);
        const positions=feet.map((start,i)=>point(start,target[i],
          ease(i===striker?Math.max(0,t-.24)/.76:receiverProgress)));
        const moving=positions.map((position,i)=>Math.hypot(position.x-target[i][0],position.y-target[i][1])>.08 &&
          (i===striker?t>.24:receiverProgress>0));
        const velocity=feet.map((start,i)=>{
          const delay=i===striker?.24:.075;
          const s=Math.max(0,(t-delay)/(1-delay));
          const rate=6*s*(1-s)/(duration*(1-delay));
          return {x:(target[i][0]-start[0])*rate,y:(target[i][1]-start[1])*rate};
        });
        const stroke={id:`${rallyIndex}:${shotIndex}`,key,striker:person[striker].id};
        return result(positions,'move',stroke,ball,`${person[striker].name} · ${label}`,false,
          {rallyIndex,shotIndex,phase:'flight',server,lane,t,striker,nextPlayer,next:Boolean(next),nextKey:next?.[0],sampleFlight,moving,velocity,
            duration,service:shotIndex===0&&remain<=.16?{slot:server,contact:sampleFlight(0),progress:1+remain/windup}:null});
      }
      remain-=duration;
      feet=target;from=to;
    }
    points[rally.winner]++;
    if(remain<settleTime){
      const [,x,y]=rally.shots.at(-1);
      return result(feet.map(p=>point(p,p,0)),'idle',null,null,rally.reason,false,
        {rallyIndex,phase:'point',server:rally.winner,t:remain/settleTime,
          landing:{position:{x,y,h:0},progress:remain/settleTime,winner:rally.winner,result:'unreturned'}});
    }
    remain-=settleTime;
    server=rally.winner;
  }
  return result(feet.map(p=>point(p,p,0)),'idle',null,null,'挑战结束',true,{phase:'done',server});

  function result(positions,motionHint,stroke,ball,caption,done,detail){
    const players=person.map((row,slot)=>({athleteId:row.id,label:row.name,side:slot,slot,hand:row.hand,
      body:{height:row.height},position:positions[slot],velocity:detail.velocity?.[slot],motionHint:detail.moving?.[slot]===false?'idle':motionHint,action:actionFor(slot,detail,logicalMs,stroke?.key)}));
    const {t,sampleFlight,duration,service,landing}=detail;
    const shuttle=ball&&{position:ball,
      tangent:[sampleFlight(Math.max(0,t-.006)),sampleFlight(Math.min(1,t+.006))],
      trail:[.1,.075,.05,.025].filter(age=>age<=t*duration).map(age=>sampleFlight(t-age/duration))};
    return {...detail,caption,done,frame:{version:WATCH_FRAME_VERSION,logicalMs,players,shuttle,stroke,service,landing,
      score:{points:[...points],occupiedEnds:[...ends]}}};
  }
}

function practiceFlight(from,to,height,arrival,arc,decay,fall,t) {
  const distance=t+(1-t)*t*decay;
  return {...point(from,to,distance),h:mix(height,arrival,t**fall)+4*t*(1-t)*arc};
}

function actionFor(slot,{phase,t,striker,nextPlayer,next,nextKey,duration,sampleFlight},logicalMs,key){
  if (phase!=='flight') return null;
  // Move the racket to the real contact, not the shuttle to a sprite tip.
  // The practice time line, score, serve lanes and number of hits stay intact.
  const elapsed=t*duration,until=(1-t)*duration;
  if (slot===striker&&elapsed<=.24) return {phase:elapsed===0?'contact':'swing-recovery',
    progress:elapsed/.24,key,contactAtMs:logicalMs-elapsed*1000,racketContact:sampleFlight(0)};
  if (slot===nextPlayer&&next&&until<=.12) return {phase:'prepare',
    key:nextKey,progress:1-until/.12,contactAtMs:logicalMs+until*1000,racketContact:sampleFlight(1)};
  return null;
}
