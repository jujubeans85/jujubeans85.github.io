// ==UserScript==
// @name         Float for Safari 1.2
// @namespace    https://jujubeans85.github.io/float/
// @version      1.2.0
// @description  Local PiP controls and an optional ad filter, scoped to Float's player.
// @match        https://jujubeans85.github.io/float/*
// @match        https://www.youtube.com/embed/*
// @run-at       document-start
// @inject-into  content
// @grant        none
// ==/UserScript==

(() => {
  'use strict';
  const app = 'https://jujubeans85.github.io';
  const channel = 'juice-float-v2';
  if (location.origin === app) {
    if (!['/float/', '/float/index.html'].includes(location.pathname)) return;
    const mark = () => { document.documentElement.dataset.floatPlayback = channel; };
    if (document.documentElement) mark();
    else document.addEventListener('DOMContentLoaded',mark,{once:true});
    return;
  }
  if (window.top === window || location.origin !== 'https://www.youtube.com' ||
      !/^\/embed\/[\w-]{11}\/?$/.test(location.pathname)) return;

  // Only operate for a confirmed Float parent. No wildcards or remote code.
  const post = (event, info = {}) => window.parent.postMessage({channel,event,...info},app);
  let started = false, enabled = false, oldVideo = null, prompt = null;
  let observer, scheduled = false, dismissTimer, pendingPiP, reported = '';
  let clockVideo = null, lastTime = -1, lastMove = 0, lastSource = '', tried = false;
  const hiddenAds = new Map();
  const lastSkip = new WeakMap();
  const adSelectors = [
    '.ytp-ad-image-overlay', '.ytp-ad-text-overlay', '.ytp-ad-companion-slot',
    'ytd-companion-slot-renderer', 'ytd-display-ad-renderer'
  ].join(',');
  const skipSelectors = 'button.ytp-ad-skip-button, button.ytp-ad-skip-button-modern, button.ytp-skip-ad-button, button.ytp-ad-skip-button-slot';
  const player = () => document.querySelector('#movie_player, .html5-video-player');
  function inAd(p) { return moving(p) && p.classList.contains('ad-showing'); }
  function moving(p) {
    return !!p && lastMove > 0 &&
      Date.now() - lastMove < 1500 && !!clockVideo && !clockVideo.paused && !clockVideo.ended &&
      clockVideo.readyState >= 2 && p.contains(clockVideo);
  }
  function video() {
    const list = [...(player() || document).querySelectorAll('video')];
    return list.find(isPiP) || list.find(v => !v.paused && v.readyState >= 2) || list.find(v => v.classList.contains('html5-main-video')) || list[0];
  }
  function isPiP(v) {
    return !!v && (v.webkitPresentationMode === 'picture-in-picture' || document.pictureInPictureElement === v);
  }
  function sendState() { post('state',{enabled,pip:isPiP(video())}); }
  function dismiss() {
    clearTimeout(dismissTimer);
    if (prompt) { prompt.remove(); prompt = null; }
  }
  function reportPiP() {
    clearTimeout(pendingPiP);
    dismiss();
    post('pip',{pip:isPiP(video())});
  }
  function watchVideo(v) {
    if (oldVideo === v) return;
    for (const type of ['enterpictureinpicture','leavepictureinpicture','webkitpresentationmodechanged']) {
      oldVideo?.removeEventListener(type,reportPiP);
      v?.addEventListener(type,reportPiP);
    }
    oldVideo = v;
  }
  // Activation does not reliably transfer from a tap in the parent to the iframe.
  // When Safari needs a gesture here, ask for one directly inside the video.
  function offerTap() {
    dismiss();
    if (!document.body) { post('play'); return; }
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = isPiP(video()) ? 'Return inline' : 'Start PiP';
    button.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;color:#101418;border:2px solid #14191c;border-radius:32px;font:600 17px -apple-system,system-ui,sans-serif;padding:15px 26px;box-shadow:0 2px 24px #0006;cursor:pointer';
    button.addEventListener('click',e=>{
      e.stopPropagation();
      dismiss();
      requestPiP(true);
    });
    document.body.appendChild(button);
    prompt = button;
    post('tap');
    dismissTimer = setTimeout(()=>{dismiss();post('closed');},10000);
  }
  async function requestPiP(direct) {
    const v = video();
    dismiss();
    if (!v || (!isPiP(v) && (v.paused || v.readyState < 2))) { post('play'); return; }
    if (inAd(player()) && !isPiP(v)) { post('ad'); return; }
    const initial = isPiP(v);
    if (!direct && !initial && !navigator.userActivation?.isActive) { offerTap(); return; }
    try {
      if (document.pictureInPictureElement === v && document.exitPictureInPicture) await document.exitPictureInPicture();
      else if (initial && v.webkitSetPresentationMode) v.webkitSetPresentationMode('inline');
      else if (v.requestPictureInPicture && document.pictureInPictureEnabled) await v.requestPictureInPicture();
      else if (v.webkitSetPresentationMode && v.webkitSupportsPresentationMode?.('picture-in-picture')) v.webkitSetPresentationMode('picture-in-picture');
      else { post('blocked'); return; }
      if (isPiP(v) !== initial) reportPiP();
      else {
        clearTimeout(pendingPiP);
        pendingPiP = setTimeout(()=>{
          if (isPiP(v) !== initial) reportPiP();
          else if (direct) post('blocked');
          else offerTap();
        },900);
      }
    } catch {
      if (direct) post('blocked');
      else offerTap();
    }
  }
  function restoreStyle(element, key, original) {
    if (original[0]) element.style.setProperty(key,...original);
    else element.style.removeProperty(key);
  }
  function saveStyle(element,key) {
    return [element.style.getPropertyValue(key),element.style.getPropertyPriority(key)];
  }
  // A poster, an ad-related class or an iframe load never proves media is playing.
  function report(phase) {
    if (reported === phase) return;
    reported = phase;
    post('playback',{phase});
  }
  function observeClock(v) {
    const now = Date.now();
    if (!v || clockVideo !== v || (v.currentSrc || '') !== lastSource || v.seeking || v.currentTime < lastTime) {
      clockVideo = v;
      lastSource = v?.currentSrc || '';
      lastTime = v?.currentTime ?? -1;
      lastMove = 0;
      tried = !!v && !v.paused;
    }
    if (!v) return;
    if (v.error) report('error');
    else if (v.ended) report('ended');
    else if (v.paused || v.seeking) {
      lastMove = 0;
      if (tried) report(v.paused ? 'paused' : 'waiting');
    } else if (v.readyState >= 2 && v.currentTime > lastTime) {
      tried = true;
      lastMove = now;
      report('playing');
    } else if (tried && (!lastMove || now - lastMove > 2500)) report('waiting');
    lastTime = v.currentTime;
  }
  function check() {
    scheduled = false;
    const p = player(), v = video();
    watchVideo(v);
    observeClock(v);
    // Display ads only. Never cover a video, its parent or an interactive prompt.
    for (const [node, style] of hiddenAds) {
      if (enabled && moving(p) && node.isConnected && node.matches(adSelectors) && !node.querySelector('video,button')) continue;
      restoreStyle(node,'display',style);
      hiddenAds.delete(node);
    }
    if (!enabled || !moving(p)) return;
    for (const ad of document.querySelectorAll(adSelectors)) {
      if (ad.querySelector('video,button') || ad.contains(p)) continue;
      if (!hiddenAds.has(ad)) hiddenAds.set(ad,saveStyle(ad,'display'));
      ad.style.setProperty('display','none','important');
    }
    if (!inAd(p)) return;
    for (const button of p.querySelectorAll(skipSelectors)) {
      if (button.disabled || button.getAttribute('aria-disabled') === 'true' || !button.getClientRects().length) continue;
      const css = getComputedStyle(button);
      if (css.visibility !== 'visible' || css.display === 'none' || Number(css.opacity) === 0 || css.pointerEvents === 'none') continue;
      const now = Date.now();
      if (now - (lastSkip.get(button) || 0) > 1800) {
        lastSkip.set(button,now);
        button.click();
        post('skipped');
      }
      break;
    }
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(check,40);
  }
  function enable(value) {
    enabled = value;
    if (!started) {
      started = true;
      observer = new MutationObserver(schedule);
      observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class','disabled','aria-disabled']});
      for (const type of ['play','pause','playing','waiting','error','ended','seeked','loadedmetadata','timeupdate']) {
        document.addEventListener(type, e=>{
          if (e.target?.tagName !== 'VIDEO') return;
          if (type === 'play' || type === 'playing') tried = true;
          if (type === 'waiting' && video() === e.target && !e.target.paused) {
            lastMove = 0;
            report('waiting');
          }
          schedule();
        },true);
      }
      document.addEventListener('visibilitychange',schedule);
      setInterval(()=>{ if (tried || hiddenAds.size) schedule(); },900);
    }
    sendState();
    check();
  }
  window.addEventListener('message',e => {
    if (e.origin !== app || e.source !== window.parent || e.data?.channel !== channel) return;
    const {action,enabled} = e.data;
    if ((action === 'sync' || action === 'filter') && typeof enabled === 'boolean') enable(enabled);
    if (action === 'pip' && started) requestPiP(false);
  });
  post('ready');
})();
