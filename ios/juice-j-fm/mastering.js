// Personal voice mastering. Audio stays on the device. All level targets below are
// amplitude/RMS targets, not broadcast loudness measurements.
(function installJuiceMaster(scope) {
  'use strict';
  const RATE = 44100;
  const SEMITONES = -0.7;
  const MAX_TAKE_SECONDS = 120;
  const MAX_DECODED_BED_SECONDS = 480;
  const mono = x => x instanceof Float32Array;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const amp = db => 10 ** (db / 20);
  const isBuffer = x => x && typeof x.getChannelData === 'function' && x.sampleRate > 0;
  const rms = (sum, count) => Math.sqrt(sum / Math.max(count, 1));

  function rmsFrames(input, size, hop) {
    const result = [];
    for (let start = 0; start < input.length; start += hop) {
      const end = Math.min(start + size, input.length);
      let sum = 0;
      for (let i = start; i < end; i++) sum += input[i] * input[i];
      result.push({start, level: rms(sum, end - start)});
    }
    return result;
  }

  // One reusable radix-2 plan per take. A periodic square-root Hann pair with
  // 50% overlap sums to unity and avoids boundary clicks.
  function fftPlan(n) {
    const reverse = new Uint16Array(n);
    const cosine = new Float64Array(n / 2), sine = new Float64Array(n / 2);
    for (let i = 1; i < n; i++) reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) * (n >> 1));
    for (let j = 0; j < n / 2; j++) {
      cosine[j] = Math.cos(2 * Math.PI * j / n);
      sine[j] = Math.sin(2 * Math.PI * j / n);
    }
    return function transform(re, im, inverse) {
      for (let i = 1; i < n; i++) {
        const j = reverse[i];
        if (i < j) {
          const a = re[i], b = im[i]; re[i] = re[j]; im[i] = im[j]; re[j] = a; im[j] = b;
        }
      }
      for (let len = 2; len <= n; len *= 2) {
        const half = len / 2, step = n / len;
        for (let k = 0; k < n; k += len) {
          for (let j = 0; j < half; j++) {
            const t = j * step, x = k + j, y = x + half;
            const c = cosine[t], s = inverse ? sine[t] : -sine[t];
            const a = c * re[y] - s * im[y], b = s * re[y] + c * im[y];
            re[y] = re[x] - a; im[y] = im[x] - b; re[x] += a; im[x] += b;
          }
        }
      }
      if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
    };
  }

  function cleanNoise(input, rate) {
    const n = rate >= 30000 ? 1024 : 512, hop = n >> 1;
    const levels = rmsFrames(input, n, hop).filter(x => x.level > 0.000025 && x.start + n <= input.length);
    levels.sort((a, b) => a.level - b.level);
    if (levels.length < 6) return input;
    const level = p => levels[Math.floor((levels.length - 1) * p)].level;
    // No identifiable room tone? Preserve a continuous note or spoken syllable.
    if (level(.12) > level(.85) * .40) return input;
    const candidates = levels.filter(x => x.level <= Math.min(level(.21), level(.85) * .40));
    if (candidates.length < 2) return input;
    const bins = hop + 1;
    const re = new Float64Array(n), im = new Float64Array(n), window = new Float64Array(n);
    const noise = new Float64Array(bins), gain = new Float64Array(bins).fill(1), target = new Float64Array(bins);
    const transform = fftPlan(n);
    for (let i = 0; i < n; i++) window[i] = Math.sin(Math.PI * i / n);
    function analyse(start) {
      for (let j = 0; j < n; j++) re[j] = (input[start + j] || 0) * window[j];
      im.fill(0); transform(re, im, false);
    }
    // Quiet voiced passages (including accompaniment leaking into the mic)
    // are poor noise references. Exclude strongly periodical calibration frames.
    function periodic(start) {
      const stride = Math.max(1, Math.floor(rate / 8000));
      for (let lag = Math.round(rate/420); lag <= Math.min(n*.58,rate/78); lag += stride) {
        let dot=0, aa=0, bb=0;
        for (let j=0; j+lag<n; j+=stride) {
          const a=input[start+j], b=input[start+j+lag];
          dot+=a*b; aa+=a*a; bb+=b*b;
        }
        if (dot>.67*Math.sqrt(aa*bb+1e-18)) return true;
      }
      return false;
    }
    const count = Math.min(32, candidates.length);
    let learned = 0;
    for (let q = 0; q < count; q++) {
      const start = candidates[Math.floor(q * candidates.length / count)].start;
      if (periodic(start)) continue;
      analyse(start);
      for (let k = 0; k < bins; k++) noise[k] += re[k] * re[k] + im[k] * im[k];
      learned++;
    }
    if (learned < 2) return input;
    for (let k = 0; k < bins; k++) noise[k] /= learned;
    const out = new Float32Array(input.length);
    for (let start = -hop; start < input.length; start += hop) {
      analyse(start);
      for (let k = 0; k < bins; k++) {
        const power = re[k] * re[k] + im[k] * im[k];
        // Soft Wiener-style floor; preserve a little ambience rather than hard-zero bins.
        target[k] = clamp(1 - 1.55 * noise[k] / (power + 1e-14), .14, 1);
      }
      for (let k = 0; k < bins; k++) {
        const local = (target[Math.max(0, k-1)] + 2 * target[k] + target[Math.min(hop, k+1)]) * .25;
        gain[k] += (local - gain[k]) * (local > gain[k] ? .82 : .50);
        re[k] *= gain[k]; im[k] *= gain[k];
        if (k && k < hop) { re[n-k] *= gain[k]; im[n-k] *= gain[k]; }
      }
      transform(re, im, true);
      for (let j = Math.max(0, -start); j < n && start + j < out.length; j++) out[start+j] += re[j] * window[j];
    }
    return out;
  }

  // Resample to lower F0, then WSOLA restores the original playing time.
  // Normalized correlation aligns overlapping voiced waveforms and reduces flutter.
  function pitchDown(input, rate) {
    const ratio = 2 ** (SEMITONES / 12);
    const total = input.length, hop = Math.max(64, Math.round(.021 * rate));
    if (total < 2 * hop) return input.slice();
    const stretched = new Float32Array(Math.ceil(total / ratio) + 2);
    for (let i = 0; i < stretched.length; i++) {
      const pos = i * ratio, a = Math.floor(pos), fraction = pos - a;
      stretched[i] = (input[a] || 0) * (1-fraction) + (input[a+1] || 0) * fraction;
    }
    const out = new Float32Array(total), fade = new Float32Array(hop);
    for (let j = 0; j < hop; j++) fade[j] = .5 - .5 * Math.cos(Math.PI * j / hop);
    out.set(stretched.subarray(0, Math.min(total, 2 * hop)));
    const spread = Math.round(rate * .008), stride = Math.max(2, Math.floor(rate / 9000));
    // For each synthesis hop search one pitch period around the nominal source time.
    for (let dst = hop; dst < total; dst += hop) {
      const remain = total - dst, overlap = Math.min(hop, remain);
      const nominal = Math.round(dst / ratio), low = Math.max(0, nominal - spread);
      const high = Math.min(stretched.length - overlap, nominal + spread);
      const score = pos => {
        let dot = 0, energy = 1e-12;
        for (let j = 0; j < overlap; j += stride) {
          const b = stretched[pos+j]; dot += out[dst+j] * b; energy += b*b;
        }
        return dot / Math.sqrt(energy);
      };
      let best = clamp(nominal, low, high), max = score(best);
      for (let p = low; p <= high; p += stride) {
        const value = score(p);
        if (value > max) { best = p; max = value; }
      }
      const coarse = best;
      for (let p = Math.max(low, coarse-stride+1); p <= Math.min(high, coarse+stride-1); p++) {
        const value = score(p);
        if (value > max) { best = p; max = value; }
      }
      for (let j = 0; j < overlap; j++) out[dst+j] += fade[j] * (stretched[best+j] - out[dst+j]);
      for (let j = hop; j < Math.min(2 * hop, remain); j++) out[dst+j] = stretched[best+j] || 0;
    }
    return out;
  }

  function biquad(input, type, hz, q, db, rate) {
    const w = 2*Math.PI*Math.min(hz, .44*rate)/rate, c = Math.cos(w), a = Math.sin(w)/(2*q);
    let b0, b1, b2, a0, a1 = -2*c, a2;
    if (type === 'bell') {
      const g = 10**(db/40); b0 = 1+a*g; b1 = -2*c; b2 = 1-a*g; a0 = 1+a/g; a2 = 1-a/g;
    } else {
      const high = type === 'highpass'; b0 = (1+(high?c:-c))/2;
      b1 = high ? -2*b0 : 2*b0; b2 = b0; a0 = 1+a; a2 = 1-a;
    }
    b0/=a0; b1/=a0; b2/=a0; a1/=a0; a2/=a0;
    let s1=0, s2=0;
    for (let i=0; i<input.length; i++) {
      const x=input[i], y=b0*x+s1; s1=b1*x-a1*y+s2; s2=b2*x-a2*y; input[i]=y;
    }
  }

  function activeLevel(input, rate) {
    const n = Math.max(1, Math.round(rate*.04));
    const levels = rmsFrames(input, n, n).map(f => f.level).sort((a,b) => a-b);
    const high = levels[Math.floor((levels.length-1)*.94)] || 0;
    const active = levels.filter(v => v > Math.max(.0002, high*.17));
    return active[Math.floor(active.length*.62)] || 0;
  }

  function processPCM(samples, rate) {
    if (!mono(samples) || !Number.isFinite(rate) || rate < 8000 || rate > 192000 || !samples.length)
      throw Error('Choose a decodable, non-empty voice recording.');
    if (samples.length / rate > MAX_TAKE_SECONDS) throw Error('Trim the voice take to two minutes or less.');
    const cleaned = samples.slice();
    biquad(cleaned, 'highpass', 78, .707, 0, rate);
    const x = pitchDown(cleanNoise(cleaned, rate), rate);
    biquad(x, 'bell', 160, .85, 1.4, rate);
    biquad(x, 'bell', 380, .95, -1.6, rate);
    biquad(x, 'bell', 2900, .85, 2.4, rate);
    biquad(x, 'lowpass', 12500, .72, 0, rate);
    const level = activeLevel(x, rate);
    if (!level) return x;
    const trim = clamp(amp(-17)/level, .12, 3.5);
    const attack = Math.exp(-1/(.004*rate)), release = Math.exp(-1/(.100*rate));
    const knee=6, threshold=-20, ratio=3;
    let env2 = 0;
    for (let i=0; i<x.length; i++) {
      const s=x[i]*trim, power=s*s, coeff=power>env2 ? attack : release;
      env2 = coeff*env2 + (1-coeff)*power;
      const above = 10*Math.log10(env2+1e-16) - threshold;
      const over = above <= -knee/2 ? 0 : above >= knee/2 ? above : (above+knee/2)**2/(2*knee);
      x[i] = s*amp(-over*(1-1/ratio));
    }
    const makeup=clamp(amp(-16)/Math.max(activeLevel(x,rate), 1e-8), .3, 2.5);
    const ceiling=amp(-1.5), kneeStart=.75*ceiling, head=ceiling-kneeStart;
    const ramp=Math.min(Math.round(rate*.004),Math.floor(x.length/2));
    for (let i=0; i<x.length; i++) {
      const s=x[i]*makeup, abs=Math.abs(s);
      const limited=abs<=kneeStart?s:Math.sign(s)*(kneeStart+head*Math.tanh((abs-kneeStart)/head));
      const edge=ramp?Math.min(1,i/ramp,(x.length-1-i)/ramp):1;
      x[i]=limited*edge;
    }
    return x;
  }

  function mixPCM(voice, bedChannels, rate, side='previous') {
    if (!['previous','next'].includes(side)) throw Error('Choose previous or next for the music bed.');
    if (!Array.isArray(bedChannels) || !bedChannels.length || !bedChannels.every(mono)) throw Error('Choose a local music bed.');
    const count=voice.length, bedLength=Math.min(...bedChannels.map(c=>c.length)), used=Math.min(count,bedLength);
    const sourceStart=side==='previous'?bedLength-used:0, destStart=side==='next'?count-used:0;
    const beds=bedChannels.slice(0,2).map(c=>c.subarray(sourceStart,sourceStart+used));
    const outs=beds.map(()=>voice.slice());
    if (!used) return outs;
    // Set against the louder channel's active RMS, avoiding stereo phase cancellation.
    const musicLevel=Math.max(...beds.map(c=>activeLevel(c,rate)));
    const bedGain=Math.min(1, amp(-27)/Math.max(musicLevel,1e-7));
    const fade=Math.max(1,Math.min(Math.round(.18*rate),Math.floor(used/2)));
    const up=Math.exp(-1/(.018*rate)), down=Math.exp(-1/(.24*rate));
    let env=0;
    for(let j=0;j<used;j++){
      const i=destStart+j, a=Math.abs(voice[i]), coeff=a>env?up:down;
      env=coeff*env+(1-coeff)*a;
      const duck=amp(-6*clamp((env-.01)/.095,0,1));
      const edge=Math.min(1,j/fade,(used-1-j)/fade);
      const gain=bedGain*duck*(.5-.5*Math.cos(Math.PI*edge));
      for(let c=0;c<outs.length;c++) outs[c][i]=voice[i]+beds[c][j]*gain;
    }
    let peak=0;
    for(const c of outs)for(let i=0;i<c.length;i++)peak=Math.max(peak,Math.abs(c[i]));
    const safe=amp(-1)/Math.max(amp(-1),peak);
    if(safe<1)for(const c of outs)for(let i=0;i<c.length;i++)c[i]*=safe;
    return outs;
  }

  function wav(channels, rate) {
    const frames=channels[0].length, n=channels.length, bytes=frames*n*2;
    const output=new ArrayBuffer(44+bytes), v=new DataView(output);
    const text=(offset,s)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i))};
    text(0,'RIFF');v.setUint32(4,36+bytes,true);text(8,'WAVE');text(12,'fmt ');
    v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,n,true);
    v.setUint32(24,rate,true);v.setUint32(28,rate*n*2,true);v.setUint16(32,n*2,true);
    v.setUint16(34,16,true);text(36,'data');v.setUint32(40,bytes,true);
    let offset=44;
    for(let i=0;i<frames;i++)for(const channel of channels){
      const s=clamp(channel[i],-1,1);
      v.setInt16(offset,Math.round(s*(s<0?32768:32767)),true);offset+=2;
    }
    return new Blob([output],{type:'audio/wav'});
  }

  // The WAV fast path can read just the end of a multi-hour set.
  async function wavInfo(blob) {
    const view=new DataView(await blob.slice(0,65536).arrayBuffer());
    const code=i=>view.getUint32(i,false);
    if(view.byteLength<44||code(0)!==0x52494646||code(8)!==0x57415645)return null;
    let fmt;
    for(let i=12;i+8<=view.byteLength;){
      const key=code(i), n=view.getUint32(i+4,true), j=i+8;
      if(key===0x666d7420&&n>=16&&j+16<=view.byteLength){
        const tag=view.getUint16(j,true),channels=view.getUint16(j+2,true),rate=view.getUint32(j+4,true);
        const align=view.getUint16(j+12,true),bits=view.getUint16(j+14,true);
        if(!((tag===1&&[16,24,32].includes(bits))||(tag===3&&bits===32))
          ||channels<1||channels>8||rate<8000||rate>192000||align!==channels*bits/8)return null;
        fmt={tag,channels,rate,align,bits};
      }else if(key===0x64617461&&fmt){
        const frames=Math.floor(Math.min(n,blob.size-j)/fmt.align);
        if(frames>0)return {...fmt,frames,offset:j,duration:frames/fmt.rate};
      }
      i=j+n+(n&1);
    }
    return null;
  }

  async function wavWindow(blob, info, start, frames) {
    const {align,channels,bits,tag,offset}=info;
    const data=new DataView(await blob.slice(offset+start*align,offset+(start+frames)*align).arrayBuffer());
    const out=Array.from({length:Math.min(channels,2)},()=>new Float32Array(frames));
    for(let i=0;i<frames;i++)for(let c=0;c<out.length;c++){
      const at=i*align+c*bits/8;
      let value;
      if(tag===3)value=data.getFloat32(at,true);
      else if(bits===16)value=data.getInt16(at,true)/32768;
      else if(bits===24)value=((data.getUint16(at,true)|(data.getInt8(at+2)<<16))/8388608);
      else value=data.getInt32(at,true)/2147483648;
      out[c][i]=Number.isFinite(value)?value:0;
    }
    return out;
  }

  async function mediaDuration(blob) {
    const audio=new Audio(), url=URL.createObjectURL(blob);
    try{
      return await new Promise((resolve,reject)=>{
        const finish=fn=>v=>{clearTimeout(timer);fn(v)};
        const timer=setTimeout(()=>reject(Error('Audio metadata timed out.')),8000);
        audio.onloadedmetadata=finish(()=>resolve(audio.duration));
        audio.onerror=finish(()=>reject(Error('Could not read audio metadata.')));
        audio.preload='metadata';audio.src=url;
      });
    }finally{audio.onloadedmetadata=audio.onerror=null;audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url)}
  }

  async function inspect(blob) {
    if(isBuffer(blob))return {duration:blob.duration, rate:blob.sampleRate};
    if(!(blob instanceof Blob)||!blob.size)throw Error('Choose a non-empty local audio file.');
    const info=await wavInfo(blob);
    if(info)return {duration:info.duration, rate:info.rate, wav:info};
    const duration=await mediaDuration(blob).catch(()=>null);
    return {duration:Number.isFinite(duration)&&duration>0?duration:null, rate:RATE};
  }

  function convertRate(samples, from, to) {
    if(from===to)return samples;
    const n=Math.max(1,Math.round(samples.length*to/from)), out=new Float32Array(n);
    for(let i=0;i<n;i++){
      const p=Math.min(samples.length-1,i*from/to),j=Math.floor(p),f=p-j;
      out[i]=samples[j]*(1-f)+samples[Math.min(samples.length-1,j+1)]*f;
    }
    return out;
  }

  async function readWindow(source, info, side, duration, isBed) {
    if(!info.wav&&!isBuffer(source)){
      const limit=isBed?MAX_DECODED_BED_SECONDS:MAX_TAKE_SECONDS;
      const unknownLimit=isBed?4:16;
      if((info.duration&&info.duration>limit+.02)||(!info.duration&&source.size>unknownLimit*1024**2)
          ||source.size>(isBed?82:48)*1024**2){
        const err=Error(isBed?'This music file is too long for an offline bed. Use a short excerpt or PCM WAV.':'Trim the voice take to two minutes or less.');
        err.code=isBed?'BED_TOO_LARGE':'VOICE_TOO_LONG';throw err;
      }
      const Offline=scope.OfflineAudioContext||scope.webkitOfflineAudioContext;
      if(!Offline)throw Error('This browser needs a PCM WAV file for audio mastering.');
      try{source=await new Offline(1,1,RATE).decodeAudioData(await source.arrayBuffer());}
      catch{throw Error('This browser could not decode the audio. Import a WAV, M4A or MP3 file.')}
      info={duration:source.duration,rate:source.sampleRate};
    }
    if(!isBed&&info.duration>MAX_TAKE_SECONDS+.005)throw Error('Trim the voice take to two minutes or less.');
    const total=info.wav?info.wav.frames:source.length, rate=info.rate;
    const used=Math.min(total,Math.round((duration??info.duration)*rate));
    if(!used)throw Error('The audio has no samples.');
    const start=side==='previous'?total-used:0;
    const channels=info.wav?await wavWindow(source,info.wav,start,used):
      Array.from({length:Math.min(2,source.numberOfChannels)},(_,c)=>source.getChannelData(c).subarray(start,start+used));
    return {channels:channels.map(c=>convertRate(c,rate,RATE)),duration:info.duration,used:used/rate};
  }

  async function extractBed(source,side,duration){
    if(!['previous','next'].includes(side)||!(duration>0&&duration<=MAX_TAKE_SECONDS+.01))throw Error('Invalid music-bed window.');
    return readWindow(source,await inspect(source),side,duration,true);
  }

  function mixDown(channels) {
    if(channels.length===1)return channels[0];
    const [a,b]=channels,out=new Float32Array(a.length);
    // A dual-mono recording with flipped polarity must not cancel its voice.
    let cross=0,aa=0,bb=0;
    for(let i=0;i<a.length;i+=8){cross+=a[i]*b[i];aa+=a[i]*a[i];bb+=b[i]*b[i]}
    if(cross<-.75*Math.sqrt(aa*bb))return aa>=bb?a:b;
    for(let i=0;i<out.length;i++)out[i]=(a[i]+b[i])*.5;
    return out;
  }

  let workerURL;
  async function masterOffThread(samples){
    if(!scope.Worker||!scope.URL?.createObjectURL)return processPCM(samples,RATE);
    try{
      if(!workerURL)workerURL=URL.createObjectURL(new Blob(['(',installJuiceMaster.toString(),')(self);'],{type:'text/javascript'}));
      return await new Promise((resolve,reject)=>{
        const worker=new Worker(workerURL);
        const finish=fn=>v=>{worker.terminate();fn(v)};
        worker.onerror=finish(reject);
        worker.onmessage=finish(e=>e.data.error?reject(Error(e.data.error)):resolve(e.data.samples));
        worker.postMessage(samples);
      });
    }catch{ return processPCM(samples,RATE); }
  }

  async function render(voiceSource, {bed=null, side='previous', processed=false}={}) {
    const info=await inspect(voiceSource);
    const original=await readWindow(voiceSource,info,'next',null,false);
    const samples=mixDown(original.channels);
    const voice=processed?samples:await masterOffThread(samples);
    const duration=voice.length/RATE;
    let channels=[voice],bedSeconds=0,nextOffset=0;
    if(bed){
      const window=await extractBed(bed,side,duration);
      channels=mixPCM(voice,window.channels,RATE,side);bedSeconds=Math.min(duration,window.used);
      if(side==='next'&&window.duration-bedSeconds>.5)nextOffset=bedSeconds;
    }
    return {blob:wav(channels,RATE),duration,bedSeconds,nextOffset};
  }

  const api = {
    preset:Object.freeze({semitones:SEMITONES,ratio:3,activeVoiceDb:-16,bedDb:-27,duckDb:6,sampleRate:RATE}),
    processPCM,mixPCM,wav,inspect,extractBed,render,
    master:async (take, options)=>(await render(take,options)).blob,
    withBed:async (take,bed,side)=>(await render(take,{bed,side,processed:true})).blob
  };
  if(typeof WorkerGlobalScope!=='undefined'&&scope instanceof WorkerGlobalScope){
    scope.onmessage=e=>{
      try{const result=processPCM(e.data,RATE);scope.postMessage({samples:result},[result.buffer])}
      catch(err){scope.postMessage({error:err.message})}
    };
  }else{
    scope.JuiceMaster=api;
    if(typeof module!=='undefined'&&module.exports)module.exports=api;
  }
})(typeof self!=='undefined'?self:globalThis);
