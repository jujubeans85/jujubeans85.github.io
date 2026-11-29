(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const audio = el('audio');
  const seek = el('seek');
  const query = new URLSearchParams(location.search);
  let items = [];
  let index = 0;
  let playAttempt = 0;
  let sourceRequest = 0;
  let wantsPlay = false;
  let finished = false;
  let releaseFile;
  let trimTimer;
  let request;

  function stationName(title) {
    const heading = el('station-title');
    heading.textContent = title;
    if (/\bFM$/i.test(title)) {
      heading.textContent = title.slice(0, -2);
      const fm = document.createElement('i');
      fm.textContent = title.slice(-2);
      heading.append(fm);
    }
    document.title = title + ' · Juice Radio';
  }

  function notice(message = '') {
    el('message').textContent = message;
  }

  function clock(seconds) {
    const whole = Math.max(0, Math.floor(seconds));
    return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
  }

  function windowOfItem() {
    const item = items[index];
    if (!item || !Number.isFinite(audio.duration) || !audio.duration) return null;
    const start = Math.min(item.startAt, audio.duration);
    const end = Math.max(start, audio.duration - item.trimEnd);
    return {start, end, length: end - start};
  }

  function showTime() {
    const part = windowOfItem();
    const elapsed = part ? Math.min(part.length, Math.max(0, audio.currentTime - part.start)) : 0;
    seek.max = part ? part.length : 1;
    seek.value = elapsed;
    seek.disabled = !part || part.length <= 0;
    seek.style.setProperty('--filled', (part && part.length ? elapsed / part.length * 100 : 0) + '%');
    el('elapsed').textContent = clock(elapsed);
    el('duration').textContent = part ? clock(part.length) : '–:––';
    seek.setAttribute('aria-valuetext', part ? clock(elapsed) + ' of ' + clock(part.length) : 'Duration unavailable');
  }

  function showTransport() {
    const play = el('play');
    play.disabled = !items.length;
    el('previous').disabled = !items.length || index === 0;
    el('next').disabled = index >= items.length - 1;
    const label = wantsPlay ? 'Pause' : finished ? 'Replay station' : 'Play';
    play.setAttribute('aria-label', label);
    play.title = label;
    el('play-icon').toggleAttribute('hidden', wantsPlay);
    el('pause-icon').toggleAttribute('hidden', !wantsPlay);
  }

  function pause() {
    playAttempt++;
    wantsPlay = false;
    clearTimeout(trimTimer);
    audio.pause();
    showTransport();
  }

  function clearSource() {
    pause();
    items = [];
    index = 0;
    finished = false;
    audio.removeAttribute('src');
    audio.load();
    releaseFile?.();
    releaseFile = undefined;
    el('embed').replaceChildren();
    el('spotify').hidden = true;
    el('player').hidden = true;
  }

  function select(position) {
    pause();
    index = position;
    finished = false;
    const item = items[index];
    el('item-label').textContent = (item.kind === 'break' ? 'MIC BREAK' : 'TRACK') + ' · ' + (index + 1) + ' OF ' + items.length;
    el('item-title').textContent = item.title;
    audio.src = item.url;
    audio.load();
    showTime();
    showTransport();
    notice();
  }

  function play() {
    if (!items.length) return;
    if (finished) select(0);
    if (audio.error) select(index);
    const attempt = ++playAttempt;
    wantsPlay = true;
    notice();
    showTransport();
    // Call play in the original tap handler. The same element carries the gesture across tracks.
    audio.play().catch(error => {
      if (attempt !== playAttempt) return;
      pause();
      notice(error.name === 'NotAllowedError' ? 'Tap Play to start the audio.' : 'This item could not play. Try Play again or skip ahead.');
    });
  }

  function nextItem() {
    if (!wantsPlay || !items.length) return;
    if (index < items.length - 1) {
      select(index + 1);
      play();
    } else {
      finished = true;
      pause();
      showTime();
      notice('End of station. Press Play to hear it again.');
    }
  }

  function scheduleEnd() {
    clearTimeout(trimTimer);
    const part = windowOfItem();
    if (!wantsPlay || !part || !items[index].trimEnd || audio.paused || audio.seeking) return;
    const left = part.end - audio.currentTime;
    if (left <= .012) nextItem();
    else trimTimer = setTimeout(scheduleEnd, Math.max(40, Math.min(2147483647, left * 1000 / (audio.playbackRate || 1))));
  }

  function mediaURL(value, base, mode) {
    if (typeof value !== 'string' || !value.trim()) throw new Error('A station item is missing its audio.');
    const url = new URL(value, base);
    if (mode === 'package') {
      if (url.protocol === 'blob:') return url.href;
    } else if (mode === 'demo' || url.protocol === 'https:' || (url.protocol === 'http:' && location.protocol === 'http:')) {
      if (!url.username && !url.password) return url.href;
    }
    throw new Error('A station item has an unsupported audio address.');
  }

  function mount(manifest, base, mode) {
    if (manifest?.version !== 1 || typeof manifest.title !== 'string' || !manifest.title.trim() ||
        !Array.isArray(manifest.items) || !manifest.items.length) throw new Error('This station contains no playable schedule.');
    const entries = manifest.items.map(item => {
      if (!item || !['music', 'break'].includes(item.kind) || typeof item.title !== 'string' || !item.title.trim()) {
        throw new Error('This station contains an unreadable item.');
      }
      const trim = key => {
        if (item[key] == null) return 0;
        if (typeof item[key] !== 'number' || !Number.isFinite(item[key]) || item[key] < 0) throw new Error('This station has invalid audio timings.');
        return item[key];
      };
      return {title: item.title, kind: item.kind, url: mediaURL(item.url, base, mode), startAt: trim('startAt'), trimEnd: trim('trimEnd')};
    });
    clearSource();
    items = entries;
    stationName(manifest.title);
    el('player').hidden = false;
    select(0);
  }

  function demo() {
    const tracks = new Map(demos.map(track => [track.src.split('/').pop().replace(/\.mp3$/, ''), track]));
    const order = query.has('order') ? query.get('order').split(',') : [...tracks.keys()];
    if (order.length !== tracks.size || new Set(order).size !== tracks.size || order.some(id => !tracks.has(id))) {
      throw new Error('This station link has an invalid track order.');
    }
    const list = order.map(id => tracks.get(id));
    mount({version: 1, title: query.get('title')?.trim() || 'Juice J FM', items: list.map(track => ({
      kind: 'music', title: track.name, url: '../' + track.src
    }))}, location.href, 'demo');
  }

  function spotify(id) {
    if (!/^[A-Za-z0-9]{22}$/.test(id)) throw new Error('This link contains an invalid Spotify playlist ID.');
    stationName(query.get('title')?.trim() || 'Juice J FM');
    const frame = document.createElement('iframe');
    frame.title = 'Spotify playlist player';
    frame.src = 'https://open.spotify.com/embed/playlist/' + id + '?utm_source=generator&theme=0';
    frame.height = '352';
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    el('embed').replaceChildren(frame);
    el('spotify-link').href = 'https://open.spotify.com/playlist/' + id;
    el('spotify').hidden = false;
  }

  async function fromLink() {
    const token = ++sourceRequest;
    try {
      if (query.has('s')) {
        const id = query.get('s');
        if (!/^[\w-]{1,200}$/.test(id)) throw new Error('This station link is invalid.');
        if (!window.JUICE_STATION_API) throw new Error('Shared station hosting is unavailable. You can still open a station file.');
        const address = new URL(window.JUICE_STATION_API.replace(/\/+$/, '') + '/stations/' + encodeURIComponent(id), location.href);
        request = new AbortController();
        notice('Tuning in…');
        const response = await fetch(address, {signal: request.signal, credentials: 'omit'});
        if (!response.ok) throw new Error(response.status === 404 || response.status === 410 ? 'This station link has expired or could not be found.' : 'Could not load this station. Try opening the link again.');
        const manifest = await response.json();
        if (token === sourceRequest) mount(manifest, response.url || address.href, 'remote');
      } else if (query.has('spotify')) spotify(query.get('spotify'));
      else demo();
    } catch (error) {
      if (token === sourceRequest) notice(error instanceof TypeError || error instanceof SyntaxError ? 'Could not read this station. Check the link and try again.' : error.message);
    }
  }

  el('file').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    const token = ++sourceRequest;
    request?.abort();
    event.target.value = '';
    notice('Opening station file…');
    let station;
    try {
      station = await window.JuiceStationPackage.unpack(file);
      if (token !== sourceRequest) return;
      mount(station, location.href, 'package');
      releaseFile = station.release;
      station = undefined;
    } catch (error) {
      if (token === sourceRequest) notice('Could not open this station file. ' + (error.message || 'Please try again.'));
    } finally {
      station?.release();
    }
  });

  el('play').addEventListener('click', () => wantsPlay ? pause() : play());
  for (const [id, step] of [['previous', -1], ['next', 1]]) {
    el(id).addEventListener('click', () => {
      const resume = wantsPlay;
      const position = index + step;
      if (position < 0 || position >= items.length) return;
      select(position);
      if (resume) play();
    });
  }
  seek.addEventListener('input', () => {
    const part = windowOfItem();
    if (!part) return;
    audio.currentTime = part.start + Number(seek.value);
    if (audio.currentTime < part.end) finished = false;
    showTime();
    showTransport();
    scheduleEnd();
  });
  audio.addEventListener('loadedmetadata', () => {
    const part = windowOfItem();
    if (part && part.start > 0) audio.currentTime = part.start;
    showTime();
    scheduleEnd();
  });
  audio.addEventListener('timeupdate', () => {
    showTime();
    const part = windowOfItem();
    if (wantsPlay && part && items[index].trimEnd && audio.currentTime >= part.end) nextItem();
  });
  for (const event of ['playing', 'seeked', 'ratechange']) audio.addEventListener(event, scheduleEnd);
  audio.addEventListener('pause', () => {
    // Ignore queued pause events from switching the shared element to the next item.
    if (audio.paused && !audio.ended && wantsPlay) pause();
  });
  audio.addEventListener('ended', () => { if (audio.ended) nextItem(); });
  audio.addEventListener('error', () => {
    if (!items.length || !audio.error) return;
    pause();
    notice('This item could not load. Try Play again' + (index < items.length - 1 ? ' or skip ahead.' : '.'));
  });
  window.addEventListener('pagehide', event => { if (!event.persisted) releaseFile?.(); });
  fromLink();
})();
