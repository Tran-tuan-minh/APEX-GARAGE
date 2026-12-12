// recorder.test.js — TDD for lap recording helpers (time delta + CSV)
import { describe, it, expect } from 'vitest';
import { computeTimeDelta, computeDistanceDelta, integrateDistance, timeAtDistance, runsToCsv, createRunRecorder, createSampleRun, createPerformanceTracker, QUARTER_MILE_METERS, CSV_HEADER, escapeCsvField, tireTempAvg } from '../recorder.js';

const mkRun = (speeds, stepMs = 100) => speeds.map((v, i) => ({ t: i * stepMs, speed: v, rpm: 5000, throttle: 1, brake: 0 }));

describe('computeTimeDelta', () => {
  it('negative (faster) when B reaches target speed earlier', () => {
    const a = mkRun([0, 10, 30, 60, 100]);
    const b = mkRun([0, 20, 50, 100]);
    const d = computeTimeDelta(a, b, 100);
    expect(d).toBeCloseTo(-0.1, 6); // A@100km/h at 400ms, B at 300ms
  });
  it('positive when B is slower', () => {
    const a = mkRun([0, 50, 100]);
    const b = mkRun([0, 10, 30, 60, 100]);
    expect(computeTimeDelta(a, b, 100)).toBeCloseTo(0.2, 6);
  });
  it('returns null when a run never reaches the target', () => {
    expect(computeTimeDelta(mkRun([0, 10]), mkRun([0, 30, 100]), 100)).toBeNull();
    expect(computeTimeDelta(mkRun([0, 100]), [], 100)).toBeNull();
    expect(computeTimeDelta(null, null, 100)).toBeNull();
  });
  it('respects custom target speed, each run timed from its own first sample', () => {
    const a = [{ t: 500, speed: 0 }, { t: 900, speed: 60 }]; // reaches 60 after 400ms
    const b = [{ t: 200, speed: 0 }, { t: 700, speed: 60 }]; // reaches 60 after 500ms
    expect(computeTimeDelta(a, b, 60)).toBeCloseTo(0.1, 6); // B slower by 0.1s
  });
});

describe('integrateDistance (trapezoidal velocity integral)', () => {
  it('constant 36 km/h for 10s = 100 m', () => {
    const s = [{ t: 0, speed: 36 }, { t: 5000, speed: 36 }, { t: 10000, speed: 36 }];
    expect(integrateDistance(s)).toBeCloseTo(100, 6);
  });
  it('linear ramp 0 -> 72 km/h over 10s = 100 m (trapezoid average)', () => {
    const s = [{ t: 0, speed: 0 }, { t: 10000, speed: 72 }];
    expect(integrateDistance(s)).toBeCloseTo(100, 6);
  });
  it('stands still = 0 m; single/empty sample = 0 m', () => {
    expect(integrateDistance([{ t: 0, speed: 0 }, { t: 10000, speed: 0 }])).toBe(0);
    expect(integrateDistance([{ t: 0, speed: 50 }])).toBe(0);
    expect(integrateDistance([])).toBe(0);
    expect(integrateDistance(null)).toBe(0);
  });
  it('ignores non-finite speeds/timestamps', () => {
    const s = [{ t: 0, speed: 36 }, { t: 1000, speed: NaN }, { t: 2000, speed: 36 }];
    expect(integrateDistance(s)).toBeCloseTo(36 / 3.6 * 2, 6);
  });
});

describe('computeDistanceDelta (time delta at same distance)', () => {
  const flat = (vKmh, secs = 10, stepMs = 1000) =>
    Array.from({ length: secs + 1 }, (_, i) => ({ t: i * stepMs, relMs: i * stepMs, speed: vKmh, rpm: 5000, throttle: 1, brake: 0 }));
  it('negative when B avg speed higher (reaches 100 m sooner)', () => {
    // A: 36 km/h -> 100 m at 10.0s ; B: 72 km/h -> 100 m at 5.0s => -5.0s
    expect(computeDistanceDelta(flat(36), flat(72), 100)).toBeCloseTo(-5.0, 6);
  });
  it('positive when B is slower at same distance', () => {
    expect(computeDistanceDelta(flat(72), flat(36), 100)).toBeCloseTo(5.0, 6);
  });
  it('null when either run never covers the distance', () => {
    expect(computeDistanceDelta(flat(36, 2), flat(72), 100)).toBeNull(); // A only 20 m
    expect(computeDistanceDelta(flat(36), [], 100)).toBeNull();
    expect(computeDistanceDelta(null, null, 100)).toBeNull();
  });
  it('timeAtDistance interpolates linearly between samples', () => {
    const s = flat(36); // 10 m per second
    expect(timeAtDistance(s, 100)).toBeCloseTo(10000, 6);
    expect(timeAtDistance(s, 50)).toBeCloseTo(5000, 6);
    expect(timeAtDistance(s, 9999)).toBeNull();
  });
  it('timestamps are relative to each run first sample', () => {
    const a = flat(36).map(p => ({ ...p, t: p.t + 5000 }));
    const b = flat(72).map(p => ({ ...p, t: p.t + 9000 }));
    expect(computeDistanceDelta(a, b, 100)).toBeCloseTo(-5.0, 6);
  });
});

