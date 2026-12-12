// physics.js — Car Engine (3 profiles, immutable config, mutable instance state)
const MAX_SPEED_F1 = 350;
export const CAR_PROFILES = {
  supra: Object.freeze({
    id: 'supra', name: 'Toyota Supra MK4 (2JZ-GTE turbo)', engineType: 'ICE-TURBO',
    maxRPM: 7500, idleTarget: 850, startupFlareRpm: 2200, maxSpeedKmh: 290, mass: 1570,
    gears: Object.freeze([2.97, 2.05, 1.51, 1.18, 0.92, 0.72]), finalDrive: 3.13,
    torqueCurve: Object.freeze([[1000,315],[2000,360],[3000,435],[4000,460],[4800,480],[6000,440],[7500,320]]),
    boostMin: -0.8, boostMax: 1.8, boostTau: 0.85, horsepower: 320,
    dragCd: 0.31, frontalArea: 2.4, rollingRes: 0.015, brakeDecel: 8.0,
    frictionLimitG: 2.0, brakeBiasPct: 58, brakeDiscMaxTempC: 450, trackLengthM: 5807,
  }),
  ev: Object.freeze({
    id: 'ev', name: 'APEX EV-GT1 (800kW)', engineType: 'EV',
    maxRPM: 18000, idleTarget: 0, startupFlareRpm: 0, maxSpeedKmh: 325, mass: 1950,
    gears: Object.freeze([1.0]), finalDrive: 7.2,
    torqueCurve: Object.freeze([[0,2000],[4500,2000],[9000,1600],[14000,550],[18000,350]]),
    powerKW: 800, regenKW: -250, horsepower: 1073,
    dragCd: 0.22, frontalArea: 1.9, rollingRes: 0.012, brakeDecel: 9.0,
    frictionLimitG: 2.0, brakeBiasPct: 52, brakeDiscMaxTempC: 420, batteryCapacityKwh: 120, trackLengthM: 5807,
  }),
  f1: Object.freeze({
    id: 'f1', name: 'Formula V10 (NA)', engineType: 'ICE-NA',
    maxRPM: 18500, idleTarget: 3500, startupFlareRpm: 5000, maxSpeedKmh: MAX_SPEED_F1, mass: 795,
    gears: Object.freeze([3.1, 2.4, 1.95, 1.62, 1.38, 1.18, 1.02]), finalDrive: 4.5,
    torqueCurve: Object.freeze([[4000,250],[8000,380],[12000,450],[16000,430],[18500,350]]),
    drsThresholdKmh: 200, dragCd: 0.85, dragCdNormal: 0.85, dragCdDRS: 0.45, frontalArea: 1.8, horsepower: 950,
    rollingRes: 0.018, brakeDecel: 13,
    frictionLimitG: 3.5, brakeBiasPct: 56, brakeDiscMaxTempC: 800, trackLengthM: 5807,
  }),
};

export function registerCarProfile(definition) {
  if (!definition || typeof definition !== 'object') throw new TypeError('Car profile must be an object');
  const { id, name, engineType, gears, torqueCurve } = definition;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new TypeError('Car profile id must be a lowercase slug');
  if (Object.prototype.hasOwnProperty.call(CAR_PROFILES, id)) throw new Error(`Car profile already registered: ${id}`);
  if (typeof name !== 'string' || !name.trim()) throw new TypeError(`Car profile ${id} requires a name`);
  if (!['ICE-TURBO', 'ICE-NA', 'EV'].includes(engineType)) throw new TypeError(`Car profile ${id} has an unsupported engine type`);
  const requiredNumbers = ['maxRPM', 'maxSpeedKmh', 'mass', 'finalDrive', 'dragCd', 'frontalArea', 'rollingRes', 'brakeDecel'];
  for (const key of requiredNumbers) {
    if (!Number.isFinite(definition[key]) || definition[key] <= 0) throw new TypeError(`Car profile ${id} requires a positive ${key}`);
  }
  if (!Number.isFinite(definition.idleTarget) ||
    (engineType === 'EV' ? definition.idleTarget < 0 : definition.idleTarget <= 0) ||
    definition.idleTarget > definition.maxRPM) {
    throw new TypeError(`Car profile ${id} requires a valid idleTarget`);
  }
  if (definition.startupFlareRpm !== undefined &&
    (!Number.isFinite(definition.startupFlareRpm) || definition.startupFlareRpm < definition.idleTarget ||
      definition.startupFlareRpm > definition.maxRPM)) {
    throw new TypeError(`Car profile ${id} requires a valid startupFlareRpm`);
  }
  if (!Array.isArray(gears) || gears.length === 0 || gears.some((gear) => !Number.isFinite(gear) || gear <= 0)) {
    throw new TypeError(`Car profile ${id} requires positive gear ratios`);
  }
  if (!Array.isArray(torqueCurve) || torqueCurve.length < 2 || torqueCurve.some((point, index) =>
    !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) || point[1] < 0 ||
    (index > 0 && point[0] <= torqueCurve[index - 1][0]))) {
    throw new TypeError(`Car profile ${id} requires an ascending torque curve`);
  }
  if (engineType === 'EV' && (!Number.isFinite(definition.powerKW) || definition.powerKW <= 0 ||
    !Number.isFinite(definition.regenKW) || definition.regenKW >= 0)) {
    throw new TypeError(`EV profile ${id} requires positive powerKW and negative regenKW`);
  }
  if (engineType === 'ICE-TURBO' && (!Number.isFinite(definition.boostMin) ||
    !Number.isFinite(definition.boostMax) || definition.boostMax <= definition.boostMin ||
    !Number.isFinite(definition.boostTau) || definition.boostTau <= 0)) {
    throw new TypeError(`Turbo profile ${id} requires valid boost limits and boostTau`);
  }
  if (definition.drsThresholdKmh !== undefined &&
    (!Number.isFinite(definition.drsThresholdKmh) || definition.drsThresholdKmh <= 0 || engineType !== 'ICE-NA')) {
    throw new TypeError(`DRS profile ${id} requires an ICE-NA engine and positive threshold`);
  }
  if (definition.auxType !== undefined && !['boost', 'power', 'drs', 'throttle'].includes(definition.auxType)) {
    throw new TypeError(`Car profile ${id} has an unsupported auxiliary gauge type`);
  }
  if ((definition.auxType === 'boost' && engineType !== 'ICE-TURBO') ||
    (definition.auxType === 'power' && engineType !== 'EV') ||
    (definition.auxType === 'drs' && !Number.isFinite(definition.drsThresholdKmh))) {
    throw new TypeError(`Car profile ${id} auxiliary gauge does not match its engine profile`);
  }
  if (definition.accentColor !== undefined && !/^#[0-9a-f]{6}$/i.test(definition.accentColor)) {
    throw new TypeError(`Car profile ${id} accentColor must be a six-digit hex color`);
  }
  const profile = Object.freeze({
    ...definition,
    gears: Object.freeze([...gears]),
    torqueCurve: Object.freeze(torqueCurve.map((point) => Object.freeze([...point]))),
  });
  CAR_PROFILES[id] = profile;
  return profile;
}

