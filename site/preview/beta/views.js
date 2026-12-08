import { ATTRIBUTE_DICTIONARY, ATTRIBUTE_KEYS } from '../../src/core/attributes.js';
import { STARTER_TEMPLATES } from '../../src/core/creation-draft.js';
import { readAthleteBody } from '../../src/core/physique.js';
import { CATEGORIES } from '../../src/core/identity.js';
import { describeWeek } from '../../src/core/time.js';
import { TRAINING_DIRECTIONS, TRAINING_INTENSITIES } from '../../src/training/conditioning.js';
import { readIndividualProject, readIndividualResults, readTeamEdition } from '../../src/tournament/individual.js';
import { readRanking, readRankingCareer } from '../../src/tournament/ranking.js';
import { previewAssociations } from '../creation/worlds.js';
import { eligibility, entryActions, matchBoundary, projectAction, readMedical, weekAction } from '../../src/athletics-preview/play.js';
import { TACTIC_TEMPLATES } from '../../src/match/tactics.js';
import { DOUBLES_PLANS } from '../../src/match/doubles-court.js';
import { athleteCareer, careerNotices, entryStatus, nextCareerAction, projectPresentation, recoveryPlan,
  pendingPlayerProjects, playerMatchAction, roundLabel, trainingRows, publicAthlete, worldNews, managedIds } from '../../src/athletics-preview/career-view.js';
import { isWorldTrial, registrationMenu, scheduleFor, selectableProject, worldEntryChoices, worldTeamEntry } from '../../src/world/career.js';
import { soundChannels } from '../../src/watch/athletics-audio.js';
import { FOUNDER_LOOK_OPTIONS } from '../../src/watch/pixel-identity.js';
import { M7_ECONOMY } from '../../src/athletics-preview/club-program.js';
import { html,labels,btn,opt,portrait } from './ui-parts.js';
import { playerButton,playerInformation } from './player-ui.js';
import { athleteLegacyView,worldLegacyView } from './legacy-ui.js';
import { personalPrizeHistory } from '../../src/athletics-preview/management.js';
export {html,labels,btn,opt,portrait};
const phases = { unpublished: '等待签表', published: '待开赛', executing: '进行中', completed: '已完成',
  complete: '已完成', cancelled: '已取消', skipped: '未举行' };
const outcomes = { completed: '完赛', 'retirement-in-match': '因伤退赛', 'withdrawal-before-start': '赛前退出', 'no-show': '缺席',
  'other-interruption': '裁决', cancelled: '已取消', bye: '轮空', vacant: '空缺', 'vacancy-advance': '空缺晋级', 'not-held': '未举行' };
const completeProject=phase=>['completed','cancelled','skipped'].includes(phase);
const trainingName = key => ATTRIBUTE_DICTIONARY[key]?.name ?? ({ reserve: '恢复体能', deload: '减轻疲劳' })[key] ?? key;
const navTabs = [['home','首页'],['roster','阵容'],['training','训练'],['events','赛事'],['ranking','排名']];
const heading = (title, eyebrow) => `<div class="stack">${eyebrow ? `<p class="eyebrow">${html(eyebrow)}</p>` : ''}<h1>${html(title)}</h1></div>`;
const badge = (text, gold = false) => `<span class="pill${gold ? ' gold' : ''}">${html(text)}</span>`;
const managed = managedIds;
const career = trial => trial.state.development.career;
const founder = trial => career(trial).entities.athletes.find(row => row.id === career(trial).opening.athleteId);
const athleteNames = (trial, ids) => ids.map(id => career(trial).entities.athletes.find(row => row.id === id)?.name ?? '未确定');
export const nameOf = (trial, ids) => athleteNames(trial,ids).join(' / ');
const membersWithPortraits = (trial,ids,flags=false) => ids.map(id =>
  `<span class="art-person">${portrait(id)}${flags ? `<span data-association="${html(id)}" hidden></span>` : ''}<span>${html(nameOf(trial,[id]))}</span></span>`).join('');
export const slotsOf = result => result?.stages?.flatMap(stage => stage.rounds.flatMap(round => round.slots)) ?? [];
export const labelWeek = week => { const date = describeWeek(week); return `第 ${date.season} 赛季 · 第 ${date.weekOfSeason} 周`; };
const currentPublication = trial => trial.state.rankings.publications.at(-1)?.week === trial.state.clock.absoluteWeek;

export function navView(tab,opening=false) {
  const tabs=opening ? navTabs.filter(([id])=>['home','roster'].includes(id)) : navTabs;
  return '<div class="nav-inner">' + tabs.map(([id, title]) => btn('nav', title, 'soft',
    `data-tab="${id}"${id === tab ? ' aria-current="page"' : ''}`)).join('') + '</div>';
}

export function creationView(hasSaved,draft,step,successor=null) {
  if(step==='cover') return `<section class="game-cover"><img class="cover-art" src="./brand-cover.webp" alt="" fetchpriority="high">
    <div class="cover-start"><img src="./brand-logo.svg" alt="羽林之巅"><span class="cover-beta">Beta</span>
      ${btn(hasSaved?'resume':'creation-profile',hasSaved?'继续生涯':'创建创始球员','primary')}
      ${hasSaved?btn('creation-profile','创建创始球员','quiet'):''}${btn('import','从完整备份恢复','quiet')}</div></section>`;
  if (step==='ratings') {
    return `<section class="card stack"><div class="between"><h1>分配能力</h1>
      ${btn('creation-profile','返回资料','quiet')}</div>
      <div class="form-row"><label>初始属性模板<select id="creation-template" aria-label="初始属性模板">${opt(
        [['','自由分配'],...Object.entries(STARTER_TEMPLATES).map(([key,row])=>[key,row.name])],draft.templateId??'')}</select></label>
      ${btn('creation-reset','重置当前分配')}</div>
      <div class="creation-budget"><output id="budget" aria-live="polite"></output>${btn('creation-fill','自动分配剩余')}</div>
      <p class="muted" id="creation-hint">每项 30–65。用完剩余点数即可确认球员。</p>
      <div class="stack">${ATTRIBUTE_KEYS.map(key=>`<div class="creation-rating" data-rating-row="${key}">
        <span id="rating-title-${key}">${html(trainingName(key))}</span><div role="group" aria-labelledby="rating-title-${key}">
          ${[-5,-1].map(delta=>ratingButton(key,delta)).join('')}
          <output aria-label="${html(trainingName(key))}" data-rating-value></output>
          ${[1,5].map(delta=>ratingButton(key,delta)).join('')}
        </div></div>`).join('')}</div>
      ${btn(successor?'successor-sign':'creation-modes',successor?'签约并加入俱乐部':'确认球员','primary','aria-describedby="creation-hint"')}
      ${successor?`<p class="muted">五年合约 · 签约 ${successor.fee.toLocaleString('zh-CN')} TST · 周薪 ${successor.salary} TST</p>`:
      `<dialog id="creation-modes" aria-labelledby="creation-mode-title"><section class="stack">
        <h2 id="creation-mode-title">选择开局方式</h2>
        ${btn('creation-start','完整新手教学','primary','data-mode="guided"')}
        ${btn('creation-start','直接建立俱乐部','soft','data-mode="direct-club"')}
        <form method="dialog"><button class="quiet">返回分配</button></form>
      </section></dialog>`}</section>`;
  }
  const {profile}=draft;
  return `<form id="creation-profile" class="card stack">
      <h1>${successor?'创建传承球员':'创建创始球员'}</h1>
      <div class="creation-avatar"><div><strong data-creation-name>${html(profile.name||'新秀球员')}</strong><small>${successor?.age??16} 岁</small>${btn('creation-portrait','随机外观')}</div><span data-creation-portrait aria-label="球员造型" role="img"></span></div>
      <details class="founder-looks"><summary>自定义外观</summary><div data-look-controls></div></details>
      <label>姓名<input name="name" required maxlength="36" autocomplete="off" value="${html(profile.name)}" placeholder="输入球员姓名"></label>
      <div class="form-row"><label>性别<select name="sex" aria-label="性别">${opt([['female','女'],['male','男']],profile.sex)}</select></label>
        ${successor ? '' : `<label>协会<select name="association" aria-label="协会">${opt(previewAssociations.map(row=>[row.code,row.name]),profile.association)}</select></label>`}</div>
      <div class="form-row"><label>惯用手<select name="hand" aria-label="惯用手">${opt([['right','右手'],['left','左手']],profile.hand)}</select></label>
        <label>成年目标身高（cm）<input name="adultHeight" type="number" min="150" max="205" value="${html(profile.adultHeight)}" required></label></div>
      <button type="submit" class="primary">下一步 · 分配能力</button>
    </form>${successor ? btn('nav','返回俱乐部','quiet','data-tab="club"') : `<section class="card buttons" aria-label="已有生涯">
      ${hasSaved ? btn('resume','继续生涯') : ''}${btn('import','从完整备份恢复')}
    </section>`}`;
}

