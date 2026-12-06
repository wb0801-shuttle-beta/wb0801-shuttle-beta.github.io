import { ATTRIBUTE_KEYS } from '../core/attributes.js';
import { createPhysique } from '../core/physique.js';
import { createRandomCursor,deriveTaskStream,RNG_ALGORITHM } from '../core/random.js';
import { createSingles,stepSingles } from '../match/singles.js';
import { makeShot } from '../match/shots.js';
import { judgeService,serviceLane } from '../match/rules.js';
import { PARAMETERS } from '../match/parameters.js';
import { playerSnapshot } from '../match/motion.js';

const names={
  MYS:[['周恺','凯文'],['林可晴','陈心怡']], CHN:[['沈越','许峥'],['乔羽','陆瑶']],
  SGP:[['林俊凯','许明哲'],['梁晴','林恩雅']], VCT:[['Noah','Jaden'],['Chloe','Amaya']]
};
export function createFriend(career) {
  const founder=career.entities.athletes.find(row=>row.id===career.opening.athleteId);
  const association=career.entities.associations.find(row=>row.id===founder.associationId);
  const seed=deriveTaskStream(career.settlement.seedContext,'world','m7:prologue-friend-v1');
  const draw=createRandomCursor(RNG_ALGORITHM,seed);
  const sex=founder.sex==='male'?'female':'male';
  const bornAtWeek=career.clock.absoluteWeek-18*52;
  const name=names[association.code][sex==='male'?0:1][draw.integer(0,1)];
  return { id:'story:'+career.careerId+':friend',name,sex,rarity:'SSR',age:18,associationId:association.id,
    hand:draw.integer(0,5)===0?'left':'right',bornAtWeek,status:'active',
    appearance:{seed:deriveTaskStream(career.settlement.seedContext,'world','m7:prologue-friend-visual-v1').state,revision:1},
    physique:createPhysique({sex,bornAtWeek,adultTargetHeightMm:draw.integer(1650,1800)},career.clock.absoluteWeek),
    ratings:Object.fromEntries(ATTRIBUTE_KEYS.map(key=>[key,draw.integer(45,55)])),
    talent:Object.fromEntries(Object.keys(founder.talent).map(key=>[key,draw.integer(80,95)])) };
}

// Openly assisted scoring drill. The friend starts in the back service corner
// and the trainee uses a guided, centered short serve. Geometry and scoring
// are M3 facts; this isolated rehearsal never creates a tournament entry.
export function practiceRally(state,template,{ capture=false }={}) {
  const { career }=state.development;
  const founder=career.entities.athletes.find(row=>row.id===career.opening.athleteId);
  const { friend,rallies }=state.program;
  const practiceSeed=deriveTaskStream(career.settlement.seedContext,'world','m7:practice-v1').state;
  const initial=createSingles({ matchId:'practice:'+career.careerId+':friend',absoluteWeek:state.clock.absoluteWeek,
    seedContext:{ ...career.settlement.seedContext,futureSeed:practiceSeed },athletes:[founder,friend],
    tactics:[{mode:'manual',template},{mode:'fixed'}] });
  initial.score.points=[rallies.length,0];
  const lane=serviceLane(initial.score);
  initial.players[0].pos={x:-2.56,y:lane.serverY*.76};
  initial.players[1].pos={x:6.55,y:lane.receiverY*2.47};
  const call=judgeService(initial.score,{ ready:true,attemptedReturn:false,serverStill:true,receiverStill:true,
    serverFeet:initial.players[0].pos,receiverFeet:initial.players[1].pos,
    shuttleTop:PARAMETERS.serveBaseHeight+PARAMETERS.shuttleTopOffset,
    noSpin:true,baseFirst:true,forward:true,hit:true,upward:true });
  if (call.kind!=='legal') throw new RangeError('practice start must be a legal serve');
  const shot=makeShot(initial,0,null,{uniform:()=>.5},'serve-short');
  const stroke={kind:'stroke',seq:1,rally:1,timeMs:0,game:1,points:[...initial.score.points],gameWins:[0,0],
    ends:[...initial.score.ends],actor:0,receiver:1,athleteId:founder.id,receiverId:friend.id,shot,
    players:initial.players.map(playerSnapshot)};
  let current={...initial,phase:'flight',strokes:1,seq:1,flight:shot};
  const batches=capture?[[stroke]]:null;
  for (let n=0; n<50; n++) {
    const next=stepSingles(current,{samples:capture});
    if (capture) batches.push(next.events);
    current=next.state;
    const point=next.events.find(event=>event.kind==='point');
    if (point) return { proof:{ winner:point.winner,points:point.pointsAfter,reason:point.reason,strokes:point.strokes,
      opponent:friend.id,template,rules:'m7-assisted-serve-drill-v1' },
      clip:capture?{initial,batches}:null };
  }
  throw new RangeError('practice rally did not finish');
}
