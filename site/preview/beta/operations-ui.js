import { athleteFitsCategory,MAX_ROSTER_PER_CATEGORY,pairFitsCategory,readClubRoster } from '../../src/core/roster.js';
import { availableCash,lockedClubAthletes,pairEvidence,OPERATIONS_RATES } from '../../src/athletics-preview/operations.js';
import { managedIds,trainingRows } from '../../src/athletics-preview/career-view.js';
import { managementOutlook } from '../../src/athletics-preview/management.js';
import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { btn,fixtureName,html,labelWeek,labels,portrait } from './views.js';
import { isPairCategory } from '../../src/core/identity.js';
import { choiceList,closePicker,playerInformation } from './player-ui.js';
import { INJURY_LEVELS,INJURY_REGIONS } from '../../src/training/injury.js';
import { disciplineStop,registrationWindow,scheduleFor,worldEntryChoices } from '../../src/world/career.js';

const money=value=>new Intl.NumberFormat('zh-CN').format(value);
const actionTab=(tab,title)=>btn('nav',title,'soft','data-tab="'+tab+'"');


function rosterData(trial) {
  const {state}=trial;
  const {career}=state.development;
  const locked=lockedClubAthletes(state);
  const players=new Map(trainingRows(trial,{currentWeekOnly:true}).map(row=>[row.athlete.id,{...row,locked:locked.has(row.athlete.id)}]));
  const pairs=new Map(career.entities.pairs.map(row=>[row.id,row]));
  const roster=readClubRoster(career,state.program.clubId);
  const people=member=>member.kind==='athlete' ? [member.id] : pairs.get(member.id).athleteIds;
  return {players,pairs,roster,people};
}

function nextStopButton(trial,category) {
  if (!trial.profile.source.context.fullGame || !['ready','registration-next'].includes(trial.state.program.phase)) return '';
  const stop=disciplineStop(trial,category);
  if(!stop)return '';
  return btn('discipline',stop.caption+' · '+fixtureName(stop.edition)+' ›','roster-stop soft','data-category="'+category+'"');
}

export function rosterControls(trial,restricted=false,peoplePage='') {
  const {program}=trial.state;
  const teaching=program?.phase==='training-next' && program.operations && !program.operations.tutorial.roster;
  const tools=restricted || program?.operations?.management?.crisis.ended ? '' :
    '<div class="squad-tools" role="group" aria-label="球队管理">'+
      (teaching ? btn('club-read-roster','开始安排全队训练','primary') : actionTab('training','训练'))+
      (program?.clubId ? actionTab('recruitment','招募')+btn('squad-contracts','合同','soft') : '')+'</div>';
  if (!program?.operations) return tools+peoplePage;
  const {roster,people,players}=rosterData(trial);
  return '<header class="squad-lead"><div class="between"><h1 tabindex="-1" id="players">球队</h1><span class="pill">'+
    roster.athletes.length+' 人 · 后备 '+roster.unassigned.length+'</span>'+
    btn('section-jump','比赛阵容 ↓','soft','data-jump="lineup"')+'</div>'+tools+'</header>'+peoplePage+
    '<section class="card stack squad-board"><div class="between"><h2 tabindex="-1" id="lineup">比赛阵容</h2>'+
    btn('section-jump','球员名单 ↑','soft','data-jump="players"')+'</div>'+
    '<div class="roster-board">'+roster.categories.map(({category,slots})=>
      '<section class="roster-project" aria-label="'+labels[category]+'"><h2>'+labels[category]+
      ' <small>'+slots.length+'/'+MAX_ROSTER_PER_CATEGORY+'</small></h2>'+(restricted?'':nextStopButton(trial,category))+'<div class="roster-seats">'+
      Array.from({length:MAX_ROSTER_PER_CATEGORY},(_,index)=>{
        const member=slots[index];
        const rows=member?people(member).map(id=>players.get(id)).filter(Boolean):[];
        const description=rows.map(row=>row.athlete.name).join('／')||'空位';
        return '<button type="button" class="roster-seat '+(member?'filled':'')+'" data-action="roster-seat" data-category="'+category+
          '" data-index="'+index+'" data-member="'+html(member?.id)+'" aria-label="'+html(labels[category]+'席位 '+(index+1)+' '+description)+'">'+
          (member?rows.map(row=>'<span class="seat-person">'+portrait(row.athlete.id)+'<span>'+html(row.athlete.name)+'</span></span>').join('')+
            (rows.some(row=>row.locked)?'<small>已锁定</small>':''):'<span>＋ 空位</span>')+'</button>';
      }).join('')+'</div></section>').join('')+'</div>'+
    '<details><summary>阵容与报名规则</summary><p>每项 3 席。擅长项目供参考，报名从已安排的阵容选择。可预排多个搭档，每站每项选一席。先排好全部兼项，再报名锁定球员。</p></details></section>';
}

