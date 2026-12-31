const videoId = /^[\w-]{11}$/;
const youtube = /^(?:(?:www|m|music)\.)?youtube\.com$/;
const privateEmbed = /^(?:www\.)?youtube-nocookie\.com$/;
const short = /^(?:www\.)?youtu\.be$/;

function seconds(input) {
  if (!input) return 0;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i.exec(input);
  if (!m) return 0;
  const result = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  return Number.isSafeInteger(result) && result < 2147483647 ? result : 0;
}

// Only a video ID and an integer time leave the parser. Never load a pasted URL.
export function parseVideo(value) {
  if (typeof value !== 'string' || value.length > 12288) return null;
  const text = value.trim();
  if (videoId.test(text)) return {id: text, start: 0};
  for (const part of text.split(/\s+/)) {
    const raw = part.replace(/^[<("'“‘]+|[>“‘”’"').,!;\]]+$/g,'');
    if (!/^(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\//i.test(raw) || raw.includes('\\')) continue;
    let url;
    try { url = new URL(/^https?:/i.test(raw) ? raw : 'https://' + raw); }
    catch { continue; }
    const {hostname, pathname, searchParams, hash} = url;
    if (url.username || url.password || url.port) continue;
    let id;
    if (short.test(hostname)) id = /^\/([\w-]+)\/?$/.exec(pathname)?.[1];
    if (youtube.test(hostname)) {
      if (/^\/watch\/?$/.test(pathname)) id = searchParams.get('v');
      else id = /^\/(?:shorts|live|embed|v)\/([\w-]+)\/?$/.exec(pathname)?.[1];
    } else if (privateEmbed.test(hostname)) id = /^\/embed\/([\w-]+)\/?$/.exec(pathname)?.[1];
    if (!id || !videoId.test(id)) continue;
    const start = seconds(searchParams.get('t') || searchParams.get('start') ||
      searchParams.get('time_continue') || new URLSearchParams(hash.slice(1)).get('t'));
    return {id, start};
  }
  return null;
}

export function videoURLs({id, start}, alternate = false) {
  if (typeof id !== 'string' || !videoId.test(id) || !Number.isSafeInteger(start) || start < 0) throw new TypeError('Bad link');
  const host = alternate ? 'www.youtube-nocookie.com' : 'www.youtube.com';
  const embed = new URL('https://' + host + '/embed/' + id);
  embed.search = 'playsinline=1&controls=1&autoplay=0&rel=0&fs=1';
  const watch = new URL('https://www.youtube.com/watch');
  watch.searchParams.set('v', id);
  if (start) {
    embed.searchParams.set('start', start);
    watch.searchParams.set('t', start+'s');
  }
  return {embed: embed.href, watch: watch.href};
}
