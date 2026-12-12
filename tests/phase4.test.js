// phase4.test.js — SimHub Cockpit (C key), advanced CSV summary header, JDM sound widget (mute/profiles/BOV).
import { describe, it, expect, vi } from 'vitest';
import { runsToCsv, computeRunStats, createRunRecorder, CSV_HEADER } from '../recorder.js';
import { isCockpitToggleKey } from '../cockpit.js';
import { AudioEngine } from '../audio.js';

const mkRun = (label, carId, samples) => ({ label, carId, samples, totalDistanceM: samples.length * 10, topSpeedKmh: Math.max(...samples.map(s => s.speed)) });

describe('Phase 4: CSV summary header (runsOnly:false)', () => {
  const runA = mkRun('A', 'supra', [
    { t: 0, relMs: 0, speed: 50, rpm: 6000, gear: 3, boostBar: 1.0, throttle: 0.8, brake: 0, gLat: 0.9, tireTemps: { FL: 40, FR: 40, RL: 40, RR: 40 } },
    { t: 1000, relMs: 1000, speed: 90, rpm: 7500, gear: 4, boostBar: 1.4, throttle: 1, brake: 0, gLat: 1.3, tireTemps: { FL: 45, FR: 45, RL: 45, RR: 45 } },
  ]);
  const runB = mkRun('B', 'supra', [
    { t: 0, relMs: 0, speed: 60, rpm: 6500, gear: 3, boostBar: 1.6, throttle: 1, brake: 0, gLat: 1.1, tireTemps: { FL: 42, FR: 42, RL: 42, RR: 42 } },
    { t: 1000, relMs: 1000, speed: 120, rpm: 8000, gear: 5, boostBar: 2.2, throttle: 1, brake: 0, gLat: 1.5, tireTemps: { FL: 48, FR: 48, RL: 48, RR: 48 } },
  ]);

  it('prepends summary header with car + config, then raw CSV_HEADER', () => {
    const csv = runsToCsv([['A', runA], ['B', runB]], { carName: 'Toyota Supra MK4 (2JZ-GTE turbo)', tuningConfig: 'Tuned', runsOnly: false });
    const lines = csv.trim().split('\n');
    expect(lines[0]).toContain('APEX GARAGE');
    expect(lines.some(l => l.includes('# Car: '))).toBe(true);
    expect(lines.some(l => l.includes('# Configuration: Tuned'))).toBe(true);
    const headerIdx = lines.indexOf(CSV_HEADER);
    expect(headerIdx).toBeGreaterThan(0);
    expect(lines[headerIdx + 1]).toContain(',supra,');
    expect(lines[headerIdx + 2]).toContain(',supra,');
  });

  it('includes per-run stats (Max RPM, Peak Boost, Max Lateral G) and A vs B comparison', () => {
    const csv = runsToCsv([['A', runA], ['B', runB]], { carName: 'Supra', tuningConfig: 'Stock', runsOnly: false });
    expect(csv).toContain('# Slot,Car,Config,Max_RPM,Peak_Boost_bar,Max_Lateral_G,Top_Speed_kmh,Distance_m');
    expect(csv).toContain('# A,supra,Stock,7500,1.40,1.30');
    expect(csv).toContain('# B,supra,Tuned,8000,2.20,1.50');
    expect(csv).toContain('# --- A vs B Comparison ---');
    expect(csv).toContain('# Max_RPM,7500,8000,+500,B higher');
    expect(csv).toContain('# Peak_Boost_bar,1.40,2.20,+0.80,B more boost');
    expect(csv).toContain('# Max_Lateral_G,1.30,1.50,+0.20,B higher G');
  });

  it('single run: stats present, no A vs B section', () => {
    const csv = runsToCsv([['A', runA]], { carName: 'Supra', tuningConfig: 'Stock', runsOnly: false });
    expect(csv).toContain('# A,supra,Stock,7500,1.40,1.30');
    expect(csv).not.toContain('A vs B Comparison');
  });

  it('exports max speed, peak boost and best acceleration records in the summary header', () => {
    const performanceRecords = [{
      carId: 'supra',
      carName: 'Toyota Supra',
      best: {
        zeroTo100: { timeS: 3.71 },
        hundredTo200: { timeS: 5.2 },
        quarterMile: { timeS: 11.4, trapSpeedKmh: 198.5 },
      },
    }];
    const csv = runsToCsv([['A', runA], ['B', runB]], {
      carName: 'Supra', tuningConfig: 'Stock', runsOnly: false, performanceRecords,
    });
    expect(csv).toContain('# Max_Speed_kmh,Peak_Boost_bar,Best_0-100_s');
    expect(csv).toContain('# 120.00,2.20,3.71');
    expect(csv).toContain('# Toyota Supra,3.71,5.20,11.40,198.50');
  });

  it('default (runsOnly) keeps legacy raw-only format for back-compat', () => {
    const csv = runsToCsv([['A', runA]]);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe(CSV_HEADER);
    expect(csv).not.toContain('APEX GARAGE');
  });

  it('computeRunStats derives max RPM/boost/G from samples', () => {
    const st = computeRunStats(runB, 'supra', false);
    expect(st.maxRpm).toBe(8000);
    expect(st.maxBoost).toBe('2.20');
    expect(st.maxGLat).toBe('1.50');
    expect(st.config).toBe('Tuned');
    expect(computeRunStats(null, 'x', true)).toBeNull();
  });

  it('recorder stores gLat/gLong per sample', () => {
    let now = 0;
    const rec = createRunRecorder({ now: () => now, durationMs: 200, sampleEveryMs: 50 });
    rec.start('supra');
    rec.push({ speedKmh: 80, rpm: 7000, gear: 4, boostBar: 1.4, throttle: 1, brake: 0, gLat: 1.25, gLong: -0.4, tireTemps: {} });
    now += 201; rec.push({ speedKmh: 80, rpm: 7000, gear: 4, boostBar: 1.4, throttle: 1, brake: 0, tireTemps: {} });
    const s = rec.getRun('A').samples[0];
    expect(s.gLat).toBeCloseTo(1.25, 6);
    expect(s.gLong).toBeCloseTo(-0.4, 6);
  });
});