describe('CSV distance column', () => {
  it('header and rows include distance_m integrated from speed', () => {
    const run = { carId: 'supra', samples: [
      { t: 0, relMs: 0, speed: 36, rpm: 4000, throttle: 1, brake: 0, tireTemps: {} },
      { t: 1000, relMs: 1000, speed: 36, rpm: 4000, throttle: 1, brake: 0, tireTemps: {} },
    ]};
    const csv = runsToCsv([['Run A', run]]);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toContain('Distance_m');
    expect(lines[2]).toContain('10.00'); // 2nd sample: 36 km/h * 1s = 10 m
  });
});

describe('recorder distance accumulation', () => {
  it('samples carry cumulative distanceM and run exposes total distance + top speed', () => {
    let now = 0;
    const rec = createRunRecorder({ now: () => now, durationMs: 3000, sampleEveryMs: 1000 });
    rec.start('supra');
    rec.push({ speedKmh: 36, rpm: 4000, throttle: 1, brake: 0, tireTemps: {} });
    now += 1000; rec.push({ speedKmh: 36, rpm: 4200, throttle: 1, brake: 0, tireTemps: {} });
    now += 1000; rec.push({ speedKmh: 72, rpm: 5000, throttle: 1, brake: 0, tireTemps: {} });
    now += 1000; rec.push({ speedKmh: 72, rpm: 5000, throttle: 1, brake: 0, tireTemps: {} }); // finishes window
    const run = rec.getRun('A');
    expect(run).toBeTruthy();
    expect(run.samples[1].distanceM).toBeCloseTo(10, 6);
    // 10 m (0-1s @36) + 15 m (1-2s avg 36->72) = 25 m
    expect(run.totalDistanceM).toBeCloseTo(25, 6);
    expect(run.topSpeedKmh).toBeCloseTo(72, 6);
  });
  it('throttle/brake recorded as fractions 0..1 (analog pedals preserved)', () => {
    let now = 0;
    const rec = createRunRecorder({ now: () => now, durationMs: 200, sampleEveryMs: 50 });
    rec.start('supra');
    rec.push({ speedKmh: 10, rpm: 3000, throttle: 0.65, brake: 0.4, tireTemps: {} });
    now += 201; rec.push({ speedKmh: 10, rpm: 3000, throttle: 0, brake: 0, tireTemps: {} });
    expect(rec.getRun('A').samples[0].throttle).toBeCloseTo(0.65, 6);
    expect(rec.getRun('A').samples[0].brake).toBeCloseTo(0.4, 6);
  });
});

