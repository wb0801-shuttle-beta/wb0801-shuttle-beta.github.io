// Original procedural audio recipes from V3.1.1 (97bb6f0), isolated from its runtime and RNG.
const MUSIC234=Object.freeze({
 Menu:{name:"羽林序曲",bpm:92,chords:[[50,54,57,62],[49,52,57,61],[47,50,54,59],[43,47,50,55],[45,50,54,57],[40,47,52,55],[43,50,55,59],[45,49,52,57]],melody:[[66,69,74,73],[69,66,64,0],[62,66,71,69],[67,66,62,0],[69,74,78,76],[74,71,67,0],[67,69,71,74],[73,69,66,64]],style:"theme"},
 Manage1:{name:"逐梦之路",bpm:86,chords:[[48,52,55,59],[45,48,52,55],[41,45,48,52],[43,47,50,55],[48,52,55,62],[40,43,47,50],[41,45,48,55],[43,47,50,57]],melody:[[64,67,0,71],[69,67,64,0],[65,69,72,0],[67,65,62,0],[64,67,74,72],[71,67,64,0],[69,67,65,72],[71,69,67,62]],style:"piano"},
 Manage2:{name:"晨练时分",bpm:100,chords:[[45,48,52,57],[41,45,48,53],[48,52,55,60],[43,47,50,55],[40,45,48,52],[41,48,53,57],[43,47,52,55],[43,47,50,57]],melody:[[72,0,69,67],[69,65,0,64],[67,72,76,0],[74,71,67,0],[69,72,76,74],[72,69,65,0],[67,71,76,74],[71,67,0,62]],style:"warm"},
 Pre:{name:"战前一刻",bpm:112,chords:[[45,48,52,57],[45,48,52,59],[41,45,48,53],[43,47,50,55],[45,48,52,57],[40,47,52,55],[41,45,48,57],[43,47,50,55]],melody:[[69,0,72,0],[71,69,0,76],[72,69,65,0],[67,71,74,0],[69,72,76,0],[76,71,67,0],[65,69,72,0],[74,71,67,0]],style:"pre"}
});

