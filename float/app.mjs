import {parseVideo, videoURLs} from './links.mjs';
const el = id => document.getElementById(id);
const url = el('url'), clip = el('clip'), guide = el('guide');
const yt = 'https://www.youtube.com', channel = 'juice-float-v1';
let current = null, frame = null, connected = false, filterOn = false, wanted = true;
let waiting = 0, pipWait = 0, ticket = 0, installed = false;
try { wanted = localStorage.getItem('float-filter') !== 'off'; } catch {}
function show(id, value) {
  el(id).textContent = value;
  el(id).hidden = !value;
}
let adBreak = false;
function status(message = '') { show('status',message || (adBreak ? 'Ad break muted. Float will tap Skip when it appears.' : '')); }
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
  installed = document.documentElement.dataset.floatHelper === channel;
  const ready = installed && !current;
  const label = connected ? (filterOn ? 'On' : 'Off') : ready ? 'Installed' : current && installed ? 'Check' : 'Set up';
  el('filter').dataset.ready = String(ready);
  if (connected) {
    el('filter').dataset.on = String(filterOn);
    el('filter').setAttribute('aria-pressed',String(filterOn));
  } else {
    delete el('filter').dataset.on;
    el('filter').removeAttribute('aria-pressed');
  }
  el('filterState').textContent = label;
  el('filter').setAttribute('aria-label', connected ? 'Ad filter' : 'Ad filter · '+label);
  el('shieldState').setAttribute('d', connected && filterOn ? 'm8.2 12 2.6 2.6 5-5.4' : 'M9 12h6');
  el('connection').classList.toggle('good',connected || ready);
  el('connection').textContent = connected ? 'Helper connected to this video. Ad filter '+(filterOn?'on.':'off.') :
    ready ? 'Helper installed. Load a YouTube video to check the connection.' :
    installed ? 'Helper installed here. Check that Userscripts can also run on www.youtube.com, then reload the video.' :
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
new MutationObserver(updateHelper).observe(document.documentElement,{attributes:true,attributeFilter:['data-float-helper']});
window.addEventListener('pageshow',updateHelper);
function setPip(active) {
  el('picture').classList.toggle('active',active);
  el('pipText').textContent = active ? 'Return inline' : 'Picture in Picture';
  el('picture').setAttribute('aria-pressed',String(active));
}
function localPip() {
  return document.pictureInPictureElement === clip || clip.webkitPresentationMode === 'picture-in-picture';
}
function syncPip() {
  if (!clip.hidden) { setPip(localPip()); status(); }
}
for (const event of ['enterpictureinpicture','leavepictureinpicture','webkitpresentationmodechanged']) clip.addEventListener(event,syncPip);
function tell(action) {
  frame?.contentWindow?.postMessage({channel, action, enabled:wanted},yt);
}
function mode(name) {
  document.body.dataset.mode = name;
  el('poster').hidden = name !== 'idle';
  clip.hidden = name !== 'test';
  el('mount').hidden = name !== 'youtube';
  el('tools').hidden = name === 'idle';
  el('external').hidden = el('reload').hidden = name !== 'youtube';
  updateHelper();
}
function reset() {
  ++ticket;
  adBreak = false;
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
  const urls = videoURLs(video);
  el('external').href = urls.watch;
  url.value = urls.watch;
  updateField();
  url.blur();
  mode('youtube');
  const fresh = document.createElement('iframe');
  frame = fresh;
  fresh.title = 'YouTube video player';
  fresh.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture; web-share';
  fresh.allowFullscreen = true;
  fresh.referrerPolicy = 'strict-origin-when-cross-origin';
  fresh.name = wanted ? 'float-filter-on' : 'float-filter-off';
  fresh.onload = () => { if (frame === fresh) tell('sync'); };
  fresh.src = urls.embed;
  el('mount').replaceChildren(fresh);
  waiting = setTimeout(() => {
    if (frame !== fresh || connected) return;
    if (installed) status('No helper response from YouTube. Allow Userscripts on www.youtube.com and reload the video.');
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
el('reload').onclick = () => { if (current) loadVideo(current); };
el('filter').onclick = () => {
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
  if (!frame || e.origin !== yt || e.source !== frame.contentWindow || data?.channel !== channel) return;
  if (data.event === 'break' && typeof data.active === 'boolean') { adBreak = data.active; status(); return; }
  if (data.event === 'ready') { tell('sync'); return; }
  if (data.event === 'state' && typeof data.enabled === 'boolean') {
    if (!connected) status();
    connected = true;
    clearTimeout(waiting);
    filterOn = data.enabled;
    updateHelper();
    if (typeof data.pip === 'boolean') setPip(data.pip);
  }
  if (!connected) return;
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
    if (!connected) { openGuide('howPip'); return; }
    clearTimeout(pipWait);
    status();
    pipWait = setTimeout(()=>status(blocked),4500);
    tell('pip');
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
