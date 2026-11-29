'use strict';
const $=id=>document.getElementById(id), deck=$('deck'), preview=$('preview');
const nodes=(parent,tag,value,css)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(css)n.className=css;parent.append(n);return n};
const option=(select,value,label)=>{const o=nodes(select,'option',label);o.value=value;return o};
function stored(k,d){try{return localStorage.getItem('jjfm.'+k)||d}catch{return d}}
function remember(k,v){try{localStorage.setItem('jjfm.'+k,v)}catch{}}
let takes=[],tracks=[],db,previewURL='',mediaURL='',recorder=null,gettingMic=false,recTimer,locked=false;
let currentTab='air',variation=0,session=[],index=-1,epoch=0,phase='stopped',utterance=null,lastBreak='';
const idb=new Promise((resolve,reject)=>{
  const req=indexedDB.open('juice-j-fm',1);
  req.onupgradeneeded=()=>{for(const name of ['takes','tracks'])req.result.createObjectStore(name,{keyPath:'id'})};
  req.onsuccess=()=>{db=req.result;resolve()};req.onerror=()=>reject(req.error);
});
async function access(name,method,arg){await idb;return new Promise((resolve,reject)=>{
  const tx=db.transaction(name,method==='getAll'?'readonly':'readwrite');
  const req=arg===undefined?tx.objectStore(name)[method]():tx.objectStore(name)[method](arg);
  tx.oncomplete=()=>resolve(req.result);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Storage unavailable'));
})}
function tab(name){
  if(locked&&name!=='booth')return;
  if(name!=='booth')preview.pause();
  currentTab=name;for(const section of ['air','booth','local'])$(section).hidden=section!==name;
  document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===name)));
  if(location.hash!=='#'+name)history.replaceState(null,'','#'+name);
  window.scrollTo(0,0);
}
function booth(slot){if(locked)return;stopRadio();tab('booth');$('slot').value=slot;variation=0;drawCue()}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)}
const boothEdition = JuiceEditions.mount({
  base:window.edition,storedDrops:drops,demoTracks:demos,booth,tab,download,
  updateCue(){ variation=0;drawCue() }
});
function cueID(){return [$('slot').value,$('tone').value,variation].join('.')}
function recMessage(s,busy=false){$('recState').textContent=s;$('recState').classList.toggle('busy',busy)}
const masterJobs = new WeakMap();
const MASTER_VERSION = 'fm-2';
let previewVersion = 0, lastCue = '', exportBed = null, currentOutput = null;
let aacURL = '', encoderAbort = null;
function cacheMaster(take, blob) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('takes','readwrite');
    const store = tx.objectStore('takes'), req = store.get(take.id);
    req.onsuccess = () => {
      const saved = req.result;
      if (saved && saved.revision === take.revision) {
        store.put({...saved, fmBlob:blob, fmVersion:MASTER_VERSION});
      }
    };
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error || Error('Device storage unavailable'));
  });
}
function ensureFMMaster(take) {
  if (take.fmVersion === MASTER_VERSION && take.fmBlob) return Promise.resolve(take.fmBlob);
  const pending = masterJobs.get(take);
  if (pending) return pending;
  const job = JuiceMaster.master(take.blob).then(async blob => {
    // An interrupted save always leaves the original recording recoverable.
    take.fmBlob = blob;
    take.fmVersion = MASTER_VERSION;
    try { await cacheMaster(take,blob); } catch { /* Use the in-memory render until the next session. */ }
    return blob;
  }).finally(() => masterJobs.delete(take));
  masterJobs.set(take,job);
  return job;
}
function cancelExport() {
  encoderAbort?.abort(); encoderAbort = null;
  if (aacURL) URL.revokeObjectURL(aacURL);
  aacURL=''; $('saveAAC').hidden=true; $('saveAAC').removeAttribute('href');
  $('encodeState').textContent='';
}
function presentOutput(blob, name) {
  currentOutput={blob,name};
  previewURL=URL.createObjectURL(blob);
  preview.src=previewURL; $('saveTake').href=previewURL;
  $('saveTake').download=name;
  $('saveTake').textContent=$('monitor').value==='original'?'Save original recording':'Save FM WAV';
  $('saveTake').hidden=false;
  $('makeAAC').disabled=!JuiceAAC.mime();
  if (!JuiceAAC.mime()) $('encodeState').textContent='Save the audio file here. Safari or the Mac kit can export M4A.';
}
async function drawCue(){
  const version=++previewVersion;
  preview.pause();preview.removeAttribute('src');preview.load();
  if(previewURL){URL.revokeObjectURL(previewURL);previewURL=''}
  cancelExport();
  currentOutput=null; $('saveTake').hidden=true; $('saveTake').removeAttribute('href'); $('makeAAC').disabled=true;
  const slot=$('slot').value,tone=$('tone').value,id=cueID();
  if(id!==lastCue){exportBed=null; $('bedFile').value=''; lastCue=id;}
  const side=$('boothBedSide').value, original=$('monitor').value==='original';
  $('bedInfo').textContent=exportBed?'Export bed · '+exportBed.name:'Export bed · voice only';
  $('clearBed').hidden=!exportBed;
  $('bedFile').disabled=side==='off'||original;
  if(exportBed && (side==='off'||original)) $('bedInfo').textContent='Bed muted · '+exportBed.name;
  $('cueMeta').textContent=drops[slot].cue;$('script').textContent=drops[slot][tone][variation];
  const take=takes.find(t=>t.id===id);$('takePanel').hidden=!take||locked;
  $('record').textContent=take?'Record a new take':'Record this line';
  if(!take){recMessage('Record or import a take. Your audio stays on this device.');return}
  const prefix='JUICE-J-FM-'+slot+'-'+tone+'-'+(variation+1);
  if(original){presentOutput(take.blob,prefix+'-original.'+take.ext);recMessage('Original recording.');return}
  recMessage('Preparing your FM master…');
  try{
    const master=await ensureFMMaster(take);
    if(version!==previewVersion)return;
    let output=master;
    if(exportBed&&side!=='off'){
      recMessage('Mixing a soft '+(side==='next'?'intro':'tail')+' underneath your voice…');
      output=await JuiceMaster.withBed(master,exportBed,side);
    }
    if(version!==previewVersion)return;
    presentOutput(output,prefix+(output===master?'-FM.wav':'-FM-with-bed.wav'));
    recMessage(output===master?'FM master ready. Your original recording is saved.':'FM master and music bed ready. Your original recording is saved.');
  }catch(err){
    if(version===previewVersion)recMessage('Could not prepare this mix. '+err.message+' Choose Original recording to play your take.');
  }
}
function bedSideChanged(value){
  const side=['next','previous','off'].includes(value)?value:'next';
  $('boothBedSide').value=$('bedSide').value=side;remember('bedSide',side);
  if(currentTab==='booth')drawCue();
}
bedSideChanged(stored('bedSide','next'));
$('boothBedSide').onchange=e=>bedSideChanged(e.target.value);
$('bedSide').onchange=e=>bedSideChanged(e.target.value);
$('monitor').onchange=drawCue;
$('bedFile').onchange=e=>{exportBed=e.target.files[0]||null;drawCue()};
$('clearBed').onclick=()=>{exportBed=null;$('bedFile').value='';drawCue()};
$('makeAAC').onclick=async()=>{
  if(!currentOutput||encoderAbort)return;
  const output=currentOutput, version=previewVersion, controller=new AbortController();
  encoderAbort=controller;$('makeAAC').disabled=true;
  try {
    const blob=await JuiceAAC.encode(output.blob,(done,total)=>{
      if(version===previewVersion)$('encodeState').textContent='Preparing M4A · '+Math.floor(done)+' / '+Math.ceil(total)+' seconds';
    },controller.signal);
    if(version!==previewVersion)return;
    aacURL=URL.createObjectURL(blob);
    $('saveAAC').href=aacURL;$('saveAAC').download=output.name.replace(/\.[^.]+$/,'.m4a');
    $('saveAAC').hidden=false;$('encodeState').textContent='M4A ready to save.';
  } catch(err){if(version===previewVersion && err.name!=='AbortError')$('encodeState').textContent=err.message;}
  finally{if(encoderAbort===controller){encoderAbort=null;$('makeAAC').disabled=!!aacURL;}}
};
function setTone(t){$('tone').value=$('radioTone').value=t;remember('tone',t);variation=0;drawCue();radioHint()}
$('tone').onchange=() =>setTone($('tone').value);$('radioTone').onchange=()=>setTone($('radioTone').value);
$('slot').onchange=()=>{variation=0;drawCue()};$('alt').onclick=()=>{variation=(variation+1)%drops[$('slot').value][$('tone').value].length;drawCue()};
function lock(yes){locked=yes;for(const id of ['slot','tone','alt','voiceFile','discard','audition'])$(id).disabled=yes;
  document.querySelectorAll('[data-tab]').forEach(b=>b.disabled=yes);$('takePanel').hidden=yes||!takes.some(t=>t.id===cueID())}
