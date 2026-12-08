import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { PATTERNS } from '../../src/watch/pixel-identity.js';
import { successionOpportunity } from '../../src/athletics-preview/legacy.js';
import { operationsAccount } from './operations-ui.js';
import { managementForecast } from '../../src/athletics-preview/management.js';
import { managementView } from './management-ui.js';
import { btn,html,labelWeek,portrait } from './views.js';

const crests=[['wave','海浪'],['eagle','苍鹰'],['tiger','猛虎'],['wolf','狼群'],['phoenix','凤凰'],['dragon','巨龙'],['thunder','雷霆'],['crown','王冠']];
const safeCurrency=value=>new Intl.NumberFormat('zh-CN').format(value);

export function defaultClubName(trial) {
  const {career}=trial.state.development;
  const founder=career.entities.athletes.find(row=>row.id===career.opening.athleteId);
  const name=[...(founder?.name.trim()||'飞羽')].slice(0,10).join('');
  return `${name}羽球俱乐部`;
}

export function openingView(trial) {
  const {program}=trial.state;
  const friend=program.friend;
  const suggestion=html(defaultClubName(trial));
  return '<section class="card stack founding"><h1>成立你的俱乐部</h1>'+
    (friend?'<div class="dialogue">'+portrait(friend.id)+'<div><strong>'+html(friend.name)+'</strong>'+
      '<p>「打得漂亮！现在给我们的俱乐部取个名字，挑一套队服吧。」</p></div></div>':'')+
    '<form id="m7-found" class="stack"><div class="found-preview" aria-label="创始球员球衣及徽章预览"><span data-found-player></span><div><span data-found-crest></span><b data-found-name>'+suggestion+'</b></div></div>'+
    '<label><span class="field-heading">俱乐部名称</span><input name="name" maxlength="28" value="'+suggestion+'" placeholder="'+suggestion+'" autocomplete="off"></label>'+
    '<input type="hidden" name="crest" value="crest.wave">'+
    '<h2 class="field-heading">徽章</h2><div class="crest-picker" role="group" aria-label="徽章图案">'+crests.map(([id,name])=>
      '<button type="button" data-crest-choice aria-pressed="'+(id==='wave')+'" value="crest.'+id+'">'+html(name)+'</button>').join('')+'</div>'+
    '<h2 class="field-heading">球衣</h2><input type="hidden" name="pattern" value="'+PATTERNS[0]+'"><div class="buttons" aria-label="球衣纹样">'+PATTERNS.map((id,i)=>
      '<button type="button" class="soft" data-pattern-choice value="'+id+'">'+['经典','撞色','斜纹','拼色'][i]+'</button>').join('')+'</div>'+
    '<div class="form-row"><label>主色<input type="color" name="primary" value="#286652"></label>'+
    '<label>副色<input type="color" name="secondary" value="#f1d680"></label></div>'+
    '<button type="submit" class="primary">确认建队</button></form></section>';
}

export function clubWelcome(trial) {
  const {program,development:{career}}=trial.state;
  const club=career.entities.clubs.find(row=>row.id===program.clubId);
  const capital=program.finance.entries.find(row=>row.reason==='capital');
  const tickets=program.recruitment.grant;
  const guided=program.mode==='guided';
  return `<section class="founding-welcome club-unlock"><div class="club-unlock-title">
    <span class="club-unlock-kicker">俱乐部成立</span><div class="club-unlock-crest" data-celebration-crest aria-hidden="true"></div>
    <h1>${html(club.name)}</h1></div>
    <dl class="club-unlock-awards" aria-label="已到账奖励">
      ${capital ? `<div><dt>启动资金</dt><dd>+${safeCurrency(capital.amountMinor)} <small>${html(program.finance.currency)}</small></dd></div>` : ''}
      ${tickets ? `<div><dt>招募券</dt><dd>+${tickets.quantity} <small>张</small></dd></div>` : ''}</dl>
    <div class="club-unlock-actions">${btn('nav',guided?'前往新秀招募':'进入俱乐部','primary','data-tab="home"')}
    ${guided?'':btn('nav','去招募新秀','club-unlock-side','data-tab="recruitment"')}</div></section>`;
}

