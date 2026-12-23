'use strict';
const $=id=>document.getElementById(id);
const all=selector=>[...document.querySelectorAll(selector)];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const reasons=[
  [30,'Big heart','You called me strong. You’re a big part of why I am.','#de126c'],
  [20,'Best hugs','I only get half the credit. You’re the other half.','#db7b04'],
  [25,'You notice the little things','Even my daily messages got their own slice.','#7633df'],
  [15,'Love for Ma','You spotted a queen. Takes one to know one.','#0576c2'],
  [10,'Excellent taste','You like my cooking. Clearly a woman of taste.','#008368']
];
const orig=$('explain').innerHTML;
const plot=$('plot'),canvas=$('slices'),ctx=canvas.getContext('2d');
const pie=makePie(reasons.map(r=>r[0]));
const labels=reasons.map(([percent,title,,tone],i)=>{
  const b=document.createElement('button');
  b.innerHTML=percent+'<span>%</span>';
  b.style.setProperty('--tone',tone);
  b.setAttribute('aria-label',percent+'% '+title);
  b.setAttribute('aria-pressed','false');
  b.addEventListener('click',()=>choose(i));
  $('labels').append(b);
  return b;
});
let step=0,turn=0,selected=-1,frame=0,drag=null;
const lifts=reasons.map(()=>0);
function paint(fast=false){
  if(step!==0)return;
  const w=Math.max(320,Math.min(fast?620:1460,Math.round(plot.clientWidth*(fast?1:2.2))));
  const {pixels,W,H,labels:xy}=pie.render(w,turn,lifts);
  if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}
  ctx.putImageData(new ImageData(pixels,W,H),0,0);
  labels.forEach((label,i)=>{
    label.style.left=(xy[i][0]*100)+'%';label.style.top=(xy[i][1]*100)+'%';
  });
}
function animatePie(angle=0){
  cancelAnimationFrame(frame);
  const from=turn, previous=lifts.slice(),duration=angle?960:285;
  let start=null;

  function tick(t){
    if(start===null)start=t;
    const u=reduced.matches?1:Math.min(1,(t-start)/duration),ease=1-(1-u)**3;
    turn=from+angle*ease;
    for(let j=0;j<lifts.length;j++)lifts[j]=previous[j]+((j===selected?1:0)-previous[j])*ease;
    paint(u<1);
    if(u<1)frame=requestAnimationFrame(tick);

  }
  frame=requestAnimationFrame(tick);
}
function choose(i,rotate=0){
  if(i===selected)i=-1;
  selected=i;
  labels.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));
  if(i===-1)$('explain').innerHTML=orig;
  else {
    const [pc,title,body,tone]=reasons[i];
    $('explain').innerHTML='<div class="reason"><p><b><i style="--color:'+tone+'"></i>'+pc+'% '+title+'</b>'+body+'</p><button aria-label="Close reason"><svg class="ico"><use href="#close"/></svg></button></div>';
    $('explain').querySelector('button').onclick=()=>{choose(-1);labels[i].focus({preventScroll:true})};
    chime.slice(i);
    const r=labels[i].getBoundingClientRect();celebrate(r.left+r.width/2,r.top,14);
  }
  animatePie(rotate);
}
function spin(){
  chime.next();choose(-1,Math.PI*2.4);
}
$('spin').onclick=spin;
function pick(e){
  const b=canvas.getBoundingClientRect();
  const x=(e.clientX-b.left)/b.width,y=(e.clientY-b.top)/b.height;
  return x>=0&&x<1&&y>=0&&y<1?pie.hit(x,y):-1;
}
canvas.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  const id=pick(e);if(id<0)return;
  drag={x:e.clientX,y:e.clientY,turn,id,moved:false,pointer:e.pointerId};
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove=e=>{
  if(!drag){canvas.style.cursor=pick(e)>=0?'pointer':'default';return}
  if(drag.pointer!==e.pointerId)return;
  const dx=e.clientX-drag.x;
  if(!drag.moved&&Math.abs(dx)>6){
    drag.moved=true;cancelAnimationFrame(frame);canvas.style.cursor='grabbing';
  }
  if(drag.moved){
    turn=drag.turn+dx*6/plot.clientWidth;
    cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>paint(true));
  }
};
function endDrag(e){
  if(!drag||e.pointerId!==drag.pointer)return;
  const d=drag;drag=null;canvas.style.cursor='pointer';
  if(!d.moved&&e.type==='pointerup'&&Math.abs(d.y-e.clientY)<13)choose(d.id);
  else if(d.moved)animatePie();
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=endDrag;
let resizeId;
window.addEventListener('resize',()=>{clearTimeout(resizeId);resizeId=setTimeout(()=>paint(),100)});
paint();
const pages=all('.page');
function go(i){
  if(i===step){if(i===3)finale();if(i===0)spin();return}
  step=i;drag=null;
  pages.forEach((page,j)=>page.hidden=i!==j);
  all('nav button').forEach((btn,j)=>i===j?btn.setAttribute('aria-current','step'):btn.removeAttribute('aria-current'));
  if(i===0)animatePie();
  if(i===3)finale();else chime.next();
  if(i===1)bars();
  if(i===2)curve();
  const heading=pages[i].querySelector('.heading');
  heading.tabIndex=-1;heading.focus({preventScroll:true});
  window.scrollTo(0,0);
}
all('[data-step]').forEach(btn=>btn.onclick=()=>go(+btn.dataset.step));
$('sound').onclick=()=>{
  const enabled=chime.toggle();
  $('sound').setAttribute('aria-pressed',String(enabled));
  $('sound').title=enabled?'Turn sound off':'Turn sound on';
  $('sound').querySelector('use').setAttribute('href',enabled?'#unmuted':'#muted');
  if(!enabled&&!(window.AudioContext||window.webkitAudioContext))$('sound').title='Sound unavailable in this browser';
};
all('.read').forEach(b=>b.onclick=()=>{chime.slice(4);$('note').showModal();$('note').scrollTop=0});
$('closeNote').onclick=()=>$('note').close();
$('note').onclick=e=>{if(e.target===$('note'))$('note').close()};
document.addEventListener('keydown',e=>{
  if($('note').open||e.target.localName==='input'||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='ArrowRight'&&step<3)go(step+1);
  if(e.key==='ArrowLeft'&&step>0)go(step-1);
  if(e.key==='Escape'&&!step&&selected>=0)choose(-1);
});
const txt=(x,y,str,size=17,color='#4a285c',extra='')=>'<text x="'+x+'" y="'+y+'" text-anchor="middle" font-size="'+size+'" fill="'+color+'" '+extra+'>'+str+'</text>';
const line=(x,y,end)=>'<path d="M'+x+' '+y+'H'+end+'" stroke="#7f3887" stroke-opacity=".21" stroke-width="1.5" stroke-dasharray="5 6"/>';
let count=1;
function bars(){
  const values=[4,7,9,11*count],names=['Cuppa','Hot chips','Sleep-in',count>1?'Your hugs':'Your hug'];
  const colors=[['#9557ec','#c29aff','#6532c5'],['#ff9c13','#ffda69','#f27c10'],['#1c97f0','#80dcff','#0574cd'],['#fc368f','#ff9ad4','#cd105e']];
  let svg='',unit=count===1?3:Math.ceil(11*count/20)*5;
  for(let j=0;j<=4;j++){
    const y=247-j*50;
    svg+=line(42,y,507)+txt(20,y+6,j*unit,18);
  }
  values.forEach((v,i)=>{
    const [a,b,c]=colors[i],x=104+112*i,h=50*v/unit,y=247-h,id='paint'+i;
    svg+='<defs><linearGradient id="'+id+'"><stop stop-color="'+a+'"/><stop offset=".23" stop-color="'+b+'"/><stop offset=".62" stop-color="'+a+'"/><stop offset="1" stop-color="'+c+'"/></linearGradient></defs>';
    svg+='<ellipse cx="'+x+'" cy="253" rx="42" ry="9" fill="'+c+'" opacity=".12"/><path fill="url(#'+id+')" d="M'+(x-35)+' '+y+'v'+h+'a35 11 0 0 0 70 0V'+y+'Z"/><ellipse cx="'+x+'" cy="'+y+'" rx="35" ry="11" fill="'+b+'" stroke="white" stroke-opacity=".7" stroke-width="2"/>';
    svg+=txt(x,y-21,v,25,i===3?'#ba106a':'#38174a','stroke="currentColor" stroke-width=".4"')+txt(x,288,names[i],20);
  });
  $('bars').innerHTML=svg;
  $('bars').setAttribute('aria-label','Happy points. Cuppa 4, hot chips 7, sleep-in 9, '+count+' Chlobo hugs '+values[3]);
  $('hugvalue').textContent=count+(count>1?' hugs':' hug')+' × 11 = '+values[3]+' points';
  $('less').disabled=count<=1;$('more').disabled=count>=5;
}
$('less').onclick=()=>{if(count>1){count--;bars();chime.slice(count-1)}};
$('more').onclick=()=>{if(count<5){count++;bars();chime.slice(count-1);const b=$('bars').getBoundingClientRect();celebrate(b.left+b.width*.85,b.top+b.height*.22,18)}};
function curve(){
  const n=+$('arrows').value,X=i=>58+83*i,Y=i=>232-6.25*2**i;
  let svg='<defs><linearGradient id="shade" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#fe3891" stop-opacity=".43"/><stop offset="1" stop-color="#f62784" stop-opacity=".02"/></linearGradient></defs>';
  [0,8,16,24,32].forEach(v=>svg+=line(48,232-6.25*v,502)+txt(24,238-6.25*v,v+'×',18));
  let path='',active='';
  for(let i=0;i<=100;i++){
    path+=(i?'L':'M')+X(i/20)+' '+Y(i/20);
    if(i===n*20)active=path;
  }
  svg+='<path d="'+active+'V232H58Z" fill="url(#shade)"/><path d="'+path+'" fill="none" stroke="#bd94da" stroke-dasharray="5 9" stroke-width="5"/><path d="'+active+'" stroke="#e02383" stroke-width="7" fill="none" stroke-linecap="round"/>';
  for(let j=0;j<=5;j++){
    svg+=txt(X(j),266,j,20,j===n?'#bf0068':'#4a285c');
    svg+='<circle cx="'+X(j)+'" cy="'+Y(j)+'" r="'+(j===n?12:7)+'" fill="'+(j>n?'#c2a9dc':'#f42c82')+'" stroke="white" stroke-width="3"/>';
  }
  const x=X(n)+(n===0?23:n===5?-66:0),y=Y(n)-(n===5?-3:37);
  svg+='<rect x="'+(x-39)+'" y="'+(y-21)+'" width="78" height="40" rx="20" fill="#421a5b"/>'+txt(x,y+7,2**n+'×',24,'white');
  $('curve').innerHTML=svg;
  $('grinvalue').innerHTML='2<sup>'+n+'</sup> = '+2**n+'×';
  $('arrows').setAttribute('aria-valuetext',n+' arrows, '+2**n+' times the grin');
}
$('arrows').oninput=()=>{curve();chime.slice(Math.max(0,+$('arrows').value-1))};
$('curve').onclick=e=>{
  const r=$('curve').getBoundingClientRect();
  $('arrows').value=Math.round(((e.clientX-r.left)/r.width*520-58)/83);
  $('arrows').oninput();
};
$('curve').style.cursor='pointer';
for(let i=0;i<45;i++){
  const x=(i*.6180339+.18)%1,y=(i*.38132+i*i*.0163+.07)%1;
  const spark=document.createElement('span');
  spark.innerHTML='<svg class="glint" style="left:'+100*x+'%;top:'+y*100+'%;width:clamp(5px,'+(.28+(i%7)*.21)+'vw,24px);animation-delay:-'+i*.23+'s"><use href="#shine"/></svg>';
  $('skyStars').append(spark);
}
let pieces=[],fxid=0,last=0;
const fx=$('confetti'),g=fx.getContext('2d');
function celebrate(x,y,n){
  if(reduced.matches)return;
  if(!fxid){
    const dpr=Math.min(2,devicePixelRatio||1);
    fx.width=Math.round(innerWidth*dpr);fx.height=Math.round(innerHeight*dpr);
    g.setTransform(dpr,0,0,dpr,0,0);
    last=performance.now();fxid=requestAnimationFrame(fly);
  }
  const colours=['#fc188c','#ffba29','#8c4cf3','#00ccae','#fff','#ff6588'];
  for(let j=0;j<n;j++){
    const big=n>40,k=big?Math.min(1.15,innerHeight/750):.33,angle=Math.random()*Math.PI*2,speed=(230+Math.random()*430)*k;
    pieces.push({x,y,vx:speed*Math.cos(angle),vy:speed*Math.sin(angle)-360*k,life:big?3.3:.94,sz:(7+Math.random()*9)*(big?1:.65),a:angle,col:colours[j%6],heart:j%5===0});
  }
  if(pieces.length>440)pieces=pieces.slice(-440);
}
function fly(now){
  const t=Math.min(.04,(now-last)/1000);last=now;
  g.clearRect(0,0,fx.width,fx.height);
  for(const p of pieces){
    p.life-=t;p.vy+=690*t;p.x+=p.vx*t;p.y+=p.vy*t;p.a+=t*4;p.vx*=1-t*.36;
    g.save();g.translate(p.x,p.y);g.rotate(p.a);g.fillStyle=p.col;g.globalAlpha=Math.min(1,Math.max(0,p.life*3));
    g.scale(p.sz,p.sz*Math.cos(p.a*1.7));
    if(p.heart){
      g.beginPath();g.moveTo(0,.8);g.bezierCurveTo(-1.7,-.24,-.47,-1.22,0,-.46);g.bezierCurveTo(.47,-1.22,1.7,-.24,0,.8);g.fill();
    }else g.fillRect(-.35,-.5,.7,1.16);
    g.restore();
  }
  pieces=pieces.filter(p=>p.life>0&&p.y<innerHeight+30);
  fxid=pieces.length?requestAnimationFrame(fly):0;
}
function finale(){
  chime.finale();celebrate(innerWidth*.24,innerHeight*.56,125);celebrate(innerWidth*.77,innerHeight*.54,125);
}
$('again').onclick=finale;
