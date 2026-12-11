(() => {
  'use strict';

  const data = window.COAST_DATA;
  if (!data?.routes?.length || !data?.places?.length) return;
  const $ = selector => document.querySelector(selector);
  const dialog = $('#ticket-dialog');
  const dialogInner = $('#dialog-inner');
  const places = new Map(data.places.map(item => [item.id, item]));
  const rides = new Map(data.routes.map(item => [item.id, item]));
  const rideForPlace = new Map(data.routes.flatMap(ride => ride.stops.map(id => [id, ride])));
  const notes = window.PENANG_NOTES || {};
  const savedKey = 'penang-guest:saved:v1';
  const stampsKey = 'penang-guest:station-passport:v2';
  const sessionOnly = new Set();
  const publicBase = document.querySelector('link[rel="canonical"]').href;
  const categories = data.guide.categoryOrder;
  const bookmark = '<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M6 4.5c0-.8.6-1.5 1.5-1.5h9c.9 0 1.5.7 1.5 1.5V21l-6-4-6 4z"/></svg>';
  let saved = readList(savedKey);
  let stamps = readList(stampsKey);
  let category = 'All';
  let savedOnly = false;
  let rideDeck = [];
  let lastDrawn = '';
  const soundPreference = 'penang-guest:sound:v1';
  const SoundContext = window.AudioContext || window.webkitAudioContext;
  const soundButton = $('#sound');
  let soundWanted = true;
  try { soundWanted = localStorage.getItem(soundPreference) !== 'off'; } catch {}
  let audioContext;
  let connectedAudio = null;
  let opener;
  let shownHash = '';
  let toastTimer;

  function readList(key, fallback = new Set()) {
    if (sessionOnly.has(key)) return fallback;
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return new Set();
      const parsed = JSON.parse(raw);
      const allowed = key === stampsKey ? rides : places;
      return Array.isArray(parsed) ? new Set(parsed.filter(id => allowed.has(id))) : new Set();
    } catch { return fallback; }
  }
  function toggleItem(key, current, id) {
    const updated = readList(key, current);
    if (updated.has(id)) updated.delete(id); else updated.add(id);
    if (!sessionOnly.has(key)) {
      try { localStorage.setItem(key, JSON.stringify([...updated])); }
      catch { sessionOnly.add(key); }
    }
    return updated;
  }
  function escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  }
  function external(href, label, css = '') {
    try {
      const parsed = new URL(href);
      if (parsed.protocol !== 'https:') return '';
      return '<a href="' + escape(parsed.href) + '" target="_blank" rel="noopener noreferrer" class="' + css + '">' + escape(label) + '</a>';
    } catch { return ''; }
  }
  function hashFor(kind, id) { return '#' + kind + '=' + encodeURIComponent(id); }
  function selection(hash = location.hash) {
    const match = /^#(ride|place)=(.+)$/.exec(hash);
    if (!match) return null;
    try {
      const id = decodeURIComponent(match[2]);
      const item = (match[1] === 'ride' ? rides : places).get(id);
      return item ? {kind:match[1],item} : null;
    } catch { return null; }
  }
  function notify(message) {
    const banner = $('#toast');
    clearTimeout(toastTimer);
    banner.textContent = message;
    banner.hidden = false;
    banner.classList.add('visible','is-visible');
    toastTimer = setTimeout(() => { banner.hidden = true; banner.classList.remove('visible','is-visible'); }, 2600);
    const feedback = $('#ticket-feedback');
    if (feedback) feedback.textContent = message;
  }

  function renderRides() {
    $('#ride-list').innerHTML = data.routes.map(ride => {
      const town = ride.town;
      const art = 'assets/rides/' + encodeURIComponent(ride.id) + '.webp';
      return '<a class="ride-card" style="--ticket:' + escape(ride.ink) + '" data-ride="' + escape(ride.id) + '" href="' + hashFor('ride', ride.id) + '">' +
        '<span class="ride-print" aria-hidden="true" style="background-image:url(&quot;' + art + '&quot;)"></span>' +
        '<span class="ride-town">' + escape(town) + '</span><h3>' + escape(ride.title) + '</h3>' +
        '<span class="ride-theme">' + escape(ride.tagline) + '</span><span class="ride-meta">' + escape(ride.distanceLabel) + '</span></a>';
    }).join('');
  }
  function renderFilters() {
    $('#filters').innerHTML = ['All',...categories].map(value =>
      '<button class="filter-pill" type="button" data-filter="' + escape(value) + '" aria-pressed="' + (category === value) + '">' +
      escape(value) + '</button>').join('');
    $('#saved-only').setAttribute('aria-pressed', String(savedOnly));
    const count = $('#saved-only [data-saved-count]');
    if (count) count.textContent = saved.size;
  }
  function bookmarkButton(p) {
    return '<button class="save-toggle" type="button" data-save="' + escape(p.id) + '" aria-pressed="' + saved.has(p.id) +
      '" aria-label="' + escape('Save ' + p.title) + '" title="' + (saved.has(p.id) ? 'Remove bookmark' : 'Save stop') + '">' + bookmark + '</button>';
  }
  function renderStops() {
    const shown = data.places.filter(p =>
      (!savedOnly || saved.has(p.id)) &&
      (category === 'All' || p.category === category || p.tags?.includes(category)));
    $('#stop-list').innerHTML = shown.length ? shown.map(p =>
      '<article class="stop-card" data-category="' + escape(p.category) + '"><a class="stop-link" href="' + hashFor('place',p.id) + '">' +
      '<span class="stop-kicker">' + escape(p.category + ' · ' + p.town) + '</span><h3>' + escape(p.title) +
      '</h3></a>' + bookmarkButton(p) + '</article>').join('') :
      '<div class="stop-empty"><p>' + (saved.size ? 'No saved stops in this group.' : 'Tap the bookmark on a stop to keep it here.') +
      '</p><button class="button secondary" type="button" data-reset-filters>See all stops</button></div>';
  }
  function renderPassport() {
    $('#stamp-count').textContent = stamps.size + ' / ' + rides.size;
    const list = $('#stamp-list');
    list.classList.add('stamp-grid');
    list.innerHTML = data.routes.map(ride => {
      const punched = stamps.has(ride.id);
      return '<a class="passport-stamp" style="--stamp-ink:' + escape(ride.ink) + '" data-punched="' + punched + '" href="' + hashFor('ride', ride.id) + '" aria-label="' +
        escape(ride.town + (punched ? ', collected stamp' : ', empty stamp')) + '">' +
        '<span class="stamp-symbol" aria-hidden="true">' + (punched ? '★' : '○') + '</span><span class="stamp-name">' + escape(ride.town) + '</span></a>';
    }).join('');
  }
  function renderLibrary() { renderStops(); renderFilters(); renderPassport(); }

  function details(title, copy, css, link = '') {
    return '<details class="' + css + '"><summary>' + escape(title) + '</summary><p>' + escape(copy) + '</p>' + link + '</details>';
  }
  function section(title, copy) {
    return copy ? '<section class="ticket-section"><h3>' + escape(title) + '</h3><p>' + escape(copy) + '</p></section>' : '';
  }
  function header(kind, locale, title, summary) {
    return '<div class="ticket-bar"><span class="ticket-kicker">' + escape(kind) + '</span>' +
      '<button type="button" class="ticket-close" data-close aria-label="Close ticket">×</button></div>' +
      '<header class="ticket-header"><p class="ticket-locale">' + escape(locale) + '</p><h2 id="ticket-title" tabindex="-1">' +
      escape(title) + '</h2><p class="ticket-deck">' + escape(summary) + '</p></header>';
  }
  const shareButton = '<button type="button" class="button secondary" data-share>Share ticket</button>';
  function rideTicket(ride) {
    const schedule = external(ride.railUrl, 'From Point Clare to ' + ride.town, 'button secondary');
    const art = 'assets/rides/' + encodeURIComponent(ride.id) + '.webp';
    return '<div class="ticket-sheet ride-ticket" style="--ticket-high:' + escape(ride.ink) + ';--ticket-art:url(&quot;' + art + '&quot;)" data-ride="' + escape(ride.id) + '">' +
      header('Ride ticket', ride.town + ' · ' + ride.distanceLabel, ride.title, ride.summary) +
      '<div class="ticket-body"><section class="ticket-section"><h3>Your stops</h3><ol class="ticket-stops">' +
      ride.stops.map(id => {
        const p = places.get(id);
        if (!p) return '';
        return '<li><a href="' + hashFor('place',id) + '"><span class="stop-category">' + escape(p.category) +
          '</span><strong class="stop-title">' + escape(p.title) + '</strong></a></li>';
      }).join('') + '</ol></section><div class="ticket-actions">' + punchButton(ride.id) + schedule +
      '<button type="button" class="button secondary" data-draw>Draw another ride</button>' + shareButton + '</div></div></div>';
  }
  function punchLabel(id) { return stamps.has(id) ? 'Remove station stamp' : 'Punch my passport'; }
  function punchButton(id) {
    return '<button class="button primary punch-button" type="button" data-punch="' + escape(id) +
      '" aria-pressed="' + stamps.has(id) + '">' + punchLabel(id) + '</button>';
  }
  function placeTicket(p) {
    const n = notes[p.id];
    const firstRide = rideForPlace.get(p.id);
    const fun = n ? details('A fact for the ride', n.fact, 'fact-reveal', external(n.source, 'Fact source', 'ticket-source')) +
      details('Ticket inspector’s joke', n.joke, 'joke-reveal') : '';
    const guide = external(p.source, 'Visitor guide', 'ticket-source');
    const extra = p.extra ? external(p.extra, p.extraLabel || 'More information', 'ticket-source') : '';
    return '<div class="ticket-sheet place-ticket" data-category="' + escape(p.category) + '" data-ride="' + escape(firstRide?.id || '') + '">' +
      header('Stop ticket', p.town + ' · ' + p.category, p.title, p.summary) +
      '<div class="ticket-body">' + section('Look or listen for', p.note || p.geo) + fun +
      '<div class="ticket-actions">' + (firstRide ? punchButton(firstRide.id) : '') + bookmarkButton(p) + '</div>' +
      section('From the platform', p.arrival) + section('On the ground', p.access) +
      '<div class="ticket-actions">' + external(p.railUrl,'Train from Point Clare','button secondary') +
      external(p.walkUrl, p.walkLabel || 'Walk from ' + (p.walkStop || p.station), 'button secondary') + '</div>' +
      '<div class="ticket-sources">' + guide + ' ' + extra + '</div>' +
      '<div class="ticket-actions">' + (firstRide ? '<a class="button secondary" href="' + hashFor('ride',firstRide.id) + '">See the whole ride</a>' : '') +
      shareButton + '</div></div></div>';
  }

  function showFromAddress() {
    const selected = selection();
    if (!selected) {
      if (dialog.open) dialog.close();
      shownHash = '';
      document.body.classList.remove('ticket-open');
      if (opener?.isConnected) opener.focus({preventScroll:true});
      opener = null;
      return;
    }
    if (shownHash === location.hash && dialog.open) return;
    const {kind,item} = selected;
    dialogInner.innerHTML = (kind === 'ride' ? rideTicket(item) : placeTicket(item)) +
      '<p id="ticket-feedback" role="status" aria-live="polite" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)"></p>';
    shownHash = location.hash;
    dialog.setAttribute('aria-labelledby', 'ticket-title');
    if (!dialog.open) dialog.showModal();
    document.body.classList.add('ticket-open');
    dialog.scrollTop = 0;
    dialogInner.scrollTop = 0;
    $('#ticket-title').focus({preventScroll:true});
  }
  function openTicket(kind, id, trigger) {
    const target = hashFor(kind,id);
    if (!selection(target)) return;
    if (!dialog.open) opener = trigger || document.activeElement;
    if (location.hash !== target) {
      const depth = selection() ? (history.state?.ticketDepth || 0) + 1 : 1;
      history.pushState({ticketDepth:depth}, '', target);
    }
    showFromAddress();
    if (kind === 'ride') window.WhistleStopShow?.cue('draw',id);
  }
  function closeTicket() {
    const depth = history.state?.ticketDepth;
    if (Number.isInteger(depth) && depth > 0) { history.go(-depth); return; }
    history.replaceState(null, '', selection()?.kind === 'place' ? '#stops' : '#rides');
    showFromAddress();
  }
  function draw(trigger) {
    if (!rideDeck.length) {
      rideDeck = [...rides.keys()];
      for (let i = rideDeck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rideDeck[i],rideDeck[j]] = [rideDeck[j],rideDeck[i]];
      }
    }
    const avoid = selection()?.kind === 'ride' ? selection().item.id : lastDrawn;
    const last = rideDeck.length - 1;
    if (last > 0 && rideDeck[last] === avoid) [rideDeck[0],rideDeck[last]] = [rideDeck[last],rideDeck[0]];
    lastDrawn = rideDeck.pop();
    openTicket('ride',lastDrawn,trigger);
  }
  async function shareLink(button, selected = null) {
    const item = selected ? 'ticket' : 'guide';
    const url = selected ? publicBase + hashFor(selected.kind, selected.item.id) : publicBase;
    const title = selected ? selected.item.title + ' · ' + data.name : data.name;
    if (navigator.share) {
      try { await navigator.share({title, url}); return; }
      catch (error) { if (error.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      notify(selected ? 'Ticket link copied.' : 'Guide link copied. Ready to send.');
    } catch {
      // Keep a selectable URL available when neither system sharing nor clipboard works.
      const host = selected ? button.closest('.ticket-body') : button.parentElement;
      if (!host?.isConnected) return;
      let fallback = host.querySelector('.share-fallback');
      if (!fallback) {
        fallback = document.createElement('label');
        fallback.className = 'share-fallback';
        fallback.textContent = 'Copy this ' + item + ' link';
        const input = document.createElement('input');
        input.type = 'url';
        input.readOnly = true;
        fallback.append(input);
        host.append(fallback);
      }
      const input = fallback.querySelector('input');
      input.value = url;
      input.focus();
      input.select();
      input.setSelectionRange(0, url.length);
    }
  }
  function syncSound() {
    const playing = soundWanted && audioContext?.state === 'running';
    const connection = playing && !document.hidden ? audioContext : null;
    if (connectedAudio !== connection) {
      window.WhistleStopShow?.setSound(connection);
      connectedAudio = connection;
    }
    const state = !SoundContext ? 'unavailable' : !soundWanted ? 'off' : playing ? 'on' : 'waiting';
    if (soundButton.dataset.soundState === state) return;
    soundButton.dataset.soundState = state;
    soundButton.disabled = state === 'unavailable';
    soundButton.setAttribute('aria-pressed', String(state === 'on'));
    const label = {on:'Sound on', off:'Sound off', waiting:'Tap for sound', unavailable:'No audio'}[state];
    soundButton.querySelector('[data-sound-label]').textContent = label;
    soundButton.title = {on:'Mute the show', off:'Turn sound on', waiting:'Tap anywhere to start the sound', unavailable:'Audio is unavailable in this browser'}[state];
    soundButton.setAttribute('aria-label', label);
  }
  function startAudio() {
    if (!SoundContext || !soundWanted || document.hidden) { syncSound(); return; }
    try {
      if (!audioContext || audioContext.state === 'closed') {
        audioContext = new SoundContext();
        audioContext.addEventListener('statechange', syncSound);
      }
      // A gesture can grant playback while the initial resume promise is still pending.
      if (audioContext.state !== 'running') audioContext.resume().then(syncSound, syncSound);
    } catch { /* A later user gesture can retry. */ }
    syncSound();
  }
  function toggleSound() {
    const audible = soundWanted && audioContext?.state === 'running';
    soundWanted = !audible;
    try { localStorage.setItem(soundPreference, soundWanted ? 'on' : 'off'); } catch {}
    if (soundWanted) startAudio();
    else syncSound();
  }
  function unlockOnGesture(event) {
    if (!soundWanted || audioContext?.state === 'running') return;
    if (event.type === 'keydown' && !['Enter',' '].includes(event.key)) return;
    if (event.target.closest?.('#sound, #motion-switch[aria-pressed="false"]')) return;
    startAudio();
  }
  for (const type of ['click','touchend','keydown']) {
    document.addEventListener(type, unlockOnGesture, {capture:true, passive:true});
  }
  document.addEventListener('visibilitychange', () => document.hidden ? syncSound() : startAudio());
  window.addEventListener('pageshow', startAudio);
  startAudio();

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const trigger = event.target.closest('button,a');
    if (!trigger) {
      if (event.target === dialog) {
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeTicket();
      }
      return;
    }
    if (trigger.matches('a[href^="#"]')) {
      const browseCategory = trigger.dataset.browseCategory;
      if (categories.includes(browseCategory)) {
        category = browseCategory;
        savedOnly = false;
        renderFilters();
        renderStops();
      }
      const selected = selection(trigger.getAttribute('href'));
      if (selected) { event.preventDefault(); openTicket(selected.kind,selected.item.id,trigger); }
      return;
    }
    if (trigger.matches('#surprise,[data-draw]')) { draw(trigger); return; }
    if (trigger.matches('[data-close]')) { closeTicket(); return; }
    if (trigger.matches('#share-guide')) { shareLink(trigger); return; }
    if (trigger.matches('[data-share]')) { shareLink(trigger, selection()); return; }
    if (trigger.matches('#sound')) { toggleSound(); return; }
    if (trigger.matches('[data-punch]')) {
      const id = trigger.dataset.punch;
      if (!rides.has(id)) return;
      stamps = toggleItem(stampsKey, stamps, id);
      trigger.setAttribute('aria-pressed', String(stamps.has(id)));
      trigger.textContent = punchLabel(id); renderPassport();
      if (stamps.has(id)) window.WhistleStopShow?.cue('stamp',stamps.size === rides.size);
      notify(stamps.has(id) ? rides.get(id).town + ' stamped. ' + stamps.size + ' of ' + rides.size + '.' : 'Stamp removed.');
      return;
    }
    if (trigger.matches('[data-save]')) {
      const id = trigger.dataset.save;
      if (!places.has(id)) return;
      const inDialog = dialog.contains(trigger);
      saved = toggleItem(savedKey,saved,id);
      renderStops(); renderFilters();
      if (inDialog) {
        trigger.setAttribute('aria-pressed',String(saved.has(id)));
        trigger.title = saved.has(id) ? 'Remove bookmark' : 'Save stop';
      } else {
        ($('#stop-list [data-save="' + id + '"]') || $('#saved-only')).focus({preventScroll:true});
      }
      notify(saved.has(id) ? 'Stop saved.' : 'Bookmark removed.'); return;
    }
    if (trigger.matches('[data-filter]')) {
      category = trigger.dataset.filter;
      $('#filters').querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed',String(button === trigger)));
      renderStops(); return;
    }
    if (trigger.matches('#saved-only,[data-reset-filters]')) {
      savedOnly = trigger.id === 'saved-only' ? !savedOnly : false;
      category = 'All'; renderStops(); renderFilters(); $('#saved-only').focus({preventScroll:true});
    }
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); closeTicket(); });
  dialog.addEventListener('toggle', event => {
    if (event.target.open && event.target.matches('.fact-reveal,.joke-reveal')) window.WhistleStopShow?.cue('reveal');
  },true);
  window.addEventListener('popstate', showFromAddress);
  window.addEventListener('hashchange', showFromAddress);
  window.addEventListener('storage', event => {
    if (event.key === soundPreference || event.key === null) {
      soundWanted = event.newValue !== 'off';
      startAudio();
    }
    if (event.key && event.key !== stampsKey && event.key !== savedKey) return;
    saved = readList(savedKey,saved); stamps = readList(stampsKey,stamps);
    renderLibrary();
    const punch = dialogInner.querySelector('[data-punch]');
    if (punch) {
      punch.textContent = punchLabel(punch.dataset.punch);
      punch.setAttribute('aria-pressed',String(stamps.has(punch.dataset.punch)));
    }
    if (selection()?.kind === 'place') {
      const p = selection().item;
      const save = dialogInner.querySelector('[data-save]');
      if (save) { save.setAttribute('aria-pressed',String(saved.has(p.id))); save.title = saved.has(p.id) ? 'Remove bookmark' : 'Save stop'; }
    }
  });
  renderRides(); renderLibrary();
  // Give a shared ticket a local board to return to on its first Back press.
  if (selection() && !history.state?.ticketDepth) {
    const initial = location.hash;
    history.replaceState(null,'',selection().kind === 'ride' ? '#rides' : '#stops');
    history.pushState({ticketDepth:1},'',initial);
  }
  showFromAddress();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();