function musicScore234(id){
 const q=MUSIC234[id];if(!q)return null;let beats=60/q.bpm,bars=id==="Pre"?8:16,notes=[],add=(at,dur,midi,role,gain,pan=0)=>{if(midi>0)notes.push({at:at*beats,dur:Math.min(dur,bars*4-at)*beats,midi,role,gain,pan})};
 for(let bar=0;bar<bars;bar++){
  let i=bar%8,c=q.chords[i],mel=q.melody[i],a=bar*4,second=bar>=8,pre=q.style==="pre";
  for(let [j,n] of c.slice(1).entries())add(a,3.9,n,"pad",pre?.038:.047,(j-1)*.28);
  add(a,1.55,c[0]-12,"bass",pre?.13:.075,-.12);add(a+2,1.5,c[0]-12,"bass",pre?.10:.055,.12);
  let seq=pre?[0,2,1,2,0,3,1,2]:q.style==="warm"?[0,2,1,3,2,1,3,2]:[0,1,2,3,2,1,2,3];
  for(let j=0;j<8;j++)add(a+j*.5,pre?.33:.62,c[seq[j]]+(seq[j]===0?12:0),"pluck",pre?.036:.040,j%2?.28:-.28);
  for(let j=0;j<4;j++){let n=mel[j];if(second&&j===3&&i!==7&&n)n+=i%2?0:2;add(a+j,pre?.60:j===3?.88:.92,n,"lead",pre?.055:q.style==="theme"?.10:.071,.12)}
  if(pre||second&&q.style==="theme"){add(a,.42,36,"pulse",pre?.065:.035,0);add(a+2,.4,36,"pulse",pre?.05:.028,0)}
  else if(q.style==="warm"){add(a+.5,.32,36,"pulse",.035,0);add(a+2.5,.32,36,"pulse",.028,0)}
 }
 return {notes,seconds:bars*4*beats,bpm:q.bpm,bars}
}
// Keep the reference API synchronous. The live player advances the same
// calculation in small steps, without changing sample order or precision.
export function renderMusic234(id,rate=22050){
 const steps=musicSteps234(id,rate);
 for(;;){const part=steps.next();if(part.done)return part.value;}
}
export function* musicSteps234(id,rate=22050){
 const score=musicScore234(id);if(!score||!Number.isFinite(rate)||rate<8000)return null;
 const len=Math.ceil(score.seconds*rate),left=new Float32Array(len),right=new Float32Array(len),tau=2*Math.PI;
 for(let n of score.notes){
  let f=440*Math.pow(2,(n.midi-69)/12),dur=n.dur,role=n.role,from=Math.round(n.at*rate),count=Math.ceil(dur*rate),lp=Math.sqrt((1-n.pan)*.5)*n.gain,rp=Math.sqrt((1+n.pan)*.5)*n.gain,attack=role==="pad"?.24:role==="pulse"?.012:.014,release=role==="pad"?.38:.08;
  for(let start=0;start<count;start+=4096){
   mix(start,Math.min(start+4096,count));
   yield;
  }
  function mix(start,end){
   for(let j=start;j<end;j++){let t=j/rate,p=tau*f*t,edge=Math.min(1,t/attack,Math.max(0,(dur-t)/release)),x;
    if(role==="pad")x=(Math.sin(p)+.30*Math.sin(p*2+.4)+.12*Math.sin(p*3))*.61*edge*(.9+.1*Math.sin(tau*.47*t));
    else if(role==="bass")x=(Math.sin(p)+.23*Math.sin(2*p))*.78*edge*Math.exp(-t/(dur*.8));
    else if(role==="pulse")x=Math.sin(tau*(56*t+6*(1-Math.exp(-14*t))))*edge*Math.exp(-t/.095);
    else if(role==="pluck")x=(Math.sin(p)+.30*Math.sin(2*p)*Math.exp(-t/.12)+.10*Math.sin(3*p))*edge*Math.exp(-t/(dur*.42))*.71;
    else x=(Math.sin(p)+.36*Math.sin(2*p)*Math.exp(-t/.24)+.13*Math.sin(3*p)*Math.exp(-t/.11))*edge*Math.exp(-t/(dur*.72))*.67;
    let idx=from+j;if(idx>=len)break;left[idx]+=x*lp;right[idx]+=x*rp
   }
  }
 }
 // Small stereo room reflections; no random simulation state or external files.
 let delay=Math.round(rate*.087),delay2=Math.round(rate*.129);
 for(let end=len;end>delay2;end-=32768){
  reflect(Math.max(delay2,end-32768),end);
  yield;
 }
 function reflect(from,to){
  for(let i=to-1;i>=from;i--){let l=left[i],r=right[i];left[i]=l+right[i-delay]*.105+left[i-delay2]*.045;right[i]=r+left[i-delay]*.105+right[i-delay2]*.045}
 }
 let edge=Math.min(Math.floor(rate*.18),Math.floor(len/4)),peak=0;
 for(let start=0;start<len;start+=32768){
  fade(start,Math.min(start+32768,len));
  yield;
 }
 function fade(from,to){
  for(let i=from;i<to;i++){let envelope=i<edge?Math.sin(Math.PI*.5*i/edge):i>=len-edge?Math.sin(Math.PI*.5*(len-1-i)/edge):1;left[i]*=envelope;right[i]*=envelope;peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]))}
 }
 let gain=peak?Math.min(4.0,.55/peak):0;
 for(let start=0;start<len;start+=32768){
  amplify(start,Math.min(start+32768,len));
  yield;
 }
 function amplify(from,to){
  for(let i=from;i<to;i++){left[i]*=gain;right[i]*=gain}
 }
 return {left,right,rate,seconds:len/rate}
}

const COURT232=Object.freeze({
 smash:{duration:.108,peak:.48,low:570,high:4200,body:510,ring:1530,decay:.018,click:.003,air:.28},
 clear:{duration:.086,peak:.34,low:480,high:3300,body:650,ring:1860,decay:.016,click:.004,air:.17},
 drop:{duration:.053,peak:.20,low:1050,high:4800,body:890,ring:2260,decay:.010,click:.003,air:.045},
 drive:{duration:.058,peak:.37,low:850,high:5400,body:790,ring:2340,decay:.009,click:.002,air:.09},
 net:{duration:.038,peak:.14,low:1500,high:6100,body:1180,ring:2900,decay:.006,click:.002,air:.025},
 lift:{duration:.073,peak:.28,low:550,high:3100,body:590,ring:1630,decay:.014,click:.004,air:.12},
 block:{duration:.045,peak:.22,low:720,high:4600,body:830,ring:2090,decay:.009,click:.002,air:.035},
 serve:{duration:.047,peak:.19,low:1000,high:4400,body:970,ring:2550,decay:.009,click:.003,air:.05},
 foot:{duration:.082,peak:.15,low:55,high:850,body:124,ring:280,decay:.021,click:.009,air:.03},
 mesh:{duration:.162,peak:.18,low:170,high:2100,body:155,ring:415,decay:.046,click:.008,air:.065},
 floor:{duration:.064,peak:.105,low:150,high:1550,body:215,ring:520,decay:.014,click:.004,air:.02},
 out:{duration:.075,peak:.09,low:90,high:1120,body:178,ring:365,decay:.018,click:.006,air:.02}
});