export function rosterSeatView(trial,seat) {
  const {players,pairs,roster,people}=rosterData(trial);
  const group=roster.categories.find(row=>row.category===seat.category);
  const member=group.slots[seat.index];
  const members=member?people(member):[];
  const locked=members.some(id=>players.get(id)?.locked);
  const dual=isPairCategory(seat.category);
  const old=seat.memberId===member?.id;
  const heading=labels[seat.category]+' · 席位 '+(seat.index+1);
  const panel=body=>pickerPanel(heading,body);
  if (!old) return panel('<p role="status">这个席位已变化，请返回并重新选择。</p>');
  if (member && (locked || !seat.editing)) {
    const lineup=members.map(id=>players.get(id)).filter(Boolean);
    const matches=dual?pairEvidence(trial.state,member.id):null;
    return panel(lineup.map(row=>'<div class="player-row">'+playerInformation(row,{full:true})+'</div>').join('')+
      (matches?'<p class="muted">共同正式比赛 '+matches.matches+' 场 · 共同训练 '+matches.jointPlans+' 周</p>':'')+
      (locked?'<p>本周已锁定参赛，不能更换或移出。</p>':btn('roster-edit',dual?'更换组合':'更换球员','primary')+
        btn('roster-remove',dual?'解除组合':'移出阵容','quiet')));
  }
  const first=players.get(seat.first);
  if (first?.locked) return panel('<p>第一位球员已锁定参赛。</p>'+btn('roster-edit','重新选择第一位','quiet'));
  const check=row=>{
    const {athlete}=row;
    if (row.locked) return '本周已锁定参赛';
    if (first?.athlete.id===athlete.id) return '已选为第一位';
    if (!athleteFitsCategory(athlete,seat.category)) return labels[seat.category]+'的性别要求不符';
    if (first && !pairFitsCategory(first.athlete,athlete,seat.category)) return '混双需要一名男子和一名女子';
    if (!dual && group.slots.some(item=>item.id===athlete.id)) return '已在本项目阵容';
    if (first && group.slots.some(item=>pairs.get(item.id).athleteIds.includes(first.athlete.id) &&
      pairs.get(item.id).athleteIds.includes(athlete.id))) return '这两人已组成该项目的搭档';
    if (!member && group.remaining===0) return '本项目三个席位已满';
    return '';
  };
  const choices=[],excluded=[];
  for(const row of players.values()) {
    const reason=check(row);
    (reason?excluded:choices).push({id:row.athlete.id,rows:[row],reason});
  }
  return panel('<p>'+(dual ? first ? '为 '+html(first.athlete.name)+' 选择搭档' : '选择第一位球员' : '选择单打球员')+'</p>'+
    (seat.category==='XD'?'<p class="muted">混双需要一名男子和一名女子。</p>':'')+
    (first?btn('roster-edit','重新选择第一位','quiet'):'')+
    choiceList({choices,excluded,action:'roster-choice',empty:'没有合适人选。查看限制，或返回调整阵容。'})+
    (!choices.length?btn('nav','前往球员招募','soft','data-tab="recruitment"'):''));
}

export function rosterSeatCommand(trial,seat,id) {
  const {roster}=rosterData(trial);
  const group=roster.categories.find(row=>row.category===seat.category);
  const member=group.slots[seat.index];
  if (member?.id!==seat.memberId) return null;
  if (!id && !member) return null;
  if (!id) return isPairCategory(seat.category)
    ? {type:'club-unpair',pairId:member.id}
    : {type:'club-single',category:seat.category,athleteId:member.id,enabled:false};
  if (isPairCategory(seat.category)) return {type:'club-pair',category:seat.category,athleteIds:[seat.first,id],replaceId:member?.id??null};
  return member
    ? {type:'club-replace-single',category:seat.category,athleteId:id,replaceAthleteId:member.id}
    : {type:'club-single',category:seat.category,athleteId:id,enabled:true};
}

