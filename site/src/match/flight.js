import { LAWS, netHeight } from './rules.js';
import { clamp, length, PARAMETERS, SHOT_PARAMETERS } from './parameters.js';

function curveHeight(from, first, second, u) {
  const v = 1 - u;
  return v * (v * v * from + 3 * v * u * first + 3 * u * u * second);
}

// A cubic in distance, and logarithmic horizontal progress in time. The two
// models let contact angle, net aperture and velocity remain separate quantities.
export function buildFlight(kind, from, to, quality, verticalError = 0, launchCeiling) {
  const spec = SHOT_PARAMETERS[kind];
  const distance = length(to.x - from.x, to.y - from.y);
  const u = clamp(-from.x / (to.x - from.x), 0.001, 0.999), v = 1 - u;
  const netY = from.y + (to.y - from.y) * u;
  const aimHeight = netHeight(netY) + spec.clearance;
  let first = from.h + spec.rise, second;
  if (spec.shape === 'descending') {
    first = Math.max(0.15, from.h - spec.rise);
    second = clamp((aimHeight - v ** 3 * from.h - 3 * v * v * u * first) / (3 * v * u * u),
      0.12, Math.max(0.12, first - .02));
  } else if (spec.shape === 'lob') {
    first = Math.max(from.h + .9, spec.rise + 1.12);
    second = 5.35 + spec.clearance;
    const rise = (aimHeight - curveHeight(from.h, first, second, u)) / (3 * u * v);
    first += Math.max(0, rise);
    second += Math.max(0, rise);
  } else {
    second = 1.65 + spec.clearance;
    // Preserve the takeoff slope of drives/drops when the second control suffices.
    const needed = (aimHeight - curveHeight(from.h, first, second, u)) / (3 * v * u * u);
    const next = clamp(second + needed, 0.24, 3.45);
    first += (needed - (next - second)) * u / v;
    second = next;
    if (kind.startsWith('serve-')) first = Math.max(first, from.h + 0.18);
  }
  // Aim and execution are distinct. The perturbation can genuinely hit the net.
  first = clamp(first + verticalError, 0.08, 9);
  second = clamp(second + verticalError, 0.06, 9);
  const durationMs = Math.round(clamp(spec.durationMs * (0.69 + 0.31 * distance / (spec.depth + 2.8)) *
    (1.15 - .24 * quality), PARAMETERS.minFlightMs, PARAMETERS.maxFlightMs));
  const flight = { kind, from, to, durationMs, controls: [first, second], drag: spec.drag,
    averageHorizontalMps: distance * 1000 / durationMs,
    angleDeg: Math.atan2(3 * (first - from.h), distance) * 180 / Math.PI };
  const initialMps = speedAt(flight, 0);
  if (launchCeiling === undefined || initialMps <= launchCeiling) return { ...flight, initialMps };
  // Speed scales inversely with duration for the same trajectory. Retiming
  // changes real observation, arrival, and response time; it preserves aim.
  flight.durationMs = Math.ceil(durationMs * initialMps / launchCeiling);
  if (flight.durationMs > PARAMETERS.maxFlightMs) throw new RangeError('shot launch ceiling cannot support this flight');
  flight.averageHorizontalMps = distance * 1000 / flight.durationMs;
  return { ...flight, initialMps: speedAt(flight, 0) };
}

function progress(flight, elapsedMs) {
  return Math.log1p(flight.drag * clamp(elapsedMs / flight.durationMs, 0, 1)) / Math.log1p(flight.drag);
}

export function sampleFlight(flight, elapsedMs) {
  if (elapsedMs <= 0) return { ...flight.from };
  if (elapsedMs >= flight.durationMs) return { ...flight.to, h: 0 };
  const u = progress(flight, elapsedMs);
  const [first, second] = flight.controls;
  return { x: flight.from.x + (flight.to.x - flight.from.x) * u,
    y: flight.from.y + (flight.to.y - flight.from.y) * u, h: curveHeight(flight.from.h, first, second, u) };
}

export function velocityAt(flight, elapsedMs) {
  const u = progress(flight, elapsedMs), v = 1 - u;
  const rate = flight.drag * 1000 / (flight.durationMs * Math.log1p(flight.drag) *
    (1 + flight.drag * clamp(elapsedMs / flight.durationMs, 0, 1)));
  const [first, second] = flight.controls;
  return { x: (flight.to.x - flight.from.x) * rate, y: (flight.to.y - flight.from.y) * rate,
    h: 3 * (v * v * (first - flight.from.h) + 2 * v * u * (second - first) - u * u * second) * rate };
}

export function speedAt(flight, elapsedMs) {
  const { x, y, h } = velocityAt(flight, elapsedMs);
  return Math.hypot(x, y, h);
}

export function terminalFlight(flight) {
  const u = -flight.from.x / (flight.to.x - flight.from.x);
  let crossing = null;
  if (u > 0 && u < 1) {
    const ms = Math.expm1(u * Math.log1p(flight.drag)) / flight.drag * flight.durationMs;
    crossing = { ...sampleFlight(flight, ms), x: 0, ms };
    if (Math.abs(crossing.y) > LAWS.court.doublesHalfWidth || crossing.h <= netHeight(crossing.y)) {
      return { ms, reason: 'net', ball: { x: 0, y: crossing.y, h: crossing.h }, crossing };
    }
  }
  return { ms: flight.durationMs, reason: 'landing', ball: { ...flight.to, h: 0 }, crossing };
}
