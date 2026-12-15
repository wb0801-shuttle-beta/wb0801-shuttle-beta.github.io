import { isToken } from './identity.js';

export const RNG_ALGORITHM = 'xoshiro128ss-1.1';
export const SEED_DERIVATION = 'sd-seed-fnv128-v1';
export const COMPETITIVE_STREAMS = Object.freeze(['match', 'training', 'growth', 'injury', 'world']);
const UINT32_SIZE = 0x100000000;
const FNV_OFFSET = 0x6c62272e07bb014262b821756295c58dn;
const FNV_PRIME = 0x1000000000000000000013bn;

function isOpaqueId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9:._/-]{1,160}$/.test(value);
}

export function isRngState(state) { return isToken(state); }

function requireSeed(seed) {
  if (!isToken(seed)) throw new TypeError('expected a nonzero 128-bit seed token');
}

function requireSeedContext(context) {
  if (!isOpaqueId(context?.worldSnapshotId)) throw new TypeError('invalid world snapshot ID');
  requireSeed(context.futureSeed);
}

function requireDomain(domain) {
  if (!COMPETITIVE_STREAMS.includes(domain)) throw new TypeError('unknown competitive domain');
}

function derive(parts) {
  // Only explicit ASCII fields can reach this function. NUL is an unambiguous separator.
  const input = [SEED_DERIVATION, ...parts].join('\0');
  let hash = FNV_OFFSET;
  for (let i = 0; i < input.length; i++) {
    hash = BigInt.asUintN(128, (hash ^ BigInt(input.charCodeAt(i))) * FNV_PRIME);
  }
  return { state: (hash || 1n).toString(16).padStart(32, '0'), draws: 0 };
}

export function deriveWorldHistoryStream(historySeed) {
  requireSeed(historySeed);
  return derive(['history', historySeed]);
}

export function deriveRecruitmentStream(context, taskId) {
  requireSeedContext(context);
  if (!isOpaqueId(taskId)) throw new TypeError('invalid recruitment stream ID');
  return derive(['future', context.worldSnapshotId, 'recruitment', taskId, context.futureSeed]);
}

export function createCareerRandomness(context, appearanceSeed) {
  requireSeedContext(context);
  requireSeed(appearanceSeed);
  const { worldSnapshotId, futureSeed } = context;
  return {
    algorithmId: RNG_ALGORITHM,
    competitive: Object.fromEntries(COMPETITIVE_STREAMS.map(domain =>
      [domain, derive(['future', worldSnapshotId, 'domain', domain, futureSeed])])),
    presentation: { algorithmId: 'appearance-seed-v1', seed: appearanceSeed },
  };
}

export function deriveTaskStream(context, domain, taskId) {
  requireSeedContext(context);
  requireDomain(domain);
  if (!isOpaqueId(taskId)) throw new TypeError('invalid stable task ID');
  return derive(['future', context.worldSnapshotId, 'task', domain, taskId, context.futureSeed]);
}

const rotl = (word, bits) => (word << bits | word >>> (32 - bits)) >>> 0;
const hex = word => (word >>> 0).toString(16).padStart(8, '0');

export function createRandomCursor(algorithmId, state) {
  if (algorithmId !== RNG_ALGORITHM) throw new TypeError('unsupported random algorithm');
  const keys = state && typeof state === 'object' ? Object.keys(state) : [];
  if (keys.length !== 2 || !keys.includes('state') || !keys.includes('draws') || !isRngState(state.state) ||
      !Number.isSafeInteger(state.draws) || state.draws < 0) throw new TypeError('invalid random state');
  const raw = state.state;
  let s0 = Number.parseInt(raw.slice(0, 8), 16), s1 = Number.parseInt(raw.slice(8, 16), 16),
    s2 = Number.parseInt(raw.slice(16, 24), 16), s3 = Number.parseInt(raw.slice(24, 32), 16), draws = state.draws;

  // xoshiro128** 1.1 by Blackman and Vigna, public domain reference (see docs).
  function transition() {
    const shifted = s1 << 9;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= shifted;
    s3 = rotl(s3, 11);
  }

  function uint32() {
    if (draws === Number.MAX_SAFE_INTEGER) throw new RangeError('random draw counter exhausted');
    const value = Math.imul(rotl(Math.imul(s1, 5), 7), 9) >>> 0;
    transition();
    draws++;
    return value;
  }

  // Replay checks every cursor. Its intermediate output words are discarded,
  // so use the same transition without the output scrambler or per-draw guard.
  function consume(count) {
    if (!Number.isSafeInteger(count) || count < 0 || count > Number.MAX_SAFE_INTEGER - draws)
      throw new RangeError('invalid random draw count');
    for (let i=0;i<count;i++) transition();
    draws+=count;
  }

  function integer(min, max) {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) throw new RangeError('invalid integer bounds');
    const span = max - min + 1;
    if (span < 1 || span > UINT32_SIZE) throw new RangeError('invalid integer bounds');
    const ceiling = UINT32_SIZE - (UINT32_SIZE % span);
    const old0 = s0, old1 = s1, old2 = s2, old3 = s3, oldDraws = draws;
    try {
      let value;
      do { value = uint32(); } while (value >= ceiling);
      return min + (value % span);
    } catch (error) {
      // A rejected draw may reach exhaustion before a value was produced.
      s0 = old0; s1 = old1; s2 = old2; s3 = old3; draws = oldDraws;
      throw error;
    }
  }

  return Object.freeze({ uint32, integer, consume, uniform: () => uint32() / UINT32_SIZE,
    snapshot: () => ({ state: hex(s0) + hex(s1) + hex(s2) + hex(s3), draws }) });
}
