import { COACH_ROLES, FACILITIES, clubContracts, managementForecast, managementOf, managementQuotes,
  expiringContracts, quoteRelease, quoteRenewal, releaseLock, retiredCoachOffers, sponsorQuote } from '../../src/athletics-preview/management.js';
import { OPERATIONS_RATES } from '../../src/athletics-preview/operations.js';
import { describeWeek, WEEKS_PER_SEASON } from '../../src/core/time.js';
import { btn, html } from './ui-parts.js';
import { facilityArt } from './career-art.js';

const money=value=>`${value.toLocaleString('zh-CN')} TST`;
const seasonWeek=week=>{
  const {season,weekOfSeason}=describeWeek(week);
  return `第${season}季 · 第${weekOfSeason}周`;
};
const dispatch=(kind,label,{key,choice,years,disabled=false,style='soft'}={})=>btn('club-management',label,style,
  `data-kind="${kind}"${key?` data-key="${html(key)}"`:''}${choice?` data-choice="${html(choice)}"`:''}${years?` data-years="${years}"`:''}${disabled?' disabled':''}`);
const termButtons=(kind,key,range,choice)=>
  `<div class="buttons">${range.map(years=>dispatch(kind,`${years} 年`,{key,choice,years})).join('')}</div>`;

// A pending save blocked the new action; losing the confirmation of this
// tab's own request is different. Neither notice should resubmit anything.
export function officeFeedback(error,text) {
  if (error?.pending===true || error?.code==='pending') {
    const link=btn('nav','生涯存档','quiet','data-tab="files"');
    if (error.pending===true) {
      const advice=error.name==='QuotaExceededError'?text:'请保留原档，到生涯存档核对原操作。';
      return {text:'本次经营操作尚未确认。'+advice,link};
    }
    return {text:'刚才有操作待核对，本页这次未提交。余额可能已变，请等保存完成后重读已确认生涯。',link};
  }
  if (error?.code==='stale-parent') return {text:'另一页已更新，本页这次操作未执行。请核对余额与最新报价后再操作。'};
  return {text};
}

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
  if (crisis?.deadline) return `<section class="card stack"><h2 data-recovery-terms tabindex="-1">四周自救期 · 余 ${crisis.deadline-state.clock.absoluteWeek} 周</h2>
    <p>须在${html(seasonWeek(crisis.deadline))}前达标：周结余额不为负，可用资金加下周常规收入足够支付下周工资和维护费。</p>
    <small>自救期内暂停续约、聘请、升级及新周边。可调整教练或洽谈商业合作。</small></section>`;
  return '';
}

// Calendar limits are not promised income. Count only uninterrupted confirmed
// terms, including a booked renewal. A doubles deal needs both players.
function endorsementLimit(contracts,week) {
  const through=new Map();
  for (const row of contracts.toSorted((a,b)=>a.startsAtWeek-b.startsAtWeek)) {
    const boundary=through.get(row.athleteId)??week;
    if (row.startsAtWeek<=boundary && boundary<row.endsAtWeek) through.set(row.athleteId,row.endsAtWeek);
  }
  return (members,until)=>{
    const end=Math.min(...members.map(id=>through.get(id)??Infinity));
    if (end>=until) return '';
    const subject=members.length>1?'组合中先到期的球员合同':'已签球员合同';
    return `<p class="muted">按${subject}，代言最多 ${end-week} 周（含本周）。延长需续约。</p>`;
  };
}

// Only current commitments are at stake. A shared deal belongs to one pair;
// do not multiply income by the number of players or promise renewal proceeds.
export function releaseExposure(state,id,forecast,retiring=false) {
  const {career}=state.development;
  const mine=new Set(career.roster.filter(row=>row.clubId===state.program.clubId &&
    row.member.kind==='pair').map(row=>row.member.id));
  const labels={MD:'男双',WD:'女双',XD:'混双'};
  const pairs=career.entities.pairs.filter(row=>mine.has(row.id)&&row.athleteIds.includes(id))
    .map(row=>labels[row.category]+'搭档 '+career.entities.athletes.find(a=>
      a.id===row.athleteIds.find(member=>member!==id))?.name);
  const endorsements=forecast.commercial.filter(deal=>deal.members.includes(id)).reduce((sum,row)=>sum+row.weekly,0);
  const licensed=forecast.products.filter(product=>product.subjectId===id).reduce((sum,row)=>sum+row.weekly,0);
  // Already licensed products keep paying through retirement, unlike release.
  if(retiring){
    if(endorsements) pairs.push('代言减少 '+money(endorsements)+'/周');
    if(licensed) pairs.push('周边分成 '+money(licensed)+'/周保留至授权到期');
  } else if(endorsements+licensed) pairs.push('关联代言及周边现有 '+money(endorsements+licensed)+'/周');
  if(!pairs.length) return '';
  return '<small>离队影响 · '+html(pairs.join('、'))+'。</small>';
}