describe('runsToCsv', () => {
  it('header + rows with run label, time, speed, rpm, throttle, brake, tire temps', () => {
    const run = {
      carId: 'supra',
      samples: [
        { t: 0, relMs: 0, speed: 12.34, rpm: 4000, throttle: 1, brake: 0, tireTemps: { FL: 30, FR: 31, RL: 32, RR: 33 } },
        { t: 100, relMs: 100, speed: 20, rpm: 4600.6, throttle: 0, brake: 1, tireTemps: { FL: 30.4, FR: 31, RL: 32, RR: 33 } },
      ],
    };
    const csv = runsToCsv([['Run A', run]]);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('Time_s,Car_Model,Speed_kmh,RPM,Gear,Boost_or_Power,Throttle_pct,Brake_pct,Distance_m,Tire_Temp_Avg_C');
    expect(lines).toHaveLength(3);
    // throttle 1 -> 100.00 %, tire avg (30+31+32+33)/4 = 31.50, gear/boost missing -> empty in legacy samples
    expect(lines[1]).toBe('0.00,supra,12.34,4000,,,100.00,0.00,0.00,31.50');
    expect(lines[2]).toContain('20.00');
  });
  it('combines two runs in one file', () => {
    const s = [{ t: 0, relMs: 0, speed: 0, rpm: 900, throttle: 0, brake: 0, tireTemps: { FL: 28, FR: 28, RL: 28, RR: 28 } }];
    const csv = runsToCsv([['Run A', { carId: 'supra', samples: s }], ['Run B', { carId: 'f1', samples: s }]]);
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(3); // header + 1 sample per run
    expect(lines[1]).toContain(',supra,');
    expect(lines[2]).toContain(',f1,');
  });
  it('header-only for empty input; tolerates missing tireTemps', () => {
    expect(runsToCsv([]).trim().split('\n')).toHaveLength(1);
    const csv = runsToCsv([['Run A', { carId: 'ev', samples: [{ t: 0, relMs: 0, speed: 1, rpm: 2, throttle: 0, brake: 0 }] }]]);
    expect(csv.trim().split('\n')[1]).toContain(',ev,');
  });
});

describe('createRunRecorder', () => {
  it('records for 10s window then stops and stores run A', () => {
    let now = 1000;
    const rec = createRunRecorder({ now: () => now, durationMs: 10000, sampleEveryMs: 100 });
    expect(rec.state()).toBe('idle');
    rec.start();
    expect(rec.state()).toBe('recording');
    rec.push({ speed: 10, rpm: 3000, throttle: 1, brake: 0, tireTemps: { FL: 28, FR: 28, RL: 28, RR: 28 } });
    now += 200;
    rec.push({ speed: 20, rpm: 3200, throttle: 1, brake: 0, tireTemps: { FL: 28, FR: 28, RL: 28, RR: 28 } });
    now = 1000 + 10001;
    const done = rec.push({ speed: 30, rpm: 3400, throttle: 1, brake: 0, tireTemps: { FL: 28, FR: 28, RL: 28, RR: 28 } });
    expect(rec.state()).toBe('idle');
    expect(done).toBeTruthy();
    expect(rec.runs()[0].samples.length).toBeGreaterThanOrEqual(2);
    expect(rec.runs()[0].samples[0].relMs).toBe(0);
  });
  it('third recording overwrites oldest slot (max 2 runs)', () => {
    let now = 0;
    const rec = createRunRecorder({ now: () => now, durationMs: 300, sampleEveryMs: 100 });
    const finish = (v) => { rec.start(); rec.push({ speed: v, rpm: 1000, throttle: 1, brake: 0, tireTemps: {} }); now += 301; rec.push({ speed: v, rpm: 1000, throttle: 1, brake: 0, tireTemps: {} }); };
    finish(10); finish(20); finish(30);
    const runs = rec.runs();
    expect(runs).toHaveLength(2);
    expect(rec.getRun('A').samples[0].speed).toBe(30); // 3rd recording overwrites slot A
    expect(rec.getRun('B').samples[0].speed).toBe(20);
  });
  it('labels flip A -> B -> A across recordings', () => {
    let now = 0;
    const rec = createRunRecorder({ now: () => now, durationMs: 100, sampleEveryMs: 50 });
    const finish = () => { rec.start(); now += 101; rec.push({ speed: 5, rpm: 1, throttle: 0, brake: 0, tireTemps: {} }); };
    finish(); finish(); finish();
    expect(rec.runs().map(r => r.label)).toEqual(['A', 'B']);
  });
  it('allows selecting the next recording slot without breaking the automatic cycle', () => {
    let now = 0;
    const rec = createRunRecorder({ now: () => now, durationMs: 100, sampleEveryMs: 50 });
    const finish = (label) => {
      rec.start('supra', label);
      now += 101;
      return rec.push({ speed: 5, rpm: 1, throttle: 0, brake: 0, tireTemps: {} });
    };
    expect(finish('B').label).toBe('B');
    expect(finish(null).label).toBe('A');
    expect(() => rec.start('supra', 'C')).toThrow('Run label must be A, B, or null');
  });
  it('stores the drive mode captured when recording starts and cancels partial runs cleanly', () => {
    let now = 0;
    const rec = createRunRecorder({ now: () => now, durationMs: 100, sampleEveryMs: 50 });
    rec.start('supra', 'A', 'mt');
    rec.push({ speed: 10, rpm: 4000, throttle: 1, brake: 0 });
    now = 101;
    const finished = rec.push({ speed: 20, rpm: 5000, throttle: 1, brake: 0 });
    expect(finished.driveMode).toBe('mt');

    rec.start('supra', 'B', 'at');
    rec.push({ speed: 10, rpm: 4000, throttle: 1, brake: 0 });
    rec.cancel();
    expect(rec.isRecording()).toBe(false);
    expect(rec.getRun('A')).toBe(finished);
    expect(rec.getRun('B')).toBeNull();
  });
});