export function founderLooks(look,trait) {
  const traits={hair:'发型',hairColor:'发色',face:'脸型',skin:'肤色'};
  return `<div class="look-tabs" role="group" aria-label="外观部位">${Object.entries(traits).map(([key,title])=>
    btn('look-tab',title,'soft',`data-trait="${key}" aria-pressed="${trait===key}"`)).join('')}</div>
    <div class="look-options" role="group" aria-label="${traits[trait]}">${FOUNDER_LOOK_OPTIONS[trait].map(value=>
    `<button type="button" class="soft" data-look-option data-action="look-option" data-trait="${trait}" data-value="${value}"
      aria-label="${traits[trait]} ${Number(value)}" aria-pressed="${look[trait]===value}"><span aria-hidden="true"></span>${Number(value)}</button>`).join('')}</div>`;
}

function ratingButton(key,delta) {
  const amount=delta>0 ? '+'+delta : '−'+Math.abs(delta);
  return btn('creation-adjust',amount,'soft',`data-key="${key}" data-delta="${delta}" aria-label="${html(trainingName(key))} ${amount}"`);
}

function conditionView({ condition:current, health },showEnergy=true) {
  const values=[['体能',current.energy],['疲劳',current.fatigue],['竞技状态',current.form]];
  return `<div class="condition${showEnergy?'':' condition-pair'}">${values.slice(showEnergy?0:1).map(([name,value]) =>
    `<div><small>${name}</small><b>${Math.round(value)}</b></div>`).join('')}</div>
    ${health.stage !== 'healthy' ? `<p>${health.stage === 'returning' ? '复出期' : '伤病恢复期'}${health.match.status === 'blocked' ? ' · 暂不可参赛' : ' · 参赛需评估'}</p>` : ''}`;
}

function shortcut({ action, label, tab, id, team },kind = 'soft') {
  return btn(action,label,kind,(tab ? `data-tab="${html(tab)}" ` : '') + (id ? `data-id="${html(id)}" ` : '') +
    (team ? 'data-team="true"' : ''));
}

export function homeView(trial, read = new Set()) {
  const week = trial.state.clock.absoluteWeek;
  const athlete = founder(trial);
  const state = trial.state;
  const world = isWorldTrial(trial);
  const settled = new Set(state.rankings.settlements.map(row => row.id));
  const next = scheduleFor(trial).find(row => row.absoluteWeek >= week &&
    (row.kind === 'individual' ? row.projects.some(project => !settled.has(project.id)) : !settled.has(row.id)));
  const body = readAthleteBody(athlete, week);
  const step = nextCareerAction(trial);
  const notices = careerNotices(trial);
  const unread = notices.filter(row => !read.has(row.idKey)).length;
  const readiness = trainingRows(trial).find(row => row.athlete.id === athlete.id);
  return `<section class="card stack hero"><p class="eyebrow">${html(labelWeek(week))}${trial.descriptor.preset ? ' · 测试阵容' : ''}</p>
    <h1>${html(next?.name ?? '训练周')}</h1><p class="muted">${next ? (next.absoluteWeek === week ? '本周周末 · ' : labelWeek(next.absoluteWeek) + ' · ') +
      html(next.venue.name) : world ? '本赛季余下可继续培养球员，下一赛季将发布新的届次。' : '本次短档的赛事已结束，可查看历史成绩及继续训练。'}</p>
    ${next ? `<p>${html(next.kind !== 'individual' ? '团体赛' : next.projects.map(project => {
      const status = entryStatus(trial,next,project);
      return labels[project.category]+' · '+(status.window === '报名开放' && status.entries.some(entry => entry.status === 'locked') ? '签位已锁定' : status.window);
    }).join(' / '))}</p>` : ''}
    ${shortcut(step,'primary')}
    ${world && step.kind!=='advance' ? btn('world-week','完成本周并推进','quiet') : ''}
    ${next ? btn('nav','打开赛事','quiet','data-tab="events"') : ''}</section>
    <div class="grid wide-grid"><section class="card stack"><div class="between"><h2 class="art-person">${portrait(athlete.id)}${html(athlete.name)}</h2>${badge('创始球员')}</div>
      <p class="muted">${Math.floor((week-athlete.bornAtWeek)/52)} 岁 · ${(body.heightMm/10).toFixed(1)} cm · ${athlete.hand === 'left' ? '左手' : '右手'}</p>
      ${readiness ? conditionView(readiness) : badge('已退役')}
      ${btn('athlete','球员档案','soft',`data-id="${html(athlete.id)}"`)}
      ${trial.descriptor.preset ? `<details class="art-roster"><summary>测试阵容</summary><ul class="fact">${career(trial).entities.athletes
        .filter(row => row.id !== athlete.id && managed(trial).includes(row.id)).map(row => `<li>${membersWithPortraits(trial,[row.id])}</li>`).join('')}</ul></details>` : ''}
    </section><section class="card stack"><h2>本周安排</h2>
      <p>${state.development.activity ? '平日计划已确定。周末赛程完成后可结算。' : '先安排平日训练或恢复，再进入周末比赛。'}</p>
      ${btn('nav','训练与恢复','soft','data-tab="training"')}</section></div>
    <details class="card"><summary>待办与通知${unread ? ` · ${unread} 未读` : ''}</summary>
      ${notices.length ? `<ul class="fact">${notices.map(row => `<li class="stack"><span>${html(row.label)} · ${read.has(row.idKey) ? '已读' : '未读'}</span>
        <div class="buttons">${shortcut({ ...row,label:'处理' })}${!read.has(row.idKey) ? btn('read-notice','标为已读','soft',`data-id="${html(row.idKey)}"`) : ''}</div></li>`).join('')}</ul>` : '<p class="muted">目前没有待处理通知。</p>'}</details>`;
}