describe('Phase 4: SimHub cockpit C key', () => {
  it('true for plain c / C / KeyC as well as f', () => {
    expect(isCockpitToggleKey({ key: 'c' })).toBe(true);
    expect(isCockpitToggleKey({ key: 'C' })).toBe(true);
    expect(isCockpitToggleKey({ code: 'KeyC' })).toBe(true);
    expect(isCockpitToggleKey({ key: 'f' })).toBe(true);
  });
  it('still false with modifiers / repeat / typing', () => {
    expect(isCockpitToggleKey({ key: 'c', ctrlKey: true })).toBe(false);
    expect(isCockpitToggleKey({ key: 'c', repeat: true })).toBe(false);
    expect(isCockpitToggleKey({ key: 'c', target: { tagName: 'INPUT' } })).toBe(false);
  });
});
function stubAudio(kind = 'supra') {
  const started = []; const filters = []; const sources = [];
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const gainNode = () => ({ gain: param(), connect() {}, disconnect: vi.fn() });
  const ctx = {
    currentTime: 10, sampleRate: 44100, state: 'running',
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => { const src = { buffer: null, playbackRate: param(), connect() {}, disconnect: vi.fn(), start(t) { started.push(t); }, onended: null }; sources.push(src); return src; },
    createOscillator: () => ({ type: '', frequency: param(), connect() {}, start() {}, stop() {} }),
    createBiquadFilter: () => { const f = { type: '', frequency: param(), Q: param(), connect() {}, disconnect: vi.fn() }; filters.push(f); return f; },
    createDynamicsCompressor: () => ({ threshold: { value: 0 }, ratio: { value: 0 }, connect() {} }),
    createGain: gainNode,
    resume() {},
  };
  const audio = new AudioEngine();
  audio.ctx = ctx; audio.master = gainNode();
  audio.voice = { kind, gain: gainNode(), filter: { frequency: param() }, main: { frequency: param() }, sub: { frequency: param() }, turbo: { frequency: param() }, turboGain: { gain: param() }, harm: { frequency: param() }, whine: { frequency: param() }, nodes: [], oscs: [] };
  return { audio, started, filters, sources, ctx };
}
const snap = (over = {}) => ({
  rpm: 7000, throttle: 0.9, boostBar: 1.2, powerKw: 0, tuning: { boostBar: 1.2 },
  profile: { maxRPM: 8500, engineType: 'ICE-TURBO' },
  ...over,
});

