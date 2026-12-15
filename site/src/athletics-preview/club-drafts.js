// An accepted revision is immutable. Detach just the collections this command
// writes; never clone a player's entire match history to move a roster seat.
// Append-only lists share prior rows. Pair and contract edits may change status
// or remove a scope, but must not mutate a nested value of an existing row.
export function clubDraft(career,{append=[],edit=[],roster=false}={}){
  const entities={...career.entities};
  for(const key of append)entities[key]=entities[key].slice();
  for(const key of edit)entities[key]=entities[key].map(row=>({...row}));
  return {...career,nextSerial:{...career.nextSerial},entities,
    ...(roster?{roster:structuredClone(career.roster)}:{})};
}

// bookCash only updates the balance and appends to entries. Historical
// transactions (including stamps and references) must remain untouched.
export const cashDraft=account=>({...account,entries:account.entries.slice()});
