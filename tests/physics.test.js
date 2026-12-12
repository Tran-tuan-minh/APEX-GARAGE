// physics.test.js - TDD tests
import { describe, it, expect, vi, afterEach } from 'vitest';
afterEach(() => vi.restoreAllMocks());
describe('CAR_PROFILES', () => {
  it('defines 3 cars with correct limits', async () => {
    const m = await import('../physics.js');
    const p = m.CAR_PROFILES;
    expect(p.supra.maxSpeedKmh).toBe(290);
    expect(p.supra.maxRPM).toBe(7500);
    expect(p.supra.idleTarget).toBe(850);
    expect(p.ev.maxSpeedKmh).toBe(325);
    expect(p.ev.maxRPM).toBe(18000);
    expect(p.ev.idleTarget).toBe(0);
    expect(p.f1.maxSpeedKmh).toBe(350);
    expect(p.f1.maxRPM).toBe(18500);
    expect(p.f1.idleTarget).toBe(3500);
  });
});
describe('Extensible car profiles', () => {
  it('registers a new profile and simulates its own power limits', async () => {
    const { CarEngine, registerCarProfile } = await import('../physics.js');
    registerCarProfile({
      id: 'test-custom-ev', name: 'Test Custom EV', engineType: 'EV',
      maxRPM: 6000, idleTarget: 700, maxSpeedKmh: 240, mass: 1600,
      gears: [1], finalDrive: 8, torqueCurve: [[0, 100], [6000, 100]],
      powerKW: 300, regenKW: -80, dragCd: 0.3, frontalArea: 2,
      rollingRes: 0.015, brakeDecel: 8,
    });
    const engine = new CarEngine('test-custom-ev');
    const snap = engine.step({ throttle: 0.5 }, 1 / 60);
    expect(snap.id).toBe('test-custom-ev');
    expect(snap.powerKw).toBe(150);
    expect(snap.profile.maxSpeedKmh).toBe(240);
  });
});
describe('Ignition lifecycle', () => {
  it('runs the Supra startup flare, settles at idle, and zeros live telemetry on shutdown', async () => {
    const { CarEngine } = await import('../physics.js');
    const engine = new CarEngine('supra');
    engine.stopEngine();
    engine.startEngine();
    let peakRpm = 0;
    let snap;
    for (let i = 0; i < 66; i++) {
      snap = engine.step({ throttle: 0, brake: 0, steer: 0 }, 1 / 60);
      peakRpm = Math.max(peakRpm, snap.rpm);
    }
    expect(peakRpm).toBeCloseTo(2200, 0);
    expect(snap.rpm).toBeCloseTo(850, 0);
    engine.step({ throttle: 1, brake: 0, steer: 0 }, 1 / 30);
    const stopped = engine.stopEngine();
    expect(stopped.engineStarted).toBe(false);
    expect(stopped.speedKmh).toBe(0);
    expect(stopped.rpm).toBe(0);
    expect(stopped.boostBar).toBe(0);
    expect(stopped.powerKw).toBe(0);
    expect(stopped.gLat).toBe(0);
    expect(stopped.gLong).toBe(0);
    expect(stopped.throttle).toBe(0);
  });
  it('allows a zero-idle EV and keeps the Formula V10 at its configured idle', async () => {
    const { CarEngine } = await import('../physics.js');
    const ev = new CarEngine('ev');
    ev.startEngine();
    expect(ev.step({ throttle: 0 }, 1 / 60).rpm).toBe(0);
    const formula = new CarEngine('f1');
    formula.stopEngine();
    formula.startEngine();
    let snap;
    for (let i = 0; i < 66; i++) snap = formula.step({ throttle: 0 }, 1 / 60);
    expect(snap.rpm).toBeCloseTo(3500, 0);
  });
});
describe('Throttle', () => {
  it('throttle increases speed/RPM but caps', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    let s = e.step({ throttle: 1, brake: 0, steer: 0 }, 1/60);
    expect(s.rpm).toBeGreaterThan(e.profile.idleTarget);
    for (let i = 0; i < 600; i++) s = e.step({ throttle: 1, brake: 0, steer: 0 }, 1/60);
    expect(s.speedKmh).toBeGreaterThan(50);
    expect(s.speedKmh).toBeLessThanOrEqual(290);
    expect(s.rpm).toBeLessThanOrEqual(7500);
  });
});
describe('Turbo spool and thermal model', () => {
  it('holds boost back below spool RPM, then adds boost and longitudinal G above it', async () => {
    const { CarEngine } = await import('../physics.js');
    const lowRpm = new CarEngine('supra');
    const spooled = new CarEngine('supra');
    lowRpm.rpm = 3200;
    spooled.rpm = 4200;
    const low = lowRpm.step({ throttle: 1 }, 1 / 30);
    const high = spooled.step({ throttle: 1 }, 1 / 30);
    expect(low.boostBar).toBeLessThan(-0.75);
    expect(high.boostBar).toBeGreaterThan(low.boostBar + 0.05);
    expect(Math.abs(high.gLong)).toBeGreaterThan(Math.abs(low.gLong));
  });
  it('warms coolant and tires progressively under sustained throttle and cornering', async () => {
    const { CarEngine } = await import('../physics.js');
    const engine = new CarEngine('supra');
    const initialCoolant = engine.coolantTemp;
    const initialTires = { ...engine.tireTemps };
    let snap;
    for (let i = 0; i < 1800; i++) snap = engine.step({ throttle: 1, steer: 0.8 }, 1 / 60);
    expect(snap.coolantTemp).toBeGreaterThan(initialCoolant);
    expect(snap.tireTemps.FL).toBeGreaterThan(75);
    expect(snap.tireTemps.FL).toBeLessThan(100);
    expect(snap.tireTemps.RR).toBeGreaterThan(initialTires.RR);
    expect(snap.coolantTemp).toBeLessThan(130);
  });
});
describe('EV & F1 throttle', () => {
  it('EV throttle increases speed, caps at 325, powerKw>0', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('ev');
    let s;
    for (let i = 0; i < 600; i++) s = e.step({ throttle: 1, brake: 0, steer: 0 }, 1/60);
    expect(s.speedKmh).toBeGreaterThan(80);
    expect(s.speedKmh).toBeLessThanOrEqual(325);
    expect(s.powerKw).toBeGreaterThan(0);
  });
  it('F1 throttle increases speed, caps at 350', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('f1');
    let s;
    for (let i = 0; i < 900; i++) s = e.step({ throttle: 1, brake: 0, steer: 0 }, 1/60);
    expect(s.speedKmh).toBeGreaterThan(100);
    expect(s.speedKmh).toBeLessThanOrEqual(350);
    expect(s.rpm).toBeLessThanOrEqual(18500);
  });
});
describe('Turbo flutter', () => {
  it('boost>1.0 and release throttle => turboFlutter/event', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    e.boostBar = 1.6; e.prevThrottle = 1;
    const s = e.step({ throttle: 0, brake: 0, steer: 0 }, 1/60);
    const ev = e.drainEvents ? e.drainEvents() : [];
    expect(ev.some(x => x.type === 'turbo-flutter') || s.turboFlutter === true).toBe(true);
  });
  it('low boost release => no flutter', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    e.boostBar = 0.2; e.prevThrottle = 1;
    const s = e.step({ throttle: 0, brake: 0, steer: 0 }, 1/60);
    const ev = e.drainEvents ? e.drainEvents() : [];
    expect(ev.some(x => x.type === 'turbo-flutter') || s.turboFlutter === true).toBe(false);
  });
});
describe('Brake & Regen/DRS', () => {
  it('brake slows supra', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    let s;
    for (let i = 0; i < 120; i++) s = e.step({ throttle: 1, brake: 0, steer: 0 }, 1/60);
    const v0 = s.speedKmh;
    for (let i = 0; i < 60; i++) s = e.step({ throttle: 0, brake: 1, steer: 0 }, 1/60);
    expect(s.speedKmh).toBeLessThan(v0);
  });
  it('EV brake => regenKw < 0', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('ev');
    let s;
    for (let i = 0; i < 120; i++) s = e.step({ throttle: 1, brake: 0, steer: 0 }, 1/60);
    const v0 = s.speedKmh;
    for (let i = 0; i < 10; i++) s = e.step({ throttle: 0, brake: 1, steer: 0 }, 1/60);
    expect(s.regenKw).toBeLessThan(0);
    expect(s.speedKmh).toBeLessThan(v0);
  });
  it('EV coast => regenKw < 0', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('ev');
    let s;
    for (let i = 0; i < 180; i++) s = e.step({ throttle: 1, brake: 0, steer: 0 }, 1/60);
    s = e.step({ throttle: 0, brake: 0, steer: 0 }, 1/60);
    expect(s.regenKw).toBeLessThan(0);
  });
  it('F1 DRS opens >200, closes on brake', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('f1');
    e.speedMs = 220 / 3.6;
    let s = e.step({ throttle: 1, brake: 0, steer: 0 }, 1/60);
    expect(s.drsOpen).toBe(true);
    s = e.step({ throttle: 1, brake: 1, steer: 0 }, 1/60);
    expect(s.drsOpen).toBe(false);
  });
});
describe('Automatic transmission', () => {
  it('upshifts near redline in AT while MT holds the selected gear', async () => {
    const { CarEngine } = await import('../physics.js');
    const automatic = new CarEngine('supra');
    automatic.rpm = automatic.profile.maxRPM * 0.93;
    expect(automatic.step({ throttle: 1 }, 1 / 60).gear).toBe(2);
    const manual = new CarEngine('supra');
    manual.setManualMode(true);
    manual.rpm = manual.profile.maxRPM * 0.93;
    expect(manual.step({ throttle: 1 }, 1 / 60).gear).toBe(1);
  });
});
describe('Manual driving', () => {
  it('cycles through R, N and gears 1-6, with reverse drive and neutral revs', async () => {
    const { CarEngine } = await import('../physics.js');
    const engine = new CarEngine('supra');
    expect(engine.setManualMode(true)).toBe(true);
    expect(engine.gear).toBe(1);
    expect(engine.shiftGear(-1)).toBe('N');
    expect(engine.shiftGear(-1)).toBe('R');
    engine.step({ throttle: 1 }, 1 / 60);
    expect(engine.speedMs).toBeLessThan(0);
    expect(engine.shiftGear(1)).toBe('N');
    const neutral = engine.step({ throttle: 0.6 }, 1 / 60);
    expect(neutral.rpm).toBeGreaterThan(engine.profile.idleTarget);
    for (let i = 0; i < 6; i++) engine.shiftGear(1);
    expect(engine.gear).toBe(6);
  });
  it('matches RPM to current speed and gear ratio', async () => {
    const { CarEngine } = await import('../physics.js');
    const first = new CarEngine('supra');
    const third = new CarEngine('supra');
    first.setManualMode(true);
    third.setManualMode(true);
    third.shiftGear(1);
    third.shiftGear(1);
    first.speedMs = third.speedMs = 20;
    let firstSnap;
    let thirdSnap;
    for (let i = 0; i < 30; i++) {
      firstSnap = first.step({ throttle: 0 }, 1 / 60);
      thirdSnap = third.step({ throttle: 0 }, 1 / 60);
    }
    expect(firstSnap.rpm).toBeGreaterThan(thirdSnap.rpm);
  });
  it('reports positive longitudinal G and warms front tires under braking', async () => {
    const { CarEngine } = await import('../physics.js');
    const engine = new CarEngine('supra');
    engine.speedMs = 25;
    const before = { ...engine.tireTemps };
    let snap;
    for (let i = 0; i < 60; i++) snap = engine.step({ brake: 1 }, 1 / 60);
    expect(snap.gLong).toBeGreaterThan(0);
    expect(snap.tireTemps.FL).toBeGreaterThan(before.FL);
    expect(snap.tireTemps.FR).toBeGreaterThan(before.FR);
  });
  it('rev-matches a downshift and bounces off the manual rev limiter', async () => {
    const { CarEngine } = await import('../physics.js');
    const engine = new CarEngine('supra');
    engine.setManualMode(true);
    engine.shiftGear(1);
    engine.shiftGear(1);
    engine.speedMs = 30;
    engine.rpm = 4000;
    const matched = engine.shiftGear(-1);
    expect(matched).toBe(2);
    expect(engine.rpm).toBeGreaterThan(4000);
    expect(engine.drainEvents().some((event) => event.type === 'rev-match')).toBe(true);

    engine.gearPosition = 1;
    engine.gearIndex = 0;
    engine.speedMs = 50;
    engine.rpm = engine.profile.maxRPM;
    let sawCut = false;
    let minRpm = engine.rpm;
    let maxRpm = engine.rpm;
    for (let i = 0; i < 30; i++) {
      const snap = engine.step({ throttle: 1 }, 1 / 60);
      sawCut ||= snap.revLimiterCut;
      minRpm = Math.min(minRpm, snap.rpm);
      maxRpm = Math.max(maxRpm, snap.rpm);
    }
    expect(sawCut).toBe(true);
    expect(minRpm).toBeLessThan(maxRpm - 100);
    expect(maxRpm).toBeLessThanOrEqual(engine.profile.maxRPM);
  });
});
describe('Exhaust backfire', () => {
  it('supra >5500rpm + throttle release => backfire flag + exhaust-backfire event', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1); // deterministic: roll succeeds
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    e.boostBar = 1.5; e.prevThrottle = 1; e.rpm = 5800; e.speedMs = 30;
    const s = e.step({ throttle: 0, brake: 0, steer: 0 }, 1 / 60);
    const ev = e.drainEvents();
    expect(ev.some(x => x.type === 'exhaust-backfire')).toBe(true);
    expect(s.backfire).toBe(true);
    expect(s.exhaustBackfire).toBe(true); // alias kept for telemetry
    const bf = ev.find(x => x.type === 'exhaust-backfire');
    expect(bf.rpm).toBeGreaterThan(5500);
    expect(bf.intensity).toBeGreaterThan(0);
    expect(bf.durationS).toBeGreaterThanOrEqual(0.5);
    expect(bf.durationS).toBeLessThanOrEqual(1.2);
  });
  it('no backfire at/below 5500rpm', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    e.boostBar = 1.5; e.prevThrottle = 1; e.rpm = 5500; e.speedMs = 0;
    const s = e.step({ throttle: 0, brake: 0, steer: 0 }, 1 / 60);
    expect(s.backfire).toBe(false);
    expect(e.drainEvents().some(x => x.type === 'exhaust-backfire')).toBe(false);
  });
  it('f1 high rpm + release => exhaust-backfire, EV never', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { CarEngine } = await import('../physics.js');
    const f1 = new CarEngine('f1');
    f1.prevThrottle = 1; f1.rpm = 15000; f1.speedMs = 60;
    f1.step({ throttle: 0, brake: 0, steer: 0 }, 1 / 60);
    expect(f1.drainEvents().some(x => x.type === 'exhaust-backfire')).toBe(true);
    const ev = new CarEngine('ev');
    ev.prevThrottle = 1; ev.rpm = 12000; ev.speedMs = 50;
    ev.step({ throttle: 0, brake: 0, steer: 0 }, 1 / 60);
    expect(ev.drainEvents().some(x => x.type === 'exhaust-backfire')).toBe(false);
  });
  it('no backfire at low rpm or while throttle held', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { CarEngine } = await import('../physics.js');
    const a = new CarEngine('supra');
    a.boostBar = 1.5; a.prevThrottle = 1; a.rpm = 3000; a.speedMs = 10;
    a.step({ throttle: 0, brake: 0, steer: 0 }, 1 / 60);
    expect(a.drainEvents().some(x => x.type === 'exhaust-backfire')).toBe(false);
    const b = new CarEngine('supra');
    b.boostBar = 1.5; b.prevThrottle = 1; b.rpm = 7000; b.speedMs = 30;
    b.step({ throttle: 1, brake: 0, steer: 0 }, 1 / 60);
    expect(b.drainEvents().some(x => x.type === 'exhaust-backfire')).toBe(false);
  });
});
describe('Tuning Setup (physics)', () => {
  const DT = 1 / 60;
  const timeTo100 = (e) => {
    let t = 0;
    for (let i = 0; i < 60 * 30 && t < 30; i++) {
      t += DT;
      if (e.step({ throttle: 1, brake: 0, steer: 0 }, DT).speedKmh >= 100) return t;
    }
    return Infinity;
  };
  it('defaults expose stock tuning in snapshot', async () => {
    const { CarEngine } = await import('../physics.js');
    const s = new CarEngine('supra').step({ throttle: 0 }, DT);
    expect(s.tuning.boostBar).toBeCloseTo(0.8, 6);
    expect(s.tuning.finalDrive).toBeCloseTo(3.13, 6);
    expect(s.tuning.downforce).toBe(0);
  });
  it('finalDrive 4.50 reaches 100 km/h faster than 2.80', async () => {
    const { CarEngine } = await import('../physics.js');
    const long = new CarEngine('supra'); long.applyTuning({ finalDrive: 2.80 });
    const short = new CarEngine('supra'); short.applyTuning({ finalDrive: 4.50 });
    expect(timeTo100(short)).toBeLessThan(timeTo100(long));
  });
  it('boost 2.2 Bar accelerates clearly faster than stock 0.8', async () => {
    const { CarEngine } = await import('../physics.js');
    const stock = new CarEngine('supra'); stock.applyTuning({ boostBar: 0.8 });
    const max = new CarEngine('supra'); max.applyTuning({ boostBar: 2.2 });
    expect(timeTo100(max)).toBeLessThan(timeTo100(stock) * 0.92);
  });
  it('boost tuning pushes the boost gauge higher at full throttle', async () => {
    const { CarEngine } = await import('../physics.js');
    const stock = new CarEngine('supra'); stock.applyTuning({ boostBar: 0.8 });
    const max = new CarEngine('supra'); max.applyTuning({ boostBar: 2.2 });
    let a, b;
    for (let i = 0; i < 180; i++) { a = stock.step({ throttle: 1 }, DT); b = max.step({ throttle: 1 }, DT); }
    expect(b.boostBar).toBeGreaterThan(a.boostBar + 0.5);
  });
  it('short final drive lowers reachable top speed in top gear', async () => {
    const { CarEngine } = await import('../physics.js');
    const long = new CarEngine('supra'); long.applyTuning({ finalDrive: 2.80 });
    const short = new CarEngine('supra'); short.applyTuning({ finalDrive: 4.50 });
    let a, b;
    for (let i = 0; i < 60 * 20; i++) { a = long.step({ throttle: 1 }, DT); b = short.step({ throttle: 1 }, DT); }
    expect(b.speedKmh).toBeLessThan(a.speedKmh);
  });
  it('downforce 100 increases lateral G and lowers top speed vs 0', async () => {
    const { CarEngine } = await import('../physics.js');
    const loose = new CarEngine('supra'); loose.applyTuning({ downforce: 0 });
    const grippy = new CarEngine('supra'); grippy.applyTuning({ downforce: 100 });
    let a, b;
    for (let i = 0; i < 240; i++) { a = loose.step({ throttle: 1, steer: 1 }, DT); b = grippy.step({ throttle: 1, steer: 1 }, DT); }
    expect(Math.abs(b.gLat)).toBeGreaterThan(Math.abs(a.gLat));
    expect(b.grip).toBeGreaterThan(a.grip);
    const longLoose = new CarEngine('supra'); longLoose.applyTuning({ downforce: 0 });
    const longGrippy = new CarEngine('supra'); longGrippy.applyTuning({ downforce: 100 });
    let c, d;
    for (let i = 0; i < 60 * 20; i++) { c = longLoose.step({ throttle: 1 }, DT); d = longGrippy.step({ throttle: 1 }, DT); }
    expect(d.speedKmh).toBeLessThan(c.speedKmh);
  });
  it('applyTuning clamps to slider ranges and ignores junk', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    e.applyTuning({ boostBar: 99, finalDrive: 0.1, downforce: 999 });
    const s = e.step({ throttle: 0 }, DT);
    expect(s.tuning.boostBar).toBeLessThanOrEqual(2.2);
    expect(s.tuning.finalDrive).toBeGreaterThanOrEqual(2.8);
    expect(s.tuning.downforce).toBe(100);
    expect(() => e.applyTuning(null)).not.toThrow();
    expect(() => e.applyTuning({ boostBar: NaN })).not.toThrow();
    expect(e.step({ throttle: 0 }, DT).tuning.boostBar).toBeLessThanOrEqual(2.2);
  });
  it('tuning does not mutate the frozen car profile', async () => {
    const { CarEngine, CAR_PROFILES } = await import('../physics.js');
    const e = new CarEngine('supra');
    e.applyTuning({ boostBar: 2.2, finalDrive: 4.5, downforce: 100 });
    e.step({ throttle: 1 }, DT);
    expect(CAR_PROFILES.supra.boostMax).toBe(1.8);
    expect(CAR_PROFILES.supra.finalDrive).toBe(3.13);
  });
  it('boost slider does not change EV power output', async () => {
    const { CarEngine } = await import('../physics.js');
    const a = new CarEngine('ev'); a.applyTuning({ boostBar: 0.8 });
    const b = new CarEngine('ev'); b.applyTuning({ boostBar: 2.2 });
    let sa, sb;
    for (let i = 0; i < 120; i++) { sa = a.step({ throttle: 1 }, DT); sb = b.step({ throttle: 1 }, DT); }
    expect(sb.powerKw).toBeCloseTo(sa.powerKw, 6);
    expect(sb.speedKmh).toBeCloseTo(sa.speedKmh, 6);
  });
});
describe('Edge cases', () => {
  it('null/empty input does not crash', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    expect(() => e.step({}, 1/60)).not.toThrow();
    expect(() => e.step(null, 1/60)).not.toThrow();
  });
  it('invalid dt capped, speed <= max', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    const s1 = e.step({ throttle: 1 }, 0);
    const s2 = e.step({ throttle: 1 }, 999);
    expect(s1.speedKmh).toBeLessThanOrEqual(290);
    expect(s2.speedKmh).toBeLessThanOrEqual(290);
  });
  it('unknown car falls back to supra', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('unknown_xyz');
    expect(e.carId).toBe('supra');
  });
  it('switchCar clamps speed', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('f1');
    e.speedMs = 300 / 3.6;
    e.switchCar('supra');
    expect(e.speedKmh).toBeLessThanOrEqual(290);
  });
  it('tire temps within 20..160', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('ev');
    let s;
    for (let i = 0; i < 300; i++) s = e.step({ throttle: 1, brake: 0, steer: 0.8 }, 1/60);
    for (const k of ['FL','FR','RL','RR']) {
      expect(s.tireTemps[k]).toBeGreaterThanOrEqual(20);
      expect(s.tireTemps[k]).toBeLessThanOrEqual(160);
    }
    expect(Math.max(...Object.values(s.tireTemps))).toBeLessThan(80);
  });
});
describe('Track Systems panel (physics)', () => {
  const DT = 1 / 60;
  const NEW_FIELDS = ['sector1S', 'sector2S', 'sector3S', 'bestSector1S', 'bestSector2S', 'bestSector3S',
    'trapSpeedKmh', 'trackTempC', 'airTempC', 'trackGripPct', 'brakeForcePct', 'brakePressPct',
    'brakeFade', 'downforceN', 'dragCdEff', 'fuelPct', 'estRangeKm', 'odometerKm', 'transTempC',
    'diffTempC', 'gearRatio'];
  it('exposes sector/lap, brake/aero and fuel/drivetrain fields in snapshot', async () => {
    const { CarEngine } = await import('../physics.js');
    const s = new CarEngine('supra').step({ throttle: 1 }, DT);
    for (const k of NEW_FIELDS) expect(s[k], k).not.toBeUndefined();
    expect(Number.isFinite(s.downforceN)).toBe(true);
    expect(Number.isFinite(s.dragCdEff)).toBe(true);
    expect(Number.isFinite(s.fuelPct)).toBe(true);
    expect(s.fuelPct).toBeGreaterThan(0);
    expect(s.fuelPct).toBeLessThanOrEqual(92);
    expect(s.gearRatio).toBeGreaterThan(1);
    expect(s.trackGripPct).toBeGreaterThan(0);
  });
  it('EV snapshot uses battery SoC and null fuel', async () => {
    const { CarEngine } = await import('../physics.js');
    const s = new CarEngine('ev').step({ throttle: 1 }, DT);
    expect(s.fuelPct).toBeNull();
    expect(Number.isFinite(s.batterySocPct)).toBe(true);
    expect(Number.isFinite(s.estRangeKm)).toBe(true);
    expect(s.transTempC).toBeGreaterThan(0);
  });
  it('records sector, best sector and speed trap as it crosses boundaries', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    e.startEngine();
    let s;
    for (let i = 0; i < 60 * 60; i++) s = e.step({ throttle: 1 }, DT);
    expect(s.trackSector).toBeGreaterThanOrEqual(1);
    expect(s.trackSector).toBeLessThanOrEqual(3);
    expect(Number.isFinite(s.sector1S)).toBe(true);
    expect(s.sector1S).toBeGreaterThan(0);
    expect(Number.isFinite(s.bestSector1S)).toBe(true);
    expect(s.bestSector1S).toBeLessThanOrEqual(s.sector1S);
    expect(s.trapSpeedKmh).toBeGreaterThan(0);
    expect(s.odometerKm).toBeGreaterThan(0);
    expect(s.odometerKm).toBeCloseTo(s.distanceM / 1000, 3);
  });
  it('brake fade engages at >=90% disc temp and scales brake force by 0.82', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    e.speedMs = 30;
    for (const k of ['FL', 'FR', 'RL', 'RR']) e.tires[k].brakeDiscTempC = 450;
    let s = e.step({ throttle: 0, brake: 1 }, DT);
    expect(s.brakeFade).toBe(true);
    expect(s.brakePressPct).toBe(100);
    expect(s.brakeForcePct).toBeCloseTo(82, 0);
    for (const k of ['FL', 'FR', 'RL', 'RR']) e.tires[k].brakeDiscTempC = 80;
    s = e.step({ throttle: 0, brake: 1 }, DT);
    expect(s.brakeFade).toBe(false);
    expect(s.brakeForcePct).toBe(100);
  });
  it('stopEngine zeroes track systems but keeps odometer and fuel; switchCar resets all', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    e.startEngine();
    let s;
    for (let i = 0; i < 600; i++) s = e.step({ throttle: 1 }, DT);
    const odoBefore = s.odometerKm;
    const fuelBefore = s.fuelPct;
    const stopped = e.stopEngine();
    expect(stopped.sector1S).toBeNull();
    expect(stopped.bestSector1S).toBeNull();
    expect(stopped.trapSpeedKmh).toBe(0);
    expect(stopped.brakeFade).toBe(false);
    expect(stopped.downforceN).toBe(0);
    expect(stopped.transTempC).toBe(0);
    expect(stopped.odometerKm).toBeCloseTo(odoBefore, 6);
    expect(stopped.fuelPct).toBeCloseTo(fuelBefore, 6);
    e.switchCar('ev');
    const switched = e.snapshot();
    expect(switched.odometerKm).toBe(0);
    expect(switched.fuelPct).toBeNull();
  });
  it('downforce grows with speed and tuning, Cd reflects tuning', async () => {
    const { CarEngine } = await import('../physics.js');
    const stock = new CarEngine('supra');
    stock.speedMs = 200 / 3.6;
    const tuned = new CarEngine('supra');
    tuned.applyTuning({ downforce: 100 });
    tuned.speedMs = 200 / 3.6;
    const sStock = stock.step({ throttle: 0 }, DT);
    const sTuned = tuned.step({ throttle: 0 }, DT);
    expect(sTuned.downforceN).toBeGreaterThan(sStock.downforceN * 3);
    expect(sTuned.dragCdEff).toBeGreaterThan(sStock.dragCdEff);
    expect(Number.isFinite(sTuned.downforceN)).toBe(true);
  });
  it('sustained driving keeps every new field finite (no NaN)', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('f1');
    e.startEngine();
    let s;
    for (let i = 0; i < 900; i++) s = e.step({ throttle: 1, brake: i % 8 < 2 ? 1 : 0, steer: 0.5 }, DT);
    for (const k of ['downforceN', 'dragCdEff', 'fuelPct', 'estRangeKm', 'odometerKm', 'transTempC', 'diffTempC', 'trackGripPct', 'trapSpeedKmh']) {
      expect(Number.isFinite(s[k]), k).toBe(true);
    }
    expect(s.downforceN).toBeGreaterThan(0);
    expect(s.fuelPct).toBeLessThan(92);
    expect(s.odometerKm).toBeGreaterThan(0);
  });
});


