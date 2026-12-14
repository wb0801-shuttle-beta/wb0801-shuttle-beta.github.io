import { serviceLane } from '../match/rules.js';
import { adjustTactics } from '../match/engine.js';
import { runCompetition, stepCompetition } from '../match/doubles.js';
import { DOUBLES_PLANS } from '../match/doubles-court.js';
import { PARAMETERS } from '../match/parameters.js';
import { createDoublesStatistics, createSinglesStatistics } from '../match/statistics.js';
import { compileBatch, makeRoster, makeScore, reduceScore, sampleFrame } from './frame.js';

export function recordReplay(initial, { diagnostics = false } = {}) {
  const batches = [];
  const { state } = runCompetition(initial, { record: false, samples: true, onEvents: batch => batches.push(batch),
    decide: diagnostics ? () => ({ watchDiagnostics: true }) : undefined });
  return { initial, state, batches };
}

const compactEvent = event => ({ kind: event.kind, seq: event.seq, timeMs: event.timeMs, rally: event.rally,
  actor: event.actor, athleteId: event.athleteId, key: event.shot?.kind, winner: event.winner,
  reason: event.reason, result: event.result, parameters: event.kind === 'tactics-review' ? event.advice : undefined,
  strokeCount: event.strokes, points: event.pointsAfter ?? event.finalPoints ?? event.points,
  pointsAfter: event.pointsAfter, finalPoints: event.finalPoints, gameWins: event.gameWins });

