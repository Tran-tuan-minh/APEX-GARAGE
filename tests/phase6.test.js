// phase6.test.js — Engine/Turbo Sound spec: spool > 0.3 bar, BOV khi sang so, mute truoc init
import { describe, it, expect, vi, afterEach } from 'vitest';
import { AudioEngine } from '../audio.js';

afterEach(() => { vi.restoreAllMocks(); delete globalThis.window; });

// Stub context ghi lai gia tri setTargetAtTime cua turboGain va dem BOV burst sources
function stubAudio() {
  const started = [];
  const turboGainValues = [];
  const param = (onSet) => ({
    value: 0,
    setTargetAtTime(v) { this.value = v; if (onSet) onSet(v); },
    setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
  });
  const gainNode = (isTurboGain = false) => ({
    gain: isTurboGain ? param((v) => turboGainValues.push(v)) : param(),
    connect() {}, disconnect: vi.fn(),
  });
  let gainCreated = 0;
  const ctx = {
    currentTime: 10, sampleRate: 44100, state: 'running', destination: {},
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => {
      const src = { buffer: null, playbackRate: param(), connect() {}, disconnect: vi.fn(), start(t) { started.push(t); }, onended: null };
      return src;
    },
    createBiquadFilter: () => ({ type: '', frequency: param(), Q: param(), connect() {}, disconnect: vi.fn() }),
    createOscillator: () => ({ type: '', frequency: param(), connect() {}, start() {}, stop() {} }),
    createDynamicsCompressor: () => ({ threshold: param(), ratio: param(), connect() {} }),
    createGain: () => { gainCreated += 1; return gainNode(gainCreated === 3); }, // voice: gain, (turboGain la createGain thu 3 trong _buildVoice supra)
  };
  return { ctx, started, turboGainValues };
}

function wiredAudio() {
  const { ctx, started, turboGainValues } = stubAudio();
  const audio = new AudioEngine();
  audio.ctx = ctx;
  audio.master = { gain: param0() };
  function param0() { return { value: 0, setTargetAtTime() {} }; }
  // voice supra nhu _buildVoice tao (turboGain dung chung stub ghi gia tri)
  const tg = { gain: { setTargetAtTime(v) { turboGainValues.push(v); } } };
  audio.voice = {
    kind: 'supra',
    gain: { gain: { setTargetAtTime() {} } },
    filter: { frequency: { setTargetAtTime() {} } },
    main: { frequency: { setTargetAtTime() {} } },
    sub: { frequency: { setTargetAtTime() {} } },
    turbo: { frequency: { setTargetAtTime() {} } },
    turboGain: tg,
  };
  audio.engineType = 'ICE-TURBO';
  return { audio, started, turboGainValues };
}

const snap = (boostBar, extra = {}) => ({
  rpm: 7000, throttle: 1, boostBar, powerKw: 0,
  profile: { maxRPM: 8500, engineType: 'ICE-TURBO' },
  tuning: { boostBar: 0.8 }, ...extra,
});

describe('Turbo spool threshold (0.3 bar)', () => {
  it('silent below 0.3 bar, rising above it', () => {
    const { audio, turboGainValues } = wiredAudio();
    audio.update(snap(0.2), []);
    const lowGain = turboGainValues[turboGainValues.length - 1];
    audio.update(snap(0.6), []);
    const midGain = turboGainValues[turboGainValues.length - 1];
    audio.update(snap(1.8), []);
    const highGain = turboGainValues[turboGainValues.length - 1];
    expect(lowGain).toBe(0);
    expect(midGain).toBeGreaterThan(0);
    expect(highGain).toBeGreaterThan(midGain);
  });

  it('flutter still overrides the spool gain', () => {
    const { audio, turboGainValues } = wiredAudio();
    audio.update(snap(0.1), [{ type: 'turbo-flutter' }]);
    const g = turboGainValues[turboGainValues.length - 1];
    expect(g).toBeGreaterThan(0.1); // flutter gain 0.22 * tuneScale ke ca duoi nguong
  });
});

describe('BOV stutututu on gear-shift', () => {
  it('fires bursts on gear-shift while boost > 0.5 bar', () => {
    const { audio, started } = wiredAudio();
    audio.lastShiftAt = -10; audio.bovLastTrigger = -10;
    audio.update(snap(0.8), [{ type: 'gear-shift' }]);
    // supra: pop(1) + 7 BOV bursts
    expect(started.length).toBeGreaterThanOrEqual(8);
  });

  it('does not fire on gear-shift at low boost', () => {
    const { audio, started } = wiredAudio();
    audio.lastShiftAt = -10; audio.bovLastTrigger = -10;
    audio.update(snap(0.4), [{ type: 'gear-shift' }]);
    expect(started.length).toBe(1); // chi tieng pop sang so
  });

  it('still fires on throttle lift from high boost (existing behavior)', () => {
    const { audio, started } = wiredAudio();
    audio.lastThrottle = 1;
    audio.update(snap(1.2, { throttle: 0 }), []);
    expect(started.length).toBeGreaterThanOrEqual(7);
  });
});

describe('Mute before first Ignition (autoplay-safe init)', () => {
  it('creates no context until init(); pre-set mute is honored at init', () => {
    const { ctx } = stubAudio();
    let created = 0;
    globalThis.window = {
      AudioContext: class { constructor() { created += 1; Object.assign(this, ctx); } },
    };
    const audio = new AudioEngine();
    audio.setSoundMuted(true);
    expect(audio.ctx).toBeNull();
    expect(created).toBe(0); // chua co AudioContext truoc click Ignition
    audio.init();
    expect(created).toBe(1);
    expect(audio.master.gain.value).toBe(0); // mute truoc van dung sau khi tao context
    audio.setSoundMuted(false);
    expect(audio.master.gain.value).toBe(0.5); // init() mai khong tao lai master khi ctx da co; unmute ap luc setSoundMuted
  });
});