function eventEntryOptions(trial,projectId) {
  const edition=scheduleFor(trial).find(row=>row.projects?.some(project=>project.id===projectId));
  const project=edition?.projects.find(project=>project.id===projectId);
  const options=project&&edition.absoluteWeek===trial.state.clock.absoluteWeek ?
    (trial.profile.source.context.fullGame ? registrationWindow(trial,edition,project).choices :
      worldEntryChoices(trial,edition,project,{review:true})) : [];
  return {edition,project,options};
}

export function eventEntryOption(trial,projectId,id) {
  const {edition,project,options}=eventEntryOptions(trial,projectId);
  const choice=options.find(option=>option.id===id);
  return choice ? {edition,project,choice} : null;
}

export function entryReviewPicker(trial,{edition,project,choice}) {
  const players=trial.state.development.career.entities.athletes;
  const checks=choice.injuryReview.injuries.map(row=>{
    const name=players.find(a=>a.id===row.athleteId).name;
    const status=row.stage==='returning'?'恢复返场':INJURY_LEVELS[row.severity].label;
    const risk=INJURY_REGIONS[row.region].label+' · '+status;
    return btn('entry-medical-check','核对 '+name+' · '+risk,'soft',
      'aria-pressed="false" data-athlete="'+html(row.athleteId)+'"');
  }).join('');
  return pickerPanel(labels[project.category]+' · 核对伤情',
    '<p>'+html(fixtureName(edition))+' · '+html(choice.name)+'</p>'+
    '<p>预计预留 <strong>'+money(choice.cost)+' TST</strong>。带伤参赛可能加重伤势。</p>'+
    '<p>请逐人核对。确认仅限本次报名，开赛前还会重新检查。</p>'+checks+
    btn('entry-medical-confirm',edition.level==='olympics'?'接受征召并报名':'确认报名','primary','disabled')+
    '<form method="dialog" class="buttons"><button class="quiet">暂不报名</button></form>');
}

export function eventEntryPicker(trial,projectId) {
  const {edition,project,options}=eventEntryOptions(trial,projectId);
  if (!project) return '';
  const {players,pairs,roster,people}=rosterData(trial);
  const choices=options.map(choice=>({
    id:choice.id,rows:(pairs.get(choice.id)?.athleteIds??[choice.id]).map(id=>players.get(id)).filter(Boolean),
    note:(choice.injuryReview?'核对伤情':edition.level==='olympics'?'接受征召并报名':'确认报名')+' · 预计预留 '+money(choice.cost)+' TST',
  }));
  const eligible=new Set(choices.map(choice=>choice.id));
  const excluded=roster.categories.find(row=>row.category===project.category).slots.filter(member=>!eligible.has(member.id)).map(member=>{
    const rows=people(member).map(id=>players.get(id)).filter(Boolean);
    return {id:member.id,rows,reason:rows.some(row=>row.locked)?'本周已锁定参赛':'当前不符合本站资格或已报名'};
  });
  return pickerPanel(labels[project.category]+(edition.level==='olympics'?' · 奥运征召':' · 参赛阵容'),'<p>'+html(fixtureName(edition))+'</p>'+choiceList({choices,excluded,action:'entry-choice',
    empty:'本周没有可报名的已安排球员或组合。请核对资格及其他赛事锁定。'}));
}

function pickerPanel(title,body) {
  return '<dialog id="player-picker" aria-labelledby="player-picker-title"><section class="stack">'+
    '<header class="picker-heading"><h2 id="player-picker-title" tabindex="-1" autofocus>'+html(title)+'</h2>'+
    closePicker()+'</header>'+body+'</section></dialog>';
}