const selection = (name,label,options) => `<label><span>${label}</span><select name="${name}" aria-label="${label}">${options}</select></label>`;

export const trainingPlanText = plan => plan ? TRAINING_DIRECTIONS[plan.direction].label+' · '+trainingName(plan.focus)+' · '+TRAINING_INTENSITIES[plan.intensity].label : '未安排';

export function trainingView(trial,drafts=new Map(),{tutorial=false}={}) {
  const {program,development}=trial.state;
  const active=development.activity;
  const phase=tutorial?program.phase:null;
  const readyForChallenge=phase==='challenge';
  const rows=trainingRows(trial);
  if (!rows.length) return `<section class="card stack"><h1>训练馆</h1><p>当前没有现役俱乐部球员。</p>
    ${btn('nav','前往招募','primary','data-tab="recruitment"')}</section>`;
  const editing=!active&&!readyForChallenge;
  const previous=rows.some(row=>row.previousAllowed);
  const guidedPlan={direction:'control',focus:'control',intensity:'standard'};
  const showCost=Boolean(program?.clubId);
  const estimate=rows.filter(({athlete})=>(drafts.get(athlete.id)??recoveryPlan).intensity!=='rest').length*M7_ECONOMY.training;
  const dialogue=tutorial?'<div class="dialogue">'+portrait(program.friend.id)+'<div><b>'+html(program.friend.name)+'</b><p>'+(
    readyForChallenge?'手感热起来了。来打一场！':phase==='training'?'计划已定，看看练得怎样。':'先练个专项。热身好了，咱们上场。')+'</p></div></div>':'';
  const actions=phase==='training'?btn('world-week','完成首次训练','primary'):readyForChallenge?
    '<div class="buttons">'+btn('practice-start','开始挑战','primary')+btn('practice-result','直接看结果','quiet')+'</div>':'';
  const quick=editing&&!tutorial?'<div class="training-quick">'+btn('suggest-training','推荐计划','soft','aria-label="按建议安排全队"')+
    btn('previous-training','沿用上周','soft','aria-label="沿用上周计划" '+(previous?'':'disabled'))+btn('rest-training','全队恢复')+'</div>':'';
  function playerPlan(row){
    const {athlete,condition,matchWeek,locked,report}=row;
    const draft=drafts.get(athlete.id)??(tutorial?guidedPlan:recoveryPlan);
    const growth=report?.improved.toSorted((a,b)=>b.delta-a.delta).slice(0,2)??[];
    const recent=report&&'<div class="training-growth"><span>最近成长</span>'+(
      growth.length?growth.map(change=>'<b>'+html(trainingName(change.attribute))+' +'+change.delta.toFixed(3)+'</b>').join(''):'<span>本次无正向变化</span>')+'</div>';
    const recap='<div class="training-recap">'+(recent||'')+(report?'<small>体能 '+Math.round(report.condition.energy)+' · 疲劳 '+Math.round(report.condition.fatigue)+' · 竞技 '+Math.round(report.condition.form)+'</small>':'')+'</div>';
    const editor='<div data-plan="'+html(athlete.id)+'" class="training-editor">'+
      selection('direction','方向',opt(Object.entries(TRAINING_DIRECTIONS).map(([key,value])=>[key,value.label]),draft.direction))+
      selection('focus','专项',focusOptions(draft.direction,draft.focus))+
      selection('intensity','强度',opt(Object.entries(TRAINING_INTENSITIES).filter(([key])=>!tutorial||key!=='rest').map(([key,value])=>[key,value.label]),draft.intensity))+
      '<p class="muted" data-plan-warning aria-live="polite"></p></div>';
    const identity='<span class="training-identity">'+portrait(athlete.id)+'<span><b>'+html(athlete.name)+'</b><small>'+html(row.assigned.map(cat=>labels[cat]).join(' · ')||'未分配')+(matchWeek?(locked?' · 赛事锁定':' · 本周有赛程'):'')+'</small></span></span>';
    const highlight=growth[0]&&'<b class="growth-chip">'+html(trainingName(growth[0].attribute))+' +'+growth[0].delta.toFixed(3)+'</b>';
    const energy=Math.round(condition.energy);
    const summary='<span class="training-row-summary">'+identity+'<span><small data-training-plan>'+html(trainingPlanText(editing?draft:row.plan))+'</small>'+(highlight||'')+'</span><span class="training-energy" aria-label="体能 '+energy+'"><b>'+energy+'</b><span>体能</span><meter min="0" max="100" value="'+energy+'" aria-hidden="true"></meter></span></span>';
    if(editing)return '<details class="training-member" name="training-squad"'+(rows.length===1?' open':'')+'><summary aria-label="调整 '+html(athlete.name)+' 的计划">'+summary+'</summary>'+editor+recap+'</details>';
    return '<div class="training-member">'+summary+recap+'</div>';
  }
  const body='<div class="training-members'+(rows.length>=4?' training-many':'')+'">'+rows.map(playerPlan).join('')+'</div>';
  return '<section class="stack training-room"><div class="training-banner"><div><h1>训练馆</h1><small>'+rows.length+' 名球员</small></div>'+portrait(rows[0].athlete.id)+'</div>'+dialogue+
    (editing?'<form id="training-form" class="stack">'+quick+body+'<div class="training-confirm">'+(showCost?'<span>预计训练费 <b data-training-cost>'+estimate+' TST</b></span>':'')+
      '<button type="submit" class="primary">'+(tutorial?'开始首次训练':'确认本周计划')+'</button></div></form>':body+actions)+'</section>';
}

export function focusOptions(direction, focus) {
  return opt(Object.keys(TRAINING_DIRECTIONS[direction].focuses).map(key => [key,trainingName(key)]),focus);
}

export function rosterPeople(trial, {query='',category=''}={}) {
  const matches = trainingRows(trial).filter(row => row.athlete.name.toLowerCase().includes(query.toLowerCase()) &&
    (!category || (category==='reserve' ? !row.assigned.length : [...row.assigned,...row.fixtureCategories].includes(category))));
  return matches.map(row=>`<li>${playerButton(row,'athlete')}</li>`).join('') || '<li>没有符合筛选的球员。</li>';
}

export function rosterView(trial, {query='',category=''}={}) {
  return `<section class="card stack"><h2>全部球员</h2><form id="roster-filter" class="form-row" role="search">
    <label>姓名<input type="search" name="query" value="${html(query)}"></label>
    ${selection('category','已安排项目',opt([['','全部项目'],...(trial.state.program?.operations?[['reserve','未分配后备']]:[]),...Object.entries(labels)],category))}</form>
    <ul class="player-choices" id="roster-people">${rosterPeople(trial,{query,category})}</ul></section>`;
}