describe('createSampleRun', () => {
  it('10s/100ms + flags, speed rises then brakes then rises, finite channels', () => {
    const r = createSampleRun({ id: 'supra', engineType: 'ICE-TURBO', horsepower: 500, mass: 1400, maxSpeedKmh: 300, maxRPM: 7500, idleTarget: 900, gears: [3.1, 2.2, 1.6, 1.2, 0.95, 0.8], boostMin: -0.8, boostMax: 1.6, trackLengthM: 5807 });
    expect(r.sample).toBe(true); expect(r.carId).toBe('supra');
    expect(r.samples).toHaveLength(101);
    expect(r.samples[0].relMs).toBe(0); expect(r.samples[100].relMs).toBe(10000);
    expect(r.topSpeedKmh).toBeGreaterThan(150);
    expect(r.totalDistanceM).toBeGreaterThan(300);
    expect(r.samples[54].speed).toBeGreaterThan(r.samples[65].speed);
    expect(r.samples[100].speed).toBeGreaterThan(r.samples[65].speed);
    for (const s of r.samples) {
      expect(Number.isFinite(s.speed)).toBe(true); expect(Number.isFinite(s.rpm)).toBe(true);
      expect(Number.isFinite(s.throttle)).toBe(true); expect(Number.isFinite(s.brake)).toBe(true);
      expect(s.trackProgress).toBeGreaterThanOrEqual(0); expect(s.trackProgress).toBeLessThan(1);
    }
    expect(r.samples.some((s) => s.boostBar != null && s.boostBar > 0.3)).toBe(true);
  });
  it('EV: gear EV, powerKw regen negative under braking, turbo null; deterministic shape', () => {
    const ev = createSampleRun({ id: 'ev', engineType: 'EV', horsepower: 1000, powerKW: 800, regenKW: 300, mass: 2000, maxSpeedKmh: 320, maxRPM: 12000, trackLengthM: 5807 });
    expect(ev.samples.every((s) => s.gear === 'EV')).toBe(true);
    expect(ev.samples.every((s) => s.boostBar === null)).toBe(true);
    expect(ev.samples.some((s) => s.powerKw < 0)).toBe(true);
    const a = createSampleRun({}); const b = createSampleRun({});
    expect(a.samples.map((s) => s.speed)).toEqual(b.samples.map((s) => s.speed));
    expect(a.samples).toHaveLength(101);
  });
  it('gear climbs through the ratios as speed rises (gearTops not inverted)', () => {
    const r = createSampleRun({ id: 'supra', engineType: 'ICE-TURBO', horsepower: 500, mass: 1400, maxSpeedKmh: 300, maxRPM: 7500, idleTarget: 900, gears: [3.1, 2.2, 1.6, 1.2, 0.95, 0.8], boostMin: -0.8, boostMax: 1.6, trackLengthM: 5807 });
    const gears = [...new Set(r.samples.map((s) => s.gear))];
    expect(gears[0]).toBe(1);
    expect(Math.max(...gears)).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < gears.length; i++) expect(gears[i]).toBe(gears[i - 1] + 1);
    // at pull#1 peak speed the box must be in a high gear, not 1st
    const peak = r.samples.reduce((m, s) => (s.speed > m.speed ? s : m), r.samples[0]);
    expect(peak.gear).toBeGreaterThanOrEqual(5);
  });
  it('sample is per-car: different profiles give different top speed / distance', () => {
    const slow = createSampleRun({ id: 'ae86', engineType: 'ICE-NA', horsepower: 130, mass: 900, maxSpeedKmh: 180, maxRPM: 7800, idleTarget: 850, gears: [3.4, 2.3, 1.7, 1.3, 1.0, 0.84], trackLengthM: 5807 });
    const fast = createSampleRun({ id: 'f1', engineType: 'ICE-NA', horsepower: 950, mass: 800, maxSpeedKmh: 340, maxRPM: 18500, idleTarget: 4000, gears: [3.1, 2.4, 1.95, 1.62, 1.38, 1.18, 1.02], trackLengthM: 5807 });
    expect(fast.topSpeedKmh).toBeGreaterThan(slow.topSpeedKmh);
    expect(fast.totalDistanceM).toBeGreaterThan(slow.totalDistanceM);
    expect(fast.samples[50].rpm).toBeGreaterThan(slow.samples[50].rpm);
  });
});

