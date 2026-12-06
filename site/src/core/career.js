import {
  CATEGORIES, ENTITY_COLLECTIONS, GENERATION, SCHEMA_VERSION, createPairId,
  isCareerId, isPairCategory, isPairId, isToken, readEntitySerial,
} from './identity.js';
import { compareStamps, isAtOrBeforeClock, isClock, isCommitStamp, WEEKS_PER_SEASON } from './time.js';
import { COMPETITIVE_STREAMS, RNG_ALGORITHM, isRngState } from './random.js';
import { awardEntitlementKey, validateSettlement } from './transaction-data.js';
import { ATTRIBUTE_KEYS, isCareerRating, starterAllocation, STARTER_PARAMETERS } from './attributes.js';
import { athleteFitsCategory, MAX_ROSTER_PER_CATEGORY } from './roster.js';
import { heightAtWeek, isHeightModel } from './physique.js';
import { resultingMatchStatus, validMatchRuling } from './match-rulings.js';

export { ATTRIBUTE_KEYS, COMPETITIVE_STREAMS };
const COLLECTIONS = { ...ENTITY_COLLECTIONS, pair: 'pairs' };
const CREDIT = ['capital', 'sponsor', 'endorsement', 'club-team-prize', 'merchandise', 'rescue', 'refund'];
const DEBIT = ['wages', 'travel', 'training', 'recruitment', 'facility', 'recovery', 'contract-compensation'];
const SUBJECT_KINDS = ['athlete', 'pair', 'club', 'association'];
const record = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const integer = Number.isSafeInteger;

