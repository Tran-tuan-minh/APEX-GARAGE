import { afterEach, describe, expect, it, vi } from 'vitest';
import { Telemetry, dynoDynamicsFor } from '../telemetry.js';

afterEach(() => vi.unstubAllGlobals());

describe('Dyno chart rendering', () => {
  it('draws the live dyno curve and values without a dyno chart tab', () => {
    const calls = [];
    const ctx = new Proxy({}, {
      get: (target, key) => key in target ? target[key] : () => calls.push(key),
    });
    const canvas = {
      width: 400,
      height: 180,
      clientWidth: 400,
      clientHeight: 180,
      getContext: () => ctx,
    };
    const values = {
      'dyno-hp-value': { textContent: '0 HP' },
      'dyno-torque-value': { textContent: '0 Nm' },
    };
    const telemetry = Object.assign(Object.create(Telemetry.prototype), {
      chartMode: 'live',
      dynoCtx: ctx,
      els: { 'dyno-canvas': canvas },
    });
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.stubGlobal('document', { getElementById: (id) => values[id] || null });

    telemetry.drawDyno({
      rpm: 3500,
      powerKw: 120,
      boostBar: 0.5,
      profile: {
        engineType: 'ICE-TURBO',
        maxRPM: 7500,
        horsepower: 320,
        torqueCurve: [[1000, 300], [4000, 400], [7500, 300]],
      },
    });

    expect(calls).toContain('clearRect');
    expect(values['dyno-hp-value'].textContent).toBe('161 HP');
    expect(values['dyno-torque-value'].textContent).toMatch(/^\d+ Nm$/);
  });
});

describe('Dyno dynamics calculations', () => {
  it('derives WHP, tractive force, accel, aero, rolling and P/W from snap', () => {
    const snap = {
      engineStarted: true, powerKw: 200, speedKmh: 100, throttle: 1, gLong: -0.5,
      gearRatio: 6, downforceN: 500, dragCdEff: 0.3,
      tuning: { boostBar: 2.2, finalDrive: 3.2, downforce: 25 },
      profile: { engineType: 'ICE-TURBO', mass: 1570, frontalArea: 2.4, rollingRes: 0.015, boostBar: 0.5 },
    };
    const d = dynoDynamicsFor(snap, 400);
    expect(d.wheelHp).toBeCloseTo(200 * 0.86 * 1.34102209, 3);
    expect(d.tractiveN).toBeCloseTo(400 * 6 / 0.33, 1);
    expect(d.accelMs2).toBeCloseTo(4.905, 3);
    expect(d.dragN).toBeGreaterThan(300);
    expect(d.rollingN).toBeGreaterThan(200);
    expect(d.powerToWeightHpT).toBeGreaterThan(d.wheelHp / 1.57);
  });
});

describe('Track systems panel rendering', () => {
  const TS_IDS = ['ts-s1', 'ts-s2', 'ts-s3', 'ts-s1-best', 'ts-s2-best', 'ts-s3-best', 'ts-trap',
    'ts-track-temp', 'ts-air-temp', 'ts-grip', 'ts-brake-force', 'ts-brake-press', 'ts-brake-bias',
    'ts-brake-fade', 'ts-downforce', 'ts-cd', 'ts-fuel-label', 'ts-fuel', 'ts-soc', 'ts-range',
    'ts-odometer', 'ts-trans-temp', 'ts-diff-temp', 'ts-gear-ratio'];
  function makeEl(initial = '') {
    const el = { textContent: initial, classes: new Set() };
    el.classList = {
      toggle: (c, on) => { if (on) el.classes.add(c); else el.classes.delete(c); },
      add: (...cs) => cs.forEach((c) => el.classes.add(c)),
      remove: (...cs) => cs.forEach((c) => el.classes.delete(c)),
      contains: (c) => el.classes.has(c),
    };
    return el;
  }
  function setup() {
    const els = Object.fromEntries(TS_IDS.map((id) => [id, makeEl()]));
    vi.stubGlobal('document', { getElementById: (id) => els[id] || null });
    const telemetry = Object.assign(Object.create(Telemetry.prototype), { cache: {} });
    return { els, telemetry };
  }
  const baseSnap = {
    profile: { engineType: 'ICE-TURBO' },
    trackSector: 2,
    sector1S: 12.345, sector2S: null, sector3S: 9.876,
    bestSector1S: 12.1, bestSector2S: null, bestSector3S: 9.5,
    trapSpeedKmh: 238.4, trackTempC: 41.6, airTempC: 31.2, trackGripPct: 118,
    brakeForcePct: 82, brakePressPct: 100, brakeBiasPctEff: 58, brakeFade: false,
    downforceN: 1450, dragCdEff: 0.31,
    fuelPct: 18, batterySocPct: 92, estRangeKm: 211, odometerKm: 12.34,
    transTempC: 88, diffTempC: 91, gearRatio: 4.2,
  };
  it('ICE: sector highlight, fuel % with amber warning, SoC placeholder, brake OK', () => {
    const { els, telemetry } = setup();
    telemetry._updateTrackSystems(baseSnap);
    expect(els['ts-s1'].textContent).toBe('12.345s');
    expect(els['ts-s2'].textContent).toBe('--:--.---');
    expect(els['ts-s1-best'].textContent).toBe('12.100s');
    expect(els['ts-s2'].classes.has('is-current')).toBe(true);
    expect(els['ts-s1'].classes.has('is-current')).toBe(false);
    expect(els['ts-s3'].classes.has('is-current')).toBe(false);
    expect(els['ts-trap'].textContent).toBe('238 km/h');
    expect(els['ts-fuel-label'].textContent).toBe('Fuel');
    expect(els['ts-fuel'].textContent).toBe('18%');
    expect(els['ts-fuel'].classes.has('warn-amber')).toBe(true);
    expect(els['ts-soc'].textContent).toBe('--%');
    expect(els['ts-soc'].classes.has('warn-red')).toBe(false);
    expect(els['ts-brake-fade'].textContent).toBe('OK');
    expect(els['ts-brake-fade'].classes.has('warn-red')).toBe(false);
    expect(els['ts-downforce'].textContent).toBe('1,450 N · 148 kg');
    expect(els['ts-cd'].textContent).toBe('0.310');
    expect(els['ts-odometer'].textContent).toBe('12.3 km');
    expect(els['ts-gear-ratio'].textContent).toBe('4.20');
  });
  it('EV: fuel cell shows SoC with red warning below 10%', () => {
    const { els, telemetry } = setup();
    telemetry._updateTrackSystems({
      ...baseSnap,
      profile: { engineType: 'EV' },
      fuelPct: null, batterySocPct: 8,
    });
    expect(els['ts-fuel-label'].textContent).toBe('Battery');
    expect(els['ts-fuel'].textContent).toBe('8%');
    expect(els['ts-fuel'].classes.has('warn-red')).toBe(true);
    expect(els['ts-soc'].textContent).toBe('8%');
    expect(els['ts-soc'].classes.has('warn-red')).toBe(true);
  });
  it('brake fade + hot drivetrain raise red/amber warnings', () => {
    const { els, telemetry } = setup();
    telemetry._updateTrackSystems({ ...baseSnap, brakeFade: true, transTempC: 135, diffTempC: 115 });
    expect(els['ts-brake-fade'].textContent).toBe('FADE');
    expect(els['ts-brake-fade'].classes.has('warn-red')).toBe(true);
    expect(els['ts-trans-temp'].classes.has('warn-red')).toBe(true);
    expect(els['ts-diff-temp'].classes.has('warn-amber')).toBe(true);
  });
});