describe('recorder remainingMs (REC countdown)', () => {
  it('counts down the 10s window while recording, clamped at 0', () => {
    let now = 1000;
    const rec = createRunRecorder({ now: () => now, durationMs: 10000, sampleEveryMs: 100 });
    expect(rec.remainingMs()).toBe(10000); // idle = full window ("10.0s")
    rec.start();
    expect(rec.remainingMs()).toBe(10000);
    now += 2500;
    expect(rec.remainingMs()).toBe(7500); // UI shows 7.5s
    now += 8000; // past deadline, not yet pushed/finished
    expect(rec.remainingMs()).toBe(0); // clamped, never negative
  });
  it('resets to the full window after recording finishes', () => {
    let now = 0;
    const rec = createRunRecorder({ now: () => now, durationMs: 1000, sampleEveryMs: 100 });
    rec.start();
    now += 1001;
    rec.push({ speed: 5, rpm: 1, throttle: 0, brake: 0, tireTemps: {} });
    expect(rec.isRecording()).toBe(false);
    expect(rec.remainingMs()).toBe(1000);
  });
});

describe('automatic performance box', () => {
  const sample = (t, speedKmh, over = {}) => ({
    t, carId: 'supra', carName: 'Toyota Supra', speedKmh, throttle: 1, brake: 0, gear: 1, ...over,
  });

  it('interpolates 0-100 and 100-200 times independently from REC', () => {
    const tracker = createPerformanceTracker();
    tracker.update(sample(0, 0));
    tracker.update(sample(200, 80));
    expect(tracker.update(sample(400, 120))).toBe(true);
    for (let speed = 130; speed <= 200; speed += 10) {
      tracker.update(sample((speed - 120) * 10 + 400, speed));
    }
    const best = tracker.bestRuns()[0];
    expect(best.zeroTo100.timeS).toBeCloseTo(0.3, 6);
    expect(best.hundredTo200.timeS).toBeCloseTo(0.9, 6);
  });

  it('measures quarter-mile time and interpolated trap speed', () => {
    const tracker = createPerformanceTracker();
    tracker.update(sample(0, 0));
    let t = 0, speed = 0, distanceM = 0;
    while (speed < 300) {
      const previousSpeed = speed;
      t += 100;
      speed = Math.min(300, speed + 10);
      tracker.update(sample(t, speed));
      distanceM += 0.5 * (previousSpeed / 3.6 + speed / 3.6) * 0.1;
    }
    let crossingTimeS = null;
    while (distanceM < QUARTER_MILE_METERS) {
      const distanceBefore = distanceM;
      t += 100;
      distanceM += (speed / 3.6) * 0.1;
      tracker.update(sample(t, 300));
      if (distanceM >= QUARTER_MILE_METERS) {
        crossingTimeS = (t - 100 + 100 * (QUARTER_MILE_METERS - distanceBefore) / (distanceM - distanceBefore)) / 1000;
      }
    }
    const quarter = tracker.bestRuns()[0].quarterMile;
    expect(quarter.timeS).toBeCloseTo(crossingTimeS, 6);
    expect(quarter.trapSpeedKmh).toBeCloseTo(300, 6);
  });

  it('keeps separate records per car and ignores reverse launches', () => {
    const tracker = createPerformanceTracker();
    tracker.update(sample(0, 0, { gear: 'R' }));
    expect(tracker.bestRuns()).toHaveLength(0);
    tracker.update(sample(10, 0));
    tracker.update(sample(110, 50));
    tracker.update(sample(210, 100));
    tracker.update(sample(500, 0, { carId: 'r34', carName: 'Skyline R34' }));
    tracker.update(sample(510, 0, { carId: 'r34', carName: 'Skyline R34' }));
    tracker.update(sample(710, 100, { carId: 'r34', carName: 'Skyline R34' }));
    expect(tracker.bestRuns().map((run) => run.carId)).toEqual(['supra', 'r34']);
    tracker.clear();
    expect(tracker.bestRuns()).toEqual([]);
  });
});

