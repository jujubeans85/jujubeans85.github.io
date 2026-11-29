import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import test from 'node:test';
import worker from '../worker/index.js';

const service = 'https://stations.example.test';
const owner = { 'oai-authenticated-user-email': 'Host@example.test', 'oai-authenticated-user-id': 'host-id' };

class MemoryBucket {
  objects = new Map();

  #metadata(object) {
    const { key, size, etag, httpEtag, uploaded, httpMetadata, customMetadata } = object;
    return {
      key, size, etag, httpEtag, uploaded, httpMetadata, customMetadata,
      writeHttpMetadata(headers) {
        if (httpMetadata?.contentType) headers.set('Content-Type', httpMetadata.contentType);
        if (httpMetadata?.cacheControl) headers.set('Cache-Control', httpMetadata.cacheControl);
      },
    };
  }

  async put(key, value, options = {}) {
    if (this.beforePut) await this.beforePut(key);
    // Read the request before committing. A truncated or rejected stream must leave the key untouched.
    const bytes = new Uint8Array(await new Response(value).arrayBuffer());
    const current = this.objects.get(key);
    const condition = options.onlyIf;
    const none = condition instanceof Headers ? condition.get('If-None-Match') : condition?.etagDoesNotMatch;
    if (current && (none === '*' || none === current.etag || none === current.httpEtag)) return null;
    const match = condition instanceof Headers ? condition.get('If-Match') : condition?.etagMatches;
    if (match && match !== current?.etag && match !== current?.httpEtag) return null;
    const etag = createHash('md5').update(bytes).digest('hex');
    const entry = { key, bytes, size: bytes.length, etag, httpEtag: '"' + etag + '"',
      uploaded: new Date(), httpMetadata: options.httpMetadata ?? {}, customMetadata: options.customMetadata ?? {} };
    this.objects.set(key, entry);
    return this.#metadata(entry);
  }

  async head(key) {
    const value = this.objects.get(key);
    return value ? this.#metadata(value) : null;
  }

  async list({prefix = '', limit = 1000} = {}) {
    const matching = [...this.objects.keys()].filter(key => key.startsWith(prefix)).sort();
    return {
      objects: matching.slice(0, limit).map(key => this.#metadata(this.objects.get(key))),
      truncated: matching.length > limit,
    };
  }

  async get(key, { range } = {}) {
    const object = this.objects.get(key);
    if (!object) return null;
    if (range instanceof Headers) {
      const parts = /^bytes=(\d*)-(\d*)$/.exec(range.get('Range') ?? '');
      range = undefined;
      if (parts) {
        if (!parts[1]) range = { suffix: Number(parts[2]) };
        else {
          range = { offset: Number(parts[1]) };
          if (parts[2]) range.length = Number(parts[2]) - range.offset + 1;
        }
      }
    }
    const start = range?.suffix == null ? range?.offset ?? 0 : Math.max(0, object.size - range.suffix);
    const end = range?.length == null ? object.size : Math.min(start + range.length, object.size);
    const response = new Response(object.bytes.slice(start, end));
    return {
      ...this.#metadata(object), range: range ? {offset: start, length: end - start} : undefined,
      body: response.body, text: () => response.text(), json: () => response.json(),
      arrayBuffer: () => response.arrayBuffer(), blob: () => response.blob(),
    };
  }

  async delete(key) {
    for (const item of Array.isArray(key) ? key : [key]) this.objects.delete(item);
  }
}