export function athleteView(trial, id, from='roster') {
  const prizes=personalPrizeHistory(trial.state,id);
  const row = trainingRows(trial).find(item => item.athlete.id === id) ?? publicAthlete(trial,id);
  if (!row) return rosterView(trial);
  const { athlete } = row;
  const body = readAthleteBody(athlete,row.retired?.retiredAtWeek ?? trial.state.clock.absoluteWeek);
  const record = athleteCareer(trial,row);
  const matchRows = record.appearances.map(entry => `<li><b>${html(entry.edition.name)} · ${html(labels[entry.project.category])}</b> · ${html(entry.placement)}
    ${entry.confirmed ? '' : ' · 待确认'}${entry.matches.map(match => `<p>${html(match.round)} · ${html(match.opponent ?? outcomes[match.slot.status] ?? '空缺')} · ${html(match.slot.outcome?.playedScore?.games.map(game => game.join(':')).join(' / ') || '无已完成局分')}</p>`).join('')}</li>`).join('') +
    record.teamAppearances.map(match => `<li><b>${html(match.edition.name)} · ${html(labels[match.category])}</b> · ${html(match.opponent)} ·
      ${html(outcomes[match.outcome.kind] ?? '已裁决')}${match.outcome.winnerParticipantId ? (match.won ? ' · 胜' : ' · 负') : ''}
      <p>${html(match.outcome.playedScore?.games.map(game => game.join(':')).join(' / ') || '无已完成局分')}</p></li>`).join('');
  return `${btn('nav',({world:'返回羽坛',ranking:'返回排名',roster:'返回阵容'})[from],'quiet',`data-tab="${from}"`)}<section class="card stack"><h1>${membersWithPortraits(trial,[id],true)}</h1>
    <p>${body.ageYears} 岁 · ${(body.heightMm/10).toFixed(1)} cm · ${athlete.hand === 'left' ? '左手' : '右手'}${row.retired ? ' · 已退役' : ''}</p>${row.condition ? conditionView(row) : ''}
    <p>擅长项目 · ${html(row.specialties.map(key => labels[key]).join('、') || '暂无记录')}</p>
    <p>俱乐部项目 · ${html(row.assigned.map(key => labels[key]).join('、') || '暂未分配')}</p>
    ${row.fixtureCategories.length ? `<p>测试出场项目 · ${html(row.fixtureCategories.map(key => labels[key]).join('、'))}</p>` : ''}
    <p>搭档 · ${html(row.pairs.map(pair => labels[pair.category]+' '+pair.partner).join('、') || '暂无组合')}</p></section>
    <details class="card" open><summary>专项能力</summary>${ATTRIBUTE_KEYS.map(key => `<div class="rating"><span>${html(trainingName(key))}</span><b>${athlete.ratings[key].toFixed(1)}</b></div>`).join('')}</details>
    <details class="card"><summary>成长与训练记录</summary><ul class="fact">${record.history.toReversed().map(change => `<li>${html(labelWeek(change.week))} ·
      ${html(change.plan ? TRAINING_DIRECTIONS[change.plan.direction].label+'／'+trainingName(change.plan.focus) : '未安排专项')} · ${change.matchCount} 场
      <p class="muted">${html(Object.entries(change.changes).filter(([,value]) => value.delta !== 0).map(([key,value]) => trainingName(key)+' '+(value.delta > 0 ? '+' : '')+value.delta.toFixed(3)).join('、') || '能力维持')}</p></li>`).join('') || '<li>暂无已确认周报。</li>'}</ul></details>
    <details class="card"><summary>生涯赛事与对手</summary><p class="muted">${html(record.opponents.length ? '交手记录 · '+record.opponents.join('、') : '暂无真实比赛对手。')}</p>
      <ul class="fact">${matchRows || '<li>暂无真实赛事记录。</li>'}</ul></details>
    <details class="card"><summary>当前与最高排名</summary><ul class="fact">${record.rankings.map(rank => `<li>${html(labels[rank.category])} · 当前 ${rank.current?.position ?? '暂无'} · 生涯最高 ${rank.best?.position ?? '暂无'}</li>`).join('') || '<li>暂无已发布的有效排名。</li>'}</ul></details>
    ${record.awards.length ? `<details class="card"><summary>个人比赛奖金</summary><ul class="fact">${record.awards.map(award =>
      `<li>${html(labelWeek(award.at.absoluteWeek))} · ${html(award.currency)} ${(award.amountMinor/100).toFixed(2)} · ${html(award.matchId)}</li>`).join('')}</ul></details>` : ''}
    ${prizes.length ? `<details class="card"><summary>赛事奖金账簿</summary><ul class="fact">${prizes.map(prize=>
      `<li>${html(labelWeek(prize.week))} · ${html(prize.name)} · ${prize.amount.toLocaleString('zh-CN')} ${html(prize.currency)}</li>`).join('')}</ul></details>` : ''}
    ${athleteLegacyView(trial,id)}`;
}

export function rankingView(trial, category) {
  const ranking = readRanking(trial.state, category, { athleteIds: managed(trial) });
  const members=new Map(trainingRows(trial).map(row=>[row.athlete.id,row]));
  const rankPerson=id=>{
    const own=members.get(id);
    const person=own??publicAthlete(trial,id);
    return person?playerButton(person,'athlete',{extra:'data-from="ranking"',showAssigned:Boolean(own)}):membersWithPortraits(trial,[id]);
  };
  const row = entry => `<li class="rank-row"><strong>${entry.position ?? '—'}</strong><span>${entry.athleteIds.map(rankPerson).join('')}${entry.change ? ` <small>(${entry.change > 0 ? '+' : ''}${entry.change})</small>` : ''}</span><b>${entry.points ?? '无积分'}</b></li>`;
  return `${heading('世界排名',isWorldTrial(trial)?'年度生涯 · 试验规程':'隔离测试榜')}${isWorldTrial(trial)?btn('nav','羽坛球员与资讯','soft','data-tab="world"'):''}${`<div class="ranking-tabs" aria-label="排名项目">${CATEGORIES.map(key => btn('rank',labels[key],'soft',
    `data-category="${key}" aria-pressed="${key === category}"`)).join('')}</div>`}
    <div class="grid wide-grid"><section class="card stack"><h2>前十名</h2>${ranking?.top.length ?
      `<p class="muted">${html(labelWeek(ranking.week))}发布</p><ul class="fact">${ranking.top.map(row).join('')}</ul>` :
      '<p class="muted">暂无计分名次。计分赛事确认后将在下一周发布。</p>'}</section>
    <section class="card stack"><h2>我的球员与组合</h2>${ranking?.managed.length ?
      `<ul class="fact">${ranking.managed.map(entry => {
        const history = readRankingCareer(trial.state, category, entry.entrantId, ranking.week);
        return row(entry) + (history?.best ? `<li><small>生涯最高第 ${history.best.position} 名</small></li>` : '');
      }).join('')}</ul>` : '<p class="muted">本项目暂无我的球员或组合。</p>'}</section></div>`;
}

