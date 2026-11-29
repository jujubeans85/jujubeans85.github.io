(() => {
  'use strict';

  const api = window.JUICE_STATION_API;
  const storageKey = 'jjfm.publisher.' + api;
  const maxItemBytes = 90 * 1024 * 1024;
  let pageSecret;

  function hex(bytes) {
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function publisherSecret() {
    if (pageSecret) return pageSecret;
    try { pageSecret = sessionStorage.getItem(storageKey); } catch {}
    if (!/^[a-f0-9]{64}$/.test(pageSecret || '')) {
      pageSecret = hex(crypto.getRandomValues(new Uint8Array(32)));
      try { sessionStorage.setItem(storageKey, pageSecret); } catch {}
    }
    return pageSecret;
  }

  function pause(ms, signal) {
    return new Promise((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(new DOMException('Publishing cancelled.', 'AbortError'));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', abort);
        resolve();
      }, ms);
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, {once: true});
    });
  }

  function call(path, secret, signal, options = {}) {
    return fetch(api + path, {
      ...options, cache: 'no-store', redirect: 'error', credentials: 'omit', signal,
      headers: {...options.headers, Authorization: 'Bearer ' + secret},
    });
  }

  async function check(response) {
    if (response.ok) return response;
    const details = await response.json().catch(() => ({}));
    throw new Error(typeof details.error === 'string' ? details.error : 'Station hosting returned ' + response.status + '.');
  }

  async function authorize(secret, progress, signal) {
    const status = () => call('/session', secret, signal);
    const first = await status();
    if (first.ok) return;
    if (first.status !== 401) await check(first);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
    const approve = new URL('/authorize', api);
    const pair = hex(new Uint8Array(hash));
    approve.searchParams.set('pair', pair);
    const deadline = Date.now() + 5 * 60 * 1000;
    progress('Open Approve publishing and match booth code ' + pair.slice(-6).toUpperCase() + '. Then return here.', approve.href);
    while (Date.now() < deadline) {
      await pause(document.hidden ? 3500 : 1500, signal);
      const response = await status();
      if (response.ok) return;
      if (response.status !== 401) await check(response);
    }
    throw new Error('Approval timed out. Choose Create listener link to try again.');
  }

  async function publish(station, progress = () => {}, signal) {
    if (!Array.isArray(station?.items) || !station.items.length) throw new Error('Add audio to this station first.');
    const files = [];
    const items = [];
    for (const item of station.items) {
      signal?.throwIfAborted();
      const blob = item.blob ?? await window.JuiceStationPackage.demoBlob(item.demo);
      if (!(blob instanceof Blob) || !blob.size) throw new Error('This station contains an empty recording.');
      if (blob.size > maxItemBytes) throw new Error('One recording exceeds 90 MiB. Use a smaller copy or send the station file.');
      const type = await window.JuiceStationPackage.audioType(blob);
      items.push({title: item.title, kind: item.kind, type, size: blob.size, startAt: item.startAt, trimEnd: item.trimEnd});
      files.push(blob);
    }
    const secret = publisherSecret();
    progress('Checking publishing access…');
    await authorize(secret, progress, signal);
    progress('Creating the station…');
    const response = await check(await call('/stations', secret, signal, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({title: station.title, items}),
    }));
    const {id} = await response.json();
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(id)) throw new Error('Station hosting returned an invalid identifier.');
    const path = '/stations/' + id;
    try {
      for (let i = 0; i < files.length; i++) {
        progress('Uploading ' + (i + 1) + ' of ' + files.length + ' · ' + items[i].title);
        await check(await call(path + '/audio/' + i, secret, signal, {
          method: 'PUT', headers: {'Content-Type': items[i].type}, body: files[i],
        }));
      }
      progress('Finishing the listener link…');
      await check(await call(path + '/publish', secret, signal, {method: 'POST'}));
    } catch (error) {
      // The service only discards incomplete uploads. A completed edition stays playable
      // even if its final confirmation was lost in transit.
      const cleanup = new AbortController();
      const timeout = setTimeout(() => cleanup.abort(), 5000);
      try { await call(path, secret, cleanup.signal, {method: 'DELETE'}); }
      catch {} finally { clearTimeout(timeout); }
      throw error;
    }
    const listener = new URL(window.JUICE_LISTENER_URL);
    listener.searchParams.set('s', id);
    return listener.href;
  }

  window.JuiceStationPublisher = Object.freeze({publish});
})();