function radio(bucket = new MemoryBucket()) {
  const env = { OWNER_EMAIL: 'host@example.test', BUCKET: bucket };
  const secret = randomBytes(32).toString('hex');
  const pair = createHash('sha256').update(secret).digest('hex');
  const auth = { Authorization: 'Bearer ' + secret };
  const call = (path, options) => worker.fetch(new Request(new URL(path, service), options), env, {waitUntil() {}});
  function approve(who = owner, origin = service) {
    return call('/authorize', { method: 'POST', headers: { ...who, Origin: origin }, body: new URLSearchParams({ pair }) });
  }
  function create(items, token = auth) {
    return call('/stations', {
      method: 'POST', headers: { ...token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Late relay', items }),
    });
  }
  function upload(id, index, bytes, token = auth, type = 'audio/mpeg') {
    return call('/stations/' + id + '/audio/' + index, {
      method: 'PUT', headers: { ...token, 'Content-Type': type, 'Content-Length': String(bytes.length) }, body: bytes,
    });
  }
  const publish = (id, token = auth) => call('/stations/' + id + '/publish', {method: 'POST', headers: token});
  const cancel = (id, token = auth) => call('/stations/' + id, {method: 'DELETE', headers: token});
  return { call, approve, create, upload, publish, cancel, pair, auth, bucket };
}

const music = { kind: 'music', title: 'Track A', size: 8, type: 'audio/mpeg', startAt: 0.25 };
const voice = { kind: 'break', title: 'Host break', size: 4, type: 'audio/mpeg' };
const songBytes = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]);
const voiceBytes = Uint8Array.from([8, 9, 10, 11]);
const listenerHeaders = { Origin: 'https://jujubeans85.github.io' };

async function assertOk(response) {
  assert.equal(response.ok, true, 'wanted success, got ' + response.status + ' ' + await response.clone().text());
}
async function assertClientError(response) {
  assert.ok(response.status >= 400 && response.status < 500, 'wanted client error, got ' + response.status);
}

test('a browser booth can preflight an authenticated cross-origin upload', async () => {
  const r = radio();
  await assertOk(await r.call('/health'));
  const preflight = await r.call('/stations', {method: 'OPTIONS', headers: {
    ...listenerHeaders,
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'authorization, content-type',
  }});
  await assertOk(preflight);
  assert.ok(['*', listenerHeaders.Origin].includes(preflight.headers.get('Access-Control-Allow-Origin')));
  assert.match(preflight.headers.get('Access-Control-Allow-Methods') ?? '', /\bPOST\b/i);
  const allowed = preflight.headers.get('Access-Control-Allow-Headers') ?? '';
  assert.match(allowed, /\bauthorization\b/i);
  assert.match(allowed, /\bcontent-type\b/i);
});

test('only a signed-in owner can pair a booth, and a foreign origin cannot approve it', async () => {
  const r = radio();
  assert.equal((await r.call('/session', {headers: r.auth})).status, 401);
  await assertClientError(await r.create([music], {}));
  await assertClientError(await r.approve({ 'oai-authenticated-user-id': 'visitor', 'oai-authenticated-user-email': 'other@example.test' }));
  await assertClientError(await r.approve(owner, 'https://other.example.test'));
  await assertClientError(await r.approve({}));
  assert.equal((await r.call('/session', {headers: r.auth})).status, 401);

  const form = await r.call('/authorize?pair=' + r.pair, {headers: owner});
  await assertOk(form);
  assert.match(await form.text(), /<form\b/i);
  assert.equal((await r.call('/session', {headers: r.auth})).status, 401);
  const confirmation = await r.approve();
  assert.ok(confirmation.status >= 200 && confirmation.status < 400);
  await assertOk(await r.call('/session', {headers: r.auth}));
  assert.equal((await r.call('/session', {headers: {Authorization: 'Bearer ' + r.pair}})).status, 401);
});

