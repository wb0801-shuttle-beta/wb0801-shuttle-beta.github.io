import { patternNames } from '../../src/watch/pixel-atelier.js';
import { PATTERNS } from '../../src/watch/pixel-identity.js';
import { successorDate } from './legacy-ui.js';
import { successionOpportunity } from '../../src/athletics-preview/legacy.js';
import { operationsAccount } from './operations-ui.js';
import { managementForecast,FACILITIES,COACH_ROLES } from '../../src/athletics-preview/management.js';
import { managementView } from './management-ui.js';
import { btn,html,labelWeek,portrait,fixtureName } from './views.js';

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
    '<h2 class="field-heading">球衣</h2><input type="hidden" name="pattern" value="'+PATTERNS[0]+'"><div class="atelier-shirts" role="group" aria-label="球衣纹样">'+PATTERNS.map((id,i)=>
      '<button type="button" class="soft" data-pattern-choice value="'+id+'"><span aria-hidden="true"></span>'+patternNames[i]+'</button>').join('')+'</div>'+
    '<div class="atelier-pairs" role="group" aria-label="配色灵感">'+
      [['晨光','#295685','#85dfdf'],['炽日','#c3424b','#ffcf63'],['青松','#286652','#f1d680'],['极夜','#433c79','#db9cfa']].map(([name,main,accent])=>
        '<button type="button" class="soft" data-kit-pair="'+main+'" data-accent="'+accent+'">'+
        '<i style="--cloth:'+main+';--accent:'+accent+'" aria-hidden="true"></i>'+name+'</button>').join('')+'</div>'+
    '<div class="form-row"><label>主色<input type="color" name="primary" value="#295685"></label>'+
    '<label>副色<input type="color" name="secondary" value="#85dfdf"></label></div>'+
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

export function practiceView(founder,friend,spectatorAssist=true) {
  return `<section class="story-stage"><div class="story-controls stack"><h1>好友挑战</h1><div class="story-score" aria-label="剧情比分">
    <small>剧情练习赛</small>${[founder,friend].map((p,i)=>`<div class="story-score-row" data-story-side="${i}">
      <b>${i?'B':'A'}<i aria-label="发球方" hidden></i></b>${portrait(p.id)}<strong>${html(p.name)}</strong><output>0</output></div>`).join('')}</div>
    <p id="practice-caption" ${spectatorAssist?'':'hidden'}>双方就位</p><div class="buttons">${btn('practice-pause','暂停','soft')}${btn('practice-skip','直接看结果','quiet')}</div>
    <div id="practice-finish" class="stack" hidden><div class="dialogue">${portrait(friend.id)}<p><b>${html(friend.name)}</b>「走吧，一起组队！」</p></div>${btn('practice-finish','一起建立俱乐部','primary')}</div></div><canvas class="court" id="court" aria-label="好友挑战球场" data-assist="${spectatorAssist?'on':'off'}"></canvas><label><input type="checkbox" data-action="spectator-assist" ${spectatorAssist?'checked':''}> 赛场辅助提示</label></section>`;
}

// Only attach an item name when a booking points to that exact source.
// The same club can have multiple sponsors and pairs over its career.
function accountLabel(state,entry) {
  const {program,development:{career}}=state;
  const {reason,reference}=entry;
  const {management,sponsor}=program.operations??{};
  const player=id=>id&&career.entities.athletes.find(person=>person.id===id)?.name;
  if (reason==='recruitment') return player(program.signatures?.find(row=>row.ledgerId===entry.id)?.athleteId);
  if (!reference) return '';
  switch (reason) {
    case 'facility': return FACILITIES[reference]?.label;
    case 'coach-hire': return COACH_ROLES[reference]?.name??player(reference);
    case 'sponsor': return sponsor?.accepted===reference?sponsor.name:'';
    case 'event-travel': case 'team-prize': {
      const event=state.teamEditions?.find(row=>row.id===reference)??
        state.registration?.editions?.find(row=>row.id===reference);
      return event?.venue?.name && event.name ? fixtureName(event) : event?.name;
    }
    case 'contract-renewal': case 'contract-compensation': case 'endorsement': {
      const contract=career.entities.contracts.find(row=>row.id===reference);
      if (contract) return player(contract.athleteId);
      const deal=management?.deals.find(row=>row.id===reference);
      return deal?.members.map(player).filter(Boolean).join(' / ');
    }
    case 'licensed-product': case 'merchandise':
      return management?.products.find(row=>row.id===reference)?.name;
    default: return '';
  }
}

