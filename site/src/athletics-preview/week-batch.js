import { projectIndividual } from '../tournament/individual.js';
import { MAX_BATCH, rowBytes } from '../checkpoint/incremental-contract.js';
import { nextWorldCommand } from '../world/career.js';

const token = () => crypto.randomUUID().replaceAll('-', '');

// Never batch taps/choices, replay confirmations, retirements, captures, or
// the actual close: the closing receipt and its "before" state drive the UI.
// This mutable projection is not authoritative. The store still checks and
// replays all rows from the authenticated parent in one atomic transaction.
export function planWeekBatch(state, context, command, max) {
  let current=state, bytes=0;
  const rows=[];
  const limit=Number.isSafeInteger(max)?Math.max(1,Math.min(MAX_BATCH,max)):1;
  if (JSON.stringify(nextWorldCommand(state,context))!==JSON.stringify(command))
    return {status:'rejected',code:'stale-parent'};
  while(rows.length<limit) {
    if(rows.length && command.type==='advance-week')break;
    const request={careerId:current.careerId,parentRevision:current.revision,transactionId:token(),revision:token(),command};
    const result=projectIndividual(current,request,context);
    if(result.status!=='candidate'){
      // Commit the legal prefix, then let the UI handle the exact blocked
      // command as the next action (e.g. a managed athlete's health review).
      if(!rows.length)return result;
      break;
    }
    const row=result.projected.receipts.at(-1);
    bytes+=rowBytes(row);
    if(rows.length && bytes>128*1024)break;
    rows.push(row);
    current=result.projected;
    if(command.type==='advance-week' || row.proof?.rewards || rows.length===limit)break;
    command=nextWorldCommand(current,context);
  }
  return {status:'candidate',rows,state:current};
}
