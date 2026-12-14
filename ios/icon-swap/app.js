'use strict';
const $ = id => document.getElementById(id);
const on = (id,fn) => $(id).addEventListener('click',fn);
const symbol = key => `<svg aria-hidden="true"><use href="#${key}"/></svg>`;
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp = (v,lo,hi) => Math.max(lo,Math.min(v,hi));
const keyOf = s => s.normalize('NFC').trim().toLocaleLowerCase('en');
const paintNames = ['Original','Mono','Acid','Pop','Blue'];
const starter = 'dj.webp', N=1024;
const characters = new Map([[starter,'DJ'],['sunny.webp','Sunny'],['bolt.webp','Bolt'],['orbit.webp','Orbit'],['boss.svg','BOSS']]);
function showCharacters(visible){
  $('penguins').hidden=!visible;
  $('styles').hidden=visible;
  $('pickCharacters').setAttribute('aria-pressed',visible);
  $('pickStyles').setAttribute('aria-pressed',!visible)
}
on('pickCharacters',()=>showCharacters(true));
on('pickStyles',()=>showCharacters(false));
for(const [src,name] of characters){
  const b=document.createElement('button'),picture=new Image();
  b.dataset.source=src;picture.src=src;picture.alt='';
  b.append(picture,name);
  b.setAttribute('aria-label',name+' penguin');
  b.setAttribute('aria-pressed',src===starter);
  b.onclick=()=>loadSource(src);
  $('penguins').append(b)
}
const ctx = $('preview').getContext('2d',{alpha:false,willReadFrequently:true});
let artwork = null, target = 'Spotify', style = 0, fileSeq = 0;
let pose = {x:0,y:0,z:1,turn:0,mirror:false};
let anim=0, toastTimer, busy=false, hasAlpha=false;
const pointers = new Map();
const thumbs = [];
let modalURL;
function newCanvas(size){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  return canvas;
}
function modal(title,html) {
  if(modalURL) {URL.revokeObjectURL(modalURL);modalURL=null}
  $('dialogTitle').textContent=title;
  $('content').innerHTML=html;
  if(!$('modal').open)$('modal').showModal();
  $('modal').scrollTop=0;
  $('closeBtn').focus({preventScroll:true});
}
function closeModal(){ $('modal').close() }
on('closeBtn',closeModal);
$('modal').addEventListener('close',()=>{
  if(!$('modal').open) {
    $('content').replaceChildren();
    if(modalURL)URL.revokeObjectURL(modalURL);
    modalURL=null;
  }
});
$('modal').addEventListener('click',e=>{if(e.target===$('modal'))closeModal()});
function tell(s){
  clearTimeout(toastTimer);
  if($('modal').open){
    let p=$('issue');
    if(!p){p=document.createElement('p');p.id='issue';p.className='error';p.setAttribute('role','status');$('content').prepend(p)}
    p.textContent=s;$('modal').scrollTop=0;return
  }
  $('toast').textContent=s;$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,3700)
}
function decoded(url){
  return new Promise((ok,no)=>{
    const img = new Image();
    img.onload=()=>img.naturalWidth?ok(img):no(new Error('No image data'));
    img.onerror=()=>no(new Error('Invalid image'));
    img.src=url;
  })
}
async function loadSource(src,isFile=false,showNotice=false){
  const seq=++fileSeq;
  let url;
  try{
    if(isFile&&(!src || src.size>65*1024*1024)){tell('Choose an image smaller than 65 MB.');return}
    if(isFile && (/svg/i.test(src.type)||/\.svgz?$/i.test(src.name||''))) {tell('Save that graphic as a PNG, then open it here.');return}
    url = isFile?URL.createObjectURL(src):src;
    const img = await decoded(url);
    if(seq!==fileSeq)return;
    if(!img.width||!img.height) throw new Error();
    let base=img;
    // Limit peak canvas memory on phones. The source itself is never written to storage.
    const factor=Math.min(1,4096/Math.max(img.width,img.height));
    if(factor<1){
      base=newCanvas(1);
      base.width=Math.max(1,Math.round(img.width*factor));
      base.height=Math.max(1,Math.round(img.height*factor));
      base.getContext('2d').drawImage(img,0,0,base.width,base.height);
    }
    const test=newCanvas(64).getContext('2d');
    test.drawImage(base,0,0,64,64);
    const sample=test.getImageData(0,0,64,64).data;
    hasAlpha=sample.some((v,i)=>i%4===3&&v<250);
    artwork=base;
    for(const b of $('penguins').children)b.setAttribute('aria-pressed',b.dataset.source===src);
    showCharacters(characters.has(src));
    $('swapBtn').disabled=false;
    $('matte').value='#141317';
    resetPose();
    if(showNotice)tell('Drag to position. Pinch to zoom.');
  }catch{
    if(seq===fileSeq)tell('Couldn’t open that image. Try a photo, a PNG or a JPEG.')
  }finally{if(isFile&&url)URL.revokeObjectURL(url)}
}
function dimensions(){
  const {width:w,height:h}=artwork;
  const m=Math.min(w,h);
  return pose.turn%2?[h/m,w/m]:[w/m,h/m]
}
function minZoom(){return artwork?Math.min(.5,1/Math.max(...dimensions())):.5}
function constrain(){
  const [w,h]=dimensions();
  pose.z=clamp(pose.z,minZoom(),6);
  const dx=Math.abs(w*pose.z-1)/2,dy=Math.abs(h*pose.z-1)/2;
  pose.x=clamp(pose.x,-dx,dx);
  pose.y=clamp(pose.y,-dy,dy)
}
function drawTo(c){
  const side=c.canvas.width;
  const {width:w,height:h}=artwork;
  const scale=side*pose.z/Math.min(w,h);
  c.fillStyle=$('matte').value;c.fillRect(0,0,side,side);
  c.save();
  c.translate((.5+pose.x)*side,(.5+pose.y)*side);
  if(pose.mirror)c.scale(-1,1);
  c.rotate(pose.turn*Math.PI/2);
  c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
  c.drawImage(artwork,-w*scale/2,-h*scale/2,w*scale,h*scale);
  c.restore();
}
function paint(){
  if(anim)cancelAnimationFrame(anim);anim=0;
  if(!artwork)return;
  constrain();
  drawTo(ctx);
  for(const [idx,c] of thumbs.entries()){
    c.drawImage(ctx.canvas,0,0,c.canvas.width,c.canvas.height);
    renderStyle(c,idx);
    c.canvas.parentNode.setAttribute('aria-pressed',idx===style)
  }
  renderStyle(ctx,style);
  const v=1000*Math.log(pose.z/minZoom())/Math.log(6/minZoom());
  $('zoom').value=Math.round(v);
  $('zoom').style.setProperty('--pct',v/10+'%');
  $('zoom').setAttribute('aria-valuetext',Math.round(pose.z*100)+'%');
  $('matteRow').hidden=pose.z>=.99999&&!hasAlpha;
  $('fill').hidden=pose.z>=.99999;
  $('fitBtn').setAttribute('aria-pressed',pose.z<.99999);
  $('flipBtn').setAttribute('aria-pressed',pose.mirror);
}
function queuePaint(){if(!anim)anim=requestAnimationFrame(paint)}
function resetPose(){
  pose={x:0,y:0,z:1,turn:0,mirror:false};style=0;
  $('matte').value='#141317';paint()
}
function zoomTo(z,x=0,y=0){
  const next=clamp(z,minZoom(),6);
  pose.x=x+(pose.x-x)*next/pose.z;pose.y=y+(pose.y-y)*next/pose.z;
  pose.z=next;
  if(artwork)constrain();queuePaint()
}
for(const [idx,label] of paintNames.entries()){
  const b=document.createElement('button'),c=newCanvas(174);
  b.append(c,label);
  b.onclick=()=>{style=idx;paint()};
  $('styles').append(b);
  thumbs.push(c.getContext('2d',{alpha:false,willReadFrequently:true}))
}
on('resetBtn',resetPose);
on('flipBtn',()=>{pose.mirror=!pose.mirror;pose.x=-pose.x;paint()});
on('rotateBtn',()=>{
  pose.turn=(pose.turn+(pose.mirror?3:1))%4;
  [pose.x,pose.y]=[-pose.y,pose.x];paint()
});
on('fitBtn',()=>{
  if(!artwork)return;
  let fit=1/Math.max(...dimensions());
  if(fit===1)fit=.8;
  pose.z=pose.z<.99999?1:fit;
  pose.x=pose.y=0;paint()
});
on('fill',()=>{pose.z=1;pose.x=pose.y=0;paint()});
$('matte').oninput=queuePaint;
on('less',()=>zoomTo(pose.z/1.2));
on('more',()=>zoomTo(pose.z*1.2));
$('zoom').oninput=e=>zoomTo(minZoom()*Math.pow(6/minZoom(),Number(e.target.value)/1000));
on('phoneView',()=>{
  const tiny=$('stage').classList.toggle('tiny');
  const label=tiny?'Return to large preview':'Preview at Home Screen size';
  $('phoneView').setAttribute('aria-pressed',tiny);
  $('phoneView').title=label;$('phoneView').setAttribute('aria-label',label)
});
const surface=ctx.canvas;
function point(e){
  const r=surface.getBoundingClientRect();
  return {x:(e.clientX-r.left)/r.width-.5,y:(e.clientY-r.top)/r.height-.5}
}
function gesture(){
  const [a,b]=pointers.values();
  if(!b)return {...a,d:0};
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)}
}
surface.onpointerdown=e=>{
  if(!artwork||pointers.size>=2||e.button!==0)return;
  surface.setPointerCapture(e.pointerId);pointers.set(e.pointerId,point(e))
};
surface.onpointermove=e=>{
  if(!pointers.has(e.pointerId))return;
  const a=gesture();pointers.set(e.pointerId,point(e));const b=gesture();
  if(a.d>.001&&b.d>0)zoomTo(pose.z*b.d/a.d,a.x,a.y);
  pose.x+=b.x-a.x;pose.y+=b.y-a.y;
  constrain();queuePaint()
};
surface.onpointercancel=surface.onlostpointercapture=surface.onpointerup=e=>pointers.delete(e.pointerId);
surface.addEventListener('wheel',e=>{
  if(!artwork||Math.abs(e.deltaY)<.1)return;
  e.preventDefault();const p=point(e);zoomTo(pose.z*Math.exp(-e.deltaY*.0018),p.x,p.y)
},{passive:false});
surface.onkeydown=e=>{
  const xy={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowRight:[1,0],ArrowLeft:[-1,0]}[e.key];
  if(!xy||!artwork)return;e.preventDefault();
  const step=e.shiftKey ? .1 : .01;
  pose.x+=xy[0]*step;pose.y+=xy[1]*step;queuePaint()
};
for(const [button,field] of [['photosBtn','photos'],['cameraBtn','cameraInput'],['filesBtn','files']]){
  on(button,()=>$(field).click());
  $(field).onchange=e=>{const f=e.target.files[0];if(f)loadSource(f,true,true);e.target.value=''}
}
document.addEventListener('paste',e=>{
  if($('modal').open)return;
  const f=e.clipboardData?.files?.[0];
  if(f){e.preventDefault();loadSource(f,true,true)}
});
on('paste',async()=>{
  try{
    const items=await navigator.clipboard.read();
    for(const item of items){
      const t=item.types.find(t=>/^image\//.test(t));
      if(t){loadSource(await item.getType(t),true,true);return}
    }
    tell('Copy a photo or screenshot first.')
  }catch{tell('Allow Paste when prompted, or choose a screenshot in Photos.')}
});
let depth=0;
document.addEventListener('dragenter',e=>{e.preventDefault();if(!$('modal').open){depth++;$('drop').hidden=false}});
document.addEventListener('dragleave',()=>{depth=Math.max(0,depth-1);if(!depth)$('drop').hidden=true});
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('drop',e=>{
  e.preventDefault();depth=0;$('drop').hidden=true;
  const f=e.dataTransfer.files[0];if(f&&!$('modal').open)loadSource(f,true,true)
});

// Brush strokes are kept as vectors for undo. Only the final raster is exported.
function sketch(){
  modal('Sketch',`<canvas id="pad" width="1024" height="1024" aria-label="Sketch area"></canvas>
   <div class="swatches" id="inks"></div>
   <div class="pens">
   <button class="icon" id="rub" title="Eraser" aria-label="Eraser">${symbol('eraser')}</button>
   <input type="range" id="width" aria-label="Brush size" min="3" max="150" value="40">
   <button class="icon" id="undoPen" title="Undo" aria-label="Undo">${symbol('undo')}</button>
   <button class="icon" id="clearPen" title="Clear sketch" aria-label="Clear sketch">${symbol('trash')}</button>
   </div>
   <div class="matte"><label for="paper">Paper</label><input type="color" value="#ff742d" id="paper"><button class="sub end" id="trace" aria-pressed="false">Draw on artwork</button></div>
   <button class="primary" id="useSketch">Use sketch</button>`);
  const pad=$('pad'),p=pad.getContext('2d'),layer=newCanvas(N),ink=layer.getContext('2d');
  const history=[];let active=null,id=null,color='#191422',erase=false,trace=false;
  function compose(){
    p.fillStyle=$('paper').value;p.fillRect(0,0,N,N);
    if(trace&&artwork)p.drawImage(surface,0,0);
    p.drawImage(layer,0,0)
  }
  function line(s,a,b){
    ink.globalCompositeOperation=s.erase?'destination-out':'source-over';
    ink.strokeStyle=s.color;ink.lineCap='round';
    ink.lineWidth=s.width;
    ink.beginPath();ink.moveTo(a.x,a.y);ink.lineTo(b.x+.001,b.y);ink.stroke()
  }
  function redraw(){
    ink.clearRect(0,0,N,N);
    for(const stroke of history)stroke.points.forEach((pt,i)=>line(stroke,stroke.points[Math.max(i-1,0)],pt));
    compose()
  }
  function paintPos(e){
    const r=pad.getBoundingClientRect();return {x:(e.clientX-r.left)*N/r.width,y:(e.clientY-r.top)*N/r.height}
  }
  function tools(){
    $('rub').setAttribute('aria-pressed',erase);
    for(const b of $('inks').children)b.setAttribute('aria-pressed',!erase&&color===b.dataset.ink);
    $('width').style.setProperty('--pct',(($('width').value-3)*100/147)+'%')
  }
  for(const [name,c] of Object.entries({Ink:'#191422',Cream:'#fff4dc',Orange:'#ff5f28',Pink:'#ff529f',Lilac:'#b092ff',Blue:'#3486ff',Mint:'#47f1b2',Lime:'#dcff4a'})){
    const b=document.createElement('button');b.style.backgroundColor=c;b.dataset.ink=c;
    b.setAttribute('aria-label',name);b.onclick=()=>{erase=false;color=c;tools()};$('inks').append(b)
  }
  $('width').oninput=tools;
  $('paper').oninput=()=>{trace=false;$('trace').setAttribute('aria-pressed','false');$('trace').textContent='Draw on artwork';compose()};
  on('trace',()=>{trace=!trace;$('trace').setAttribute('aria-pressed',trace);$('trace').textContent=trace?'Use blank paper':'Draw on artwork';compose()});
  on('rub',()=>{erase=!erase;tools()});
  on('undoPen',()=>{history.pop();redraw()});
  on('clearPen',()=>{if(history.length){history.push({color:'',width:2048,erase:true,points:[{x:512,y:512}]});redraw()}});
  pad.onpointerdown=e=>{
    if(active||e.button!==0)return;
    pad.setPointerCapture(e.pointerId);id=e.pointerId;
    const pos=paintPos(e);
    active={erase,color,width:Number($('width').value),points:[pos]};
    history.push(active);line(active,pos,pos);compose()
  };
  pad.onpointermove=e=>{
    if(!active||e.pointerId!==id)return;
    const samples=e.getCoalescedEvents?.();
    for(const move of samples?.length?samples:[e]){
      const next=paintPos(move);line(active,active.points[active.points.length-1],next);active.points.push(next)
    }
    compose()
  };
  pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{if(e.pointerId===id){active=null;id=null}};
  on('useSketch',()=>{
    const url=pad.toDataURL('image/png');closeModal();loadSource(url)
  });
  tools();compose()
}
on('drawBtn',sketch);


// These are labels and visual hints only. Selection of an installed app happens in Shortcuts.
const common = ['Spotify','Music','Messages','Phone','Photos','Camera','Safari','Mail','Maps','Files','Notes','Shortcuts','Freeform','Logic Pro','ChatGPT','Instagram','YouTube','WhatsApp','SoundCloud','Podcasts','Calendar','Settings','Clock','FaceTime','Books','App Store','GarageBand','djay','Voice Memos','Google Maps','Gmail','Chrome','Reminders','Contacts','Weather','Procreate','Signal','Messenger','Calculator','Fitness','Health','Wallet','TV','TikTok','Facebook','Netflix','Amazon','Reddit','Discord','Pages'];
function appBadge(name){
  const custom = {
    Spotify:['#111',`<circle cx="50" cy="50" r="40.5" fill="#1ed760"/><g fill="none" stroke="#111" stroke-linecap="round"><path stroke-width="7" d="M25 39Q51 31 76 44"/><path stroke-width="6" d="M29 51Q50 44 71 55"/><path stroke-width="5" d="M32 63Q50 57 67 66"/></g>`],
    Music:['#fc3558','<path d="M73 19q2 0 2 3v43c0 14-21 16-21 5 0-7 7-8 16-10V34l-27 6v31c0 14-22 16-22 5q0-8 16-10V30q0-4 4-4z" fill="white"/>'],
    Messages:['#2bd661','<path d="M50 19C8 19 4 63 32 74L27 84 45 77C99 81 99 19 50 19" fill="white"/>'],
    Phone:['#30d867','<path d="M23 19q8-6 14 3l7 12q3 4-2 9l-4 4q7 11 17 16l5-6q3-4 9 0l11 6q6 4 1 11Q72 88 50 75 23 59 17 35q-3-9 6-16" fill="white"/>'],
    Photos:['#fff',['#ffae05','#f8632b','#ed3280','#8344d9','#217cf1','#00c8dc','#43c546','#c4db00'].map((c,i)=>`<rect x="40" y="10" width="20" height="38" rx="10" transform="rotate(${i*45} 50 50)" opacity=".85" fill="${c}"/>`).join('')],
    Camera:['#b9bbc4','<path d="M16 33h18l5-8h22l5 8h18v43H16z" fill="#25242b"/><circle cx="50" cy="54" r="15" stroke="#bbb" stroke-width="3"/><circle cx="74" cy="41" r="3" fill="#ffe39a"/>'],
    Safari:['#fff','<circle cx="50" cy="50" r="42" fill="#139bf2"/><circle cx="50" cy="50" r="36" fill="none" stroke="white" stroke-width="6" stroke-dasharray="1 3.7"/><path d="M22 78 44 44 56 56z" fill="white"/><path d="M78 22 44 44 56 56z" fill="#f22"/>'],
    Mail:['#329ef6','<rect x="16" y="25" width="68" height="50" rx="6" fill="#fff"/><path d="m15 30 35 26 35-26" fill="none" stroke="#329ef6" stroke-width="3"/>'],
    Maps:['#efebd5','<path d="M0 0H100L0 90" fill="#59ca8a"/><path d="M100 0V100H10" fill="#79bfff"/><path d="M0 90 100 10M30 0 65 100" stroke="white" stroke-width="10"/><circle cx="50" cy="50" r="23" fill="#0874f6" stroke="white" stroke-width="4"/><path d="M50 35 61 63 50 57 39 63" fill="white"/>'],
    Files:['#fbfbfb','<path fill="#1298f0" d="M16 24h29l7 7h31v44H16z"/><rect x="16" y="38" width="67" height="37" rx="4" fill="#63bcfb"/>'],
    Notes:['#fff','<rect width="100" height="29" fill="#ffca27"/><path stroke="#c0c0c0" stroke-width="2" d="M0 48h100M0 65h100M0 82h100"/>'],
    Shortcuts:['#232037','<path d="m15 61 35-20 35 20-35 22z" fill="#12c6ff"/><path d="m15 39 35-21 35 21-35 21z" fill="#fc4e80"/>'],
    YouTube:['#fff','<rect x="12" y="24" width="76" height="52" rx="14" fill="#f11"/><path d="M43 37 65 50 43 63Z" fill="white"/>'],
    Instagram:['#d82a72','<rect x="20" y="20" width="60" height="60" rx="18" fill="none" stroke="white" stroke-width="6"/><circle cx="50" cy="50" r="14" fill="none" stroke="white" stroke-width="5"/><circle cx="68" cy="33" r="4" fill="white"/>']
  };
  const colors=['#643ab4','#2c51c2','#a32950','#12536a','#9b451d','#413277'];
  const known=Object.hasOwn(custom,name)?custom[name]:null;
  const letters=Array.from(name.trim()).slice(0,2).join('').toUpperCase();
  const [bg,art]=known||[colors[name.charCodeAt(0)%colors.length],`<text x="50" y="64" fill="#fff" font-family="system-ui,sans-serif" font-size="39" text-anchor="middle" font-weight="700">${esc(letters)}</text>`];
  return `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 100 100" style="stroke:none"><rect width="100" height="100" fill="${bg}"/>${art}</svg>`
}
function selectApp(name){
  target=name;
  $('badge').innerHTML=appBadge(name);
  $('chosen').textContent=name;$('caption').textContent=name;
  $('swapBtn').setAttribute('aria-label','Swap icon for '+name)
}
function choose(){
  modal('Choose app',`<form class="searchWrap" id="searchForm">${symbol('search')}<input type="search" class="dialogInput" id="q" autocomplete="off" maxlength="45" aria-label="App name" placeholder="Search or type any app name"></form>
  <p class="hint">Pick a label here. You’ll select the installed app in Apple Shortcuts.</p>
  <button id="custom" hidden class="primary"></button><div class="applist" id="apps"></div>`);
  const names=Array.from(new Map([...catalog.map(r=>r.name),...common].map(n=>[keyOf(n),n])).values());
  function pick(n){if(!n)return;selectApp(n);closeModal()}
  function fill(){
    const query=$('q').value.trim(),q=keyOf(query);
    const exact=names.find(n=>keyOf(n)===q);
    $('custom').hidden=!query||!!exact;
    $('custom').textContent='Use “'+query+'”';
    $('custom').onclick=()=>pick(query);
    $('searchForm').onsubmit=e=>{e.preventDefault();pick(exact||query)};
    $('apps').replaceChildren();
    names.filter(n=>keyOf(n).includes(q)).forEach(n=>{
      const b=document.createElement('button');
      b.className='option'+(keyOf(n)===keyOf(target)?' selected':'');
      b.innerHTML=`<span class="badge">${appBadge(n)}</span><span>${esc(n)}</span>`;
      b.onclick=()=>pick(n);$('apps').append(b)
    })
  }
  $('q').oninput=fill;fill()
}
on('choose',choose);

// A single on-device database contains only designs the user confirmed.
let catalog=[],db=null,volatile=false;
const initStore = (async()=>{
  try{
    db=await new Promise((ok,fail)=>{
      const req=indexedDB.open('juice.icon-swap.v1',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('icons',{keyPath:'id'});
      req.onblocked=req.onerror=()=>fail();
      req.onsuccess=()=>ok(req.result)
    });
    db.onversionchange=()=>{db.close();db=null;volatile=true};
    await refresh()
  }catch{volatile=true}
})();
function op(method,arg){
  return new Promise((resolve,reject)=>{
    const t=db.transaction('icons',method==='getAll'?'readonly':'readwrite');
    const store=t.objectStore('icons');
    const req=arg===undefined?store[method]():store[method](arg);
    t.oncomplete=()=>resolve(req.result);
    t.onabort=t.onerror=()=>reject(t.error)
  })
}
const latestFirst = (a,b)=>b.used-a.used;
async function refresh(){if(db&&!volatile)catalog=(await op('getAll')).sort(latestFirst)}
async function save(row){
  if(!volatile){
    try{await op('put',row)}
    catch{volatile=true}
  }
  catalog=[row,...catalog.filter(r=>r.id!==row.id)].sort(latestFirst)
}
const matches=(name)=>catalog.filter(r=>r.key===keyOf(name));
const current=(name)=>catalog.find(r=>r.key===keyOf(name));
function thumbnail(){
  const c=newCanvas(200);
  c.getContext('2d').drawImage(surface,0,0,200,200);
  return c.toDataURL('image/png')
}
function png(){
  return new Promise((ok,fail)=>surface.toBlob(b=>b?ok(b):fail(new Error()),'image/png'))
}
function safeName(name){return (name.replace(/[^\p{L}\p{N} _.-]/gu,'').replace(/^[. ]+|[. ]+$/g,'')||'Custom')+'-Icon.png'}
function shareable(row){
  try{
    const file=new File([row.blob],safeName(row.name),{type:'image/png'});
    if(navigator.canShare?.({files:[file]}))return file
  }catch{}
  return null
}
function download(row){
  const a=document.createElement('a');a.href=URL.createObjectURL(row.blob);
  a.download=safeName(row.name);document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function saveUI(row){
  const file=shareable(row);
  return `<div class="${file?'pair':''}">${file?`<button id="sharePNG" class="primary">${symbol('share')}Save / Share</button>`:''}<button id="downloadPNG" class="${file?'secondary':'primary'}">${symbol('save')}Save PNG</button></div>`
}
function linkSave(row){
  const file=shareable(row);
  on('downloadPNG',()=>download(row));
  if(file)on('sharePNG',async()=>{
    try{await navigator.share({files:[file]})}
    catch(e){if(e.name!=='AbortError')tell('Sharing was unavailable. Tap Save PNG to save a file instead.')}
  });
  if($('resultImage')){
    modalURL=URL.createObjectURL(row.blob);$('resultImage').src=modalURL
  }
}
const saveNote=row=>shareable(row)?'Tap <strong>Save / Share</strong> and choose <strong>Save Image</strong>, or use <strong>Save PNG</strong> for Files.':'Tap <strong>Save PNG</strong> to download the image to Files.';
function artLine(r){
  return `<div class="appLine"><img id="resultImage" alt="Your icon" src="${r.thumb}"><div><strong>${esc(r.name)}</strong><span class="hint">1024 × 1024 PNG</span></div></div>`
}
on('export',async()=>{
  if(!artwork){tell('Choose an image first.');return}
  try{
    paint();
    const row={name:target,thumb:thumbnail(),blob:await png()};
    if(shareable(row)||/iPhone|iPad|Macintosh/.test(navigator.userAgent)){
      modal('Save icon',`${artLine(row)}<p>${saveNote(row)}</p>${saveUI(row)}<p class="hint">On iPhone or iPad, you can also touch and hold the image to save it to Photos.</p>`);
      linkSave(row)
    }else download(row)
  }catch{tell('Couldn’t export. Try again with a smaller image.')}
});
const newId=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
function confirmSwap(row,back=closeModal){
  const previous=current(row.name);
  const before=previous?`<img alt="" src="${previous.thumb}">`:`<span class="badge">${appBadge(row.name)}</span>`;
  modal('Swap icon?',`<div class="comparison"><figure>${before}<figcaption>${previous?'My icons':'App label'}</figcaption></figure>${symbol('swap')}<figure><img src="${row.thumb}" alt=""><figcaption>New icon</figcaption></figure></div>
    <div class="appName">${esc(row.name)}</div>
    <p class="center">${volatile?'Storage is unavailable. Keep this design for this session?':'Use this design in <strong>My icons</strong>?'}${previous?' You can switch back later.':''}</p>
    <p class="hint center">To put it on your Home Screen, finish in Apple Shortcuts. Your installed app stays unchanged.</p>
    <div class="pair"><button class="secondary" id="cancelSwap">No</button><button class="primary" id="yesSwap">Yes, swap</button></div>`);
  on('cancelSwap',back);
  on('yesSwap',async()=>{
    $('yesSwap').disabled=true;
    row.used=Math.max(Date.now(),(catalog[0]?.used||0)+1);
    row.shortcut=previous?.shortcut||'';
    await save(row);
    if($('yesSwap')&&$('modal').open)instructions(row,!!row.shortcut)
  })
}
on('swapBtn',async()=>{
  if(!artwork||busy)return;
  busy=true;$('swapBtn').disabled=true;
  try{
    paint();
    const name=target,thumb=thumbnail(),blob=await png();
    await initStore;
    if(!$('modal').open)confirmSwap({id:newId(),name,key:keyOf(name),blob,thumb})
  }catch{tell('Couldn’t prepare this icon. Try saving the PNG.')}
  finally{busy=false;$('swapBtn').disabled=false}
});
const editLink=s=>'shortcuts://open-shortcut?name='+encodeURIComponent(s);
const runLink=s=>'shortcuts://run-shortcut?name='+encodeURIComponent(s);
function instructions(row,existing=false){
  const name=esc(row.name),shortcut=esc(row.shortcut||'Icon · '+row.name);
  modal('Home Screen setup',`${artLine(row)}
   <p class="${volatile?'error':'hint'}">${volatile?'Session only. Save the PNG now so you don’t lose it.':'Saved in My icons. Finish in Shortcuts to add a Home Screen icon.'}</p>
   ${saveUI(row)}
   ${shareable(row)?'<p class="hint compact">For Photos, tap <strong>Save / Share</strong> and choose <strong>Save Image</strong>.</p>':''}
   <div class="segment"><button id="makeNew" aria-pressed="${!existing}">New shortcut</button><button id="useOld" aria-pressed="${existing}">Existing shortcut</button></div>
   ${existing?`<label class="field">Exact shortcut name<input id="shortcutName" class="dialogInput" maxlength="100" value="${shortcut}"></label>`:''}
   <ol>
    ${existing?'':`<li>Add <strong>Open App</strong>, tap <strong>App</strong> and select <strong>${name}</strong>. Name the shortcut <strong>${shortcut}</strong> to reuse it.</li>`}
    <li>Open <strong>Details ⓘ</strong> and tap <strong>Add to Home Screen</strong>.</li>
    <li>Tap the icon, then <strong>Choose Photo</strong> or <strong>Choose File</strong>. Select the saved image.</li>
    <li>Set the label to <strong>${name}</strong>, tap <strong>Add</strong> and test it before removing any old tile.</li>
   </ol>
   ${existing?`<a class="button primary" id="goShortcut" href="${editLink(row.shortcut||'Icon · '+row.name)}">Open shortcut editor</a>
   <button id="remember" class="secondary">Enable launch from My icons</button>
   <p class="hint">Only link a shortcut you know opens ${name}.</p>`:`<a class="button primary" href="shortcuts://create-shortcut">Create in Shortcuts</a>`}
   <details><summary>Shortcut didn’t open?</summary><p>Open Shortcuts on your iPhone or iPad and ${existing?'find the shortcut by its exact name.':'tap +.'} Return here from My icons at any time.</p></details>`);
  linkSave(row);
  if(!existing)on('useOld',()=>instructions(row,true));
  if(existing){
    on('makeNew',()=>instructions(row,false));
    $('shortcutName').oninput=()=>{$('goShortcut').href=editLink($('shortcutName').value.trim())};
    $('goShortcut').onclick=e=>{if(!$('shortcutName').value.trim()){e.preventDefault();tell('Enter the name shown in Shortcuts.')}}
    on('remember',async()=>{
      const s=$('shortcutName').value.trim();
      if(!s){tell('Enter the name shown in Shortcuts.');return}
      await save({...row,shortcut:s});showGallery()
    })
  }
}
function galleryGrid(rows,manage=true){
  return `<div class="galleryGrid">${rows.map(r=>{
    const tile=`<img alt="" src="${r.thumb}"><span>${esc(r.name)}</span>`;
    if(!manage&&r.shortcut)return `<a href="${runLink(r.shortcut)}" aria-label="Launch ${esc(r.name)} using ${esc(r.shortcut)}">${tile}</a>`;
    return `<button data-row="${r.id}">${tile}</button>`
  }).join('')}</div>`
}
function bindGallery(){
  for(const el of $('content').querySelectorAll('[data-row]'))el.onclick=()=>detail(el.dataset.row)
}
function showGallery(manage=false){
  const keys=new Set();
  const rows=catalog.filter(r=>{if(keys.has(r.key))return false;keys.add(r.key);return true});
  const linked=rows.some(r=>r.shortcut);
  const note=linked&&!manage?'Tap a linked icon to launch it. Tap Manage to change it.':'Designs stay in this browser. Clearing site data removes them.';
  modal('My icons',`${linked?`<div class="segment"><button id="launchMode" aria-pressed="${!manage}">Launch</button><button id="manageMode" aria-pressed="${manage}">Manage</button></div>`:''}
    <p class="hint">${volatile?'Storage unavailable. New icons last only for this session.':note}</p>
    ${rows.length?galleryGrid(rows,manage):`<p>Your first design will appear here once you confirm a swap.</p>`}
    <button class="secondary" id="resume">${rows.length?'Back to editor':'Make an icon'}</button>`);
  if(linked){on('manageMode',()=>showGallery(true));on('launchMode',()=>showGallery(false))}
  bindGallery();on('resume',closeModal)
}
on('gallery',async()=>{await initStore;try{await refresh()}catch{volatile=true}showGallery()});
function detail(id){
  const r=catalog.find(r=>r.id===id);if(!r){showGallery();return}
  const rows=matches(r.name),live=rows[0].id===id;
  modal(live?'Saved icon':'Previous design',`${artLine(r)}
    ${volatile?'<p class="error">Storage unavailable. Export to keep a copy.</p>':''}
    ${live?`${r.shortcut?`<a class="button primary" href="${runLink(r.shortcut)}">Run “${esc(r.shortcut)}”</a>`:''}
    <button id="setUp" class="${r.shortcut?'secondary':'primary'}">Home Screen setup</button>`:`<button class="primary" id="restore">Swap back</button>`}
    ${saveUI(r)}
    <div class="pair"><button id="editSaved" class="secondary">Edit design</button><button id="deleteSaved" class="secondary">${symbol('trash')}Delete</button></div>
    ${live&&r.shortcut?'<button class="sub" id="unlink">Unlink shortcut</button>':''}
    ${live&&rows.length>1?`<h3 class="history">Previous designs</h3>${galleryGrid(rows.slice(1))}`:''}
    <button class="sub" id="backGallery">${symbol('grid')}My icons</button>`);
  linkSave(r);bindGallery();
  if(live){
    on('setUp',()=>instructions(r,!!r.shortcut));
    if(r.shortcut)on('unlink',async()=>{await save({...r,shortcut:''});detail(id)})
  }else on('restore',()=>confirmSwap({...r},()=>detail(id)));
  on('backGallery',()=>showGallery(true));
  on('editSaved',()=>{selectApp(r.name);closeModal();loadSource(r.blob,true)});
  on('deleteSaved',()=>{
    modal('Delete this design?',`${artLine(r)}<p>This removes the saved image from My icons. Your apps, Shortcuts and Home Screen stay unchanged.</p><div class="pair"><button class="secondary" id="keep">Keep</button><button class="danger" id="remove">Delete</button></div>`);
    on('keep',()=>detail(id));
    on('remove',async()=>{
      try{
        if(db)await op('delete',id);
        catalog=catalog.filter(i=>i.id!==id);
        if(live&&rows[1])await save({...rows[1],shortcut:r.shortcut||''});
        showGallery(true)
      }catch{tell('Couldn’t delete this image. Reopen the app and try again.')}
    })
  })
}
on('help',modalHelp);
function modalHelp(){
  modal('How it works',`<p>Make a custom launcher for your Home Screen. iOS keeps the installed app’s original icon.</p>
    <ol><li>Pick a penguin, choose a screenshot in <strong>Photos</strong>, paste an image, take a photo or tap <strong>Sketch</strong>. You can also drop a file on the preview.</li>
    <li>Drag to crop and pinch to zoom. Use the fit button for a tall screenshot or the phone button for a small preview. Tap <strong>Styles</strong> to change colours.</li>
    <li>Choose an app or type its name. Tap <strong>Swap icon</strong> and confirm to keep the design in <strong>My icons</strong>.</li>
    <li>Save the PNG and follow the Apple Shortcuts steps. For future swaps, reuse the shortcut and add the new tile. Test it, then remove the old tile from the Home Screen.</li></ol>
    <details><summary>Where are my photos?</summary><p class="hint">Editing happens here on your device. Only confirmed designs are stored in this browser. Export a PNG before clearing website data or moving devices. A Home Screen copy of this tool may use separate storage from Safari.</p></details>
    <details><summary>Keep Icon Swap on my Home Screen</summary><p class="hint">Open this page in Safari, tap Share, then Add to Home Screen. Start there before saving designs so they stay together.</p></details>
    <button id="example" class="secondary">Load the DJ penguin</button>
    <a href="https://support.apple.com/en-gb/guide/shortcuts/apd735880972/9.0/ios/26" rel="noopener noreferrer" target="_blank">Apple’s Home Screen guide</a>`);
  on('example',()=>{closeModal();loadSource(starter)})
}
selectApp(target);
loadSource(starter);
if('serviceWorker' in navigator&&window.isSecureContext){
  window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{}))
}

