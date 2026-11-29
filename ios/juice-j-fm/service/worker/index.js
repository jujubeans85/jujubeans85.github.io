const HEX = /^[a-f0-9]{64}$/;
const MAX_TRACKS = 250;
const MAX_AUDIO_BYTES = 90 * 1024 * 1024;
const MAX_STATION_BYTES = 4 * 1024 ** 3;
const WEEK = 7 * 24 * 60 * 60 * 1000;
const IMMUTABLE = 'public, max-age=31536000, immutable';
const CREATE_ONLY = {etagDoesNotMatch: '*'};
const audioKey = (id, index) => `audio/${id}/${index}`;
const draftKey = id => `draft/${id}`;
const liveKey = id => `live/${id}`;

class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function fail(status, message) { throw new Problem(status, message); }
function json(value, status = 200, extra = {}) {
  return new Response(JSON.stringify(value), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra}});
}
function method(request, allowed) {
  if (!allowed.includes(request.method)) fail(405, 'Method not allowed.');
}
async function readText(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) fail(400, 'Request body required.');
  const chunks = [];
  let length = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) { await reader.cancel(); fail(413, 'Request is too large.'); }
    chunks.push(value);
  }
  return new Blob(chunks).text();
}
async function readJSON(bucket, key) {
  const obj = await bucket.get(key);
  return obj ? obj.json() : null;
}
async function sha256(value) {
  const result = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(result), b => b.toString(16).padStart(2,'0')).join('');
}
async function requireSession(request, env) {
  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '')?.[1];
  if (!token) fail(401, 'Connect this booth to publish.');
  const hash = await sha256(token);
  const record = await readJSON(env.BUCKET, `pair/${hash}`);
  if (!record || record.expiresAt <= Date.now()) fail(401, 'Connect this booth to publish.');
  return {hash, expiresAt: record.expiresAt};
}
function page(title, body, status = 200) {
  return new Response(`<!doctype html><html lang="en-AU"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${title} · Juice J FM</title><style>*{box-sizing:border-box}body{background:#241b1d;color:#fff9ef;margin:0;padding:24px;min-height:100svh;display:grid;place-items:center;font:17px/1.5 system-ui,sans-serif}main{max-width:30rem}h1{font-size:clamp(32px,8vw,46px);letter-spacing:-.055em;line-height:1.05}b{color:#ffb59f}button,a{display:inline-block;border:0;border-radius:999px;padding:.8em 1.35em;background:#ffb59f;color:#321c1b;font:inherit;font-weight:720;cursor:pointer;text-decoration:none}small{font-size:.85rem;color:#dbcac6}</style><main><b>Juice J FM</b><h1>${title}</h1>${body}</main></html>`, {status, headers: {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}
async function authorize(request, env, url) {
  method(request, ['GET','POST']);
  const isPost = request.method === 'POST';
  if (isPost && request.headers.get('Origin') !== url.origin) fail(403, 'Open this confirmation on the station site.');
  if (isPost && (request.headers.get('Content-Type') || '').split(';')[0] !== 'application/x-www-form-urlencoded') fail(415, 'A confirmation form is required.');
  const pair = isPost ? new URLSearchParams(await readText(request, 256)).get('pair') : url.searchParams.get('pair');
  if (!pair || !HEX.test(pair)) fail(400, 'Open the connection link from your booth.');
  const owner = (env.OWNER_EMAIL || '').trim().toLowerCase();
  if (!owner) fail(503, 'Publisher is not configured.');
  const email = (request.headers.get('oai-authenticated-user-email') || '').trim().toLowerCase();
  const identity = request.headers.get('oai-authenticated-user-id');
  if (!identity || !email) {
    if (isPost) fail(401, 'Sign in to connect your booth.');
    const returnTo = encodeURIComponent(`/authorize?pair=${pair}`);
    return page('Connect your booth', `<p>Sign in with the station owner’s ChatGPT account to publish from this browser.</p><a target="_top" href="/signin-with-chatgpt?return_to=${returnTo}">Sign in with ChatGPT</a>`);
  }
  if (email !== owner) return page('Owner access only', '<p>Use the station owner’s ChatGPT account to connect this booth.</p>', 403);
  if (!isPost) return page('Connect this booth?', `<p>Only approve if you just chose to publish in your own Juice J FM booth. This gives that booth permission to publish stations for seven days.</p><p><small>Booth code ${pair.slice(-6).toUpperCase()}</small></p><form method="post" action="/authorize"><input type="hidden" name="pair" value="${pair}"><button>Connect my booth</button></form>`);
  await env.BUCKET.put(`pair/${pair}`, JSON.stringify({expiresAt: Date.now() + WEEK}));
  return page('Booth connected', '<p>Return to the booth to finish sharing your station. You can close this tab.</p>');
}
function title(value, name) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 240) fail(400, `Invalid ${name} title.`);
  return value.trim();
}
function mime(value) {
  const type = typeof value === 'string' ? value.split(';')[0].trim().toLowerCase() : '';
  if (!/^audio\/[a-z0-9][a-z0-9.+-]{0,66}$/.test(type) && !['application/ogg','application/octet-stream'].includes(type)) fail(415, 'An audio file is required.');
  return type;
}
function stationInput(data) {
  if (!data || !Array.isArray(data.items) || !data.items.length || data.items.length > MAX_TRACKS) fail(400, `A station needs 1–${MAX_TRACKS} items.`);
  let total = 0;
  const items = data.items.map(item => {
    if (!item || !['music','break'].includes(item.kind)) fail(400, 'Unknown station item.');
    if (!Number.isSafeInteger(item.size) || item.size <= 0) fail(400, 'Invalid audio size.');
    if (item.size > MAX_AUDIO_BYTES) fail(413, 'Each audio file must be 90 MiB or smaller.');
    total += item.size;
    const output = {kind:item.kind, title:title(item.title, 'item'), type:mime(item.type), size:item.size};
    for (const field of ['startAt','trimEnd']) {
      if (item[field] === undefined) continue;
      if (typeof item[field] !== 'number' || !Number.isFinite(item[field]) || item[field] < 0 || item[field] > 604800) fail(400, 'Invalid audio trim.');
      output[field] = item[field];
    }
    return output;
  });
  if (total > MAX_STATION_BYTES) fail(413, 'A station must be 4 GiB or smaller.');
  return {title:title(data.title,'station'), items};
}
async function createStation(request, env, session) {
  if ((request.headers.get('Content-Type') || '').split(';')[0] !== 'application/json') fail(415, 'Station metadata must be JSON.');
  let input;
  const body = await readText(request, 384 * 1024);
  try { input = JSON.parse(body); } catch { fail(400, 'Invalid station JSON.'); }
  const station = stationInput(input);
  const id = crypto.randomUUID();
  await env.BUCKET.put(draftKey(id), JSON.stringify({...station, owner:session.hash}), {onlyIf: CREATE_ONLY});
  return json({id}, 201);
}
async function getDraft(bucket, id, session) {
  const draft = await readJSON(bucket, draftKey(id));
  if (!draft || draft.owner !== session.hash) fail(404, 'Station not found.');
  return draft;
}
async function upload(request, bucket, id, index, session) {
  const draft = await getDraft(bucket, id, session);
  const item = draft.items[index];
  if (!item) fail(404, 'Item not found.');
  if (await bucket.head(liveKey(id))) fail(409, 'This station is closed to uploads.');
  if (!request.body || mime(request.headers.get('Content-Type')) !== item.type) fail(415, 'Uploaded audio type does not match the station.');
  const lengthHeader = request.headers.get('Content-Length');
  if (lengthHeader !== null && (!/^\d+$/.test(lengthHeader) || Number(lengthHeader) !== item.size)) fail(400, 'Uploaded audio length does not match the station.');
  const key = audioKey(id, index);
  // Create-only objects keep concurrent retries and published snapshots immutable.
  if (await bucket.head(key)) return json({uploaded:true});
  let written = 0;
  let wrongSize = false;
  const checked = request.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      written += chunk.byteLength;
      if (written > item.size) { wrongSize = true; throw new Error('Excess audio bytes'); }
      controller.enqueue(chunk);
    },
    flush() {
      if (written !== item.size) { wrongSize = true; throw new Error('Missing audio bytes'); }
    }
  }));
  // R2 requires a stream with a known byte length. FixedLengthStream is provided by Workers.
  const fixed = typeof FixedLengthStream === 'function' ? new FixedLengthStream(item.size) : null;
  const stop = new AbortController();
  const transfer = fixed ? checked.pipeTo(fixed.writable, {signal:stop.signal}) : null;
  transfer?.catch(() => {}); // Storage may reject an overlapping upload before consuming its body.
  try {
    const stored = await bucket.put(key, fixed?.readable || checked, {onlyIf:CREATE_ONLY, httpMetadata:{contentType:item.type}});
    if (stored && transfer) await transfer;
  } catch (error) {
    if (wrongSize) fail(400, 'Uploaded audio length does not match the station.');
    throw error;
  } finally {
    stop.abort();
  }
  // A cancellation may have cleaned the draft while this stream was still arriving.
  const terminal = await readJSON(bucket,liveKey(id));
  if (terminal?.cancelled) {
    await bucket.delete(key);
    fail(409, 'This draft was cancelled.');
  }
  return json({uploaded:true});
}
async function cancelDraft(bucket,id,session) {
  const draft = await getDraft(bucket,id,session);
  // Publish and cancel contend on one create-only marker. Only the cancel winner may remove audio.
  const marker = await bucket.put(liveKey(id),JSON.stringify({cancelled:true}),{onlyIf:CREATE_ONLY});
  if (!marker && !(await readJSON(bucket,liveKey(id)))?.cancelled) fail(409, 'Published stations cannot be cancelled.');
  await bucket.delete(draft.items.map((_,index) => audioKey(id,index)));
  return json({cancelled:true});
}
async function publish(bucket, id, session) {
  const draft = await getDraft(bucket, id, session);
  const terminal = await readJSON(bucket,liveKey(id));
  if (terminal?.cancelled) fail(409, 'This draft was cancelled.');
  if (terminal) return json({id});
  const uploaded = await bucket.list({prefix:`audio/${id}/`, limit:1000});
  const sizes = new Map(uploaded.objects.map(obj => [obj.key, obj.size]));
  if (draft.items.some((item, i) => sizes.get(audioKey(id, i)) !== item.size)) fail(409, 'Upload every audio file before publishing.');
  // This marker is written last. The reader sees either the complete station or a 404.
  const snapshot = {version:1,title:draft.title,items:draft.items};
  const marker = await bucket.put(liveKey(id), JSON.stringify(snapshot), {onlyIf:CREATE_ONLY});
  if (!marker && (await readJSON(bucket,liveKey(id)))?.cancelled) fail(409, 'This draft was cancelled.');
  return json({id});
}
function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  // Clamp offsets before converting to Number so even huge valid decimal offsets stay exact.
  const limited = digits => Math.min(size, Number(digits));
  const first = match[1] ? limited(match[1]) : size - limited(match[2]);
  const last = match[1] && match[2] ? Math.min(size - 1,limited(match[2])) : size - 1;
  return first < size && last >= first ? {offset:first, length:last - first + 1} : null;
}
async function readAudio(request, bucket, id, index, station) {
  const item = station.items[index];
  if (!item) fail(404, 'Item not found.');
  const key = audioKey(id,index);
  const etag = `"${id}-${index}"`;
  const headers = new Headers({'Content-Type':item.type,'Accept-Ranges':'bytes','Cache-Control':IMMUTABLE, ETag:etag, 'Content-Security-Policy':"default-src 'none'; sandbox"});
  const rangeHeader = request.headers.get('Range');
  const ifRange = request.headers.get('If-Range');
  let range;
  if (rangeHeader !== null && (!ifRange || ifRange === etag)) {
    range = byteRange(rangeHeader, item.size);
    if (!range) {
      headers.set('Content-Range', `bytes */${item.size}`);
      return new Response(null, {status:416,headers});
    }
    headers.set('Content-Range',`bytes ${range.offset}-${range.offset+range.length-1}/${item.size}`);
  }
  headers.set('Content-Length',String(range ? range.length : item.size));
  const status = range ? 206 : 200;
  if (request.method === 'HEAD') return new Response(null, {status, headers});
  const audio = await bucket.get(key, range ? {range} : undefined);
  if (!audio) fail(404, 'Audio not found.');
  return new Response(audio.body, {status, headers});
}
async function route(request, env, url) {
  if (url.pathname === '/authorize') return authorize(request,env,url);
  if (request.method === 'OPTIONS') return new Response(null, {status:204, headers:{'Access-Control-Allow-Methods':'GET, HEAD, POST, PUT, DELETE, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type, Range, If-Range','Access-Control-Max-Age':'86400'}});
  if (url.pathname === '/health') {
    method(request, ['GET','HEAD']);
    const ready = Boolean(env.BUCKET && env.OWNER_EMAIL);
    return json({ok:ready}, ready ? 200 : 503);
  }
  if (url.pathname === '/') {
    method(request,['GET','HEAD']);
    return page('Juice J FM', '<p>Open a station link from your host to tune in.</p>');
  }
  if (url.pathname === '/session') {
    method(request,['GET']);
    const session = await requireSession(request,env);
    return json({approved:true,expiresAt:session.expiresAt});
  }
  if (url.pathname === '/stations') {
    method(request,['POST']);
    return createStation(request,env,await requireSession(request,env));
  }
  const match = /^\/stations\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})(?:\/(publish)|\/audio\/(0|[1-9]\d{0,2}))?$/.exec(url.pathname);
  if (!match) fail(404, 'Station not found.');
  const [,id,finalize,order] = match;
  if (finalize) {
    method(request,['POST']);
    return publish(env.BUCKET,id,await requireSession(request,env));
  }
  if (order === undefined && request.method === 'DELETE') return cancelDraft(env.BUCKET,id,await requireSession(request,env));
  if (order !== undefined && request.method === 'PUT') return upload(request,env.BUCKET,id,Number(order),await requireSession(request,env));
  method(request,['GET','HEAD']);
  const station = await readJSON(env.BUCKET,liveKey(id));
  if (!station || station.cancelled) fail(404, 'Station not found.');
  if (order !== undefined) return readAudio(request,env.BUCKET,id,Number(order),station);
  const items = station.items.map((item,i) => ({...item,url:new URL(`/stations/${id}/audio/${i}`,url.origin).href}));
  return json({...station,items},200,{'Cache-Control':IMMUTABLE});
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let response;
    try {
      response = await route(request,env,url);
    } catch (e) {
      response = e instanceof Problem ? json({error:e.message},e.status) : json({error:'Station storage is temporarily unavailable.'},503);
      if (!(e instanceof Problem)) console.error('Station storage failure',e?.name || 'Error');
    }
    response.headers.set('X-Content-Type-Options','nosniff');
    response.headers.set('Referrer-Policy','no-referrer');
    if (url.pathname !== '/authorize') {
      response.headers.set('Access-Control-Allow-Origin','*');
      response.headers.set('Access-Control-Expose-Headers','Accept-Ranges, Content-Length, Content-Range, ETag');
    }
    return request.method === 'HEAD' ? new Response(null,{status:response.status,headers:response.headers}) : response;
  }
};