const G = 9.81;
const AIR_DENSITY = 1.225;
const FLUTTER_BOOST_THRESHOLD = 1.0;
const BACKFIRE_MIN_RPM = 5500;
const BACKFIRE_RELEASE_THROTTLE = 0.1;
const BACKFIRE_COOLDOWN_S = 0.9;
const BACKFIRE_FIRE_CHANCE = 0.65;
const BACKFIRE_DURATION_MIN_S = 0.5;
const BACKFIRE_DURATION_MAX_S = 1.2;
const SHIFT_BACKFIRE_MIN_RPM = 6500;
const WARNING_OVERBOOST_BAR = 1.8;
const WARNING_OVERBOOST_HOLD_S = 3;
const WARNING_COOLANT_C = 105;
const WARNING_TIRE_C = 105;
const LIMP_COOLANT_CLEAR_C = 100;
const LIMP_OVERBOOST_CLEAR_BAR = 1.6;
const LIMP_POWER_FACTOR = 0.85;
const WARNING_RED_HOLD_S = 5;
const SECTOR_BOUNDARIES = Object.freeze([0.38, 0.68, 1]);
const BRAKE_FADE_RATIO = 0.9;
// --- New: wear/warning thresholds ---
const WARNING_FUEL_PCT = 15;
const WARNING_BATTERY_PCT = 15;
const WARNING_TIRE_WEAR_PCT = 80;
// --- Sector color thresholds (ms) ---
const SECTOR_DELTA_PB_MS = 0;      // ≤0 = personal best (purple)
const SECTOR_DELTA_GREEN_MS = 50;  // ≤50ms faster than previous lap = green
// --- Pit Stop defaults ---
const PIT_STOP_DEFAULTS = Object.freeze({
  fuelPct: 100,
  batterySocPct: 100,
  tireWearPct: 0,
  brakeDiscTempC: 80,
});
export const TUNING_LIMITS = Object.freeze({
  boostBar: Object.freeze({ min: 0.5, max: 2.2, def: 0.8 }),
  finalDrive: Object.freeze({ min: 2.8, max: 4.5, def: null }),
  downforce: Object.freeze({ min: 0, max: 100, def: 0 }),
});
// Tire compounds: semi-slick grips harder (higher Max Lateral G) and warms up faster.
export const TIRE_COMPOUNDS = Object.freeze({
  street: Object.freeze({ id: 'street', label: 'Street Tires', gripFactor: 1.0, heatTauS: 22 }),
  'semi-slick': Object.freeze({ id: 'semi-slick', label: 'Semi-Slick Racing', gripFactor: 1.18, heatTauS: 9 }),
});
// Track & weather: gripFactor scales grip (rain 0.65 = −35%); heatTauFactor slows tire warm-up; tireInitC seeds tire temps.
export const TRACK_CONDITIONS = Object.freeze({
  dry: Object.freeze({ id: 'dry', label: 'Đường Khô (32°C)', labelEn: 'Dry Track (32°C)', ambientC: 32, tireInitC: 28, gripFactor: 1, heatTauFactor: 1, wet: false }),
  rain: Object.freeze({ id: 'rain', label: 'Trời Mưa Ướt (18°C)', labelEn: 'Wet Rain (18°C)', ambientC: 18, tireInitC: 18, gripFactor: 0.65, heatTauFactor: 1.8, wet: true }),
  night: Object.freeze({ id: 'night', label: 'Đêm Lạnh (12°C)', labelEn: 'Cold Night (12°C)', ambientC: 12, tireInitC: 16, gripFactor: 0.88, heatTauFactor: 1.35, wet: false }),
});
export function trackConditionFor(conditionId) {
  return TRACK_CONDITIONS[conditionId] || TRACK_CONDITIONS.dry;
}
// Factory (stock) presets auto-loaded when a JDM Legends car is selected.
export const STOCK_TUNING_PRESETS = Object.freeze({
  supra: Object.freeze({ boostBar: 0.8, finalDrive: 3.13, downforce: 0, tireType: 'street' }),
  r34: Object.freeze({ boostBar: 0.9, finalDrive: 3.55, downforce: 0, tireType: 'street' }),
  rx7: Object.freeze({ boostBar: 0.8, finalDrive: 3.9, downforce: 0, tireType: 'street' }),
  s15: Object.freeze({ boostBar: 1.3, finalDrive: 3.69, downforce: 0, tireType: 'street' }),
  ae86: Object.freeze({ boostBar: 0.8, finalDrive: 4.1, downforce: 0, tireType: 'street' }),
  nsx: Object.freeze({ boostBar: 0.8, finalDrive: 4.06, downforce: 0, tireType: 'street' }),
});
export function stockTuningFor(carOrProfile) {
  const id = typeof carOrProfile === 'string' ? carOrProfile : carOrProfile?.id;
  const preset = (id && STOCK_TUNING_PRESETS[id]) || null;
  if (preset) return { ...preset };
  const p = carOrProfile && typeof carOrProfile === 'object' ? carOrProfile : null;
  return {
    boostBar: clamp(p?.boostMax ?? TUNING_LIMITS.boostBar.def, TUNING_LIMITS.boostBar.min, TUNING_LIMITS.boostBar.max),
    finalDrive: clamp(p?.finalDrive ?? TUNING_LIMITS.finalDrive.min, TUNING_LIMITS.finalDrive.min, TUNING_LIMITS.finalDrive.max),
    downforce: TUNING_LIMITS.downforce.def,
    tireType: 'street',
  };
}
export function tireCompoundFor(tireType) {
  return TIRE_COMPOUNDS[tireType] || TIRE_COMPOUNDS.street;
}
export const TRACK_POLES = Object.freeze([0.18, 0.42, 0.68]);
export const TRACK_SECTORS = Object.freeze([
  Object.freeze({ id: 1, label: 'Sector 1', start: 0, end: 0.38 }),
  Object.freeze({ id: 2, label: 'Sector 2', start: 0.38, end: 0.68 }),
  Object.freeze({ id: 3, label: 'Sector 3', start: 0.68, end: 1 }),
]);
export const STARTUP_FLARE_S = 1.1;
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function trackSectorAt(progress) {
  const p = clamp(Number(progress) || 0, 0, 1);
  return p < TRACK_SECTORS[0].end ? 1 : p < TRACK_SECTORS[1].end ? 2 : 3;
}
function sectorIndexAt(progress) {
  const p = clamp(Number(progress) || 0, 0, 1);
  return p < TRACK_SECTORS[0].end ? 0 : p < TRACK_SECTORS[1].end ? 1 : 2;
}
function resetTrackSystems(engine) {
  engine.sectorTimesS = [null, null, null];
  engine.bestSectorTimesS = [null, null, null];
  engine.sectorIdx = 0;
  engine.sectorStartS = 0;
  engine.trapSpeedKmh = 0;
  engine.speedTrapIdx = 0;
}

