import { soleAt } from './stroke-art.js';
import { LAWS } from '../match/rules.js';
import { POINT_LABELS, SHOT_LABELS } from './court.js';
import { WATCH_FRAME_VERSION } from './frame.js';
import { courtCamera, personOnCourt, placeCourtSprite, swingRacket, rallyPose, stancePose } from './pixel-camera.js';
import { poseOf } from './pixel-identity.js';
import { servicePose, paintService } from './serve-art.js';
import { paintFlight, arenaPalette, drawArenaMat, drawCourtBackdrop, paintShuttle } from './practice-visuals.js';

const { halfLength:l,doublesHalfWidth:w,singlesHalfWidth:s,shortServiceLine:n,
  doublesLongServiceLine:d,netCenter,netPost,lineWidth } = LAWS.court;
const color = ['#e3bc61','#90ead8'];

export function mountPixelCourt(canvas,{ assets, roster, uniforms, trace, backdrop, shuttleLayer, assist=true } = {}) {
  const local=Number(canvas.dataset?.localSide);
  const names=local===0?['我方','对手']:local===1?['对手','我方']:local===-1?['金方','青方']:['A','B'];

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
    // Reuse just the two split ART-K1 atlases. The pose rig now animates
    // every limb; fetching ten unused bitmap poses delayed first service.
    const rows = {};
    if (dna) for (const facing of ['front','rear']) {
      const sprite = assets.frame(dna,uniforms[player.side],facing,'hit_2',player.hand === 'left');
      rows[facing]=sprite;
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
      ribbon(call.winner,names[call.winner]+' 得分',text||'本分结束');
    }else if(call?.phase==='serve'&&!frame.score.interval){
      ribbon(call.side,names[call.side]+' 发球',call.lane==='left'?'左发球区':'右发球区');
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
    // Flat stitched mat: subtle reflected bands under the lines, no
    // moving glows. Front-facing occlusion stays in the separate net layer.
    for(let i=-3;i<=3;i++)shade(Math.max(-l,i*2-1),i*2,-w,w,'#03182508');
    shade(-.51,-.1,-w,w,'#072f2f17');
    shade(-.46,-.22,-w,w,'#06202924');
    // The near end of each sideline is visibly nearer: retain a thin
    // readable hairline on small phones and taper the thicker edge toward
    // the back. No edge changes world position.
    function ground(x,y,xx,yy,tint='#e5f2dd'){
      const a=project({x,y}),b=project({x:xx,y:yy});
      const dx=b.x-a.x,dy=b.y-a.y,norm=Math.hypot(dx,dy);
      const offset=(x)=>Math.max(.8,Math.abs(project({x,y:lineWidth}).x-width*.5))*.5/norm;
      const near=offset(x),far=offset(xx);
      ctx.fillStyle=tint;
      ctx.beginPath();
      ctx.moveTo(a.x+dy*near,a.y-dx*near);ctx.lineTo(b.x+dy*far,b.y-dx*far);
      ctx.lineTo(b.x-dy*far,b.y+dx*far);ctx.lineTo(a.x-dy*near,a.y+dx*near);
      ctx.closePath();ctx.fill();
    }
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
    ctx.fillStyle='#13273758';ctx.beginPath();ctx.moveTo(upper[0].x,upper[0].y);
    for (const point of [...upper.slice(1),net(w,.76),net(0,.76),net(-w,.76)]) ctx.lineTo(point.x,point.y);
    ctx.closePath();ctx.fill();
    // Mesh count is tied to projection size (never a one-pixel moiré).
    const spans=Math.min(42,Math.max(14,Math.round((upper[1].x-upper[0].x)/4)));
    const rows=Math.max(3,Math.round((net(0,.76).y-upper[1].y)/4));
    for(let stripe=-spans+1;stripe<spans;stripe++){
      const y=stripe*w/spans;
      line(net(y),net(y,.76),'#d3e9ed45',.55);
    }
    for(let i=1;i<=rows;i++) {
      const drop=.76*i/rows;
      const tint=i===rows?'#062537aa':'#cfecf549';
      line(net(-w,drop),net(0,drop),tint,.65);
      line(net(0,drop),net(w,drop),tint,.65);
    }
    for(const side of [-1,1]){
      const post=p({x:0,y:side*w}),top=net(side*w);
      const weight=Math.max(1.3,camera.unit*.064);
      // Dark underside and light tape at the true top of the mesh.
      line(top,upper[1],'#05172bbb',weight+1.15);
      line(top,upper[1],'#f5f8ea',weight);
      ellipse(post,4.2,1.8,'#0c3038');
      line(post,top,'#0e2635',weight+2);
      line(post,top,'#f4ca76',weight);
      line(post,p({x:0,y:side*w,h:.35}),palette.panel,weight+1.4);
      ellipse(top,2,1.15,'#ffe9b7');
    }
  }
  function paintShadow({player,placement,artPose,service,reach}) {
    const { x,y }=player.position;
    const {foot,width}=placement;
    const pose=artPose??service??reach;
    const sx=width/96;
    const rx=Math.max(3,camera.project({x,y:y+.34}).x-foot.x);
    const ry=Math.max(1.35,(camera.project({x:x-.14,y}).y-camera.project({x:x+.14,y}).y)/2);
    // The principal shadow stays on the floor, even on overhead jumps.
    ellipse(foot,rx+sx*3,ry,pose?.lift>3?'#06233242':'#0728346e');
    if(!pose)return;
    for(const dir of [-1,1]){
      const sole=soleAt(pose,dir);
      if(sole.y<69)continue;
      ellipse({x:foot.x+(sole.x-48)*sx,y:foot.y},Math.max(2,5.8*sx),ry*.44,'#071d2a99');
    }
  }
  function paintPlayer(detail) {
    const { player,placement:{ foot,x,y,width,height },image } = detail;
    if (image) {
      if(detail.artPose)paintService(ctx,detail,detail.artPose);
      else ctx.drawImage(image,x,y,width,height);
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
      // Keep an active striker opaque. Ghost only the covering partner,
      // and never move court coordinates to fake separation.
      const action=front.player.action;
      const inactive=!action || (action.phase==='swing-recovery' && action.progress>.56);
      if(!front.service && inactive)front.opacity=1-.48*overlap;
      // Place the rear tag just beyond the front silhouette, with a tether.
      const direction=back.foot.x<front.foot.x?-1:1;
      back.offset=direction*Math.max(0,size*.22+15-dx);
    }
  }
  function paintBadge({player,placement:{foot},offset=0}){
    const badge=names[player.side] + (last.players.length === 4 ? player.slot%2+1 : '');
    const span=badge.length===1?12:badge.length===2?23:28;
    const x=Math.max(span/2,Math.min(width-span/2,foot.x+offset));
    if(offset)line(foot,{x,y:foot.y+6},color[player.side],.8);
    const active=last.service?.slot===player.slot||player.action?.phase==='prepare'||
      (player.action?.phase==='contact'||player.action?.phase==='swing-recovery'&&player.action.progress<.45);
    ctx.fillStyle=active?color[player.side]:'#102e27e0';
    ctx.fillRect(x-span/2,foot.y+1,span,11);
    mark(badge,x,foot.y+7,active?'#132737':color[player.side],9);
  }
  function serviceZone(frame){
    const {contact}=frame.service;
    // Highlight the legal receiving box, not a future landing prediction.
    const sign=-Math.sign(contact.x),lane=-Math.sign(contact.y);
    const doubles=frame.players.length===4;
    const far=sign*(doubles?d:l),near=sign*n,edge=lane*(doubles?w:s);
    const p=(x,y)=>camera.project({x,y});
    const corners=[p(near,0),p(near,edge),p(far,edge),p(far,0)];
    ctx.beginPath();ctx.moveTo(corners[0].x,corners[0].y);
    for (let i=1;i<4;i++)ctx.lineTo(corners[i].x,corners[i].y);
    ctx.closePath();ctx.fillStyle='#f9e39b27';ctx.fill();
  }
  function paintLanding({position,progress,winner,result},ends,guides){
    // Use the ruling, not a line test: a short/long serve can be outside
    // its legal service box while still inside the physical playing surface.
    const end=camera.project(position),net=result==='net';
    if(!guides){
      // A completed flight has a physical shuttle even with no call graphic.
      ctx.save();
      paintShuttle(ctx,end,net?Math.PI/2:-.26,Math.min(1.1,camera.unit/24));
      ctx.restore();
      return;
    }
    const ink=result==='unreturned'?color[winner]:'#ffba87';
    const zone=Math.abs(position.x)<n?'网前':Math.abs(position.x)>4.5?'后场':'中场';
    const side=names[ends[0]===Math.sign(position.x)?0:1];
    const depth=position.x>0?'远端':'近端';
    const label=net?'下网':result==='unreturned'?side+' '+depth+zone+' · 界内':POINT_LABELS[result];
    const fade=Math.min(1,5*(1-progress));
    const r=5+Math.min(1,progress*3)*9;
    const flatten=net ? .92 : Math.min(.8,Math.max(.36,
      Math.abs(camera.project({x:position.x-.2,y:0}).y-camera.project({x:position.x+.2,y:0}).y)/(camera.unit*.4)));
    ctx.save();ctx.globalAlpha=fade;
    ctx.beginPath();ctx.ellipse(end.x,end.y,r,r*flatten,0,0,Math.PI*2);
    ctx.strokeStyle='#0b283be0';ctx.lineWidth=3.7;ctx.stroke();
    ctx.strokeStyle=ink;ctx.lineWidth=1.8;ctx.stroke();
    ellipse(end,4,2.8,'#102d36');ellipse(end,2.8,1.8,ink);
    // Put the call in the sideline gutter. A short leader terminates at
    // the true mark; the shuttle is never moved to fit a label.
    if(label){
      const dir=end.x<width/2?-1:1;
      const span=label.length>4?96:56;
      const x=dir<0?Math.max(5,end.x-span-40):Math.min(width-5-span,end.x+40);
      const y=Math.max(5,Math.min(height-56,end.y-31));
      const tip={x:Math.max(x+7,Math.min(x+span-7,end.x+dir*23)),y:y+17};
      line(end,tip,'#112334aa',2.8);line(end,tip,ink,1.25);
      ctx.fillStyle='#0b2238f5';ctx.fillRect(x,y,span,17);
      ctx.fillStyle=ink;ctx.fillRect(x,y+16,span,1);
      mark(label,x+span/2,y+8,ink,11);
    }
    paintShuttle(ctx,end,net?Math.PI/2:-.26,Math.min(1.1,camera.unit/24));
    ctx.restore();
  }
  function draw(frame) {
    if (disposed || !camera) return;
    if (frame.version !== WATCH_FRAME_VERSION) throw new RangeError('unsupported pixel view frame');
    last=frame;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.imageSmoothingEnabled=false;
    drawScenery(frame.players.length===4);
    const guides=canvas.dataset.assist?canvas.dataset.assist!=='off':assist;
    if (guides && frame.service?.progress<1) serviceZone(frame);
    const people=frame.players.map(source => {
      const track=source.footwork;
      const player=track?{...source,position:track.position,velocity:track.velocity}:source;
      const transform=personOnCourt(camera,player,frame.score.occupiedEnds);
      const cue=frame.service?.slot===player.slot?frame.service:null;
      const pose=cue?(cue.progress<.81||cue.progress>=1.205?'hit_1':'hit_2'):poseOf(player,frame.logicalMs);
      const frames=readyFrames(player);
      const sprite=frames[transform.view];
      const placement=placeCourtSprite(transform,ratio,assets.kits.framePx,assets.kits.footOrigin);
      const swing=sprite?.figure && swingRacket(camera,player,placement,sprite.anchors,null,transform.view,frame.logicalMs);
      const detail={ player,...transform,pose,sprite,swing,image:sprite?.image,placement,
        logicalMs:frame.logicalMs,landing:frame.landing };
      if(sprite?.figure){
        const dna=roster.get(player.athleteId);
        detail.skin=assets.kits.palette.skin[Number(dna.skin.slice(1))-1];
        detail.uniform=uniforms[player.side];
        if(cue)detail.service=servicePose(detail,camera,cue.progress,camera.project(cue.contact));
        else if(swing&&!player.action.key?.startsWith('serve-'))detail.reach=rallyPose(detail);
        detail.artPose=detail.service??detail.reach??stancePose(detail);
      }
      return detail;
    }).sort((a,b) => b.player.position.x-a.player.position.x || a.player.slot-b.player.slot);
    if (people.length===4)separatePartners(people);
    // A near-side silhouette can overlap a far-side winner at net height.
    // Let the true floor show through while the mark is held, never move it.
    if(guides && frame.landing){
      const point=camera.project(frame.landing.position);
      for (const detail of people){
        const {foot,width,height}=detail.placement;
        const dx=Math.abs(foot.x-point.x),dy=foot.y-point.y;
        const cover=Math.min(1,(width*.22+10-dx)/11,(dy+12)/10,(height*.72+10-dy)/12);
        if(cover>0)detail.opacity=Math.min(detail.opacity??1,1-.68*cover*Math.min(1,(1-frame.landing.progress)*5));
      }
    }
    for (const detail of people) paintShadow(detail);
    for (const detail of people.filter(row => row.player.position.x>0)) paintPlayer(detail);
    const {net}=scenery;
    if(net)ctx.drawImage(net.image,net.x,net.y,net.w,net.h);
    else paintNet();
    for (const detail of people.filter(row => row.player.position.x<=0)) paintPlayer(detail);
    if(guides){
      for (const detail of people) paintBadge(detail);
      if(!shuttleLayer)caption(frame);
    }
    if (frame.service?.progress<1) {
      const server=people.find(row=>row.player.slot===frame.service.slot);
      if(server?.service){
        ctx.save();
        const sign=(server.view==='rear'?1:-1)*(server.left?-1:1);
        const tilt=Math.max(0,(frame.service.progress-.42)/.58)*.82;
        paintShuttle(ctx,server.service.shuttle,Math.PI/2-sign*tilt,camera.unit/21);
        ctx.restore();
      }
    } else if (shuttleLayer) {
      shuttleLayer({ctx,camera,ratio,people,assist:guides});
    } else if (frame.shuttle) {
      paintFlight(ctx,camera,frame.shuttle,guides,frame.logicalMs-frame.stroke.contactAtMs,frame.stroke.key);
    }
    if(frame.landing) paintLanding(frame.landing,frame.score.occupiedEnds,guides);
    const ready=people.filter(row => row.image).length;
    if (canvas.dataset.sprites !== String(ready)) canvas.dataset.sprites=String(ready);
    if (trace) trace({ frame,people,uniforms });
  }
  return { draw,dispose() { disposed=true;last=null;scenery=null;observer.disconnect();cancelAnimationFrame(refresh);fixed.clear(); } };
}
