import { readAthleteBody } from '../../src/core/physique.js';
import { friendlyFrame,challengeLength } from '../../src/watch/friendly-story.js';
import { mountAppearanceCourt } from './pixel-ui.js';

export function playStory(root,trial,founder,friend,{audio,voice}) {
  const bodies=[founder,friend].map(athlete=>({id:athlete.id,name:athlete.name,hand:athlete.hand,
    height:readAthleteBody(athlete,trial.state.clock.absoluteWeek).heightMm/1000}));
  const canvas=root.querySelector('#court');
  const court=mountAppearanceCourt(canvas,trial,{members:[[founder.id],[friend.id]]},false,{practice:true});
  const rows=[...root.querySelectorAll('[data-story-side]')];
  const caption=root.querySelector('#practice-caption');
  const pauseButton=root.querySelector('[data-action="practice-pause"]');
  let elapsed=0,previous,frameId,lastPoint=-1,lastServer=0,paused=false,done=false,lastShot;
  function show(shot,silent=false) {
    lastShot=shot;
    caption.hidden=canvas.dataset.assist==='off';
    const {frame}=shot;
    court.draw(frame,shot);
    if(!silent){
      audio.observeFrame({...frame,stroke:frame.stroke&&{...frame.stroke,seq:shot.rallyIndex*32+shot.shotIndex+1}});
      if(shot.phase==='point'&&shot.rallyIndex!==lastPoint){
        lastPoint=shot.rallyIndex;
        const events=[{kind:'point',seq:lastPoint+1,winner:shot.server,pointsAfter:frame.score.points,gameWins:[0,0]}];
        voice.consume(events,lastServer,1);audio.observeEvents(events);lastServer=shot.server;
      }
    }
    for(const [i,row] of rows.entries()){
      const indicator=row.querySelector('i'), hidden=shot.done||shot.server!==i;
      if(indicator.hidden!==hidden)indicator.hidden=hidden;
      const output=row.querySelector('output');
      if(output.value!==String(frame.score.points[i]))output.value=frame.score.points[i];
    }
    if(caption.textContent!==shot.caption)caption.textContent=shot.caption;
    if(shot.done){
      done=true;pauseButton.parentElement.hidden=true;
      root.querySelector('#practice-finish').hidden=false;
    }
  }
  function step(stamp){
    const lastTime=elapsed;
    if(previous!==undefined)elapsed+=Math.min(80,stamp-previous)/1000;
    previous=stamp;
    show(friendlyFrame(elapsed,bodies,lastTime));
    if(!done)frameId=requestAnimationFrame(step);
  }
  function pause(){
    if(done||paused)return;
    paused=true;pauseButton.textContent='继续播放';cancelAnimationFrame(frameId);voice.stop();audio.clipEnded();
  }
  voice.reset();audio.resetMatch();audio.setSpeed(1);audio.setScene(null);
  frameId=requestAnimationFrame(step);
  return {
    pause,
    redraw(){if(lastShot)show(lastShot,true);},
    toggle(){if(!paused){pause();return;}paused=false;previous=undefined;pauseButton.textContent='暂停';frameId=requestAnimationFrame(step);},
    result(){cancelAnimationFrame(frameId);voice.stop();audio.clipEnded();show(friendlyFrame(challengeLength+.01,bodies),true);},
    dispose(){cancelAnimationFrame(frameId);voice.reset();audio.clipEnded();court.dispose();},
  };
}