function scoreCard(names, score, outcome, winner) {
  const games = score?.games ?? [];
  const partial = score?.currentPoints ?? score?.points;
  const lines = games.length < 3 && !score?.complete && partial?.some(Boolean) ? [...games,partial] : games;
  return `<div class="score-card"><small>${html(outcomes[outcome] ?? phases[outcome] ?? (score ? '比赛记录' : '待比赛'))}</small>
    ${names.map((name, side) => `<div class="score-line"><span>${name.map(html).join('<br>')}${winner === side ? ' <b>胜</b>' : ''}</span>
      ${Array.from({length:3},(_,i) => {
        const points = lines[i];
        return points && i < games.length && points[side] > points[1-side] ? `<strong>${points[side]}</strong>` : `<i>${points?.[side] ?? '—'}</i>`;
      }).join('')}</div>`).join('')}</div>`;
}

function resultView(trial, project, mode = 'mine') {
  const { result, settlement, matches, mine, name, paths } = projectPresentation(trial,project.id);
  if (!result) return '';
  const card = slot => `<article class="stack"><small>${html(roundLabel(result,slot.stageKey,slot.round))}</small>${scoreCard(
    slot.participantIds.map(id => paths.get(id)?.athletes.map(row => row.name) ?? [id ? name(id) : '空缺／待定']),
    slot.outcome?.playedScore,slot.outcome?.kind ?? slot.status,slot.winner === null ? -1 : slot.participantIds.indexOf(slot.winner))}</article>`;
  const own = result.status === 'complete' ? `<div class="card stack" data-my-result><div class="between"><b>我方赛果</b>${badge(settlement ? '已确认' : '待确认',!settlement)}</div>
      ${mine.map(row => { const credit = settlement?.credits.find(item => item.entrantId === row.path.participant.entrant.id);
        return `<p>${html(row.name)} · <strong>${html(row.placement)}</strong>${credit ? ` · ${credit.points} 分` : ''}</p>`;
      }).join('') || '<p>我方未参赛。</p>'}${!result.champion ? '<p>本项目无有效冠军。</p>' : ''}</div>` : '';
  const ownIds = new Set(mine.flatMap(row => row.matches.map(match => match.slot.key)));
  const scoped = mode === 'mine' ? matches.filter(slot => slot.decided && ownIds.has(slot.key)) : matches.filter(slot => slot.decided);
  const inputName = input => ({ entrant:'直接入签',bye:'轮空',vacancy:'空缺','group-rank':`${input.groupKey} 小组第 ${input.rank} 名`,winner:'前序胜者' })[input.kind] ?? '待定来源';
  const draw = result.stages.map(stage => `<details><summary>${html(stage.kind === 'group' ? '小组赛' : stage.key.includes('qual') ? '资格赛' : '正赛')} · ${stage.rounds.length} 轮</summary>
    ${stage.rounds.map(round => `<div class="card"><h4>${html(roundLabel(result,stage.key,round.number))}</h4><ul class="fact">${round.slots.map(slot =>
      `<li>${slot.participantIds.map((id,i) => html(id ? name(id) : inputName(slot.inputs[i]))).join(' 对 ')} · ${html(outcomes[slot.outcome?.kind ?? slot.status] ?? (slot.decided ? '已裁决' : '待赛'))}</li>`).join('')}</ul></div>`).join('')}</details>`).join('');
  return `${own}<div class="buttons" role="group" aria-label="赛果视图">${[['mine','我方赛果'],['all','全部赛果'],['draw','完整签表']].map(([key,label]) =>
    btn('result-mode',label,'soft',`data-id="${html(project.id)}" data-mode="${key}" aria-pressed="${mode === key}"`)).join('')}</div>
    ${mode === 'draw' ? draw : `<div class="score-list">${scoped.map(card).join('') || '<p class="muted">暂无本视图的已裁决赛果。</p>'}</div>`}`;
}

const entryLabels={pending:'待录取',waitlisted:'候补',accepted:'已录取',locked:'已报名',withdrawn:'已退赛',rejected:'未录取'};
const levelLabels={local:'地方赛',regional:'区域赛',national:'全国赛',continental:'洲际赛',
  'future-series':'未来系列赛','international-series':'国际系列赛','international-challenge':'国际挑战赛',
  'world-tour-finals':'巡回赛总决赛'};

function projectView(trial, edition, project, mode) {
  const { state, profile } = trial;
  const world = isWorldTrial(trial);
  const current = edition.absoluteWeek === state.clock.absoluteWeek;
  const apps = registrationMenu(trial,edition,project);
  const entries = state.registration.entries.filter(row => row.application.projectId === project.id);
  const own = entryStatus(trial,edition,project);
  const phase = readIndividualProject(state,project.id)?.phase;
  const complete = completeProject(phase);
  const next = current && (world ? playerMatchAction(trial,project.id) : projectAction(state,project.id));
  const application = apps.find(row => !entries.some(entry => entry.application.entrant.id === row.entrant.id)) ?? apps[0];
  const gate = current && application && eligibility(state,application,profile.source.context);
  const bits = `data-id="${html(project.id)}"`;
  const operations = state.program?.operations;
  const choices = operations && current && (!phase || phase === 'unpublished') ? worldEntryChoices(trial,edition,project) : [];
  const currentDraw=next?readIndividualResults(state,project.id):null;
  const pending = slotsOf(currentDraw).find(slot => slot.key === next?.slotKey);
  const round = pending && roundLabel(currentDraw,pending.stageKey,pending.round);
  const matchup=pending?.participantIds.map(id=>currentDraw.paths.find(row=>row.participant.id===id)?.athletes.map(row=>row.name).join('／'));
  const stateLabel = phases[phase] ?? (own.entries.length ? '报名处理中' : choices.length || gate?.status === 'eligible' ? '可报名' : own.window);
  const activeMatchIds = new Set(operations && current && !complete ? state.draws.filter(draw => draw.plan.projectId === project.id)
    .flatMap(draw => Object.values(draw.matches)).filter(match => !match.decided)
    .flatMap(match => match.task.entries.map(row => row.id)) : []);
  const actions = [];
  if (current && !complete) {
    if (!world && next?.type === 'publish-draw') actions.push(btn('project','发布签表','primary',bits));
    if (!world && next?.type === 'confirm-groups') actions.push(btn('project','确认小组排名','primary',bits));
    if (next?.type === 'match' || world && ['publish-draw','confirm-groups'].includes(next?.type) && own.entries.some(row=>row.status==='locked')) {
      const live = ['advance','ruling'].includes(next.action?.kind);
      actions.push(btn('watch',live ? '继续观赛' : '观赛','primary',bits),btn('simulate-match','模拟单场','soft',bits),
        btn('simulate-project','模拟整个项目','soft',bits));
    }
    if (choices.length) actions.push(btn('entry-picker','选择阵容并查看费用',actions.length?'soft':'primary',bits));
    if (!operations && !next && (world ? selectableProject(trial,edition,project) : entryActions(state,apps).length)) {
      actions.push(btn('register',entries.length ? '继续处理报名' : '报名并确认签位','primary',bits));
    }
    if (!world && !next && phase === 'unpublished' && entries.length) actions.push(btn('field-review','确认参赛人数','soft',bits));
  }
  const result = resultView(trial,project,mode);
  return `<article class="event-project" data-project="${html(project.id)}"><div class="event-project-heading">
    <h3>${labels[project.category]}</h3><div>${round ? badge(round,true) : ''}${badge(stateLabel)}</div></div>
    ${own.entries.length ? `<ul class="event-entrants" aria-label="我方报名">${own.entries.map(row=>{
      const participantId = row.participant?.id;
      const withdraw = operations && current && !complete && row.status==='locked' && !activeMatchIds.has(participantId);
      return `<li><div><strong>${html(nameOf(trial,row.athleteIds))}</strong> ${badge(entryLabels[row.status] ?? row.status)}</div>
        ${withdraw ? btn('club-withdraw','退出报名','event-quiet',bits+` data-participant="${html(participantId)}"`) : ''}</li>`;
    }).join('')}</ul>` : '<p class="event-entry-note">我方未报名</p>'}
    ${current && !phase && !choices.length && !own.entries.length ? `<p class="event-entry-note">${gate?.status === 'needs-confirmation' ? '需确认伤病参赛' : gate?.status === 'eligible' ? '请选择参赛阵容' : own.window==='报名开放' ? '暂无符合资格的阵容' : html(own.window)}</p>` : ''}
    ${matchup?.every(Boolean)?`<p class="event-matchup">${matchup.map(html).join(' <small>对</small> ')}</p>`:''}
    ${actions.length ? `<div class="event-actions" aria-label="比赛操作">${actions.join('')}</div>` : ''}
    ${result ? `<details class="event-results"${mode || complete ? ' open' : ''}><summary>赛果与签表</summary>${result}</details>` : ''}</article>`;
}

