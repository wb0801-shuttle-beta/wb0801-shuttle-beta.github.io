import { athleteFitsCategory,MAX_ROSTER_PER_CATEGORY,pairFitsCategory,readClubRoster } from '../../src/core/roster.js';
import { availableCash,lockedClubAthletes,pairEvidence,OPERATIONS_RATES } from '../../src/athletics-preview/operations.js';
import { trainingRows } from '../../src/athletics-preview/career-view.js';
import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { btn,html,labelWeek,labels,portrait } from './views.js';
import { isPairCategory } from '../../src/core/identity.js';
import { choiceList,closePicker,playerInformation } from './player-ui.js';
import { scheduleFor,worldEntryChoices } from '../../src/world/career.js';

const money=value=>new Intl.NumberFormat('zh-CN').format(value);
const actionTab=(tab,title)=>btn('nav',title,'soft','data-tab="'+tab+'"');


function rosterData(trial) {
  const {state}=trial;
  const {career}=state.development;
  const locked=lockedClubAthletes(state);
  const players=new Map(trainingRows(trial).map(row=>[row.athlete.id,{...row,locked:locked.has(row.athlete.id)}]));
  const pairs=new Map(career.entities.pairs.map(row=>[row.id,row]));
  const roster=readClubRoster(career,state.program.clubId);
  const people=member=>member.kind==='athlete' ? [member.id] : pairs.get(member.id).athleteIds;
  return {players,pairs,roster,people};
}