function sectorDeltaAt(progress, elapsedS, bestLapS) {
  if (!Number.isFinite(elapsedS) || !Number.isFinite(bestLapS) || bestLapS <= 0) return null;
  const expected = clamp(Number(progress) || 0, 0, 1) * bestLapS;
  return elapsedS - expected;
}
function cloneTireState(state, initC = 28) {
  const fallback = Number.isFinite(initC) ? initC : 28;
  const out = {};
  for (const k of ['FL', 'FR', 'RL', 'RR']) {
    const w = state?.[k] || {};
    const inner = Number.isFinite(w.inner) ? w.inner : fallback;
    const middle = Number.isFinite(w.middle) ? w.middle : fallback;
    const outer = Number.isFinite(w.outer) ? w.outer : fallback;
    const core = Number.isFinite(w.core) ? w.core : fallback;
    out[k] = {
      inner, middle, outer,
      zones: [inner, middle, outer],
      avgTempC: (inner + middle + outer) / 3,
      core, coreTempC: core,
      pressurePsi: Number.isFinite(w.pressurePsi) ? w.pressurePsi : 28,
      wearPct: Number.isFinite(w.wearPct) ? w.wearPct : 0,
      brakeDiscTempC: Number.isFinite(w.brakeDiscTempC) ? w.brakeDiscTempC : 80,
    };
  }
  return out;
}
function freshTireState(initC = 28) {
  return cloneTireState(null, initC);
}
function interp(curve, x) {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    if (x <= curve[i][0]) {
      const x0 = curve[i-1][0], y0 = curve[i-1][1], x1 = curve[i][0], y1 = curve[i][1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return curve[curve.length - 1][1];
}
export class CarEngine {
  constructor(carId) {
    const p = CAR_PROFILES[carId] || CAR_PROFILES.supra;
    this.profile = p; this.carId = p.id;
    this.speedMs = 0; this.rpm = p.idleTarget; this.gearIndex = 0;
    this.manualMode = false; this.gearPosition = 1;
    this.boostBar = p.boostMin ?? 0; this.powerKw = 0; this.regenKw = 0;
    this.trackCondition = trackConditionFor('dry');
    this.drsOpen = false; this.tireTemps = { FL: 28, FR: 28, RL: 28, RR: 28 };
    this.tires = freshTireState(this.trackCondition.tireInitC);
    this.coolantTemp = p.engineType === 'EV' ? 36 : 86;
    this.oilTempC = p.engineType === 'EV' ? 36 : 96;
    this.afr = 14.7; this.fuelPressureBar = 3.2;
    this.batterySocPct = 92; this.batteryCellTempC = 31;
    this.regenLevel = 2; this.torqueFrontPct = 42;
    this.brakeBiasPct = p.brakeBiasPct ?? (p.engineType === 'EV' ? 52 : 57);
    this.gLat = 0; this.gLong = 0; this.shiftCooldown = 0;
    this.slipRatioPct = 0; this.tractionControlActive = false; this.absActive = false;
    this.absLatched = false; this.absHoldS = 0;
    this.prevThrottle = 0; this.events = []; this.steerAngle = 0;
    this.revLimiterTime = 0; this.revLimiterCut = false; this.revMatchTime = 0;
    this.engineOn = false;
    this.startupTimeS = 0; this.startupActive = false;
    this.turboFlutter = false;
    this.backfireCooldown = 0; this.exhaustBackfire = false; this.backfire = false;
    this.overboostTime = 0; this.redWarningTime = 0; this.limpMode = false;
    this.trackDistanceM = 0; this.bestLapS = null; this.currentLapStartDistanceM = 0;
    this.lapElapsedS = 0; this.currentLapS = null; this.lastLapS = null;
    this.sectorTimesS = [null, null, null]; this.bestSectorTimesS = [null, null, null];
  // Persist best sector times per car to localStorage so they survive page reloads.
  // Key format: apex-best-s1/s2/s3/<carId> (e.g., apex-best-s1/supra)
  this._persistBestSectors = () => {
    const keys = ['s1', 's2', 's3'];
    Object.keys(this.bestSectorTimesS).forEach((i) => {
      const val = this.bestSectorTimesS[i];
      if (val != null && this.carId !== undefined) {
        const key = `apex-best-s${i + 1}-${this.carId}`;
        try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
      }
    });
  };
    this.sectorIdx = 0; this.sectorStartS = 0;
    this.trapSpeedKmh = 0; this.speedTrapIdx = 0;
    this.odometerM = 0;
    this.brakeForcePct = 0; this.brakePressPct = 0; this.brakeFade = false;
    this.downforceN = 0; this.dragCdEff = p.dragCd ?? 0.3;
    this.fuelPct = 92; this.estRangeKm = 0;
    this.transTempC = p.engineType === 'EV' ? 34 : 68; this.diffTempC = p.engineType === 'EV' ? 34 : 72;
    this.trackTempC = 38; this.trackGripPct = 100;
    this.tuning = this._defaultTuning(p);
  }
  _defaultTuning(p) {
    return stockTuningFor(p);
  }
  applyTuning(partial) {
    if (!partial || typeof partial !== 'object') return { ...this.tuning };
    for (const key of ['boostBar', 'finalDrive', 'downforce']) {
      const v = partial[key];
      if (Number.isFinite(v)) this.tuning[key] = clamp(v, TUNING_LIMITS[key].min, TUNING_LIMITS[key].max);
    }
    if (typeof partial.tireType === 'string' && TIRE_COMPOUNDS[partial.tireType]) {
      this.tuning.tireType = partial.tireType;
    }
    return { ...this.tuning };
  }
  applyStockPreset() {
    this.tuning = stockTuningFor(this.profile);
    return { ...this.tuning };
  }
  isStockTuning() {
    const s = stockTuningFor(this.profile);
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    return near(this.tuning.boostBar, s.boostBar) && near(this.tuning.finalDrive, s.finalDrive)
      && near(this.tuning.downforce, s.downforce) && this.tuning.tireType === s.tireType;
  }
  get tireCompound() { return tireCompoundFor(this.tuning.tireType); }
  get grip() { return (1 + (this.tuning.downforce / 100) * 0.5) * this.tireCompound.gripFactor * (this.trackCondition?.gripFactor ?? 1); }
  setTrackCondition(conditionId) {
    const next = trackConditionFor(conditionId);
    if (next.id === this.trackCondition?.id) return { ...next };
    this.trackCondition = next;
    const initC = next.tireInitC;
    this.tireTemps = { FL: initC, FR: initC, RL: initC, RR: initC };
    this.tires = freshTireState(initC);
    this.slipRatioPct = 0; this.tractionControlActive = false; this.absActive = false;
    this.absLatched = false; this.absHoldS = 0;
    this.events.push({ type: 'track-condition-changed', conditionId: next.id, carId: this.carId });
    return { ...next };
  }
  _fd(p) { return this.tuning.finalDrive; }
  _effBoostMax(p) { return p.engineType === 'ICE-TURBO' ? this.tuning.boostBar : (p.boostMax ?? 0); }
  _effMaxSpeedKmh(p) {
    const gearFactor = clamp(p.finalDrive / this.tuning.finalDrive, 0.6, 1.15);
    const aeroFactor = 1 - (this.tuning.downforce / 100) * 0.08;
    return Math.min(p.maxSpeedKmh, p.maxSpeedKmh * gearFactor * aeroFactor);
  }
  startEngine() {
    this.engineOn = true;
    this.startupActive = true;
    this.startupTimeS = 0;
    this.rpm = Math.max(this.rpm, this.profile.idleTarget);
    this.events.push({ type: 'engine-started', carId: this.carId, rpm: Math.round(this.rpm) });
    return this.snapshot();
  }
  stopEngine() {
    this.engineOn = false;
    this.startupActive = false;
    this.startupTimeS = 0;
    this.speedMs = 0;
    this.rpm = 0;
    this.boostBar = 0;
    this.powerKw = 0;
    this.regenKw = 0;
    this.drsOpen = false;
    this.gLat = 0;
    this.gLong = 0;
    this.steerAngle = 0;
    this.prevThrottle = 0;
    this.turboFlutter = false;
    this.exhaustBackfire = false;
    this.backfire = false;
    this.revLimiterCut = false;
    this.revLimiterTime = 0;
    this.revMatchTime = 0;
    this.shiftCooldown = 0;
    this.backfireCooldown = 0;
    this.slipRatioPct = 0;
    this.tractionControlActive = false;
    this.absActive = false;
    this.absLatched = false;
    this.absHoldS = 0;
    this.gearIndex = 0;
    this.gearPosition = this.manualMode ? 'N' : 1;
    this.coolantTemp = 0;
    this.oilTempC = 0;
    this.afr = 0;
    this.fuelPressureBar = 0;
    this.batteryCellTempC = 0;
    this.torqueFrontPct = 50;
    this.tireTemps = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this.tires = Object.fromEntries(['FL', 'FR', 'RL', 'RR'].map((corner) => [corner, {
      inner: 0, middle: 0, outer: 0, zones: [0, 0, 0], avgTempC: 0,
      core: 0, coreTempC: 0, pressurePsi: 0, wearPct: 0, brakeDiscTempC: 0,
    }]));
    this.limpMode = false;
    this.overboostTime = 0;
    this.redWarningTime = 0;
    resetTrackSystems(this);
    this.brakeForcePct = 0; this.brakePressPct = 0; this.brakeFade = false;
    this.downforceN = 0;
    this.dragCdEff = this.profile.dragCd ?? 0.3;
    this.transTempC = 0;
    this.diffTempC = 0;
    this.trackTempC = 38;
    this.events.push({ type: 'engine-stopped', carId: this.carId });
    return this.snapshot();
  }
  setRegenLevel(level) {
    if (this.profile.engineType !== 'EV') return this.regenLevel;
    const lvl = Number(level);
    if (Number.isFinite(lvl)) this.regenLevel = Math.min(3, Math.max(1, Math.round(lvl)));
    return this.regenLevel;
  }
  cycleRegenLevel() {
    if (this.profile.engineType !== 'EV') return this.regenLevel;
    this.regenLevel = this.regenLevel >= 3 ? 1 : this.regenLevel + 1;
    this.events.push({ type: 'regen-level-changed', level: this.regenLevel, carId: this.carId });
    return this.regenLevel;
  }
  get speedKmh() { return Math.abs(this.speedMs) * 3.6; }
  get gear() { return this.profile.engineType === 'EV' ? 'EV' : this.manualMode ? this.gearPosition : this.gearIndex + 1; }
  drainEvents() { const e = this.events; this.events = []; return e; }
  _rpmFromSpeed(p) {
    const wheelRps = Math.abs(this.speedMs) / (2 * Math.PI * 0.33);
    return clamp(wheelRps * 60 * p.gears[this.gearIndex] * this._fd(p), p.idleTarget, p.maxRPM);
  }
  setManualMode(enabled) {
    this.manualMode = Boolean(enabled) && this.profile.engineType !== 'EV';
    if (this.manualMode) {
      this.gearPosition = clamp(this.gearIndex + 1, 1, Math.min(6, this.profile.gears.length));
      this.gearIndex = this.gearPosition - 1;
    } else {
      if (this.gearPosition === 'R' || this.gearPosition === 'N') this.gearIndex = 0;
      this.gearPosition = this.gearIndex + 1;
    }
    return this.manualMode;
  }
  shiftGear(direction) {
    if (!this.manualMode || this.profile.engineType === 'EV' || !Number.isFinite(direction) || direction === 0) return this.gear;
    const topGear = Math.min(6, this.profile.gears.length);
    const gears = ['R', 'N', ...Array.from({ length: topGear }, (_, i) => i + 1)];
    const index = gears.indexOf(this.gearPosition);
    const next = clamp(index + Math.sign(direction), 0, gears.length - 1);
    if (next === index) return this.gearPosition;
    const previous = this.gearPosition;
    const shiftRpm = this.rpm;
    this.gearPosition = gears[next];
    this.gearIndex = typeof this.gearPosition === 'number' ? this.gearPosition - 1 : 0;
    this.events.push({ type: 'gear-shift', from: previous, to: this.gearPosition, carId: this.carId, rpm: Math.round(shiftRpm) });
    if (this.profile.engineType !== 'EV' && shiftRpm > SHIFT_BACKFIRE_MIN_RPM && this.backfireCooldown <= 0) {
      const intensity = clamp((shiftRpm - SHIFT_BACKFIRE_MIN_RPM) / Math.max(1, this.profile.maxRPM - SHIFT_BACKFIRE_MIN_RPM), 0.2, 1);
      const durationS = BACKFIRE_DURATION_MIN_S + Math.random() * (BACKFIRE_DURATION_MAX_S - BACKFIRE_DURATION_MIN_S);
      this.exhaustBackfire = true; this.backfire = true;
      this.backfireCooldown = durationS + BACKFIRE_COOLDOWN_S;
      this.events.push({ type: 'exhaust-backfire', intensity, rpm: Math.round(shiftRpm), durationS, cause: 'shift' });
    }
    if (typeof previous === 'number' && typeof this.gearPosition === 'number' && this.gearPosition < previous) {
      const fromRpm = this.rpm;
      const matchedRpm = this._rpmFromSpeed(this.profile);
      if (matchedRpm > fromRpm + 100) {
        this.rpm = matchedRpm;
        this.revMatchTime = 0.22;
        this.events.push({ type: 'rev-match', rpm: Math.round(matchedRpm), carId: this.carId });
      }
    }
    return this.gearPosition;
  }
  switchCar(newId) {
    const p = CAR_PROFILES[newId] || CAR_PROFILES.supra;
    this.speedMs = clamp(this.speedMs, -p.maxSpeedKmh / 3.6, p.maxSpeedKmh / 3.6);
    this.profile = p; this.carId = p.id; this.rpm = p.idleTarget;
    this.gearIndex = 0; this.boostBar = p.boostMin ?? 0; this.drsOpen = false;
    this.coolantTemp = p.engineType === 'EV' ? 36 : 86;
    this.gearPosition = 1;
    this.powerKw = 0; this.regenKw = 0; this.steerAngle = 0; this.turboFlutter = false;
    this.backfireCooldown = 0; this.exhaustBackfire = false; this.backfire = false;
    this.overboostTime = 0; this.redWarningTime = 0; this.limpMode = false;
    this.revLimiterTime = 0; this.revLimiterCut = false; this.revMatchTime = 0;
    this.tireTemps = { FL: this.trackCondition.tireInitC, FR: this.trackCondition.tireInitC, RL: this.trackCondition.tireInitC, RR: this.trackCondition.tireInitC };
    this.tires = freshTireState(this.trackCondition.tireInitC);
    this.oilTempC = p.engineType === 'EV' ? 36 : 96;
    this.afr = 14.7; this.fuelPressureBar = 3.2;
    this.batterySocPct = 92; this.batteryCellTempC = 31;
    this.regenLevel = 2; this.torqueFrontPct = 42;
    this.brakeBiasPct = p.brakeBiasPct ?? (p.engineType === 'EV' ? 52 : 57);
    this.slipRatioPct = 0; this.tractionControlActive = false; this.absActive = false;
    this.absLatched = false; this.absHoldS = 0;
    this.engineOn = false;
    this.startupTimeS = 0; this.startupActive = false;
    this.trackDistanceM = 0; this.currentLapStartDistanceM = 0; this.bestLapS = null;
    this.lapElapsedS = 0; this.currentLapS = null; this.lastLapS = null;
    resetTrackSystems(this);
    this.odometerM = 0;
    this.brakeForcePct = 0; this.brakePressPct = 0; this.brakeFade = false;
    this.downforceN = 0; this.dragCdEff = p.dragCd ?? (p.dragCdNormal ?? 0.3);
    this.fuelPct = 92; this.estRangeKm = 0;
    this.transTempC = p.engineType === 'EV' ? 34 : 68; this.diffTempC = p.engineType === 'EV' ? 34 : 72;
    this.trackTempC = 38; this.trackGripPct = 100;
    this.tuning = this._defaultTuning(p);
    this.events.push({ type: 'car-changed', carId: p.id });
  }
  step(input, dt) {
    const inp = input || {};
    if (!(dt > 0)) dt = 1 / 60;
    dt = clamp(dt, 0, 1 / 30);
    const p = this.profile;
    const throttle = clamp(inp.throttle ?? 0, 0, 1);
    const brake = clamp(inp.brake ?? 0, 0, 1);
    const steer = clamp(inp.steer ?? 0, -1, 1);
    const prevThrottle = this.prevThrottle;
    this.turboFlutter = false;
    this.exhaustBackfire = false;
    this.backfire = false;
    this.backfireCooldown = Math.max(0, this.backfireCooldown - dt);
    this.steerAngle += (steer * 28 - this.steerAngle) * clamp(dt * 8, 0, 1);
    const isEV = p.engineType === 'EV';
    const isF1 = p.engineType === 'ICE-NA';
    const isSupra = p.engineType === 'ICE-TURBO';
    this.revMatchTime = Math.max(0, this.revMatchTime - dt);
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    let shifting = false;
    if (!isEV && !this.manualMode && this.shiftCooldown <= 0) {
      const upRpm = p.maxRPM * 0.92;
      const downRpm = p.maxRPM * 0.35;
      if (this.rpm >= upRpm && this.gearIndex < p.gears.length - 1) {
        this.gearIndex += 1;
        this.shiftCooldown = isF1 ? 0.06 : 0.25;
        shifting = true;
        this.events.push({ type: 'gear-shift', from: this.gearIndex, to: this.gearIndex + 1, carId: p.id });
      } else if (this.rpm < downRpm && this.gearIndex > 0 && brake > 0.05) {
        this.gearIndex -= 1;
        this.shiftCooldown = isF1 ? 0.06 : 0.18;
        this.events.push({ type: 'gear-shift', from: this.gearIndex + 2, to: this.gearIndex + 1, carId: p.id });
      }
    }
    const targetRpmFromSpeed = isEV ? (Math.abs(this.speedMs) * 3.6 / p.maxSpeedKmh) * p.maxRPM : this._rpmFromSpeed(p);
    let targetRpm;
    if (isEV) {
      targetRpm = clamp(Math.max(p.idleTarget, targetRpmFromSpeed), p.idleTarget, p.maxRPM);
      if (throttle > 0.02) targetRpm = Math.max(targetRpm, throttle * p.maxRPM * 0.9);
    } else if (this.manualMode && this.gearPosition === 'N') {
      targetRpm = clamp(p.idleTarget + throttle * p.maxRPM * 0.45, p.idleTarget, p.maxRPM);
    } else if (throttle > 0.02) {
      targetRpm = clamp(targetRpmFromSpeed + throttle * (p.maxRPM * 0.45), p.idleTarget, p.maxRPM);
    } else {
      targetRpm = clamp(targetRpmFromSpeed, p.idleTarget, p.maxRPM);
      if (Math.abs(this.speedMs) < 1) targetRpm = p.idleTarget;
    }
    const limiterActive = this.manualMode && !isEV && this.gearPosition !== 'N' &&
      throttle > 0.05 && this.rpm >= p.maxRPM * 0.985;
    if (limiterActive) {
      this.revLimiterTime += dt;
      this.revLimiterCut = Math.floor(this.revLimiterTime / 0.05) % 2 === 0;
      targetRpm = this.revLimiterCut ? p.maxRPM * 0.965 : p.maxRPM;
    } else {
      this.revLimiterTime = 0;
      this.revLimiterCut = false;
    }
    if (Math.abs(this.speedMs) < 0.5 && throttle < 0.02) targetRpm = p.idleTarget;
    if (this.startupActive) {
      this.startupTimeS += dt;
      const k = clamp(this.startupTimeS / STARTUP_FLARE_S, 0, 1);
      const flarePeak = p.startupFlareRpm ?? p.idleTarget * (p.engineType === 'EV' ? 1.35 : 2.4);
      const flareRpm = p.idleTarget + (flarePeak - p.idleTarget) * Math.sin(k * Math.PI);
      targetRpm = Math.max(targetRpm, flareRpm);
      if (k >= 1) this.startupActive = false;
    }
    const rpmRate = 12000;
    if (this.rpm < targetRpm) this.rpm = Math.min(targetRpm, this.rpm + rpmRate * dt * (throttle > 0 ? 1 : 0.6));
    else this.rpm = Math.max(targetRpm, this.rpm - rpmRate * 1.5 * dt);
    if (shifting) this.rpm = clamp(this.rpm * 0.72, p.idleTarget, p.maxRPM);
    this.rpm = clamp(this.rpm, p.idleTarget * 0.8, p.maxRPM);
    return this._stepPhase2(inp, dt, p, throttle, brake, isEV, isF1, isSupra, prevThrottle, shifting);
  }
  _stepPhase2(inp, dt, p, throttle, brake, isEV, isF1, isSupra, prevThrottle, shifting) {
    let boost = this.boostBar;
    if (isSupra) {
      const spoolRatio = clamp((this.rpm - 3500) / 700, 0, 1);
      const spool = spoolRatio * spoolRatio * (3 - 2 * spoolRatio);
      const boostTarget = throttle > 0.05
        ? p.boostMin + (this._effBoostMax(p) - p.boostMin) * spool * throttle
        : p.boostMin;
      const spoolTau = this.rpm < 3500 ? p.boostTau * 1.6 : this.rpm < 4000 ? p.boostTau : p.boostTau * 0.4;
      boost += (boostTarget - boost) * (1 - Math.exp(-dt / spoolTau));
      // Target Boost (0.5–2.2 bar) is the hard ceiling — no longer clamped to the
      // factory boostMax, so cranking it really adds power (and heat, see below).
      boost = clamp(boost, p.boostMin, TUNING_LIMITS.boostBar.max);
      if (prevThrottle > 0.5 && throttle < 0.1 && boost > FLUTTER_BOOST_THRESHOLD) {
        this.turboFlutter = true;
        this.events.push({ type: 'turbo-flutter', intensity: clamp((boost - FLUTTER_BOOST_THRESHOLD) / 1.2, 0, 1), boostBar: boost });
      }
    }
    if (!isEV && prevThrottle > 0.5 && throttle < BACKFIRE_RELEASE_THROTTLE && this.rpm > BACKFIRE_MIN_RPM
        && this.backfireCooldown <= 0 && Math.random() < BACKFIRE_FIRE_CHANCE) {
      const intensity = clamp((this.rpm - BACKFIRE_MIN_RPM) / (p.maxRPM - BACKFIRE_MIN_RPM), 0.15, 1);
      const durationS = BACKFIRE_DURATION_MIN_S + Math.random() * (BACKFIRE_DURATION_MAX_S - BACKFIRE_DURATION_MIN_S);
      this.exhaustBackfire = true;
      this.backfire = true;
      this.backfireCooldown = durationS + BACKFIRE_COOLDOWN_S;
      this.events.push({ type: 'exhaust-backfire', intensity, rpm: Math.round(this.rpm), durationS });
    }
    this.boostBar = boost;
    let drs = this.drsOpen;
    if (Number.isFinite(p.drsThresholdKmh)) {
      const sp = this.speedKmh;
      const closeThreshold = p.drsCloseThresholdKmh ?? p.drsThresholdKmh - 10;
      if (!drs && sp >= p.drsThresholdKmh && throttle > 0.1 && brake < 0.05) { drs = true; this.events.push({ type: 'drs-changed', open: true }); }
      else if (drs && (sp < closeThreshold || brake > 0.05 || throttle < 0.05)) { drs = false; this.events.push({ type: 'drs-changed', open: false }); }
    }
    this.drsOpen = drs;
    const torque = interp(p.torqueCurve, this.rpm);
    let powerKw = 0, regenKw = 0, driveForce = 0;
    if (isEV) {
      powerKw = throttle * p.powerKW;
      const regenScale = this.regenLevel === 1 ? 0.45 : this.regenLevel === 3 ? 1.25 : 0.8;
      if (brake > 0.05) regenKw = -Math.abs(p.regenKW) * brake * regenScale;
      else if (throttle < 0.05 && Math.abs(this.speedMs) > 2) regenKw = -80 * regenScale * (0.3 + 0.7 * clamp(Math.abs(this.speedMs) / (p.maxSpeedKmh / 3.6), 0, 1));
      const v = Math.max(Math.abs(this.speedMs), 1);
      driveForce = (powerKw * 1000) / v;
      driveForce = Math.min(driveForce, torque * p.gears[0] * this._fd(p) / 0.32 * throttle);
      if (throttle < 0.05) driveForce = 0;
    } else {
      let effTorque = torque;
      if (isSupra) effTorque = torque * (1 + Math.max(0, boost) * 0.45);
      powerKw = (effTorque * this.rpm) / 9549;
      const direction = this.manualMode && this.gearPosition === 'R' ? -1 : this.manualMode && this.gearPosition === 'N' ? 0 : 1;
      driveForce = ((effTorque * p.gears[this.gearIndex] * this._fd(p)) / 0.33) * throttle * direction;
      if (this.limpMode) { driveForce *= LIMP_POWER_FACTOR; powerKw *= LIMP_POWER_FACTOR; }
      if (shifting) driveForce *= 0.35;
      if (this.revLimiterCut) { driveForce *= 0.08; powerKw = 0; }
    }
    if (isEV && throttle > 0.05) powerKw = throttle * p.powerKW;
    if (isEV && regenKw < 0) powerKw = Math.min(powerKw, 0);
    this.powerKw = isEV ? (regenKw < 0 && throttle < 0.05 ? regenKw : powerKw) : powerKw;
    this.regenKw = isEV ? regenKw : 0;
    let Cd = p.dragCd ?? 0.3;
    if (Number.isFinite(p.drsThresholdKmh)) Cd = this.drsOpen ? (p.dragCdDRS ?? p.dragCd) : (p.dragCdNormal ?? p.dragCd);
    Cd += (this.tuning.downforce / 100) * 0.18; // wing drag: grip traded for top speed
    this.dragCdEff = Number.isFinite(Cd) ? Cd : 0.3;
    const dragForce = 0.5 * AIR_DENSITY * Cd * p.frontalArea * this.speedMs * Math.abs(this.speedMs);
    const rollForce = p.rollingRes * p.mass * G * Math.tanh(this.speedMs * 2);
    let brakeForce = brake > 0 ? brake * p.brakeDecel * p.mass * 0.9 * Math.sign(this.speedMs) : 0;
    // Brake fade reduces the maximum braking force (factor 0.82)
    const hasBrakeFade = Boolean(this.brakeFade);
    if (hasBrakeFade) brakeForce *= 0.82;
    let netForce = driveForce - dragForce - rollForce - brakeForce;
    if (Math.abs(this.speedMs) < 0.05 && Math.abs(driveForce) < 10) netForce = 0;
    let a = netForce / p.mass;
    a = clamp(a, -14, isF1 ? 18 : isEV ? 14 : 9);
    const previousSpeed = this.speedMs;
    this.speedMs = clamp(this.speedMs + a * dt, -this._effMaxSpeedKmh(p) / 3.6, this._effMaxSpeedKmh(p) / 3.6);
    if (brake > 0 && previousSpeed !== 0 && Math.sign(this.speedMs) !== Math.sign(previousSpeed)) this.speedMs = 0;
    if (Math.abs(this.speedMs) < 0.2 && throttle < 0.02 && brake > 0) this.speedMs = 0;
    const gLongRaw = -a / G;
    const latRaw = (this.steerAngle * Math.PI / 180) * (this.speedMs * this.speedMs) / 12 / G * (Math.abs(this.speedMs) > 3 ? 1 : 0) * this.grip;
    const smooth = 1 - Math.exp(-dt * 10);
    this.gLong += (gLongRaw - this.gLong) * smooth;
    this.gLat += (clamp(latRaw, -3, 3) - this.gLat) * smooth;
    const t = this.tireTemps;
    const tireStress = Math.abs(this.gLat) * 0.65 + Math.abs(this.gLong) * 0.6 + throttle * 0.25 + brake * 0.3
      + (isSupra ? Math.max(0, boost - 1.2) * 0.15 : 0); // high boost cooks the tires
    const tireBaseC = this.trackCondition.tireInitC;
    const thermalTargets = {
      FL: tireBaseC + 60 * clamp(tireStress + brake * 0.12 + Math.max(0, this.gLat) * 0.08, 0, 1.25),
      FR: tireBaseC + 60 * clamp(tireStress + brake * 0.12 + Math.max(0, -this.gLat) * 0.08, 0, 1.25),
      RL: tireBaseC + 60 * clamp(tireStress + throttle * 0.1 + Math.max(0, -this.gLat) * 0.05, 0, 1.25),
      RR: tireBaseC + 60 * clamp(tireStress + throttle * 0.1 + Math.max(0, this.gLat) * 0.05, 0, 1.25),
    };
    const tireResponse = 1 - Math.exp(-dt / (this.tireCompound.heatTauS * this.trackCondition.heatTauFactor)); // semi-slick warms up faster; rain/cold slows warm-up
    for (const k of ['FL', 'FR', 'RL', 'RR']) {
      t[k] += (thermalTargets[k] - t[k]) * tireResponse;
      t[k] = clamp(t[k], 20, 120);
    }
    const rpmLoad = clamp(this.rpm / p.maxRPM, 0, 1);
    const coolantLoad = isEV ? throttle * 0.9 + clamp(Math.abs(regenKw) / Math.max(1, Math.abs(p.regenKW || 1)), 0, 1) * 0.1
      : clamp(throttle * (0.3 + rpmLoad * 0.7) + Math.max(0, boost - 1.2) * 0.35, 0, 1.35); // boost > 1.2 bar overheats the engine
    const airflowCooling = clamp(this.speedKmh / 260, 0, 1) * (isEV ? 3 : 8);
    const targetCoolantTemp = (isEV ? 36 + coolantLoad * 26 : 84 + coolantLoad * 25) - airflowCooling;
    this.coolantTemp += (targetCoolantTemp - this.coolantTemp) * (1 - Math.exp(-dt / (isEV ? 30 : 42)));
    this.coolantTemp = clamp(this.coolantTemp, 20, 130);
    // --- Adaptive vehicle systems (Supra / EV / F1) ---
    const loadFactor = clamp(throttle * 0.7 + (this.rpm / Math.max(1, p.maxRPM)) * 0.3, 0, 1);
    if (!isEV) {
      const oilTarget = 94 + coolantLoad * 22 + Math.max(0, this.boostBar - 1.2) * 8;
      this.oilTempC += (oilTarget - this.oilTempC) * (1 - Math.exp(-dt / 38));
      this.oilTempC = clamp(this.oilTempC, 55, 145);
      const afrTarget = throttle > 0.05
        ? (isSupra ? 12.3 + 1.4 * (1 - loadFactor) : 13.1 + 0.5 * (1 - loadFactor))
        : 14.7;
      this.afr += (afrTarget - this.afr) * (1 - Math.exp(-dt / 0.45));
      const fuelTarget = 3.05 + loadFactor * 0.55 + Math.max(0, this.boostBar) * 0.18 + (this.limpMode ? -0.3 : 0);
      this.fuelPressureBar += (fuelTarget - this.fuelPressureBar) * (1 - Math.exp(-dt / 0.8));
      this.fuelPressureBar = clamp(this.fuelPressureBar, 2.0, 5.2);
    } else {
      this.oilTempC += (this.coolantTemp - this.oilTempC) * (1 - Math.exp(-dt / 20));
      this.afr = 0; this.fuelPressureBar = 0;
      const capacityKwh = p.batteryCapacityKwh || 120;
      const netKw = this.powerKw + this.regenKw;
      this.batterySocPct = clamp(this.batterySocPct - (netKw / capacityKwh) * (dt / 3600) * 100, 5, 100);
      const cellTarget = 29 + Math.abs(this.powerKw) / Math.max(1, p.powerKW || 800) * 14 + Math.abs(this.regenKw) * 0.02 - clamp(this.speedKmh / 260, 0, 1) * 2;
      this.batteryCellTempC += (cellTarget - this.batteryCellTempC) * (1 - Math.exp(-dt / 25));
      this.batteryCellTempC = clamp(this.batteryCellTempC, 18, 58);
      const frontTarget = clamp(42 + this.gLat * 7 - throttle * 9 + brake * 5, 18, 72);
      this.torqueFrontPct += (frontTarget - this.torqueFrontPct) * (1 - Math.exp(-dt / 0.6));
    }
    // --- Friction-gap slip + TC/ABS intervention ---
    const gLongAbs = Math.abs(this.gLong);
    const humidityFactor = 1; // road grip already scaled via this.grip (trackCondition.gripFactor: rain 0.65 = −35%)
    // --- Wear reduces grip (mu) progressively ---
    let wearFactor = 1;
    if (this.tires) {
      const maxWear = Math.max(this.tires.FL?.wearPct || 0, this.tires.FR?.wearPct || 0, this.tires.RL?.wearPct || 0, this.tires.RR?.wearPct || 0);
      // At 0% wear = 1.0; at 100% wear = 0.65 (35% grip loss)
      wearFactor = 1 - (maxWear / 100) * 0.35;
      wearFactor = clamp(wearFactor, 0.65, 1);
    }
    const mu = Math.max(0.45, (p.frictionLimitG ?? 2) * this.grip * wearFactor * (0.82 + 0.18 * clamp((this.tireTemps.FL + this.tireTemps.RR) / 2 / 90, 0, 1.2)) * humidityFactor);
    const accelDemand = throttle * (isEV ? 0.85 : isF1 ? 1.05 : 0.72) + (isSupra ? Math.max(0, this.boostBar) * 0.28 : 0);
    const slipTarget = clamp((accelDemand / Math.max(0.3, mu)) * 100, 0, 100);
    this.slipRatioPct += (slipTarget - this.slipRatioPct) * (1 - Math.exp(-dt / 0.18));
    const tcSlipThreshold = this.trackCondition.wet ? 38 : 52; // wet track: TC cuts in earlier under hard throttle
    this.tractionControlActive = throttle > 0.08 && this.slipRatioPct > tcSlipThreshold && Math.abs(this.speedMs) > 2;
    const absDemandFactor = this.trackCondition.wet ? 0.75 : 0.92; // wet track: ABS triggers sooner under hard braking
    if (brake > 0.12 && Math.abs(this.speedMs) > 3 && (gLongAbs > mu * absDemandFactor || brake > 0.82)) this.absLatched = true;
    this.absHoldS = this.absLatched ? Math.min(this.absHoldS + dt, 0.4) : 0;
    this.absActive = this.absLatched && this.absHoldS > 0 && brake > 0.05;
    if (!this.absActive && brake < 0.05) { this.absLatched = false; this.absHoldS = 0; }
    // --- Pro tire matrix: 3 surface zones + core / pressure / wear / brake disc ---
    const discMax = p.brakeDiscMaxTempC ?? 450;
    const bias = p.brakeBiasPct ?? this.brakeBiasPct ?? 57;
    for (const k of ['FL', 'FR', 'RL', 'RR']) {
      const w = this.tires[k];
      const isFront = k[0] === 'F';
      const sideLoad = k === 'FL' || k === 'RL' ? Math.max(0, this.gLat) : Math.max(0, -this.gLat);
      const driveHeat = (!isFront && throttle > 0.05 ? throttle * 0.18 : 0) + (isFront && brake > 0.05 ? brake * 0.16 : 0);
      const baseTarget = t[k];
      const zoneTargets = {
        inner: clamp(baseTarget - 4 + sideLoad * 9 + driveHeat * 28, 20, 135),
        middle: clamp(baseTarget + 3 + sideLoad * 14 + driveHeat * 36, 20, 140),
        outer: clamp(baseTarget - 7 + sideLoad * 20 + driveHeat * 20, 20, 135),
      };
      const zoneResponse = 1 - Math.exp(-dt / Math.max(2, this.tireCompound.heatTauS * this.trackCondition.heatTauFactor * 0.28));
      for (const zone of ['inner', 'middle', 'outer']) {
        w[zone] += (zoneTargets[zone] - w[zone]) * zoneResponse;
        w[zone] = clamp(w[zone], 18, 145);
      }
      const surfaceAvg = (w.inner + w.middle + w.outer) / 3;
      w.core += (surfaceAvg - 4 - w.core) * (1 - Math.exp(-dt / 55));
      w.core = clamp(w.core, 18, 130);
      const pressureTarget = 27 + clamp(w.core - 28, 0, 95) * 0.055 + clamp(this.speedKmh - 120, 0, 230) * 0.004;
      w.pressurePsi += (pressureTarget - w.pressurePsi) * (1 - Math.exp(-dt / 8));
      w.pressurePsi = clamp(w.pressurePsi, 22, 42);
      const wearRate = (0.0015 + Math.abs(this.gLat) * 0.006 + throttle * 0.003 + brake * 0.002 + (surfaceAvg > 105 ? 0.004 : 0)) * (Math.abs(this.speedMs) / 30);
      w.wearPct = clamp(w.wearPct + wearRate * dt * 8, 0, 100);
      const brakeShare = isFront ? bias / 100 : (100 - bias) / 100;
      const discTarget = 85 + brake * brakeShare * (discMax - 180) + clamp(this.speedKmh / 300, 0, 1) * 35;
      w.brakeDiscTempC += (discTarget - w.brakeDiscTempC) * (1 - Math.exp(-dt / (brake > 0.05 ? 1.6 : 14)));
      w.brakeDiscTempC = clamp(w.brakeDiscTempC, 60, discMax);
    }
    // --- Brake force / fade, downforce, fuel & drivetrain thermal (track-systems panel) ---
    const discMaxNow = p.brakeDiscMaxTempC ?? 450;
    const maxDiscTempC = Math.max(
      this.tires.FL?.brakeDiscTempC || 0, this.tires.FR?.brakeDiscTempC || 0,
      this.tires.RL?.brakeDiscTempC || 0, this.tires.RR?.brakeDiscTempC || 0);
    this.brakeFade = Number.isFinite(maxDiscTempC) && discMaxNow > 0 && maxDiscTempC >= discMaxNow * BRAKE_FADE_RATIO;
    const brakeFadeFactor = this.brakeFade ? 0.82 : 1;
    this.brakeForcePct = clamp(brake * 100 * brakeFadeFactor, 0, 100);
    this.brakePressPct = clamp(brake * 100, 0, 100);
    const downforceBase = isF1 ? (this.drsOpen ? 620 : 1450) : isEV ? 380 : 140;
    const downforceTuning = 1 + (this.tuning.downforce / 100) * 3.2;
    const speedFactor = clamp((this.speedKmh / 100) ** 2, 0, 12);
    this.downforceN = clamp(downforceBase * speedFactor * downforceTuning, 0, 20000);
    if (!Number.isFinite(this.downforceN)) this.downforceN = 0;
    if (!isEV) {
      const fuelBurnPctPerS = clamp(0.002 + loadFactor * 0.018 + Math.max(0, this.boostBar) * 0.004, 0, 0.05);
      this.fuelPct = clamp(this.fuelPct - (this.engineOn ? fuelBurnPctPerS * dt : 0), 0, 100);
    }
    const transTarget = (isEV ? 36 : 66) + coolantLoad * (isEV ? 16 : 34) + brake * 4 - clamp(this.speedKmh / 260, 0, 1) * 3;
    const diffTarget = (isEV ? 36 : 70) + coolantLoad * (isEV ? 14 : 30) + Math.abs(this.gLat) * 2.5 - clamp(this.speedKmh / 260, 0, 1) * 3;
    this.transTempC += (transTarget - this.transTempC) * (1 - Math.exp(-dt / 18));
    this.diffTempC += (diffTarget - this.diffTempC) * (1 - Math.exp(-dt / 22));
    this.transTempC = clamp(this.transTempC, 20, 160);
    this.diffTempC = clamp(this.diffTempC, 20, 160);
    const ambientC = this.trackCondition?.ambientC ?? 32;
    this.trackTempC += ((ambientC + 10 + clamp(this.speedKmh / 300, 0, 1) * 3) - this.trackTempC) * (1 - Math.exp(-dt / 30));
    this.trackGripPct = clamp(this.grip * 100, 0, 250);
    // --- Live track map timing (Suzuka-length loop, distance integrated) ---
    const trackLen = p.trackLengthM || 5807;
    const prevProgress = trackLen > 0 ? ((this.trackDistanceM % trackLen) + trackLen) % trackLen / trackLen : 0;
    const stepM = Math.abs(this.speedMs) * dt;
    this.trackDistanceM += stepM;
    this.odometerM += stepM;
    this.lapElapsedS += dt;
    const newProgress = trackLen > 0 ? ((this.trackDistanceM % trackLen) + trackLen) % trackLen / trackLen : 0;
    const lapWrapped = newProgress < prevProgress && trackLen > 0;
    const crossedBoundary = (boundary) => lapWrapped
      ? (prevProgress < boundary || newProgress >= boundary)
      : (prevProgress < boundary && newProgress >= boundary);
    for (let b = this.speedTrapIdx; b < SECTOR_BOUNDARIES.length; b += 1) {
      if (crossedBoundary(SECTOR_BOUNDARIES[b])) {
        this.trapSpeedKmh = this.speedKmh;
        this.speedTrapIdx = b + 1;
      } else break;
    }
    const currentSectorIdx = sectorIndexAt(newProgress);
    if (currentSectorIdx !== this.sectorIdx || lapWrapped) {
      const finishedSector = this.sectorIdx;
      const sectorTime = Math.max(0, this.lapElapsedS - this.sectorStartS);
      const prevSectorTime = this.sectorTimesS[finishedSector];
      const isPB = this.bestSectorTimesS[finishedSector] == null || sectorTime < this.bestSectorTimesS[finishedSector];
      const deltaPrev = prevSectorTime != null ? (sectorTime - prevSectorTime) : null;
      let sectorColor = 'yellow'; // default slower
      if (isPB) sectorColor = 'purple';
      else if (deltaPrev != null && deltaPrev < 0.05) sectorColor = 'green';
      this.sectorTimesS[finishedSector] = sectorTime;
      // Store color for UI
      if (!this._sectorColors) this._sectorColors = [null, null, null];
      this._sectorColors[finishedSector] = sectorColor;
      if (isPB) {
        this.bestSectorTimesS[finishedSector] = sectorTime;
        if (this._persistBestSectors) this._persistBestSectors();
      }
      this.events.push({
        type: 'sector-finished',
        sector: finishedSector + 1,
        sectorTimeS: sectorTime,
        isPB,
        deltaPrevS: deltaPrev,
        color: sectorColor,
        carId: this.carId,
      });
      this.sectorIdx = currentSectorIdx;
      this.sectorStartS = lapWrapped ? 0 : this.lapElapsedS;
      if (lapWrapped) {
        this.speedTrapIdx = 0;
        this.sectorStartS = 0;
      }
    }
    if (this.trackDistanceM - this.currentLapStartDistanceM >= trackLen) {
      this.lastLapS = this.lapElapsedS;
      if (this.bestLapS == null || this.lapElapsedS < this.bestLapS) this.bestLapS = this.lapElapsedS;
      this.currentLapStartDistanceM += trackLen;
      this.lapElapsedS = 0;
      const wrappedSector = sectorIndexAt(newProgress);
      this.sectorIdx = wrappedSector;
      this.sectorStartS = 0;
      this.speedTrapIdx = 0;
    }
    const estRate = isEV ? 4.2 : 8.5;
    const chargePct = isEV ? this.batterySocPct : this.fuelPct;
    const targetRange = isEV
      ? (chargePct / 100) * 520 * (1 - loadFactor * 0.25)
      : (chargePct / 100) * (100 / estRate) * 100;
    const smoothRange = 1 - Math.exp(-dt / 0.8);
    this.estRangeKm += (clamp(targetRange, 0, 2000) - this.estRangeKm) * smoothRange;
    if (!Number.isFinite(this.estRangeKm)) this.estRangeKm = 0;
    this.currentLapS = this.lapElapsedS;
    if (!isEV && boost > WARNING_OVERBOOST_BAR) this.overboostTime += dt; else this.overboostTime = 0;
    const tempWarn = !isEV && this.coolantTemp > WARNING_COOLANT_C;
    const boostWarn = !isEV && this.overboostTime > WARNING_OVERBOOST_HOLD_S;
    if (tempWarn || boostWarn) this.redWarningTime += dt; else this.redWarningTime = 0;
    if (!this.limpMode && this.redWarningTime > WARNING_RED_HOLD_S) {
      this.limpMode = true;
      this.events.push({ type: 'limp-mode', active: true, reason: tempWarn ? 'temperature' : 'overboost' });
    }
    if (this.limpMode && this.coolantTemp < LIMP_COOLANT_CLEAR_C && boost < LIMP_OVERBOOST_CLEAR_BAR) {
      this.limpMode = false; this.redWarningTime = 0;
      this.events.push({ type: 'limp-mode', active: false });
    }
    this.prevThrottle = throttle;
    return this.snapshot();
  }
  snapshot() {
    const p = this.profile;
    const trackLen = p.trackLengthM || 5807;
    const trackProgress = trackLen > 0 ? ((this.trackDistanceM % trackLen) + trackLen) % trackLen / trackLen : 0;
    const bestLapS = this.bestLapS;
    return {
      id: this.carId, name: p.name, speedKmh: this.speedKmh, rpm: this.rpm, gear: this.gear,
      boostBar: this.boostBar, powerKw: this.powerKw, regenKw: this.regenKw,
      drsOpen: this.drsOpen,
      drsAvailable: Number.isFinite(p.drsThresholdKmh) && this.speedKmh >= p.drsThresholdKmh && this.prevThrottle > 0.1,
      drsAngle: this.drsOpen ? (p.drsOpenAngle ?? 32) : (p.drsClosedAngle ?? 8),
      tireTemps: { ...this.tireTemps },
      tires: cloneTireState(this.tires),
      tireDetailed: cloneTireState(this.tires),
      coolantTemp: this.coolantTemp, oilTempC: this.oilTempC, oilTemp: this.oilTempC,
      afr: this.afr, airFuelRatio: this.afr, fuelPressureBar: this.fuelPressureBar,
      batterySocPct: this.batterySocPct, batterySoC: this.batterySocPct,
      batteryCellTempC: this.batteryCellTempC, cellTempC: this.batteryCellTempC,
      regenLevel: this.regenLevel, torqueFrontPct: this.torqueFrontPct, torqueRearPct: 100 - this.torqueFrontPct,
      brakeBiasPct: p.brakeBiasPct ?? this.brakeBiasPct,
      startupActive: this.startupActive, engineStarted: Boolean(this.engineOn) || this.startupTimeS > 0 || this.startupActive,
      gLat: this.gLat, gLong: this.gLong, gForceLimit: p.frictionLimitG ?? 2,
      slipRatioPct: this.slipRatioPct, slipRatio: this.slipRatioPct / 100,
      tractionControlActive: this.tractionControlActive, tcActive: this.tractionControlActive,
      absActive: this.absActive, absLatched: this.absLatched,
      trackProgress, trackDistanceM: this.trackDistanceM,
      trackSector: trackSectorAt(trackProgress),
      currentLapS: this.currentLapS, bestLapS, lastLapS: this.lastLapS,
      lapDeltaS: sectorDeltaAt(trackProgress, this.currentLapS, bestLapS),
      sectorTimesS: [...this.sectorTimesS], bestSectorTimesS: [...this.bestSectorTimesS],
      sector1S: this.sectorTimesS[0], sector2S: this.sectorTimesS[1], sector3S: this.sectorTimesS[2],
      bestSector1S: this.bestSectorTimesS[0], bestSector2S: this.bestSectorTimesS[1], bestSector3S: this.bestSectorTimesS[2],
      // --- Optimal Lap & Theoretical Delta ---
      optimalLapS: (this.bestSectorTimesS[0] != null && this.bestSectorTimesS[1] != null && this.bestSectorTimesS[2] != null)
        ? this.bestSectorTimesS[0] + this.bestSectorTimesS[1] + this.bestSectorTimesS[2] : null,
      theoreticalDeltaS: (this.bestSectorTimesS[0] != null && this.bestSectorTimesS[1] != null && this.bestSectorTimesS[2] != null && bestLapS != null)
        ? (this.bestSectorTimesS[0] + this.bestSectorTimesS[1] + this.bestSectorTimesS[2]) - bestLapS : null,
      sectorColors: this._sectorColors ? [...this._sectorColors] : [null, null, null],
      lastSectorColor: this._sectorColors && this._sectorColors[this.sectorIdx] ? this._sectorColors[this.sectorIdx] : null,
      // --- Wear / warning flags ---
      wearPct: this.tires ? Math.max(this.tires.FL?.wearPct || 0, this.tires.FR?.wearPct || 0, this.tires.RL?.wearPct || 0, this.tires.RR?.wearPct || 0) : 0,
      lowFuelWarning: (p.engineType === 'EV' ? (this.batterySocPct ?? 100) < WARNING_BATTERY_PCT : (this.fuelPct ?? 92) < WARNING_FUEL_PCT),
      tireWearWarning: (this.tires ? Math.max(this.tires.FL?.wearPct || 0, this.tires.FR?.wearPct || 0, this.tires.RL?.wearPct || 0, this.tires.RR?.wearPct || 0) >= WARNING_TIRE_WEAR_PCT : false),
      brakeFadeWarning: Boolean(this.brakeFade),
      currentSectorS: Math.max(0, (this.currentLapS ?? 0) - (this.sectorStartS ?? 0)),
      trapSpeedKmh: this.trapSpeedKmh ?? 0, speedTrapKmh: this.trapSpeedKmh ?? 0,
      trackTempC: this.trackTempC ?? 38, airTempC: this.trackCondition?.ambientC ?? 32,
      ambientTempC: this.trackCondition?.ambientC ?? 32,
      trackGripPct: clamp((this.trackGripPct ?? this.grip * 100), 0, 250),
      brakeForcePct: this.brakeForcePct ?? 0, brakePressPct: this.brakePressPct ?? 0,
      brakeFade: Boolean(this.brakeFade), brakeBiasPctEff: p.brakeBiasPct ?? this.brakeBiasPct ?? 57,
      brakeDiscMaxTempC: Math.max(this.tires.FL?.brakeDiscTempC || 0, this.tires.FR?.brakeDiscTempC || 0, this.tires.RL?.brakeDiscTempC || 0, this.tires.RR?.brakeDiscTempC || 0),
      downforceN: this.downforceN ?? 0, dragCd: this.dragCdEff ?? (p.dragCd ?? 0.3), dragCdEff: this.dragCdEff ?? (p.dragCd ?? 0.3),
      fuelPct: p.engineType === 'EV' ? null : (this.fuelPct ?? 92),
      estRangeKm: this.estRangeKm ?? 0,
      odometerKm: (this.odometerM ?? this.trackDistanceM ?? 0) / 1000,
      odometerM: this.odometerM ?? this.trackDistanceM ?? 0,
      transTempC: this.transTempC ?? 0, diffTempC: this.diffTempC ?? 0,
      gearRatio: p.engineType === 'EV' ? (this._fd(p) ?? 7.2) : ((p.gears[this.gearIndex] ?? 1) * this._fd(p)),
      distanceM: this.trackDistanceM,
      revLimiterCut: this.revLimiterCut, revMatch: this.revMatchTime > 0,
      throttle: this.prevThrottle, brake: (this.brakePressPct ?? 0) / 100, steerAngle: this.steerAngle ?? 0, steeringAngle: this.steerAngle ?? 0, turboFlutter: this.turboFlutter, exhaustBackfire: this.exhaustBackfire, backfire: this.backfire,
      overboostTime: this.overboostTime, redWarningTime: this.redWarningTime, limpMode: this.limpMode,
      tuning: { ...this.tuning }, grip: this.grip,
      trackCondition: { ...this.trackCondition }, trackConditionId: this.trackCondition.id,
      ambientTempC: this.trackCondition.ambientC,
      profile: p,
    };
  }
}
// --- Pit Stop / Reset Wear & Refuel (must stay AFTER the CarEngine class declaration) ---
CarEngine.prototype.pitStop = function () {
  // Refuel & Cool: full fuel/battery, fresh tires, cool brakes.
  const p = this.profile;
  const initC = this.trackCondition?.tireInitC ?? 28;
  this.fuelPct = PIT_STOP_DEFAULTS.fuelPct;
  this.batterySocPct = PIT_STOP_DEFAULTS.batterySocPct;
  // Fresh tire state clears wear AND cools the surface/core back to ambient.
  this.tires = freshTireState(initC);
  this.tireTemps = { FL: initC, FR: initC, RL: initC, RR: initC };
  // Back to working coolant/oil temperatures for the current drivetrain.
  this.coolantTemp = p.engineType === 'EV' ? 36 : 86;
  this.oilTempC = p.engineType === 'EV' ? 36 : 96;
  this.batteryCellTempC = 31;
  this.transTempC = p.engineType === 'EV' ? 34 : 68;
  this.diffTempC = p.engineType === 'EV' ? 34 : 72;
  // Clear wear flags / brake fade (+ overboost/limp timers so the car is drivable again).
  this.brakeFade = false;
  this.brakeForcePct = 0; this.brakePressPct = 0;
  this.limpMode = false; this.overboostTime = 0; this.redWarningTime = 0;
  this.events.push({ type: 'pit-stop', carId: this.carId });
  return this.snapshot();
};
// Reset/Center: back to a clean standing start at progress 0 for a quick retest.
// Clears the current lap/sector progress and dynamic run state, but KEEPS the
// persisted best sector/lap records (optimal lap stays valid) and fuel/wear.
CarEngine.prototype.resetRun = function () {
  const p = this.profile;
  const initC = this.trackCondition?.tireInitC ?? 28;
  this.speedMs = 0;
  this.gLat = 0; this.gLong = 0; this.steerAngle = 0; this.prevThrottle = 0;
  this.slipRatioPct = 0;
  this.tractionControlActive = false; this.absActive = false;
  this.absLatched = false; this.absHoldS = 0;
  this.revLimiterTime = 0; this.revLimiterCut = false; this.revMatchTime = 0;
  this.shiftCooldown = 0;
  this.turboFlutter = false; this.exhaustBackfire = false; this.backfire = false;
  this.backfireCooldown = 0;
  this.overboostTime = 0; this.redWarningTime = 0; this.limpMode = false;
  this.drsOpen = false;
  this.powerKw = 0; this.regenKw = 0;
  this.rpm = p.idleTarget;
  // Gear back to 1st (or N in manual — same as stopEngine's contract).
  this.gearIndex = 0;
  this.gearPosition = this.manualMode ? 'N' : 1;
  // Track timing back to the start line (bestLapS / best sectors preserved).
  this.trackDistanceM = 0;
  this.currentLapStartDistanceM = 0;
  this.lapElapsedS = 0; this.currentLapS = 0; this.lastLapS = null;
  resetTrackSystems(this);
  if (!this._sectorColors) this._sectorColors = [null, null, null];
  this._sectorColors = [null, null, null];
  // Temps back to ambient so the retest starts from a clean thermal state.
  this.tireTemps = { FL: initC, FR: initC, RL: initC, RR: initC };
  // Keep wear but cool the discs so brake fade cannot carry into the retest.
  if (this.tires) {
    for (const k of ['FL', 'FR', 'RL', 'RR']) {
      if (this.tires[k]) this.tires[k].brakeDiscTempC = PIT_STOP_DEFAULTS.brakeDiscTempC;
    }
  }
  this.coolantTemp = p.engineType === 'EV' ? 36 : 86;
  this.oilTempC = p.engineType === 'EV' ? 36 : 96;
  this.brakeFade = false;
  this.brakeForcePct = 0; this.brakePressPct = 0;
  this.downforceN = 0;
  this.events.push({ type: 'run-reset', carId: this.carId });
  return this.snapshot();
};
export default CarEngine;
