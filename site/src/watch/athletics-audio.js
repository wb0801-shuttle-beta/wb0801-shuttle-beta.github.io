import * as recipes from './audio-recipes.js';
const { cheerSample233, renderSample232 } = recipes;

const preferenceKey = 'rec02-audio-v1';
export const soundChannels = Object.freeze({ master:'总音量', music:'背景音乐', court:'击球与脚步', crowd:'场馆反应', voice:'裁判语音' });
const defaults = { master:80, music:45, court:76, crowd:52, voice:85 };
const voiceChoices = ['en-female','zh-female','off'];
const courtKeys = { 'serve-short':'serve', 'serve-long':'serve', push:'drive', kill:'smash', 'counter-drive':'drive',
  clear:'clear', drop:'drop', smash:'smash', drive:'drive', net:'net', lift:'lift', block:'block' };

// Rearrange the published Manage1 pluck (audio-recipes.js / V3.1.1). One
// short mono buffer per grade; no imported clips, RNG, timers or new audio bus.
// [start, midi, duration, attack?, relative strength?] (times in seconds).
const revealNotes = {
  R:   [[0,72,.055]],
  SR:  [[0,72,.055],[.028,76,.054]],
  // A bright descending star on the flip. Gold gathers under the seam,
  // lands with the full figure at .18s, then resolves as its wings open.
  SSR: [[0,79,.13],[.079,76,.15],[.16,72,.17],[.079,84,.125,.008,.39]],
  UR:  [[0,48,.62,.18,.92],[0,55,.54,.18,.85],
        [.18,60,.62],[.18,67,.57],[.18,76,.51,.02,.72],
        [.4,72,.45],[.59,79,.79,.02,.8],[.68,72,.72,.04,.86]],
};
function revealPluck(notes,rate) {
  const length = Math.max(...notes.map(([at,,duration]) => Math.ceil((at+duration)*rate)));
  const samples = new Float32Array(length);
  for (const [at,midi,duration,attack=.014,strength=1] of notes) {
    const from = Math.round(at*rate), frequency = 440 * 2**((midi-69)/12);
    for (let i=0; i<duration*rate && i+from<length; i++) {
      const t = i/rate, p = 2*Math.PI*frequency*t;
      const edge = Math.min(1,t/attack,(duration-t)/.08);
      const tone = Math.sin(p) + .30*Math.sin(2*p)*Math.exp(-t/.12) + .10*Math.sin(3*p)*Math.exp(-t/.035);
      samples[from+i] += .115 * strength * tone * edge * Math.exp(-t/(duration*.42)) * .71;
    }
  }
  return [samples];
}

export function audioPreferences(raw) {
  const levels = Object.fromEntries(Object.entries(defaults).map(([key,value]) => {
    const saved = raw?.levels?.[key];
    return [key,Number.isInteger(saved) && saved >= 0 && saved <= 100 ? saved : value];
  }));
  return { levels, voice:voiceChoices.includes(raw?.voice) ? raw.voice : 'en-female', enabled:raw?.enabled !== false };
}

