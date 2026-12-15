// Original 26 × 22 pixel drill badges for the Dawn & Arena kit. Symbols refer
// to plans, never to achievements or actions supposedly taken by a player.
const ink='#203952', white='#fffcec', jade='#82e2db', gold='#ffc861', coral='#f47a59';
const p=(fill,d)=>'<path fill="'+fill+'" d="'+d+'"/>';
const day=p(ink,'M2 0H24V1H25V2H26V20H25V21H24V22H2V21H1V20H0V2H1V1H2Z')+
  p('#426886','M2 1H24V2H25V19H24V20H2V19H1V2H2Z')+
  p('#537c9b','M2 2H8V9H2ZM9 2H17V9H9ZM18 2H24V9H18Z')+
  p('#256068','M1 12H25V19H24V20H2V19H1Z')+
  p('#588b8b','M1 14H25V15H1ZM5 13H6L3 20H2ZM20 13H21L24 20H23Z');
const bird=p(ink,'M2 0H9V2H8V4H7V8H2V4H1V2H0V0Z')+
  p(white,'M1 1H3V3H4V1H5V3H6V1H8V2H7V4H2V2H1Z')+
  p(jade,'M2 4H7V5H2Z')+p(gold,'M3 6H6V7H3Z');
const at=(set,x,y,rotation=0)=>'<g transform="translate('+x+' '+y+') rotate('+rotation+' 4.5 4)">'+set+'</g>';
const net=p(ink,'M3 9H23V18H21V15H5V18H3Z')+p(white,'M3 9H23V10H3Z')+
  p('#5393a1','M5 11H21V12H5ZM5 13H21V14H5ZM8 10H9V15H8ZM12 10H13V15H12ZM16 10H17V15H16Z');
const target=p(ink,'M9 3H17V5H19V7H21V15H19V17H17V19H9V17H7V15H5V7H7V5H9Z')+
  p(white,'M10 4H16V6H18V8H20V14H18V16H16V18H10V16H8V14H6V8H8V6H10Z')+
  p(coral,'M10 6H16V8H18V14H16V16H10V14H8V8H10Z')+p(white,'M10 9H16V13H10Z')+p(ink,'M12 10H14V12H12Z');
const bench=p(ink,'M3 13H23V16H21V19H19V16H7V19H5V16H3Z')+p(gold,'M4 13H22V15H4Z');
const bottle=p(ink,'M7 3H11V6H12V13H6V6H7Z')+p(coral,'M8 4H10V6H8Z')+p(jade,'M7 7H11V12H7Z')+p(white,'M7 8H11V10H7Z');
const art={
  recovery:bench+bottle+p(ink,'M13 10H20V14H13Z')+p(white,'M14 10H19V13H14Z')+p(jade,'M17 10H18V13H17Z'),
  attack:p(gold,'M3 3H6L14 11H11ZM3 7H5L10 12H8ZM15 17H22V18H15Z')+at(bird,10,7,-45)+p(coral,'M18 12H20V14H18ZM21 14H23V15H21Z'),
  control:target,
  net:net+at(bird,9,2,-25)+p(gold,'M4 7H6V8H4ZM6 5H8V6H6ZM19 6H20V8H19Z'),
  defense:p(ink,'M4 6H9V5H12V4H14V5H17V6H22V12H21V14H19V16H17V18H15V19H11V18H9V16H7V14H5V12H4Z')+
    p(jade,'M6 7H10V6H16V7H20V12H19V14H17V15H15V17H11V15H9V14H7V12H6Z')+
    p('#326784','M8 8H11V7H15V8H18V12H16V14H14V15H12V14H10V12H8Z')+p(white,'M12 7H14V14H12Z'),
  fast:p(gold,'M3 9H11V10H3ZM6 6H14V7H6ZM5 13H11V14H5ZM8 16H15V17H8Z')+at(bird,12,7,-90),
  serveReturn:net+at(bird,4,6,-70)+p(gold,'M13 6H15V7H13ZM16 5H18V6H16ZM19 6H21V7H19Z'),
  physical:p(ink,'M3 7H6V5H10V9H16V5H20V7H23V15H20V17H16V13H10V17H6V15H3Z')+
    p(white,'M9 10H17V12H9ZM4 8H6V14H4ZM20 8H22V14H20Z')+
    p(coral,'M7 6H9V16H7ZM17 6H19V16H17Z')+p(gold,'M7 7H9V10H7ZM17 7H19V10H17Z'),
  tactics:p(ink,'M6 2H20V20H6Z')+p(white,'M7 3H19V19H7Z')+p('#2b7776','M8 4H18V10H8ZM8 11H18V18H8Z')+
    p(gold,'M9 15H12V17H9ZM11 13H13V14H11ZM13 11H15V12H13ZM14 8H16V10H14ZM14 5H17V7H14Z'),
  mental:p(ink,'M4 9H9V7H11V5H12V3H14V5H15V7H17V9H22V14H20V16H17V18H9V16H6V14H4Z')+
    p(jade,'M5 10H8V11H10V13H12V16H9V15H7V13H5ZM21 10H18V11H16V13H14V16H17V15H19V13H21Z')+
    p(gold,'M12 6H14V8H15V12H14V14H12V12H11V8H12Z'),
  practice:net+at(bird,3,3,-65)+at(bird,14,10,115),
  preparation:p(ink,'M6 3H9V4H21V11H15V12H9V19H6Z')+p(white,'M7 4H8V18H7Z')+
    p(gold,'M9 5H15V6H20V10H15V9H9Z')+p(coral,'M10 6H13V8H10Z'),
};
const room=key=>key==='recovery'?'recovery':key==='physical'?'gym':
  key==='tactics'||key==='mental'?'strategy':'court';
const badges=Object.fromEntries(Object.entries(art).map(([key,image])=>[key,
  '<svg class="training-icon" data-room="'+room(key)+'" width="52" height="44" viewBox="0 0 26 22" aria-hidden="true" focusable="false" shape-rendering="crispEdges">'+day+image+'</svg>']));
export function trainingIcon(plan) {
  return plan && plan.intensity!=='rest' && Object.hasOwn(badges,plan.direction) ? badges[plan.direction] : badges.recovery;
}
