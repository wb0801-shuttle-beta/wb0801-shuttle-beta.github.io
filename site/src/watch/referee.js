import { gameWinner, LAWS, other } from '../match/rules.js';

const profiles = { 'en-female': 'af_heart', 'en-male': 'am_michael',
  'zh-female': 'zf_xiaobei', 'zh-male': 'zm_yunjian' };

export function refereeTokens(events, previousServer, language = 'en') {
  const point = events.findLast(event => event.kind === 'point');
  if (!point) return [];
  const game = events.findLast(event => event.kind === 'game-end');
  const match = events.findLast(event => event.kind === 'match-end');
  const side = game?.winner ?? point.winner;
  const score = game?.finalPoints ?? point.pointsAfter;
  const first = score[side], second = score[other(side)];
  const tokens = [];
  if (match || game) tokens.push(match ? 'match' : 'game');
  else {
    if (side !== previousServer) tokens.push('service');
    const next = score.map((n, i) => n + Number(i === side));
    if (gameWinner(next) === side) tokens.push(point.gameWins[side] === LAWS.gamesToWin - 1 ? 'matchpoint' : 'gamepoint');
  }
  tokens.push(String(first));
  if (language === 'en' && first === second) tokens.push('all');
  else {
    if (language === 'zh') tokens.push('ratio');
    tokens.push(String(second));
  }
  if (events.some(event => event.kind === 'interval')) tokens.push('interval');
  return tokens;
}

// The existing licensed bank is optional in local checkouts. Only a user gesture prepares it.
export function createReferee(global = globalThis, { context, destination } = {}) {
  let ctx, bank, profile = 'off', nodes = [], generation = 0, selection = 0, last = 0, scheduled = 0;
  let status = '静音';
  function stop() {
    generation++;
    for (const node of nodes) {
      node.onended = null;
      try { node.stop(); } catch {}
      node.disconnect();
    }
    nodes = [];
  }
  return {
    async prepare(key) {
      stop();
      const request = ++selection;
      profile = key;
      bank = null;
      if (key === 'off') { status = '静音'; return; }
      if (!Object.hasOwn(profiles, key) || (!context && !global.AudioContext)) { status = '当前浏览器语音不可用'; return; }
      status = '正在载入裁判语音';
      try {
        ctx ??= context ? context() : new global.AudioContext();
        await ctx.resume();
        if (request !== selection) return;
        const base = '/referee/neural-v1/' + key;
        const [manifest, wav] = await Promise.all([global.fetch(base + '.json'), global.fetch(base + '.wav')]);
        if (!manifest.ok || !wav.ok) throw new Error('missing voice bank');
        const [info, bytes] = await Promise.all([manifest.json(), wav.arrayBuffer()]);
        const buffer = await ctx.decodeAudioData(bytes);
        if (info.asset !== key || info.voice !== profiles[key] || info.engine !== 'Kokoro-82M' || !info.clips ||
            !Object.values(info.clips).every(row => Array.isArray(row) && row.length === 2 && row.every(Number.isFinite) &&
              row[0] >= 0 && row[1] > 0 && row[0] + row[1] <= buffer.duration + .001)) throw new Error('invalid voice bank');
        if (request !== selection) return;
        bank = { buffer, clips: info.clips };
        status = ctx.state === 'running' ? '裁判语音已就绪' : '浏览器暂停了音频';
      } catch {
        if (request === selection) status = '裁判语音资源不可用，保持静音';
      }
    },
    consume(events, previousServer, speed, { silent = false } = {}) {
      const point = events.findLast(event => event.kind === 'point');
      if (!point || point.seq <= last) return;
      last = point.seq;
      stop();
      if (silent || speed > 2 || !bank || ctx.state !== 'running' || global.document?.hidden) return;
      const at = events.indexOf(point);
      const server = events.slice(0, at).findLast(event => event.kind === 'point')?.winner ?? previousServer;
      const tokens = refereeTokens(events.slice(at), server, profile.slice(0, 2));
      if (tokens.some(token => !bank.clips[token])) { status = '缺少对应报分片段'; return; }
      const current = generation;
      const rate = speed === 2 ? 1.18 : 1;
      let start = ctx.currentTime + .025;
      try {
        // A managed destination may intentionally decline this point.
        // Only the standalone preview can connect straight to the device.
        const output = destination ? destination(stop) : ctx.destination;
        if (!output) return;
        for (const token of tokens) {
          const [offset, duration] = bank.clips[token];
          const node = ctx.createBufferSource();
          node.buffer = bank.buffer;
          node.playbackRate.value = rate;
          node.connect(output);
          nodes.push(node);
          node.start(start, offset, duration);
          start += duration / rate + .045;
        }
        nodes.at(-1).onended = () => { if (generation === current) stop(); };
        scheduled++;
      } catch {
        stop();
        status = '浏览器中断了裁判语音';
      }
    },
    reset() { stop(); last = 0; scheduled = 0; },
    stop,
    dispose() { stop(); selection++; if (!context) ctx?.close().catch(() => {}); },
    status: () => ({ status, profile, activeNodes: nodes.length, lastSequence: last, scheduled }),
  };
}
