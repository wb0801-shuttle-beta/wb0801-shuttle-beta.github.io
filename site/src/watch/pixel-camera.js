import { LAWS } from '../match/rules.js';

const { halfLength:l,doublesHalfWidth:w } = LAWS.court;
const depthBands = ['near-back','near-front','far-front','far-back'];
const wideScale = [1.115,1.053,.998,.95];
const tallScale = [1.336,1.145,1.023,.93];

export function courtCamera(width,height) {
  // A higher stand in portrait separates the far service line from the net.
  // Ease down in short landscapes so the mat fills the available width.
  // Maintain the same near/far ratio whatever the viewport or stroke.
  const tall=Math.max(0,Math.min(1,(height/width-.60)/.50));
  // Above the service line's critical sightline the far court stays visible
  // through a front-row block. Compensate for the steeper view with gradual
  // sprite-only depth bands, not by moving feet or flattening the shuttle.
  const depthScale=wideScale.map((size,i)=>size+(tallScale[i]-size)*tall);
  const pitch=(33+12*tall)*Math.PI/180;
  const sin=Math.sin(pitch),cos=Math.cos(pitch),focal=22.2*cos;
  const cameraSpace=({x,y,h=0})=>{
    const scale=focal/(focal+x*cos-h*sin);
    return {x:y*scale,y:-(x*sin+h*cos)*scale};
  };
  // Frame the actual doubles lines, a standing player on the far baseline
  // and the caption apron. A small, fixed horizontal fit applies equally to
  // every anchor, line and flight; never pan or zoom in response to a shot.
  const near=cameraSpace({x:-l,y:0});
  const far=cameraSpace({x:l,y:0,h:2});
  const side=cameraSpace({x:-l-.22,y:w+.42});
  const top=Math.max(21,height*.06), apron=Math.min(43,Math.max(34,height*.125));
  const unit=Math.min((width-24)/(side.x*2),(height-apron-top)/(near.y-far.y));
  const across=Math.min((width-24)/(side.x*2),unit*(1.27-.08*tall));
  const spare=height-apron-top-(near.y-far.y)*unit;
  const join=top+.62*spare, centerY=join-far.y*unit;
  const ceiling=14, span=join-ceiling;
  function project(point) {
    const { x,y } = cameraSpace(point);
    // Roll only above a two-metre far player. Keep room for the feather tips
    // at the highest point of a clear, with a continuous slope at the join.
    const raw=centerY+y*unit;
    return { x:width/2+x*across,y:raw>=join?raw:ceiling+span/(1+(join-raw)/span) };
  }
  return { project,unit,depthScale };
}

export function personOnCourt(camera,player,occupiedEnds) {
  const foot = camera.project(player.position);
  const view = occupiedEnds[player.side] < 0 ? 'rear' : 'front';
  const { height } = player.body;
  const upright = foot.y - camera.project({ ...player.position,h:height }).y;
  const depth = Math.max(0,Math.min(3,player.position.x/(l/2)+1.5));
  const previous = Math.min(2,Math.floor(depth));
  const blend = depth-previous;
  const depthScale = camera.depthScale??wideScale;
  const compensation = depthScale[previous] + (depthScale[previous+1]-depthScale[previous])*blend;
  // Place chibi bodies against projected world height, with a small separation
  // gain that fades between band centers. Crossing a band never changes scale abruptly.
  const sy = upright/54*1.12*compensation;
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

// Keep the existing camera API: form the projected contact first, then solve
// the body around it. The truth and its independent animation are both
// available to callers without retargeting a flight or shifting the anchor.
import { strikePose, stancePose } from './rally-kinematics.js';
export { stancePose };
export function swingRacket(camera,player,placement,asset,stanceHeads,view,logicalMs) {
  if (!asset || !player.action?.racketContact) return null;
  const action=player.action;
  const direction=view??(player.position.x<0?'rear':'front');
  const detail={placement,player,left:player.hand==='left',view:direction,
    logicalMs:logicalMs??action.contactAtMs,sprite:{anchors:asset}};
  const contact=camera.project(action.racketContact);
  const ready=stancePose(detail);
  const swing={grip:ready.grip,head:contact,contact,source:asset.racketHead};
  if(action.key?.startsWith('serve-')){
    // The 500 ms hand-off rejoins stance 160 ms after contact.
    if(action.phase==='swing-recovery') swing.head=ready.head;
    return swing;
  }
  swing.pose=strikePose({...detail,swing});
  swing.grip=swing.pose.grip;
  swing.head=swing.pose.head;
  return swing;
}
export function rallyPose(detail){
  return detail.swing.pose??strikePose(detail);
}