function termView(state,contract,contracts,forecast) {
  const week=state.clock.absoluteWeek;
  const athlete=state.development.career.entities.athletes.find(row=>row.id===contract.athleteId);
  const follow=contracts.find(row=>row.athleteId===contract.athleteId && row.startsAtWeek===contract.endsAtWeek);
  const quote=quoteRenewal(state,contract);
  const release=quoteRelease(state,contract);
  const lock=releaseLock(state,athlete.id);
  const remaining=contract.endsAtWeek-week;
  const renew=remaining<=52 && !follow && !managementOf(state).crisis.deadline;
  const urgency=renew && remaining<=4 ? '<b class="contract-due">'+(remaining===1?'本周最后续约机会':'余 '+remaining+' 周')+'</b> ' : '';
  const successor=state.program.legacy?.lineage?.some(row=>row.athleteId===athlete.id);
  return `<article class="card stack"><div class="between"><h3>${html(athlete.name)}</h3><span>${money(contract.salaryMinor)}/周</span></div>
    <p class="muted">${urgency}${html(seasonWeek(contract.endsAtWeek))}到期${follow?' · 已续到'+html(seasonWeek(follow.endsAtWeek)):''}</p>
    ${releaseExposure(state,athlete.id,forecast)}
    ${renew?`<details><summary>续约 · ${money(quote.fee)}</summary><p>续约生效后每周 ${money(quote.salary)}</p>
      ${termButtons('renew',contract.id,[1,2,3,4,5])}</details>`:''}
    ${successor?'<small>传承球员只接受退役或合同到期。</small>':
      lock==='training'?'<small>本周计划已确认，结算后才可解约。</small>':
      lock==='event'?'<small>已报名，退出相关赛事后才可解约。</small>':
      `<details><summary>提前解约 · ${money(release)}</summary><p>球员将退出该俱乐部及关联组合，过往赛果继续保留。</p>
        ${dispatch('release','确认解约',{key:contract.id})}</details>`}</article>`;
}

