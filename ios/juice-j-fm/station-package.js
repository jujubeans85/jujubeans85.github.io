(() => {
  'use strict';

  // Eight signature bytes, a little-endian uint32 manifest length, UTF-8 JSON,
  // then the audio files in running order. Only small headers are read into JS.
  const encoder = new TextEncoder();
  const magic = encoder.encode('JJFMRAD1');
  const headerSize = magic.length + 4;
  const maxManifest = 1024 * 1024;
  const maxFile = 2 * 1024 ** 3;
  const maxItems = 1024;
  const scriptUrl = document.currentScript?.src;
  const demoIds = new Map([['jetty', 'd1'], ['spool', 'd2'], ['servo', 'd3'], ['gravels', 'd4']]);

  function titleOf(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 512 || /[\u0000-\u001f\u007f]/.test(value)) {
      throw new Error('Give the station and each item a title of 1–512 characters.');
    }
    return value.trim();
  }

  function checkStation(station) {
    if (!station || !Array.isArray(station.items) || !station.items.length || station.items.length > maxItems) {
      throw new Error('A station file can hold 1–1024 tracks and voice breaks.');
    }
    return titleOf(station.title);
  }

  function itemMetadata(item) {
    if (!item || (item.kind !== 'music' && item.kind !== 'break')) throw new Error('Unknown station item type.');
    const metadata = {title: titleOf(item.title), kind: item.kind};
    for (const key of ['startAt', 'trimEnd']) {
      if (item[key] === undefined) continue;
      if (item.kind !== 'music' || !Number.isFinite(item[key]) || item[key] < 0 || item[key] > 86400) {
        throw new Error('A music transition has an invalid time.');
      }
      metadata[key] = item[key];
    }
    return metadata;
  }

  async function demoBlob(key) {
    if (!demoIds.has(key)) throw new Error('Unknown built-in track.');
    let url;
    // Standalone copies of the booth embed their four owned demos in engine.js.
    if (!scriptUrl && typeof demos !== 'undefined') {
      const embedded = demos.find(track => track.id === demoIds.get(key));
      if (embedded?.src.startsWith('data:audio/mpeg;base64,')) url = embedded.src;
    }
    if (!url) url = new URL('audio/' + key + '.mp3', scriptUrl || document.baseURI);
    const response = await fetch(url, {redirect: 'error'});
    if (!response.ok) throw new Error('Could not load the built-in track. Open the booth and try again.');
    return response.blob();
  }

  async function audioType(blob) {
    const bytes = new Uint8Array(await blob.slice(0, 48).arrayBuffer());
    if (bytes.length < 12) throw new Error('An audio file is empty or incomplete.');
    const label = String.fromCharCode(...bytes);
    if (/^(RIFF|RF64|RIFX)/.test(label) && label.slice(8, 12) === 'WAVE') return 'audio/wav';
    if (label.startsWith('fLaC')) return 'audio/flac';
    if (label.startsWith('OggS')) return 'audio/ogg';
    if (label.slice(4, 8) === 'ftyp') return 'audio/mp4';
    if (label.startsWith('ID3')) return 'audio/mpeg';
    if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return 'audio/aac';
    if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) &&
        (bytes[1] & 0x18) !== 0x08 && (bytes[2] & 0xf0) !== 0xf0 && (bytes[2] & 0x0c) !== 0x0c) return 'audio/mpeg';
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'audio/webm';
    if (label.startsWith('FORM') && /^(AIFF|AIFC)/.test(label.slice(8))) return 'audio/aiff';
    if (label.startsWith('caff')) return 'audio/x-caf';
    throw new Error('An item has an unrecognised audio format. Use MP3, WAV, M4A, AAC, FLAC, Ogg, WebM, AIFF or CAF.');
  }

  async function pack(station) {
    const title = checkStation(station);
    const items = [];
    const audio = [];
    let payloadSize = 0;
    for (const item of station.items) {
      const metadata = itemMetadata(item);
      if (item.blob != null && item.demo != null) throw new Error('An item has two audio sources.');
      const blob = item.blob ?? await demoBlob(item.demo);
      if (!(blob instanceof Blob) || !blob.size) throw new Error('An item is missing its audio.');
      payloadSize += blob.size;
      if (payloadSize + headerSize > maxFile) throw new Error('This station is over the 2 GiB file limit.');
      items.push({...metadata, size: blob.size, mime: await audioType(blob)});
      audio.push(blob);
    }

    const manifest = encoder.encode(JSON.stringify({version: 1, title, items}));
    if (manifest.byteLength > maxManifest || payloadSize + headerSize + manifest.byteLength > maxFile) {
      throw new Error('This station is too large to fit in one station file.');
    }
    const header = new Uint8Array(headerSize);
    header.set(magic);
    new DataView(header.buffer).setUint32(magic.length, manifest.byteLength, true);
    const filename = title.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'station';
    return new File([header, manifest, ...audio], filename + '.juice-radio', {type: 'application/octet-stream'});
  }

  async function unpack(file) {
    if (!(file instanceof Blob) || file.size <= headerSize || file.size > maxFile) {
      throw new Error('Choose a .juice-radio station file under 2 GiB.');
    }
    const header = new Uint8Array(await file.slice(0, headerSize).arrayBuffer());
    if (!magic.every((byte, i) => header[i] === byte)) throw new Error('This is not a Juice J FM station file.');
    const length = new DataView(header.buffer).getUint32(magic.length, true);
    let offset = headerSize + length;
    if (!length || length > maxManifest || offset >= file.size) throw new Error('The station file header is damaged.');
    let manifest;
    try {
      const bytes = await file.slice(headerSize, offset).arrayBuffer();
      manifest = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
    } catch {
      throw new Error('The station file has a damaged track list.');
    }
    if (manifest?.version !== 1) throw new Error('This station file version is unsupported.');
    const title = checkStation(manifest);
    const entries = manifest.items.map(item => {
      const metadata = itemMetadata(item);
      if (!Number.isSafeInteger(item.size) || item.size < 12 || item.size > file.size - offset ||
          typeof item.mime !== 'string' || item.mime.length > 32) throw new Error('The station audio lengths or types are invalid.');
      const blob = file.slice(offset, offset + item.size);
      offset += item.size;
      return {metadata, blob, mime: item.mime};
    });
    if (offset !== file.size) throw new Error('The station audio does not match its track list.');

    const urls = [];
    const items = [];
    const release = () => { while (urls.length) URL.revokeObjectURL(urls.pop()); };
    try {
      for (const {metadata, blob, mime} of entries) {
        if (await audioType(blob) !== mime) throw new Error('The station contains damaged or mislabeled audio.');
        const url = URL.createObjectURL(blob.slice(0, blob.size, mime));
        urls.push(url);
        items.push({...metadata, url});
      }
      return {version: 1, title, items, release};
    } catch (error) {
      release();
      throw error;
    }
  }

  window.JuiceStationPackage = Object.freeze({pack, unpack, audioType, demoBlob});
})();
