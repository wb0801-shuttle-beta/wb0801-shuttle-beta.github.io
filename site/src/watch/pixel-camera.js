import { LAWS } from '../match/rules.js';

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
  const near = cameraSpace({ x:-l-.65,y:w+.72 });
  // Reserve room for both the far players and a high shuttle near midcourt.
  const top = Math.min(cameraSpace({ x:l,y:0,h:3.3 }).y,cameraSpace({ x:1.65,y:0,h:5.5 }).y);
  const unit = Math.min((width-20)/(near.x*2),(height-40)/(near.y-top));
  const centerY = height*.50-(near.y+top)*unit/2+5;
  function project(point) {
    const { x,y } = cameraSpace(point);
    return { x:width/2+x*unit,y:centerY+y*unit };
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
