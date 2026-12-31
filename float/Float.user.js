// ==UserScript==
// @name         Float for Safari 1.1
// @namespace    https://jujubeans85.github.io/float/
// @version      1.1.0
// @description  Local PiP controls and an optional ad filter, scoped to Float's player.
// @match        https://jujubeans85.github.io/float/*
// @match        https://www.youtube.com/embed/*
// @run-at       document-start
// @inject-into  auto
// @grant        none
// ==/UserScript==

(() => {
  'use strict';
  const app = 'https://jujubeans85.github.io';
  const channel = 'juice-float-v1';
  if (location.origin === app) {
    if (!['/float/', '/float/index.html'].includes(location.pathname)) return;
    const mark = () => { document.documentElement.dataset.floatHelper = channel; };
    if (document.documentElement) mark();
    else document.addEventListener('DOMContentLoaded',mark,{once:true});
    return;
  }
  if (window.top === window || location.origin !== 'https://www.youtube.com' ||
      !/^\/embed\/[\w-]{11}\/?$/.test(location.pathname)) return;

  // Only operate for a confirmed Float parent. No wildcards or remote code.
  const post = (event, info = {}) => window.parent.postMessage({channel,event,...info},app);
  let started = false, enabled = false, oldVideo = null, prompt = null;
  let observer, scheduled = false, dismissTimer, pendingPiP, covered = false;
  const mutedForAd = new Map();
  const hiddenAds = new Map();
  const lastSkip = new WeakMap();
  const adSelectors = [
    '.ytp-ad-overlay-container', '.ytp-ad-overlay-slot', '.ytp-ad-image-overlay',
    '.ytp-ad-text-overlay', '.ytp-ad-player-overlay-flyout-cta',
    '.ytp-ad-action-interstitial', '.ytp-ad-survey', '.ytp-ad-companion-slot',
    'ytd-companion-slot-renderer', 'ytd-display-ad-renderer'
  ].join(',');
  const skipSelectors = '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, button.ytp-ad-skip-button-slot';
  const player = () => document.querySelector('#movie_player, .html5-video-player');
  const inAd = p => !!p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'));
  function video() {
    const list = [...(player() || document).querySelectorAll('video')];
    return list.find(v => !v.paused && v.readyState >= 2) || list.find(v => v.classList.contains('html5-main-video')) || list[0];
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
  function check() {
    scheduled = false;
    const p = player();
    const active = enabled && inAd(p);
    if (active !== covered) { covered = active; post('break',{active}); }
    watchVideo(video());
    // Restore the exact user mute state even when the player reuses one video.
    for (const [v, state] of mutedForAd) {
      if (active && p.contains(v)) continue;
      restoreStyle(v,'filter',state.filter);
      v.muted = state.muted;
      mutedForAd.delete(v);
    }
    for (const [node, style] of hiddenAds) {
      if (enabled && node.isConnected && node.matches(adSelectors)) continue;
      restoreStyle(node,'display',style);
      hiddenAds.delete(node);
    }
    if (!enabled) return;
    for (const ad of document.querySelectorAll(adSelectors)) {
      if (!hiddenAds.has(ad)) hiddenAds.set(ad,saveStyle(ad,'display'));
      ad.style.setProperty('display','none','important');
    }
    if (!active) return;
    for (const v of p.querySelectorAll('video')) {
      if (!mutedForAd.has(v)) mutedForAd.set(v,{muted:v.muted,filter:saveStyle(v,'filter')});
      if (!v.muted) v.muted = true;
      v.style.setProperty('filter','brightness(0)','important');
    }
    // Never seek, speed up the stream or fake a playback response.
    for (const button of p.querySelectorAll(skipSelectors)) {
      if (button.disabled || button.getAttribute('aria-disabled') === 'true' || !button.getClientRects().length) continue;
      const css = getComputedStyle(button);
      if (css.visibility !== 'visible' || css.display === 'none' || Number(css.opacity) === 0) continue;
      const now = Date.now();
      if (now - (lastSkip.get(button) || 0) > 1200) {
        lastSkip.set(button,now);
        button.click();
      }
      break;
    }
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(check,40);
  }
  // In Safari's isolated extension world this hook may not see page requests.
  // Match dedicated ad endpoints only. Leave all shared video/CDN traffic alone.
  function filterAdFetches() {
    const fetchOriginal = window.fetch;
    if (typeof fetchOriginal !== 'function') return;
    try {
      window.fetch = function(input,...options) {
        if (enabled) {
          let u;
          try { u = new URL(typeof input === 'string' ? input : input.url || input.href,location.href); } catch {}
          if (u && (/(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com)$/.test(u.hostname) ||
             (u.hostname === 'www.youtube.com' && /^\/pagead\/ads(?:\/|$)/.test(u.pathname)))) {
            return Promise.reject(new TypeError('Ad request filtered in Safari'));
          }
        }
        return Reflect.apply(fetchOriginal,this,[input,...options]);
      };
    } catch {}
  }
  function enable(value) {
    enabled = value;
    if (!started) {
      started = true;
      filterAdFetches();
      observer = new MutationObserver(schedule);
      observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class','disabled','aria-disabled']});
      for (const name of ['playing','loadedmetadata','volumechange']) document.addEventListener(name,schedule,true);
      document.addEventListener('visibilitychange',schedule);
      // Maintain coverage when the skip button becomes visible through CSS alone.
      setInterval(()=> { if (enabled && (inAd(player()) || mutedForAd.size)) schedule(); },600);
    }
    check();
    sendState();
  }
  window.addEventListener('message',e => {
    if (e.origin !== app || e.source !== window.parent || e.data?.channel !== channel) return;
    const {action,enabled} = e.data;
    if ((action === 'sync' || action === 'filter') && typeof enabled === 'boolean') enable(enabled);
    if (action === 'pip' && started) requestPiP(false);
  });
  if (document.referrer) {
    try {
      if (new URL(document.referrer).origin === app && /^float-filter-(on|off)$/.test(window.name)) {
        enable(window.name === 'float-filter-on');
      }
    } catch {}
  }
  post('ready');
})();