export function rosterControls(trial) {
  const {program}=trial.state;
  if (!program?.operations) return '';
  const {roster,people,players}=rosterData(trial);
  const teaching=program.phase==='training-next' && !program.operations.tutorial.roster;
  return '<section class="card stack"><div class="between"><h1>比赛阵容</h1><span class="pill">'+
    roster.athletes.length+' 人 · 后备 '+roster.unassigned.length+'</span></div>'+
    '<div class="roster-board">'+roster.categories.map(({category,slots})=>
      '<section class="roster-project" aria-label="'+labels[category]+'"><h2>'+labels[category]+
      ' <small>'+slots.length+'/'+MAX_ROSTER_PER_CATEGORY+'</small></h2><div class="roster-seats">'+
      Array.from({length:MAX_ROSTER_PER_CATEGORY},(_,index)=>{
        const member=slots[index];
        const rows=member?people(member).map(id=>players.get(id)).filter(Boolean):[];
        const description=rows.map(row=>row.athlete.name).join('／')||'空位';
        return '<button type="button" class="roster-seat '+(member?'filled':'')+'" data-action="roster-seat" data-category="'+category+
          '" data-index="'+index+'" data-member="'+html(member?.id)+'" aria-label="'+html(labels[category]+'席位 '+(index+1)+' '+description)+'">'+
          (member?rows.map(row=>'<span class="seat-person">'+portrait(row.athlete.id)+'<span>'+html(row.athlete.name)+'</span></span>').join('')+
            (rows.some(row=>row.locked)?'<small>已锁定</small>':''):'<span>＋ 空位</span>')+'</button>';
      }).join('')+'</div></section>').join('')+'</div>'+
    '<details><summary>阵容与报名规则</summary><p>每项 3 席。擅长项目供参考，报名从已安排的阵容选择。允许兼项或多个搭档；同周锁定后不能调整相应阵容或重复占用。</p></details>'+
    (teaching?btn('club-read-roster','开始安排全队训练','primary'):actionTab('training','进入全队训练'))+'</section>';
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

export function eventEntryPicker(trial,projectId) {
  const edition=scheduleFor(trial).find(row=>row.projects?.some(project=>project.id===projectId));
  const project=edition?.projects.find(project=>project.id===projectId);
  if (!project) return '';
  const {players,pairs,roster,people}=rosterData(trial);
  const choices=worldEntryChoices(trial,edition,project).map(choice=>({
    id:choice.id,rows:(pairs.get(choice.id)?.athleteIds??[choice.id]).map(id=>players.get(id)).filter(Boolean),
    note:'报名 · 预计预留 '+money(choice.cost)+' TST',
  }));
  const eligible=new Set(choices.map(choice=>choice.id));
  const excluded=roster.categories.find(row=>row.category===project.category).slots.filter(member=>!eligible.has(member.id)).map(member=>{
    const rows=people(member).map(id=>players.get(id)).filter(Boolean);
    return {id:member.id,rows,reason:rows.some(row=>row.locked)?'本周已锁定参赛':'当前不符合本站资格或已报名'};
  });
  return pickerPanel(labels[project.category]+' · 参赛阵容',choiceList({choices,excluded,action:'entry-choice',
    empty:'本周没有可报名的已安排球员或组合。请核对资格及其他赛事锁定。'}));
}

function pickerPanel(title,body) {
  return '<dialog id="player-picker" aria-labelledby="player-picker-title"><section class="stack">'+
    '<header class="picker-heading"><h2 id="player-picker-title" tabindex="-1" autofocus>'+html(title)+'</h2>'+
    closePicker()+'</header>'+body+'</section></dialog>';
}


export function operationsAccount(trial,management) {
  const {program,clock}=trial.state;
  const operations=program.operations;
  if (!operations) return program.recruitment.version ? btn('club-enable','启用多人经营','soft') : '';
  const current=clock.absoluteWeek;
  const {sponsor,trips}=operations;
  const reserved=trips.reduce((sum,row)=>sum+row.held,0);
  const active=Boolean(sponsor && sponsor.until>current);
  const weeklyWages=management ? management.athleteWages+management.coachWages :
    OPERATIONS_RATES.founderWage+trainingRows(trial).filter(row=>row.athlete.id!==trial.state.development.career.opening.athleteId).length*M7_ECONOMY.wage;
  const items=program.finance.entries.filter(row=>row.at.absoluteWeek===current && row.reason!=='capital');
  const subtotal=items.reduce((sum,row)=>sum+row.amountMinor,0);
  const previous=program.finance.entries.filter(row=>row.at.absoluteWeek===current-1 && row.reason!=='capital')
    .reduce((sum,row)=>sum+row.amountMinor,0);
  const regularIncome=management?.income??(active?sponsor.weekly:0);
  const forecast=regularIncome-weeklyWages-(management?.maintenance??0)-M7_ECONOMY.training*trainingRows(trial).length;

  const income=items.filter(row=>row.amountMinor>0).reduce((sum,row)=>sum+row.amountMinor,0);
  const expenses=items.filter(row=>row.amountMinor<0).reduce((sum,row)=>sum-row.amountMinor,0);
  const normalTraining=M7_ECONOMY.training*trainingRows(trial).length;
  const cell=(name,value)=>'<div><dt>'+name+'</dt><dd>'+money(value)+' <small>TST</small></dd></div>';
  const lines=active?'<span class="pill">已生效</span><strong>'+html(sponsor.name)+'</strong>'+
    '<p>每周 '+money(sponsor.weekly)+' TST · '+html(labelWeek(sponsor.until))+'到期</p>':
    '<span class="pill gold">待接受</span><strong>青羽运动</strong>'+
    '<p>每周 '+money(OPERATIONS_RATES.sponsor)+' TST · 52 周</p>'+btn('club-sponsor','接受基础赞助','soft');
  return '<section class="stack finance-dashboard" aria-label="经营仪表板">'+
    '<dl class="finance-grid">'+cell('资金余额',program.finance.balanceMinor)+cell('可用资金',availableCash(program))+
    cell('参赛预留',reserved)+cell('本周已入账净额',subtotal)+'</dl>'+
    '<section class="finance-block"><h2>本周已入账</h2><dl class="finance-grid">'+cell('经营收入',income)+
    cell('经营支出',-expenses)+'</dl>'+(current>1?'<small>上周净额 '+money(previous)+' TST</small>':'')+'</section>'+
    '<section class="finance-block"><h2>常规周预计</h2><dl class="finance-grid">'+cell('预计净额',forecast)+
    cell('周薪',-weeklyWages)+cell('全队常规训练',-normalTraining)+cell(management?'常规收入':'已生效赞助',regularIncome)+
    (management?.maintenance?cell('设施维护',-management.maintenance):'')+'</dl>'+
    (forecast<0?'<p class="cash-warning">常规周预计亏损 '+money(-forecast)+' TST。</p>'+
      actionTab('training','查看训练安排'):'')+'</section>'+
    '<section class="finance-block stack"><h2>主要赞助</h2>'+lines+'</section>'+
    (trips.length?'<details><summary>参赛费用明细</summary><ul class="fact">'+trips.slice(-6).reverse().map(row=>
      '<li>'+html(labelWeek(row.week))+' · 已付 '+money(row.spent)+' · 预留 '+money(row.held)+'</li>').join('')+'</ul></details>':'')+
    (program.phase==='training-next' && !operations.tutorial.accounts
      ? btn('club-read-accounts','看完账簿，返回经营指引','primary'):'')+'</section>';
}


export function guidedOperations(trial) {
  const {program}=trial.state;
  const tutorial=program.operations?.tutorial;
  if (!tutorial || tutorial.completed) return '';
  const link=program.signatures.some(ref=>ref.source?.storyId===program.friend?.id);
  const voice=link?'你的好友已加入俱乐部。':'由系统继续引导，你也可以只培养创始球员。';
  if (program.phase==='training-next') {
    const flags=[['阵容',tutorial.roster,'roster'],['训练',tutorial.training,'training'],['合同与资金',tutorial.accounts,'club']];
    return '<section class="card stack"><h1>经营教学 · 阵容与训练</h1><p>'+voice+'</p>'+
      '<ul class="fact">'+flags.map(([title,done,tab])=>'<li>'+title+' · '+(done?'已确认':actionTab(tab,'前往'+title))+'</li>').join('')+'</ul>'+
      btn('club-tutorial-events','继续到参赛教学','primary',flags.every(([,done])=>done)?'':'disabled')+'</section>';
  }
  return '<section class="card stack"><h2>经营教学 · 正式参赛</h2><p>选择合资格站次，核对费用后报名并完成一场正式比赛。若本周无法报名，可正常推进至下一站。</p>'+
    (tutorial.match?btn('club-tutorial-finish','完成序章','primary'):actionTab('events','查看年度赛历'))+'</section>';
}

export const operationsHelp='<details class="card"><summary>重读经营指引</summary><p>已签球员可训练。进入赛事前先安排正式项目，确认阵容与体能。参赛先预留费用，真正开赛才入账。</p></details>';
