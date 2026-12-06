import { ATTRIBUTE_DICTIONARY } from '../../src/core/attributes.js';
import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { PATTERNS } from '../../src/watch/pixel-identity.js';
import { operationsAccount } from './operations-ui.js';
import { btn,html,labelWeek,opt,portrait } from './views.js';

const crests=[['wave','海浪'],['eagle','苍鹰'],['tiger','猛虎'],['wolf','狼群'],['phoenix','凤凰'],['dragon','巨龙'],['thunder','雷霆'],['crown','王冠']];
const tactics=[['balanced','均衡应变'],['placement','拉吊突击'],['counter','防守反击']];
const safeCurrency=value=>new Intl.NumberFormat('zh-CN').format(value);

export function openingView(trial) {
  const { program,development }=trial.state;
  const founder=development.career.entities.athletes.find(row=>row.id===development.career.opening.athleteId);
  const friend=program.friend;
  if (program.phase==='intro') {
    const condition=development.development.athletes.find(row=>row.athleteId===founder.id).condition;
    return '<section class="card stack"><p class="eyebrow">完整新手教学 · 首次训练</p><h1>和好友开始训练</h1>'+
      '<div class="dialogue">'+portrait(friend.id)+'<div><strong>'+html(friend.name)+'</strong>'+
      '<p>「你来啦！先热热身，再陪我打两球。赢了就一起筹备俱乐部。」</p></div></div>'+
      '<p class="muted">体能 '+Math.round(condition.energy)+'</p>'+
      btn('athlete','查看你的能力','soft','data-id="'+html(founder.id)+'"')+
      '<form id="m7-training" class="stack"><label>第一次练什么<select name="kind">'+
      opt([['control','控球 · 标准'],['footwork','步法 · 轻量'],['serve','发球 · 标准']],'control')+
      '</select></label><button type="submit" class="primary">确认并完成首次训练</button></form></section>';
  }
  if (program.phase==='training') {
    return '<section class="card stack"><h1>继续首次训练周</h1><p>已确认训练安排。继续到本周真实结算。</p>'+
      btn('world-week','继续训练周','primary')+'</section>';
  }
  if (program.phase==='challenge') {
    const changes=Object.entries(program.training.changes).filter(([,change])=>change.delta!==0)
      .map(([key,change])=>ATTRIBUTE_DICTIONARY[key].name+' '+(change.delta>0?'+':'')+change.delta).join(' · ');
    return '<section class="card stack"><h1>'+html(friend.name)+'的教学挑战</h1>'+
      '<div class="dialogue">'+portrait(friend.id)+'<div><strong>'+html(friend.name)+'</strong>'+
      '<p>「我在后场等你。试试发个短球，看看落点！」</p></div></div>'+
      (changes?'<p>训练提升 <strong>'+html(changes)+'</strong></p>':'')+
      '<form id="m7-practice" class="stack">'+
      '<label>练习战术<select name="template">'+opt(tactics,'balanced')+'</select></label>'+
      '<div class="buttons"><button type="submit" name="watch" class="primary">'+(program.rallies.length?'继续挑战':'开始挑战')+'</button>'+
      '<button type="submit" name="simulate" class="soft">模拟挑战</button></div></form></section>';
  }
  return '<section class="card stack"><p class="eyebrow">'+(friend?'完整新手教学 · 建队':'直接建立俱乐部')+'</p><h1>成立你的俱乐部</h1>'+
    (friend?'<div class="dialogue">'+portrait(friend.id)+'<div><strong>'+html(friend.name)+'</strong>'+
      '<p>「打得漂亮！现在给我们的俱乐部取个名字，挑一套队服吧。」</p></div></div>':'')+
    '<form id="m7-found" class="stack"><label>俱乐部名称<input name="name" maxlength="28" required autocomplete="off"></label>'+
    '<div class="found-preview" aria-label="创始球员球衣及徽章预览"><span data-found-player></span><span data-found-crest></span></div>'+
    '<input type="hidden" name="crest" value="crest.wave">'+
    '<div class="crest-picker" role="group" aria-label="徽章图案">'+crests.map(([id,name])=>
      '<button type="button" data-crest-choice aria-pressed="'+(id==='wave')+'" value="crest.'+id+'">'+html(name)+'</button>').join('')+'</div>'+
    '<label>球衣纹样<select name="pattern">'+opt(PATTERNS.map((id,i)=>[id,['经典','斜纹','条纹','拼色'][i]]),PATTERNS[0])+'</select></label>'+
    '<div class="form-row"><label>主色<input type="color" name="primary" value="#286652"></label>'+
    '<label>副色<input type="color" name="secondary" value="#f1d680"></label></div>'+
    '<button type="submit" class="primary">确认建队</button></form></section>';
}

export function clubView(trial) {
  const { program,development }=trial.state;
  const { career }=development;
  const club=career.entities.clubs.find(row=>row.id===program.clubId);
  const account=program.finance;
  const movements=account.entries;
  const types={capital:'启动资金',training:'训练费',wages:'薪资',recruitment:'初签费',sponsor:'基础赞助','event-travel':'赛事出行'};
  const contracts=career.entities.contracts.filter(row=>row.clubId===club.id);
  return '<section class="card stack"><p class="eyebrow">俱乐部</p><h1>'+html(club.name)+'</h1>'+
    (program.operations?'':'<p>俱乐部资金 <strong>'+safeCurrency(account.balanceMinor)+'</strong> '+html(M7_ECONOMY.currency)+'</p>')+
    operationsAccount(trial)+
    '<details><summary>资金账簿</summary><ul class="fact">'+movements.slice(-18).reverse().map(row=>
    '<li>'+html(labelWeek(row.at.absoluteWeek))+' · '+html(types[row.reason]??row.reason)+' · '+
    (row.amountMinor>0?'+':'')+safeCurrency(row.amountMinor)+'</li>').join('')+'</ul></details>'+
    '<details><summary>已生效合同</summary>'+(contracts.length?'<ul>'+contracts.map(row=>'<li>'+
    html(career.entities.athletes.find(person=>person.id===row.athleteId)?.name)+' · '+html(labelWeek(row.endsAtWeek))+'</li>').join('')+'</ul>':
    '<p>当前由创始人管理，还没有新秀签约。</p>')+'</details>'+
    btn('nav','球员招募','soft','data-tab="recruitment"')+'</section>';
}
