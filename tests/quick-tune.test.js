// quick-tune.test.js — JDM Quick Tune Drawer + multilayer audio
// (boost 0.5–2.2 bar, tire compounds, factory stock presets, whistle clamp, NA rumble)
import { describe, it, expect, vi } from 'vitest';
import { AudioEngine } from '../audio.js';
import {
  CarEngine, TUNING_LIMITS, TIRE_COMPOUNDS, STOCK_TUNING_PRESETS,
  stockTuningFor, tireCompoundFor, CAR_PROFILES,
} from '../physics.js';

const DT = 1 / 60;

// --- Audio stub (same pattern as audio.test.js) -------------------------------
function stubAudio(kind = 'supra') {
  const started = []; const filters = []; const sources = [];
  const calls = [];
  const param = (tag) => ({
    value: 0,
    setTargetAtTime(v) { calls.push([tag, v]); },
    setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
  });
  const gainNode = (tag = 'gain') => ({ gain: param(tag), connect() {}, disconnect: vi.fn() });
  const ctx = {
    currentTime: 10, sampleRate: 44100, state: 'running',
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => {
      const src = { buffer: null, playbackRate: param('playbackRate'), connect() {}, disconnect: vi.fn(), start(t) { started.push(t); }, onended: null };
      sources.push(src); return src;
    },
    createBiquadFilter: () => {
      const f = { type: '', frequency: param('filterFreq'), Q: param('q'), connect() {}, disconnect: vi.fn() };
      filters.push(f); return f;
    },
    createGain: (tag) => gainNode(tag),
  };
  const audio = new AudioEngine();
  audio.ctx = ctx; audio.master = gainNode('master');
  audio.voice = {
    kind, gain: gainNode('voiceGain'),
    filter: { frequency: param('filter') },
    main: { frequency: param('main') },
    sub: { frequency: param('sub') },
    turbo: { frequency: param('turbo') },
    turboGain: { gain: param('turboGain') },
    harm: { frequency: param('harm') },
    whine: { frequency: param('whine') },
  };
  const lastCall = (tag) => [...calls].reverse().find(([t2]) => t2 === tag)?.[1];
  return { audio, started, filters, sources, calls, lastCall };
}
const turboSnap = (over = {}) => ({
  rpm: 6000, throttle: 1, boostBar: 1.5, powerKw: 0,
  profile: { maxRPM: 8500, engineType: 'ICE-TURBO' },
  tuning: { boostBar: 1.5 },
  ...over,
});
const naSnap = (over = {}) => ({
  rpm: 6000, throttle: 0.8, boostBar: 0, powerKw: 0,
  profile: { maxRPM: 8000, engineType: 'ICE-NA' },
  tuning: { boostBar: 0.8 },
  ...over,
});

describe('Quick Tune: target boost limits 0.5–2.2 bar', () => {
  it('TUNING_LIMITS.boostBar is 0.5–2.2', () => {
    expect(TUNING_LIMITS.boostBar.min).toBe(0.5);
    expect(TUNING_LIMITS.boostBar.max).toBe(2.2);
  });
  it('applyTuning clamps boost below 0.5 and above 2.2', () => {
    const e = new CarEngine('supra');
    e.applyTuning({ boostBar: 0.1 });
    expect(e.tuning.boostBar).toBe(0.5);
    e.applyTuning({ boostBar: 9 });
    expect(e.tuning.boostBar).toBe(2.2);
  });
  it('boost is no longer hard-clamped to factory boostMax (target 2.2 > factory 1.8)', () => {
    expect(CAR_PROFILES.supra.boostMax).toBe(1.8);
    const e = new CarEngine('supra');
    e.applyTuning({ boostBar: 2.2 });
    let s;
    for (let i = 0; i < 600; i++) s = e.step({ throttle: 1, brake: 0, steer: 0 }, DT);
    expect(s.boostBar).toBeGreaterThan(1.8);
    expect(s.boostBar).toBeLessThanOrEqual(2.2);
  });
});