describe('Chặng 4: CSV export spec', () => {
  it('CSV_HEADER exact spec columns', () => {
    expect(CSV_HEADER).toBe('Time_s,Car_Model,Speed_kmh,RPM,Gear,Boost_or_Power,Throttle_pct,Brake_pct,Distance_m,Tire_Temp_Avg_C');
  });
  it('escapeCsvField RFC4180: comma, quote, newline', () => {
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField('line\nbreak')).toBe('"line\nbreak"');
    expect(escapeCsvField('plain')).toBe('plain');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
  });
  it('tireTempAvg averages finite temps, null when none', () => {
    expect(tireTempAvg({ FL: 30, FR: 31, RL: 32, RR: 33 })).toBeCloseTo(31.5, 6);
    expect(tireTempAvg({ FL: 30 })).toBeCloseTo(30, 6);
    expect(tireTempAvg({})).toBeNull();
    expect(tireTempAvg(null)).toBeNull();
    expect(tireTempAvg({ FL: NaN, FR: Infinity })).toBeNull();
  });
  it('full row: gear, boost/power, pct throttle/brake, avg tire', () => {
    const run = { carId: 'supra', samples: [
      { t: 0, relMs: 0, speed: 50, rpm: 6000, gear: 3, boostBar: 1.25, throttle: 0.8, brake: 0, tireTemps: { FL: 40, FR: 42, RL: 44, RR: 46 } },
      { t: 1000, relMs: 1000, speed: 60, rpm: 6500, gear: 3, boostBar: 1.5, throttle: 1, brake: 0.2, tireTemps: { FL: 41, FR: 43, RL: 45, RR: 47 } },
    ]};
    const lines = runsToCsv([['Run A', run]]).trim().split('\n');
    expect(lines[1]).toBe('0.00,supra,50.00,6000,3,1.25,80.00,0.00,0.00,43.00');
    expect(lines[2]).toBe('1.00,supra,60.00,6500,3,1.50,100.00,20.00,15.28,44.00');
  });
  it('EV gear label + powerKw fallback when boostBar absent', () => {
    const run = { carId: 'ev', samples: [{ t: 0, relMs: 0, speed: 10, rpm: 3000, gear: 'EV', powerKw: 320.5, throttle: 0.5, brake: 0, tireTemps: { FL: 30, FR: 30, RL: 30, RR: 30 } }] };
    const line = runsToCsv([['Run A', run]]).trim().split('\n')[1];
    expect(line).toContain(',EV,320.50,');
  });
  it('exports reverse gear as R', () => {
    const run = { carId: 'supra', samples: [{ t: 0, relMs: 0, speed: 5, rpm: 1200, gear: 'R', boostBar: 0, throttle: 0.5, brake: 0, tireTemps: {} }] };
    const line = runsToCsv([['Run A', run]]).trim().split('\n')[1];
    expect(line).toContain(',R,0.00,');
  });
  it('special chars in carId do not break columns (escaped)', () => {
    const run = { carId: 'su,p"ra\nx', samples: [{ t: 0, relMs: 0, speed: 1, rpm: 2, gear: 1, boostBar: 0.5, throttle: 0, brake: 0, tireTemps: {} }] };
    const csv = runsToCsv([['Run A', run]]);
    expect(csv).toContain('"su,p""ra\nx"');
  });
  it('recorder captures gear/boostBar/powerKw from snapshot-like sample', () => {
    let now = 0;
    const rec = createRunRecorder({ now: () => now, durationMs: 200, sampleEveryMs: 50 });
    rec.start('supra');
    rec.push({ speedKmh: 80, rpm: 7000, gear: 4, boostBar: 1.4, powerKw: 250, throttle: 1, brake: 0, tireTemps: { FL: 50, FR: 52, RL: 54, RR: 56 } });
    now += 201; rec.push({ speedKmh: 80, rpm: 7000, gear: 4, boostBar: 1.4, throttle: 1, brake: 0, tireTemps: {} });
    const s = rec.getRun('A').samples[0];
    expect(s.gear).toBe(4);
    expect(s.boostBar).toBeCloseTo(1.4, 6);
    expect(s.powerKw).toBeCloseTo(250, 6);
  });
});