function levelSample241(channels,targetRms,peakCap,maxGain=12){let peak=0,ss=0,n=0;for(let a of channels)for(let v of a){peak=Math.max(peak,Math.abs(v));ss+=v*v;n++}if(!peak||!n)return 1;let rms=Math.sqrt(ss/n),g=Math.min(maxGain,targetRms/rms,peakCap/peak);if(g<=1)return 1;for(let a of channels)for(let i=0;i<a.length;i++)a[i]*=g;return g}
const COURTLEVEL241=Object.freeze({smash:.105,clear:.093,drive:.093,lift:.082,block:.074,drop:.068,serve:.068,net:.060,foot:.062,mesh:.067,floor:.060,out:.055});

export function renderSample232(key,rate,variant=0){
 const p=COURT232[key];if(!p||!Number.isFinite(rate)||rate<8000)return null;
 let n=Math.ceil(rate*p.duration),data=new Float32Array(n),seed=2166136261;
 for(const ch of key)seed=Math.imul(seed^ch.charCodeAt(0),16777619)>>>0;
 seed=(seed+Math.imul(variant+1,2654435761))>>>0;
 let slow=0,fast=0,peak=0,shift=1+(variant-1)*.035,low=Math.min(rate*.35,p.low*shift),high=Math.min(rate*.45,p.high*shift),a=1-Math.exp(-2*Math.PI*low/rate),b=1-Math.exp(-2*Math.PI*high/rate);
 for(let i=0;i<n;i++){
  let t=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;let noise=seed/2147483648-1;
  slow+=a*(noise-slow);fast+=b*(noise-fast);let band=fast-slow;
  let attack=Math.min(1,t/Math.max(.0008,p.click*.35)),tail=Math.min(1,(n-1-i)/(rate*.009)),env=Math.exp(-t/p.decay),pulse=Math.exp(-t/p.click);
  let body=Math.sin(2*Math.PI*p.body*shift*t),ring=Math.sin(2*Math.PI*p.ring*shift*t+.35*Math.sin(2*Math.PI*83*t));
  let air=Math.sin(Math.PI*Math.min(1,t/p.duration))*Math.exp(-t/(p.duration*.58));
  let x;
  if(key==="foot"||key==="floor"||key==="out")x=.68*slow*env+.22*body*env+.2*band*pulse;
  else if(key==="mesh")x=.48*band*env+.22*body*env+.17*ring*Math.exp(-t/.028);
  else x=.68*band*env+.26*noise*pulse+.16*body*env+.12*ring*Math.exp(-t/(p.decay*.62))+p.air*band*air;
  x*=attack*tail;data[i]=x;peak=Math.max(peak,Math.abs(x));
 }
 if(peak>1e-7){let gain=p.peak/peak;for(let i=0;i<n;i++)data[i]*=gain}
 levelSample241([data],COURTLEVEL241[key]??.07,key==="smash"?.55:.44,4);return data
}

function rngArena233(seed){let x=seed>>>0;return ()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296}}
export function cheerSample233(tier,kind,rate,variant=0){
 const power=({normal:.32,close:.48,rally:.62,long:.86,key:.92,matchpoint:1,victory:1,defeat:.58})[kind]??.5;
 const dur=.35+tier*.12+power*.32,n=Math.ceil(rate*dur),a=new Float32Array(n),b=new Float32Array(n),r=rngArena233(8431+tier*791+variant*107+kind.split("").reduce((x,y)=>x+y.charCodeAt(0),0));
 const count=Math.round(3+tier*2.2+power*(3+tier*2.5)),pulseLen=Math.ceil(rate*.040);
 for(let j=0;j<count;j++){
   let at=Math.floor(rate*(.04+r()*(dur-.105))),pan=r()*1.7-.85,amp=.55+r()*.45,fc=900+r()*1700,lo=0,hi=0,alpha=1-Math.exp(-2*Math.PI*650/rate),beta=1-Math.exp(-2*Math.PI*Math.min(4600,rate*.4)/rate);
   for(let i=0;i<pulseLen&&at+i<n;i++){let t=i/rate,w=r()*2-1;lo+=alpha*(w-lo);hi+=beta*(w-hi);let env=Math.min(1,t/.0018)*Math.exp(-t/.0075)*Math.min(1,(pulseLen-1-i)/(rate*.005)),x=((hi-lo)*.72+Math.sin(2*Math.PI*fc*t)*.18)*env*amp;a[at+i]+=x*Math.sqrt((1-pan)*.5);b[at+i]+=x*Math.sqrt((1+pan)*.5)}
 }
 let peak=0,ss=0;for(let i=0;i<n;i++){peak=Math.max(peak,Math.abs(a[i]),Math.abs(b[i]));ss+=a[i]*a[i]+b[i]*b[i]}
 const rms=Math.sqrt(ss/(n*2)),target=(.032+.008*tier)*(.72+power*.45),scale=peak?Math.min(target/Math.max(rms,1e-9),(.20+.045*tier)/peak,3):0;
 for(let i=0;i<n;i++){a[i]*=scale;b[i]*=scale}return [a,b]
}