export function eventsView(trial, filter = {}, modes = new Map()) {
  const { state } = trial;
  const week = state.clock.absoluteWeek;
  const season = describeWeek(week).season;
  const chosenSeason = Number(filter.season) || season;
  const world = isWorldTrial(trial);
  const time = filter.time || 'current';
  const all = scheduleFor(trial,chosenSeason);
  const schedule = all.filter(row => !filter.kind || (filter.kind === 'individual') === (row.kind === 'individual'))
    .filter(row => (!filter.level || row.level===filter.level) && (!filter.region || row.venue.confederation===filter.region) &&
      (!filter.category || row.projects.some(project=>project.category===filter.category)))
    .filter(row => time === 'year' || (time === 'current' ? row.absoluteWeek === week :
      time === 'future' ? row.absoluteWeek > week && row.absoluteWeek <= week+8 : row.absoluteWeek < week));
  const ordered = time==='past' ? [...schedule].reverse() : schedule;
  const step = weekAction(state);
  const obligations = state.registration.entries.filter(row => row.absoluteWeek>=week && row.status==='locked' &&
    row.athleteIds.some(id=>managed(trial).includes(id)));
  const settlement = step.type === 'ranking' && step.action.kind.startsWith('settle');
  const pending=pendingPlayerProjects(trial);
  const card = edition => {
    const current = edition.absoluteWeek === week;
    const team = edition.kind !== 'individual' && readTeamEdition(state,edition.id);
    const teamEntry=current && edition.kind!=='individual' && worldTeamEntry(trial,edition);
    const tie = team && Object.values(team.ties ?? {})[0];
    const mine = state.registration.entries.filter(row => row.editionId===edition.id && ['locked','accepted','pending','waitlisted'].includes(row.status) &&
      row.athleteIds.some(id=>managed(trial).includes(id)));
    const myProjects = new Set(mine.map(row=>row.application.projectId));
    const projects = edition.projects.filter(project=>!filter.category||project.category===filter.category)
      .toSorted((a,b)=>Number(myProjects.has(b.id))-Number(myProjects.has(a.id)));
    const projected = projects.map(project=>projectView(trial,edition,project,modes.get(project.id))).join('');
    const level = edition.levelName ?? levelLabels[edition.level] ??
      (edition.level.startsWith('super-') ? '超级 '+edition.level.slice(6) : edition.level);
    return `<section class="card event-edition" data-edition="${html(edition.id)}"><header class="event-heading">
      <div><p class="eyebrow">${html(level)} · ${edition.kind === 'individual' ? '个人赛' : '团体赛'}</p>
      <h2>${html(edition.name)}</h2><p>${html(labelWeek(edition.absoluteWeek))} · ${html(edition.venue.name)}</p></div>
      ${badge(current ? '本周' : edition.absoluteWeek > week ? '未开始' : '历史',current)}</header>
      ${current || time==='past' ? '' : `<p class="event-future">报名截止 · ${html(labelWeek(edition.entryCloseWeek))}${myProjects.size ? ` · 我方 ${myProjects.size} 项` : ''}</p>`}
      ${team ? `<div class="event-project"><div class="event-project-heading"><h3>团体对抗</h3>
        ${badge(phases[team.phase] ?? team.phase)}${team.finish ? badge(state.rankings.settlements.some(row => row.id === edition.id) ? '已确认' : '待确认',true) : ''}</div>
        ${current && !team.finish && !team.resolution ? `<div class="event-actions">${btn('team','查看阵容与对抗','primary',`data-id="${html(edition.id)}"`)}</div>` : ''}
        ${tie?.outcome?.wins ? `<strong>团体比分 ${tie.outcome.wins.join(' : ')}</strong>` : ''}
        ${tie?.children.length ? `<details class="event-results"><summary>对抗赛果</summary><div class="score-list">${tie.children.map(child => child.result?.outcome ?
          scoreCard(tie.lineups.map(row => athleteNames(trial,row.lineup[child.index])),child.result.outcome.playedScore,
            child.result.outcome.kind,child.result.task.participantIds.indexOf(child.result.outcome.winnerParticipantId)) :
          `<p>${labels[child.category]} · ${html(outcomes[child.status] ?? '待开赛')}</p>`).join('')}</div></details>` : ''}</div>`
        : teamEntry ? `<div class="event-project"><div class="event-project-heading">
          <h3>${teamEntry.kind==='club-team'?'俱乐部阵容':'国家队征召'}</h3>
          ${badge(teamEntry.entered?'已参加':teamEntry.canEnter?'可参赛':'等待资格')}</div>
          ${teamEntry.lineup?.length ? `<ul class="event-entrants">${teamEntry.lineup.map((ids,i)=>
            `<li><strong>${labels[edition.team.lineup[i]]}</strong><span>${html(nameOf(trial,ids))}</span></li>`).join('')}</ul>` :
            `<p class="event-entry-note">${html(teamEntry.reason ?? '本周没有完整合资格阵容。')}</p>`}
          ${teamEntry.reason && teamEntry.lineup?.length ? `<p class="event-entry-note">${html(teamEntry.reason)}</p>` : ''}
          ${teamEntry.travelCost > 0 ? `<p class="event-entry-note">预计参赛费用 ${(teamEntry.travelCost / 100).toFixed(2)}</p>` : ''}
          ${teamEntry.canEnter && !teamEntry.entered ? `<div class="event-actions">${btn('world-team-enter',
            teamEntry.kind==='club-team'?'确认阵容并参赛':'接受征召','primary',`data-id="${html(edition.id)}"`)}</div>` :
            teamEntry.entered ? btn('team','进入团体赛事','primary',`data-id="${html(edition.id)}"`) : ''}</div>`
        : current ? projected : `<details class="event-results"><summary>${time==='past'?'查看项目及赛果':'查看比赛项目'}</summary>${projected || '<p class="event-entry-note">团体安排将在赛事周显示。</p>'}</details>`}
      ${current ? `<details class="event-rules"><summary>赛事与报名信息</summary><p>报名截止 · ${html(labelWeek(edition.entryCloseWeek))}${edition.eligibility.rankingDateWeek ?
        ' · 截止榜为第 '+edition.eligibility.rankingDateWeek+' 周' : ''}</p></details>` : ''}</section>`;
  };
  return `<div class="event-page-heading">${heading('赛事',labelWeek(week))}
    <p class="eyebrow">${world ? '年度赛历' : '测试赛程'}</p></div>
    <div class="event-tabs event-tabs-full" role="group" aria-label="赛事时间">${[['current','本周'],['future','近期'],['year','全年'],['past','历史赛果']].map(([id,label])=>
      btn('events-time',label,'soft',`data-time="${id}" aria-pressed="${time===id}"`)).join('')}</div>
    <div class="event-utilities"><details><summary>筛选赛历</summary>
      <form id="schedule-filter" class="form-row">${selection('kind','赛事分类',opt([['','全部'],['individual','个人赛'],['team','团体赛']],filter.kind))}
      ${selection('category','项目',opt([['','全部'],...Object.entries(labels)],filter.category))}
      ${selection('level','等级',opt([['','全部'],...[...new Set(all.map(edition=>edition.level))].map(key=>[key,levelLabels[key]??key.replace('super-','超级 ')])],filter.level))}
      ${selection('region','地区',opt([['','全部'],...Object.entries({asia:'亚洲',europe:'欧洲',africa:'非洲',oceania:'大洋洲',americas:'美洲'})
        .filter(([id])=>all.some(row=>row.venue.confederation===id))],filter.region))}
      ${world ? selection('season','赛季',opt(Array.from({length:season},(_,i)=>[String(i+1),`第 ${i+1} 赛季`]),String(chosenSeason))) : ''}</form></details>
      <details><summary>我方计划 ${obligations.length || ''}</summary>${obligations.length ? `<ul class="fact">${obligations.map(row=>
        `<li>${html(scheduleFor(trial,describeWeek(row.absoluteWeek).season).find(edition=>edition.id===row.editionId)?.name ?? labels[row.category])} · ${labels[row.category]} · ${html(labelWeek(row.absoluteWeek))}</li>`).join('')}</ul>` : '<p>暂无已确认的参赛安排。</p>'}</details></div>
    ${time==='current' && settlement ? `<section class="card event-next"><strong>已有项目完赛</strong>${btn('settle-events','更新已确认赛果','soft')}</section>` : ''}
    ${ordered.length ? ordered.map(card).join('') : `<section class="card"><p>${time==='current' ? '本周暂无符合筛选的赛事。' : '此筛选暂无赛事。'}</p></section>`}
    ${time==='current' && !currentPublication(trial) && !world ? `<section class="card event-next"><strong>本周报名排名</strong>${btn('week','发布本周排名','soft')}</section>` : ''}
    ${time==='current' && world ? `<div class="event-week">${pending.length?'<small>我方还有 '+pending.length+' 个项目待赛</small>':''}${btn('world-week','完成本周并推进','primary')}</div>` : ''}`;
}

