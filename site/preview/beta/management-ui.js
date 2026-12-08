import { COACH_ROLES, FACILITIES, clubContracts, managementForecast, managementOf, managementQuotes,
  quoteRelease, quoteRenewal, retiredCoachOffers } from '../../src/athletics-preview/management.js';
import { describeWeek } from '../../src/core/time.js';
import { lockedWorldTeamAthletes } from '../../src/world/teams.js';
import { btn, html } from './ui-parts.js';

const money=value=>`${value.toLocaleString('zh-CN')} TST`;
const seasonWeek=week=>{
  const {season,weekOfSeason}=describeWeek(week);
  return `第${season}季 · 第${weekOfSeason}周`;
};
const dispatch=(kind,label,{key,choice,years,disabled=false,style='soft'}={})=>btn('club-management',label,style,
  `data-kind="${kind}"${key?` data-key="${html(key)}"`:''}${choice?` data-choice="${html(choice)}"`:''}${years?` data-years="${years}"`:''}${disabled?' disabled':''}`);
const termButtons=(kind,key,range,choice)=>
  `<div class="buttons">${range.map(years=>dispatch(kind,`${years} 年`,{key,choice,years})).join('')}</div>`;

export function managementCommandFromDataset({kind,key,choice,years}) {
  const type='club-management-'+kind;
  switch (kind) {
    case 'enable': case 'sponsor': return {type};
    case 'renew': return {type,contractId:key,years:Number(years)};
    case 'release': return {type,contractId:key};
    case 'hire': case 'dismiss': return {type,role:key};
    case 'hire-retired': return {type,athleteId:key};
    case 'upgrade': return {type,facility:key};
    case 'endorse': return {type,subjectId:key,brand:choice,years:Number(years)};
    case 'end-endorsement': case 'product': return {type,subjectId:key};
    default: throw new RangeError('未知经营操作');
  }
}

export function managementNotice(state) {
  const crisis=managementOf(state)?.crisis;
  if (crisis?.ended) return `<section class="card stack"><h2>俱乐部生涯结束</h2><p>${html(seasonWeek(crisis.ended.week))}结算后资金仍不足。历史可查看，也可导出备份。</p>
    ${btn('nav','生涯存档','soft','data-tab="files"')}</section>`;
  if (crisis?.deadline) return `<section class="card stack"><h2>四周自救期</h2><p>在${html(seasonWeek(crisis.deadline))}前恢复可用资金，并准备好下一周工资和维护费。</p>
    ${btn('nav','查看经营','soft','data-tab="club"')}</section>`;
  return '';
}

function termView(state,contract,contracts) {
  const week=state.clock.absoluteWeek;
  const athlete=state.development.career.entities.athletes.find(row=>row.id===contract.athleteId);
  const follow=contracts.find(row=>row.athleteId===contract.athleteId && row.startsAtWeek===contract.endsAtWeek);
  const quote=quoteRenewal(state,contract);
  const release=quoteRelease(state,contract);
  const locked=lockedWorldTeamAthletes(state).has(athlete.id) || state.registration.entries.some(row=>row.absoluteWeek>=week &&
    ['pending','accepted','waitlisted','locked'].includes(row.status) && row.athleteIds.includes(contract.athleteId));
  const renew=contract.endsAtWeek-week<=52 && !follow;
  const successor=state.program.legacy?.lineage?.some(row=>row.athleteId===athlete.id);
  return `<article class="card stack"><div class="between"><h3>${html(athlete.name)}</h3><span>${money(contract.salaryMinor)}/周</span></div>
    <p class="muted">${html(seasonWeek(contract.endsAtWeek))}到期${follow?' · 已续到'+html(seasonWeek(follow.endsAtWeek)):''}</p>
    ${renew?`<details><summary>续约 · ${money(quote.fee)}</summary><p>续约生效后每周 ${money(quote.salary)}</p>
      ${termButtons('renew',contract.id,[1,2,3,4,5])}</details>`:''}
    ${successor?'<small>传承球员只接受退役或合同到期。</small>':locked?'<small>已报名，退出相关赛事后才可解约。</small>':
      `<details><summary>提前解约 · ${money(release)}</summary><p>球员将退出该俱乐部及关联组合，过往赛果继续保留。</p>
        ${dispatch('release','确认解约',{key:contract.id})}</details>`}</article>`;
}