describe('Quick Tune: tire compounds', () => {
  it('defines street vs semi-slick with expected grip/heat constants', () => {
    expect(TIRE_COMPOUNDS.street.gripFactor).toBe(1.0);
    expect(TIRE_COMPOUNDS.street.heatTauS).toBe(22);
    expect(TIRE_COMPOUNDS['semi-slick'].gripFactor).toBe(1.18);
    expect(TIRE_COMPOUNDS['semi-slick'].heatTauS).toBe(9);
  });
  it('tireCompoundFor falls back to street for unknown types', () => {
    expect(tireCompoundFor('semi-slick').id).toBe('semi-slick');
    expect(tireCompoundFor('nope').id).toBe('street');
    expect(tireCompoundFor(undefined).id).toBe('street');
  });
  it('semi-slick raises the grip getter by ×1.18', () => {
    const street = new CarEngine('supra');
    const slick = new CarEngine('supra');
    slick.applyTuning({ tireType: 'semi-slick' });
    expect(street.grip).toBeCloseTo(1.0, 6);
    expect(slick.grip).toBeCloseTo(1.18, 6);
    expect(slick.tireCompound.id).toBe('semi-slick');
  });
  it('applyTuning ignores unknown tire types', () => {
    const e = new CarEngine('supra');
    e.applyTuning({ tireType: 'slicks-3000' });
    expect(e.tuning.tireType).toBe('street');
  });
  it('semi-slick warms tires faster than street under identical load', () => {
    const drive = (compound) => {
      const e = new CarEngine('supra');
      e.applyTuning({ tireType: compound });
      let s;
      for (let i = 0; i < 180; i++) s = e.step({ throttle: 1, brake: 0, steer: 0.8 }, DT);
      return s.tireTemps.FL;
    };
    expect(drive('semi-slick')).toBeGreaterThan(drive('street'));
  });
});

describe('Quick Tune: factory stock presets', () => {
  it('STOCK_TUNING_PRESETS matches the JDM Legends factory specs', () => {
    expect(STOCK_TUNING_PRESETS.supra).toMatchObject({ boostBar: 0.8, finalDrive: 3.13, downforce: 0, tireType: 'street' });
    expect(STOCK_TUNING_PRESETS.r34).toMatchObject({ boostBar: 0.9, finalDrive: 3.55, downforce: 0, tireType: 'street' });
    expect(STOCK_TUNING_PRESETS.rx7).toMatchObject({ boostBar: 0.8, finalDrive: 3.9, downforce: 0, tireType: 'street' });
    expect(STOCK_TUNING_PRESETS.nsx).toMatchObject({ boostBar: 0.8, finalDrive: 4.06, downforce: 0, tireType: 'street' });
  });
  it('stockTuningFor accepts a car id string', () => {
    expect(stockTuningFor('r34').finalDrive).toBe(3.55);
    expect(stockTuningFor('rx7').finalDrive).toBe(3.9);
    expect(stockTuningFor('nsx').finalDrive).toBe(4.06);
  });
  it('stockTuningFor accepts a profile object (supra preset path)', () => {
    expect(stockTuningFor(CAR_PROFILES.supra)).toMatchObject({ boostBar: 0.8, finalDrive: 3.13, downforce: 0, tireType: 'street' });
  });
  it('stockTuningFor falls back to factory values for non-preset cars (ev/f1)', () => {
    const ev = stockTuningFor(CAR_PROFILES.ev);
    expect(ev.tireType).toBe('street');
    expect(ev.downforce).toBe(0);
    expect(ev.boostBar).toBeGreaterThanOrEqual(0.5);
    expect(ev.boostBar).toBeLessThanOrEqual(2.2);
    expect(ev.finalDrive).toBeGreaterThanOrEqual(2.8);
    expect(ev.finalDrive).toBeLessThanOrEqual(4.5);
  });
  it('a fresh engine runs stock tuning and reports isStockTuning()', () => {
    expect(new CarEngine('supra').isStockTuning()).toBe(true);
  });
  it('applyStockPreset restores factory tuning after a wild tune', () => {
    const e = new CarEngine('supra');
    e.applyTuning({ boostBar: 2.2, finalDrive: 4.5, downforce: 100, tireType: 'semi-slick' });
    expect(e.isStockTuning()).toBe(false);
    const restored = e.applyStockPreset();
    expect(restored).toMatchObject({ boostBar: 0.8, finalDrive: 3.13, downforce: 0, tireType: 'street' });
    expect(e.isStockTuning()).toBe(true);
    expect(e.tuning).toEqual(restored);
  });
  it('changing only the tire type breaks stock detection', () => {
    const e = new CarEngine('supra');
    e.applyTuning({ tireType: 'semi-slick' });
    expect(e.isStockTuning()).toBe(false);
  });
  it('switchCar resets tuning back to stock', () => {
    const e = new CarEngine('supra');
    e.applyTuning({ boostBar: 2.2, tireType: 'semi-slick' });
    e.switchCar('f1');
    expect(e.tuning.tireType).toBe('street');
    expect(e.tuning.boostBar).toBeLessThanOrEqual(2.2);
    expect(e.isStockTuning()).toBe(true);
  });
});

