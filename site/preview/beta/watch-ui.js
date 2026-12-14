import { readAthleteBody } from '../../src/core/physique.js';
import { gameWinner, LAWS } from '../../src/match/rules.js';
import { POINT_LABELS } from '../../src/watch/court.js';
import { WATCH_FRAME_VERSION } from '../../src/watch/frame.js';

// Only the original player owns the sub-rally cursor, score and consumed audio
// events. Keep one paused clip in memory, never a second copy of career state.
export function createWatchBookmarks() {
  let parked = new WeakMap();
  return {
    capture(trial, {id,team,slotKey,child,tieKey,livePlan}, matchId, player) {
      const {slot,state:{careerId},session:{id:head}} = trial;
      const item = {
        id, team, player, livePlan,
        park() {
          player.pause();
          parked = new WeakMap([[trial,item]]);
        },
        matches(next, currentMatch) {
          return Boolean(matchId) && currentMatch === matchId && next.id === id &&
            next.team === team && next.slotKey === slotKey && next.child === child && next.tieKey === tieKey;
        },
        async current() {
          await trial.reload();
          return Boolean(head) && trial.session.id === head && trial.slot === slot &&
            trial.state.careerId === careerId && !trial.blocked && !trial.pending().length;
        }
      };
      return item;
    },
    async take(trial, id, team) {
      const item = parked.get(trial);
      parked = new WeakMap(); // Switching projects, even to warm-up, drops the old clip.
      if (item && item.id === id && item.team === team && await item.current()) return item;
    }
  };
}

// A finished match has no live boundary to return to. Keep the real paused
// player on screen until the user explicitly chooses to see the saved result.
export function confirmWatchExit(root,leave) {
  if (root.querySelector('#watch-leave')) return;
  const dialog=root.ownerDocument.createElement('dialog');
  dialog.id='watch-leave';
  dialog.className='bottom-sheet';
  dialog.setAttribute('aria-labelledby','watch-leave-title');
  dialog.setAttribute('aria-describedby','watch-leave-note');
  dialog.innerHTML=`<form method="dialog" class="stack">
    <h2 id="watch-leave-title">比赛还没看完，确定离开？</h2>
    <p id="watch-leave-note">赛果已保存。离开或刷新后可能会看到最终比分，无法从这里继续播放。</p>
    <div class="buttons"><button class="primary" autofocus value="stay">留在本场</button>
      <button class="soft" value="leave">确认离开</button></div>
  </form>`;
  dialog.addEventListener('close',()=>{
    if (!root.contains(dialog)) return;
    dialog.remove();
    if (dialog.returnValue==='leave') leave();
    else root.querySelector('[data-action="watch-pause"]')?.focus({preventScroll:true});
  },{once:true});
  root.append(dialog);
  dialog.showModal();
}

// Neutral pre-match warm-up, not a prediction about the first serve, game or ends.
export function warmupFrame(trial,members) {
  const people=trial.state.development.career.entities.athletes;
  const players=members.flatMap((ids,side)=>ids.map((athleteId,i)=>{
    const row=people.find(athlete=>athlete.id===athleteId);
    if(!row)return null;
    const body=readAthleteBody(row,trial.state.clock.absoluteWeek);
    if (!body.geometry) return null;
    return {athleteId,slot:side*ids.length+i,side,hand:row.hand,label:row.name,
      body:{height:body.heightMm/1000,shoulder:body.geometry.shoulderHeightMm/1000},
      position:{x:(side?1:-1)*(3.8+i*.5),y:ids.length===1?0:(i?1.25:-1.25)},
      motionHint:'idle',action:null};
  }));
  if (!players.length || players.includes(null))return null;
  return {version:WATCH_FRAME_VERSION,logicalMs:0,players,shuttle:null,stroke:null,
    score:{occupiedEnds:[-1,1],points:[0,0]}};
}

export function watchSignal(score,sides=['A','B']) {
  if(score.winner!==null)return '完赛';
  if(score.interval)return score.interval==='between-games'?'局间休息':'局中间歇';
  const calls=[];
  for(const side of [0,1]){
    const next=score.points.map((n,index)=>n+Number(side===index));
    if(gameWinner(next)===side)calls.push(sides[side]+
      (score.gameWins[side]===LAWS.gamesToWin-1?' 赛点':' 局点'));
  }
  return calls.join(' · ') || '第 '+(score.games.length+1)+' 局';
}

const text=(node,value)=>{
  if(node.textContent!==value)node.textContent=value;
};
export function playbackState(root,playing){
  const button=root.querySelector('[data-action="watch-pause"]');
  button.hidden=false;
  button.textContent=playing?'暂停':'继续播放';
  root.dataset.playback=playing?'playing':'paused';
  root.querySelector('#watch-next').hidden=true;
  const state=root.querySelector('[data-watch-state]');
  state.textContent=playing?state.dataset.current:'已暂停';
}

