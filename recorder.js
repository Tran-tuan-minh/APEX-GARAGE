// recorder.js — pure helpers for lap recording (no DOM/audio): unit-testable core.
export const DEFAULT_DURATION_MS = 10000;
export const DEFAULT_SAMPLE_MS = 50;
export const DELTA_TARGET_KMH = 100;

function firstReachMs(samples, targetKmh) {
  if (!samples || !samples.length) return null;
  const t0 = samples[0].t;
  for (const s of samples) {
    if (s.speed >= targetKmh) return s.t - t0;
  }
  return null;
}

/**
 * Time delta of Run B vs Run A at `targetKmh`: tB - tA (seconds).
 * Negative = B reached the target earlier (faster). Null if either run never reaches it.
 */
export function computeTimeDelta(runA, runB, targetKmh = DELTA_TARGET_KMH) {
  const a = runA && runA.samples ? runA.samples : runA;
  const b = runB && runB.samples ? runB.samples : runB;
  const ta = firstReachMs(a, targetKmh);
  const tb = firstReachMs(b, targetKmh);
  if (ta == null || tb == null) return null;
  return (tb - ta) / 1000;
}

const toMsPerSec = (v) => (v / 3.6); // km/h -> m/s
function validPoint(p) {
  return p && Number.isFinite(p.t ?? p.relMs) && Number.isFinite(p.speed);
}
/** Trapezoidal integral of speed (km/h) over time -> distance (m). Bad samples skipped. */
export function integrateDistance(samples) {
  if (!samples || samples.length < 2) return 0;
  let total = 0;
  let prev = null;
  for (const s of samples) {
    if (!validPoint(s)) continue;
    const t = s.t ?? s.relMs;
    if (prev) {
      const dt = (t - prev.t) / 1000;
      if (dt > 0) total += 0.5 * (toMsPerSec(prev.speed) + toMsPerSec(s.speed)) * dt;
    }
    prev = { t, speed: s.speed };
  }
  return total;
}
/** Cumulative distance (m) array aligned to valid samples. */
export function distanceSeries(samples) {
  const out = [];
  if (!samples || !samples.length) return out;
  let total = 0;
  let prev = null;
  for (const s of samples) {
    if (!validPoint(s)) { out.push(total); continue; }
    const t = s.t ?? s.relMs;
    if (prev && t > prev.t) total += 0.5 * (toMsPerSec(prev.speed) + toMsPerSec(s.speed)) * ((t - prev.t) / 1000);
    prev = { t, speed: s.speed };
    out.push(total);
  }
  return out;
}
/** Time (ms, relative to run start) when cumulative distance first reaches `targetM`. Null if never. */
export function timeAtDistance(samples, targetM) {
  if (!samples || samples.length < 2 || !Number.isFinite(targetM) || targetM < 0) return null;
  const t0 = samples[0].t ?? samples[0].relMs;
  let prev = null, prevD = 0;
  for (const s of samples) {
    if (!validPoint(s)) continue;
    const t = s.t ?? s.relMs;
    let d = prevD;
    if (prev && t > prev.t) d = prevD + 0.5 * (toMsPerSec(prev.speed) + toMsPerSec(s.speed)) * ((t - prev.t) / 1000);
    if (d >= targetM) {
      if (!prev || d <= prevD) return (t - t0);
      const frac = (targetM - prevD) / (d - prevD);
      return (prev.t + frac * (t - prev.t)) - t0;
    }
    prev = { t, speed: s.speed }; prevD = d;
  }
  return null;
}
/**
 * Time delta at the SAME distance: tB(dist) - tA(dist) seconds.
 * Negative = B covered the distance sooner (faster). Null if either run falls short.
 */
export function computeDistanceDelta(runA, runB, targetM = 100) {
  const a = runA && runA.samples ? runA.samples : runA;
  const b = runB && runB.samples ? runB.samples : runB;
  const ta = timeAtDistance(a, targetM);
  const tb = timeAtDistance(b, targetM);
  if (ta == null || tb == null) return null;
  return (tb - ta) / 1000;
}

export const QUARTER_MILE_METERS = 402.336;