async function saveTake(blob,file,id){
  if(!blob.size)throw Error('Empty recording');
  const slot=id.split('.')[0];
  const take={id,blob,revision:crypto.randomUUID(),recordedAt:Date.now(),cueLabel:drops[slot]?.title,ext:extension(blob.type,file)};await access('takes','put',take);
  takes=takes.filter(t=>t.id!==id).concat(take);drawCue();radioHint();
}
$('voiceFile').onchange=async e=>{const file=e.target.files[0],id=cueID();if(!file)return;lock(true);
  try{if(file.size>60*1024*1024)throw Error('Choose a clip under 60 MB');await saveTake(file,file.name,id)}
  catch(err){recMessage('Import failed. '+err.message)}finally{lock(false);e.target.value=''}};
$('discard').onclick=async()=>{if(!confirm('Remove this recorded take from this browser?'))return;const id=cueID();
  try{await access('takes','delete',id);takes=takes.filter(t=>t.id!==id);drawCue();radioHint()}catch{recMessage('Could not remove this take.')}};
$('record').onclick=async()=>{
  if(recorder?.state==='recording'){recorder.stop();return}
  if(gettingMic||locked)return;stopRadio();preview.pause();gettingMic=true;lock(true);$('record').disabled=true;
  let stream;const id=cueID();recMessage('Waiting for microphone…',true);
  try{
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('Open in Safari or import a Voice Memos file.');
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:false}});
    const mime=['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm'].find(t=>MediaRecorder.isTypeSupported(t));
    const r=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);recorder=r;const parts=[];
    r.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
    r.onerror=()=>{recMessage('Microphone interrupted. Try another take.');if(r.state==='recording')r.stop()};
    r.onstop=async()=>{
      clearInterval(recTimer);stream.getTracks().forEach(t=>t.stop());$('record').disabled=true;
      try{await saveTake(new Blob(parts,{type:r.mimeType||parts[0]?.type}),null,id)}
      catch{recMessage('Could not save the take. Check browser storage and try again.')}
      finally{recorder=null;lock(false);$('record').disabled=false;$('record').textContent='Record a new take'}
    };
    r.start();const began=Date.now();recMessage('Recording · 0s',true);$('record').disabled=false;$('record').textContent='Stop and save';
    recTimer=setInterval(()=>{const s=Math.floor((Date.now()-began)/1000);recMessage('Recording · '+s+'s',true);if(s>=60&&r.state==='recording')r.stop()},250);
  }catch(err){stream?.getTracks().forEach(t=>t.stop());recorder=null;lock(false);$('record').disabled=false;
    recMessage(err.name==='NotAllowedError'?'Microphone access is off. Allow it in Safari settings, or import a Voice Memos take.':err.message)}
  finally{gettingMic=false}
};
function recordOptions(){return takes.filter(x=>x.id.startsWith('free.'+$('radioTone').value+'.'))}
function radioHint(){const msg=$('voice').value==='mine'&&!recordOptions().length?
  'Record a reusable '+($('radioTone').value==='dry'?'Bone dry':'Full regional FM')+' drop to hear yourself. Until then, the radio plays music.':
  $('voice').value==='mine'?'Your saved drops rotate before the wildcard.':'';
  $('radioHint').textContent=msg}