// Speak only a newly accepted point. A game-ending batch can already show
// 0 : 0 for the next game; pointsAfter still belongs to the awarded rally.
export function watchAnnouncement(previous,score,point,sides) {
  if (!previous || point?.kind!=='point' || point.seq<=previous.sequence ||
      point.seq>score.sequence || !point.pointsAfter || point.winner!==score.server) return '';
  const [a,b]=point.pointsAfter;
  const [left,right]=sides??['A','B'];
  const side=point.winner?right:left;
  const gameEnd=score.games.length>previous.games.length;
  const action=score.winner!==null?'获胜':gameEnd?'拿下本局':a===b?'追平':'得分';
  const mark=a===b?a+' 平':left+' '+a+' 比 '+right+' '+b;
  const turn=!gameEnd && previous.server!==score.server?'换发':'';
  const detail=[point.strokeCount?point.strokeCount+' 拍':'',POINT_LABELS[point.reason]].filter(Boolean).join('');
  const state=watchSignal(score,sides);
  const moment=score.interval || state.includes('点')?state:'';
  return [side+(sides?'':' 方')+action,mark,turn,detail,moment].filter(Boolean).join('，');
}

// The score panel is remounted at intervals. Its one polite live region lives
// outside main, so announcing the last point does not race that replacement.
const reportSessions=new WeakMap();
function watchReport(root){
  if (reportSessions.has(root)) return reportSessions.get(root);
  const node=root.ownerDocument.querySelector('[data-watch-report]');
  if (!node) return null;
  const session={node,finished:false};
  const observer=new MutationObserver(()=>{
    if(root.querySelector('.live-match'))return;
    // Keep the final score on the result page until the next navigation.
    if(session.finished){session.finished=false;return;}
    text(node,'');
    observer.disconnect();
    reportSessions.delete(root);
  });
  observer.observe(root,{childList:true});
  reportSessions.set(root,session);
  return session;
}

// The short court call fades before the next rally. Keep just the adjudicated
// cause in the existing header; do not echo it into a second live region.
export function watchRallyHeading(previous,score,point,sides=['A','B']) {
  if (!previous || point?.kind!=='point' || !Number.isInteger(point.seq) ||
      point.seq<=previous.sequence || point.seq>score.sequence || point.winner!==score.server ||
      score.winner!==null || previous.games.length!==score.games.length ||
      !point.pointsAfter || !score.points.every((v,i)=>point.pointsAfter[i]===v) ||
      ![0,1].includes(point.winner) || !Object.hasOwn(POINT_LABELS,point.reason) ||
      !['unreturned','net','short-of-net','serve-out','out','service-fault'].includes(point.reason)) return '球员';
  const [winner,other]=[sides[point.winner],sides[1-point.winner]];
  return point.reason==='unreturned'?'上球 '+winner+' 落地得分':
    '上球 '+other+' '+POINT_LABELS[point.reason]+' · '+winner+' 得分';
}

export function bindScoreboard(root) {
  const rows=Array.from(root.querySelectorAll('[data-live-side]'),row=>({
    name:row.dataset?.sideName,indicator:row.querySelector('i'),wins:row.querySelector('[data-live-games]'),points:row.querySelector('[data-live-points]')
  }));
  const sides=rows.every(row=>row.name)?rows.map(row=>row.name):undefined;
  const hidden=root.querySelector('#watch-score'), games=root.querySelector('#watch-games');
  const signal=root.querySelector('[data-watch-state]');
  const hint=root.querySelector('.live-scorehead > span:first-child');
  const report=watchReport(root);
  let last,serveSeq;
  return (score,frame,lastPoint)=>{
    // A named server is an on-demand description, never another live region.
    // Use the observed service rather than predicting a doubles rotation.
    const stroke=frame?.stroke;
    if (stroke && serveSeq!==stroke.seq && stroke.key.startsWith('serve-')) {
      serveSeq=stroke.seq;
      const server=frame.players.find(row=>row.athleteId===stroke.striker);
      if(server?.side===score.server)rows[score.server].indicator.setAttribute('aria-label','发球方：'+server.label);
    }
    // Immutable frame projections retain these arrays until the score changes.
    if(last && score.points===last.points && score.games===last.games && score.server===last.server &&
        score.interval===last.interval && score.winner===last.winner)return;
    if (hint) text(hint,watchRallyHeading(last,score,lastPoint,sides));
    if (report) {
      const note=watchAnnouncement(last,score,lastPoint,sides);
      if (note) {
        report.finished=score.winner!==null;
        text(report.node,note);
      }
    }
    if(last && (last.server!==score.server || last.games!==score.games))
      rows[score.server].indicator.setAttribute('aria-label','发球方');
    last=score;
    text(hidden,score.points.join(' : '));
    for(const [side,{indicator,wins,points}] of rows.entries()){
      const hide=score.server!==side || score.winner!==null;
      if(indicator.hidden!==hide)indicator.hidden=hide;
      text(wins,String(score.gameWins[side]));
      const value=String(score.points[side]);
      if(points.textContent!==value){
        points.textContent=value;
        if(score.points[side] && !matchMedia('(prefers-reduced-motion: reduce)').matches){
          points.animate?.([{transform:'scale(1.14)'},{transform:'scale(1)'}],{duration:165,easing:'ease-out'});
        }
      }
    }
    text(games,score.games.length?'已结束局分 · '+score.games.map(pair=>pair.join(' : ')).join(' / '):'三局两胜 · 15 分制');
    const status=watchSignal(score,sides);
    if(signal.dataset.current!==status)signal.dataset.current=status;
    text(signal,root.dataset.playback==='paused'?'已暂停':status);
  };
}