export function managementView(trial,currentForecast) {
  const {state}=trial;
  const {program}=state;
  if (!program?.operations || program.phase!=='ready') return '';
  const management=managementOf(state);
  if (!management) return `<section class="stack club-growth"><h2>俱乐部发展</h2>${dispatch('enable','开启俱乐部经营',{style:'primary'})}</section>`;
  if (management.crisis.ended) return managementNotice(state);

  const week=state.clock.absoluteWeek;
  const contracts=clubContracts(state);
  const expiring=expiringContracts(state,contracts);
  const {subjects,brands}=managementQuotes(state);
  const offer=sponsorQuote(state,subjects);
  const percent=n=>Number((n*100).toFixed(2))+'%';
  const forecast=currentForecast??managementForecast(state);
  const retiredOffers=retiredCoachOffers(state);
  const coaches=Object.entries(COACH_ROLES).map(([role,coach])=>{
    const current=management.coaches[role];
    const disabled=Boolean(management.crisis.deadline);
    const offers=retiredOffers.filter(offer=>offer.role===role).map(offer=>
      `<div class="between resource-row"><div><b>${html(offer.name)}</b><p class="muted">退役球员 · ${offer.specialty} · ${money(offer.salary)}/周</p></div>
        ${dispatch('hire-retired',`聘请 · ${money(offer.hire)}`,{key:offer.athleteId,disabled})}</div>`).join('');
    const bonus=coach.bonus+(current?.athleteId ? .01+Math.min(52,current.teachingWeeks)/5200 : 0);
    return `<div class="between resource-row"><div><b>${coach.label}</b><p class="muted">${html(current?.name??coach.name)} · ${money(current?.salary??coach.salary)}/周${current?.specialty?' · '+current.specialty:''}</p>
      <small>${role==='lead'?'全队':'专项'}训练刺激 +${percent(bonus)}</small></div>
      ${current?dispatch('dismiss','卸任',{key:role}):dispatch('hire',`聘请 · ${money(coach.hire)}`,{key:role,disabled})}</div>${offers}`;
  }).join('');
  const facilities=Object.entries(FACILITIES).map(([key,facility])=>{
    const level=management.facilities[key], next=facility.costs[level];
    const effect=percent(facility.effect[level]);
    const change=next?' → '+percent(facility.effect[level+1]):'';
    return `<div class="between resource-row"><div>${facilityArt(key,level)}<b>${facility.label} · Lv.${level+1}</b><p class="muted">${facility.purpose} ${effect}${change}</p>
      ${next?`<small>升级后每周多付 ${money(facility.weekly)}</small>`:''}</div>
      ${next?dispatch('upgrade',`升级 · ${money(next)}`,{key,disabled:Boolean(management.crisis.deadline)}):'<small>已满级</small>'}</div>`;
  }).join('');
  const limit=endorsementLimit(contracts,week);
  const years=[1,2,3];
  const offerCount=subjects.reduce((total,row)=>total+row.brands.length,0);
  const opportunities=subjects.filter(subject=>subject.brands.length).sort((a,b)=>b.value-a.value);
  const offers=opportunities.map(subject=>
    `<div class="stack"><b>${html(subject.name)} · 商业价值 ${subject.value}</b>
     ${subject.brands.toSorted((a,b)=>b.quote-a.quote).map(brand=>
      `<details><summary>${brand.label} · +${money(brand.quote)}/周</summary>
        <p>${brand.category} · ${subject.members.length>1?'组合共同代言，拆对即结束':'个人代言，离队即结束'}。</p>
        ${limit(subject.members,week+years.at(-1)*WEEKS_PER_SEASON)}
        ${termButtons('endorse',subject.id,years,brand.id)}</details>`).join('')}</div>`);
  const premium=offer.canApply&&offer.weekly>OPERATIONS_RATES.sponsor;
  const extra=offer.weekly-forecast.sponsorship;
  const totalValue=subjects.reduce((sum,subject)=>sum+subject.value,0);
  const commercialLine='近 104 周 · 个人及组合商业价值合计 '+totalValue;
  const source=totalValue<8?'，还差 '+(8-totalValue)+' 开启进阶赞助。':'。';
  const {commercial:liveDeals,products:liveProducts}=forecast;
  const subjectName=id=>subjects.find(row=>row.id===id)?.name??
    state.development.career.entities.athletes.find(row=>row.id===id)?.name??'';
  const bestValue=Math.max(0,...subjects.map(row=>row.value));
  const firstRequired=Math.min(...Object.values(brands).map(row=>row.required));
  return `<section class="stack club-growth"><h2>俱乐部发展</h2>${managementNotice(state)}
  <details data-office="contracts" data-contracts="active"${expiring.length?' open':''}><summary>球员合同${expiring.length?' · '+expiring.length+' 份即将到期':''}</summary><div class="stack">
    ${contracts.filter(row=>row.startsAtWeek<=week && row.endsAtWeek>week)
      .sort((a,b)=>Number(expiring.includes(b))-Number(expiring.includes(a))||a.endsAtWeek-b.endsAtWeek)
      .map(row=>termView(state,row,contracts,forecast)).join('')||'<p>创始球员由俱乐部培养，新秀签约后可在这里续约和解约。</p>'}
  </div></details>
  <details data-office="coaches"><summary>教练团队 · ${Object.keys(management.coaches).length}/4<small>周薪 ${money(forecast.coachWages)}</small></summary><div class="stack">${coaches}<small>教练与设施的训练刺激合计最高 +19%。</small></div></details>
  <details data-office="facilities"><summary>训练设施<small>维护 ${money(forecast.maintenance)}/周</small></summary><div class="stack">${facilities}<small>每周维护 ${money(forecast.maintenance)}</small></div></details>
  <details data-office="partnerships"><summary>商业合作<small>${premium?'新赞助 · ':''}${offerCount} 份邀请${liveDeals.length?' · 生效 '+liveDeals.length+' 份':''}</small></summary><div class="stack">
    <small>${commercialLine+source}正式个人赛成绩越好，报价越高；个人奖金不进俱乐部账。</small>
    ${premium?`<div><p>${forecast.sponsorship?'替换现有主赞助，每周多收 '+money(extra):'主赞助报价高于基础赞助'} · 本周起 52 周</p>
      ${dispatch('sponsor','接受新赞助 · '+money(offer.weekly)+'/周',{style:'primary'})}</div>`:''}
    ${offers.join('')||(bestValue<firstRequired?
      '<p>最高商业价值 '+bestValue+' / '+firstRequired+' · 完成正式个人赛可解锁代言。</p>':'<p>暂时没有新邀请。</p>')}
    ${liveDeals.map(row=>`<details><summary>${html(subjectName(row.subjectId))} · ${brands[row.brand].label} · ${money(row.weekly)}/周</summary><p>${html(seasonWeek(row.until))}到期</p>
      ${limit(row.members,row.until)}
      ${dispatch('end-endorsement',`终止合作 · ${money(row.weekly*4)}`,{key:row.id})}</details>`).join('')}
  </div></details>
  <details data-office="products"><summary>授权周边</summary><div class="stack">
    ${!management.crisis.deadline&&subjects.some(row=>row.value>=3)&&!liveProducts.some(row=>row.subjectId===program.clubId)
      ?dispatch('product','推出俱乐部球衣 · 300 TST',{key:program.clubId})+'<small>周边分成 36 TST/周 · 52 周</small>':''}
    ${subjects.filter(row=>!management.crisis.deadline && row.value>=9 && row.members.length===1 && !liveProducts.some(product=>product.subjectId===row.id))
      .map(row=>dispatch('product',row.name+'签名纪念品 · 550 TST',{key:row.id})+'<small>周边分成 70 TST/周 · 授权 52 周，退役后仍分成</small>').join('')}
    ${liveProducts.map(row=>`<p>${html(subjectName(row.subjectId))}${html(row.name)} · ${money(row.weekly)}/周 · ${html(seasonWeek(row.until))}到期</p>`).join('')}
    <small>商业价值达 3 解锁球衣，个人达 9 解锁纪念品。分成按周到账。</small>
  </div></details></section>`;
}
