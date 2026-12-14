export const ENCODING_ID = 'sd-pg2-json-v1';
export const JSON_LIMITS = Object.freeze({ maxDepth: 96, maxBytes: 32 * 1024 * 1024 });
const encoder = new TextEncoder();
const token = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null|[{}\[\],:]/y;
const whitespace = /[\x20\t\n\r]*/y;
const byteLength = value => encoder.encode(value).length;

function limits({ maxDepth = JSON_LIMITS.maxDepth, maxBytes = JSON_LIMITS.maxBytes } = {}) {
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > JSON_LIMITS.maxDepth ||
      !Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > JSON_LIMITS.maxBytes) throw new RangeError('invalid JSON limits');
  return { maxDepth, maxBytes };
}

function checkString(value) {
  if (!value.isWellFormed()) throw new SyntaxError('ill-formed Unicode sequence');
  return value;
}

// Scan before constructing any archive object. Property names are compared after unescaping.
export function parseStrictJSON(text, options) {
  const { maxDepth, maxBytes } = limits(options);
  if (typeof text !== 'string') throw new TypeError('expected JSON text');
  if (text.length > maxBytes || byteLength(text) > maxBytes) throw new RangeError('JSON exceeds bytes limit');
  const lexeme = new RegExp(token), spaces = new RegExp(whitespace);
  let cursor = 0, current;
  function next() {
    spaces.lastIndex = cursor;
    spaces.exec(text);
    lexeme.lastIndex = spaces.lastIndex;
    cursor = lexeme.lastIndex;
    if (cursor === text.length) { current = null; return; }
    const match = lexeme.exec(text);
    if (!match) throw new SyntaxError('invalid JSON token');
    cursor = lexeme.lastIndex;
    current = match[0];
  }
  function need(value) {
    if (current !== value) throw new SyntaxError('invalid JSON structure');
    next();
  }
  function read(depth) {
    if (current === '{' || current === '[') {
      if (depth >= maxDepth) throw new RangeError('JSON exceeds depth limit');
      const object = current === '{';
      const close = object ? '}' : ']';
      const keys = object ? new Set() : null;
      next();
      if (current !== close) {
        do {
          if (keys) {
            if (!current?.startsWith('"')) throw new SyntaxError('invalid JSON property');
            const key = checkString(JSON.parse(current));
            if (keys.has(key)) throw new SyntaxError('duplicate JSON key');
            keys.add(key);
            next();
            need(':');
          }
          read(depth + 1);
          if (current !== ',') break;
          next();
        } while (true);
      }
      need(close);
    } else {
      if (current?.startsWith('"')) checkString(JSON.parse(current));
      else if (current && /^[-0-9]/.test(current)) {
        if (!Number.isFinite(Number(current))) throw new SyntaxError('invalid JSON number');
      } else if (!['true', 'false', 'null'].includes(current)) throw new SyntaxError('invalid JSON value');
      next();
    }
  }
  next();
  read(0);
  if (current !== null) throw new SyntaxError('trailing JSON data');
  return JSON.parse(text);
}

export function canonicalJSON(value, options) {
  const { maxDepth, maxBytes } = limits(options);
  function encode(item, depth) {
    if (typeof item === 'string') return JSON.stringify(checkString(item));
    if (item === null || typeof item === 'boolean' || Number.isFinite(item)) return JSON.stringify(item);
    if (!item || typeof item !== 'object') throw new TypeError('expected finite plain JSON');
    if (depth >= maxDepth) throw new RangeError('JSON exceeds depth limit');
    if (Array.isArray(item)) {
      if (Object.keys(item).length !== item.length || !Array.from(item.keys()).every(key => Object.hasOwn(item, key))) {
        throw new TypeError('expected dense JSON array');
      }
      return '[' + item.map(row => encode(row, depth + 1)).join(',') + ']';
    }
    if (![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw new TypeError('expected plain JSON object');
    return '{' + Object.keys(item).sort().map(key => JSON.stringify(checkString(key)) + ':' + encode(item[key], depth + 1)).join(',') + '}';
  }
  const encoded = encode(value, 0);
  if (encoded.length > maxBytes || byteLength(encoded) > maxBytes) throw new RangeError('JSON exceeds bytes limit');
  return encoded;
}

export const sha256Text = text => sha256Bytes(encoder.encode(text));

async function sha256Bytes(input) {
  const bytes = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}

const domainPrefix = domain => `shuttle-pg2-v1/${domain}\0`;
export const digestText = (domain, text) => sha256Text(domainPrefix(domain) + text);

// One UTF-8 encoding serves both the byte guard and the exact, domain-separated hash.
// The prefix is ASCII, so its length on the wire is exactly its JS length.
export async function digestSnapshot(snapshot) {
  const prefix = domainPrefix('snapshot');
  if (snapshot.length > JSON_LIMITS.maxBytes) throw new RangeError('snapshot exceeds checkpoint bytes limit');
  const input = encoder.encode(prefix + snapshot);
  if (input.byteLength - prefix.length > JSON_LIMITS.maxBytes) throw new RangeError('snapshot exceeds checkpoint bytes limit');
  return sha256Bytes(input);
}
export const digestJSON = (domain, value) => digestText(domain, canonicalJSON(value));
export const utf8Bytes = byteLength;

// WebCrypto needs a contiguous BufferSource. Reuse a private, bounded slab for
// a replay burst rather than rebuilding a UTF-16 season and encoding it at
// every command. digest() copies the input synchronously (WebCrypto step 2);
// consumers of an earlier handle never retain a view into this slab.
export function snapshotHashBuffer() {
  const prefix = encoder.encode(domainPrefix('snapshot'));
  let scratch;
  return parts => {
    let size = prefix.length;
    for (const part of parts) size += part === ',' ? 1 : part.length;
    if (size - prefix.length > JSON_LIMITS.maxBytes) throw new RangeError('snapshot exceeds checkpoint bytes limit');
    if (!scratch || size > scratch.length) {
      const block = 256 * 1024;
      scratch = new Uint8Array(Math.min(JSON_LIMITS.maxBytes + prefix.length, Math.ceil(size / block) * block));
      scratch.set(prefix);
    }
    let at = prefix.length;
    for (const part of parts) {
      if (part === ',') scratch[at++] = 44;
      else { scratch.set(part, at); at += part.length; }
    }
    return sha256Bytes(scratch.subarray(0, size));
  };
}
