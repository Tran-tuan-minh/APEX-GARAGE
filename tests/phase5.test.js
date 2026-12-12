// phase5.test.js — JDM GARAGE & MAPS: catalog xe moi (redline/boost/HP), audio NA, supra 1.8 bar
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, '..', 'index.html'), 'utf8');
const catalogMatch = html.match(/<script type="application\/json" id="vehicle-catalog">([\s\S]*?)<\/script>/);
const catalog = JSON.parse(catalogMatch[1]);
const byId = Object.fromEntries(catalog.map((c) => [c.id, c]));

async function freshPhysicsWithCatalog() {
  const m = await import('../physics.js');
  for (const entry of catalog) {
    if (!m.CAR_PROFILES[entry.id]) m.registerCarProfile({ ...entry.profile, id: entry.id, name: entry.name });
  }
  return m;
}

beforeEach(() => {
  // registerCarProfile mutates CAR_PROFILES — fresh module per test to avoid double-registration
  return import('vitest').then(({ vi }) => vi.resetModules());
});

describe('Garage catalog (index.html #vehicle-catalog)', () => {
  it('ships all 8 cars with spec-correct redline / boost / HP', () => {
    expect(catalog.map((c) => c.id)).toEqual(['supra', 'ev', 'f1', 'r34', 'rx7', 's15', 'ae86', 'nsx']);
    expect(byId.supra.profile.maxRPM).toBe(7500);
    expect(byId.supra.profile.boostMax).toBe(1.8);
    expect(byId.ev.profile.powerKW).toBe(800);
    expect(byId.f1.profile.maxRPM).toBe(18500);
    expect(byId.rx7.profile.maxRPM).toBe(9000); // rotary redline 9.000 RPM
    expect(byId.rx7.profile.horsepower).toBe(276);
    expect(byId.r34.profile.maxRPM).toBe(8000);
    expect(byId.r34.profile.boostMax).toBe(1.6);
    expect(byId.r34.profile.horsepower).toBe(280);
    expect(byId.s15.profile.boostMax).toBe(1.3);
    expect(byId.s15.profile.horsepower).toBe(250);
    expect(byId.ae86.profile.maxRPM).toBe(7800);
    expect(byId.ae86.profile.engineType).toBe('ICE-NA');
    expect(byId.ae86.profile.auxType).toBe('throttle');
    expect(byId.nsx.profile.engineType).toBe('ICE-NA');
    expect(byId.nsx.profile.horsepower).toBe(276);
  });

  it('supra stock specs: 320 HP and 1.8 bar max boost (base profiles)', async () => {
    const m = await import('../physics.js');
    expect(byId.supra.profile.maxRPM).toBe(m.CAR_PROFILES.supra.maxRPM);
    expect(byId.supra.profile.boostMax).toBe(m.CAR_PROFILES.supra.boostMax);
    expect(byId.supra.profile.horsepower).toBe(m.CAR_PROFILES.supra.horsepower);
    expect(m.CAR_PROFILES.supra.boostMax).toBe(1.8);
    expect(m.CAR_PROFILES.supra.horsepower).toBe(320);
    expect(m.CAR_PROFILES.ev.horsepower).toBe(1073);
    expect(m.CAR_PROFILES.f1.horsepower).toBe(950);
  });
});

describe('Garage cars drive with their own limits', () => {
  it('RX-7 revs to its 9.000 RPM redline and builds boost', async () => {
    const { CarEngine } = await freshPhysicsWithCatalog();
    const e = new CarEngine('rx7');
    let s;
    for (let i = 0; i < 600; i++) s = e.step({ throttle: 1 }, 1 / 60);
    expect(s.rpm).toBeGreaterThan(7500);
    expect(s.rpm).toBeLessThanOrEqual(9000);
    expect(s.boostBar).toBeGreaterThan(0.5);
    expect(e.profile.horsepower).toBe(276);
  });

  it('AE86 (NA) never builds boost — boost stays 0 bar', async () => {
    const { CarEngine } = await freshPhysicsWithCatalog();
    const e = new CarEngine('ae86');
    let s;
    for (let i = 0; i < 600; i++) s = e.step({ throttle: 1 }, 1 / 60);
    expect(s.speedKmh).toBeGreaterThan(60); // it does drive...
    expect(s.boostBar).toBe(0); // ...but naturally aspirated
    expect(s.rpm).toBeLessThanOrEqual(7800);
  });

  it('switchCar across garage cars clamps speed and resets boost', async () => {
    const { CarEngine } = await freshPhysicsWithCatalog();
    const e = new CarEngine('supra');
    for (let i = 0; i < 300; i++) e.step({ throttle: 1 }, 1 / 60);
    e.switchCar('ae86');
    expect(e.profile.maxRPM).toBe(7800);
    expect(e.boostBar).toBe(0);
    expect(e.speedKmh).toBeLessThanOrEqual(225);
    e.switchCar('rx7');
    expect(e.profile.maxRPM).toBe(9000);
    expect(e.boostBar).toBeLessThanOrEqual(0); // boostMin while stationary
  });
});

describe('Audio: NA garage cars have no turbo/BOV', () => {
  it('ae86/nsx sync to silent-turbo profiles; r34 keeps BOV', async () => {
    const { AudioEngine } = await import('../audio.js');
    const a = new AudioEngine();
    a.setCar('ae86', { engineType: 'ICE-NA' });
    expect(a.jdmProfileId).toBe('ae86');
    expect(a.jdmProfile.bov.enabled).toBe(false);
    expect(a.jdmProfile.turboGainBase).toBe(0);
    a.setCar('nsx', { engineType: 'ICE-NA' });
    expect(a.jdmProfileId).toBe('nsx');
    expect(a.jdmProfile.bov.enabled).toBe(false);
    a.setCar('r34', { engineType: 'ICE-TURBO' });
    expect(a.jdmProfileId).toBe('r34');
    expect(a.jdmProfile.bov.enabled).toBe(true);
    a.setCar('unknown', { engineType: 'EV' });
    expect(a.jdmProfileId).toBe('supra'); // fallback keeps widget sane
  });
});
