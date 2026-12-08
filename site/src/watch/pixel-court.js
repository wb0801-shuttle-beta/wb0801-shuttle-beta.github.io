import { LAWS } from '../match/rules.js';
import { SHOT_LABELS } from './court.js';
import { WATCH_FRAME_VERSION } from './frame.js';
import { courtCamera, personOnCourt, placeCourtSprite } from './pixel-camera.js';
import { poseOf } from './pixel-identity.js';
import { drawCourtBackdrop, paintShuttle } from './practice-visuals.js';

const { halfLength:l,doublesHalfWidth:w,singlesHalfWidth:s,shortServiceLine:n,
  doublesLongServiceLine:d,netCenter,netPost,lineWidth } = LAWS.court;
const color = ['#e3bc61','#90ead8'];
const poses = ['idle','move_1','move_2','move_3','hit_1','hit_2'];

export function mountPixelCourt(canvas,{ assets, roster, uniforms, trace, backdrop, shuttleLayer } = {}) {
  const ctx = canvas.getContext('2d',{ alpha:false });
  const fixed = new Map(), requested = new WeakSet();
  let width,height,ratio,camera,floorTint,last,disposed = false,refresh = 0;
  canvas.dataset.renderer = 'pixel';
  function resize() {
    if (disposed) return;
    const box = canvas.getBoundingClientRect();
    width = box.width;
    height = box.height;
    if (!width || !height) return;
    ratio = Math.min(2,window.devicePixelRatio || 1);
    canvas.width = Math.max(1,Math.round(width*ratio));
    canvas.height = Math.max(1,Math.round(height*ratio));
    camera = courtCamera(width,height);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    floorTint = ctx.createLinearGradient(0,camera.project({ x:l,y:0 }).y,0,camera.project({ x:-l,y:0 }).y);
    floorTint.addColorStop(0,'#29594e');
    floorTint.addColorStop(1,'#38796a');
    if (last) draw(last);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  function readyFrames(player) {
    if (fixed.has(player.athleteId)) return fixed.get(player.athleteId);
    const dna = roster.get(player.athleteId);
    const rows = {};
    if (dna) for (const facing of ['front','rear']) for (const pose of poses) {
      const sprite = assets.frame(dna,uniforms[player.side],facing,pose,player.hand === 'left');
      rows[facing+':'+pose] = sprite;
      if (!requested.has(sprite)) {
        requested.add(sprite);
        void sprite.ready.then(() => {
          if (!disposed && !refresh) refresh = requestAnimationFrame(() => { refresh=0; if (last) draw(last); });
        });
      }
    }
    fixed.set(player.athleteId,rows);
    return rows;
  }
  function line(a,b,tint,weight) {
    ctx.strokeStyle=tint;ctx.lineWidth=weight;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
  }
  function mark(text,x,y,tint,size=10) {
    ctx.fillStyle=tint;ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`700 ${size}px system-ui`;
    ctx.fillText(text,x,y);
  }
  function ellipse(point,rx,ry,tint) {
    ctx.fillStyle=tint;ctx.beginPath();ctx.ellipse(point.x,point.y,rx,ry,0,0,Math.PI*2);ctx.fill();
  }
  function floor(yLimit) {
    const p=camera.project;
    const corners=[[-l,-yLimit],[l,-yLimit],[l,yLimit],[-l,yLimit]].map(([x,y])=>p({ x,y }));
    ctx.beginPath();ctx.moveTo(corners[0].x,corners[0].y);
    for (const point of corners.slice(1)) ctx.lineTo(point.x,point.y);
    ctx.closePath();ctx.fill();
  }
  function paintCourt(doubles) {
    ctx.fillStyle='#112d28';ctx.fillRect(0,0,width,height);
    ctx.fillStyle='#265450';floor(w);
    ctx.fillStyle=floorTint;floor(s);
    const ground=(x,y,xx,yy,tint='#e5f2dd') => line(camera.project({x,y}),camera.project({x:xx,y:yy}),tint,
      Math.max(.85,lineWidth*camera.unit));
    const edge = doubles ? w : s;
    for (const ends of [-1,1]) {
      ground(ends*l,-w,ends*l,w);
      ground(-l,ends*w,l,ends*w,doubles ? '#e5f2dd' : '#98b3a4');
      ground(-l,ends*s,l,ends*s,doubles ? '#a0bcad' : '#f5f5e7');
      ground(ends*n,-edge,ends*n,edge);
      ground(ends*n,0,ends*l,0);
      ground(ends*d,-w,ends*d,w,doubles ? '#e5f2dd' : '#769b89');
    }
  }
  function paintNet() {
    const p=camera.project;
    const net=(y,drop=0) => p({ x:0,y,h:netCenter+(netPost-netCenter)*Math.abs(y/w)-drop });
    const upper=[net(-w),net(0),net(w)];
    ctx.fillStyle='#172c2a72';ctx.beginPath();ctx.moveTo(upper[0].x,upper[0].y);
    for (const point of [...upper.slice(1),net(w,.76),net(0,.76),net(-w,.76)]) ctx.lineTo(point.x,point.y);
    ctx.closePath();ctx.fill();
    for (let stripe=-10; stripe<=10; stripe++) line(net(stripe*w/10),net(stripe*w/10,.76),'#bac8b84f',.55);
    for (let i=1;i<=3;i++) {
      line(net(-w,.19*i),net(0,.19*i),'#a5c9b350',.55);
      line(net(0,.19*i),net(w,.19*i),'#a5c9b350',.55);
    }
    line(upper[0],upper[1],'#f5e8b9',1.35);line(upper[1],upper[2],'#f5e8b9',1.35);
    for (const side of [-1,1]) line(p({ x:0,y:side*w }),net(side*w),'#e7d59b',1.7);
  }
  function paintShadow({ player,placement }) {
    const { x,y } = player.position;
    const xRadius = camera.project({ x,y:y+.27 }).x-camera.project({ x,y }).x;
    const yRadius = (camera.project({ x:x-.13,y }).y-camera.project({ x:x+.13,y }).y)/2;
    ellipse(placement.foot,Math.max(2.2,xRadius),Math.max(1,yRadius),'#102621aa');
  }
  function paintPlayer(detail) {
    const { player,placement:{ foot,x,y,width,height },image } = detail;
    if (image) {
      ctx.drawImage(image,x,y,width,height);
    } else {
      // Unavailable pieces never resolve to another athlete's identity.
      ellipse({ x:foot.x,y:foot.y-8 },5,8,color[player.side]);
    }
    mark((player.side ? 'B' : 'A') + (last.players.length === 4 ? player.slot%2+1 : ''),foot.x,foot.y+7,color[player.side],8);
  }
  function draw(frame) {
    if (disposed || !camera) return;
    if (frame.version !== WATCH_FRAME_VERSION) throw new RangeError('unsupported pixel view frame');
    last=frame;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.imageSmoothingEnabled=false;
    paintCourt(frame.players.length===4);
    (backdrop ?? drawCourtBackdrop)({ctx,camera,width,height});
    const people=frame.players.map(player => {
      const transform=personOnCourt(camera,player,frame.score.occupiedEnds);
      const pose=poseOf(player,frame.logicalMs);
      const image=readyFrames(player)[transform.view+':'+pose]?.image;
      const placement=placeCourtSprite(transform,ratio,assets.kits.framePx,assets.kits.footOrigin);
      return { player,...transform,pose,image,placement };
    }).sort((a,b) => b.player.position.x-a.player.position.x || a.player.slot-b.player.slot);
    for (const detail of people) paintShadow(detail);
    for (const detail of people.filter(row => row.player.position.x>0)) paintPlayer(detail);
    paintNet();
    for (const detail of people.filter(row => row.player.position.x<=0)) paintPlayer(detail);
    if (shuttleLayer) {
      shuttleLayer({ctx,camera,ratio,people});
    } else if (frame.shuttle) {
      const position=frame.shuttle.position;
      const shadow=camera.project({ x:position.x,y:position.y });
      const point=camera.project(position);
      ellipse(shadow,2.5,1.45,'#102c22c9');
      const [prev,next]=frame.shuttle.tangent?.map(camera.project) ?? [shadow,point];
      ctx.save();
      paintShuttle(ctx,point,Math.atan2(next.y-prev.y,next.x-prev.x),Math.max(.82,Math.min(1.25,camera.unit/21)));
      ctx.restore();
    }
    if (frame.stroke) {
      const athlete=frame.players.find(row => row.athleteId===frame.stroke.striker);
      mark(`${athlete?.label ?? ''} · ${SHOT_LABELS[frame.stroke.key]}`,width/2,15,'#f6e9bd',12);
    }
    const ready=people.filter(row => row.image).length;
    if (canvas.dataset.sprites !== String(ready)) canvas.dataset.sprites=String(ready);
    if (trace) trace({ frame,people,uniforms });
  }
  return { draw,dispose() { disposed=true;last=null;observer.disconnect();cancelAnimationFrame(refresh);fixed.clear(); } };
}
