/* Tam's shore show: six short fireworks on the cover, a breaker at the edge, and user-armed audio. */
(() => {
  'use strict';

  const hero = document.querySelector('#hero');
  const replay = document.querySelector('#replay-show');
  const motion = document.querySelector('#motion-switch');
  if (!hero || !replay || !motion) return;

  function canvas(parent, className) {
    const node = document.createElement('canvas');
    node.className = className;
    node.setAttribute('aria-hidden', 'true');
    parent.append(node);
    return {node, pen:node.getContext('2d'), w:0, h:0};
  }
  const sky = canvas(hero, 'fx-sky');
  const sea = canvas(document.body, 'fx-surf in-harbour');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const stations = window.COAST_DATA.routes;
  const palette = stations.map(ride => ride.ink);
  const rideIds = stations.map(ride => ride.id);
  // Timings in seconds. Wheel, ring, falling willow, star, double ring, and full chrysanthemum.
  const shots = [
    {time:0,    x:.73, y:.24, smallX:.23, smallY:.135, type:0, word:'BOOM!'},
    {time:.98,  x:.89, y:.40, smallX:.78, smallY:.205, type:1, word:'POW!'},
    {time:1.97, x:.64, y:.35, smallX:.52, smallY:.135, type:2, word:''},
    {time:2.95, x:.83, y:.21, smallX:.76, smallY:.12,  type:3, word:'WHACK!'},
    {time:3.94, x:.94, y:.54, smallX:.25, smallY:.205, type:4, word:''},
    {time:4.93, x:.77, y:.34, smallX:.65, smallY:.185, type:5, word:'WOW!'}
  ];
  const duration = 6.9;
  let calm = reduced.matches, inView = true, show = !calm;
  let elapsed = 0, tide = .9, lastFrame = null, frame = 0, timer = 0;
  let needSize = true, skyHasPaint = false, puffTimer, popFrame;
  const sounded = new Set();

  function size(surface) {
    const {node,pen} = surface;
    const w = Math.max(1, node.clientWidth);
    const h = Math.max(1, node.clientHeight);
    const scale = Math.min(devicePixelRatio || 1, w > 900 ? 1.25 : 1.6);
    const px = Math.round(w*scale), py = Math.round(h*scale);
    if (node.width !== px || node.height !== py) {
      node.width = px; node.height = py;
      pen?.setTransform(px/w,0,0,py/h,0,0);
    }
    surface.w=w; surface.h=h;
  }
  function clear(surface) { surface.pen?.clearRect(0,0,surface.w,surface.h); }
  function clamp(n,a=0,b=1) { return Math.max(a,Math.min(b,n)); }
  function twinkle(pen,x,y,r) {
    pen.beginPath(); pen.moveTo(x,y-r); pen.lineTo(x+r*.22,y-r*.2);
    pen.lineTo(x+r,y); pen.lineTo(x+r*.22,y+r*.2); pen.lineTo(x,y+r);
    pen.lineTo(x-r*.22,y+r*.2); pen.lineTo(x-r,y); pen.lineTo(x-r*.22,y-r*.2);
    pen.closePath(); pen.fill();
  }
  function writeWord(pen,text,x,y,scale,alpha) {
    pen.save(); pen.translate(x,y); pen.rotate(-.12); pen.globalAlpha = alpha;
    pen.font = 'italic 700 '+scale+'px "Barlow Condensed", Impact, sans-serif';
    pen.textBaseline = 'middle'; pen.textAlign = 'center'; pen.lineJoin='round';
    pen.strokeStyle='#141928'; pen.lineWidth=scale*.16; pen.strokeText(text,0,0);
    pen.fillStyle='#fff5c8'; pen.fillText(text,0,0); pen.restore();
  }

  function paintShell(shot, age, index, still = false) {
    const pen = sky.pen, {w,h} = sky;
    const small = w < 690;
    const x = w*(small ? shot.smallX : shot.x), y=h*(small ? shot.smallY : shot.y);
    const radius = small ? clamp(w*.132,35,64) : clamp(w*.075,59,110);
    const color = palette[index];
    const lift = .35;
    if (age < lift) {
      const fraction=clamp(age/lift), trail=1-fraction;
      pen.save(); pen.globalAlpha=Math.sin(fraction*Math.PI*.9)*.92;
      pen.strokeStyle=color; pen.lineWidth=1.9; pen.beginPath();
      pen.moveTo(x+trail*radius*.33,y+trail*radius*1.05+radius*.28);
      pen.lineTo(x+trail*radius*.22,y+trail*radius*1.05); pen.stroke();
      pen.fillStyle='#fff6cd'; twinkle(pen,x+trail*radius*.22,y+trail*radius*1.05,3);
      pen.restore(); return;
    }
    const t=age-lift, progress=clamp(t/1.47);
    if (progress>=1) return;
    const fade=(still ? .52 : 1)*clamp((1-progress)*2.2);
    const count=[27,36,29,30,36,45][shot.type];
    const rad=radius*(1-Math.exp(-t*3.1)), fall=t*t*radius*.16;
    pen.save(); pen.lineCap='round';
    for (let n=0;n<count;n++) {
      const a=2*Math.PI*n/count+index*.43;
      const rand=(Math.sin(n*31.34+index*16.2)*4373.18)%1;
      let r=rad*(.75+.24*Math.abs(rand)), stretch=1, droop=0;
      if(shot.type===0) r*=n%2?.75:1.18;
      if(shot.type===1) {r=rad*(n%4===0?.55:1);stretch=.77;}
      if(shot.type===2) {stretch=.86;droop=t*t*radius*(.23+Math.abs(rand)*.56);}
      if(shot.type===3) r*=n%5===0?1.5:n%5===1||n%5===4?.95:.7;
      if(shot.type===4) {r*=n%2===0?1.12:.63;stretch=.88;}
      if(shot.type===5) r*=n%3===0?1.35:n%3===1?.99:.68;
      const cx=Math.cos(a)*r, cy=Math.sin(a)*r*stretch, tx=x+cx, ty=y+cy+fall+droop;
      pen.globalAlpha=fade*.82;
      pen.strokeStyle=n%7===0?'#fff8d1':color;
      pen.lineWidth=small?(n%3===0?1.9:1.1):(n%4===0?2.5:1.4);
      pen.beginPath();
      const tail=shot.type===2?.61:.8;
      pen.moveTo(x+cx*tail,y+cy*tail+fall*.72+droop*.45);
      pen.quadraticCurveTo(x+cx*.94,y+cy*.94+fall*.82+droop*.66,tx,ty); pen.stroke();
      if (n%4===0) {pen.fillStyle='#fff4bd';twinkle(pen,tx,ty,Math.max(1.4,3*(1-progress)));}
    }
    pen.restore();
    if (shot.word && !still && t>.1 && t<.95) {
      writeWord(pen,shot.word,x,y+radius*.06,(small?18:30)*(1+.06*Math.sin(t*5)),
        clamp((t-.1)*7)*clamp((.95-t)*4));
    }
  }
  function skyFrame() {
    if (!sky.pen) return;
    if (!calm && !show && !skyHasPaint) return;
    clear(sky);
    skyHasPaint = show || calm;
    if (calm) {
      paintShell(shots[1],.96,1,true); paintShell(shots[4],1.1,4,true);
      return;
    }
    if (!show || !inView) return;
    for (const [i,shot] of shots.entries()) {
      const age=elapsed-shot.time;
      if (age>=.35 && !sounded.has(i)) {sounded.add(i); sound(i===5?'wow':'boom',i);}
      if (age>=0 && age<1.85) paintShell(shot,age,i);
    }
  }

  // One sea swell has a windward ramp, a steeper front, and a curling white lip that spills right.
  function surfFrame() {
    const pen=sea.pen,{w,h}=sea;
    if (!pen) return;
    clear(sea);
    const clock=calm ? 1.8 : tide, swell=2*Math.PI;
    function water(base,amp,length,speed,c1,c2) {
      const colour=pen.createLinearGradient(0,h*.12,0,h);
      colour.addColorStop(0,c1); colour.addColorStop(1,c2);
      pen.fillStyle=colour;pen.beginPath();pen.moveTo(-4,h+2);
      for(let x=-4;x<=w+5;x+=5) {
        const phase=x/length*swell-clock*speed;
        pen.lineTo(x,h*(base+amp*(Math.sin(phase)+.28*Math.sin(2*phase+.6))));
      }
      pen.lineTo(w+5,h+2);pen.closePath();pen.fill();
    }
    water(.76,.101,Math.max(142,w*.3),.84,'#50d7d7','#2c718a');
    const span=clamp(w*.52,147,320);
    const shift=((clock*21)%(span*1.07))-span;
    for(let n=0;n<=Math.ceil(w/span)+2;n++) {
      const x=n*span*1.07+shift;
      const cycle=(clock*.22+n*.43)%1;
      const crash=Math.pow(Math.sin(cycle*Math.PI),2);
      const top=h*(.41-.25*crash), lipOffset=span*(.072+.08*crash);
      const crest=x+span*.58, lip=crest+lipOffset, base=h*.87;
      // Shadow side of the breaker.
      const colour=pen.createLinearGradient(0,top,0,h);
      colour.addColorStop(0,'#7affdf');colour.addColorStop(.48,'#28bcae');colour.addColorStop(1,'#07687f');
      pen.fillStyle=colour;pen.beginPath();pen.moveTo(x-span*.1,h);
      pen.bezierCurveTo(x+span*.13,h*1.02,x+span*.25,top+h*.14,crest,top);
      pen.bezierCurveTo(crest+lipOffset*.52,top-h*.055,lip,top+h*.035,lip+1,top+h*.21);
      pen.bezierCurveTo(crest+lipOffset*.52,top+h*.092,crest+lipOffset*.12,top+h*.25,crest+lipOffset*.30,top+h*.36);
      pen.bezierCurveTo(crest+lipOffset*.7,base,x+span*.87,h*.98,x+span*1.15,h*.90);
      pen.lineTo(x+span*1.15,h+2);pen.lineTo(x-span*.1,h+2);pen.closePath();pen.fill();
      // Whitewater drapes across the curling lip and breaks into three distinct foam lobes.
      pen.fillStyle='#dffff5';pen.beginPath();pen.moveTo(crest-span*.25,top+h*.17);
      pen.bezierCurveTo(crest-span*.13,top+h*.056,crest-span*.05,top-h*.01,crest,top);
      pen.bezierCurveTo(crest+lipOffset*.6,top-h*.06,lip+1,top+h*.04,lip+2,top+h*.23);
      pen.quadraticCurveTo(lip-2,top+h*.31,lip-4,top+h*.20);
      pen.quadraticCurveTo(lip-7,top+h*.24,lip-9,top+h*.14);
      pen.quadraticCurveTo(lip-13,top+h*.20,lip-15,top+h*.11);
      pen.quadraticCurveTo(crest+2,top+h*.014,crest-span*.25,top+h*.17);pen.fill();
      // Spindrift is launched from the lip, rather than scattered across the screen.
      for(let k=0;k<7;k++) {
        const flight=(cycle*2.3+k*.167)%1;
        const sx=lip-4+(k*.05+.1)*span*.26*flight;
        const sy=top+h*.115-h*(.32+.12*(k%3))*Math.sin(flight*Math.PI)+h*.38*flight;
        pen.globalAlpha=crash*(1-flight)*.94;pen.fillStyle=k%3===0?'#b7fff4':'#fff8d7';
        pen.beginPath();pen.ellipse(sx,sy,1.1+(k%2)*.6,.95+(k%3)*.5,-.5,0,swell);pen.fill();
      }
      pen.globalAlpha=1;
      pen.strokeStyle='#b6ffed';pen.lineWidth=1.0;pen.beginPath();
      pen.moveTo(crest-span*.28,top+h*.31);
      pen.quadraticCurveTo(crest-span*.15,top+h*.11,crest-span*.035,top+h*.13);pen.stroke();
    }
    water(.94,.032,Math.max(80,span*.65),1.4,'#38babb','#175e79');
  }
  function stopClock() {
    cancelAnimationFrame(frame); clearTimeout(timer); frame=0; timer=0; lastFrame=null;
  }
  function step(now) {
    frame=0;
    if (document.hidden) return;
    if(needSize){size(sky);size(sea);needSize=false;}
    const dt=lastFrame===null?0:Math.min((now-lastFrame)/1000,.16);
    lastFrame=now;
    if(!calm){tide+=dt;if(show&&inView){elapsed+=dt;if(elapsed>duration)show=false;}}
    if (inView) skyFrame();
    surfFrame();
    if (!calm) {
      timer=setTimeout(() => {frame=requestAnimationFrame(step);}, inView && show ? 24 : inView ? 44 : 90);
    }
  }
  function wake(resize=false) {
    if(resize)needSize=true;
    stopClock();
    if(!document.hidden) frame=requestAnimationFrame(step);
  }
  function startShow() {
    elapsed=0;sounded.clear();show=!calm;
    if(!calm)sound('surf');
    wake();
  }
  function setCalm(value) {
    calm=value;show=false;
    document.body.classList.toggle('fx-calm',calm);
    motion.setAttribute('aria-pressed', String(calm));
    motion.textContent=calm?'Resume effects':'Pause effects';
    if(!calm) startShow(); else wake();
  }
  motion.addEventListener('click',() => setCalm(!calm));
  replay.addEventListener('click',() => {
    if(calm){setCalm(false);return;}
    startShow();
  });
  // A deliberate replay is allowed even if a reduced-motion preference paused the opening.
  const onPreference=event=>setCalm(event.matches);
  if (reduced.addEventListener) reduced.addEventListener('change',onPreference);
  else reduced.addListener(onPreference);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => {
      inView=entries[0].isIntersecting;
      sea.node.classList.toggle('in-harbour',inView);wake(true);
    }).observe(hero);
  }
  if('ResizeObserver' in window) new ResizeObserver(()=>wake(true)).observe(hero);
  window.addEventListener('resize',()=>wake(true),{passive:true});
  document.addEventListener('visibilitychange',()=>{muteBus();wake();});
  window.addEventListener('pagehide',()=>{stopClock();muteBus();});
  window.addEventListener('pageshow',()=>wake(true));
  document.body.classList.toggle('fx-calm',calm);
  motion.setAttribute('aria-pressed', String(calm));
  motion.textContent=calm?'Resume effects':'Pause effects';

  // The main Sound button owns the AudioContext; only its explicit opt-in supplies one here.
  let audio=null, bus=null, noise=null;
  function muteBus() {
    if(!audio||!bus) return;
    const t=audio.currentTime;bus.gain.cancelScheduledValues(t);
    bus.gain.setTargetAtTime(document.hidden?0:.46,t,.015);
  }
  function setSound(context) {
    if(bus) {bus.disconnect();bus=null;}
    audio=context; noise=null;
    if (!audio) return;
    bus=audio.createGain();bus.gain.value=.46;bus.connect(audio.destination);
    noise=audio.createBuffer(1,Math.ceil(audio.sampleRate*.88),audio.sampleRate);
    const channel=noise.getChannelData(0);
    for(let i=0;i<channel.length;i++) channel[i]=Math.random()*2-1;
    sound('surf');
  }
  function envelope(source, output, at, span, level, rise) {
    const gain=audio.createGain();
    gain.gain.setValueAtTime(.0001,at);
    gain.gain.exponentialRampToValueAtTime(level,at+rise);
    gain.gain.exponentialRampToValueAtTime(.0001,at+span);
    output.connect(gain);gain.connect(bus);
    source.onended=()=>{source.disconnect(); if(source!==output)output.disconnect(); gain.disconnect();};
    source.start(at);source.stop(at+span+.012);
  }
  function tone(type,from,to,at,span,level) {
    const osc=audio.createOscillator();osc.type=type;
    osc.frequency.setValueAtTime(from,at);osc.frequency.exponentialRampToValueAtTime(to,at+span);
    envelope(osc,osc,at,span,level,.012);
  }
  function rush(type,from,to,at,span,level,rise) {
    const input=audio.createBufferSource(), filter=audio.createBiquadFilter();
    input.buffer=noise;input.loop=true;filter.type=type;
    filter.frequency.setValueAtTime(from,at);filter.frequency.exponentialRampToValueAtTime(to,at+span);
    filter.Q.value=.77;input.connect(filter);envelope(input,filter,at,span,level,rise);
  }
  function sound(mode, n=0) {
    if (!audio||!bus||audio.state!=='running'||document.hidden) return;
    const t=audio.currentTime+.008;
    if(mode==='boom'){
      tone('sine',138+n*8,41,t,.45,.21);
      rush('lowpass',1950,250,t,.32,.15,.018);
    } else if(mode==='draw'){
      tone('triangle',400+n*25,145,t,.14,.13);
      rush('bandpass',1900,750,t,.12,.19,.012);
    } else if(mode==='stamp'){
      rush('bandpass',2350,550,t,.088,.36,.006);
      tone('sine',175,68,t+.008,.115,.20);
    } else if(mode==='wow'){
      [370,466,554,740].forEach((hz,i)=>tone('sine',hz*.87,hz,t+i*.066,.37,.108));
      rush('highpass',1000,3900,t+.12,.43,.06,.08);
    } else if(mode==='reveal'){
      tone('triangle',655,795,t,.16,.09);tone('sine',925,1038,t+.085,.22,.09);
    } else if(mode==='surf'){
      rush('bandpass',440,1550,t,.51,.22,.18);
      rush('lowpass',1780,290,t+.24,.65,.21,.12);
    }
  }
  function wordBurst(word,color) {
    const bar=document.querySelector('#ticket-dialog[open] .ticket-bar');
    if(!bar) return;
    bar.querySelector('.fx-pop')?.remove();clearTimeout(puffTimer);
    const pop=document.createElement('span');
    pop.className='fx-pop';pop.setAttribute('aria-hidden','true');
    pop.dataset.word=word;pop.style.setProperty('--burst-color',color);
    pop.style.backgroundColor=color;pop.append(document.createTextNode(word));
    for(let n=0;n<10;n++){
      const spark=document.createElement('i'), a=(n*36-85)*Math.PI/180;
      spark.style.setProperty('--x',Math.cos(a)*41+'px');spark.style.setProperty('--y',Math.sin(a)*19+'px');
      spark.style.setProperty('--turn',(n*36-85)+'deg');pop.append(spark);
    }
    bar.append(pop);puffTimer=setTimeout(()=>pop.remove(),calm?540:820);
  }
  function cue(kind, variant) {
    if (!['draw','stamp','reveal','wow'].includes(kind)) return;
    const index=typeof variant==='string'?Math.max(0,rideIds.indexOf(variant))%6:0;
    const final=kind==='stamp'&&variant===true;
    sound(kind,index);if(final)sound('wow');
    // Ticket navigation can happen after the draw gesture, in the same event turn.
    cancelAnimationFrame(popFrame);
    popFrame=requestAnimationFrame(()=>wordBurst(final||kind==='wow'?'WOW!':kind==='draw'?'POW!':kind==='stamp'?'WHACK!':'AHA!',
      kind==='draw'?palette[index]:kind==='stamp'&&!final?'#7dffe0':kind==='reveal'?'#ffe479':'#ff88c1'));
  }
  window.TamShow=Object.freeze({setSound,cue});
  wake(true);
})();
