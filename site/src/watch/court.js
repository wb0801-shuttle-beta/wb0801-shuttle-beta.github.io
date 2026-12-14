import { LAWS } from '../match/rules.js';
import { WATCH_FRAME_VERSION } from './frame.js';
import { paintShuttle } from './practice-visuals.js';

export const SHOT_LABELS = Object.freeze({
  'serve-short':'短发球', 'serve-long':'长发球', clear:'高远球', drop:'吊球', smash:'杀球', drive:'平抽',
  net:'搓放网', lift:'挑球', block:'挡网', push:'推球', kill:'扑球', 'counter-drive':'反抽',
});
export const POINT_LABELS = Object.freeze({
  net:'下网','short-of-net':'未过网','serve-out':'发球出界',out:'出界',
  unreturned:'落地','service-fault':'发球违例',
});
const colors = ['#70e5c1', '#f5ce83'];
const ink = '#10271f';
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export function mountWatchCourt(canvas) {
  const local=Number(canvas.dataset?.localSide);
  const names=local===0?['我方','对手']:local===1?['对手','我方']:local===-1?['金方','青方']:['A','B'];

  const ctx = canvas.getContext('2d', { alpha: false });
  let width = 0, height = 0, ratio = 1, last = null, disposed = false;
  function resize() {
    if (disposed) return;
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    ratio = Math.min(2, globalThis.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    if (last) draw(last);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  function draw(frame) {
    if (disposed || !width || !height) return;
    if (frame.version !== WATCH_FRAME_VERSION) throw new RangeError('unsupported court frame');
    last = frame;
    const portrait = width < height * 1.18;
    const court = LAWS.court;
    const scale = Math.min((width - 24) / (portrait ? 8.5 : 15.5), (height - 20) / (portrait ? 15.8 : 8.7));
    const project = (point, elevated = 0) => ({
      x: width / 2 + (portrait ? point.y : point.x) * scale,
      y: height * (portrait ? .53 : .55) + (portrait ? -point.x : point.y) * scale - elevated * scale * .4,
    });
    function line(a, b, color, weight = 1) {
      ctx.strokeStyle = color;
      ctx.lineWidth = weight;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    function dots(point, radius, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, 2 * Math.PI);
      ctx.fill();
    }
    function label(text, x, y, { size = 11, color = '#f8eee0', align = 'center' } = {}) {
      ctx.font = '600 ' + size + 'px system-ui, sans-serif';
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#132c29';
    ctx.fillRect(0, 0, width, height);
    const corners = (...crit) => project({ x: crit[0], y: crit[1] });
    const groundLine = (x, y, xx, yy, color = '#d6ece0', weight = 1) => line(corners(x,y), corners(xx,yy),color,weight);
    const { halfLength: l, doublesHalfWidth: w, singlesHalfWidth: s, doublesLongServiceLine: d, shortServiceLine: n } = court;
    const doubles = frame.players.length === 4;
    const a = corners(-l,-w), b = corners(l,w);
    ctx.fillStyle = '#23624f';
    ctx.fillRect(Math.min(a.x,b.x), Math.min(a.y,b.y), Math.abs(a.x-b.x), Math.abs(a.y-b.y));
    for (const side of [-1, 1]) {
      groundLine(side*l,-w,side*l,w);
      groundLine(-l,side*w,l,side*w, doubles ? '#e3f3e9' : '#799a8d');
      groundLine(-l,side*s,l,side*s, doubles ? '#91b4a5' : '#f3fbf6');
      groundLine(side*n,-w,side*n,w);
      groundLine(side*n,0,side*l,0);
      if (doubles) groundLine(side*d,-w,side*d,w);
    }
    groundLine(0,-w-.18,0,w+.18,'#101c20',5);
    groundLine(0,-w-.18,0,w+.18,'#f1dfad',2);
    for (const side of [0, 1]) {
      const marker = corners(frame.score.occupiedEnds[side] * (l + .52), 0);
      label(names[side], marker.x, marker.y, { color: colors[side] });
    }
    if (frame.diagnostic?.target) {
      const target = project(frame.diagnostic.target);
      const player = frame.players[frame.diagnostic.receiverSlot];
      if (player) line(project(player.position), target, '#f6adff', 1);
      line({ x:target.x-5, y:target.y }, { x:target.x+5, y:target.y }, '#f6adff', 2);
      line({ x:target.x, y:target.y-5 }, { x:target.x, y:target.y+5 }, '#f6adff', 2);
    }
    for (const player of frame.players) {
      const ground = project(player.position);
      const shoulder=player.body.shoulder ?? player.body.height*.82;
      const torso = project(player.position, shoulder * .7);
      const radius = clamp(scale * player.body.height * .18, 5, 10);
      const color = colors[player.side];
      dots(ground, radius + 1, '#101e20');
      line(ground, torso, color, 3);
      dots(torso, radius, color);
      label(names[player.side] + (doubles ? player.slot % 2 + 1 : ''), torso.x, torso.y,
        { size: 9, color: ink });
      const { action } = player;
      const usingLeft = player.hand === 'left';
      const faces = -frame.score.occupiedEnds[player.side];
      const side = (usingLeft ? -1 : 1) * faces;
      const ready = project({ x: player.position.x + faces * .21, y: player.position.y + .35 * side },
        shoulder * .78);
      if (action?.racketContact) {
        const anchor = project(action.racketContact, action.racketContact.h);
        const blend = action.phase === 'prepare' ? action.progress : action.phase === 'contact' ? 1 : 1 - action.progress;
        const racket = { x: ready.x + (anchor.x-ready.x)*blend, y: ready.y + (anchor.y-ready.y)*blend };
        line(torso, racket, '#f0e7c9', 1.5);
        dots(racket, 2.2, '#f3e3b5');
      } else line(torso, ready, '#f0e7c9', 1.1);
      if (frame.diagnostic) {
        const tip = project({ x: player.position.x + player.velocity.x * .21, y: player.position.y + player.velocity.y * .21 });
        line(ground, tip, color, 2);
      }
    }
    if (frame.shuttle) {
      const { position } = frame.shuttle, shadow = project(position), tip = project(position, position.h);
      dots(shadow, 2.4, '#172821');
      const [from,to]=frame.shuttle.tangent?.map(p=>project(p,p.h)) ?? [shadow,tip];
      ctx.save();
      paintShuttle(ctx,tip,Math.atan2(to.y-from.y,to.x-from.x),clamp(scale/22,.8,1.25));
      ctx.restore();
    }
    if (frame.stroke) {
      const player = frame.players.find(row => row.athleteId === frame.stroke.striker);
      label((player?.label ?? '') + ' · ' + SHOT_LABELS[frame.stroke.key], width / 2, 15,
        { size: 12, color: '#fff0cb' });
    }
  }
  return { draw, resize, dispose() { disposed = true; last = null; observer.disconnect(); } };
}