export function createWatch(initial, { replay = null, labels = [], manualSide = 0, onEvents } = {}) {
  const roster = makeRoster(initial, labels);
  // An active checkpoint is stored just after the release. Reuse that release
  // for interpolation without emitting it again or adding another stroke.
  const flight = initial.phase === 'flight' ? initial.flight : null;
  const cursor = { pending: flight ? { seq:initial.seq, timeMs:initial.timeMs, rally:initial.rally,
    athleteId:initial.players[flight.actor].id, shot:flight, players:initial.players, actor:flight.actor } : null };
  const statistics = (roster.length === 4 ? createDoublesStatistics : createSinglesStatistics)({ keepSequenceRefs: false });
  let state = initial, score = makeScore(initial), still = initial.players, current = null, progress = 0;
  let playing = false, speed = 1, diagnostics = false, batchIndex = 0, waiting = Boolean(initial.interval);
  let recent = [], advice = [], lastPoint = null, lastFlight = null, latestStats = statistics.result();
  let frame = null;
  // A restored in-flight checkpoint already owns its current stroke. Read
  // confirmed events once, never count requestAnimationFrame callbacks.
  let strokes=initial.strokes ?? 0, call=null;

  // A stroke event shares its flight with the live engine. Observers get an
  // independent batch, so instrumentation cannot change that flight.
  const notify = events => { if (onEvents) onEvents(structuredClone(events)); };

  function accept(events, refresh) {
    statistics.accept(events);
    for (const event of events) {
      if (event.kind==='stroke') strokes++;
      if (event.kind==='point'||event.kind==='let'){
        call=event.kind==='point'?Object.freeze({phase:'point',winner:event.winner,
          reason:event.reason,strokes:event.strokes,serviceOver:score.server!==event.winner}):null;
        strokes=0;
      }
      score = reduceScore(score, event);
      if (event.players) still = event.players;
      if (event.kind === 'interval') advice = [];
      if (event.kind === 'tactics-review') advice.push(compactEvent(event));
      if (event.kind === 'point' || event.kind === 'let') lastPoint = compactEvent(event);
      if (event.kind === 'flight-end') lastFlight = { timeMs:event.timeMs, actualMs: event.elapsedMs, result: event.result,
        position: { ...event.ball }, receiver: event.receiver, contact: event.contact && { ...event.contact },
        reason: event.reception.contactMode ?? event.reception.readingMode, responsibility: event.responsibility && { ...event.responsibility },
        diagnosis:event.watchDiagnosis ?? null };
      recent.push(compactEvent(event));
      if (recent.length > 14) recent.shift();
    }
    if (refresh) latestStats = statistics.result();
    if (score.winner !== null) playing = false;
  }
  function nextBatch(samples = true) {
    if (replay) return replay.batches[batchIndex++] ?? [];
    if (batchIndex++ >= PARAMETERS.maxSteps) throw new RangeError('watch match safety limit reached');
    const next = stepCompetition(state, { samples, watchDiagnostics: samples && diagnostics });
    state = next.state;
    return next.events;
  }
  const adjustable = () => !replay && waiting && score.winner === null && state.interval !== null &&
    state.tactics[manualSide].mode === 'manual';

  function advance(delta, skipSetup = false) {
    if (!Number.isFinite(delta) || delta < 0) throw new RangeError('invalid playback delta');
    const shown = [];
    let budget = delta * speed;
    while (playing) {
      if (!current) {
        const events = nextBatch();
        if (events.length === 0) {
          playing = false;
          break;
        }
        current = compileBatch(events, cursor);
        progress = 0;
      }
      const segment = current.segment;
      const duration = segment?.presentationMs ?? 0;
      const advanceBy = skipSetup && segment?.kind === 'setup' ? duration - progress : Math.min(budget, duration - progress);
      progress += advanceBy;
      if (!(skipSetup && segment?.kind === 'setup')) budget -= advanceBy;
      if (progress < duration) break;
      if (segment && !skipSetup && budget === 0) break; // The actual endpoint can be drawn before the following batch.
      const events = current.events;
      accept(events, true);
      shown.push(...events.map(compactEvent));
      if (!replay && events.some(event => event.kind === 'interval') && state.tactics[manualSide].mode === 'manual') {
        waiting = true;
        playing = false;
      }
      current = null;
      progress = 0;
      frame = null;
      notify(events);
      if (skipSetup && segment?.kind === 'setup') break;
    }
    if (shown.length || current) frame = null;
    return shown;
  }

  return {
    play() { if (score.winner === null) { waiting = false; playing = true; } },
    pause() { playing = false; },
    setSpeed(value) {
      if (![1, 2, 4].includes(value)) throw new RangeError('unsupported viewing speed');
      speed = value;
    },
    setDiagnostics(value) { diagnostics = Boolean(value); frame = null; },
    advance,
    skipWaiting() {
      if (score.winner !== null || (!score.interval && current?.segment?.kind !== 'setup' && lastPoint?.timeMs !== score.logicalMs)) return [];
      waiting = false;
      playing = true;
      return advance(0, true);
    },
    adjust(key) {
      if (!adjustable()) throw new RangeError('manual commands require a displayed live interval');
      if (state.plans) {
        if (!Object.hasOwn(DOUBLES_PLANS, key)) throw new RangeError('unknown doubles plan');
        const { template, tempo, attack, target } = DOUBLES_PLANS[key];
        const adjusted = adjustTactics(state, manualSide, { template, tempo, attack, target });
        state = { ...adjusted, plans: state.plans.map((plan, side) => side === manualSide ? key : plan) };
      } else state = adjustTactics(state, manualSide, { template: key });
    },
    finish() {
      const pending = current?.events;
      current = null;
      playing = waiting = false;
      frame = null;
      if (pending) {
        accept(pending, true);
        notify(pending);
      }
      while (score.winner === null) {
        const events = nextBatch(false);
        if (!events.length) throw new RangeError('incomplete replay');
        accept(events, false);
        notify(events);
      }
      latestStats = statistics.result();
      cursor.pending = null;
      frame = null;
    },
    view() {
      const segment = current?.segment;
      if (!frame) {
        frame=sampleFrame(initial, segment, segment ? progress / (segment.presentationMs || 1) * segment.durationMs : 0,
          score, roster, still, diagnostics);
        if (frame.stroke) {
          frame=Object.freeze({...frame,broadcast:Object.freeze({phase:'flight',strokes})});
        } else if (segment?.kind==='setup') {
          // Preserve the adjudicated point during the existing return to base;
          // no time, RNG, pause or point is added. A let is not a scored point.
          const awarded=call && lastPoint.timeMs===segment.startMs && progress<1100;
          const broadcast=awarded ? call : Object.freeze({phase:'serve',side:score.server,lane:serviceLane(score).side});
          const landed=awarded && progress<480 && lastFlight?.timeMs===lastPoint.timeMs && lastFlight.result!=='contact';
          frame=Object.freeze({...frame,broadcast,...(landed?{landing:Object.freeze({
            position:Object.freeze({...lastFlight.position}),result:lastFlight.result,
            winner:call.winner,progress:progress/480,
          })}:{})});
        }
      }
      return { frame, score, playing, speed, canAdjust: adjustable(), canSkip: score.winner === null &&
        (Boolean(score.interval) || segment?.kind === 'setup'), complete: score.winner !== null,
      mode: replay ? 'replay' : 'live', tactics: state.tactics[manualSide].mode, advice: [...advice],
      recent: [...recent], lastPoint, lastFlight, stats: latestStats, phase: segment?.kind ?? null,
      buffer: { retainedBatches: replay ? replay.batches.length : Number(Boolean(current)),
        sampledPositions: segment?.end.samples?.length ?? 0, pendingStroke: Boolean(cursor.pending) } };
    },
    result() { return score.winner === null ? null : replay?.state ?? state; },
  };
}