function outlookView(state,current,reserved) {
  const future=managementOutlook(state,M7_ECONOMY.training,current);
  if (!future) return '';
  const {rows,firstGap}=future;
  const last=rows.at(-1);
  const date=week=>labelWeek(week).replace('赛季','季');
  const title=firstGap?date(firstGap.week)+'预计差 '+money(-firstGap.available)+' TST':
    rows.length+' 周后预计可用 '+money(last.available)+' TST';
  const flexible=last.recovery>last.available;
  const lines=rows.map((row,index)=>{
    const before=rows[index-1];
    const notes=[];
    if (row.locked) notes.push('训练已定');
    if (before) {
      if (before.sponsor && !row.sponsor) notes.push('赞助到期');
      if (row.income-row.sponsor<before.income-before.sponsor) notes.push('商业收入减少');
      if (row.wages!==before.wages) notes.push('球员周薪变动');
    }
    return `<li${row.available<0?' class="budget-low"':''}>
      <span>${date(row.week)}</span>
      <span>${row.change>0?'+':''}${money(row.change)}</span><b>${money(row.available)}</b>
      ${notes.length?'<small>'+notes.join(' · ')+'</small>':''}</li>`;
  });
  const alternate=flexible?'<p>未定周全队恢复 · 期末预计可用 <b>'+money(last.recovery)+' TST</b></p>':'';
  const guide=!firstGap?'':!rows[0].sponsor?
    '<small data-sponsor-guide>可先查看上方待签赞助。</small>':!rows[0].locked && flexible && rows[0].change>=0?
    actionTab('training','调整本周训练'):current.coachWages?
    '<small>可在下方教练团队调整周薪支出。</small>':'';
  return `<details class="cash-horizon${firstGap?' cash-caution':''}"${firstGap?' open':''}>
    <summary>${title}</summary>
    <div class="budget-body">
      <small>含本周 · 仅按现有合同，未定周按全队训练</small>
      <ul><li><small>周次</small><small>预计净额</small><small>预计可用</small></li>${lines.join('')}</ul>
      ${alternate}
      <small>单位 TST · ${reserved?'参赛预留按全额支出。':''}不计未签收入、奖金或救助。</small>
      ${guide}
    </div></details>`;
}

export function operationsAccount(trial,management,ledger='') {
  const {program,clock}=trial.state;
  const operations=program.operations;
  if (!operations) return program.recruitment.version ? btn('club-enable','启用多人经营','soft') : '';
  const current=clock.absoluteWeek;
  const {sponsor,trips}=operations;
  const reserved=trips.reduce((sum,row)=>sum+row.held,0);
  const active=Boolean(sponsor && sponsor.until>current);
  const members=new Set(managedIds(trial));
  const {activity}=trial.state.development;
  const billable=activity ? activity.plans.filter(row=>members.has(row.athleteId) &&
    row.plan.intensity!=='rest').length : members.size;
  const trainingCost=M7_ECONOMY.training*billable;
  const weeklyWages=management ? management.athleteWages+management.coachWages :
    OPERATIONS_RATES.founderWage+(members.size-Number(members.has(trial.state.development.career.opening.athleteId)))*M7_ECONOMY.wage;
  const ended=operations.management?.crisis.ended;
  // The career clock advances before the closing notice. Do not substitute
  // the following week's empty activity for a confirmed final settlement.
  const entries=program.finance.entries;
  const confirmed=Number.isSafeInteger(ended?.week) && ended.week>0 &&
    trial.state.development.development.receipts?.some(row=>row.absoluteWeek===ended.week) &&
    entries.some(row=>row.at.absoluteWeek===ended.week);
  const period=ended?(confirmed?ended.week:null):current;
  const weekly=entries.filter(row=>row.at.absoluteWeek===period);
  const items=weekly.filter(row=>row.reason!=='capital');
  const subtotal=period==null?null:items.reduce((sum,row)=>sum+row.amountMinor,0);
  const previous=entries.filter(row=>row.at.absoluteWeek===period-1 && row.reason!=='capital')
    .reduce((sum,row)=>sum+row.amountMinor,0);
  const regularIncome=management?.income??(active?sponsor.weekly:0);
  const regularExpenses=weeklyWages+(management?.maintenance??0)+trainingCost;
  const forecast=regularIncome-regularExpenses;

  const income=items.filter(row=>row.amountMinor>0).reduce((sum,row)=>sum+row.amountMinor,0);
  const expenses=items.filter(row=>row.amountMinor<0).reduce((sum,row)=>sum-row.amountMinor,0);
  const cell=(name,value,sign=false,unit=true)=>`<div><dt>${name}</dt><dd${value<0?' class="cash-out"':''}>${value==null?'未知':
    (sign&&value>0?'+':'')+money(value)+(unit?' <small>TST</small>':'')}</dd></div>`;
  const horizon=management && program.phase==='ready' ? outlookView(trial.state,management,reserved) : '';
  const partner=active?
    `<details data-office="sponsor"><summary>${html(sponsor.name)}<small>已生效 · 周结 +${money(sponsor.weekly)} TST/周</small></summary>
      <p>主要赞助 · ${html(labelWeek(sponsor.until).replace('赛季','季'))}到期</p></details>`:
    `<section class="club-sponsor-line" data-office="sponsor" aria-label="主要赞助">
      <div><strong>青羽运动 · +${money(OPERATIONS_RATES.sponsor)} TST/周</strong><small>签约后周结 · 有效期 52 周</small></div>
      ${btn('club-sponsor','接受基础赞助','primary')}</section>`;
  const when=ended?'结算周':'本周';
  const details=period==null?'<p>未找到结算周记录。</p>':
    (items.length?'<dl class="finance-grid">'+cell('经营收入',income,true)+cell('经营支出',-expenses||0)+'</dl>':
      '<p>'+when+'暂无经营收支。</p>')+
    (period>1?'<small>上周净额 '+money(previous)+' TST</small>':'')+
    (items.length!==weekly.length?'<small>启动资金不计入经营净额。</small>':'');
  const travel=trips.slice(-6).reverse().map(row=>{
    const event=trial.state.teamEditions?.find(item=>item.id===row.editionId)??
      trial.state.registration?.editions?.find(item=>item.id===row.editionId);
    const name=event?.venue?.name && event.name ? fixtureName(event) : event?.name;
    return `<li><small>${html(labelWeek(row.week))}</small>${name?'<b>'+html(name)+'</b>':''}
      <span>已付 ${money(row.spent)} TST · 预留 ${money(row.held)} TST</span></li>`;
  }).join('');
  return `<section class="stack finance-dashboard" aria-label="俱乐部资金">
    ${confirmed?'<b>'+html(labelWeek(period))+'结算</b>':''}
    <dl class="finance-grid club-wallet">${cell('可用资金',availableCash(program))}${cell(when+'已入账净额',subtotal,true)}
      ${reserved||ended?cell('资金余额',program.finance.balanceMinor):''}${reserved?cell('参赛预留',reserved):''}</dl>
    ${ended?'':`<section class="finance-block">
      <h2>本周待结算 <small>${activity?'按已定训练':'按全队训练'}</small></h2>
      <dl class="finance-grid week-forecast">
        ${cell('预计收入',regularIncome,true,false)}${cell('预计支出',-regularExpenses||0,false,false)}${cell('预计净额',forecast,true)}
      </dl>
      <dl class="finance-grid cost-lines">
        ${cell('周薪',-weeklyWages||0)}${cell(activity?'已定训练费':'训练费',-trainingCost||0)}
        ${management?.maintenance?cell('设施维护',-management.maintenance):''}
      </dl>
      ${forecast<0&&!activity?'<div class="cash-warning">'+actionTab('training','查看训练安排')+'</div>':''}</section>`}
    <details class="club-ledger"><summary>资金账簿<small>${when}已入账明细${items.length?' · '+items.length+' 笔':''}</small></summary>
      ${details}${ledger}</details>
    ${ended?'':partner}
    ${horizon}
    ${travel?' <details class="club-travel"><summary>参赛费用明细<small>最近 '+Math.min(6,trips.length)+' 站</small></summary><ul class="fact">'+travel+'</ul></details>':''}
    ${program.phase==='training-next' && !operations.tutorial.accounts && !ended?
      btn('club-read-accounts','看完账簿，返回经营指引','primary'):''}</section>`;
}


