// A short drill illustration, not a point replay. Only settled active sessions
// are marked by trainingMoment. There is no audio, score, clock or input here.
// Request only ART-K1 poses for visible players; the catalog cache is shared
// with the live court. No additional atlas, player model or storage namespace.
const observers=new WeakMap();
const running=['footwork','stamina','explosiveness'];
const mental=['shotAwareness','adaptability','composure'];
const footwork=[['idle',0],['move_1',-6],['move_2',-13],['move_3',-10],['move_1',-3],
  ['move_2',4],['move_3',11],['move_1',14],['move_2',8],['move_3',2],['idle',0]];
const swing=[['idle',0],['move_1',4],['move_2',6],['hit_1',5],['hit_1',3],['hit_2',1],
  ['hit_2',1],['move_2',2],['move_3',3],['idle',0]];
const decide=[['idle',0],['move_1',-3],['move_2',-5],['move_2',-5],['move_3',-2],['idle',0]];
const still=()=>document.hidden || navigator.connection?.saveData ||
  matchMedia('(prefers-reduced-motion: reduce)').matches;

async function draw(mark,frame) {
  const focus=mark.dataset.focus;
  const sequence=running.includes(focus)?footwork:mental.includes(focus)?decide:swing;
  const {left,pose}=frame(mark.dataset.drill);
  const frames=new Map();
  for (const [name] of (still()?[sequence[0]]:sequence)) if (!frames.has(name)) frames.set(name,pose(name));
  const bitmaps=new Map(await Promise.all([...frames].map(async ([key,image])=>[key,await image])));
  if (!mark.isConnected||!bitmaps.get('idle')) return;
  const canvas=document.createElement('canvas');
  canvas.width=96;canvas.height=80;
  const ctx=canvas.getContext('2d');
  if (!ctx) return;
  const sign=left?-1:1;
  function paint(step) {
    const [name,offset]=sequence[step],x=offset*sign;
    ctx.clearRect(0,0,96,80);
    ctx.fillStyle='#18444f77';
    ctx.fillRect(32+x,69,32,4);
    ctx.fillRect(37+x,73,22,1);
    ctx.drawImage(bitmaps.get(name)??bitmaps.get('idle'),x,0);
    // At contact the cork coincides with front hit_2's (10,33) racket anchor.
    if (sequence===swing && step>=2 && step<=7) {
      const [cx,y]=[[32,0],[23,7],[15,17],[11,33],[7,44],[1,53]][step-2];
      ctx.fillStyle='#22394b';ctx.fillRect((left?96-cx:cx)-3,y-3,6,6);
      ctx.fillStyle='#fffdda';ctx.fillRect((left?96-cx:cx)-2,y-2,4,4);
      ctx.fillStyle='#fbc262';ctx.fillRect((left?96-cx:cx)-1,y+1,2,2);
    }
  }
  paint(0);
  mark.replaceChildren(canvas);
  if (still() || frames.size===1) return;
  // Finite 11 fps pixel flipbook, one pass even after scrolling back.
  let frameNo=0;
  function next() {
    if (!canvas.isConnected) return;
    if (still() || !canvas.getClientRects().length) {paint(0); return;}
    paint(++frameNo);
    if (frameNo<sequence.length-1) setTimeout(next,92);
  }
  setTimeout(next,92);
}
export function mountDrills(root,frame) {
  observers.get(root)?.disconnect();
  observers.delete(root);
  const stages=root.querySelectorAll('[data-drill]');
  if (!stages.length) return;
  const animate=mark=>void draw(mark,frame).catch(()=>{}); // keep inline icon on unavailable art
  if (typeof IntersectionObserver!=='function') {
    for (const mark of stages) if (mark.getClientRects().length) animate(mark);
    return;
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries) if (entry.isIntersecting && entry.intersectionRatio>=.5) {
      observer.unobserve(entry.target);
      animate(entry.target);
    }
  },{threshold:.5,rootMargin:'0px 0px -52px 0px'});
  observers.set(root,observer);
  for (const mark of stages) observer.observe(mark);
}