// Input is decoded JSON data. The checker builds a temporary index and leaves it untouched.
export function validateCareer(career, { verifyTaskReplay = true } = {}) {
  const issues = [];
  const add = (code, path) => issues.push({ code, path });
  const result = () => ({ ok: issues.length === 0, issues });

  function shape(value, path, required, optional = []) {
    if (!record(value)) { add('invalid-record', path); return false; }
    const known = new Set([...required, ...optional]);
    for (const key of required) if (!Object.hasOwn(value, key)) add('missing-field', join(path, key));
    for (const key of Object.keys(value)) if (!known.has(key)) add('unknown-field', join(path, key));
    return true;
  }
  function join(path, key) { return path ? path + '.' + key : String(key); }
  function list(value, path, validate, size) {
    if (!Array.isArray(value) || (size !== undefined && value.length !== size)) {
      add('invalid-array', path);
      return [];
    }
    for (let i = 0; i < value.length; i++) validate(value[i], join(path, i));
    return value;
  }
  function choice(value, path, domain) {
    if (domain.includes(value)) return true;
    add('invalid-value', path);
    return false;
  }
  function number(value, path, minimum = Number.MIN_SAFE_INTEGER) {
    if (integer(value) && value >= minimum) return true;
    add('invalid-integer', path);
    return false;
  }
  function label(value, path) {
    if (typeof value !== 'string' || !value.trim()) add('invalid-text', path);
  }
  function key(value, path) {
    if (typeof value !== 'string' || !/^[a-z][a-z0-9._/-]{0,127}$/.test(value) ||
        value.split('/').some(segment => ['', '.', '..'].includes(segment))) add('invalid-key', path);
  }
  function currency(value, path) {
    if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) add('invalid-currency', path);
  }
  function token(value, path) { if (!isToken(value)) add('invalid-token', path); }

  if (!record(career)) { add('invalid-record', ''); return result(); }
  if (career.generation !== GENERATION) {
    add(career.schema === 1 && !Object.hasOwn(career, 'generation') ? 'legacy-career' : 'unsupported-generation', 'generation');
    return result();
  }
  if (career.schemaVersion !== SCHEMA_VERSION) { add('unsupported-schema', 'schemaVersion'); return result(); }
  shape(career, '', ['generation', 'schemaVersion', 'rulesetId', 'parametersId', 'careerId', 'revision',
    'parentRevision', 'clock', 'nextSerial', 'rng', 'entities'], ['settlement', 'opening', 'roster']);
  const { careerId, clock, nextSerial, rng, entities } = career;
  if (!isCareerId(careerId)) add('invalid-career-id', 'careerId');
  key(career.rulesetId, 'rulesetId');
  key(career.parametersId, 'parametersId');
  token(career.revision, 'revision');
  if (career.parentRevision !== null) token(career.parentRevision, 'parentRevision');
  if (isToken(career.revision) && career.revision === career.parentRevision) add('self-parent', 'parentRevision');

  if (shape(clock, 'clock', ['absoluteWeek', 'lastEventOrder'])) {
    number(clock.absoluteWeek, 'clock.absoluteWeek', 1);
    number(clock.lastEventOrder, 'clock.lastEventOrder', 0);
  }
  if (shape(nextSerial, 'nextSerial', Object.keys(ENTITY_COLLECTIONS))) {
    for (const kind of Object.keys(ENTITY_COLLECTIONS)) number(nextSerial[kind], 'nextSerial.' + kind, 1);
  }
  function stream(value, path) {
    if (!shape(value, path, ['state', 'draws'])) return;
    if (!isRngState(value.state)) add('invalid-rng-state', path + '.state');
    number(value.draws, path + '.draws', 0);
  }
  if (shape(rng, 'rng', ['algorithmId', 'competitive', 'presentation'])) {
    if (rng.algorithmId !== RNG_ALGORITHM) add('unsupported-rng-algorithm', 'rng.algorithmId');
    if (shape(rng.competitive, 'rng.competitive', COMPETITIVE_STREAMS)) {
      for (const kind of COMPETITIVE_STREAMS) stream(rng.competitive[kind], 'rng.competitive.' + kind);
    }
    if (shape(rng.presentation, 'rng.presentation', ['algorithmId', 'seed'])) {
      key(rng.presentation.algorithmId, 'rng.presentation.algorithmId');
      token(rng.presentation.seed, 'rng.presentation.seed');
    }
  }

  const canonicalId = (kind, id) => kind === 'pair' ? isPairId(careerId, id) : readEntitySerial(careerId, kind, id) !== null;
  const byKind = new Map(), rows = new Map();
  if (!shape(entities, 'entities', [...Object.values(COLLECTIONS), 'accounts'])) return result();
  for (const [kind, collection] of Object.entries(COLLECTIONS)) {
    const index = new Map(), validRows = [];
    let highestSerial = 0;
    list(entities[collection], 'entities.' + collection, (value, path) => {
      if (!record(value)) { add('invalid-record', path); return; }
      validRows.push([value, path]);
      if (!canonicalId(kind, value.id)) { add('invalid-id', path + '.id'); return; }
      if (index.has(value.id)) add('duplicate-id', path + '.id');
      else index.set(value.id, value);
      if (kind !== 'pair') highestSerial = Math.max(highestSerial, readEntitySerial(careerId, kind, value.id));
    });
    if (kind !== 'pair' && integer(nextSerial?.[kind]) && nextSerial[kind] <= highestSerial) {
      add('serial-not-ahead', 'nextSerial.' + kind);
    }
    byKind.set(kind, index);
    rows.set(kind, validRows);
  }

  function ref(kind, id, path) {
    if (!canonicalId(kind, id)) { add('invalid-reference', path); return null; }
    const value = byKind.get(kind).get(id);
    if (!value) add('missing-reference', path);
    return value ?? null;
  }
  function typedRef(value, path, kinds) {
    if (!shape(value, path, ['kind', 'id']) || !choice(value.kind, path + '.kind', kinds)) return null;
    return ref(value.kind, value.id, path + '.id');
  }
  function at(value, path) {
    if (!shape(value, path, ['absoluteWeek', 'order'])) return false;
    const weekValid = number(value.absoluteWeek, path + '.absoluteWeek', 1);
    const orderValid = number(value.order, path + '.order', 1);
    const valid = weekValid && orderValid;
    if (valid && isClock(clock) && !isAtOrBeforeClock(value, clock)) add('future-event', path);
    return valid;
  }
  function sameMembers(actual, expected) {
    return actual.length === expected.length && new Set(actual).size === actual.length &&
      expected.every(id => actual.includes(id));
  }
  function snapshots(value, path, expected) {
    const snapshots = list(value, path, (item, itemPath) => {
      if (!shape(item, itemPath, ['athleteId', 'name', 'clubId', 'appearanceRevision'])) return;
      ref('athlete', item.athleteId, itemPath + '.athleteId');
      label(item.name, itemPath + '.name');
      if (item.clubId !== null) ref('club', item.clubId, itemPath + '.clubId');
      number(item.appearanceRevision, itemPath + '.appearanceRevision', 1);
    });
    if (expected && !sameMembers(snapshots.map(item => item?.athleteId), expected)) add('snapshot-membership', path);
  }
  function verify(kind, fields, validate, optional = []) {
    for (const [row, path] of rows.get(kind)) {
      if (shape(row, path, ['id', ...fields], optional)) validate(row, path);
    }
  }

  verify('association', ['code', 'name'], (row, path) => {
    if (typeof row.code !== 'string' || !/^[A-Z]{3}$/.test(row.code)) add('invalid-association-code', path + '.code');
    label(row.name, path + '.name');
  });
  verify('club', ['name', 'associationId'], (row, path) => {
    label(row.name, path + '.name');
    if (row.associationId !== null) ref('association', row.associationId, path + '.associationId');
  });
  verify('athlete', ['name', 'sex', 'hand', 'status', 'bornAtWeek', 'associationId', 'appearance', 'physique'], (row, path) => {
    label(row.name, path + '.name');
    choice(row.sex, path + '.sex', ['female', 'male']);
    choice(row.hand, path + '.hand', ['left', 'right']);
    choice(row.status, path + '.status', ['active', 'retired']);
    if (number(row.bornAtWeek, path + '.bornAtWeek') && row.bornAtWeek > clock?.absoluteWeek) add('future-birth', path + '.bornAtWeek');
    if (row.associationId !== null) ref('association', row.associationId, path + '.associationId');
    if (shape(row.appearance, path + '.appearance', ['seed', 'revision'], ['kitRef', 'designRef'])) {
      token(row.appearance.seed, path + '.appearance.seed');
      number(row.appearance.revision, path + '.appearance.revision', 1);
      for (const field of ['kitRef', 'designRef']) {
        if (Object.hasOwn(row.appearance, field)) key(row.appearance[field], path + '.appearance.' + field);
      }
    }
    if (row.physique !== null && shape(row.physique, path + '.physique', ['heightMm', 'adultTargetHeightMm', 'measuredAtWeek'],
      ['growthModelId', 'remainingAt16Mm'])) {
      number(row.physique.adultTargetHeightMm, path + '.physique.adultTargetHeightMm', 1);
      const modeled = Object.hasOwn(row.physique, 'growthModelId') || Object.hasOwn(row.physique, 'remainingAt16Mm');
      const validModel = modeled && isHeightModel(row.physique);
      if (modeled && !validModel) add('invalid-height-model', path + '.physique');
      if (row.physique.heightMm !== null || row.physique.measuredAtWeek !== null) {
        number(row.physique.heightMm, path + '.physique.heightMm', 1);
        if (number(row.physique.measuredAtWeek, path + '.physique.measuredAtWeek', 1) &&
            (row.physique.measuredAtWeek > clock?.absoluteWeek || row.physique.measuredAtWeek < row.bornAtWeek)) {
          add('invalid-measurement-week', path + '.physique.measuredAtWeek');
        }
        const ageWeeks = row.physique.measuredAtWeek - row.bornAtWeek;
        if (validModel && integer(row.bornAtWeek) && integer(ageWeeks) && ageWeeks >= 0 &&
            integer(row.physique.measuredAtWeek) && row.physique.measuredAtWeek > 0 &&
            heightAtWeek(row.physique, row.bornAtWeek, row.physique.measuredAtWeek) !== row.physique.heightMm) {
          add('physique-measurement-mismatch', path + '.physique.heightMm');
        }
      }
    }
    if (Object.hasOwn(row, 'ratings') && shape(row.ratings, path + '.ratings', ATTRIBUTE_KEYS)) {
      for (const attribute of ATTRIBUTE_KEYS) {
        if (!isCareerRating(row.ratings[attribute])) add('invalid-rating', path + '.ratings.' + attribute);
      }
    }
    if (Object.hasOwn(row, 'talent') && shape(row.talent, path + '.talent', Object.keys(STARTER_PARAMETERS.talent))) {
      for (const name of Object.keys(STARTER_PARAMETERS.talent)) {
        if (!isCareerRating(row.talent[name])) add('invalid-talent', path + '.talent.' + name);
      }
    }
    if (Object.hasOwn(row, 'specialties')) {
      const categories = list(row.specialties, path + '.specialties', (category, catPath) => choice(category, catPath, CATEGORIES));
      if (new Set(categories).size !== categories.length) add('duplicate-specialty', path + '.specialties');
    }
  }, ['ratings', 'talent', 'specialties']);
  verify('pair', ['category', 'athleteIds', 'status'], (row, path) => {
    const categoryValid = choice(row.category, path + '.category', ['MD', 'WD', 'XD']);
    choice(row.status, path + '.status', ['active', 'disbanded']);
    if (Object.hasOwn(row, 'scope') && (row.scope !== 'team-only' || row.status !== 'disbanded')) add('pair-scope-mismatch', path + '.scope');
    const athletes = [];
    const ids = list(row.athleteIds, path + '.athleteIds', (id, idPath) => athletes.push(ref('athlete', id, idPath)), 2);
    if (!categoryValid || athletes.length !== 2 || athletes.some(athlete => !athlete)) return;
    if (ids[0] === ids[1] || row.id !== createPairId(careerId, row.category, ...ids)) add('pair-id-mismatch', path + '.id');
    const female = athletes.filter(athlete => athlete.sex === 'female').length;
    if (female !== { MD: 0, WD: 2, XD: 1 }[row.category]) add('category-membership', path + '.athleteIds');
  }, ['scope']);
  verify('event', ['name', 'kind', 'absoluteWeek', 'rulesetId', 'parametersId', 'categories'], (row, path) => {
    label(row.name, path + '.name');
    choice(row.kind, path + '.kind', ['individual', 'club-team', 'national-team']);
    number(row.absoluteWeek, path + '.absoluteWeek', 1);
    key(row.rulesetId, path + '.rulesetId');
    key(row.parametersId, path + '.parametersId');
    const categories = list(row.categories, path + '.categories', (value, valuePath) => choice(value, valuePath, CATEGORIES));
    if (!categories.length || new Set(categories).size !== categories.length) add('invalid-categories', path + '.categories');
  });
  verify('entry', ['eventId', 'category', 'entrant', 'representative', 'status'], (row, path) => {
    const event = ref('event', row.eventId, path + '.eventId');
    const valid = choice(row.category, path + '.category', CATEGORIES);
    const pair = isPairCategory(row.category);
    const entrant = typedRef(row.entrant, path + '.entrant', [pair ? 'pair' : 'athlete']);
    choice(row.status, path + '.status', ['registered', 'accepted', 'withdrawn']);
    if (valid && entrant && (pair ? entrant.category !== row.category : entrant.sex !== (row.category === 'MS' ? 'male' : 'female'))) {
      add('category-membership', path + '.entrant');
    }
    if (Array.isArray(event?.categories) && !event.categories.includes(row.category)) add('event-category-mismatch', path + '.category');
    const representative = event?.kind === 'club-team' ? 'club' : event?.kind === 'national-team' ? 'association' : null;
    if (representative) typedRef(row.representative, path + '.representative', [representative]);
    else if (row.representative !== null) typedRef(row.representative, path + '.representative', ['club', 'association']);
  });
  verify('match', ['eventId', 'category', 'entryIds', 'status', 'at', 'result', 'snapshots'], (row, path) => {
    const event = ref('event', row.eventId, path + '.eventId');
    choice(row.category, path + '.category', CATEGORIES);
    const completed = row.status === 'completed';
    const ruled = Object.hasOwn(row, 'ruling');
    choice(row.status, path + '.status', ['planned', 'live', 'completed', 'cancelled', 'adjudicated', 'suspended']);
    if (ruled) {
      if (!validMatchRuling(row.ruling) || row.status === 'live' || resultingMatchStatus(row.ruling) !== row.status ||
          !career.settlement) add('invalid-match-ruling', path + '.ruling');
      at(row.at, path + '.at');
      if (event && row.at?.absoluteWeek !== event.absoluteWeek) add('match-week-mismatch', path + '.at.absoluteWeek');
    } else if (['adjudicated', 'suspended'].includes(row.status)) add('missing-match-ruling', path + '.ruling');
    const entrants = [];
    const entries = list(row.entryIds, path + '.entryIds', (id, idPath) => {
      const entry = ref('entry', id, idPath);
      if (!entry) return;
      if (entry.eventId !== row.eventId || entry.category !== row.category) add('match-entry-mismatch', idPath);
      if (entry.entrant?.kind === 'athlete') entrants.push(entry.entrant.id);
      else {
        const players = byKind.get('pair').get(entry.entrant?.id)?.athleteIds;
        if (Array.isArray(players)) entrants.push(...players);
      }
    }, 2);
    if (entries.length === 2 && (entries[0] === entries[1] || new Set(entrants).size !== entrants.length)) add('duplicate-match-entrant', path + '.entryIds');
    if (completed) {
      at(row.at, path + '.at');
      if (event && row.at?.absoluteWeek !== event.absoluteWeek) add('match-week-mismatch', path + '.at.absoluteWeek');
      if (shape(row.result, path + '.result', ['winnerSide', 'games'])) {
        choice(row.result.winnerSide, path + '.result.winnerSide', [0, 1]);
        list(row.result.games, path + '.result.games', (game, gamePath) => list(game, gamePath,
          (points, pointsPath) => number(points, pointsPath, 0), 2));
      }
    } else if (row.result !== null || (!ruled && row.at !== null)) add('unfinished-result', path + '.result');
    snapshots(row.snapshots, path + '.snapshots', completed || row.snapshots?.length ? entrants : null);
  }, ['ruling']);
  verify('contract', ['athleteId', 'clubId', 'role', 'startsAtWeek', 'endsAtWeek', 'status', 'currency', 'salaryMinor'], (row, path) => {
    ref('athlete', row.athleteId, path + '.athleteId');
    ref('club', row.clubId, path + '.clubId');
    choice(row.role, path + '.role', ['athlete', 'coach']);
    choice(row.status, path + '.status', ['active', 'ended']);
    number(row.startsAtWeek, path + '.startsAtWeek', 1);
    if (number(row.endsAtWeek, path + '.endsAtWeek', 1) && row.endsAtWeek <= row.startsAtWeek) add('invalid-contract-period', path + '.endsAtWeek');
    currency(row.currency, path + '.currency');
    number(row.salaryMinor, path + '.salaryMinor', 0);
  });
  verify('training', ['athleteId', 'clubId', 'kind', 'planRef', 'at'], (row, path) => {
    ref('athlete', row.athleteId, path + '.athleteId');
    if (row.clubId !== null) ref('club', row.clubId, path + '.clubId');
    choice(row.kind, path + '.kind', ['plan', 'actual']);
    key(row.planRef, path + '.planRef');
    at(row.at, path + '.at');
  });
  const entitlements = new Set();
  verify('award', ['matchId', 'beneficiary', 'amountMinor', 'currency', 'at'], (row, path) => {
    const match = ref('match', row.matchId, path + '.matchId');
    const beneficiary = typedRef(row.beneficiary, path + '.beneficiary', ['athlete', 'pair']);
    if (match && (match.status !== 'completed' || byKind.get('event').get(match.eventId)?.kind !== 'individual')) {
      add('invalid-prize-source', path + '.matchId');
    }
    if (match && beneficiary && Array.isArray(match.entryIds) && !match.entryIds.some(id =>
      byKind.get('entry').get(id)?.entrant?.id === beneficiary.id)) add('invalid-prize-beneficiary', path + '.beneficiary');
    number(row.amountMinor, path + '.amountMinor', 0);
    currency(row.currency, path + '.currency');
    if (Object.hasOwn(row, 'slot')) key(row.slot, path + '.slot');
    if (match && beneficiary) {
      const entitlement = awardEntitlementKey(careerId, row.matchId, row.beneficiary, row.slot);
      if (entitlement !== null) {
        if (entitlements.has(entitlement)) add('duplicate-award-entitlement', path);
        entitlements.add(entitlement);
      }
    }
    if (at(row.at, path + '.at') && match?.status === 'completed' && isCommitStamp(match.at) &&
        compareStamps(row.at, match.at) < 0) add('prize-before-match', path + '.at');
  }, ['slot']);

  const accounts = new Map();
  list(entities.accounts, 'entities.accounts', (row, path) => {
    if (!shape(row, path, ['clubId', 'currency', 'openingMinor', 'balanceMinor'])) return;
    if (ref('club', row.clubId, path + '.clubId')) {
      if (accounts.has(row.clubId)) add('duplicate-account', path + '.clubId');
      else accounts.set(row.clubId, { row, path, movement: 0n });
    }
    currency(row.currency, path + '.currency');
    number(row.openingMinor, path + '.openingMinor');
    number(row.balanceMinor, path + '.balanceMinor');
  });
  verify('ledger', ['clubId', 'currency', 'amountMinor', 'reason', 'at'], (row, path) => {
    const club = ref('club', row.clubId, path + '.clubId');
    const validReason = choice(row.reason, path + '.reason', [...CREDIT, ...DEBIT]);
    const validAmount = number(row.amountMinor, path + '.amountMinor');
    if (validReason && validAmount && (CREDIT.includes(row.reason) ? row.amountMinor <= 0 : row.amountMinor >= 0)) {
      add('invalid-ledger-sign', path + '.amountMinor');
    }
    currency(row.currency, path + '.currency');
    at(row.at, path + '.at');
    const account = accounts.get(row.clubId);
    if (club && !account) add('missing-account', path + '.clubId');
    if (!account) return;
    if (account.row.currency !== row.currency) add('ledger-currency-mismatch', path + '.currency');
    else if (validAmount) account.movement += BigInt(row.amountMinor);
  });
  for (const { row, path, movement } of accounts.values()) {
    if (integer(row.openingMinor) && integer(row.balanceMinor) && BigInt(row.openingMinor) + movement !== BigInt(row.balanceMinor)) {
      add('unbalanced-ledger', path + '.balanceMinor');
    }
  }
  verify('history', ['subject', 'source', 'at', 'snapshots'], (row, path) => {
    const subject = typedRef(row.subject, path + '.subject', SUBJECT_KINDS);
    typedRef(row.source, path + '.source', ['event', 'match', 'award', 'contract', 'training', 'ledger']);
    at(row.at, path + '.at');
    const kind = row.subject?.kind;
    const expected = subject && (kind === 'athlete' ? [subject.id] : kind === 'pair' && Array.isArray(subject.athleteIds) ? subject.athleteIds : null);
    snapshots(row.snapshots, path + '.snapshots', expected);
  });
  if (Object.hasOwn(career, 'roster')) {
    const slots = new Map(), used = new Set();
    list(career.roster, 'roster', (row, path) => {
      if (!shape(row, path, ['clubId', 'category', 'member'])) return;
      ref('club', row.clubId, path + '.clubId');
      if (!choice(row.category, path + '.category', CATEGORIES)) return;
      const pair = isPairCategory(row.category);
      const member = typedRef(row.member, path + '.member', [pair ? 'pair' : 'athlete']);
      if (!member) return;
      if (member.status !== 'active' || (pair ? member.category !== row.category : !athleteFitsCategory(member, row.category))) {
        add('roster-category-mismatch', path + '.member');
      }
      const group = JSON.stringify([row.clubId, row.category]);
      const slot = JSON.stringify([row.clubId, row.category, member.id]);
      if (used.has(slot)) add('duplicate-roster-slot', path);
      used.add(slot);
      const count = (slots.get(group) ?? 0) + 1;
      slots.set(group, count);
      if (count > MAX_ROSTER_PER_CATEGORY) add('roster-capacity', path);
    });
  }
  if (Object.hasOwn(career, 'opening') && shape(career.opening, 'opening', ['mode', 'phase', 'athleteId', 'clubId',
    'openedAtWeek', 'prologueCategory', 'historySeed', 'parametersId', 'scaleId', 'initialRatings'])) {
    const row = career.opening;
    const lead = ref('athlete', row.athleteId, 'opening.athleteId');
    const direct = row.mode === 'direct-club';
    choice(row.mode, 'opening.mode', ['guided', 'free', 'direct-club']);
    choice(row.phase, 'opening.phase', [direct ? 'club-created' : 'prologue']);
    if (direct) ref('club', row.clubId, 'opening.clubId');
    else if (row.clubId !== null) add('unexpected-opening-club', 'opening.clubId');
    if (row.prologueCategory !== (direct ? null : lead?.sex === 'male' ? 'MS' : 'WS')) {
      add('invalid-prologue-category', 'opening.prologueCategory');
    }
    if (number(row.openedAtWeek, 'opening.openedAtWeek', 1) && (row.openedAtWeek > clock?.absoluteWeek ||
        (lead && lead.bornAtWeek !== row.openedAtWeek - STARTER_PARAMETERS.age * WEEKS_PER_SEASON))) {
      add('invalid-starter-age', 'opening.openedAtWeek');
    }
    token(row.historySeed, 'opening.historySeed');
    if (row.parametersId !== STARTER_PARAMETERS.id || row.scaleId !== STARTER_PARAMETERS.scaleId) {
      add('unsupported-opening-parameters', 'opening.parametersId');
    }
    try {
      if (starterAllocation(row.initialRatings).status !== 'complete') add('invalid-opening-allocation', 'opening.initialRatings');
    } catch {
      add('invalid-opening-allocation', 'opening.initialRatings');
    }
    if (lead && Object.entries(STARTER_PARAMETERS.talent).some(([name, value]) => lead.talent?.[name] !== value)) {
      add('starter-talent-mismatch', 'opening.athleteId');
    }
    if (lead && (!lead.ratings || !lead.physique || !lead.associationId)) add('incomplete-starter-profile', 'opening.athleteId');
    if (!Object.hasOwn(career, 'settlement')) add('missing-opening-settlement', 'settlement');
  }
  if (Object.hasOwn(career, 'settlement')) validateSettlement(career, byKind, add, verifyTaskReplay);
  return result();
}