export function guidedOperations(trial) {
  const {program}=trial.state;
  const tutorial=program.operations?.tutorial;
  if (!tutorial || tutorial.completed) return '';
  const link=program.signatures.some(ref=>ref.source?.storyId===program.friend?.id);
  const voice=link?'你的好友已加入俱乐部。':'由系统继续引导，你也可以只培养创始球员。';
  if (program.phase==='training-next') {
    const flags=[['阵容',tutorial.roster,'roster'],['训练',tutorial.training,'training'],['合同与资金',tutorial.accounts,'club']];
    const next=flags.findIndex(([,done])=>!done);
    const notes=['确认上场人选','安排全队计划','看本周收支'];
    return '<section class="card stack"><h1>经营教学 · 阵容与训练</h1><p>'+voice+'</p>'+
      '<ol class="intro-tasks">'+flags.map(([title,done,tab],i)=>'<li><span>'+(done?title+' · 已确认':notes[i])+'</span>'+
        (done?'<b aria-hidden="true">✓</b>':btn('nav','前往'+title,i===next?'primary':'soft','data-tab="'+tab+'"'))+'</li>').join('')+'</ol>'+
      btn('club-tutorial-events','继续到参赛教学',next<0?'primary':'soft',next<0?'':'disabled')+'</section>';
  }
  // Registration and its completion belong to the current home call, not a second
  // instruction block above the actual booking. Training-next remains standalone.
  return '';
}

export const operationsHelp='<details class="card"><summary>重读经营指引</summary><p>已签球员可训练。进入赛事前先安排正式项目，确认阵容与体能。参赛先预留费用，真正开赛才入账。</p></details>';