export function managementView(trial) {
  const {state}=trial;
  const {program}=state;
  if (!program?.operations || program.phase!=='ready') return '';
  const management=managementOf(state);
  if (!management) return `<section class="stack"><h2>俱乐部发展</h2>${dispatch('enable','开启俱乐部经营',{style:'primary'})}</section>`;
  if (management.crisis.ended) return managementNotice(state);

  const week=state.clock.absoluteWeek;
  const contracts=clubContracts(state);
  const {subjects,brands}=managementQuotes(state);
  const forecast=managementForecast(state);
  const retiredOffers=retiredCoachOffers(state);
  const coaches=Object.entries(COACH_ROLES).map(([role,coach])=>{
    const current=management.coaches[role];
    const disabled=Boolean(management.crisis.deadline);
    const offers=retiredOffers.filter(offer=>offer.role===role).map(offer=>
      `<div class="between"><div><b>${html(offer.name)}</b><p class="muted">退役球员 · ${offer.specialty} · ${money(offer.salary)}/周</p></div>
        ${dispatch('hire-retired',`聘请 · ${money(offer.hire)}`,{key:offer.athleteId,disabled})}</div>`).join('');
    return `<div class="between"><div><b>${coach.label}</b><p class="muted">${html(current?.name??coach.name)} · ${money(current?.salary??coach.salary)}/周${current?.specialty?' · '+current.specialty:''}</p></div>
      ${current?dispatch('dismiss','卸任',{key:role}):dispatch('hire',`聘请 · ${money(coach.hire)}`,{key:role,disabled})}</div>${offers}`;
  }).join('');
  const facilities=Object.entries(FACILITIES).map(([key,facility])=>{
    const level=management.facilities[key], next=facility.costs[level];
    return `<div class="between"><div><b>${facility.label} · Lv.${level+1}</b><p class="muted">${facility.purpose}</p></div>
      ${next?dispatch('upgrade',`升级 · ${money(next)}`,{key,disabled:Boolean(management.crisis.deadline)}):'<small>已满级</small>'}</div>`;
  }).join('');
  const offers=subjects.flatMap(subject=>subject.brands.map(brand=>
    `<details><summary>${html(subject.name)} · ${brand.label}</summary><p>${brand.category} · 每周 ${money(brand.quote)}</p>
      ${termButtons('endorse',subject.id,[1,2,3],brand.id)}</details>`));
  const liveDeals=management.deals.filter(row=>row.status==='active' && row.until>week);
  const liveProducts=management.products.filter(row=>row.until>week);
  return `<section class="stack"><h2>俱乐部发展</h2>${managementNotice(state)}
  <details><summary>球员合同</summary><div class="stack">
    ${contracts.filter(row=>row.startsAtWeek<=week && row.endsAtWeek>week).map(row=>termView(state,row,contracts)).join('')||'<p>创始球员由俱乐部培养，新秀签约后可在这里续约和解约。</p>'}
  </div></details>
  <details><summary>教练团队 · ${Object.keys(management.coaches).length}/4</summary><div class="stack">${coaches}</div></details>
  <details><summary>训练设施</summary><div class="stack">${facilities}<small>每周维护 ${money(forecast.maintenance)}</small></div></details>
  <details><summary>商业合作${offers.length?' · '+offers.length+' 份邀请':''}</summary><div class="stack">
    ${offers.join('')||'<p>取得正式赛事成绩后，可能收到原创品牌邀请。</p>'}
    ${liveDeals.map(row=>`<details><summary>${brands[row.brand].label} · ${money(row.weekly)}/周</summary><p>${html(seasonWeek(row.until))}到期</p>
      ${dispatch('end-endorsement',`终止合作 · ${money(row.weekly*4)}`,{key:row.id})}</details>`).join('')}
    ${subjects.reduce((sum,row)=>sum+row.value,0)>=8?dispatch('sponsor','更新赞助报价'):''}
  </div></details>
  <details><summary>授权周边</summary><div class="stack">
    ${subjects.some(row=>row.value>=3)&&!liveProducts.some(row=>row.subjectId===program.clubId)
      ?dispatch('product','推出俱乐部球衣 · 300 TST',{key:program.clubId}):''}
    ${subjects.filter(row=>row.value>=9 && row.members.length===1 && !liveProducts.some(product=>product.subjectId===row.id))
      .map(row=>dispatch('product',row.name+'签名纪念品 · 550 TST',{key:row.id})).join('')}
    ${liveProducts.map(row=>`<p>${row.name} · ${money(row.weekly)}/周 · ${html(seasonWeek(row.until))}到期</p>`).join('')}
    <small>获得相应赛事成绩后开放，分成随周自动入账。</small>
  </div></details></section>`;
}
