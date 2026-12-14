import { controlledAthletes } from '../../src/athletics-preview/club-program.js';
import { managementEnded } from '../../src/athletics-preview/management.js';
import { topGain, weekSpotlight } from './training-story.js';

// The last *single* advance-week transition only. The week can have many earlier
// commands (tournament fees, prizes, signing, etc.); those are not closing entries.
export function readWeekSummary(trial,before) {
  const {state}=trial;
  if (!before?.program?.clubId || before.careerId!==state.careerId ||
      before.program.clubId!==state.program?.clubId || managementEnded(state)) return null;
  const row=state.receipts.at(-1),week=before.clock.absoluteWeek;
  const growth=state.development.development.receipts.at(-1);
  if (row?.command.type!=='advance-week' || row.parentRevision!==before.revision ||
      row.revision!==state.revision || row.proof.week!==week || row.proof.nextWeek!==week+1 ||
      state.clock.absoluteWeek!==week+1 || growth?.absoluteWeek!==week ||
      growth.transactionId!==row.transactionId || growth.revision!==row.revision) return null;

  // Use membership before close (a contract may expire at the new week).
  const members=new Set(controlledAthletes(before,trial.profile.source.context));
  const players=growth.effects.filter(e=>members.has(e.athleteId) &&
    Object.values(e.changes).some(c=>c.delta>0 && c.after>c.before)).length;
  if (!players) return null;

  const account=state.program.finance,previous=before.program.finance,ids=row.proof.ledger;
  if (!ids?.length || account?.currency!=='TST' || account.clubId!==state.program.clubId ||
      previous?.clubId!==account.clubId || account.entries.length!==previous.entries.length+ids.length) return null;
  let net=0;
  for (const [index,id] of ids.entries()) {
    const entry=account.entries[previous.entries.length+index];
    if (entry.id!==id || entry.at.absoluteWeek!==week || !Number.isSafeInteger(entry.amountMinor)) return null;
    net+=entry.amountMinor;
  }
  return net===account.balanceMinor-previous.balanceMinor ? {players,net} : null;
}

// This is a replacement for one normal progress message, not a second live region.
// Never retain a trial, snapshot or pending operation, or mount from the render path.
const shown=new WeakMap();
export function showWeekSummary(notice,trial,{before,result}={}) {
  const {session}=trial,proof=result?.confirmation;
  if (!before || result?.status!=='committed' || !proof?.head || proof.head!==session?.id ||
      proof.through!==session.sequence || session.sequence!==trial.state.receipts.length ||
      proof.revision!==session.revision || session.revision!==trial.state.revision ||
      proof.refs?.length!==1 || proof.refs[0].transactionId!==trial.state.receipts.at(-1)?.transactionId ||
      trial.blocked || trial.pending?.().length || shown.get(notice)===proof.head) return null;
  const facts=readWeekSummary(trial,before);
  if (!facts) return null;

  const doc=notice.ownerDocument;
  const line=doc.createElement('span'),amount=doc.createElement('span'),value=doc.createElement('b');
  line.className='week-summary';
  value.textContent=(facts.net>0?'+':'')+facts.net.toLocaleString('zh-CN')+' TST';
  if (facts.net<0) value.className='week-outflow';
  amount.append('推进结算净额 ',value);
  line.append('上周 '+facts.players+' 人成长 ',amount);
  const members=new Set(controlledAthletes(before,trial.profile.source.context));
  let hero=null;
  for (const effect of trial.state.development.development.receipts.at(-1).effects) {
    if (!members.has(effect.athleteId)) continue;
    const gain=topGain(effect);
    if (gain && (!hero || hero.gain.delta<gain.delta)) hero={gain,effect};
  }
  if (hero) {
    const athlete=before.development.career.entities.athletes.find(row=>row.id===hero.effect.athleteId);
    if (athlete) {
      const active=trial.state.program.phase==='ready' && !trial.state.program.recruitment?.batch &&
        controlledAthletes(trial.state,trial.profile.source.context).includes(athlete.id);
      const highlight=doc.createElement(active?'button':'span');
      highlight.className='week-highlight';
      if (active) {
        highlight.type='button';
        highlight.dataset.action='training-review';
        highlight.dataset.id=athlete.id;
      }
      highlight.textContent=athlete.name+' · '+weekSpotlight(hero.effect,hero.gain)+(active?' · 全队回顾 ›':'');
      line.append(highlight);
    }
  }
  shown.set(notice,proof.head);
  notice.replaceChildren(line);
  notice.hidden=false;
  if (!doc.hidden && doc.defaultView?.matchMedia?.('(prefers-reduced-motion: no-preference)')?.matches) {
    line.animate?.([{transform:'translateY(2px)'},{transform:'none'}],{duration:180,easing:'ease-out'});
  }
  return line.textContent;
}