/** Continuously measures standing-start acceleration runs, independent of REC slots. */
export function createPerformanceTracker({ startSpeedKmh = 2, minThrottle = 0.2, maxGapMs = 250 } = {}) {
  const bestByCar = new Map();
  let active = null;

  function record(carId, carName, key, result) {
    let best = bestByCar.get(carId);
    if (!best) {
      best = { carId, carName, zeroTo100: null, hundredTo200: null, quarterMile: null };
      bestByCar.set(carId, best);
    }
    if (best[key] && best[key].timeS <= result.timeS) return false;
    best.carName = carName || best.carName;
    best[key] = result;
    return true;
  }

  function update(sample) {
    if (!sample || !Number.isFinite(sample.t) || !Number.isFinite(sample.speedKmh)) return false;
    const carId = sample.carId;
    if (typeof carId !== 'string' || !carId) return false;
    const speed = Math.max(0, sample.speedKmh);
    const throttle = Number.isFinite(sample.throttle) ? sample.throttle : 0;
    const brake = Number.isFinite(sample.brake) ? sample.brake : 0;
    const reverse = sample.gear === 'R';
    let changed = false;

    if (active && (active.carId !== carId || reverse || sample.t - active.prevT > maxGapMs)) active = null;
    if (!active) {
      if (!reverse && speed <= startSpeedKmh && throttle >= minThrottle && brake < 0.5) {
        active = {
          carId,
          carName: sample.carName || carId,
          startT: sample.t,
          prevT: sample.t,
          prevSpeed: speed,
          distanceM: 0,
          t100: null,
        };
      }
      return false;
    }

    const dt = sample.t - active.prevT;
    if (!(dt > 0) || dt > maxGapMs) return false;
    if (speed <= startSpeedKmh && throttle < minThrottle) {
      active = null;
      return false;
    }

    const previousSpeed = active.prevSpeed;
    const previousT = active.prevT;
    const distanceBefore = active.distanceM;
    const distanceAfter = distanceBefore + 0.5 * (previousSpeed / 3.6 + speed / 3.6) * (dt / 1000);
    const elapsedAtSpeed = (target) => {
      if (previousSpeed >= target || speed < target || speed <= previousSpeed) return null;
      const fraction = (target - previousSpeed) / (speed - previousSpeed);
      return (previousT + fraction * dt - active.startT) / 1000;
    };

    const t100 = elapsedAtSpeed(100);
    if (t100 != null && active.t100 == null) {
      active.t100 = t100;
      changed = record(carId, active.carName, 'zeroTo100', { timeS: t100 }) || changed;
    }
    const t200 = elapsedAtSpeed(200);
    if (t200 != null && active.t100 != null) {
      changed = record(carId, active.carName, 'hundredTo200', { timeS: t200 - active.t100 }) || changed;
    }
    if (distanceBefore < QUARTER_MILE_METERS && distanceAfter >= QUARTER_MILE_METERS && distanceAfter > distanceBefore) {
      const fraction = (QUARTER_MILE_METERS - distanceBefore) / (distanceAfter - distanceBefore);
      const timeS = (previousT + fraction * dt - active.startT) / 1000;
      const trapSpeedKmh = previousSpeed + fraction * (speed - previousSpeed);
      changed = record(carId, active.carName, 'quarterMile', { timeS, trapSpeedKmh }) || changed;
    }

    active.distanceM = distanceAfter;
    active.prevT = sample.t;
    active.prevSpeed = speed;
    return changed;
  }

  return {
    update,
    bestRuns: () => Array.from(bestByCar.values(), (best) => ({ ...best })),
    clear: () => { active = null; bestByCar.clear(); },
  };
}

export const CSV_HEADER = 'Time_s,Car_Model,Speed_kmh,RPM,Gear,Boost_or_Power,Throttle_pct,Brake_pct,Distance_m,Tire_Temp_Avg_C';
const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '');
const frac01 = (v) => (Number.isFinite(v) ? v : (v ? 1 : 0));

