const clamp = t=>Math.max(0,Math.min(1,t));

/** Move the projected flight to two fixed contact anchors. The local
 * tangent of that corrected path also supplies the shuttle orientation. */
export function screenFlight(sample,start,end,progress) {
  const a=sample(0), b=sample(1);
  const at=t=>{
    if(t===0)return start;
    if(t===1)return end;
    const p=sample(t);
    return { x:p.x+(start.x-a.x)*(1-t)+(end.x-b.x)*t,
      y:p.y+(start.y-a.y)*(1-t)+(end.y-b.y)*t };
  };
  const t=clamp(progress), from=at(clamp(t-.006)), to=at(clamp(t+.006));
  return {position:at(t),angle:Math.atan2(to.y-from.y,to.x-from.x)};
}