function voices(){const sel=$('voice'),prev=sel.value||stored('voice','mine');for(const o of [...sel.options].slice(2))o.remove();
  let all=window.speechSynthesis?.getVoices()||[];
  if(window.speechSynthesis)option(sel,'system','Device voice · automatic');
  all.forEach(v=>option(sel,'v:'+v.voiceURI,v.name+' · '+v.lang));
  const want=sel.dataset.initialised?prev:stored('voice','mine');sel.value=[...sel.options].some(o=>o.value===want)?want:'mine';
  if(all.length)sel.dataset.initialised='1';radioHint();
}
voices();if(window.speechSynthesis)speechSynthesis.addEventListener('voiceschanged',voices);
$('voice').onchange=()=>{remember('voice',$('voice').value);radioHint()};
function setDisplay(kind, name, subtitle) {
  $('kind').textContent = kind;
  $('now').textContent = name;
  $('sub').textContent = subtitle;
  $('meter').value = 0;
}
function buttons() {
  const active = phase !== 'stopped';
  $('start').textContent = active ? (phase === 'paused' ? 'Resume' : 'Pause') : 'Start radio';
  $('end').disabled = $('next').disabled = !active;
}

// Keep the music on one streaming element. An introduction can rise to full level
// on that same element without loading, decoding or replaying the song.
const announcer = document.createElement('audio');
announcer.preload = 'auto';
announcer.setAttribute('playsinline', '');
let mixContext, musicGain, voiceURL = '', musicEntry, preparedBreak;
let activeBed = 'off', pausedFrom = '', presenterStarted = false;
const quietLevel = 0.105;
const silentWav = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA';