export function worldView(trial, filter={}) {
  const { athletes,associations }=career(trial).entities;
  const names=new Map(associations.map(row=>[row.id,row.name]));
  const rows=athletes.filter(row=>(!filter.association || filter.association===row.associationId) &&
    (!filter.query || row.name.toLowerCase().includes(filter.query.toLowerCase())) &&
    (!filter.status || filter.status===row.status));
  const news=worldNews(trial);
  return `${heading('羽坛',labelWeek(trial.state.clock.absoluteWeek))}
    <details class="card"${news.length ? ' open' : ''}><summary>羽坛通讯</summary><ul class="fact">${news.map(row=>
    `<li>${html(labelWeek(row.week))} · ${html(row.message)}</li>`).join('') || '<li>赛事及赛季名册确认后才会出现记录。</li>'}</ul></details>
    <form id="world-filter" class="card stack" role="search"><label>球员姓名<input type="search" name="query" value="${html(filter.query ?? '')}"></label>
    <div class="form-row">${selection('association','协会',opt([['','全部协会'],...associations.map(row=>[row.id,row.name])],filter.association))}
    ${selection('status','球员状态',opt([['','全部状态'],['active','现役'],['retired','已退役']],filter.status))}</div>
    <button type="submit" class="soft">筛选球员</button></form><section class="card"><ul class="fact">${rows.map(row=>
      `<li class="between"><div>${membersWithPortraits(trial,[row.id],true)}<p class="muted">${html(names.get(row.associationId))} · ${row.status==='retired'?'已退役':'现役'}</p></div>
      ${btn('athlete','球员档案','soft',`data-id="${html(row.id)}" data-from="world"`)}</li>`).join('') || '<li>暂无符合查询的球员。</li>'}</ul></section>${worldLegacyView(trial)}`;
}

export function soundControls({ settings, ready }, voiceId) {
  const names = [['en-female','英语女声'],['zh-female','普通话女声'],['off','关闭播报']];
  return `<div class="stack"><div class="buttons">${btn('audio-enable',ready ? '声音已启用' : '启用声音','soft',ready ? 'disabled' : '')}
    ${btn('audio-disable','全部静音','soft',settings.enabled ? '' : 'disabled')}</div>
    <label>裁判语音<select id="${voiceId}" data-sound-voice>${opt(names,settings.voice)}</select></label>
    <div class="grid settings-grid">${Object.entries(soundChannels).map(([key,label]) => `<label>${html(label)}
      <input type="range" min="0" max="100" step="1" value="${settings.levels[key]}" data-sound-level="${key}"></label>`).join('')}</div></div>`;
}

