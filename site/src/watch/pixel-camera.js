import { LAWS } from '../match/rules.js';
import { poseOf } from './pixel-identity.js';

const pitch = 34 * Math.PI / 180;
const sin = Math.sin(pitch), cos = Math.cos(pitch), focal = 17;
const { halfLength:l,doublesHalfWidth:w } = LAWS.court;
const depthBands = ['near-back','near-front','far-front','far-back'];
const depthScale = [1.07,1.025,.98,.94];
const cameraSpace = ({ x,y,h = 0 }) => {
  const scale = focal/(focal+x*cos-h*sin);
  return { x:y*scale,y:-(x*sin+h*cos)*scale,scale };
};

export function courtCamera(width,height) {
  // Frame the actual doubles lines, a standing player on the far baseline
  // and the caption apron. The one metric scale applies to everything,
  // including the players. Never pan or zoom in response to a shot.
  const near=cameraSpace({x:-l,y:0});
  const far=cameraSpace({x:l,y:0,h:2});
  const side=cameraSpace({x:-l-.25,y:w+.52});
  const top=Math.max(22,height*.072), apron=Math.min(46,Math.max(34,height*.136));
  const unit=Math.min((width-28)/(side.x*2),(height-apron-top)/(near.y-far.y));
  const spare=height-apron-top-(near.y-far.y)*unit;
  const join=top+.62*spare, centerY=join-far.y*unit;
  const ceiling=14, span=join-ceiling;
  function project(point) {
    const { x,y } = cameraSpace(point);
    // Roll only above a two-metre far player. Keep room for the feather tips
    // at the highest point of a clear, with a continuous slope at the join.
    const raw=centerY+y*unit;
    return { x:width/2+x*unit,y:raw>=join?raw:ceiling+span/(1+(join-raw)/span) };
  }
  return { project,unit };
}

export function personOnCourt(camera,player,occupiedEnds) {
  const foot = camera.project(player.position);
  const view = occupiedEnds[player.side] < 0 ? 'rear' : 'front';
  const { height } = player.body;
  const upright = foot.y - camera.project({ ...player.position,h:height }).y;
  const depth = Math.max(0,Math.min(3,player.position.x/(l/2)+1.5));
  const previous = Math.min(2,Math.floor(depth));
  const blend = depth-previous;
  const compensation = depthScale[previous] + (depthScale[previous+1]-depthScale[previous])*blend;
  // Place chibi bodies against projected world height, with a small separation
  // gain that fades between band centers. Crossing a band never changes scale abruptly.
  const sy = upright/54*1.04*compensation;
  const sx = sy*(1.73/height)**.66;
  const band = depthBands[Math.max(0,Math.min(3,Math.floor(player.position.x/(l/2)+2)))];
  return { foot,view,sx,sy,band,left:player.hand === 'left' };
}

export function placeCourtSprite({ foot:point,sx,sy },ratio,frame=[96,80],origin=[48,71]) {
  const snap = number => Math.round(number*ratio)/ratio;
  const width = Math.max(1/ratio,snap(frame[0]*sx));
  const height = Math.max(1/ratio,snap(frame[1]*sy));
  const foot = { x:snap(point.x),y:snap(point.y) };
  return { foot,x:foot.x-width*origin[0]/frame[0],y:foot.y-height*origin[1]/frame[1],width,height };
}

// ART-K1 stores each pose's grip and string-bed centre separately. Move the
// racket, not the flight: the actual engine coordinates stay authoritative.
export function swingRacket(camera,player,placement,asset,stanceHeads) {
  const {action}=player;
  if (!asset || !action?.racketContact) return null;
  const cutoff=.8;
  const reach=action.phase==='prepare'?action.progress:
    action.phase==='contact'?1:1-action.progress/cutoff;
  if (!(reach>0)) return null;
  const projectPixel=([x,y])=>({
    x:placement.x+placement.width*(player.hand==='left'?96-x:x)/96,
    y:placement.y+placement.height*y/80,
  });
  // Both follow-through poses return to the same native stance. Resolve its
  // walking frame at the 80% cutoff of frame.js's 240 ms recovery, not on the
  // current draw. The grip and source crop still belong to the current sprite.
  let target=asset.racketHead;
  if (action.phase==='swing-recovery' && stanceHeads && Number.isFinite(action.contactAtMs)) {
    const pose=poseOf({motionHint:player.motionHint},action.contactAtMs+240*cutoff);
    target=stanceHeads[pose]??target;
  }
  const grip=projectPixel(asset.grip), ready=projectPixel(target);
  const contact=camera.project(action.racketContact);
  const t=reach*reach*(3-2*reach);
  return {grip,head:{x:ready.x+(contact.x-ready.x)*t,y:ready.y+(contact.y-ready.y)*t},
    source:asset.racketHead};
}