describe('Quick Tune: multilayer audio sync', () => {
  it('turbo whistle frequency is clamped by the 2.2 bar ceiling', () => {
    const low = stubAudio('supra');
    low.audio.engineType = 'ICE-TURBO';
    low.audio.update(turboSnap({ boostBar: 1.1 }), []);
    const atHalf = low.lastCall('turbo');

    const max = stubAudio('supra');
    max.audio.engineType = 'ICE-TURBO';
    max.audio.update(turboSnap({ boostBar: 2.2 }), []);
    const atMax = max.lastCall('turbo');

    const over = stubAudio('supra');
    over.audio.engineType = 'ICE-TURBO';
    over.audio.update(turboSnap({ boostBar: 4.4 }), []); // 2× ceiling -> same as 2.2
    const overMax = over.lastCall('turbo');

    // supra profile: turboFreq 550..1600 Hz; 2.2 bar -> ratio 1.0 -> 1600 Hz cap
    expect(atMax).toBeCloseTo(1600, 0);
    expect(overMax).toBeCloseTo(1600, 0);
    expect(atHalf).toBeGreaterThan(550);
    expect(atHalf).toBeLessThan(atMax);
  });
  it('turbo whistle stays silent below the 0.3 bar spool threshold', () => {
    const quiet = stubAudio('supra');
    quiet.audio.engineType = 'ICE-TURBO';
    quiet.audio.update(turboSnap({ boostBar: 0.2, tuning: { boostBar: 0.8 } }), []);
    expect(quiet.lastCall('turboGain')).toBe(0);

    const spooled = stubAudio('supra');
    spooled.audio.engineType = 'ICE-TURBO';
    spooled.audio.update(turboSnap({ boostBar: 1.8, tuning: { boostBar: 2.2 } }), []);
    expect(spooled.lastCall('turboGain')).toBeGreaterThan(0);
  });
  it('NA (f1 voice) rumble follows the JDM profile baseFreq with sub at ×0.5', () => {
    const { audio, lastCall } = stubAudio('f1');
    audio.engineType = 'ICE-NA';
    audio.setJdmProfile('nsx'); // baseFreq 55..360, maxRPM 8000, rpm 6000 -> ratio 0.75
    audio.update(naSnap(), []);
    const expectedMain = 55 + 0.75 * (360 - 55);
    expect(lastCall('main')).toBeCloseTo(expectedMain, 3);
    expect(lastCall('sub')).toBeCloseTo(expectedMain * 0.5, 3);
  });
  it('NA filter opens with throttle (500 + throttle × 2600)', () => {
    const { audio, lastCall } = stubAudio('f1');
    audio.engineType = 'ICE-NA';
    audio.setJdmProfile('nsx');
    audio.update(naSnap({ throttle: 0.8 }), []);
    expect(lastCall('filter')).toBeCloseTo(500 + 0.8 * 2600, 3);
  });
  it('mute toggle ramps master gain 0.5 <-> 0 (shared by header + widget buttons)', () => {
    const { audio } = stubAudio('supra');
    const ramp = vi.fn();
    audio.master.gain.setTargetAtTime = ramp;
    audio.setSoundMuted(true);
    expect(audio.soundMuted).toBe(true);
    expect(ramp).toHaveBeenCalledWith(0, 10, 0.05);
    audio.setSoundMuted(false);
    expect(audio.soundMuted).toBe(false);
    expect(ramp).toHaveBeenCalledWith(0.5, 10, 0.05);
  });
});