export function watchView(trial, selection, projection, sound) {
  const { initial, match, members } = projection;
  const games = initial?.score.games ?? [];
  const doubles = initial?.players.length === 4;
  const side = members.findIndex(ids => ids.some(id => managed(trial).includes(id)));
  const medical = initial && readMedical(trial.state,initial);
  const interval = Boolean(initial?.interval);
  const canAdjust = !medical && interval && side !== -1 && initial.tactics[side].mode === 'manual';
  const applied = canAdjust && career(trial).settlement.receipts.some(({ command }) => command.type === 'set-match-tactic' &&
    command.matchId === initial.matchId && command.seq === initial.seq && command.side === side);
  return `${btn('nav','返回赛事','quiet','data-tab="events"')}
    <section class="card stack live-match"><div class="between"><h1>${html(projection.title)}</h1>${badge(interval ? '间歇' : initial ? '比赛中' : '就绪')}</div>
      <div class="live-scoreboard" aria-label="比赛计分板">
        <span class="visually-hidden" id="watch-score">${(initial?.score.points ?? [0,0]).join(' : ')}</span>
        <div class="live-scorehead"><span>球员</span><span>局</span><span>分</span></div>
        ${members.map((ids,index)=>`<div class="live-scoreline" data-live-side="${index}">
          <span class="live-team"><i aria-label="发球方" ${initial?.score.server===index?'':'hidden'}></i>
          <span>${membersWithPortraits(trial,ids,selection.team)}</span></span>
          <output data-live-games>${initial?.score.gameWins[index]??0}</output>
          <output data-live-points>${initial?.score.points[index]??0}</output></div>`).join('')}
      </div>
      <p class="muted" id="watch-games">${games.length ? '已结束局分 · ' + games.map(pair => pair.join(' : ')).join(' / ') : '三局两胜 · 15 分制'}</p>
      ${canAdjust ? `<form id="tactics" class="stack"><label>间歇战术<select name="template" aria-label="间歇战术" ${applied ? 'disabled' : ''}>${opt(doubles ?
        Object.keys(DOUBLES_PLANS).map(key => [key,({ rear:'后场持续进攻', front:'前场封网', pressure:'速度压迫', counter:'防守反击', rotate:'轮转进攻' })[key]]) :
        Object.entries(TACTIC_TEMPLATES).map(([key,row]) => [key,row.name]), doubles ? initial.plans[side] : initial.tactics[side].template)}</select></label>
        <button class="soft" type="submit" data-side="${side}" ${applied ? 'disabled' : ''}>${applied ? '已应用至后续比赛' : '应用至后续比赛'}</button></form>` : ''}
      <canvas class="court" id="court" aria-label="羽毛球场实时画面"></canvas>
      <div class="buttons"><button class="primary" id="watch-next" data-action="watch-next">${medical ? '确认间歇检查' :
        initial ? interval ? '继续下一段' : '继续比赛' : '进入比赛'}</button>
        ${btn('watch-pause','暂停')}${btn('simulate-match','模拟单场','soft',`data-id="${html(selection.id)}"`)}
        <select aria-label="播放速度" id="watch-speed"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></div>
      ${medical?.injuries.length ? `<p id="medical-review">医疗检查 · ${medical.injuries.map(row => html(nameOf(trial,[row.athleteId]))+' '+html(row.region)).join(' / ')}</p>
        <p>${medical.mustRetire ? '按当前伤病规程必须终止相关球员的比赛。' : '检查允许继续比赛，可在确认后继续或选择退赛。'}</p>
        ${!medical.mustRetire && medical.injuries.some(row => row.side === side) ?
          btn('medical-retire','确认伤退','quiet',`data-side="${side}"`) : ''}` : ''}
      ${match?.outcome ? `<p>${html(outcomes[match.outcome.kind] ?? match.outcome.kind)}</p>` : ''}
      <p data-art-status hidden></p><details><summary>观赛设置</summary><select data-action="visual-mode" aria-label="比赛画面" hidden>
        <option value="pixel">像素画面</option><option value="classic">经典画面</option></select>${soundControls(sound,'watch-voice')}</details>
    </section>`;
}

export function teamView(trial, id, next) {
  const team = readTeamEdition(trial.state,id);
  const tie = Object.values(team.ties ?? {})[0];
  return `${btn('nav','返回赛事','quiet','data-tab="events"')}${heading(team.edition.name,'团体赛')}
    <section class="card stack"><h2>出场顺序</h2>
      <ul class="fact">${team.edition.team.lineup.map((category,index) => `<li><b>${labels[category]}</b> ·
        ${tie?.lineups.every(Boolean) ? html(tie.lineups.map(row => nameOf(trial,row.lineup[index])).join(' 对 ')) : '等待提交阵容'} ·
        ${html(outcomes[tie?.children[index]?.status] ?? (tie?.children[index]?.status === 'decided' ? '完赛' : '待进行'))}</li>`).join('')}</ul>
      ${next?.action.kind === 'child' ? `<div class="buttons">${btn('watch','观赛','primary',`data-id="${html(id)}" data-team="true"`)}
        ${btn('simulate-match','模拟单场','soft',`data-id="${html(id)}" data-team="true"`)}
        ${btn('simulate-project','模拟完整对抗','soft',`data-id="${html(id)}" data-team="true"`)}</div>` :
      next ? btn('team-next',next.action.kind === 'publish' ? '发布团体签表' : next.action.kind === 'confirm-tie' ? '确认团体赛果' : '确认并锁定阵容','primary') :
      '<p>团体赛事已结束，赛果可在赛事页查看。</p>'}
    </section>`;
}

export function watchProjection(trial, selection) {
  if (selection.team) {
    const record = readTeamEdition(trial.state,selection.id);
    const tie = record.ties && Object.values(record.ties)[0];
    const child = tie?.children[selection.child ?? tie.children.find(row => !['decided','not-held'].includes(row.status))?.index];
    const match = child?.result;
    return { title: labels[child?.category] ?? record.edition.name, match,
      initial: matchBoundary(trial.state,match?.task.id), members: tie?.lineups.map(row => row?.lineup[child.index] ?? []) ?? [[],[]],
      terminal: !child || ['decided','not-held'].includes(child.status) };
  }
  const result = readIndividualResults(trial.state,selection.id);
  const match = slotsOf(result).find(row => row.key === selection.slotKey);
  return { title: labels[result.category], match, initial: matchBoundary(trial.state,match?.taskId),
    members: match?.participantIds.map(id => result.paths.find(path => path.participant.id === id).participant.athleteIds) ?? [[],[]],
    terminal: !match || match.decided };
}

export function fileView(trial, hasSaved, others = [], sound = null) {
  return `${heading('生涯存档','竞技试玩')}${trial ? `<section class="card stack"><h2>${html(founder(trial).name)}</h2>
    <p>${html(labelWeek(trial.state.clock.absoluteWeek))} · 已确认 ${trial.session.sequence} 笔操作</p>
    ${btn('export','导出完整备份','primary')}${btn('retry','核对原操作')}${btn('reload','重读已确认生涯')}</section>
    <details class="card" data-wardrobe hidden><summary>试玩球衣与徽章</summary>
      <form class="stack" id="wardrobe"><div class="between"><p class="muted">本地示例配色。协会队服按原创配色及国旗识别。</p><span data-club-mark></span></div>
        <div class="form-row"><label>球衣图案<select name="pattern" aria-label="球衣图案"></select></label>
        <label>徽章<select name="crest" aria-label="徽章"></select></label>
        <label>主色<input type="color" name="primary"></label><label>副色<input type="color" name="secondary"></label>
        <label>下装<select name="bottom" aria-label="下装"><option value="shorts">短裤</option><option value="skirt">运动裙</option></select></label>
        <label>球拍<select name="racket" aria-label="球拍"><option value="R01">青色</option><option value="R02">玫紫</option></select></label></div>
        <button class="primary" type="submit">保存球衣</button><output data-style-status aria-live="polite"></output>
      </form></details>` : ''}
    ${sound ? `<details class="card"><summary>声音与音量</summary>${soundControls(sound,'files-voice')}</details>` : ''}
    <section class="card stack"><h2>恢复或另开生涯</h2><p class="muted">完整备份可恢复到独立生涯槽。传输失败时请保留原文件。</p>
    ${btn('import','选择 .sdc 备份')}${btn('new','创建另一人生涯','quiet')}${!trial && hasSaved ? btn('resume','继续存档','primary') : ''}</section>
    ${others.length ? `<section class="card stack"><h2>其它本地生涯</h2>${others.map(row =>
      btn('open-slot',row.name,'soft',`data-slot="${html(row.slot)}"`)).join('')}</section>` : ''}`;
}
