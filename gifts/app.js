(() => {
  'use strict';
  const data = window.COAST_DATA;
  if (!data || !Array.isArray(data.places)) return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const guide = data.guide || {};
  const icons = {
    share: '<path d="M12 15V3m-4 4 4-4 4 4M7 10H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2"/>',
    pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.25"/>',
    strata: '<path d="m3 12 3-6 8-3 7 8-4 8-11 2-3-9Z"/><path d="m4 9 8-1 6-3M4 14l10-2 6-4M6 18l9-2 5-3"/>',
    route: '<circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="5.5" r="2.5"/><path d="M8 18h5a3 3 0 0 0 0-6h-2a3.25 3.25 0 1 1 0-6.5h5"/>',
    bookmark: '<path d="M6.5 4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17L12 17l-5.5 4V4Z"/>',
    arrow: '<path d="M6 18 18 6M7 6h11v11"/>',
    down: '<path d="m6 9 6 6 6-6"/>'
  };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  function icon(name) {
    return '<svg aria-hidden="true" viewBox="0 0 24 24" class="icon">' + icons[name] + '</svg>';
  }
  document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
  const labels = {
    monogram: '', guideLabel: 'Field guide', region: '', subtitle: '',
    notesLabel: 'Field notes', notesHeading: 'Field notes', routesHeading: 'Routes',
    routeIntro: guide.originLabel ? 'Routes start at ' + guide.originLabel + '.' : '',
    footerRegion: guide.region || '', ...guide
  };
  document.querySelectorAll('[data-guide]').forEach(el => {
    el.textContent = labels[el.dataset.guide] || '';
    el.hidden = !el.textContent;
  });
  $('.cover-image').alt = guide.heroAlt || '';
  document.title = data.name;
  const words = data.name.split(/\s+/);
  $('#guide-name').innerHTML = '<span class="name-start">' + escape(words.shift()) + '</span> ' + escape(words.join(' '));
  const validCategories = new Set(data.places.map(p => p.category));
  if (guide.notesFilter && data.places.some(p => p.geo)) validCategories.add(guide.notesFilter);
  const categories = ['All', ...new Set([...(guide.categoryOrder || []), ...validCategories]
    .filter(c => c && c !== 'All' && validCategories.has(c)))];
  const views = ['places','rock-notes','routes'];
  const savesKey = guide.savedKey || 'gift-guide:places:' + new URL('./', location.href).pathname;
  $('#nav-rock-notes').hidden = !data.geology?.length;
  $('#nav-routes').hidden = !data.routes?.length;
  let saved = new Set();
  try {
    const stored = JSON.parse(localStorage.getItem(savesKey) || '[]');
    const ids = new Set(data.places.map(p => p.id));
    if (Array.isArray(stored)) saved = new Set(stored.filter(id => ids.has(id)));
  } catch (_) {}
  let category = 'All';
  let savedOnly = false;
  const expanded = new Set();
  let toastTimer;
  let previousFocus;

  function url(value) {
    if (!value) return '';
    try {
      const candidate = new URL(value);
      return candidate.protocol === 'https:' ? escape(candidate.href) : '';
    } catch (_) { return ''; }
  }
  function outbound(href, text, style) {
    const safe = url(href);
    if (!safe) return '';
    const c = style ? ' class="' + style + '"' : '';
    return '<a' + c + ' href="' + safe + '" target="_blank" rel="noopener noreferrer">' + escape(text) +
      (style === 'action' ? icon('arrow') : '') + '</a>';
  }
  function note(message) {
    const toast = $('#toast');
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 2300);
  }
  function linkToShare(placeId) {
    const u = new URL(location.href);
    u.search = '';
    u.pathname = u.pathname.replace(/\/index\.html$/, '/');
    u.hash = placeId ? 'place=' + encodeURIComponent(placeId) : '';
    return u.href;
  }
  function manualShare(href) {
    previousFocus = document.activeElement;
    const panel = $('#share-panel');
    const input = $('#share-url');
    input.value = href;
    panel.hidden = false;
    input.focus();
    input.select();
  }
  function dismissShare() {
    $('#share-panel').hidden = true;
    previousFocus?.focus();
  }
  async function share(place) {
    const href = linkToShare(place?.id);
    const title = place ? place.title + ' · ' + data.name : data.name;
    if (typeof navigator.share === 'function') {
      try { await navigator.share({title, url: href}); return; }
      catch (err) { if (err?.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(href);
      note('Link copied. It’s ready to share.');
    } catch (_) { manualShare(href); }
  }
  $('#share-guide').addEventListener('click', () => share());
  $('#share-done').addEventListener('click', dismissShare);
  $('#share-panel').addEventListener('click', event => { if (event.target.id === 'share-panel') dismissShare(); });
  $('#share-panel').addEventListener('keydown', event => {
    if (event.key === 'Escape') dismissShare();
    if (event.key !== 'Tab') return;
    const first = $('#share-url'), last = $('#share-done');
    if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault(); }
    else if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault(); }
  });
  function bookmarkAttributes(p) {
    return 'aria-pressed="' + saved.has(p.id) + '" aria-label="' + escape((saved.has(p.id) ? 'Remove ' : 'Save ') + p.title + (saved.has(p.id) ? ' from saved places' : '')) + '"';
  }
  function card(p) {
    const id = escape(p.id), open = expanded.has(p.id);
    const link = p.restricted ? (p.map || p.source) : (p.directions || p.map);
    const linkName = p.restricted ? 'View location' : p.directions ? 'Directions' : 'View map';
    const headings = (heading, content) => content ? '<h4>' + escape(heading) + '</h4><p>' + escape(content) + '</p>' : '';
    const tone = 1 + Math.max(0, categories.indexOf(p.category) - 1) % 5;
    return '<article class="place tone-' + tone + '" id="place-' + id + '" data-place="' + id + '">' +
      '<div class="eyebrow">' + escape(p.category + ' · ' + p.town) + '</div>' +
      '<button type="button" class="save" data-act="save" ' + bookmarkAttributes(p) + '>' + icon('bookmark') + '</button>' +
      '<h3>' + escape(p.title) + '</h3><p class="summary">' + escape(p.summary) + '</p>' +
      '<div class="card-actions">' + outbound(link, linkName, 'action') +
      '<button type="button" class="detail-toggle" data-act="details" aria-controls="detail-' + id + '" aria-expanded="' + open + '">' +
      'Details' + icon('down') + '</button></div>' +
      '<div class="place-details" id="detail-' + id + '"' + (open ? '' : ' hidden') + '>' +
      headings(p.restricted ? 'Location' : 'Getting there', p.arrival) +
      headings('Access', p.access) + headings(guide.noteHeading || 'What to look for', p.geo) +
      '<div class="detail-links">' + outbound(p.source, 'Visitor guide') + outbound(p.geoSource, guide.notesSourceLabel || 'Field note source') +
      outbound(p.extra, p.extraLabel || 'More information') +
      '<button class="text-action" type="button" data-act="share">' + icon('share') + 'Share place</button>' +
      '</div></div></article>';
  }
  function updateSavedCount() {
    $('#saved-count').textContent = saved.size;
    $('#saved-filter').setAttribute('aria-pressed', String(savedOnly));
  }
  function renderFilters() {
    $('#filters').innerHTML = categories.map(cat => '<button type="button" data-filter="' + escape(cat) +
      '" class="pill" aria-pressed="' + (category === cat) + '">' + escape(cat) + '</button>').join('');
  }
  function renderPlaces() {
    const items = data.places.filter(p => {
      const matchesCategory = category === 'All' || p.category === category || (category === guide.notesFilter && Boolean(p.geo));
      return matchesCategory && (!savedOnly || saved.has(p.id));
    });
    const noun = items.length === 1 ? 'place' : 'places';
    $('#result-note').textContent = items.length + (savedOnly ? ' saved ' : ' ') + noun;
    $('#place-list').innerHTML = items.length ? items.map(card).join('') :
      '<div class="empty"><h3>' + (saved.size ? 'No saved places in this group' : 'Your saved places go here') + '</h3>' +
      '<p>Tap the bookmark beside a place to keep it on this device.</p><button type="button" class="action" id="show-all">Show all places</button></div>';
    updateSavedCount();
  }
  $('#filters').addEventListener('click', event => {
    const b = event.target.closest('[data-filter]');
    if (!b) return;
    category = b.dataset.filter;
    $('#filters').querySelectorAll('button').forEach(el => el.setAttribute('aria-pressed', String(el === b)));
    renderPlaces();
  });
  $('#saved-filter').addEventListener('click', () => {
    savedOnly = !savedOnly;
    if (savedOnly) { category = 'All'; renderFilters(); }
    renderPlaces();
  });
  $('#place-list').addEventListener('click', event => {
    if (event.target.closest('#show-all')) {
      category = 'All'; savedOnly = false; renderFilters(); renderPlaces(); $('#saved-filter').focus(); return;
    }
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    const article = button.closest('article');
    const p = data.places.find(item => item.id === article.dataset.place);
    if (!p) return;
    if (button.dataset.act === 'details') {
      const open = !expanded.has(p.id);
      if (open) expanded.add(p.id); else expanded.delete(p.id);
      button.setAttribute('aria-expanded', String(open));
      $('.place-details', article).hidden = !open;
    }
    if (button.dataset.act === 'save') {
      if (saved.has(p.id)) saved.delete(p.id); else saved.add(p.id);
      try { localStorage.setItem(savesKey, JSON.stringify([...saved])); } catch (_) {}
      if (savedOnly && !saved.has(p.id)) {
        renderPlaces();
        $('#saved-filter').focus();
      } else {
        button.setAttribute('aria-pressed', String(saved.has(p.id)));
        button.setAttribute('aria-label', (saved.has(p.id) ? 'Remove ' : 'Save ') + p.title + (saved.has(p.id) ? ' from saved places' : ''));
        updateSavedCount();
      }
    }
    if (button.dataset.act === 'share') share(p);
  });
  $('#geo-list').innerHTML = (data.geology || []).map(n => '<article class="note">' + icon('strata') +
    '<h3>' + escape(n.term) + '</h3><p>' + escape(n.description) + '</p>' +
    (n.source ? '<div class="detail-links">' + outbound(n.source, 'Read more') + '</div>' : '') + '</article>').join('');
  $('#route-list').innerHTML = (data.routes || []).map(r => '<article class="route">' + icon('route') +
    '<h3>' + escape(r.title) + '</h3><p>' + escape(r.summary) + '</p>' + outbound(r.url, 'Open route', 'action') + '</article>').join('');
  function syncView() {
    const hash = location.hash.slice(1);
    let place;
    if (hash.startsWith('place=')) {
      try { const id = decodeURIComponent(hash.slice(6)); place = data.places.find(p => p.id === id); } catch (_) {}
    }
    const target = hash === 'notes' ? 'rock-notes' : hash;
    const view = views.includes(target) && !$('#nav-' + target).hidden ? target : 'places';
    views.forEach(name => {
      $('#view-' + name).hidden = name !== view;
      const nav = $('#nav-' + name);
      if (name === view) nav.setAttribute('aria-current', 'page'); else nav.removeAttribute('aria-current');
    });
    if (place) {
      category = 'All'; savedOnly = false; expanded.add(place.id);
      renderFilters(); renderPlaces();
      requestAnimationFrame(() => document.getElementById('place-' + place.id)?.scrollIntoView({block:'start'}));
    }
  }
  renderFilters(); renderPlaces(); syncView();
  window.addEventListener('hashchange', syncView);
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();