export function practiceView(founder,friend) {
  return `<section class="story-stage"><div class="story-controls stack"><h1>好友挑战</h1><div class="story-score" aria-label="剧情比分">
    <small>剧情练习赛</small>${[founder,friend].map((p,i)=>`<div class="story-score-row" data-story-side="${i}">
      <i aria-label="发球方" hidden></i>${portrait(p.id)}<strong>${html(p.name)}</strong><output>0</output></div>`).join('')}</div>
    <p id="practice-caption">双方就位</p><div class="buttons">${btn('practice-pause','暂停','soft')}${btn('practice-skip','直接看结果','quiet')}</div>
    <div id="practice-finish" class="stack" hidden><div class="dialogue">${portrait(friend.id)}<p><b>${html(friend.name)}</b>「走吧，一起组队！」</p></div>${btn('practice-finish','一起建立俱乐部','primary')}</div></div><canvas class="court" id="court" aria-label="好友挑战球场"></canvas></section>`;
}

export function clubView(trial) {
  const { program,development }=trial.state;
  const { career }=development;
  const club=career.entities.clubs.find(row=>row.id===program.clubId);
  const succession=successionOpportunity(trial.state);
  const lineage=succession?.predecessor.status==='retired'?'<section class="card stack"><h2>俱乐部传承</h2>'+
    (succession.reason?'<p>'+html({'legacy-under-age':'下一代年满 16 岁后可入队。',
      'legacy-court-or-week-locked':'下周训练开始前可安排签约。',
      'legacy-signing-cash':'俱乐部资金暂不足。'}[succession.reason])+'</p>':
      btn('successor-create','创建传承球员','primary'))+'</section>':'';
  const account=program.finance;
  const movements=account.entries;
  const types={capital:'启动资金',training:'训练费',wages:'球员薪资',recruitment:'初签费',sponsor:'俱乐部赞助','event-travel':'赛事出行',
    'coach-wages':'教练薪资','facility-maintenance':'维护费','coach-hire':'教练聘用',facility:'设施升级','contract-renewal':'续约费',
    'contract-compensation':'解约金',endorsement:'代言','licensed-product':'周边授权',merchandise:'周边分成','team-prize':'团体赛奖金','crisis-aid':'天使投资救助'};
  const contracts=career.entities.contracts.filter(row=>row.clubId===club.id);
  return '<section class="card stack"><p class="eyebrow">俱乐部</p><h1>'+html(club.name)+'</h1>'+
    (program.operations?'':'<p>俱乐部资金 <strong>'+safeCurrency(account.balanceMinor)+'</strong> '+html(M7_ECONOMY.currency)+'</p>')+
    operationsAccount(trial,managementForecast(trial.state))+
    managementView(trial)+
    '<details><summary>资金账簿</summary><ul class="fact">'+movements.slice(-18).reverse().map(row=>
    '<li>'+html(labelWeek(row.at.absoluteWeek))+' · '+html(types[row.reason]??row.reason)+' · '+
    (row.amountMinor>0?'+':'')+safeCurrency(row.amountMinor)+'</li>').join('')+'</ul></details>'+
    '<details><summary>历史及现有合同</summary>'+(contracts.length?'<ul>'+contracts.map(row=>'<li>'+
    html(career.entities.athletes.find(person=>person.id===row.athleteId)?.name)+' · '+html(labelWeek(row.endsAtWeek))+'</li>').join('')+'</ul>':
    '<p>当前由创始人管理，还没有新秀签约。</p>')+'</details>'+
    btn('nav','球员招募','soft','data-tab="recruitment"')+'</section>'+lineage;
}
