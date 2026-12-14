// ART-K1 original service overlay. All positions are CSS pixels, sampled from
// a single frame: no animation timer, no game state, no synthetic post-hit path.
const mix=(a,b,t)=>t>=1?b:{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
const ease=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
const side=detail=>(detail.view==='rear'?1:-1)*(detail.left?-1:1);

export function servicePose(detail,camera,progress,contact) {
  const {placement,swing}=detail;
  const sign=side(detail), sx=placement.width/96, sy=placement.height/80;
  const t=Math.max(0,Math.min(1,progress));
  const wind=ease(t/.69), sweep=Math.max(0,(t-.64)/.36);
  const follow=Math.min(1,Math.max(0,(progress-1)/.32));
  const home=ease(follow);
  // The free hand pinches the skirt. A small arm lift is followed by a
  // release at 210 ms. The cork gains downward speed under its own weight;
  // the hand opens and gets out of the way before the strings sweep up.
  const zoom=Math.max(.92,Math.min(1.08,camera.unit/21));
  const lift=ease(t/.42),fall=Math.max(0,(t-.42)/.58);
  const release={x:contact.x-sign*(Math.max(10,16*sx)+(1-lift)*3*sx),
    y:contact.y-Math.max(6,10*sy)+2*sy*(1-lift)};
  const shuttle=fall>=1?contact:{
    x:release.x+(contact.x-release.x)*fall,
    y:release.y+(contact.y-release.y)*fall*fall,
  };
  const local=(u,v)=>({x:placement.foot.x+sign*u*sx,y:placement.y+v*sy});
  const fingers={x:release.x+sign*1.4*zoom,y:release.y-9*zoom};
  const open={x:release.x-sign*4*zoom,y:fingers.y+3*sy};
  const free=mix(mix(fingers,open,ease((t-.42)/.22)),local(-18,50),ease((t-.7)/.3));
  const full=detail.player?.action?.key==='serve-long';
  const lean=sign*(.6+6.9*ease((t-.33)/.62))*(1-home);
  const grip=mix(local(15+5*wind,44+4*wind),{x:contact.x+sign*17*sx,y:contact.y+4*sy},ease(sweep));
  const loading=local(25+9*wind,59-5*wind);
  // Roll forward from behind the wrist, through a low point, then up.
  // Unlike easing *to* contact this keeps positive velocity through it.
  const low=local(20,67);
  const arc=mix(mix(loading,low,sweep),mix(low,contact,sweep),sweep);
  const head=mix(t>=1?contact:arc,swing?.head??local(20,28),home);
  const wrist=mix(grip,swing?.grip??local(14,45),home);
  if(follow>0 && follow<1){
    const through=follow*(1-follow)*(1-follow);
    head.x-=sign*37*through*sx;
    head.y-=(full?83:48)*through*sy;
    wrist.x-=sign*26*through*sx;
    wrist.y-=(full?40:23)*through*sy;
  }
  return {lean,freeHand:mix(free,local(-15,52),home),shuttle,grip:wrist,head,
    style:full?'serve-long':'serve-short',lift:0,stride:0,spread:sign*.16*(1-home),
    twist:sign*(.41+.38*wind-.63*ease(sweep))*(1-home),bend:(.2+.37*wind-.4*ease(sweep))*(1-home)+.18*home,
    energy:.6*wind*(1-home),slice:sign*(.24*wind+.58*ease(sweep)-.48*home)};
}

export {paintService} from './stroke-art.js';
