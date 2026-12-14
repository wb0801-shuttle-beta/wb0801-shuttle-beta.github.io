import { rowBytes } from './incremental-contract.js';

export const PG3_DB_PREFIX = 'shuttle-dynasty-pg3-isolated-';
export const PG4_DB_PREFIX = 'shuttle-dynasty-pg4-isolated-';
export const WRITER_EPOCH_KEY = '@writer-epoch';
const stores = ['slots', 'keys', 'heads', 'segments', 'checkpoints', 'confirmations', 'transactions', 'effects'];
const archiveStores = ['chunks', 'archives', 'coldIndex', 'coldSegments', 'rollbacks', 'archiveRepairs'];
export const storageKey = (slot, id) => `${slot}/${id}`;
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const readGroup = (tx, items, done) => {
  const results = [];
  if (!items.length) return done(results);
  let remain = items.length;
  for (const [i, [store, key]] of items.entries()) {
    const request = tx.objectStore(store).get(key);
    request.onsuccess = () => {
      results[i] = request.result;
      if (--remain === 0) done(results);
    };
  }
};

export class AcknowledgementLost extends Error {
  constructor() { super('native transaction completed before client acknowledgement'); this.name = 'AcknowledgementLost'; }
}

export async function connectIncremental(name, archival = false) {
  const prefix = archival ? PG4_DB_PREFIX : PG3_DB_PREFIX;
  if (typeof name !== 'string' || !name.startsWith(prefix) || !/^[a-zA-Z0-9-]{1,72}$/.test(name.slice(prefix.length))) {
    throw new TypeError('isolated checkpoint database name required');
  }
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => (archival ? [...stores, ...archiveStores] : stores).forEach(store => request.result.createObjectStore(store));
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      reject(new Error('old connection blocks isolated database'));
      request.onsuccess = () => request.result.close();
    };
    request.onsuccess = () => resolve(request.result);
  });
  db.onversionchange = () => db.close();
  return db;
}

export function readRecords(db, items, meter) {
  if (!items.length) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([...new Set(items.map(([table]) => table))], 'readonly');
    let values;
    readGroup(tx, items, result => { values = result; });
    tx.onabort = () => reject(tx.error ?? new Error('PG-3 read transaction aborted'));
    tx.oncomplete = () => {
      try {
        if (meter) {
          for (const [i, [table, key]] of items.entries()) {
            if (values[i] !== undefined) meter[table] = (meter[table] ?? 0) + rowBytes(key) + rowBytes(values[i]);
          }
        }
        resolve(values);
      } catch (error) { reject(error); }
    };
  });
}

export function registerWriterEpoch(db, epoch) {
  if (!Number.isSafeInteger(epoch) || epoch < 1) throw new RangeError('invalid writer epoch');
  return new Promise((resolve, reject) => {
    const tx = db.transaction('keys', 'readwrite', { durability: 'strict' });
    let registered = false;
    tx.onabort = () => reject(tx.error ?? new Error('writer epoch registration aborted'));
    tx.oncomplete = () => resolve(registered);
    const keys = tx.objectStore('keys');
    const request = keys.get(WRITER_EPOCH_KEY);
    request.onsuccess = () => {
      const previous = request.result;
      if (previous !== undefined && (!Number.isSafeInteger(previous) || previous > epoch)) return;
      if (previous !== epoch) keys.put(epoch, WRITER_EPOCH_KEY);
      registered = true;
    };
  });
}

// Compare every saved byte, including the tail, without a JS callback per
// byte inside the strict IDB transaction. Do not trust the chunk key alone.
function equalChunk(prior, bytes) {
  if (!(prior instanceof Uint8Array) || prior.length !== bytes.length) return false;
  for (let i = 0; i < prior.length; i++) if (prior[i] !== bytes[i]) return false;
  return true;
}

// Crypto and gameplay verification have finished by this point. This transaction only uses native IDB requests.
export function publishBatch(db, { slot, parent, pointer, inserts, identityChecks = [], guards = [], shared = [], removals = [], replacements = [] }, fault = {}) {
  if (fault.kind === 'before-write') return Promise.reject(new Error('injected failure before write'));
  return new Promise((resolve, reject) => {
    const tx = db.transaction(Array.from(db.objectStoreNames), 'readwrite', { durability: 'strict' });
    let status = 'conflict', failure, written = {}, read = {};
    tx.onabort = () => reject(failure ?? tx.error ?? new DOMException('PG-3 write aborted', 'AbortError'));
    tx.oncomplete = () => {
      if (status === 'committed' && fault.kind === 'lost-ack') reject(new AcknowledgementLost());
      else resolve({ status, read, written });
    };
    const checks = [['slots', slot], ...identityChecks, ...guards.map(row => row.slice(0, 2)), ...shared.map(row => row.slice(0, 2))];
    readGroup(tx, checks, ([current, ...matches]) => {
      if (!same(current, parent) || matches.slice(0, identityChecks.length).some(row => row !== undefined) ||
          guards.some(([, , prior], i) => !same(prior, matches[identityChecks.length + i]))) return;
      try {
        const missing = shared.filter(([name, key, bytes], i) => {
          const prior = matches[identityChecks.length + guards.length + i];
          if (prior === undefined) return true;
          if (!equalChunk(prior, bytes)) {
            throw new Error('existing shared checkpoint chunk is corrupt');
          }
          read[name] = (read[name] ?? 0) + rowBytes(key) + prior.byteLength;
          return false;
        });
        for (const [name, key, row] of [...inserts, ...missing]) {
          tx.objectStore(name).add(row, key);
          written[name] = (written[name] ?? 0) + rowBytes(key) + rowBytes(row);
        }
        for (const [name, key, row] of replacements) {
          tx.objectStore(name).put(row, key);
          written[name] = (written[name] ?? 0) + rowBytes(key) + rowBytes(row);
        }
        for (const [name, key] of removals) tx.objectStore(name).delete(key);
        for (const [name, key, value] of guards) {
          if (value !== undefined) read[name] = (read[name] ?? 0) + rowBytes(key) + rowBytes(value);
        }
        tx.objectStore('slots').put(pointer, slot);
        written.slots = rowBytes(pointer) + rowBytes(slot);
        read.slots = current === undefined ? 0 : rowBytes(current) + rowBytes(slot);
        status = 'committed';
        if (fault.kind === 'abort') { tx.abort(); return; }
        if (fault.kind === 'close-probe') {
          fault.onQueued?.();
          const deadline = performance.now() + 3000;
          const hold = () => {
            if (performance.now() < deadline) tx.objectStore('slots').get(slot).onsuccess = hold;
          };
          hold();
        }
      } catch (error) { failure = error; tx.abort(); }
    });
  });
}
