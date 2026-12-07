import { inServiceCourt, serviceLane } from '../match/rules.js';
import { WATCH_FRAME_VERSION } from './frame.js';

// A scored practice performance. The ordered destinations are visual cues only.
const ends = [-1,1];
const script = [
  {winner:0, reason:'停顿放网，主角先得一分', shots:[['serve-short',2.46,-1.02],['net',-2.06,-.56],['lift',5.28,1.52],['drop',-2.03,1.73],['net',2.08,.42],['lift',-5.12,-1.53],['drop',1.68,-1.90]]},
  {winner:1, reason:'好友后场下压扳平', shots:[['serve-short',2.42,1.05],['lift',-5.08,-1.50],['clear',5.34,-1.40],['drop',-1.98,.55],['lift',5.20,.92],['smash',-4.84,-2.08]]},
  {winner:0, reason:'挑过头顶，落在底线内', shots:[['serve-short',-2.44,-.92],['net',2.07,1.06],['drive',-3.25,.70],['clear',5.35,.55],['drop',-1.97,-.92],['lift',5.20,-1.63],['drop',-1.92,-1.42],['lift',6.28,1.91]]},
  {winner:0, reason:'杀球落地，挑战结束', shots:[['serve-short',2.44,-.92],['lift',-5.08,.86],['drop',1.97,1.46],['net',-2.07,.64],['lift',5.01,-1.44],['clear',-5.13,-.62],['clear',5.02,1.08],['drop',-2.02,-.57],['lift',4.83,-1.26],['clear',-5.18,1.35],['smash',4.75,-1.87]]},
];
const timing={ 'serve-short':[.78,1.09,.66,'短发球'],net:[.72,1.52,.61,'搓网'],lift:[1.49,1.36,3.25,'挑球'],drive:[.60,1.49,.39,'平抽'],clear:[1.57,2.43,2.24,'高远球'],drop:[1.16,2.39,.40,'吊球'],smash:[.76,2.65,.08,'杀球'] };
const prepareTime=1.04, settleTime=1.35;
const initial=[[-3.10,.85],[3.20,-.85]];
const mix=(a,b,t)=>a+(b-a)*t;
const point=(a,b,t)=>({x:mix(a[0],b[0],t),y:mix(a[1],b[1],t)});
const ease=t=>t*t*(3-2*t);
const catchFeet=(x,y,end)=>[Math.max(-6.5,Math.min(6.5,x+end*.32)),y*.91];
const toward=(from,to,f)=>[mix(from[0],to[0],f),mix(from[1],to[1],f)];
export const challengeLength = script.reduce((sum,rally)=>sum+prepareTime+settleTime+rally.shots.reduce((n,[key])=>n+timing[key][0],0),0);

export function friendlyFrame(seconds,person) {
  const logicalMs=Math.round(seconds*1000);
  let remain=seconds, feet=initial, points=[0,0], server=0;
  for (const [rallyIndex,rally] of script.entries()) {
    const lane=serviceLane({ends,server,points});
    const receiver=1-server;
    const stance=[];
    stance[server]=[ends[server]*3.08,lane.serverY*.91];
    stance[receiver]=[ends[receiver]*3.31,lane.receiverY*1.03];
    if (remain<prepareTime){
      const t=Math.min(1,remain/.73);
      return result(feet.map((start,i)=>point(start,stance[i],ease(t))),t<.99?'reset-walk':'idle',
        null,t>=.99?{x:stance[server][0],y:stance[server][1],h:1.06}:null,
        t>=.99?`${person[server].name} · ${lane.side==='left'?'左':'右'}区发球`:'双方就位',false,
        {rallyIndex,phase:'ready',server,lane,t,serveSwing:Math.max(0,(remain-(prepareTime-.12))/.12)});
    }
    remain-=prepareTime;
    feet=stance;
    let from=[stance[server][0]-ends[server]*.29,stance[server][1]];
    for (const [shotIndex,[key,x,y]] of rally.shots.entries()) {
      const striker=shotIndex%2?receiver:server, nextPlayer=1-striker;
      const next=rally.shots[shotIndex+1];
      const to=[x,y], [duration,height,arc,label]=timing[key];
      if (shotIndex===0 && (!inServiceCourt({x,y},ends[receiver],lane.receiverY)||
          !stance.every(([sx,sy],side)=>inServiceCourt({x:sx,y:sy},ends[side],side===server?lane.serverY:lane.receiverY,true))))
        throw new Error('Practice serve must use the legal diagonal');
      const target=[];
      target[striker]=[ends[striker]*(key==='smash'?3.8:3.19),from[1]*.20];
      const contact=catchFeet(x,y,ends[nextPlayer]);
      target[nextPlayer]=next?contact:toward(feet[nextPlayer],contact,.64);
      if (remain<duration){
        const t=remain/duration;
        const heightAt=t=>mix(height,next?timing[next[0]][1]:0,t)+4*t*(1-t)*arc;
        const ball={...point(from,to,t),h:heightAt(t)};
        const sampleFlight=progress=>({...point(from,to,progress),h:heightAt(progress)});
        const positions=feet.map((start,i)=>point(start,target[i],ease(i===striker?Math.max(0,t-.18)/.82:t)));
        const stroke={id:`${rallyIndex}:${shotIndex}`,key,striker:person[striker].id};
        return result(positions,'move',stroke,ball,`${person[striker].name} · ${label}`,false,
          {rallyIndex,shotIndex,phase:'flight',server,lane,t,striker,nextPlayer,next:Boolean(next),sampleFlight,
            originFoot:point(feet[striker],feet[striker],0),contactFoot:point(contact,contact,0)});
      }
      remain-=duration;
      feet=target;from=to;
    }
    points[rally.winner]++;
    if(remain<settleTime){
      const [,x,y]=rally.shots.at(-1);
      return result(feet.map(p=>point(p,p,0)),'idle',null,{x,y,h:0},rally.reason,false,
        {rallyIndex,phase:'point',server:rally.winner,t:remain/settleTime});
    }
    remain-=settleTime;
    server=rally.winner;
  }
  return result(feet.map(p=>point(p,p,0)),'idle',null,null,'挑战结束',true,{phase:'done',server});

  function result(positions,motionHint,stroke,ball,caption,done,detail){
    const players=person.map((row,slot)=>({athleteId:row.id,label:row.name,side:slot,slot,hand:row.hand,
      body:{height:row.height},position:positions[slot],motionHint,action:actionFor(slot,detail)}));
    return {...detail,caption,done,frame:{version:WATCH_FRAME_VERSION,logicalMs,players,shuttle:ball&&{position:ball},stroke,
      score:{points:[...points],occupiedEnds:[...ends]}}};
  }
}

function actionFor(slot,{phase,t,server,striker,nextPlayer,next,serveSwing}){
  if (phase==='ready'&&t>=.99&&slot===server) return {phase:serveSwing>=.85?'contact':'prepare'};
  if (phase!=='flight') return null;
  if (slot===striker&&t<.19) return {phase:t<.075?'contact':'swing-recovery',progress:t/.19};
  if (slot===nextPlayer&&next&&t>.84) return {phase:'prepare'};
  return null;
}
