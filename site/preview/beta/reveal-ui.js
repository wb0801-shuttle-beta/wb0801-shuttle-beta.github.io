import { html,portrait } from './ui-parts.js';

const wait = {R:190,SR:240,SSR:750,UR:425};
const validIndex=(index,batch)=>Number.isInteger(index)&&index>=0&&index<batch.slots.length;

export function mountRecruitReveal(root,{batch,candidates,decorate,finish}) {
  const cards=new Map(candidates.map(card=>[card.id,card]));
  const key='shuttle:beta:reveal:'+batch.id;
  let resumed;
  try { resumed=JSON.parse(sessionStorage.getItem(key)??'null'); } catch { /* Replaying confirmed cards is safe. */ }
  const shown=new Set(Array.isArray(resumed?.shown)?resumed.shown.filter(index=>validIndex(index,batch)):[]);
  let onlyUR=resumed?.onlyUR===true;
  let timer,disposed=false;
  const grid=root.querySelector('.reveal-grid');
  const cells=[...grid.querySelectorAll('[data-reveal-cell]')];
  const stage=root.querySelector('#ur-stage');
  const dialog=root.querySelector('dialog');
  const skip=root.querySelector('[data-reveal-skip]');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const save=()=>{try{sessionStorage.setItem(key,JSON.stringify({shown:[...shown],onlyUR}));}catch{/* Cosmetic only. */}};
  const schedule=(run,milliseconds)=>{clearTimeout(timer);timer=setTimeout(()=>{if(!disposed)run();},milliseconds);};
  const face=({id,rarity},featured=false)=>{const card=cards.get(id);return (card?(featured?'<span data-recruit-sprite="'+html(id)+'"></span>':portrait(id))+'<b>'+html(card.athlete.name)+'</b>':'<b>已处理</b>')+
    '<span class="rarity rarity-'+rarity+'">'+rarity+'</span>';};
  function show(index,animate=false){
    const cell=cells[index];
    if(cell.dataset.shown)return;
    shown.add(index);cell.dataset.shown='true';
    cell.className='reveal-cell turned'+(animate?' flip-now':'');
    cell.innerHTML=face(batch.slots[index]);decorate(cell);
    cell.addEventListener('animationend',()=>cell.classList.remove('flip-now'),{once:true});
    root.querySelector('[data-reveal-progress]').textContent=shown.size+' / '+batch.slots.length;
  }
  function done(){
    clearTimeout(timer);skip.hidden=true;
    const retry=root.querySelector('[data-reveal-finish]');
    retry.hidden=false;retry.onclick=()=>finish();
    finish();
  }
  function next(){
    const index=batch.slots.findIndex(({rarity},n)=>!shown.has(n)&&(!onlyUR||rarity==='UR'));
    if(index===-1){done();return;}
    const slot=batch.slots[index], rarity=slot.rarity;
    skip.hidden=onlyUR;
    if(rarity==='UR'){
      cells[index].classList.add('ur-cue');
      schedule(()=>{
        cells[index].classList.remove('ur-cue');
        grid.hidden=true;skip.hidden=true;stage.hidden=false;
        stage.innerHTML='<div class="reveal-rays" aria-hidden="true"></div><div class="ur-person">'+face(slot,true)+'</div>'+
          '<button type="button" class="primary" data-ur-continue disabled>继续</button>';
        decorate(stage);
        const confirm=stage.querySelector('[data-ur-continue]');
        confirm.onclick=()=>{
          stage.hidden=true;stage.replaceChildren();grid.hidden=false;show(index);save();schedule(next,170);
        };
        schedule(()=>{confirm.disabled=false;confirm.focus({preventScroll:true});},1500);
      },reduced?120:wait.UR);
    }else if(rarity==='SSR'){
      cells[index].classList.add('ssr-cue');
      schedule(()=>{show(index,true);save();schedule(next,reduced?130:wait.SSR-390);},reduced?120:390);
    }else{
      show(index,true);save();schedule(next,reduced?85:wait[rarity]);
    }
  }
  skip.onclick=()=>{
    clearTimeout(timer);
    for(const cell of cells)cell.classList.remove('ssr-cue','ur-cue');
    const unseen=batch.slots.filter(({rarity},index)=>rarity==='UR'&&!shown.has(index)).length;
    if(!unseen||batch.slots.length===1){done();return;}
    dialog.querySelector('p').textContent='还有 '+unseen+' 张 UR 尚未公布。';dialog.showModal();
  };
  dialog.addEventListener('cancel',event=>event.preventDefault());
  dialog.querySelector('[data-watch-ur]').onclick=()=>{onlyUR=true;save();dialog.close();next();};
  dialog.querySelector('[data-skip-ur]').onclick=()=>{dialog.close();done();};
  for(const index of shown)show(index);
  schedule(next,190);
  return {dispose(){disposed=true;clearTimeout(timer);}};
}