describe('Phase 4: JDM sound widget (mute, profiles, BOV stutututu)', () => {
  it('setSoundMuted toggles flag and ramps master gain to 0 / 0.5', () => {
    const { audio } = stubAudio();
    const ramp = vi.fn();
    audio.master.gain.setTargetAtTime = ramp;
    audio.setSoundMuted(true);
    expect(audio.soundMuted).toBe(true);
    expect(ramp).toHaveBeenCalledWith(0, 10, 0.05);
    audio.setSoundMuted(false);
    expect(audio.soundMuted).toBe(false);
    expect(ramp).toHaveBeenCalledWith(0.5, 10, 0.05);
  });

  it('setJdmProfile switches 2JZ-GTE / RB26DETT / 13B presets', () => {
    const { audio } = stubAudio();
    audio.setJdmProfile('r34');
    expect(audio.jdmProfileId).toBe('r34');
    expect(audio.jdmProfile.name).toContain('RB26');
    audio.setJdmProfile('rx7');
    expect(audio.jdmProfileId).toBe('rx7');
    expect(audio.jdmProfile.name).toContain('13B');
    audio.setJdmProfile('unknown-id');
    expect(audio.jdmProfileId).toBe('unknown-id');
    expect(audio.jdmProfile.id).toBe('supra'); // falls back to 2JZ-GTE profile body
  });

  it('setCar syncs the JDM sound profile to the selected car', () => {
    const { audio } = stubAudio();
    audio.setCar('r34', { engineType: 'ICE-TURBO' });
    expect(audio.jdmProfileId).toBe('r34');
    audio.setCar('rx7', { engineType: 'ICE-TURBO' });
    expect(audio.jdmProfileId).toBe('rx7');
  });

  it('BOV stutututu: fires rapid bursts on throttle release from boost > 0.5 bar', () => {
    const { audio, started } = stubAudio('supra');
    audio.update(snap({ throttle: 0.9, boostBar: 1.2 }), []);
    const before = started.length;
    audio.update(snap({ throttle: 0.05, boostBar: 1.2 }), []);
    const bursts = started.length - before;
    expect(bursts).toBeGreaterThanOrEqual(5); // supra stutterBursts = 7
    const bovStarts = started.slice(before);
    for (let i = 1; i < bovStarts.length; i++) {
      expect(bovStarts[i] - bovStarts[i - 1]).toBeLessThan(0.08);
    }
  });

  it('BOV does NOT fire at low boost or gentle throttle release', () => {
    const { audio, started } = stubAudio('supra');
    audio.update(snap({ throttle: 0.9, boostBar: 0.3 }), []);
    let before = started.length;
    audio.update(snap({ throttle: 0.05, boostBar: 0.3 }), []);
    expect(started.length - before).toBe(0); // boost <= 0.5 -> no BOV

    const b = stubAudio('supra');
    b.audio.update(snap({ throttle: 0.4, boostBar: 1.2 }), []);
    before = b.started.length;
    b.audio.update(snap({ throttle: 0.05, boostBar: 1.2 }), []);
    expect(b.started.length - before).toBe(0); // prev throttle not > 0.5
  });

  it('per-profile BOV character: RX-7 stutters more than Supra', () => {
    const sup = stubAudio('supra');
    sup.audio.setJdmProfile('supra');
    sup.audio.update(snap({ throttle: 0.9, boostBar: 1.5 }), []);
    let before = sup.started.length;
    sup.audio.update(snap({ throttle: 0.05, boostBar: 1.5 }), []);
    const supBursts = sup.started.length - before;

    const rx = stubAudio('supra');
    rx.audio.setJdmProfile('rx7');
    rx.audio.update(snap({ throttle: 0.9, boostBar: 1.5 }), []);
    before = rx.started.length;
    rx.audio.update(snap({ throttle: 0.05, boostBar: 1.5 }), []);
    const rxBursts = rx.started.length - before;

    expect(supBursts).toBe(7);
    expect(rxBursts).toBe(11);
    expect(rxBursts).toBeGreaterThan(supBursts);
  });
});

