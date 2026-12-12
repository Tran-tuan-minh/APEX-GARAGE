// advanced-features.test.js — Track/Weather, Race Engineer, Head-to-Head
import { describe, it, expect } from 'vitest';

describe('Track/Weather conditions (physics)', () => {
  it('defaults to dry 32°C with grip factor 1 and exposes snapshot fields', async () => {
    const { CarEngine, TRACK_CONDITIONS, trackConditionFor } = await import('../physics.js');
    expect(TRACK_CONDITIONS.dry.ambientC).toBe(32);
    expect(TRACK_CONDITIONS.dry.gripFactor).toBe(1);
    expect(TRACK_CONDITIONS.rain.ambientC).toBe(18);
    expect(TRACK_CONDITIONS.rain.gripFactor).toBe(0.65);
    expect(TRACK_CONDITIONS.rain.wet).toBe(true);
    expect(TRACK_CONDITIONS.night.ambientC).toBe(12);
    expect(TRACK_CONDITIONS.night.gripFactor).toBe(0.88);
    expect(trackConditionFor('bogus').id).toBe('dry');
    const s = new CarEngine('supra').step({ throttle: 0 }, 1 / 60);
    expect(s.trackConditionId).toBe('dry');
    expect(s.ambientTempC).toBe(32);
    expect(s.trackCondition.label).toContain('32°C');
  });

  it('rain reduces grip ~35% and re-seeds tire temps colder', async () => {
    const { CarEngine } = await import('../physics.js');
    const e = new CarEngine('supra');
    const dryGrip = e.step({ throttle: 0 }, 1 / 60).grip;
    const cond = e.setTrackCondition('rain');
    expect(cond.id).toBe('rain');
    expect(e.tireTemps.FL).toBe(18);
    const wet = e.step({ throttle: 0 }, 1 / 60);
    expect(wet.trackConditionId).toBe('rain');
    expect(wet.ambientTempC).toBe(18);
    expect(wet.grip).toBeCloseTo(dryGrip * 0.65, 3);
    expect(wet.trackGripPct).toBeLessThan(70);
    expect(e.drainEvents().some((x) => x.type === 'track-condition-changed')).toBe(true);
    // unknown id falls back to dry, and re-selecting the same condition is a no-op (no extra event)
    expect(e.setTrackCondition('bogus').id).toBe('dry');
    e.drainEvents();
    e.setTrackCondition('dry');
    expect(e.drainEvents()).toHaveLength(0);
  });

  it('night is colder and slower to warm tires than dry', async () => {
    const { CarEngine } = await import('../physics.js');
    const dry = new CarEngine('supra');
    const night = new CarEngine('supra');
    night.setTrackCondition('night');
    expect(night.tireTemps.FL).toBe(16);
    let sd, sn;
    for (let i = 0; i < 600; i++) {
      sd = dry.step({ throttle: 1, steer: 0.5 }, 1 / 60);
      sn = night.step({ throttle: 1, steer: 0.5 }, 1 / 60);
    }
    expect(sn.grip).toBeLessThan(sd.grip);
    expect(sn.tireTemps.FL).toBeLessThan(sd.tireTemps.FL);
    expect(sn.ambientTempC).toBe(12);
  });


describe('Race Engineer (engineer.js)', () => {
  it('warns on hot tires, wet TC, low battery, limp and DRS; cooldown suppresses repeats', async () => {
    const { createRaceEngineer } = await import('../engineer.js');
    const eng = createRaceEngineer({ lang: 'vi' });
    const hot = { tireTemps: { FL: 110, FR: 90, RL: 88, RR: 92 }, profile: { engineType: 'ICE-TURBO' } };
    expect(eng.evaluate(hot, 1000).map((e) => e.rule)).toContain('tire-overheat');
    expect(eng.evaluate(hot, 2000)).toHaveLength(0); // inside 12s cooldown
    expect(eng.evaluate(hot, 14000).map((e) => e.rule)).toContain('tire-overheat'); // cooldown expired

    const wetTc = { tireTemps: { FL: 60 }, trackConditionId: 'rain', tractionControlActive: true, slipRatioPct: 45, profile: { engineType: 'ICE-NA' } };
    expect(eng.evaluate(wetTc, 20000).map((e) => e.rule)).toContain('wet-tc');

    const evLow = { profile: { engineType: 'EV' }, batterySocPct: 20, tireTemps: {} };
    expect(eng.evaluate(evLow, 21000).map((e) => e.rule)).toContain('low-battery');

    const limp = { profile: { engineType: 'ICE-TURBO' }, limpMode: true, tireTemps: {} };
    expect(eng.evaluate(limp, 22000).map((e) => e.rule)).toContain('limp-mode');

    const drs = { profile: { engineType: 'ICE-NA', drsThresholdKmh: 200 }, drsOpen: true, drsAngle: 32, tireTemps: {} };
    expect(eng.evaluate(drs, 23000).map((e) => e.rule)).toContain('drs-open');
  });

  it('praises records, announces weather, supports EN and caps the log', async () => {
    const { createRaceEngineer } = await import('../engineer.js');
    const eng = createRaceEngineer({ lang: 'en' });
    const praise = eng.praiseRecord({ timeS: 3.42 }, 1000);
    expect(praise.level).toBe('success');
    expect(praise.text).toContain('3.42');
    const weather = eng.announce('weather-changed', { label: 'Trời Mưa Ướt (18°C)', labelEn: 'Wet Rain (18°C)' }, 2000);
    expect(weather.text).toContain('Wet Rain');
    eng.setLang('vi');
    expect(eng.announce('weather-changed', { label: 'Đêm Lạnh (12°C)' }, 3000).text).toContain('Đêm Lạnh');
    for (let i = 0; i < 40; i++) eng.announce('engine-started', {}, 4000 + i);
    expect(eng.entries()).toHaveLength(30);
  });

  it('speaks through injected synth only when enabled, with vi-VN/en-US lang', async () => {
    const { createSpeechSpeaker } = await import('../engineer.js');
    const spoken = [];
    const fake = {
      speak(u) { spoken.push(u); },
      cancel() { this.cancelled = true; },
      Utterance: class { constructor(t) { this.text = t; } },
    };
    const speaker = createSpeechSpeaker(fake, { lang: 'vi' });
    expect(speaker.speak('hello')).toBe(false); // disabled by default
    speaker.setEnabled(true);
    expect(speaker.speak('xin chào')).toBe(true);
    expect(spoken[0].lang).toBe('vi-VN');
    speaker.setLang('en');
    expect(speaker.speak('hello')).toBe(true);
    expect(spoken[1].lang).toBe('en-US');
    speaker.setEnabled(false);
    expect(speaker.speak('again')).toBe(false);
    expect(spoken).toHaveLength(2);
  });
});

describe('Head-to-Head (head2head.js)', () => {
  it('computes theory rows in supra/ev/f1 order and picks winners per metric', async () => {
    const { CAR_PROFILES } = await import('../physics.js');
    const { compareThreeCars, bestInRow } = await import('../head2head.js');
    const profiles = { supra: CAR_PROFILES.supra, ev: CAR_PROFILES.ev, f1: CAR_PROFILES.f1 };
    const rows = compareThreeCars({ profiles, bestRuns: [] });
    expect(rows.map((r) => r.id)).toEqual(['supra', 'ev', 'f1']);
    // Formula V10 has the best power/weight and cornering grip; braked distance favors the highest brakeDecel
    expect(bestInRow(rows, 'powerToWeightKwT', false).id).toBe('f1');
    expect(bestInRow(rows, 'maxCorneringG', false).id).toBe('f1');
    expect(bestInRow(rows, 'braking100to0M', true).id).toBe('f1');
    // no live runs yet -> acceleration times stay null (shown as -- in UI)
    for (const r of rows) {
      expect(r.zeroTo100S).toBeNull();
      expect(r.hundredTo200S).toBeNull();
      expect(Number.isFinite(r.powerToWeightKwT)).toBe(true);
      expect(r.powerToWeightKwT).toBeGreaterThan(0);
    }
    // braking distance sanity: 100 km/h at 13 m/s^2 (F1) ≈ 29.6 m
    expect(rows[2].braking100to0M).toBeCloseTo(29.6, 0);
  });

  it('merges live best runs per car', async () => {
    const { CAR_PROFILES } = await import('../physics.js');
    const { compareThreeCars, bestInRow } = await import('../head2head.js');
    const profiles = { supra: CAR_PROFILES.supra, ev: CAR_PROFILES.ev, f1: CAR_PROFILES.f1 };
    const rows = compareThreeCars({
      profiles,
      bestRuns: [
        { carId: 'supra', zeroTo100: { timeS: 4.6 }, hundredTo200: { timeS: 9.1 }, quarterMile: { timeS: 12.4, trapSpeedKmh: 185 } },
        { carId: 'ev', zeroTo100: { timeS: 2.9 }, hundredTo200: { timeS: 6.8 }, quarterMile: { timeS: 10.2, trapSpeedKmh: 210 } },
      ],
    });
    expect(rows[0].zeroTo100S).toBe(4.6);
    expect(rows[1].zeroTo100S).toBe(2.9);
    expect(rows[2].zeroTo100S).toBeNull(); // F1 has no run yet
    expect(bestInRow(rows, 'zeroTo100S', true).id).toBe('ev');
    expect(rows[0].trapSpeedKmh).toBe(185);
  });
});

  it('wet track engages TC earlier (threshold 38 vs 52)', async () => {
    const { CarEngine } = await import('../physics.js');
    const dry = new CarEngine('supra');
    const wet = new CarEngine('supra');
    wet.setTrackCondition('rain');
    let sawSlipBand = false;
    for (let i = 0; i < 600; i++) {
      const sw = wet.step({ throttle: 1 }, 1 / 60);
      if (sw.slipRatioPct > 38 && sw.slipRatioPct < 52 && sw.tractionControlActive) sawSlipBand = true;
    }
    expect(sawSlipBand).toBe(true);
  });
});
