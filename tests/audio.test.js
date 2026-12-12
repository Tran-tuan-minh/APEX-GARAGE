// audio.test.js — exhaust backfire crackles over a stubbed Web Audio context
import { describe, it, expect, vi } from 'vitest';
import { AudioEngine } from '../audio.js';

function stubAudio(kind = 'supra') {
  const started = []; const filters = []; const sources = [];
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const gainNode = () => ({ gain: param(), connect() {}, disconnect: vi.fn() });
  const ctx = {
    currentTime: 10, sampleRate: 44100, state: 'running',
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => {
      const src = { buffer: null, playbackRate: param(), connect() {}, disconnect: vi.fn(), start(t) { started.push(t); }, onended: null };
      sources.push(src); return src;
    },
    createBiquadFilter: () => {
      const f = { type: '', frequency: param(), Q: param(), connect() {}, disconnect: vi.fn() };
      filters.push(f); return f;
    },
    createGain: gainNode,
  };
  const audio = new AudioEngine();
  audio.ctx = ctx; audio.master = gainNode();
  audio.voice = { kind, gain: gainNode(), filter: { frequency: param() }, main: { frequency: param() }, sub: { frequency: param() }, turbo: { frequency: param() }, turboGain: { gain: param() }, harm: { frequency: param() }, whine: { frequency: param() } };
  return { audio, started, filters, sources };
}
const snapFor = (engineType) => ({
  rpm: 8000, throttle: 0, boostBar: 1.2, powerKw: 0,
  profile: { maxRPM: engineType === 'EV' ? 18000 : 8500, engineType },
});

describe('Exhaust backfire audio', () => {
  it('schedules crackle pops on exhaust-backfire event (supra)', () => {
    const { audio, started } = stubAudio('supra');
    audio.update(snapFor('ICE-TURBO'), [{ type: 'exhaust-backfire', intensity: 0.8 }]);
    expect(started.length).toBeGreaterThanOrEqual(2);
  });
  it('stays silent for no event and for EV', () => {
    const a = stubAudio('supra');
    a.audio.update(snapFor('ICE-TURBO'), []);
    expect(a.started).toHaveLength(0);
    const b = stubAudio('ev');
    b.audio.engineType = 'EV';
    b.audio.update(snapFor('EV'), [{ type: 'exhaust-backfire', intensity: 0.8 }]);
    expect(b.started).toHaveLength(0);
  });
  it('routes EV voices to the EV branch instead of the turbo branch', () => {
    const { audio } = stubAudio('ev');
    // _buildVoice('EV') creates no turbo/sub nodes — mirror that here.
    audio.voice.turbo = undefined; audio.voice.turboGain = undefined; audio.voice.sub = undefined;
    audio.engineType = 'EV';
    const seen = [];
    for (const k of ['main', 'harm', 'whine']) audio.voice[k].frequency.setTargetAtTime = (val) => { seen.push([k, val]); };
    expect(() => audio.update(snapFor('EV'), [])).not.toThrow();
    expect(seen.map(([k]) => k)).toEqual(['main', 'harm', 'whine']);
  });
  it('uses a 150-400Hz low bandpass for every crackle pop', () => {
    const { audio, filters } = stubAudio('supra');
    audio.update(snapFor('ICE-TURBO'), [{ type: 'exhaust-backfire', intensity: 0.8, durationS: 0.9 }]);
    expect(filters.length).toBeGreaterThanOrEqual(2);
    for (const f of filters) {
      expect(f.type).toBe('bandpass');
      expect(f.frequency.value).toBeGreaterThanOrEqual(150);
      expect(f.frequency.value).toBeLessThanOrEqual(400);
    }
  });
  it('disconnects every pop node when the source ends (no node leak)', () => {
    const { audio, sources, filters } = stubAudio('supra');
    audio.update(snapFor('ICE-TURBO'), [{ type: 'exhaust-backfire', intensity: 0.9, durationS: 1.0 }]);
    expect(sources.length).toBeGreaterThanOrEqual(2);
    for (const src of sources) {
      expect(typeof src.onended).toBe('function');
      src.onended();
      expect(src.disconnect).toHaveBeenCalled();
    }
    for (const f of filters) expect(f.disconnect).toHaveBeenCalled();
  });
  it('is a no-op without a running context', () => {
    const audio = new AudioEngine();
    expect(() => audio.update(snapFor('ICE-TURBO'), [{ type: 'exhaust-backfire', intensity: 1 }])).not.toThrow();
  });
});