test('drafts stay private until all files are present, then play anonymously and stay immutable', async () => {
  const r = radio();
  await r.approve();
  const result = await r.create([music, voice]);
  await assertOk(result);
  const {id} = await result.json();
  assert.match(id, /^[\da-f-]{36}$/);
  const station = '/stations/' + id;
  await assertClientError(await r.call(station));
  await assertClientError(await r.upload(id, 0, songBytes, {}));
  await assertOk(await r.upload(id, 0, songBytes));
  await assertClientError(await r.call(station + '/audio/0'));
  await assertClientError(await r.call(station + '/audio/0', {method: 'HEAD'}));
  await assertClientError(await r.publish(id));
  await assertClientError(await r.call(station));
  await assertOk(await r.upload(id, 1, voiceBytes));
  await assertClientError(await r.publish(id, {}));
  await assertOk(await r.publish(id));
  const manifest = await r.call(station, {headers: listenerHeaders});
  await assertOk(manifest);
  assert.ok(['*', listenerHeaders.Origin].includes(manifest.headers.get('Access-Control-Allow-Origin')));
  const edition = await manifest.json();
  assert.equal(edition.version, 1);
  assert.equal(edition.title, 'Late relay');
  assert.deepEqual(edition.items.map(i => [i.kind, i.title]), [['music', 'Track A'], ['break', 'Host break']]);
  assert.equal(edition.items[0].startAt, 0.25);
  const media = new URL(edition.items[0].url, service);
  assert.equal(media.pathname, station + '/audio/0');
  const head = await r.call(media, {method: 'HEAD'});
  await assertOk(head);
  assert.equal(head.headers.get('Content-Length'), '8');
  assert.equal(head.headers.get('Accept-Ranges'), 'bytes');
  assert.equal(await head.text(), '');

  for (const [range, first, last] of [['bytes=2-4', 2, 4], ['bytes=5-', 5, 7], ['bytes=-3', 5, 7], ['bytes=3-99', 3, 7]]) {
    const part = await r.call(media, {headers: {Range: range}});
    assert.equal(part.status, 206, range);
    assert.equal(part.headers.get('Content-Range'), 'bytes ' + first + '-' + last + '/8', range);
    assert.equal(part.headers.get('Content-Length'), String(last - first + 1), range);
    assert.deepEqual(new Uint8Array(await part.arrayBuffer()), songBytes.slice(first, last + 1), range);
  }
  const invalid = await r.call(media, {headers: {Range: 'bytes=8-'}});
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('Content-Range'), 'bytes */8');

  await assertClientError(await r.upload(id, 0, new Uint8Array(8).fill(42)));
  const audio = await r.call(media);
  await assertOk(audio);
  assert.equal(audio.headers.get('Content-Type'), 'audio/mpeg');
  assert.deepEqual(new Uint8Array(await audio.arrayBuffer()), songBytes);
});

test('invalid station inputs and bad uploads cannot produce a partial edition', async () => {
  const r = radio();
  await r.approve();
  for (const items of [[], [{...music, size: -1}], [{...voice, type: 'text/html'}], [{...music, kind: 'page'}], [{...music, size: 91 * 1024 * 1024}]]) {
    await assertClientError(await r.create(items));
  }
  const creation = await r.create([music]);
  await assertOk(creation);
  const {id} = await creation.json();
  await assertClientError(await r.upload(id, 1, songBytes));
  await assertClientError(await r.upload(id, 0, songBytes.slice(0, 7)));
  await assertClientError(await r.publish(id));
  await assertClientError(await r.call('/stations/' + id));
  await assertOk(await r.upload(id, 0, songBytes));
  await assertOk(await r.publish(id));
});

test('short or overflowing chunked uploads cannot occupy an audio slot', async t => {
  for (const fixed of [false, true]) {
    await t.test(fixed ? 'Worker fixed-length stream' : 'standard stream', async t => {
      const original = Object.getOwnPropertyDescriptor(globalThis, 'FixedLengthStream');
      const seen = [];
      class TestFixedLengthStream extends TransformStream {
        constructor(size) {
          let length = 0;
          super({
            transform(chunk, controller) {
              length += chunk.byteLength;
              if (length > size) throw new RangeError('Stream is too long');
              controller.enqueue(chunk);
            },
            flush() {
              if (length !== size) throw new RangeError('Stream is too short');
            },
          });
          seen.push(size);
        }
      }
      Object.defineProperty(globalThis, 'FixedLengthStream', {
        configurable: true, value: fixed ? TestFixedLengthStream : undefined,
      });
      t.after(() => {
        if (original) Object.defineProperty(globalThis, 'FixedLengthStream', original);
        else delete globalThis.FixedLengthStream;
      });
      const r = radio();
      await r.approve();
      const {id} = await (await r.create([music])).json();
      const url = '/stations/' + id + '/audio/0';
      function sendChunks(chunks, length) {
        const headers = {...r.auth, 'Content-Type': music.type};
        if (length !== undefined) headers['Content-Length'] = String(length);
        const body = new ReadableStream({
          start(controller) {
            for (const chunk of chunks) controller.enqueue(chunk);
            controller.close();
          },
        });
        return r.call(url, {method: 'PUT', headers, body, duplex: 'half'});
      }
      for (const header of [undefined, songBytes.length]) {
        for (const length of [7, 9]) {
          const response = await sendChunks([songBytes.subarray(0, 3), new Uint8Array(length - 3)], header);
          assert.equal(response.status, 400);
          await assertClientError(await r.publish(id));
        }
      }
      await assertOk(await sendChunks([songBytes.subarray(0, 3), songBytes.subarray(3)]));
      await assertOk(await r.publish(id));
      assert.deepEqual(new Uint8Array(await (await r.call(url)).arrayBuffer()), songBytes);
      if (fixed) assert.deepEqual(seen, Array(5).fill(music.size));
    });
  }
});

