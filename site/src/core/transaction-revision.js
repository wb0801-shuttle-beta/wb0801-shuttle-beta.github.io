import { isToken } from './identity.js';
import { exact } from './transaction-data.js';

const fields = ['careerId', 'transactionId', 'parentRevision', 'revision', 'command'];

export function validTransactionEnvelope(input) {
  return exact(input, fields) && [input.transactionId, input.parentRevision, input.revision].every(isToken);
}

// Call after exact and semantic retries are handled. Inactive proposals must
// never claim a revision token already used by the chain or its genesis.
export function checkTransactionRevision(head, receipts, input) {
  if (head.revision !== input.parentRevision) return 'stale-parent';
  if (input.revision === head.revision || input.revision === head.parentRevision ||
      input.revision === receipts[0]?.parentRevision || receipts.some(row => row.revision === input.revision)) return 'revision-conflict';
  return null;
}