export function createAthleticsAudio(storage, global = globalThis) {
  let settings;
  try { settings = audioPreferences(JSON.parse(storage.getItem(preferenceKey))); }
  catch { settings = audioPreferences(null); }
  let audio, bus, scene, track, musicTimer, songIndex = 0, speed = 1, lastStroke = 0, lastPoint = 0, lastCourtBeat = -Infinity;
  const buffers = new Map(), effects = new Set(), footsteps = new Map();
  const gestureScenes = { menu:'Menu', manage:'Manage1', pre:'Pre' };
  const present = () => !global.document?.hidden && audio?.state === 'running' && settings.enabled;
  // Referee clips own their own queue across rally boundaries. Muting
  // cancels this queue, not just its gain, so unmuting cannot expose a tail.
  let cancelSpeech;
  const canSpeak = () => present() && settings.voice !== 'off' && settings.levels.voice && settings.levels.master;
  function silenceSpeech() {
    cancelSpeech?.();
    cancelSpeech = null;
  }
  function init() {
    if (audio) return audio;
    const Context = global.AudioContext ?? global.webkitAudioContext;
    if (!Context) throw new Error('unsupported audio');
    audio = new Context();
    bus = Object.fromEntries(Object.keys(soundChannels).map(key => [key,audio.createGain()]));
    for (const key of Object.keys(bus)) if (key !== 'master') bus[key].connect(bus.master);
    bus.master.connect(audio.destination);
    levels();
    return audio;
  }
  function levels() {
    if (bus) for (const [key,value] of Object.entries(settings.levels)) bus[key].gain.value = value / 100;
  }
  function save() {
    try { storage.setItem(preferenceKey,JSON.stringify(settings)); } catch { /* Use this page's preference. */ }
  }
  function stop(node) {
    if (!node) return;
    node.onended = null;
    try { node.stop(); } catch { /* Already finished. */ }
    node.disconnect();
  }
  let reveal;
  function stopReveal() {
    stop(reveal);
    reveal = null;
  }
  function playReveal(grade) {
    stopReveal();
    if (!present() || !settings.levels.master || !Object.hasOwn(revealNotes,grade)) return;
    try {
      const rate = 22050;
      const source = reveal = audio.createBufferSource();
      source.buffer = buffer('reveal:'+grade,() => revealPluck(revealNotes[grade],rate),rate);
      source.connect(bus.master);
      source.onended = () => { source.disconnect(); if (reveal === source) reveal = null; };
      source.start();
    } catch { stopReveal(); }
  }
  function stopEffects() {
    stopReveal();
    for (const source of effects) stop(source);
    effects.clear();
    footsteps.clear();
  }
  function stopMusic() {
    pendingMusic = null;
    clearTimeout(musicTimer);
    musicTimer = 0;
    stop(track);
    track = null;
  }
  function buffer(id, samples, rate) {
    if (buffers.has(id)) return buffers.get(id);
    const channels = samples();
    const result = audio.createBuffer(channels.length,channels[0].length,rate);
    channels.forEach((channel,index) => result.getChannelData(index).set(channel));
    buffers.set(id,result);
    return result;
  }
  // Each turn ends at a real task boundary. Promise microtasks by themselves
  // would keep blocking input. A job-local channel uses ordinary task priority.
  let pendingMusic;
  function audible() {
    return present() && settings.levels.music && settings.levels.master;
  }
  async function score(key,job) {
    // A page racing an older service worker must still boot with the prior
    // recipe. Only that mixed-version case retains the legacy synchronous cost.
    if (!recipes.musicSteps234) return recipes.renderMusic234(key);
    const steps = recipes.musicSteps234(key);
    let channel;
    try { if (global.MessageChannel) channel = new global.MessageChannel(); }
    catch { /* Timers are a slower task boundary in restricted web views. */ }
    try {
      for (;;) {
        const until = performance.now()+4;
        do {
          const part = steps.next();
          if (part.done) return part.value;
        } while (performance.now()<until);
        if (channel) {
          await new Promise(done => { channel.port1.onmessage = done; channel.port2.postMessage(null); });
        } else await new Promise(done => setTimeout(done,0));
        if (pendingMusic !== job || !audible()) return;
      }
    } finally {
      channel?.port1.close();
      channel?.port2.close();
    }
  }
  function music() {
    if (!audible() || !gestureScenes[scene] || track || musicTimer || pendingMusic) return;
    musicTimer = setTimeout(async () => {
      musicTimer = 0;
      if (!audible() || !gestureScenes[scene]) return;
      const key = scene === 'manage' && songIndex % 2 ? 'Manage2' : gestureScenes[scene];
      const job = pendingMusic = {};
      try {
        let song = buffers.get('music:'+key);
        if (!song) {
          const rendered = await score(key,job);
          if (!rendered || pendingMusic !== job || !audible()) return;
          song = buffer('music:'+key,() => [rendered.left,rendered.right],rendered.rate);
        }
        const next = audio.createBufferSource();
        next.buffer = song;
        // Keep the current management track and at most one other cached song.
        const musics = [...buffers.keys()].filter(id => id.startsWith('music:') && id !== 'music:'+key);
        for (const old of musics.slice(0,-1)) buffers.delete(old);
        next.loop = scene !== 'manage';
        next.connect(bus.music);
        next.onended = () => { next.disconnect(); if (track === next) { track = null; songIndex++; music(); } };
        track = next;
        next.start();
      } catch { if (pendingMusic === job) stopMusic(); }
      finally { if (pendingMusic === job) pendingMusic = null; }
    },80);
  }
  function effect(key, kind = 'court', tier = 0) {
    if (!present() || !settings.levels.master || !settings.levels[kind] || effects.size >= 8) return;
    const rate = 22050;
    let source;
    try {
      source = audio.createBufferSource();
      source.buffer = kind === 'court' ? buffer(key,() => {
        const samples=renderSample232(key,rate,1);
        // Keep footsteps beneath even a soft net shot. Apply once on cache fill.
        if (key==='foot') for (let i=0;i<samples.length;i++) samples[i]*=.5;
        return [samples];
      },rate) : buffer('claps:'+tier+':'+key,() => cheerSample233(tier,key,rate),rate);
      source.connect(bus[kind]);
      effects.add(source);
      source.onended = () => { effects.delete(source); source.disconnect(); };
      source.start();
    } catch { if (source) effects.delete(source); stop(source); }
  }
  return {
    context:init,
    playReveal, stopReveal,
    voiceBus(cancel) {
      if (!canSpeak()) return null;
      cancelSpeech = cancel;
      return bus.voice;
    },
    settings:() => structuredClone(settings),
    async enable() {
      settings.enabled = true;
      save();
      try { await init().resume(); music(); return present(); }
      catch { return false; }
    },
    disable() { settings.enabled = false; silenceSpeech(); save(); stopMusic(); stopEffects(); },
    update(next) {
      settings = audioPreferences({ ...settings,...next });
      if (!settings.levels.master) stopReveal();
      if (!canSpeak()) silenceSpeech();
      if (!settings.enabled || (!track && !audible())) stopMusic();
      levels(); save(); music();
    },
    ready:present,
    setScene(next) { if (scene !== next) { scene = next; stopMusic(); } music(); },
    setSpeed(value) { speed = value; if (speed > 2) stopEffects(); },
    suspend() { silenceSpeech(); stopMusic(); stopEffects(); },
    resetMatch() { lastStroke = lastPoint = 0; lastCourtBeat = -Infinity; stopEffects(); },
    clipEnded() { stopEffects(); },
    observeFrame(frame) {
      // Consume a hit even while muted, hidden or fast-forwarding. Playback
      // may otherwise unmute halfway through an old flight and hit it again.
      const newStroke = frame.stroke?.seq > lastStroke;
      if (newStroke) lastStroke = frame.stroke.seq;
      if (speed > 2 || !present()) return;
      // Setup walks and accelerated playback compress match time. Use the sound
      // clock so four players cannot stack steps or cover a fresh impact.
      const now = audio.currentTime;
      if (newStroke && !(frame.logicalMs - frame.stroke.contactAtMs > 80*speed)) {
        lastCourtBeat = now;
        effect(courtKeys[frame.stroke.key] ?? 'drive');
      }
      for (const athlete of frame.players) {
        const { position, athleteId } = athlete;
        const previous = footsteps.get(athleteId);
        const distance = previous ? Math.hypot(position.x-previous.x,position.y-previous.y) : 0;
        const moved = distance <= 1.2 ? distance + (previous?.moved ?? 0) : 0;
        const step = moved >= .58;
        // A suppressed step is spent, not queued for the next idle frame.
        footsteps.set(athleteId,{ ...position,moved:step ? 0 : moved });
        if (!step || now-lastCourtBeat < .18) continue;
        lastCourtBeat = now;
        effect('foot');
      }
    },
    observeEvents(events) {
      const point = events.findLast(event => event.kind === 'point');
      if (!point || point.seq <= lastPoint) return;
      lastPoint = point.seq;
      const end=events.findLast(event => event.kind==='flight-end' && event.timeMs===point.timeMs);
      if (end && speed===1 && end.result!=='contact') {
        effect(end.result==='net'?'mesh':['out','serve-out'].includes(end.result)?'out':'floor');
      }
      if (speed <= 2) effect(events.some(event => event.kind === 'game-end') ? 'key' : point.strokes >= 7 ? 'long' : 'normal','crowd');
    },
  };
}
