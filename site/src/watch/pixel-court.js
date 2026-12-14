import { LAWS } from '../match/rules.js';
import { POINT_LABELS, SHOT_LABELS } from './court.js';
import { WATCH_FRAME_VERSION } from './frame.js';
import { courtCamera, personOnCourt, placeCourtSprite, swingRacket } from './pixel-camera.js';
import { poseOf } from './pixel-identity.js';
import { arenaPalette, drawArenaMat, drawCourtBackdrop, paintShuttle } from './practice-visuals.js';

const { halfLength:l,doublesHalfWidth:w,singlesHalfWidth:s,shortServiceLine:n,
  doublesLongServiceLine:d,netCenter,netPost,lineWidth } = LAWS.court;
const color = ['#e3bc61','#90ead8'];
const poses = ['idle','move_1','move_2','move_3','hit_1','hit_2'];

export function mountPixelCourt(canvas,{ assets, roster, uniforms, trace, backdrop, shuttleLayer } = {}) {
  let ctx = canvas.getContext('2d',{ alpha:false }), scenery;
  const fixed = new Map(), requested = new WeakSet();
  const {venue,level,levelName}=canvas.dataset;
  const arena={venue,level,levelName};
  const palette=arenaPalette(arena,Boolean(shuttleLayer));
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
    scenery = null;
    camera = courtCamera(width,height);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    floorTint = ctx.createLinearGradient(0,camera.project({ x:l,y:0 }).y,0,camera.project({ x:-l,y:0 }).y);
    floorTint.addColorStop(0,palette.floor[0]);
    floorTint.addColorStop(.6,palette.floor[1]);
    floorTint.addColorStop(1,palette.floor[2]);
    if (last) draw(last);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  function readyFrames(player) {
    if (fixed.has(player.athleteId)) return fixed.get(player.athleteId);
    const dna = roster.get(player.athleteId);
    const rows = {front:{},rear:{}};
    if (dna) for (const facing of ['front','rear']) for (const pose of poses) {
      const sprite = assets.frame(dna,uniforms[player.side],facing,pose,player.hand === 'left');
      rows[facing+':'+pose] = sprite;
      if (!pose.startsWith('hit_')) rows[facing][pose]=assets.kits.frames?.[dna.body+'_'+facing+'_'+pose]?.racketHead;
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
  function ribbon(side,tag,text){
    // The lower apron is free of high clears. Leave space above the caption
    // for players' foot badges, including on a compact landscape canvas.
    const apron=height-camera.project({x:-l,y:0}).y;
    const h=Math.min(25,Math.max(17,Math.floor(apron-15-camera.unit*.12)));
    const span=Math.min(width-14,Math.max(163,(tag.length+text.length)*(h*.54)+32));
    const x=Math.round((width-span)/2),y=Math.floor(height-h-2);
    const stripe=Math.min(span*.41,Math.max(46,tag.length*h*.54+10));
    const ink=side===0||side===1?color[side]:'#d2e3da';
    ctx.fillStyle='#0c2531f5';ctx.fillRect(x,y,span,h);
    ctx.fillStyle=ink;ctx.fillRect(x,y,stripe,h);
    ctx.font='700 '+Math.min(13,Math.floor(h*.61))+'px system-ui';
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillStyle='#122d36';ctx.fillText(tag,x+stripe/2,y+h/2,stripe-6);
    ctx.fillStyle='#f7f5df';ctx.fillText(text,x+(span+stripe)/2,y+h/2,span-stripe-9);
  }
  function caption(frame) {
    const call=frame.broadcast;
    if (frame.stroke) {
      const striker=frame.players.find(row=>row.athleteId===frame.stroke.striker);
      const label=SHOT_LABELS[frame.stroke.key];
      ribbon(striker?.side,call?.strokes?'第 '+call.strokes+' 拍':label,
        (striker?.label??'')+(call?.strokes?' · '+label:''));
    }else if(call?.phase==='point'){
      const cause=POINT_LABELS[call.reason];
      const text=[call.strokes?call.strokes+' 拍':'',cause,
        call.serviceOver&&!frame.score.interval?'换发球':''].filter(Boolean).join(' · ');
      ribbon(call.winner,(call.winner?'B':'A')+' 得分',text||'本分结束');
    }else if(call?.phase==='serve'&&!frame.score.interval){
      ribbon(call.side,(call.side?'B':'A')+' 发球',call.lane==='left'?'左发球区':'右发球区');
    }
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
    drawArenaMat({ctx,camera,width,height,arena},Boolean(shuttleLayer));
    ctx.fillStyle=doubles?floorTint:palette.edge;floor(w);
    ctx.fillStyle=floorTint;floor(s);
    // Soft court-light falloff and the net's cast shadow are static.
    const project=camera.project;
    const shade=(x1,x2,y1,y2,tint)=>{
      const points=[[x1,y1],[x2,y1],[x2,y2],[x1,y2]].map(([x,y])=>project({x,y}));
      ctx.fillStyle=tint;ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
      for(const point of points.slice(1))ctx.lineTo(point.x,point.y);
      ctx.closePath();ctx.fill();
    };
    for(const sign of [-1,1]){
      shade(-l,l,sign*w,sign*2.12,'#123e2c1c');
      shade(-l,l,sign*2.12,sign*.94,'#a9e0b808');
    }
    shade(-.48,-.12,-w,w,'#072f2f33');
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
  // No scenery work in the frame loop. This small, mount-local backing store
  // remains independent of the ball, player identities, net occlusion and RNG.
  function drawScenery(doubles) {
    if (!scenery || scenery.doubles!==doubles) {
      const layer=document.createElement('canvas');
      layer.width=canvas.width;layer.height=canvas.height;
      const live=ctx;
      try {
        ctx=layer.getContext('2d',{alpha:false});
        ctx.setTransform(ratio,0,0,ratio,0,0);
        paintCourt(doubles);
        (backdrop ?? drawCourtBackdrop)({ctx,camera,width,height,arena});
      } finally { ctx=live; }
      scenery={layer,doubles,net:cacheNet()};
    }
    ctx.drawImage(scenery.layer,0,0,width,height);
  }
  // The net must still sit between far and near players. Cache just its tight
  // transparent bounds rather than a second full-size surface. Old browsers
  // without an offscreen canvas retain the original direct drawing path.
  function cacheNet(){
    if(typeof OffscreenCanvas!=='function')return null;
    const post=camera.project({x:0,y:-w,h:netPost});
    const x=Math.floor(post.x)-5,y=Math.floor(post.y)-3;
    const fullWidth=Math.ceil((width-2*x)*ratio),fullHeight=Math.ceil((camera.project({x:0,y:0}).y-y+4)*ratio);
    let image,surface;
    try{
      image=new OffscreenCanvas(fullWidth,fullHeight);
      surface=image.getContext('2d');
    }catch{return null;}
    if(!surface)return null;
    const live=ctx;
    try{
      ctx=surface;
      ctx.setTransform(ratio,0,0,ratio,-x*ratio,-y*ratio);
      paintNet();
    }finally{ctx=live;}
    return {image,x,y,w:fullWidth/ratio,h:fullHeight/ratio};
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
    for (const side of [-1,1]) {
      const post=p({x:0,y:side*w});
      ellipse(post,3.8,1.8,'#0b302a');
      line(post,net(side*w),'#e7d59b',2);
    }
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
      const {sprite,swing}=detail;
      if(detail.opacity!==undefined)ctx.globalAlpha=detail.opacity;
      ctx.drawImage(swing?sprite.figure:image,x,y,width,height);
      ctx.globalAlpha=1;
      if (swing) {
        // Keep the head at its native ART-K1 size even when the shaft is
        // foreshortened, rather than stretching the player or warping the flight.
        const {grip,head,source:[u,v]}=swing;
        const sx=width/96, sy=height/80;
        line(grip,head,'#142b37',Math.max(1.7,3*sx));
        line(grip,head,'#d9e7e6',Math.max(.8,1.35*sx));
        ctx.drawImage(sprite.racket,u-6,v-7,13,15,head.x-6.5*sx,head.y-7.5*sy,13*sx,15*sy);
      }
    } else {
      // Unavailable pieces never resolve to another athlete's identity.
      ellipse({ x:foot.x,y:foot.y-8 },5,8,color[player.side]);
    }
  }
  // Camera-space occlusion only: never slide a player, a foot or a contact.
  // The front partner softly fades just while covering their teammate.
  function separatePartners(people) {
    for (const side of [0,1]) {
      const [back,front]=people.filter(row=>row.player.side===side);
      if (!back || !front) continue;
      const size=(back.placement.height+front.placement.height)/2;
      const dx=Math.abs(back.foot.x-front.foot.x),dy=Math.abs(back.foot.y-front.foot.y);
      const overlap=Math.min(1,(.36-dx/size)/.2,(.69-dy/size)/.37);
      if(overlap<=0)continue;
      front.opacity=1-.54*overlap;
      // Place the rear tag just beyond the front silhouette, with a tether.
      const direction=back.foot.x<front.foot.x?-1:1;
      back.offset=direction*Math.max(0,size*.22+10-dx);
    }
  }
  function paintBadge({player,placement:{foot},offset=0}){
    const badge=(player.side ? 'B' : 'A') + (last.players.length === 4 ? player.slot%2+1 : '');
    const span=badge.length===1?12:17;
    const x=Math.max(span/2,Math.min(width-span/2,foot.x+offset));
    if(offset)line(foot,{x,y:foot.y+6},color[player.side],.8);
    ctx.fillStyle='#102e27e0';ctx.fillRect(x-span/2,foot.y+1,span,11);
    mark(badge,x,foot.y+7,color[player.side],9);
  }
  function draw(frame) {
    if (disposed || !camera) return;
    if (frame.version !== WATCH_FRAME_VERSION) throw new RangeError('unsupported pixel view frame');
    last=frame;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.imageSmoothingEnabled=false;
    drawScenery(frame.players.length===4);
    const people=frame.players.map(player => {
      const transform=personOnCourt(camera,player,frame.score.occupiedEnds);
      const pose=poseOf(player,frame.logicalMs);
      const frames=readyFrames(player);
      const sprite=frames[transform.view+':'+pose];
      const placement=placeCourtSprite(transform,ratio,assets.kits.framePx,assets.kits.footOrigin);
      const swing=sprite?.figure && swingRacket(camera,player,placement,sprite.anchors,frames[transform.view]);
      return { player,...transform,pose,sprite,swing,image:sprite?.image,placement };
    }).sort((a,b) => b.player.position.x-a.player.position.x || a.player.slot-b.player.slot);
    if (people.length===4)separatePartners(people);
    for (const detail of people) paintShadow(detail);
    for (const detail of people.filter(row => row.player.position.x>0)) paintPlayer(detail);
    const {net}=scenery;
    if(net)ctx.drawImage(net.image,net.x,net.y,net.w,net.h);
    else paintNet();
    for (const detail of people.filter(row => row.player.position.x<=0)) paintPlayer(detail);
    for (const detail of people) paintBadge(detail);
    if(!shuttleLayer)caption(frame);
    if (shuttleLayer) {
      shuttleLayer({ctx,camera,ratio,people});
    } else if (frame.shuttle) {
      const position=frame.shuttle.position;
      const shadow=camera.project({ x:position.x,y:position.y });
      const point=camera.project(position);
      const radius=Math.min(3.6,Math.max(1.9,camera.unit*.115))/(1+.08*position.h);
      ellipse(shadow,radius,radius*.53,position.h>2.4?'#0c232485':'#0c2324bf');
      const [prev,next]=frame.shuttle.tangent?.map(camera.project) ?? [shadow,point];
      ctx.save();
      paintShuttle(ctx,point,Math.atan2(next.y-prev.y,next.x-prev.x),Math.max(.82,Math.min(1.25,camera.unit/21)));
      ctx.restore();
    }
    if (frame.landing) {
      const {position,progress,winner}=frame.landing;
      const end=camera.project(position);
      ctx.save();
      ctx.globalAlpha=Math.min(1,4*(1-progress));
      ellipse(end,5.3,2.8,'#132f2c');
      ellipse(end,3.8,1.7,color[winner]);
      paintShuttle(ctx,end,-.26,Math.min(1.1,camera.unit/24));
      ctx.restore();
    }
    const ready=people.filter(row => row.image).length;
    if (canvas.dataset.sprites !== String(ready)) canvas.dataset.sprites=String(ready);
    if (trace) trace({ frame,people,uniforms });
  }
  return { draw,dispose() { disposed=true;last=null;scenery=null;observer.disconnect();cancelAnimationFrame(refresh);fixed.clear(); } };
}