export function bookingPage(state,page=0) {
  const {entries,currency}=state.program.finance;
  if (!entries.length) return '<p class="muted">暂无入账记录。</p>';
  const types={capital:'启动资金',training:'训练费',wages:'球员薪资',recruitment:'初签费',sponsor:'俱乐部赞助','event-travel':'赛事出行',
    'coach-wages':'教练薪资','facility-maintenance':'维护费','coach-hire':'教练聘用',facility:'设施升级','contract-renewal':'续约费',
    'contract-compensation':'解约金',endorsement:'代言','licensed-product':'周边授权',merchandise:'周边分成','team-prize':'团体赛奖金','crisis-aid':'天使投资救助'};
  // Keep the latest settlement together; older windows share its exact cut.
  // Only resolve the labels and render the rows for the selected window.
  const size=18;
  let cut=Math.max(0,entries.length-size);
  while (cut>0 && entries[cut-1].at.absoluteWeek===entries.at(-1).at.absoluteWeek) cut--;
  const last=Math.ceil(cut/size);
  const index=Number.isSafeInteger(page)?Math.min(last,Math.max(0,page)):0;
  const start=Math.max(0,cut-index*size);
  const end=index?cut-(index-1)*size:entries.length;
  const recent=entries.slice(start,end).reverse();
  const rows=recent.map((row,index)=>{
    const context=accountLabel(state,row);
    const week=row.at.absoluteWeek;
    const date=week!==recent[index-1]?.at.absoluteWeek?`<li class="booking-date">${html(labelWeek(week))}</li>`:'';
    const amount=row.amountMinor;
    return `${date}<li class="booking-row"><div>${html(types[row.reason]??row.reason)}
      ${context?`<small>${html(context)}</small>`:''}</div>
      <b class="${amount>0?'cash-in':amount<0?'cash-out':''}">${amount>0?'+':''}${safeCurrency(amount)}</b></li>`;
  }).join('');
  const turn=(n,label)=>btn('ledger-page',label,'soft','data-page="'+n+'"');
  return `<p class="book-count" tabindex="-1">${last?`第 ${index+1} / ${last+1} 页 · `:''}共 ${entries.length} 笔 · 单位 ${html(currency)}</p>
    <ul class="booking-list">${rows}</ul>
    ${last?`<div class="booking-turn">
      ${index>1?turn(0,'最新'):''}${index?turn(index-1,'较新'):''}
      ${index<last?turn(index+1,'更早'):''}${index+1<last?turn(last,'最早'):''}</div>`:''}`;
}

export function clubView(trial) {
  const { program,development }=trial.state;
  const { career }=development;
  const club=career.entities.clubs.find(row=>row.id===program.clubId);
  const ended=program.operations?.management?.crisis.ended;
  const succession=ended?null:successionOpportunity(trial.state);
  const lineage=succession?.predecessor.status==='retired'?'<section class="card stack"><h2>俱乐部传承</h2>'+
    (succession.reason?'<p>'+html({'legacy-under-age':'下一代在'+successorDate(succession)+'满 16 岁。可先招募新秀。',
      'legacy-court-or-week-locked':'下周训练开始前可安排签约。',
      'legacy-signing-cash':'签约及首周薪资共需 '+safeCurrency(succession.fee+succession.salary)+' TST。'}[succession.reason])+'</p>':
      '<p>初签费 '+safeCurrency(succession.fee)+' TST · 周薪 '+safeCurrency(succession.salary)+' TST</p>'+
      btn('successor-create','创建传承球员','primary'))+'</section>':'';
  const account=program.finance;
  const ledger=`<div data-books>${bookingPage(trial.state)}</div>`;
  const forecast=managementForecast(trial.state);
  const contracts=career.entities.contracts.filter(row=>row.clubId===club.id);
  return `<section class="card club-office">
    <header class="office-name"><span data-celebration-crest aria-hidden="true">${html(Array.from(club.name)[0])}</span>
      <h1>${html(club.name)}</h1>${ended?'<b>已封存</b>':''}</header>
    <div class="office-cash">
      ${program.operations?'':`<p>俱乐部资金 <strong>${safeCurrency(account.balanceMinor)}</strong> ${html(account.currency)}</p>`}
      ${operationsAccount(trial,forecast,ledger)}
      ${program.operations?'':`<details class="club-ledger"><summary>资金账簿</summary>${ledger}</details>`}
    </div>
    <div class="office-plans">
      ${managementView(trial,forecast)}
      <details data-contracts="history"><summary>历史及现有合同</summary>
        ${contracts.length?'<ul class="fact">'+contracts.map(row=>'<li>'+
          html(career.entities.athletes.find(person=>person.id===row.athleteId)?.name)+' · '+html(labelWeek(row.endsAtWeek))+'</li>').join('')+'</ul>':
          '<p>当前由创始人管理，还没有新秀签约。</p>'}</details>
      ${ended?'':btn('nav','球员招募','soft','data-tab="recruitment"')}
    </div></section>${lineage}`;
}
