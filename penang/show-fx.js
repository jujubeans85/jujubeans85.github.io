/* A projected particle sky over the visitor guide, with breaking surf at the edge. */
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
  const sky = canvas(document.body, 'fx-sky');
  const sea = canvas(document.body, 'fx-surf in-harbour');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const stations = window.COAST_DATA.routes;
  const palette = stations.map(ride => ride.ink);
  const rideIds = stations.map(ride => ride.id);
  const tau = Math.PI * 2;
  const goldenAngle = 2.39996322973;
  const words = ['BOOM!', 'POW!', 'WHACK!', 'WOW!'];
  const motionKey = 'penang-guest:fireworks-motion:v2';
  let motionChoice;
  try { motionChoice = localStorage.getItem(motionKey); } catch {}
  let calm = motionChoice ? motionChoice === 'stop' : reduced.matches;
  let inView = true, pageShown = true, needSize = true;
  let elapsed = 0, tide = .9, lastFrame = null, frame = 0;
  let shellNumber = 0, nextLaunch = 0, wordNumber = 0, puffTimer, popFrame;
  let shells = [];
  const clamp = (n, min = 0, max = 1) => Math.max(min, Math.min(max, n));
  const between = (lo, hi) => lo + Math.random() * (hi - lo);
  // Each bar of the show mixes large, middle-distance and small distant bursts.
  const layers = [0, 2, 1, 2, 1, 2, 0, 2, 1, 2];
  const depth = [.78, 1.48, 3.15];
  const baseStride = [.41, .26, .25, .35, .23, .23, .44, .24, .3, .3];

  function size(surface) {
    const {node, pen} = surface;
    const w = Math.max(1, node.clientWidth), h = Math.max(1, node.clientHeight);
    const scale = Math.min(devicePixelRatio || 1, w > 900 ? 1.18 : 1.45, Math.sqrt(2250000/(w*h)));
    const px = Math.max(1,Math.round(w*scale)), py = Math.max(1,Math.round(h*scale));
    if (node.width !== px || node.height !== py) {
      node.width = px; node.height = py;
      pen?.setTransform(px/w,0,0,py/h,0,0);
    }
    surface.w=w; surface.h=h;
  }
  function clear(surface) {surface.pen?.clearRect(0,0,surface.w,surface.h);}
  function twinkle(pen,x,y,r) {
    pen.beginPath();pen.moveTo(x,y-r);pen.lineTo(x+r*.18,y-r*.2);
    pen.lineTo(x+r,y);pen.lineTo(x+r*.18,y+r*.2);pen.lineTo(x,y+r);
    pen.lineTo(x-r*.18,y+r*.2);pen.lineTo(x-r,y);pen.lineTo(x-r*.18,y-r*.2);
    pen.closePath();pen.fill();
  }
  function writeWord(pen,text,x,y,scale,alpha) {
    pen.save(); pen.translate(x,y); pen.rotate(-.12); pen.globalAlpha=alpha;
    pen.font='italic 700 '+scale+'px "Barlow Condensed",Impact,sans-serif';
    pen.textBaseline='middle';pen.textAlign='center';pen.lineJoin='round';
    pen.strokeStyle='#141928';pen.lineWidth=scale*.16;pen.strokeText(text,0,0);
    pen.fillStyle='#fff5c8';pen.fillText(text,0,0);pen.restore();
  }
  // Each sphere has real depth. Oblique double rings, palms and corkscrews use
  // the same perspective camera, so sparks coming forward grow and open up.
  function makeSparks(type, count) {
    const particles = [];
    const tilt = between(.38,.99), twist = between(-.8,.8), turn = between(0,tau);
    const ct=Math.cos(tilt), st=Math.sin(tilt), cw=Math.cos(twist), sw=Math.sin(twist);
    for(let i=0;i<count;i++) {
      let z=1-2*(i+.5)/count, angle=i*goldenAngle+turn, speed=between(.76,1.06);
      let plane=Math.sqrt(1-z*z);
      let x=plane*Math.cos(angle), y=plane*Math.sin(angle);
      if(type===1 || type===4) {
        angle=tau*i/count*(type===4?2:1)+turn;
        const ring=type===4 && i>=count/2?.57:1;
        x=Math.cos(angle)*ring; y=Math.sin(angle)*ct*ring;
        z=Math.sin(angle)*st*ring;
        speed=between(.96,1.04);
      } else if(type===2) {
        // Long willow filaments fall through the centre after opening.
        speed*=i%4===0?1.19:.9; y-=.22;
      } else if(type===3) {
        // A five-arm spiral with a separate band winding towards the viewer.
        const arm=i%5, turnPart=(i+.5)/count;
        angle=arm*tau/5+turnPart*2.5+turn;
        x=Math.cos(angle)*(.28+.75*turnPart);y=Math.sin(angle)*(.28+.75*turnPart);
        z=(turnPart-.5)*1.55;speed=1;
      } else if(type===5) {
        // A second, hotter cluster in the centre of the peony.
        speed*=i%3===0?.52:1.08;
      }
      particles.push({x:(x*cw-y*sw)*speed, y:(x*sw+y*cw)*speed, z:z*speed,
        glow:between(.68,1), spin:between(0,tau), accent:i%7===0, tip:i%4===0});
    }
    return particles.sort((a,b)=>a.z-b.z);
  }
  function makeShell(layer, start, initial=false) {
    const serial=shellNumber++, variant=serial%6;
    const count=[76,44,18][layer];
    const colorIndex = Math.floor(serial/6)%2 ? (variant+3)%6 : variant;
    const life=between(1.7,2.23)*(layer===2?.78:1);
    const word = layer===0 && wordNumber++%2===0 ? words[Math.floor(wordNumber/2)%words.length] : '';
    return {layer, start, type:variant, color:palette[colorIndex], edgeColor:palette[(colorIndex+1)%6],
      colorIndex, camera:depth[layer]*between(.84,1.13), aperture:between(.89,1.08),
      x:between(.08,.94), y:between(.04,.96), edge:serial%4<2?-1:1, bend:between(-.46,.46),
      lift:between(.4,.66), life, word, sparks:makeSparks(variant,count), sounded:initial,
      gravity:variant===2?.53:between(.19,.32)};
  }
  function seedSky() {
    elapsed=0;nextLaunch=.18;shellNumber=0;wordNumber=0;
    shells=[makeShell(0,-.86,true),makeShell(2,-1.12,true),makeShell(1,-.66,true)];
    shells[0].x=.68;shells[1].x=.18;shells[2].x=.4;
  }
  // Soft, localised emission drawn from cached sprites. No full-canvas flash.
  function flareSprite(color) {
    const image=document.createElement('canvas');image.width=image.height=64;
    const brush=image.getContext('2d'); if(!brush) return image;
    const ramp=brush.createRadialGradient(32,32,0,32,32,32);
    ramp.addColorStop(0,'#fff6d7');ramp.addColorStop(.09,'#fff1b9');
    ramp.addColorStop(.22,color+'bf');ramp.addColorStop(.52,color+'39');ramp.addColorStop(1,color+'00');
    brush.fillStyle=ramp;brush.fillRect(0,0,64,64);return image;
  }
  const flares=palette.map(flareSprite);
  function paintShell(shell, age, layout) {
    const pen=sky.pen,{w,h}=sky;
    const near=shell.layer===0, far=shell.layer===2;
    const compact=w<690, overlay=!layout.hero;
    const scale=clamp(Math.min(w*.33,h*.31),55,226)*shell.aperture;
    const radius=scale/shell.camera*(overlay?.67:1);
    const centerX=overlay
      ? (shell.edge===-1?0:w) + shell.edge*-shell.x*(compact?w*.075:w*.125)
      : (compact ? w*(.03+shell.x*.94):w*(.40+shell.x*.58));
    const centerY=overlay ? h*(.13+shell.y*.69)
      : layout.top+(compact ? layout.height*(.08+shell.y*.28):layout.height*(.09+shell.y*.53));
    const opacity=overlay ? (compact?.57:.67):1;
    const liftHeight=clamp(radius*1.3,32,layout.height*.87);
    if(age<shell.lift) {
      const lift=clamp(age/shell.lift), left=1-lift;
      const trail=clamp(left+.14);
      const x=centerX+shell.bend*liftHeight*left, y=centerY+liftHeight*left*left;
      pen.globalAlpha=opacity*(far?.65:.94)*clamp(lift*6);
      pen.strokeStyle=shell.color;pen.lineWidth=far?1.1:2.1;pen.beginPath();
      pen.moveTo(centerX+shell.bend*liftHeight*trail,centerY+liftHeight*trail*trail);
      pen.lineTo(x,y);pen.stroke();
      const dia=near?16:far?6:9;
      pen.drawImage(flares[shell.colorIndex],x-dia/2,y-dia/2,dia,dia);return;
    }
    const t=(age-shell.lift)/shell.life;
    if(t>=1) return;
    const fade=opacity*clamp((1-t)*2.55);
    const reach=1-Math.exp(-t*3.65);
    const tailTime=Math.max(0,t-(shell.type===2?.135:.082));
    const tailReach=1-Math.exp(-tailTime*3.65);
    const fall=shell.gravity*t*t, tailFall=shell.gravity*tailTime*tailTime;
    const perspective=.31/shell.camera;
    const di=radius*(.12+Math.max(0,.38-t)*1.9);
    pen.globalAlpha=fade*Math.max(.08,1-t*2.8);
    pen.drawImage(flares[shell.colorIndex],centerX-di,centerY-di,di*2,di*2);
    pen.lineCap='round';
    for(const p of shell.sparks) {
      const projected=1/(1-p.z*reach*perspective), back=1/(1-p.z*tailReach*perspective);
      const px=centerX+(p.x*reach+p.z*reach*.105)*radius*projected;
      const py=centerY+(p.y*reach+fall)*radius*projected;
      const tx=centerX+(p.x*tailReach+p.z*tailReach*.105)*radius*back;
      const ty=centerY+(p.y*tailReach+tailFall)*radius*back;
      const front=clamp(.60+p.z*.43,.21,1);
      const shine=fade*front*p.glow;
      pen.globalAlpha=shine;
      pen.strokeStyle=p.accent?shell.edgeColor:shell.color;
      pen.lineWidth=clamp((.75+front*(near?2.1:1.2))*projected/(far?1.44:1),.48,4.3);
      pen.beginPath();pen.moveTo(tx,ty);pen.lineTo(px,py);pen.stroke();
      if(p.tip && !far) {
        const tipSize=(.62+front*.73)*projected;
        pen.fillStyle='#fff3cb';pen.globalAlpha=fade*clamp(.45+front*.7);
        if(near && p.z>.27 && Math.sin(t*11+p.spin)>.66) {
          twinkle(pen,px,py,tipSize*2);
        } else {
          pen.fillRect(px-tipSize*.5,py-tipSize*.5,tipSize,tipSize);
        }
      }
    }
    if(shell.word && !overlay && t>.08 && t<.45) {
      writeWord(pen,shell.word,centerX,centerY+radius*.04,compact?19:27,
        opacity*clamp((t-.08)*9)*clamp((.45-t)*6));
    }
  }
  function skyFrame() {
    if(!sky.pen) return;
    clear(sky);
    if(calm) return;
    const bounds=inView?hero.getBoundingClientRect():null;
    const top=bounds ? Math.max(0,bounds.top):0;
    const height=bounds ? Math.min(sky.h,bounds.bottom)-top:sky.h;
    const layout={hero:!!bounds&&height>sky.h*.19,top,height:Math.max(70,height)};
    shells=shells.filter(shell=>elapsed-shell.start<shell.lift+shell.life);
    if(elapsed>=nextLaunch) {
      const bar=shellNumber%layers.length;
      shells.push(makeShell(layers[bar],elapsed));
      nextLaunch=elapsed+baseStride[bar]*between(.88,1.13);
    }
    // Paint near shells last. Their brighter foreground sparks occlude the back layer.
    for(let layer=2;layer>=0;layer--) {
      for(const shell of shells) {
        if(shell.layer!==layer || shell.start>elapsed) continue;
        const age=elapsed-shell.start;
        if(age>=shell.lift && !shell.sounded) {
          shell.sounded=true;
          sound(layer===2?'distant':'boom',shell.colorIndex,layer===0?1:.62);
        }
        paintShell(shell,age,layout);
      }
    }
    sky.pen.globalAlpha=1;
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
    cancelAnimationFrame(frame);frame=0;lastFrame=null;
  }
  function step(now) {
    frame=0;
    if(document.hidden || !pageShown) return;
    if(needSize){size(sky);size(sea);needSize=false;}
    // Cap paint frequency on high-refresh phones. Paused tabs and stopped shows
    // do not queue another frame or accumulate a backlog of launches.
    if(lastFrame===null || now-lastFrame>=1000/30-1) {
      const dt=lastFrame===null?0:Math.min((now-lastFrame)/1000,.12);
      lastFrame=now;
      if(!calm){tide+=dt;elapsed+=dt;}
      skyFrame();surfFrame();
    }
    if(!calm) frame=requestAnimationFrame(step);
  }
  function wake(resize=false) {
    if(resize) needSize=true;
    stopClock();
    if(!document.hidden && pageShown) frame=requestAnimationFrame(step);
  }
  function updateMotion() {
    document.body.classList.toggle('fx-calm',calm);
    motion.setAttribute('aria-pressed', String(calm));
    motion.textContent=calm?'Start fireworks':'Stop fireworks';
  }
  function setCalm(value, remember=false) {
    if(remember){
      motionChoice=value?'stop':'run';
      try {localStorage.setItem(motionKey,motionChoice);} catch {}
    }
    calm=value;updateMotion();muteBus();
    if(calm){shells=[];clear(sky);}
    else {seedSky();sound('surf');}
    wake();
  }
  motion.addEventListener('click',() => setCalm(!calm,true));
  replay.addEventListener('click',() => {
    if(calm) setCalm(false,true);
    // A tap fires an extra tiered fan. Cap live shells even if the button is
    // tapped repeatedly, and leave the continuous underlying sequence in time.
    if(shells.length>10) return;
    for(let i=0;i<4;i++){
      const shell=makeShell([2,1,2,0][i],elapsed+i*.12);
      shell.x=.14+i*.24;shell.y=.22+.42*Math.sin(i*Math.PI/3);
      shells.push(shell);
    }
  });
  const onPreference=event=>{if(!motionChoice)setCalm(event.matches);};
  if(reduced.addEventListener) reduced.addEventListener('change',onPreference);
  else reduced.addListener(onPreference);
  if('IntersectionObserver' in window) {
    new IntersectionObserver(entries=>{
      inView=entries[0].isIntersecting;
      sea.node.classList.toggle('in-harbour',inView);wake(true);
    }).observe(hero);
  }
  if('ResizeObserver' in window) new ResizeObserver(()=>wake(true)).observe(hero);
  window.addEventListener('resize',()=>wake(true),{passive:true});
  document.addEventListener('visibilitychange',()=>{muteBus();wake();});
  window.addEventListener('pagehide',()=>{pageShown=false;stopClock();muteBus();});
  window.addEventListener('pageshow',()=>{pageShown=true;muteBus();wake(true);});
  updateMotion();
  if(!calm) seedSky();

  // Foreground UI cues remain independent of the continuous show's stop control.
  let audio=null, bus=null, showBus=null, noise=null;
  function muteBus() {
    if(!audio||!bus||!showBus) return;
    const t=audio.currentTime, hidden=document.hidden||!pageShown;
    for(const [channel,muted] of [[bus,hidden],[showBus,hidden||calm]]){
      channel.gain.cancelScheduledValues(t);
      channel.gain.setTargetAtTime(muted?0:.46,t,.012);
    }
  }
  function setSound(context) {
    if(context===audio) return;
    if(bus){bus.disconnect();bus=null;}
    if(showBus){showBus.disconnect();showBus=null;}
    audio=context;noise=null;
    if(!audio) return;
    bus=audio.createGain();showBus=audio.createGain();
    bus.gain.value=document.hidden||!pageShown?0:.46;
    showBus.gain.value=calm?0:bus.gain.value;
    bus.connect(audio.destination);showBus.connect(audio.destination);
    noise=audio.createBuffer(1,Math.ceil(audio.sampleRate*.88),audio.sampleRate);
    const channel=noise.getChannelData(0);
    for(let i=0;i<channel.length;i++) channel[i]=Math.random()*2-1;
    if(!calm) sound('surf');
  }
  function envelope(channel,source, output, at, span, level, rise) {
    const gain=audio.createGain();
    gain.gain.setValueAtTime(.0001,at);
    gain.gain.exponentialRampToValueAtTime(level,at+rise);
    gain.gain.exponentialRampToValueAtTime(.0001,at+span);
    output.connect(gain);gain.connect(channel);
    source.onended=()=>{source.disconnect(); if(source!==output)output.disconnect(); gain.disconnect();};
    source.start(at);source.stop(at+span+.012);
  }
  function tone(channel,type,from,to,at,span,level) {
    const osc=audio.createOscillator();osc.type=type;
    osc.frequency.setValueAtTime(from,at);osc.frequency.exponentialRampToValueAtTime(to,at+span);
    envelope(channel,osc,osc,at,span,level,.012);
  }
  function rush(channel,type,from,to,at,span,level,rise) {
    const input=audio.createBufferSource(), filter=audio.createBiquadFilter();
    input.buffer=noise;input.loop=true;filter.type=type;
    filter.frequency.setValueAtTime(from,at);filter.frequency.exponentialRampToValueAtTime(to,at+span);
    filter.Q.value=.77;input.connect(filter);envelope(channel,input,filter,at,span,level,rise);
  }
  function sound(mode, n=0, strength=1) {
    if (!audio||!bus||audio.state!=='running'||document.hidden||!pageShown) return;
    const ambient=['boom','distant','surf'].includes(mode);
    if(ambient && calm) return;
    const channel=ambient?showBus:bus;
    const t=audio.currentTime+.008;
    const playTone=(type,from,to,at,span,level)=>tone(channel,type,from,to,at,span,level*strength);
    const playRush=(type,from,to,at,span,level,rise)=>rush(channel,type,from,to,at,span,level*strength,rise);
    if(mode==='boom'){
      playTone('sine',138+n*8,41,t,.45,.21);
      playRush('lowpass',1950,250,t,.32,.15,.018);
    } else if(mode==='distant'){
      playRush('bandpass',1250+n*31,390,t,.18,.095,.007);
    } else if(mode==='draw'){
      playTone('triangle',400+n*25,145,t,.14,.13);
      playRush('bandpass',1900,750,t,.12,.19,.012);
    } else if(mode==='stamp'){
      playRush('bandpass',2350,550,t,.088,.36,.006);
      playTone('sine',175,68,t+.008,.115,.20);
    } else if(mode==='wow'){
      [370,466,554,740].forEach((hz,i)=>playTone('sine',hz*.87,hz,t+i*.066,.37,.108));
      playRush('highpass',1000,3900,t+.12,.43,.06,.08);
    } else if(mode==='reveal'){
      playTone('triangle',655,795,t,.16,.09);playTone('sine',925,1038,t+.085,.22,.09);
    } else if(mode==='surf'){
      playRush('bandpass',440,1550,t,.51,.22,.18);
      playRush('lowpass',1780,290,t+.24,.65,.21,.12);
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
  window.WhistleStopShow=Object.freeze({setSound,cue});
  wake(true);
})();
