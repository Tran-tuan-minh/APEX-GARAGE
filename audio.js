// audio.js — Web Audio synthesis + JDM engine/turbo sound widget (created only from Ignition click -> autoplay-safe).
const FLUTTER_DURATION = 0.8;
const TURBO_SPOOL_THRESHOLD_BAR = 0.3;
const TURBO_SPOOL_HEADROOM_BAR = 1.5; // vuot 1.5 bar tren nguong -> spool toi da
const ENGINE_AUDIO_FILES = {
  supra: 'assets/audio/Toyata Supra MK4.mp3',
  ev: 'assets/audio/APEX EV-GT1.mp3',
  f1: 'assets/audio/Formula V10.mp3',
  s15: 'assets/audio/Silvia S15.mp3',
  ae86: 'assets/audio/AE86 Trueno.mp3',
  nsx: 'assets/audio/Honda NSX.mp3',
  r34: 'assets/audio/Skyline GT-R R34.mp3',
  rx7: 'assets/audio/RX-7 FD3S.mp3',
};
// Prefer the supplied vehicle-named clip, then allow an optional id-named alias.
const ENGINE_AUDIO_CANDIDATES = {
  supra: [ENGINE_AUDIO_FILES.supra, 'assets/audio/supra.mp3'],
  r34: [ENGINE_AUDIO_FILES.r34, 'assets/audio/r34.mp3'],
  rx7: [ENGINE_AUDIO_FILES.rx7, 'assets/audio/rx7.mp3'],
  s15: [ENGINE_AUDIO_FILES.s15, 'assets/audio/s15.mp3'],
  ae86: [ENGINE_AUDIO_FILES.ae86, 'assets/audio/ae86.mp3'],
  nsx: [ENGINE_AUDIO_FILES.nsx, 'assets/audio/nsx.mp3'],
  f1: [ENGINE_AUDIO_FILES.f1, 'assets/audio/f1.mp3'],
  ev: [ENGINE_AUDIO_FILES.ev, 'assets/audio/ev.mp3'],
};
const SAMPLE_PLAYBACK_RATE_MIN = 0.65;
const SAMPLE_PLAYBACK_RATE_MAX = 1.85;
// ---------- JDM sound profiles ----------
const JDM_SOUND_PROFILES = {
  supra: { id: 'supra', name: '2JZ-GTE Twin-Turbo (Supra)', engineType: 'ICE-TURBO', idleRpm: 850, maxRpm: 7500,
    baseFreq: { min: 60, max: 420 }, harmonics: [1.0, 0.55, 0.35, 0.22, 0.14],
    turboFreq: { min: 550, max: 1600 }, turboGainBase: 0.04,
    bov: { enabled: true, stutterBursts: 7, stutterRateHz: 24, crackleIntensity: 0.55 }, accentColor: '#f5a623' },
  ev: { id: 'ev', name: 'APEX EV-GT1 Electric', engineType: 'EV', idleRpm: 0, maxRpm: 18000,
    baseFreq: { min: 60, max: 1550 }, harmonics: [1.0, 0.35, 0.18],
    turboFreq: { min: 0, max: 0 }, turboGainBase: 0,
    bov: { enabled: false, stutterBursts: 0, stutterRateHz: 0, crackleIntensity: 0 }, accentColor: '#00e5ff' },
  f1: { id: 'f1', name: 'Formula V10 Naturally Aspirated', engineType: 'ICE-NA', idleRpm: 3500, maxRpm: 18500,
    baseFreq: { min: 140, max: 1250 }, harmonics: [1.0, 0.7, 0.45, 0.25],
    turboFreq: { min: 0, max: 0 }, turboGainBase: 0,
    bov: { enabled: false, stutterBursts: 0, stutterRateHz: 0, crackleIntensity: 0.35 }, accentColor: '#f5882d' },
  r34: { id: 'r34', name: 'RB26DETT Twin-Turbo (Skyline GT-R R34)', engineType: 'ICE-TURBO', idleRpm: 850, maxRpm: 8000,
    baseFreq: { min: 55, max: 380 }, harmonics: [1.0, 0.6, 0.4, 0.25, 0.16],
    turboFreq: { min: 600, max: 1800 }, turboGainBase: 0.05,
    bov: { enabled: true, stutterBursts: 9, stutterRateHz: 28, crackleIntensity: 0.6 }, accentColor: '#00E5FF' },
  rx7: { id: 'rx7', name: '13B-REW Rotary (RX-7 FD3S)', engineType: 'ICE-TURBO', idleRpm: 900, maxRpm: 9000,
    baseFreq: { min: 70, max: 500 }, harmonics: [1.0, 0.45, 0.28, 0.18],
    turboFreq: { min: 700, max: 2000 }, turboGainBase: 0.06,
    bov: { enabled: true, stutterBursts: 11, stutterRateHz: 32, crackleIntensity: 0.65 }, accentColor: '#f5a623' },
  s15: { id: 's15', name: 'SR20DET Turbo (Silvia S15)', engineType: 'ICE-TURBO', idleRpm: 800, maxRpm: 7500,
    baseFreq: { min: 65, max: 460 }, harmonics: [1.0, 0.52, 0.33, 0.2],
    turboFreq: { min: 600, max: 1700 }, turboGainBase: 0.045,
    bov: { enabled: true, stutterBursts: 8, stutterRateHz: 26, crackleIntensity: 0.5 }, accentColor: '#ffb020' },
  ae86: { id: 'ae86', name: '4A-GE NA (AE86 Trueno)', engineType: 'ICE-NA', idleRpm: 850, maxRpm: 7800,
    baseFreq: { min: 65, max: 340 }, harmonics: [1.0, 0.5, 0.3],
    turboFreq: { min: 0, max: 0 }, turboGainBase: 0,
    bov: { enabled: false, stutterBursts: 0, stutterRateHz: 0, crackleIntensity: 0.25 }, accentColor: '#e8e8e8' },
  nsx: { id: 'nsx', name: 'C30A V6 NA (Honda NSX)', engineType: 'ICE-NA', idleRpm: 800, maxRpm: 8000,
    baseFreq: { min: 55, max: 360 }, harmonics: [1.0, 0.65, 0.4, 0.2],
    turboFreq: { min: 0, max: 0 }, turboGainBase: 0,
    bov: { enabled: false, stutterBursts: 0, stutterRateHz: 0, crackleIntensity: 0.3 }, accentColor: '#d42b2b' },
};
function buildJdmProfile(carId) { return JDM_SOUND_PROFILES[carId] || JDM_SOUND_PROFILES.supra; }

