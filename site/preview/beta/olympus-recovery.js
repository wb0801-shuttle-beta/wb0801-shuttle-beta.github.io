// Recovery is requested explicitly. Nothing is hydrated on a normal load;
// the inspector opens one sealed head at a time, never switches a profile
// and never calls the writer registrar or rewinds the original branch.
import {openTrial,restoreTrial,trialReference} from '../../src/athletics-preview/session.js';
export async function restoreOlympusCopy(source,options){
  if(!source.session.readOnly||!options.lightweight)throw Error('需要先核验存档。');
  const slot='oly-safe-'+crypto.randomUUID().replaceAll('-','')+'-'+source.descriptor.tokens.careerToken;
  return restoreTrial(await source.download(),{...options,recovery:undefined,slot});
}
function download(text,name){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([text],{type:'application/octet-stream'}));
  link.download=name+'.sdc';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
function append(parent,tag,label){
  const element=document.createElement(tag);
  element.textContent=label;
  parent.append(element);
  return element;
}
function action(parent,label,callback){
  const b=append(parent,'button',label);
  b.type='button';
  b.onclick=event=>{event.stopPropagation();void callback();};
  return b;
}
export function mountOlympusRecovery(main,options,slot,failed=false){
  if(!options?.lightweight||!options.storage)return;
  try{slot??=options.storage.getItem('sd:m54:active-slot');}catch{return;}
  if(!slot?.startsWith('oly-'))return;
  const panel=document.createElement('section');
  panel.className='card stack';
  panel.dataset.olyRecovery='';
  append(panel,'h2',failed?'先保护现有进度':'安全恢复');
  append(panel,'p','核对本机已确认的进度。只在你选定后另开副本，原存档保留。');
  const hint=append(panel,'p','');
  hint.setAttribute('role','status');
  const results=append(panel,'div','');
  results.className='stack';
  let busy=false;
  async function run(fn){
    if(busy)return;
    busy=true;
    for(const b of panel.querySelectorAll('button'))b.disabled=true;
    try{await fn();}
    catch{hint.textContent='操作没有完成。原档未覆盖，请保留已导出的备份，刷新后重新核验。';}
    finally{
      busy=false;
      for(const b of panel.querySelectorAll('button'))b.disabled=false;
    }
  }
  function read(kind){
    const ref=trialReference(slot,options.storage);
    return openTrial(ref.descriptor,{...options,slot,recovery:kind});
  }
  async function select(kind,id,callback){
    hint.textContent='正在重新核实…';
    const current=await read(kind);
    try{
      if(current.session.id!==id){hint.textContent='另一页已有新进度，请重新核验。';return;}
      await callback(current);
    }finally{current.close();}
  }
  action(panel,'核验可恢复进度',()=>run(async()=>{
    results.replaceChildren();
    let valid=0,hasOriginal=false;
    for(const [kind,label] of [['current','当前确认进度'],['mirror','最后写入的独立镜像'],['previous','上一次确认进度']]){
      if(kind==='mirror'&&valid)continue;
      hint.textContent='正在核验：'+label+'…';
      let source;
      try{source=await read(kind);}
      catch(e){
        if(e.message!=='no recovery head'||kind==='current')append(results,'p',label+'未通过校验，未回退、未覆盖。');
        continue;
      }
      const {id,sequence}=source.session,week=source.state.clock.absoluteWeek;
      const row=append(results,'section','');
      append(row,'h3',label+' · 第 '+week+' 周 · '+sequence+' 笔');
      if(kind==='previous')append(row,'p','较早的恢复点，不包含之后的新操作。');
      if(kind==='mirror')append(row,'p','主记录异常。此镜像与该次保存同时写入，已独立核验。');
      const on=fn=>()=>run(()=>select(kind,id,fn));
      action(row,'导出这份进度',on(async game=>{
        download(await game.download(),'Olympus-W'+week+'-'+sequence);
        hint.textContent='已生成备份。请确认文件保存在设备上。';
      }));
      if(source.hasOriginal&&!hasOriginal){
        hasOriginal=true;
        action(row,'另存迁移前原档（旧格式）',on(async game=>{
          download(await game.original(),'Olympus-before-migration');
          hint.textContent='这是迁移前的原档，不含迁移后的新进度。';
        }));
      }
      action(row,'从第 '+week+' 周第 '+sequence+' 笔另开副本',on(async game=>{
        const copy=await restoreOlympusCopy(game,options);
        copy.close();
        location.reload();
      }));
      valid++;
      source.close();
      source=undefined;
    }
    hint.textContent=valid?'请选择核验通过的进度。':'没有可核验的本机副本。请保留原档，在独立环境导入此前导出的完整备份。';
  }));
  if(failed)main.prepend(panel);else main.append(panel);
}
