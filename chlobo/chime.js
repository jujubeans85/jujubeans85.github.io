window.chime = (() => {
  let ctx, bus, master, last = -1, end = 0;
  const ring = [74, 76, 78, 81, 83]; // D major pentatonic

  function wake() {
    if (!bus) return false;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return true;
  }

  function voice(key, t, length, level, attack, ratio = 1, shape = 'sine') {
    const o = ctx.createOscillator(), v = ctx.createGain();
    o.type = shape;
    o.frequency.value = 440 * 2 ** ((key - 69) / 12) * ratio;
    v.gain.setValueAtTime(0, t);
    v.gain.linearRampToValueAtTime(level, t + attack);
    v.gain.exponentialRampToValueAtTime(0.00005, t + length);
    o.connect(v).connect(bus);
    o.start(t);
    o.stop(t + length + 0.01);
  }

  function bell(key, t, level = 1) {
    voice(key, t, 1.34, .136 * level, .008);
    voice(key, t, .95, .058 * level, .016, .5, 'triangle');
    voice(key, t, .58, .041 * level, .004, 2.003);
    voice(key, t, .28, .021 * level, .005, 3.015);
  }

  function chord(keys, t, length) {
    keys.forEach((key, i) => {
      voice(key, t + i*.019, length, i ? .054 : .10, .067, 1, 'triangle');
      voice(key, t + i*.019, length, .046, .09, 1.003);
    });
  }

  function toggle() {
    if (bus) {
      const old = master;
      old.gain.setTargetAtTime(0, ctx.currentTime, .004);
      setTimeout(() => {
        old.disconnect();
        if (!bus && ctx.state === 'running') ctx.suspend().catch(() => {});
      }, 42);
      bus = master = null;
      last = -1;
      end = 0;
      return false;
    }
    try {
      if (!ctx || ctx.state === 'closed') ctx = new (window.AudioContext || window.webkitAudioContext)();
      bus = ctx.createGain();
      wake();
      // Prime mobile audio during the enabling tap.
      const prime = ctx.createBufferSource();
      prime.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      prime.connect(ctx.destination);
      prime.start();

      master = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 7;
      limiter.attack.value = .003;
      limiter.release.value = .22;
      bus.connect(limiter).connect(master).connect(ctx.destination);
      [.181, .361].forEach((seconds, i) => {
        const delay = ctx.createDelay(), wet = ctx.createGain();
        delay.delayTime.value = seconds;
        wet.gain.value = i ? .094 : .184;
        let out = bus.connect(delay).connect(wet);
        if (ctx.createStereoPanner) {
          out = out.connect(ctx.createStereoPanner());
          out.pan.value = i ? .66 : -.66;
        }
        out.connect(limiter);
      });
      bell(81, ctx.currentTime, .67);
      bell(86, ctx.currentTime + .098, .77);
      return true;
    } catch {
      if (master) master.disconnect();
      bus = master = null;
      return false;
    }
  }

  function slice(i) {
    if (!wake() || !ring[i]) return;
    const t = ctx.currentTime;
    if (t - last < .044) return;
    last = t;
    bell(ring[i], t);
  }

  function next() {
    if (!wake()) return;
    const t = ctx.currentTime;
    chord([50, 57, 66], t, 1.42);
    [78, 81, 86, 88].forEach((k, i) => bell(k, t+i*.074, .67-i*.062));
  }

  function finale() {
    if (!wake() || ctx.currentTime < end) return;
    const t = ctx.currentTime + .014, beat = .49;
    end = t + beat*6;
    [[43,55,59,66], [45,57,61,64], [47,54,62,66], [50,57,62,66,76]]
      .forEach((keys, i) => chord(keys, t + i*beat, i === 3 ? 3.8 : 1.68));
    [74,78,81,83, 85,0,88,0, 86,81,78,81, 86,0,0,90, 93,0,98]
      .forEach((k, i) => { if (k) bell(k, t+i*beat/4, i > 12 ? .38 : .81); });
  }
  return {toggle, slice, next, finale};
})();