/** RFC 4180 field escaping: quote when the value contains comma/quote/CR/LF; double internal quotes. */
export function escapeCsvField(value) {
  if (value == null) return '';
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Mean of finite FL/FR/RL/RR temps, or null when no valid temp exists. */
export function tireTempAvg(tireTemps) {
  if (!tireTemps) return null;
  let sum = 0;
  let n = 0;
  for (const k of ['FL', 'FR', 'RL', 'RR']) {
    if (Number.isFinite(tireTemps[k])) { sum += tireTemps[k]; n += 1; }
  }
  return n ? sum / n : null;
}
/** Compute run statistics for the summary header. */
export function computeRunStats(run, profileName, isStock) {
  if (!run || !run.samples) return null;
  let maxRpm = 0, maxBoost = 0, maxGLat = 0;
  for (const s of run.samples) {
    if (s.rpm > maxRpm) maxRpm = s.rpm;
    if (s.boostBar != null && s.boostBar > maxBoost) maxBoost = s.boostBar;
    if (s.gLat != null && Math.abs(s.gLat) > maxGLat) maxGLat = Math.abs(s.gLat);
  }
  return {
    label: run.label,
    car: profileName || 'Unknown',
    config: isStock ? 'Stock' : 'Tuned',
    maxRpm: Math.round(maxRpm),
    maxBoost: maxBoost.toFixed(2),
    maxGLat: maxGLat.toFixed(2),
    topSpeedKmh: run.topSpeedKmh ? run.topSpeedKmh.toFixed(1) : '0',
    totalDistanceM: run.totalDistanceM ? run.totalDistanceM.toFixed(1) : '0',
  };
}


/**
 * Build CSV text with summary header + per-second raw data.
 * Chạng 4 spec columns: Time_s, Car_Model, Speed_kmh, RPM, Gear, Boost_or_Power (bar for turbo, kW for EV), Throttle_pct, Brake_pct, Distance_m, Tire_Temp_Avg_C.
 * Missing values become empty cells.
 */
export function runsToCsv(pairs, opts = {}) {
  const { carName = 'Unknown', tuningConfig = 'Unknown', runsOnly = true, performanceRecords = [] } = opts;
  const lines = [];

  if (!runsOnly) {
    // --- Summary Header section ---
    lines.push('# APEX GARAGE - Advanced Telemetry Report');
    lines.push('# ========================================');
    lines.push('# Car: ' + escapeCsvField(carName));
    lines.push('# Configuration: ' + escapeCsvField(tuningConfig));
    lines.push('# Generated: ' + new Date().toISOString());
    lines.push('#');

    // Per-run stats (Max RPM, Peak Boost, Max Lateral G)
    const stats = [];
    for (const [label, run] of pairs || []) {
      if (!run || !run.samples) continue;
      const isStock = label === 'A';
      const st = computeRunStats(run, run.carId || 'Unknown', isStock);
      if (st) stats.push(st);
    }
    if (stats.length) {
      lines.push('# --- Run Statistics ---');
      lines.push('# Slot,Car,Config,Max_RPM,Peak_Boost_bar,Max_Lateral_G,Top_Speed_kmh,Distance_m');
      for (const st of stats) {
        lines.push('# ' + [st.label, st.car, st.config, st.maxRpm, st.maxBoost, st.maxGLat, st.topSpeedKmh, st.totalDistanceM].join(','));
      }
    }
    let maxSpeed = 0, peakBoost = null;
    for (const [, run] of pairs || []) {
      if (!run || !run.samples) continue;
      maxSpeed = Math.max(maxSpeed, Number.isFinite(run.topSpeedKmh) ? run.topSpeedKmh : 0);
      for (const sample of run.samples) {
        if (Number.isFinite(sample.speed)) maxSpeed = Math.max(maxSpeed, sample.speed);
        if (Number.isFinite(sample.boostBar)) peakBoost = peakBoost == null ? sample.boostBar : Math.max(peakBoost, sample.boostBar);
      }
    }
    let bestZeroTo100 = null;
    for (const result of performanceRecords || []) {
      const timeS = result && result.best && result.best.zeroTo100 && result.best.zeroTo100.timeS;
      if (Number.isFinite(timeS)) bestZeroTo100 = bestZeroTo100 == null ? timeS : Math.min(bestZeroTo100, timeS);
    }
    lines.push('# --- Performance Summary ---');
    lines.push('# Max_Speed_kmh,Peak_Boost_bar,Best_0-100_s');
    lines.push('# ' + [f2(maxSpeed), f2(peakBoost), f2(bestZeroTo100)].join(','));
    const recordedResults = (performanceRecords || []).filter((result) =>
      result && result.best && (result.best.zeroTo100 || result.best.hundredTo200 || result.best.quarterMile));
    if (recordedResults.length) {
      lines.push('# --- Best Performance by Car ---');
      lines.push('# Car,Best_0-100_s,Best_100-200_s,1_4_Mile_s,Trap_Speed_kmh');
      for (const result of recordedResults) {
        const best = result.best;
        lines.push('# ' + [
          escapeCsvField(result.carName || result.carId),
          f2(best.zeroTo100 && best.zeroTo100.timeS),
          f2(best.hundredTo200 && best.hundredTo200.timeS),
          f2(best.quarterMile && best.quarterMile.timeS),
          f2(best.quarterMile && best.quarterMile.trapSpeedKmh),
        ].join(','));
      }
    }
    // A vs B comparison if both exist
    const statsA = stats.find((s) => s.label === 'A');
    const statsB = stats.find((s) => s.label === 'B');
    if (statsA && statsB) {
      lines.push('# --- A vs B Comparison ---');
      lines.push('# Metric,Run_A,Run_B,Difference,Assessment');
      const rpmDiff = statsB.maxRpm - statsA.maxRpm;
      lines.push('# Max_RPM,' + [statsA.maxRpm, statsB.maxRpm, (rpmDiff > 0 ? '+' : '') + rpmDiff, rpmDiff > 0 ? 'B higher' : (rpmDiff < 0 ? 'A higher' : 'Even')].join(','));
      const boostDiff = Number(statsB.maxBoost) - Number(statsA.maxBoost);
      lines.push('# Peak_Boost_bar,' + [statsA.maxBoost, statsB.maxBoost, (boostDiff > 0 ? '+' : '') + boostDiff.toFixed(2), boostDiff > 0 ? 'B more boost' : (boostDiff < 0 ? 'A more boost' : 'Even')].join(','));
      const gDiff = Number(statsB.maxGLat) - Number(statsA.maxGLat);
      lines.push('# Max_Lateral_G,' + [statsA.maxGLat, statsB.maxGLat, (gDiff > 0 ? '+' : '') + gDiff.toFixed(2), gDiff > 0 ? 'B higher G' : (gDiff < 0 ? 'A higher G' : 'Even')].join(','));
      const distDiff = Number(statsB.totalDistanceM) - Number(statsA.totalDistanceM);
      lines.push('# Distance_m,' + [statsA.totalDistanceM, statsB.totalDistanceM, (distDiff > 0 ? '+' : '') + distDiff.toFixed(1), distDiff > 0 ? 'B further' : (distDiff < 0 ? 'A further' : 'Even')].join(','));
    }
    lines.push('#');
    lines.push('# === RAW DATA (per sample) ===');
    lines.push(CSV_HEADER);
  } else {
    lines.push(CSV_HEADER);
  }

  for (const [, run] of pairs || []) {
    if (!run || !run.samples) continue;
    const car = escapeCsvField(run.carId || '');
    const dists = distanceSeries(run.samples);
    run.samples.forEach((s, idx) => {
      const rel = (s.relMs != null ? s.relMs : s.t) / 1000;
      const dist = Number.isFinite(s.distanceM) ? s.distanceM : dists[idx];
      const gear = (s.gear === 'EV' || s.gear === 'N' || s.gear === 'R') ? s.gear : (Number.isFinite(s.gear) ? String(Math.round(s.gear)) : '');
      const aux = Number.isFinite(s.boostBar) ? s.boostBar : (Number.isFinite(s.powerKw) ? s.powerKw : null);
      lines.push([
        f2(rel), car, f2(s.speed), Math.round(s.rpm || 0), gear, f2(aux),
        f2(frac01(s.throttle) * 100), f2(frac01(s.brake) * 100),
        f2(dist), f2(tireTempAvg(s.tireTemps)),
      ].join(','));
    });
  }
  return lines.join('\n') + '\n';
}
const clampN = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth01 = (v) => { const x = clampN(v, 0, 1); return x * x * (3 - 2 * x); };

/**
 * Built-in 10 s demo run for a car profile, so Play/scrubber work before any
 * REC RUN. Deterministic drive cycle: full-throttle pull, brake, pull again.
 * Shape follows the recorder sample schema (relMs/t/speed/rpm/gear/...).
 */
export function createSampleRun(profile = {}, { label = 'A', durationMs = DEFAULT_DURATION_MS, sampleMs = 100, startProgress = 0.12 } = {}) {
  const p = profile || {};
  const isEV = p.engineType === 'EV';
  const isTurbo = p.engineType === 'ICE-TURBO';
  const maxSpeed = Number.isFinite(p.maxSpeedKmh) && p.maxSpeedKmh > 0 ? p.maxSpeedKmh : 290;
  const maxRpm = Number.isFinite(p.maxRPM) && p.maxRPM > 0 ? p.maxRPM : 7500;
  const idle = isEV ? 0 : (Number.isFinite(p.idleTarget) ? p.idleTarget : 850);
  const hp = Number.isFinite(p.horsepower) && p.horsepower > 0 ? p.horsepower : 300;
  const mass = Number.isFinite(p.mass) && p.mass > 0 ? p.mass : 1300;
  const powerKW = Number.isFinite(p.powerKW) ? p.powerKW : hp / 1.34102209;
  const regenKW = Math.abs(Number.isFinite(p.regenKW) ? p.regenKW : powerKW * 0.35);
  const boostMin = Number.isFinite(p.boostMin) ? p.boostMin : -0.8;
  const boostMax = Number.isFinite(p.boostMax) ? p.boostMax : 0.8;
  const gears = Array.isArray(p.gears) && p.gears.length ? p.gears : [1];
  const lastRatio = gears[gears.length - 1] || 1;
  const gearTops = gears.map((g) => Math.max(15, maxSpeed * (lastRatio / g) * 0.98));
  const vmax1 = maxSpeed * 0.82;
  const vmax2 = maxSpeed * 0.88;
  const vmaxBrake = maxSpeed * 0.36;
  const tau = clampN(3.2 * (mass / 1000) / (hp / 300), 1.1, 5);
  const trackLen = Number.isFinite(p.trackLengthM) && p.trackLengthM > 0 ? p.trackLengthM : 5807;
  const totalMs = Math.max(1000, durationMs);
  const stepMs = clampN(sampleMs || 100, 20, 500);
  const samples = [];
  let speed = 0, thr = 0, brk = 0, boost = boostMin, dist = 0, prevSpeed = 0, prevT = 0, gLong = 0;
  const phaseThr = (sec) => (sec < 5.5 ? 1 : sec < 7 ? 0.25 : 0.88);
  const phaseBrk = (sec) => (sec >= 5.5 && sec < 7 ? 0.8 : 0);
  const phaseTarget = (sec) => (sec < 5.5 ? vmax1 : sec < 7 ? vmaxBrake : vmax2);
  for (let relMs = 0; relMs <= totalMs; relMs += stepMs) {
    const sec = relMs / 1000;
    const dt = relMs === 0 ? 0 : (relMs - prevT) / 1000;
    if (dt > 0) {
      thr += (phaseThr(sec) - thr) * Math.min(1, dt * 7);
      brk += (phaseBrk(sec) - brk) * Math.min(1, dt * 9);
      const target = phaseTarget(sec);
      const rate = target > speed ? 1 - Math.exp(-dt / tau) : 1 - Math.exp(-dt / 0.55);
      prevSpeed = speed;
      speed += (target - speed) * rate;
      dist += 0.5 * (prevSpeed / 3.6 + speed / 3.6) * dt;
      const accel = (speed - prevSpeed) / Math.max(dt, 1e-6) / 3.6;
      gLong += (-accel / 9.81 - gLong) * Math.min(1, dt * 6);
      const rpmApprox = isEV ? 1500 + (speed / maxSpeed) * maxRpm * 0.55 : idle + (speed / maxSpeed) * (maxRpm - idle);
      if (isTurbo) {
        const sp = smooth01((rpmApprox - 3500) / 700);
        const bTarget = thr > 0.05 ? boostMin + (boostMax - boostMin) * sp * thr : boostMin;
        boost += (bTarget - boost) * (1 - Math.exp(-dt / 0.85));
      }
      prevT = relMs;
    }
    let rpm, gear;
    if (isEV) {
      gear = 'EV';
      rpm = Math.round(1200 + (speed / maxSpeed) * maxRpm * 0.62 + Math.sin(sec * 9) * 40);
    } else {
      let g = gears.length - 1;
      while (g > 0 && speed < gearTops[g - 1] * 0.88) g -= 1;
      while (g < gears.length - 1 && speed > gearTops[g] * 0.92) g += 1;
      gear = g + 1;
      const top = gearTops[g];
      rpm = Math.round(clampN(idle + (speed / Math.max(top, 1)) * (maxRpm * 0.94 - idle) + Math.sin(sec * 11 + g) * 25, idle, maxRpm));
      if (thr < 0.05 && brk < 0.05) rpm = Math.round(idle + speed * 2);
    }
    const powerKw = isEV
      ? (brk > 0.08 ? -brk * regenKW * 0.85 : thr * powerKW * clampN(speed / 45, 0.22, 1))
      : null;
    const corner = sec > 6.4 && sec < 8.6 ? Math.sin(((sec - 6.4) / 2.2) * Math.PI) : 0;
    const tireBase = 84 + (speed / maxSpeed) * 26 + sec * 0.4;
    samples.push({
      t: relMs, relMs, speed: Math.round(speed * 100) / 100, rpm,
      gear, boostBar: isTurbo ? Math.round(boost * 100) / 100 : null,
      powerKw: powerKw == null ? null : Math.round(powerKw * 10) / 10,
      throttle: Math.round(clampN(thr, 0, 1) * 1000) / 1000,
      brake: Math.round(clampN(brk, 0, 1) * 1000) / 1000,
      gLat: Math.round(corner * 1.15 * 100) / 100,
      gLong: Math.round(gLong * 100) / 100,
      trackProgress: (startProgress + dist / trackLen) % 1,
      distanceM: Math.round(dist * 10) / 10,
      tireTemps: { FL: Math.round(tireBase), FR: Math.round(tireBase + 2), RL: Math.round(tireBase + 4), RR: Math.round(tireBase + 6) },
    });
  }
  return {
    label, carId: p.id || 'supra', sample: true, samples,
    totalDistanceM: Math.round(dist * 10) / 10,
    topSpeedKmh: samples.reduce((m, s) => Math.max(m, s.speed), 0),
    startedAt: new Date().toISOString(), driveMode: 'demo',
  };
}
/**
 * Recorder state machine: idle -> recording (fixed window) -> stored as Run A/B (max 2).
 * `now` injectable for tests. push() returns the finished run or null.
 */
export function createRunRecorder({ now = () => performance.now(), durationMs = DEFAULT_DURATION_MS, sampleEveryMs = DEFAULT_SAMPLE_MS } = {}) {
  const runs = []; // [{label:'A'|'B', carId, samples:[...], totalDistanceM, topSpeedKmh}]
  let buf = [];
  let recording = false;
  let startT = 0;
  let startWallT = 0;
  let lastSampleT = -Infinity;
  let pendingCarId = 'supra';
  let pendingLabel = null;
  let pendingDriveMode = 'demo';
  let cursor = 0; // next slot label cycles A,B,A,...
  let distAcc = 0;
  let prevSpeed = null;
  let prevT = null;

  const speedOf = (s) => s.speedKmh ?? s.speed ?? 0;
  function start(carId, label = null, driveMode = 'demo') {
    if (label !== null && label !== 'A' && label !== 'B') throw new TypeError('Run label must be A, B, or null');
    recording = true;
    buf = [];
    startT = now();
    startWallT = Date.now();
    lastSampleT = -Infinity;
    pendingCarId = carId || pendingCarId;
    pendingLabel = label;
    pendingDriveMode = driveMode;
    distAcc = 0; prevSpeed = null; prevT = null;
  }
  function push(sample) {
    if (!recording) return null;
    const t = now();
    if (t - startT >= durationMs) {
      recording = false;
      const label = pendingLabel || (cursor === 0 ? 'A' : 'B');
      cursor = label === 'A' ? 1 : 0;
      pendingLabel = null;
      const samples = buf.slice();
      const run = {
        label, carId: pendingCarId, samples,
        totalDistanceM: distAcc,
        topSpeedKmh: samples.reduce((m, s) => Math.max(m, s.speed || 0), 0),
        startedAt: new Date(startWallT || Date.now()).toISOString(),
        driveMode: pendingDriveMode,
      };
      const existing = runs.findIndex(r => r.label === label);
      if (existing >= 0) runs[existing] = run; else runs.push(run);
      return run;
    }
    if (t - lastSampleT >= sampleEveryMs) {
      lastSampleT = t;
      const speed = speedOf(sample);
      if (prevSpeed != null && t > prevT) {
        distAcc += 0.5 * (prevSpeed / 3.6 + speed / 3.6) * ((t - prevT) / 1000);
      }
      prevSpeed = speed; prevT = t;
      buf.push({
        t, relMs: t - startT, speed, rpm: sample.rpm || 0,
        gear: sample.gear != null ? sample.gear : '',
        boostBar: Number.isFinite(sample.boostBar) ? sample.boostBar : null,
        powerKw: Number.isFinite(sample.powerKw) ? sample.powerKw : null,
        throttle: Number.isFinite(sample.throttle) ? sample.throttle : (sample.throttle ? 1 : 0),
        brake: Number.isFinite(sample.brake) ? sample.brake : (sample.brake ? 1 : 0),
        gLat: Number.isFinite(sample.gLat) ? sample.gLat : 0,
        gLong: Number.isFinite(sample.gLong) ? sample.gLong : 0,
        // Track position (0..1) captured so the telemetry scrubber can sync the
        // ghost car on #track-map-canvas with the vertical cursor on the chart.
        trackProgress: Number.isFinite(sample.trackProgress) ? sample.trackProgress : null,
        distanceM: distAcc,
        tireTemps: sample.tireTemps ? { ...sample.tireTemps } : {},
      });
    }
    return null;
  }
  return {
    start,
    push,
    state: () => (recording ? 'recording' : 'idle'),
    isRecording: () => recording,
    // Ms left in the recording window (full window when idle) — drives the REC countdown label.
    remainingMs: () => (recording ? Math.max(0, durationMs - (now() - startT)) : durationMs),
    runs: () => runs.slice(),
    getRun: (label) => runs.find(r => r.label === label) || null,
    // Assign an existing run (e.g. from Run History) to slot A/B for compare/delta/CSV.
    setRun: (label, run) => {
      if (label !== 'A' && label !== 'B') throw new TypeError('Run label must be A or B');
      if (!run || !Array.isArray(run.samples)) return null;
      const copy = { ...run, label };
      const existing = runs.findIndex(r => r.label === label);
      if (existing >= 0) runs[existing] = copy; else runs.push(copy);
      cursor = label === 'A' ? 1 : 0;
      return copy;
    },
    cancel: () => {
      recording = false;
      buf = [];
      pendingLabel = null;
      distAcc = 0; prevSpeed = null; prevT = null;
    },
    clear: () => { recording = false; buf = []; pendingLabel = null; runs.length = 0; cursor = 0; distAcc = 0; prevSpeed = null; prevT = null; },
  };
}
export default { computeTimeDelta, computeDistanceDelta, integrateDistance, timeAtDistance, distanceSeries, runsToCsv, createRunRecorder, createSampleRun, CSV_HEADER, escapeCsvField, tireTempAvg };
