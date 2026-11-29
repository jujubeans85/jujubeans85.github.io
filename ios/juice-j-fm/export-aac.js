/* Browsers with an AAC MediaRecorder can encode a ready master without mic input. */
const JuiceAAC = (() => {
  const types = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'];
  function mime() {
    return types.find(t => window.MediaRecorder?.isTypeSupported(t)) || '';
  }
  async function encode(blob, onProgress, signal) {
    const type = mime();
    if (!type) throw new Error('M4A encoding is unavailable in this browser. Save the WAV or use Safari.');
    const Context = window.AudioContext || window.webkitAudioContext;
    const ctx = new Context();
    let stream, source, recorder, timer, cancel;
    try {
      await ctx.resume();
      const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      if (!buffer.duration || buffer.duration > 180) throw new Error('Use a voice break under three minutes for M4A export.');
      const dest = ctx.createMediaStreamDestination();
      stream = dest.stream;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(dest);
      recorder = new MediaRecorder(stream, {mimeType:type, audioBitsPerSecond:160000});
      const chunks = [];
      const completed = new Promise((resolve, reject) => {
        recorder.ondataavailable = e => { if(e.data.size) chunks.push(e.data); };
        recorder.onerror = () => reject(new Error('M4A recording failed. Your WAV is still available.'));
        recorder.onstop = () => {
          if (signal.aborted) reject(new DOMException('Cancelled','AbortError'));
          else if (chunks.length) resolve(new Blob(chunks,{type:recorder.mimeType}));
          else reject(new Error('This browser produced an empty M4A. Save the WAV instead.'));
        };
        cancel = () => {
          if (recorder.state !== 'inactive') recorder.stop();
          else reject(new DOMException('Cancelled','AbortError'));
        };
        signal.addEventListener('abort', cancel, {once:true});
        source.onended = () => {
          if (recorder.state === 'recording') recorder.stop();
        };
        recorder.start();
        source.start();
        const start = ctx.currentTime;
        const report = () => onProgress(Math.min(buffer.duration, ctx.currentTime-start),buffer.duration);
        report();
        timer = setInterval(report, 450);
      });
      return await completed;
    } finally {
      clearInterval(timer);
      if (cancel) signal.removeEventListener('abort', cancel);
      if (source) { try { source.stop(); } catch {} source.disconnect(); }
      if (recorder?.state === 'recording') recorder.stop();
      stream?.getTracks().forEach(t => t.stop());
      await ctx.close();
    }
  }
  return {mime, encode};
})();