test('competing writes select one intact track and repeat publication returns the same station', {timeout: 5000}, async () => {
  const r = radio();
  await r.approve();
  const {id} = await (await r.create([music])).json();
  const barrier = Promise.withResolvers();
  let writers = 0;
  r.bucket.beforePut = async key => {
    if (!key.startsWith('audio/')) return;
    if (++writers === 2) barrier.resolve();
    await barrier.promise;
  };
  const other = Uint8Array.from(songBytes, n => 25 - n);
  for (const response of await Promise.all([r.upload(id, 0, songBytes), r.upload(id, 0, other)])) await assertOk(response);
  assert.equal(writers, 2);
  for (const result of await Promise.all([r.publish(id), r.publish(id)])) {
    await assertOk(result);
    assert.equal((await result.json()).id, id);
  }
  const path = '/stations/' + id + '/audio/0';
  const before = new Uint8Array(await (await r.call(path)).arrayBuffer());
  assert.ok(Buffer.from(before).equals(songBytes) || Buffer.from(before).equals(other));
  await assertOk(await r.publish(id));
  assert.deepEqual(new Uint8Array(await (await r.call(path)).arrayBuffer()), before);
});

test('only the draft owner may discard it; repeating a discard leaves it private', async () => {
  const r = radio();
  const other = radio(r.bucket);
  await Promise.all([r.approve(), other.approve()]);
  const {id} = await (await r.create([music])).json();
  await assertOk(await r.upload(id, 0, songBytes));
  await assertClientError(await r.cancel(id, {}));
  await assertClientError(await other.cancel(id));
  await assertOk(await r.cancel(id));
  await assertOk(await r.cancel(id));
  await assertClientError(await r.publish(id));
  await assertClientError(await r.upload(id, 0, songBytes));
  await assertClientError(await r.call('/stations/' + id));
  await assertClientError(await r.call('/stations/' + id + '/audio/0'));

  const published = await (await r.create([music])).json();
  await assertOk(await r.upload(published.id, 0, songBytes));
  await assertOk(await r.publish(published.id));
  assert.equal((await r.cancel(published.id)).status, 409);
  assert.deepEqual(new Uint8Array(await (await r.call('/stations/' + published.id + '/audio/0')).arrayBuffer()), songBytes);
});

test('simultaneous discard and publish agree on a single final state', async () => {
  for (const publishFirst of [true, false]) {
    const r = radio();
    await r.approve();
    const {id} = await (await r.create([music])).json();
    await assertOk(await r.upload(id, 0, songBytes));
    let publishResult;
    let cancelResult;
    if (publishFirst) [publishResult, cancelResult] = await Promise.all([r.publish(id), r.cancel(id)]);
    else [cancelResult, publishResult] = await Promise.all([r.cancel(id), r.publish(id)]);
    const path = '/stations/' + id;
    assert.notEqual(publishResult.ok, cancelResult.ok);
    if (publishResult.ok) {
      assert.equal(cancelResult.status, 409);
      await assertOk(await r.call(path));
      assert.deepEqual(new Uint8Array(await (await r.call(path + '/audio/0')).arrayBuffer()), songBytes);
      await assertOk(await r.publish(id));
    } else {
      await assertClientError(publishResult);
      await assertClientError(await r.call(path));
      await assertClientError(await r.call(path + '/audio/0'));
      await assertOk(await r.cancel(id));
    }
  }
});
