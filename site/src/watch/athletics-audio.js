import { cheerSample233, renderMusic234, renderSample232 } from './audio-recipes.js';

const preferenceKey = 'rec02-audio-v1';
export const soundChannels = Object.freeze({ master:'总音量', music:'背景音乐', court:'击球与脚步', crowd:'场馆反应', voice:'裁判语音' });
const defaults = { master:80, music:45, court:76, crowd:52, voice:85 };
const voiceChoices = ['en-female','zh-female','off'];
const courtKeys = { 'serve-short':'serve', 'serve-long':'serve', push:'drive', kill:'smash', counter:'drive',
  clear:'clear', drop:'drop', smash:'smash', drive:'drive', net:'net', lift:'lift', block:'block' };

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
  let audio, bus, scene, track, musicTimer, songIndex = 0, speed = 1, lastStroke = 0, lastPoint = 0, lastFoot = -Infinity;
  const buffers = new Map(), effects = new Set(), footsteps = new Map();
  const gestureScenes = { menu:'Menu', manage:'Manage1', pre:'Pre' };
  const present = () => !global.document?.hidden && audio?.state === 'running' && settings.enabled;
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
  function stopEffects() {
    for (const source of effects) stop(source);
    effects.clear();
    footsteps.clear();
  }
  function stopMusic() {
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
  function music() {
    if (!present() || !gestureScenes[scene] || track || musicTimer || !settings.levels.music || !settings.levels.master) return;
    musicTimer = setTimeout(() => {
      musicTimer = 0;
      if (!present() || !gestureScenes[scene]) return;
      const key = scene === 'manage' && songIndex % 2 ? 'Manage2' : gestureScenes[scene];
      try {
        const next = audio.createBufferSource();
        next.buffer = buffer('music:'+key,() => { const rendered = renderMusic234(key); return [rendered.left,rendered.right]; },22050);
        // Keep the current management track and at most one other cached song.
        const musics = [...buffers.keys()].filter(id => id.startsWith('music:') && id !== 'music:'+key);
        for (const old of musics.slice(0,-1)) buffers.delete(old);
        next.loop = scene !== 'manage';
        next.connect(bus.music);
        next.onended = () => { next.disconnect(); if (track === next) { track = null; songIndex++; music(); } };
        track = next;
        next.start();
      } catch { stopMusic(); }
    },80);
  }
  function effect(key, kind = 'court', tier = 0) {
    if (!present() || !settings.levels.master || !settings.levels[kind] || effects.size >= 8) return;
    const rate = 22050;
    let source;
    try {
      source = audio.createBufferSource();
      source.buffer = kind === 'court' ? buffer(key,() => [renderSample232(key,rate,1)],rate) :
        buffer('claps:'+tier+':'+key,() => cheerSample233(tier,key,rate),rate);
      source.connect(bus[kind]);
      effects.add(source);
      source.onended = () => { effects.delete(source); source.disconnect(); };
      source.start();
    } catch { if (source) effects.delete(source); stop(source); }
  }
  return {
    context:init,
    voiceBus:() => bus?.voice,
    settings:() => structuredClone(settings),
    async enable() {
      settings.enabled = true;
      save();
      try { await init().resume(); music(); return present(); }
      catch { return false; }
    },
    disable() { settings.enabled = false; save(); stopMusic(); stopEffects(); },
    update(next) { settings = audioPreferences({ ...settings,...next }); levels(); save(); music(); },
    ready:present,
    setScene(next) { if (scene !== next) { scene = next; stopMusic(); } music(); },
    setSpeed(value) { speed = value; if (speed > 2) stopEffects(); },
    suspend() { stopMusic(); stopEffects(); },
    resetMatch() { lastStroke = lastPoint = 0; lastFoot = -Infinity; stopEffects(); },
    clipEnded() { stopEffects(); },
    observeFrame(frame) {
      if (speed > 2 || !present()) return;
      if (frame.stroke?.seq > lastStroke) {
        lastStroke = frame.stroke.seq;
        effect(courtKeys[frame.stroke.key] ?? 'drive');
      }
      for (const athlete of frame.players) {
        const { position, athleteId } = athlete;
        const previous = footsteps.get(athleteId);
        const distance = previous ? Math.hypot(position.x-previous.x,position.y-previous.y) : 0;
        const moved = distance <= 1.2 ? distance + (previous?.moved ?? 0) : 0;
        footsteps.set(athleteId,{ ...position,moved });
        if (moved < .58 || frame.logicalMs-lastFoot < 130) continue;
        lastFoot = frame.logicalMs;
        footsteps.set(athleteId,{ ...position,moved:0 });
        effect('foot');
      }
    },
    observeEvents(events) {
      const point = events.findLast(event => event.kind === 'point');
      if (!point || point.seq <= lastPoint) return;
      lastPoint = point.seq;
      if (speed <= 2) effect(events.some(event => event.kind === 'game-end') ? 'key' : point.strokes >= 7 ? 'long' : 'normal','crowd');
    },
  };
}
