import {parseVideo, videoURLs} from './links.mjs?v=12';
const el = id => document.getElementById(id);
const url = el('url'), clip = el('clip'), guide = el('guide');
const yt = 'https://www.youtube.com', channel = 'juice-float-v2', legacy = 'juice-float-v1';
let useAlternate = new URLSearchParams(location.search).get('player') === 'alternate';
let legacyHere = false, recovery = 0, lastPhase = '';
const tapPlay = 'Tap Play inside the YouTube video.';
const retry = 'Still spinning? Try the alternate player or open YouTube directly.';
let current = null, frame = null, connected = false, filterOn = false, wanted = true;
let waiting = 0, pipWait = 0, ticket = 0, installed = false;
try { wanted = localStorage.getItem('float-filter') !== 'off'; } catch {}
function show(id, value) {
  el(id).textContent = value;
  el(id).hidden = !value;
}
function status(message = '') { show('status', message); }
function phase(value) {
  if (value === lastPhase) return;
  lastPhase = value;
  clearTimeout(recovery);
  if (value === 'waiting') {
    status('Waiting for YouTube…');
    const owner = frame;
    recovery = setTimeout(() => {
      if (frame === owner && lastPhase === 'waiting') status(retry);
    },8000);
  } else if (value === 'stalled' || value === 'error') status(retry);
  else if (value === 'playing' || value === 'ended' || value === 'paused') status();
}
function error(message = '') {
  show('validation',message);
  url.setAttribute('aria-invalid', String(!!message));
}
function updateField() {
  el('clear').hidden = !url.value;
  el('paste').hidden = !!url.value;
  error();
}
function updateHelper() {
  const mark = document.documentElement.dataset;
  installed = mark.floatPlayback === channel;
  const old = !connected && !installed && (legacyHere || mark.floatHelper === legacy);
  const clean = useAlternate && (current || document.body.dataset.mode === 'idle');
  const ready = installed && !current;
  const label = clean ? 'Off' : connected ? (filterOn ? 'On' : 'Off') :
    old ? 'Update' : ready ? 'Installed' : installed ? 'Check' : 'Set up';
  const btn = el('filter');
  btn.disabled = !!clean;
  btn.dataset.ready = String(ready);
  if (connected && !clean) {
    btn.dataset.on = String(filterOn);
    btn.setAttribute('aria-pressed',String(filterOn));
  } else {
    delete btn.dataset.on;
    btn.removeAttribute('aria-pressed');
  }
  el('filterState').textContent = label;
  btn.setAttribute('aria-label', connected ? 'Ad filter' : 'Ad filter · '+label);
  el('shieldState').setAttribute('d', connected && filterOn ? 'm8.2 12 2.6 2.6 5-5.4' : 'M9 12h6');
  el('connection').classList.toggle('good', !!(connected || ready));
  el('connection').textContent = clean ? 'Alternate player. The helper stays off here.' :
    connected ? 'Helper 1.2 connected. Ad filter '+(filterOn?'on.':'off.') :
    old ? 'Version 1.1 detected. Float has disabled the old filter. Install 1.2 to use ad filtering.' :
    ready ? 'Helper 1.2 installed. Load a video in the standard player to check the connection.' :
    installed ? 'Check that Userscripts can run on www.youtube.com, then reload the video.' :
    'No helper detected. Inline viewing and the test clip are available.';
}
function openGuide(section) {
  updateHelper();
  if (!guide.open) guide.showModal();
  guide.scrollTop = section ? Math.max(0, el(section).offsetTop - 78) : 0;
}
el('setup').onclick = () => openGuide();
el('dismiss').onclick = el('done').onclick = () => guide.close();
guide.addEventListener('click', e => { if (e.target === guide) guide.close(); });
new MutationObserver(updateHelper).observe(document.documentElement,{attributes:true,attributeFilter:['data-float-helper','data-float-playback']});
window.addEventListener('pageshow',updateHelper);
function setPip(active) {
  el('picture').classList.toggle('active',active);
  el('pipText').textContent = active ? 'Return inline' : current && useAlternate ? 'PiP help' : 'Picture in Picture';
  el('picture').setAttribute('aria-pressed',String(active));
}
function localPip() {
  return document.pictureInPictureElement === clip || clip.webkitPresentationMode === 'picture-in-picture';
}
function syncPip() {
  if (!clip.hidden) { setPip(localPip()); status(); }
}
for (const event of ['enterpictureinpicture','leavepictureinpicture','webkitpresentationmodechanged']) clip.addEventListener(event,syncPip);
function tell(action, protocol = channel) {
  if (!frame || useAlternate) return;
  frame.contentWindow?.postMessage({channel:protocol, action, enabled:protocol === channel && wanted},yt);
}
function mode(name) {
  document.body.dataset.mode = name;
  el('poster').hidden = name !== 'idle';
  clip.hidden = name !== 'test';
  el('mount').hidden = name !== 'youtube';
  el('tools').hidden = name === 'idle';
  el('playback').hidden = name !== 'youtube' && !(name === 'idle' && useAlternate);
  el('routeLabel').textContent = useAlternate ? 'Alternate · No helper' : 'Standard player';
  el('alternate').textContent = useAlternate ? 'Use standard player' : 'Try alternate player';
  el('external').hidden = el('reload').hidden = name !== 'youtube';
  updateHelper();
}
function reset() {
  ++ticket;
  legacyHere = false;
  lastPhase = '';
  clearTimeout(recovery);
  clearTimeout(waiting);
  clearTimeout(pipWait);
  if (document.pictureInPictureElement === clip) document.exitPictureInPicture?.().catch(()=>{});
  if (clip.webkitPresentationMode === 'picture-in-picture') {
    try { clip.webkitSetPresentationMode('inline'); } catch {}
  }
  clip.pause();
  if (clip.readyState > 0) clip.currentTime = 0;
  if (frame) frame.remove();
  frame = null;
  current = null;
  connected = filterOn = false;
  status();
  error();
  setPip(false);
  mode('idle');
}
function showScreen() {
  if (matchMedia('(orientation:landscape) and (max-height:520px)').matches) el('player').scrollIntoView({block:'start'});
}
function sample() {
  reset();
  const run = ticket;
  mode('test');
  showScreen();
  clip.muted = true;
  clip.play().catch(() => {
    if (run === ticket && !clip.hidden) status('Tap Play in the video to start the test clip.');
  });
}
function loadVideo(video) {
  reset();
  current = video;
  const urls = videoURLs(video, useAlternate);
  el('external').href = urls.watch;
  url.value = urls.watch;
  updateField();
  url.blur();
  mode('youtube');
  setPip(false);
  const fresh = document.createElement('iframe');
  frame = fresh;
  fresh.title = 'YouTube video player';
  fresh.allow = 'encrypted-media; fullscreen; picture-in-picture; web-share';
  fresh.allowFullscreen = true;
  fresh.referrerPolicy = 'strict-origin-when-cross-origin';
  // A neutral name prevents 1.1 from touching the frame before its first message.
  fresh.name = 'float-inline-12';
  fresh.onload = () => { if (frame === fresh) tell('sync'); };
  fresh.src = urls.embed;
  el('mount').replaceChildren(fresh);
  status(useAlternate ? tapPlay+' If it still spins, tap Open YouTube.' : tapPlay);
  waiting = setTimeout(() => {
    if (frame !== fresh || connected || useAlternate || legacyHere) return;
    if (installed) status('Tap Play inside YouTube. If you need the helper, check Userscripts access on www.youtube.com.');
  },5500);
  showScreen();
}
function submit() {
  const video = parseVideo(url.value);
  if (video) loadVideo(video);
  else {
    error(url.value.trim() ? 'Use a YouTube video link, a Short, a live link or an 11-character video ID.' : 'Paste a YouTube link first.');
    url.focus();
  }
}
el('load').onsubmit = e => { e.preventDefault(); submit(); };
url.addEventListener('input',updateField);
el('clear').onclick = () => { url.value = ''; updateField(); url.focus(); };
el('paste').onclick = async () => {
  const run = ticket;
  try {
    const value = await navigator.clipboard.readText();
    if (run !== ticket || url.value) return;
    if (!value) throw new Error();
    url.value = value;
    updateField();
    submit();
  } catch {
    if (run === ticket && !url.value) {
      url.focus();
      error('Touch and hold the link field, choose Paste, then tap Watch.');
    }
  }
};
el('poster').onclick = sample;
el('stop').onclick = () => {
  reset();
  url.value = '';
  el('external').removeAttribute('href');
  updateField();
  el('poster').focus({preventScroll:true});
};
el('alternate').onclick = () => {
  useAlternate = !useAlternate;
  if (current) loadVideo(current);
  else mode('idle');
};
el('reload').onclick = () => { if (current) loadVideo(current); };
el('filter').onclick = () => {
  if (current && useAlternate) return;
  if (!connected) { openGuide('install'); return; }
  wanted = !filterOn;
  try { localStorage.setItem('float-filter', wanted ? 'on' : 'off'); } catch {}
  tell('filter');
};
const blocked = 'PiP wasn’t available. Start playback and try the PiP icon in the full-screen player.';
const messages = {
  tap:'Tap Start PiP inside the video to confirm.',
  play:'Start the YouTube video first, then tap Picture in Picture.',
  blocked,
  ad:'Wait for this ad break to end, then try PiP.',
  closed:''
};
window.addEventListener('message', e => {
  const data = e.data;
  if (!frame || useAlternate || e.origin !== yt || e.source !== frame.contentWindow) return;
  // Never send a filter-on or initial sync to 1.1. Its fetch wrapper was installed
  // even when passed false. Only wake that helper if the user explicitly requests PiP.
  if (data?.channel === legacy) {
    if (connected) return;
    if (data.event === 'ready' || data.event === 'state') {
      legacyHere = true;
      updateHelper();
      return;
    }
    if (!legacyHere || (data.event !== 'pip' && !Object.prototype.hasOwnProperty.call(messages,data.event))) return;
  } else if (data?.channel !== channel) return;
  if (data.event === 'ready') { tell('sync'); return; }
  if (data.event === 'state' && typeof data.enabled === 'boolean') {
    connected = true;
    clearTimeout(waiting);
    filterOn = data.enabled;
    updateHelper();
    if (typeof data.pip === 'boolean') setPip(data.pip);
  }
  if (!connected && !legacyHere) return;
  if (connected && data.event === 'playback') phase(data.phase);
  if (connected && data.event === 'skipped') {
    status('Tapped YouTube’s Skip button.');
    const owner = frame;
    setTimeout(()=>{ if (owner === frame && el('status').textContent==='Tapped YouTube’s Skip button.') status(); },2500);
  }
  if (data.event === 'pip' && typeof data.pip === 'boolean') {
    clearTimeout(pipWait);
    setPip(data.pip);
    status();
  }
  if (Object.prototype.hasOwnProperty.call(messages,data.event)) {
    clearTimeout(pipWait);
    status(messages[data.event]);
  }
});
el('picture').onclick = async () => {
  if (current) {
    if (useAlternate) {
      status('Use full screen, then tap the PiP icon if Safari offers it. The helper works in the standard player.');
      return;
    }
    if (!connected && !legacyHere) { openGuide('howPip'); return; }
    clearTimeout(pipWait);
    status();
    pipWait = setTimeout(()=>status(blocked),4500);
    if (connected) tell('pip');
    else { tell('sync',legacy); tell('pip',legacy); }
    return;
  }
  if (clip.hidden) sample();
  const run = ticket;
  status();
  try {
    if (document.pictureInPictureElement === clip) await document.exitPictureInPicture();
    else if (clip.webkitPresentationMode === 'picture-in-picture') clip.webkitSetPresentationMode('inline');
    else if (clip.requestPictureInPicture && document.pictureInPictureEnabled) await clip.requestPictureInPicture();
    else if (clip.webkitSetPresentationMode && clip.webkitSupportsPresentationMode?.('picture-in-picture')) clip.webkitSetPresentationMode('picture-in-picture');
    else throw new Error();
    if (run === ticket) syncPip();
  } catch { if (run === ticket) status(blocked); }
};
mode('idle');
updateField();