// BOV "stutututu" helper — rapid noise bursts when throttling down from high boost.
function bovStutter(audioCtx, masterGain, profile, now) {
  const bov = profile.bov; if (!bov.enabled) return;
  const burstMs = 1000 / bov.stutterRateHz;
  for (let i = 0; i < bov.stutterBursts; i++) {
    const startAt = now + i * (burstMs / 1000);
    const src = audioCtx.createBufferSource();
    const len = Math.floor(audioCtx.sampleRate * 0.045);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const d = buf.getChannelData(0); for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / len);
    src.buffer = buf;
    const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 1600; bp.Q.value = 1.0 + Math.random();
    const g = audioCtx.createGain(); const peak = 0.18 + bov.crackleIntensity * 0.45;
    g.gain.setValueAtTime(0.0001, startAt); g.gain.exponentialRampToValueAtTime(peak, startAt + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, startAt + 0.04);
    src.connect(bp); bp.connect(g); g.connect(masterGain);
    src.onended = () => { try { src.disconnect(); } catch {} try { bp.disconnect(); } catch {} try { g.disconnect(); } catch {}; };
    src.start(startAt, 0, 0.045);
  }
}
export class AudioEngine {
  constructor() {
    this.ctx = null; this.master = null; this.voice = null;
    this.carId = 'supra'; this.engineType = 'ICE-TURBO'; this.flutterEnd = 0; this.lastShiftAt = 0;
    this.backfireEnd = 0; this.lastBackfireAt = 0; this.noiseBuffer = null;
    // JDM sound widget state
    this.jdmProfileId = 'supra'; this.jdmProfile = buildJdmProfile('supra');
    this.sampleTrackId = 'supra'; this.sampleAudio = null; this.sampleAudioSrc = null;
    // Decoded-buffer samples are cached per vehicle; unsupported browsers keep the synth fallback.
    this.audioBuffers = {}; this.audioBufferPromises = {}; this.bufferVoice = null;
    this.bufferGain = null; this.bufferFilter = null;
    this.soundMuted = false; this.volume = 0.5; this.onSourceStatusChange = null;
    this._htmlSampleFailed = new Set(); // HTMLAudio candidates that already failed (per URL)
    this.lastThrottle = 0; this.lastBoostBar = 0;
    this.bovLastTrigger = 0;
  }
  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 8;
      comp.connect(this.ctx.destination);
      this.master = this.ctx.createGain(); this.master.gain.value = this.soundMuted ? 0 : this.volume;
      this.master.connect(comp);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this._buildVoice(this.carId, this.engineType);
    this._syncEngineSample(true);
  }
  stop() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
    if (this.sampleAudio) {
      this.sampleAudio.pause();
      this.sampleAudio.currentTime = 0;
    }
    this._stopBufferSample();
    this._disposeVoice();
  }
  setCar(carId, profile) {
    this.carId = carId;
    if (profile) this.engineType = profile.engineType;
    this.sampleTrackId = ENGINE_AUDIO_FILES[carId] ? carId : null;
    this._stopBufferSample();
    const jdmId = JDM_SOUND_PROFILES[carId] ? carId : 'supra';
    this.jdmProfileId = jdmId;
    this.jdmProfile = buildJdmProfile(jdmId);
    if (this.ctx && this.ctx.state === 'running') {
      this._buildVoice(carId, this.engineType);
      this._syncEngineSample(true);
    }
    this._notifySourceStatus();
  }
  setSoundMuted(muted) {
    this.soundMuted = !!muted;
    if (this.master) this.master.gain.setTargetAtTime(this.soundMuted ? 0 : this.volume, this.ctx ? this.ctx.currentTime : 0, 0.05);
    if (this.sampleAudio) this.sampleAudio.muted = this.soundMuted;
  }
  setVolume(volume) {
    const next = Number(volume);
    if (!Number.isFinite(next)) return this.volume;
    this.volume = Math.min(1, Math.max(0, next));
    if (this.master) this.master.gain.setTargetAtTime(this.soundMuted ? 0 : this.volume, this.ctx ? this.ctx.currentTime : 0, 0.05);
    if (this.sampleAudio) this.sampleAudio.volume = this.soundMuted ? 0 : this.volume * 0.16;
    return this.volume;
  }
  getSourceStatus() {
    if (!this.sampleTrackId) return 'Nguồn âm thanh: Web Audio synth';
    if (this.bufferVoice) return 'Nguồn âm thanh: tệp xe · Web Audio';
    if (this.sampleAudio && !this.sampleAudio.error) return 'Nguồn âm thanh: tệp xe · HTMLAudio fallback';
    if (this.audioBuffers[this.sampleTrackId]) return 'Nguồn âm thanh: tệp xe · buffer đã nạp';
    return 'Nguồn âm thanh: synth · đang nạp tệp xe';
  }
  _notifySourceStatus() {
    if (typeof this.onSourceStatusChange === 'function') this.onSourceStatusChange(this.getSourceStatus());
  }
  setJdmProfile(carId) {
    this.jdmProfileId = carId; this.jdmProfile = buildJdmProfile(carId);
    this.sampleTrackId = ENGINE_AUDIO_FILES[carId] ? carId : null;
    this._stopBufferSample();
    if (this.ctx && this.ctx.state === 'running') this._syncEngineSample(true);
    this._notifySourceStatus();
  }
  _syncEngineSample(shouldPlay) {
    const src = ENGINE_AUDIO_FILES[this.sampleTrackId];
    if (!src) {
      if (this.sampleAudio) {
        this.sampleAudio.pause();
        this.sampleAudio.currentTime = 0;
      }
      this.sampleAudio = null;
      this.sampleAudioSrc = null;
      this._stopBufferSample();
      this._notifySourceStatus();
      return;
    }
    // Buffer-first: once decoded, play via AudioBufferSourceNode (unified with
    // the synth chain: mute/filter/gain). HTMLAudio stays as the fallback while
    // the buffer loads, and permanently if fetch/decode fails.
    if (shouldPlay && this.ctx && this.ctx.state === 'running') {
      const trackId = this.sampleTrackId;
      const cached = this.audioBuffers[trackId];
      if (cached) {
        if (this._playBufferSample(cached)) {
          if (this.sampleAudio) { this.sampleAudio.pause(); this.sampleAudio.currentTime = 0; }
          return;
        }
      }
      Promise.resolve(this._loadAudioBuffer(trackId)).then((buffer) => {
        if (!buffer || this.sampleTrackId !== trackId) return;
        if (!this.ctx || this.ctx.state !== 'running') return;
        if (this._playBufferSample(buffer) && this.sampleAudio) {
          this.sampleAudio.pause();
          this.sampleAudio.currentTime = 0;
        }
      }).catch((error) => console.error(`Unable to start engine audio sample: ${src}`, error));
    }
    if (!this.sampleAudio) {
      if (typeof Audio !== 'function') return;
      this.sampleAudio = new Audio();
      const createdSample = this.sampleAudio;
      this.sampleAudio.loop = true;
      this.sampleAudio.preload = 'auto';
      this.sampleAudio.volume = this.soundMuted ? 0 : this.volume * 0.16;
      this.sampleAudio.addEventListener('error', () => {
        if (this.sampleAudio !== createdSample) return;
        const failedSrc = this.sampleAudioSrc;
        if (failedSrc) this._htmlSampleFailed.add(failedSrc);
        console.error(`Unable to load engine audio sample: ${failedSrc}`, createdSample.error);
        createdSample.pause();
        this.sampleAudio = null;
        this.sampleAudioSrc = null;
        // Try the next candidate (named clip -> assets/audio/<id>.mp3) before synth fallback.
        if (this.ctx && this.ctx.state === 'running' && this.sampleTrackId) this._syncEngineSample(true);
        else this._notifySourceStatus();
      });
    }
    if (this.sampleAudioSrc !== src) {
      // Skip candidates that already failed so the HTMLAudio fallback can reach assets/audio/<id>.mp3.
      const candidates = (ENGINE_AUDIO_CANDIDATES[this.sampleTrackId] || [src])
        .filter((url) => !this._htmlSampleFailed.has(url));
      const nextSrc = candidates[0] || src;
      this.sampleAudio.pause();
      this.sampleAudio.src = nextSrc;
      this.sampleAudio.currentTime = 0;
      this.sampleAudio.load();
      this.sampleAudioSrc = nextSrc;
    }
    this.sampleAudio.muted = this.soundMuted;
    if (shouldPlay) {
      const sample = this.sampleAudio;
      const playSrc = this.sampleAudioSrc;
      const play = sample.play();
      if (play && typeof play.catch === 'function') {
        play.catch((error) => {
          if (this.sampleAudio !== sample || this.sampleAudioSrc !== playSrc) return;
          if (error && error.name === 'AbortError') return;
          console.error(`Unable to play engine audio sample: ${playSrc}`, error);
          this._htmlSampleFailed.add(playSrc);
          sample.pause();
          this.sampleAudio = null;
          this.sampleAudioSrc = null;
          const candidates = (ENGINE_AUDIO_CANDIDATES[this.sampleTrackId] || []).filter((url) => !this._htmlSampleFailed.has(url));
          if (candidates.length && this.ctx && this.ctx.state === 'running') this._syncEngineSample(true);
          else this._notifySourceStatus();
        });
      }
    }
    this._notifySourceStatus();
  }
  _loadAudioBuffer(carId) {
    if (!carId || !this.ctx) return Promise.resolve(null);
    if (this.audioBuffers[carId]) return Promise.resolve(this.audioBuffers[carId]);
    if (this.audioBufferPromises[carId]) return this.audioBufferPromises[carId];
    const candidates = ENGINE_AUDIO_CANDIDATES[carId] || [];
    if (!candidates.length) return Promise.resolve(null);
    // fetch() of local files is blocked under file:// (also avoid decode noise there).
    if (typeof location !== 'undefined' && location.protocol === 'file:') return Promise.resolve(null);
    const fetcher = typeof globalThis !== 'undefined' ? globalThis.fetch : null;
    const decoder = this.ctx && this.ctx.decodeAudioData;
    if (typeof fetcher !== 'function' || typeof decoder !== 'function') return Promise.resolve(null);
    const ctx = this.ctx;
    const loadOne = (url) => fetcher(url)
      .then((res) => { if (!res || !res.ok) throw new Error(url); return res.arrayBuffer(); })
      .then((bytes) => ctx.decodeAudioData(bytes));
    const promise = candidates.reduce(
      (chain, url) => chain.catch(() => loadOne(url)),
      Promise.reject(new Error('seed')));
    this.audioBufferPromises[carId] = promise.then(
      (buffer) => { this.audioBuffers[carId] = buffer; delete this.audioBufferPromises[carId]; this._notifySourceStatus(); return buffer; },
      (error) => {
        delete this.audioBufferPromises[carId];
        console.error(`Unable to decode engine audio sample for ${carId}`, error);
        this._notifySourceStatus();
        return null;
      });
    return this.audioBufferPromises[carId];
  }
  _playBufferSample(buffer, startGain = 0.16) {
    if (!this.ctx || !buffer) return false;
    this._stopBufferSample();
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer; src.loop = true;
    const gain = ctx.createGain(); gain.gain.value = Math.max(0.0001, startGain);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 900; filter.Q.value = 1.2;
    src.connect(filter); filter.connect(gain); gain.connect(this.master);
    this.bufferVoice = src; this.bufferGain = gain; this.bufferFilter = filter;
    try { src.start(ctx.currentTime); } catch (error) {
      console.error(`Unable to start engine audio sample for ${this.sampleTrackId}`, error);
      this._stopBufferSample();
      return false;
    }
    this._notifySourceStatus();
    return true;
  }
  _stopBufferSample() {
    if (this.bufferVoice) {
      try { this.bufferVoice.stop(); } catch { /* noop */ }
      try { this.bufferVoice.disconnect(); } catch { /* noop */ }
      this.bufferVoice = null;
    }
    if (this.bufferGain) { try { this.bufferGain.disconnect(); } catch { /* noop */ } this.bufferGain = null; }
    if (this.bufferFilter) { try { this.bufferFilter.disconnect(); } catch { /* noop */ } this.bufferFilter = null; }
    this._notifySourceStatus();
  }
  _disposeVoice() {
    if (!this.voice) return;
    const v = this.voice; this.voice = null;
    v.nodes.forEach((n) => { try { n.disconnect(); } catch { /* noop */ } });
    v.oscs.forEach((o) => { try { o.stop(); } catch { /* noop */ } });
  }
  _buildVoice(carId, engineType) {
    this._disposeVoice();
    const ctx = this.ctx, t = ctx.currentTime;
    const nodes = [], oscs = [];
    const gain = ctx.createGain(); gain.gain.value = 0;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 900; filter.Q.value = 1.2;
    gain.connect(filter); filter.connect(this.master);
    nodes.push(gain, filter);
    const mkOsc = (type, freq, dest, amt) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
      const g = ctx.createGain(); g.gain.value = amt;
      o.connect(g); g.connect(dest); o.start(t); oscs.push(o); nodes.push(g);
      return o;
    };
    let v;
    if (engineType === 'EV') {
      const main = mkOsc('sine', 120, gain, 0.9);
      const harm = mkOsc('triangle', 240, gain, 0.5);
      const whine = mkOsc('sine', 800, gain, 0.12);
      v = { gain, filter, main, harm, whine, oscs, nodes, kind: 'ev' };
    } else if (engineType === 'ICE-NA') {
      filter.type = 'highpass'; filter.frequency.value = 300;
      const main = mkOsc('sawtooth', 180, gain, 0.8);
      const sub = mkOsc('square', 90, gain, 0.35);
      v = { gain, filter, main, sub, oscs, nodes, kind: 'f1' };
    } else {
      filter.type = 'lowpass'; filter.frequency.value = 900;
      const main = mkOsc('sawtooth', 90, gain, 0.85);
      const sub = mkOsc('square', 45, gain, 0.4);
      const turbo = ctx.createOscillator(); turbo.type = 'sine'; turbo.frequency.value = 1200;
      const turboGain = ctx.createGain(); turboGain.gain.value = 0;
      turbo.connect(turboGain); turboGain.connect(gain); turbo.start(t);
      oscs.push(turbo); nodes.push(turboGain);
      v = { gain, filter, main, sub, turbo, turboGain, oscs, nodes, kind: 'supra' };
    }
    this.voice = v;
  }
  _pop(t) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 0.08);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.value = 0.9;
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.onended = () => {
      try { src.disconnect(); } catch { /* noop */ }
      try { bp.disconnect(); } catch { /* noop */ }
      try { g.disconnect(); } catch { /* noop */ }
    };
    src.start(t);
  }
  _crackle(t, intensity, durationS = 0.8) {
    const ctx = this.ctx;
    if (!this.noiseBuffer) {
      this.noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
      const d = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const windowS = Math.min(1.2, Math.max(0.5, durationS));
    const pops = Math.max(3, Math.round(4 + intensity * 5 + Math.random() * 3)); // 4..12 bursts
    for (let i = 0; i < pops; i++) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = 0.7 + Math.random() * 0.6;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 150 + Math.random() * 250; // 150-400Hz "bụp" low thump
      bp.Q.value = 0.9 + Math.random() * 0.8;
      const g = ctx.createGain();
      const startAt = t + Math.random() * windowS;
      const peak = 0.3 + intensity * 0.65;
      g.gain.setValueAtTime(0.0001, startAt);
      g.gain.exponentialRampToValueAtTime(peak, startAt + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, startAt + 0.05 + Math.random() * 0.08);
      src.connect(bp); bp.connect(g); g.connect(this.master);
      // Free every per-pop node once the burst has played (no leak @60fps).
      src.onended = () => {
        try { src.disconnect(); } catch { /* noop */ }
        try { bp.disconnect(); } catch { /* noop */ }
        try { g.disconnect(); } catch { /* noop */ }
      };
      src.start(startAt, Math.random() * 0.3, 0.25);
    }
  }
  update(snap, events) {
    if (!this.ctx || !this.voice || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime, v = this.voice;
    const p = snap.profile;
    const ratio = clampRpmRatio(snap.rpm, p.maxRPM);

    // Detect sudden throttle release from high boost for BOV "stutututu"
    const throttle = snap.throttle ?? 0;
    const boostBar = snap.boostBar ?? 0;
    const bufferPlaying = Boolean(this.bufferVoice);
    if (bufferPlaying) {
      const rate = Math.min(SAMPLE_PLAYBACK_RATE_MAX, Math.max(SAMPLE_PLAYBACK_RATE_MIN, 0.65 + ratio * 1.2));
      this.bufferVoice.playbackRate.setTargetAtTime(rate, t, 0.08);
      this.bufferGain.gain.setTargetAtTime(
        this.soundMuted ? 0 : Math.min(0.82, 0.16 + throttle * 0.48 + ratio * 0.18 + Math.max(0, boostBar) * 0.06), t, 0.08);
      this.bufferFilter.frequency.setTargetAtTime(500 + throttle * 2600 + Math.max(0, boostBar) * 450, t, 0.08);
    }
    const samplePlaying = Boolean(this.sampleTrackId && this.sampleAudio && !this.sampleAudio.paused);
    if (samplePlaying) {
      this.sampleAudio.playbackRate = Math.min(SAMPLE_PLAYBACK_RATE_MAX, Math.max(SAMPLE_PLAYBACK_RATE_MIN, 0.65 + ratio * 1.2));
      this.sampleAudio.volume = Math.min(0.82, (0.16 + throttle * 0.48 + ratio * 0.18) * this.volume);
    }
    const boostHigh = boostBar > 0.5;
    const throttleDropped = throttle < 0.15 && this.lastThrottle > 0.5;
    if (boostHigh && throttleDropped && t - this.bovLastTrigger > 0.35) { bovStutter(ctx, this.master, this.jdmProfile, t); this.bovLastTrigger = t; }
    this.lastThrottle = throttle; this.lastBoostBar = boostBar;

    for (const ev of events || []) {
      if (ev.type === 'turbo-flutter') this.flutterEnd = t + FLUTTER_DURATION;
      if (ev.type === 'gear-shift' && t - this.lastShiftAt > 0.12) {
        this.lastShiftAt = t; this._pop(t);
        // Sang so luc boost cao -> BOV "stutututu" (ngoai truong hop nha ga tren)
        if (boostHigh && t - this.bovLastTrigger > 0.35) { bovStutter(ctx, this.master, this.jdmProfile, t); this.bovLastTrigger = t; }
      }
      if (ev.type === 'exhaust-backfire' && this.engineType !== 'EV' && t - this.lastBackfireAt > 0.25) {
        this.lastBackfireAt = t;
        const dur = ev.durationS ?? 0.8;
        this.backfireEnd = t + dur;
        this._crackle(t, ev.intensity ?? 0.6, dur);
      }
    }
    if (v.kind === 'supra') {
      const jdm = this.jdmProfile;
      const minFreq = jdm.baseFreq.min, maxFreq = jdm.baseFreq.max;
      const fundFreq = minFreq + ratio * (maxFreq - minFreq);
      if (v.main) v.main.frequency.setTargetAtTime(fundFreq, t, 0.03);
      if (this.engineType === 'ICE-TURBO' && jdm.harmonics && v.sub) v.sub.frequency.setTargetAtTime(fundFreq * jdm.harmonics[1], t, 0.03);
      v.filter.frequency.setTargetAtTime(500 + throttle * 2600, t, 0.08);
      if (v.turbo) v.turbo.frequency.setTargetAtTime(jdm.turboFreq.min + clampRpmRatio(Math.max(0, boostBar), 2.2) * (jdm.turboFreq.max - jdm.turboFreq.min), t, 0.05);
      const fluttering = t < this.flutterEnd;
      const tuneScale = 0.7 + (snap.tuning?.boostBar ?? 0.8) * 0.25;
      // Turbo spool: im lang duoi 0.3 bar, rit tang dan khi vuot nguong (spec 0.3 bar)
      const spool = clampRpmRatio(Math.max(0, boostBar - TURBO_SPOOL_THRESHOLD_BAR), TURBO_SPOOL_HEADROOM_BAR);
      const turboGainVal = (fluttering ? 0.22 : spool * jdm.turboGainBase * 2.2) * tuneScale;
      if (v.turboGain) v.turboGain.gain.setTargetAtTime(turboGainVal, t, 0.02);
    } else if (v.kind === 'ev') {
      v.main.frequency.setTargetAtTime(60 + ratio * 1400, t, 0.03);
      v.harm.frequency.setTargetAtTime(120 + ratio * 2800, t, 0.03);
      v.whine.frequency.setTargetAtTime(500 + Math.abs(snap.powerKw) * 4 + ratio * 2500, t, 0.05);
    } else if (v.kind === 'f1') {
      // NA rumble follows the selected JDM voice profile (NSX V6 / AE86 4A-GE / F1 fallback)
      const jdm = this.jdmProfile;
      const fundFreq = jdm.baseFreq.min + ratio * (jdm.baseFreq.max - jdm.baseFreq.min);
      v.main.frequency.setTargetAtTime(fundFreq, t, 0.03);
      if (v.sub) v.sub.frequency.setTargetAtTime(fundFreq * 0.5, t, 0.02);
      v.filter.frequency.setTargetAtTime(500 + throttle * 2600, t, 0.08);
    }
    let g = 0.04 + snap.throttle * 0.30 + ratio * 0.12;
    if (snap.boostBar > 0 && v.kind === 'supra' && t < this.flutterEnd) {
      const remain = this.flutterEnd - t;
      const f = 24 - (FLUTTER_DURATION - remain) * 18;
      g *= 0.25 + 0.75 * Math.abs(Math.sin(t * Math.PI * 2 * Math.max(6, f)));
    }
    v.gain.gain.setTargetAtTime(bufferPlaying || samplePlaying ? 0 : Math.min(0.6, g), t, 0.05);
  }
}
function clampRpmRatio(rpm, maxRpm) { if (!maxRpm || maxRpm <= 0) return 0; return Math.max(0, Math.min(1, rpm / maxRpm)); }
export default AudioEngine;