function enableMixer() {
  // Both the context and the second media element are unlocked by the button tap.
  const AudioGraph = window.AudioContext || window.webkitAudioContext;
  if (!mixContext && AudioGraph) {
    try {
      mixContext = new AudioGraph();
      const gain = mixContext.createGain();
      gain.connect(mixContext.destination);
      mixContext.createMediaElementSource(deck).connect(gain);
      musicGain = gain;
      try {
        mixContext.createMediaElementSource(announcer).connect(mixContext.destination);
      } catch { /* The voice element can also play through its own output. */ }
    } catch { /* A browser without this graph plays voice breaks by themselves. */ }
  }
  if (mixContext && mixContext.state !== 'running') {
    mixContext.resume().catch(() => {
      if (phase !== 'stopped' && musicGain) reportPlaybackError(epoch, 'Audio is suspended. Tap Resume to enable it.');
    });
  }
  if (!announcer.src) {
    announcer.src = silentWav;
    announcer.play().then(() => {
      if (announcer.src === silentWav) announcer.pause();
    }).catch(() => {});
  }
}
function level(value, seconds = 0) {
  if (!musicGain) return;
  const param = musicGain.gain, now = mixContext.currentTime;
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
  else {
    const held = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(held, now);
  }
  if (seconds) param.linearRampToValueAtTime(value, now + seconds);
  else param.setValueAtTime(value, now);
}
function clearPresenter() {
  announcer.onended = announcer.onerror = announcer.ontimeupdate = null;
  announcer.pause();
  if (voiceURL) {
    announcer.removeAttribute('src');
    announcer.load();
    URL.revokeObjectURL(voiceURL);
    voiceURL = '';
  }
  if (utterance) {
    utterance.onend = utterance.onerror = null;
    utterance = null;
    window.speechSynthesis?.cancel();
  }
  presenterStarted = false;
}
function releaseMedia() {
  deck.onended = deck.onerror = deck.onloadedmetadata = null;
  deck.pause();
  deck.removeAttribute('src');
  deck.load();
  if (mediaURL) URL.revokeObjectURL(mediaURL);
  mediaURL = '';
  musicEntry = null;
}
function loadMusic(item) {
  if (musicEntry === item && !deck.ended && !deck.error) return true;
  releaseMedia();
  if (item.blob instanceof Blob) deck.src = mediaURL = URL.createObjectURL(item.blob);
  else if (demos.some(demo => demo.src === item.src)) deck.src = item.src;
  else return false;
  musicEntry = item;
  return true;
}
function stopRadio() {
  ++epoch;
  clearPresenter();
  releaseMedia();
  level(1);
  preparedBreak = null;
  session = [];
  index = -1;
  phase = 'stopped';
  activeBed = 'off';
  buttons();
  setDisplay('STANDBY', 'Ready to play', 'Keep the page open for continuous play.');
}
function reportPlaybackError(token, text) {
  if (token !== epoch || phase === 'paused') return;
  pausedFrom = phase;
  phase = 'paused';
  deck.pause();
  announcer.pause();
  if (utterance && presenterStarted) window.speechSynthesis.pause();
  $('sub').textContent = text;
  buttons();
}
function advanceRadio(token) {
  if (token !== epoch || phase === 'stopped') return;
  index++;
  playItem();
}
function chosenBed() {
  const choice = $('bedSide')?.value || 'next';
  return musicGain && ['previous', 'next'].includes(choice) ? choice : 'off';
}
async function wavDuration(blob) {
  const data = await blob.slice(0, 44).arrayBuffer();
  if (data.byteLength < 44) return 0;
  const view = new DataView(data);
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(36) !== 0x64617461) return 0;
  return view.getUint32(40, true) / (view.getUint32(28, true) || 1);
}
function prepBreak(entry, nextEntry) {
  const mode = entry.take ? 'mine' : $('voice').value;
  const tone = $('radioTone').value;
  if (preparedBreak?.entry === entry && preparedBreak.mode === mode && preparedBreak.tone === tone) {
    return preparedBreak;
  }
  const plan = {entry, mode, tone, seconds: 6, ready: false};
  preparedBreak = plan;
  if (mode === 'mine') {
    const options = entry.take ? [entry.take] : recordOptions();
    plan.take = shuffled(options.filter(t => options.length === 1 || t.id !== lastBreak))[0];
  } else if (mode !== 'silent' && window.speechSynthesis) {
    const lines = drops.free[tone];
    plan.line = shuffled(lines.filter(line => line !== lastBreak))[0];
    plan.phrase = plan.line + ' Up next is ' + nextEntry.name + '.';
    plan.seconds = Math.max(2, plan.phrase.split(/\s+/).length / 2.7);
  }
  plan.pending = (async () => {
    if (plan.take) {
      try { plan.blob = await ensureFMMaster(plan.take); }
      catch { plan.blob = plan.take.blob; plan.original = true; }
      try { plan.seconds = (await wavDuration(plan.blob)) || plan.seconds; }
      catch { /* Other playable containers use the estimated length. */ }
    }
    plan.ready = true;
  })();
  return plan;
}
function updateMusicProgress() {
  if (phase !== 'audio') return;
  $('meter').value = deck.duration > 0 ? Math.min(1, deck.currentTime / deck.duration) : 0;
  const next = session[index + 1], following = session[index + 2];
  if (!Number.isFinite(deck.duration) || deck.currentTime < 1 || next?.type !== 'break' ||
      !following || chosenBed() !== 'previous') return;
  const plan = prepBreak(next, following);
  if (plan.ready && (plan.take || plan.phrase) && deck.duration - deck.currentTime <= plan.seconds + 0.16) {
    advanceRadio(epoch);
  }
}
function beginMusic(entry, token) {
  const continuingIntro = musicEntry === entry && !deck.ended && !deck.error;
  activeBed = 'off';
  phase = 'audio';
  buttons();
  if (!loadMusic(entry)) {
    reportPlaybackError(token, 'No local audio is available. Skip this track.');
    return;
  }
  level(1, continuingIntro ? 0.55 : 0);
  setDisplay(entry.kind === 'wild' ? 'WILDCARD' : 'FAVOURITE', entry.name,
    entry.sample || $('source').value === 'demo' ? 'Original demo cut' : 'From your files');
  deck.onended = () => advanceRadio(token);
  deck.onerror = () => reportPlaybackError(token, 'This track could not play. Tap Resume or Skip.');
  deck.onloadedmetadata = () => {
    if (token !== epoch || !entry.sample || index !== 0) return;
    const lead = chosenBed() === 'previous' ? 10 : 4;
    deck.currentTime = Math.max(0, deck.duration - lead);
  };
  const next = session[index + 1], following = session[index + 2];
  if (next?.type === 'break' && following) prepBreak(next, following);
  deck.play().catch(() => reportPlaybackError(token, 'Tap Resume to start the music, or Skip this track.'));
}
function startVoice(token) {
  if (token !== epoch || phase === 'paused') return;
  if (activeBed !== 'off' && !deck.ended) {
    deck.play().catch(() => {
      if (token === epoch && phase !== 'paused') {
        activeBed = 'off';
        $('sub').textContent = 'The music bed could not play. Continuing with voice.';
      }
    });
  }
  if (utterance) {
    if (presenterStarted) window.speechSynthesis.resume();
    else { presenterStarted = true; window.speechSynthesis.speak(utterance); }
  } else {
    announcer.play().catch(() => reportPlaybackError(token, 'Tap Resume to hear the break, or Skip.'));
  }
}
async function beginBreak(entry, token) {
  const up = session[index + 1], previous = session[index - 1];
  if (!up) { advanceRadio(token); return; }
  const plan = prepBreak(entry, up);
  entry.sharedBreak = {take: plan.take || null, side: chosenBed()};
  if (!plan.take && !plan.phrase) { advanceRadio(token); return; }
  const side = chosenBed();
  if (side !== 'previous') deck.pause();
  else if (musicEntry === previous) level(quietLevel, 0.1);
  phase = 'preparing';
  buttons();
  setDisplay('MIC BREAK', 'Juice J', 'Getting your mic break ready…');
  await plan.pending;
  if (token !== epoch) return;
  activeBed = side;
  if (side === 'next') {
    level(0);
    if (loadMusic(up)) level(quietLevel, 0.18);
    else activeBed = 'off';
  } else if (side === 'previous') {
    if (!previous || musicEntry !== previous || !Number.isFinite(deck.duration)) activeBed = 'off';
    else {
      // A manual skip or a late master can arrive outside the natural overlap.
      const remaining = deck.duration - deck.currentTime;
      if (deck.ended || remaining < 0.15 || remaining > plan.seconds + 1) {
        deck.currentTime = Math.max(0, deck.duration - plan.seconds);
      }
      level(quietLevel, 0.1);
    }
  }
  entry.sharedBreak.side = activeBed;
  if (activeBed === 'off') deck.pause();
  deck.onended = null; // A short bed can finish before its voice link.
  deck.onerror = () => {
    if (token !== epoch) return;
    activeBed = 'off';
    $('sub').textContent = 'The music bed could not play. Continuing with voice.';
  };
  if (plan.take) {
    lastBreak = plan.take.id;
    announcer.src = voiceURL = URL.createObjectURL(plan.blob);
    announcer.onended = () => advanceRadio(token);
    announcer.onerror = () => reportPlaybackError(token, 'This voice take could not play. Try Skip.');
    announcer.ontimeupdate = () => {
      if (token === epoch && announcer.duration > 0) $('meter').value = announcer.currentTime / announcer.duration;
    };
  } else {
    lastBreak = plan.line;
    utterance = new SpeechSynthesisUtterance(plan.phrase);
    utterance.voice = window.speechSynthesis.getVoices().find(v => 'v:' + v.voiceURI === plan.mode) || null;
    utterance.lang = utterance.voice?.lang || 'en-AU';
    utterance.onend = () => advanceRadio(token);
    utterance.onerror = () => advanceRadio(token);
  }
  const location = activeBed === 'previous' ? 'Over the outgoing track' :
    activeBed === 'next' ? 'Over the incoming track' : 'Voice only';
  setDisplay('MIC BREAK', 'Juice J', (plan.original ? 'Original take · ' : '') + location + ' · Up next · ' + up.name);
  const target = plan.take ? 'voice' : 'speech';
  if (phase === 'paused') pausedFrom = target;
  else { phase = target; startVoice(token); }
  buttons();
}
function playItem() {
  const token = ++epoch;
  clearPresenter();
  deck.onended = deck.onerror = deck.onloadedmetadata = null;
  if (index >= session.length) {
    stopRadio();
    setDisplay('END OF SET', 'That’s a wrap.', 'Start radio again for another draw.');
    return;
  }
  const entry = session[index];
  if (entry.type === 'break') beginBreak(entry, token).catch(() => {
    reportPlaybackError(token, 'The break could not load. Tap Skip to continue.');
  });
  else beginMusic(entry, token);
}
$('audition').onclick = () => {
  const take = takes.find(t => t.id === cueID());
  if (!take) return;
  preview.pause();
  stopRadio();
  enableMixer();
  tab('local');
  session = [{...demos[0], sample:true}, {type:'break', take}, {...demos[3], sample:true}];
  index = 0;
  playItem();
};
$('start').onclick = () => {
  if (phase === 'stopped') {
    preview.pause();
    session = buildSet($('source').value === 'demo' ? demos : tracks);
    if (!session.length) { setDisplay('EMPTY CRATES', 'Add your first track', 'Use Add favourites or Add wildcards below.'); return; }
    enableMixer();
    index = 0;
    playItem();
    return;
  }
  if (phase === 'paused') {
    enableMixer();
    phase = pausedFrom;
    const token = epoch;
    if (phase === 'audio') deck.play().catch(() => reportPlaybackError(token, 'This track could not play. Try Skip.'));
    if (phase === 'voice' || phase === 'speech') startVoice(token);
  } else {
    pausedFrom = phase;
    phase = 'paused';
    announcer.pause();
    deck.pause();
    if (utterance && presenterStarted) window.speechSynthesis.pause();
  }
  buttons();
};
$('next').onclick = () => advanceRadio(epoch);
$('end').onclick = stopRadio;
$('source').onchange = () => { stopRadio(); remember('source', $('source').value); };
deck.ontimeupdate = updateMusicProgress;
preview.onplay = () => { if (phase !== 'stopped') stopRadio(); };
async function importTracks(files,kind){
  if(!files.length)return;let n=0,duplicates=0;
  $('importFav').disabled=$('importWild').disabled=true;
  try{for(const f of files){
    const id=JSON.stringify([f.name,f.size,f.lastModified]);if(tracks.some(x=>x.id===id)){duplicates++;continue}
    const entry={id,name:f.name.replace(/\.[^.]+$/,''),blob:f,kind};
    await access('tracks','put',entry);tracks.push(entry);n++;
  }$('importState').textContent=n+' added · '+duplicates+' already in crates.';
  }catch{$('importState').textContent=n+' added. Storage or file access failed on the next file.'}
  finally{$('importFav').disabled=$('importWild').disabled=false;drawCrates();if(n){$('source').value='mine';$('source').onchange()}}
}
for(const [id,k] of [['importFav','fav'],['importWild','wild']])$(id).onchange=e=>{const fs=[...e.target.files];e.target.value='';importTracks(fs,k)};
function drawCrates(){
  const area=$('crates');area.replaceChildren();for(const [kind,label] of [['fav','Favourites'],['wild','Wildcards']]){
    const group=tracks.filter(t=>t.kind===kind);nodes(area,'h3',label+' · '+group.length,'crateTitle');
    for(const t of group){const row=nodes(area,'div',null,'crateRow');nodes(row,'span',t.name);const actions=nodes(row,'div');
      if(kind==='wild')nodes(actions,'button','Keep').onclick=async()=>{try{const change={...t,kind:'fav'};await access('tracks','put',change);tracks=tracks.map(x=>x.id===t.id?change:x);drawCrates()}catch{$('importState').textContent='Could not save this change.'}};
      nodes(actions,'button','Remove').onclick=async()=>{if(!confirm('Remove '+t.name+' from this browser’s crate?'))return;try{await access('tracks','delete',t.id);tracks=tracks.filter(x=>x.id!==t.id);drawCrates()}catch{$('importState').textContent='Could not remove this file.'}}
    }
  }
}
$('source').value=stored('source','demo');setTone(stored('tone','dry'));drawCrates();
tab(['air','booth','local'].includes(location.hash.slice(1))?location.hash.slice(1):'air');
const boothReady = Promise.all([access('takes','getAll'),access('tracks','getAll')]).then(([a,b])=>{takes=a;tracks=b;drawCue();drawCrates();radioHint()}).catch(()=>{
  recMessage('Device storage is unavailable. Open in Safari to save takes.');$('importState').textContent='Storage unavailable. Demo playback is still available.'});
