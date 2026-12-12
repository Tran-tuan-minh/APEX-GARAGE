// telemetry.js — DOM rendering only (physics/audio never touch DOM).
const LED_TOTAL = 15;
const CAR_IMAGES = {
  supra: { src: 'assets/supra.jpg', alt: 'Toyota Supra MK4 (A80)', caption: 'Toyota Supra MK4 (A80) — 2JZ-GTE Twin-Turbo · 6MT' },
  ev: { src: 'assets/ev.jpg', alt: 'APEX EV-GT1 (hình minh hoạ: Rimac Nevera)', caption: 'APEX EV-GT1 — hypercar điện (hình minh hoạ: Rimac Nevera)' },
  f1: { src: 'assets/f1.jpg', alt: 'Formula V10 (hình minh hoạ: Red Bull RB9 tại Spa)', caption: 'Formula V10 — 3.0L V10 @ 18.500 RPM (hình minh hoạ: Red Bull RB9, Spa)' },
  stage: 'assets/tokyo.jpg', // in-car road backdrop (player POV)
};
function auxTypeFor(profile) {
  if (profile.auxType) return profile.auxType;
  if (Number.isFinite(profile.drsThresholdKmh)) return 'drs';
  if (profile.engineType === 'EV') return 'power';
  if (Number.isFinite(profile.boostMax)) return 'boost';
  return 'throttle';
}
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
const DYNO_G = 9.81;
const DYNO_AIR_DENSITY = 1.225;
// Pure dynamics math for the dyno card grid (mirrors physics.js force model).
export function dynoDynamicsFor(snap, liveTorqueNm) {
  const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
  const p = snap?.profile || {};
  const isEV = p.engineType === 'EV';
  const mass = Number.isFinite(p.mass) && p.mass > 0 ? p.mass : 1000;
  const speedMs = num(snap?.speedKmh) / 3.6;
  const throttle = clamp(num(snap?.throttle), 0, 1);
  const crankKw = Math.max(0, num(snap?.powerKw));
  const drivetrainLoss = isEV ? 0.05 : 0.14; // EV ~5%, ICE ~12-15%
  const wheelKw = crankKw * (1 - drivetrainLoss);
  const wheelHp = wheelKw * 1.34102209;
  const torqueNm = num(liveTorqueNm);
  let tractiveN = 0;
  if (isEV) {
    const peakKw = num(p.powerKW, 800);
    const v = Math.max(Math.abs(speedMs), 1);
    let force = (throttle * peakKw * 1000) / v;
    const fd = num(snap?.tuning?.finalDrive, num(p.finalDrive, 7.2));
    const gear0 = Array.isArray(p.gears) ? num(p.gears[0], 1) : 1;
    force = Math.min(force, (torqueNm * gear0 * fd / 0.32) * throttle);
    tractiveN = throttle < 0.05 ? 0 : force;
  } else {
    const gearRatio = num(snap?.gearRatio, ((Array.isArray(p.gears) ? num(p.gears[0], 1) : 1) * num(snap?.tuning?.finalDrive, num(p.finalDrive, 3))));
    tractiveN = (torqueNm * gearRatio / 0.33) * throttle;
    if (snap?.limpMode) tractiveN *= 0.85;
    if (snap?.revLimiterCut) tractiveN *= 0.08;
    if (snap?.gear === 'R') tractiveN *= -1;
  }
  let accelMs2 = Number.isFinite(snap?.gLong) ? -snap.gLong * DYNO_G : 0;
  if (Math.abs(accelMs2) < 0.005) accelMs2 = 0;
  const cd = num(snap?.dragCdEff, num(snap?.dragCd, num(p.dragCd, 0.3)));
  const area = num(p.frontalArea, 2);
  const dragN = Math.abs(0.5 * DYNO_AIR_DENSITY * cd * area * speedMs * Math.abs(speedMs));
  const downforceN = Math.max(0, num(snap?.downforceN));
  const rollingN = Math.abs(num(p.rollingRes, 0.015) * mass * DYNO_G * Math.tanh(speedMs * 2));
  let ptwKw = wheelKw;
  if (!isEV && p.engineType === 'ICE-TURBO' && Number.isFinite(snap?.tuning?.boostBar)) {
    const targetFactor = 1 + Math.max(0, snap.tuning.boostBar) * 0.45;
    const actualFactor = Math.max(0.2, 1 + Math.max(0, num(snap?.boostBar)) * 0.45);
    ptwKw = wheelKw * (targetFactor / actualFactor);
  }
  return {
    wheelHp, wheelKw, tractiveN, accelMs2, dragN, downforceN, rollingN,
    powerToWeightHpT: (ptwKw * 1.34102209) / (mass / 1000),
  };
}
function lerpColor(c1, c2, t) {
  const p = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  const a = p(c1), b = p(c2);
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
}
export function tempColor(temp) {
  const t = Number(temp) || 0;
  if (t < 65) return lerpColor('#2563eb', '#38bdf8', clamp((t - 20) / 45, 0, 1));
  if (t < 80) return lerpColor('#38bdf8', '#22c55e', (t - 65) / 15);
  if (t <= 95) return '#22c55e';
  if (t <= 105) return lerpColor('#22c55e', '#f59e0b', (t - 95) / 10);
  return lerpColor('#f59e0b', '#ef4444', clamp((t - 105) / 25, 0, 1));
}
export function brakeDiscColor(tempC) {
  const t = Number(tempC) || 0;
  if (t < 250) return '#64748b';
  if (t < 450) return lerpColor('#64748b', '#f97316', clamp((t - 250) / 200, 0, 1));
  if (t < 650) return lerpColor('#f97316', '#ef4444', clamp((t - 450) / 200, 0, 1));
  return '#ff3b1f';
}
function brakeDiscGlow(tempC) {
  const t = Number(tempC) || 0;
  if (t < 300) return 'none';
  const a = clamp((t - 300) / 500, 0, 1) * 0.85;
  return `0 0 ${Math.round(6 + a * 16)}px rgba(255,${Math.round(120 - a * 60)},20,${a.toFixed(2)})`;
}
const TRACK_PATH_POINTS = [
  [0.08, 0.62], [0.16, 0.48], [0.24, 0.35], [0.34, 0.30], [0.44, 0.34], [0.52, 0.42],
  [0.56, 0.55], [0.50, 0.66], [0.58, 0.78], [0.70, 0.74], [0.78, 0.62], [0.84, 0.48],
  [0.80, 0.34], [0.68, 0.22], [0.55, 0.16], [0.42, 0.20], [0.34, 0.30], [0.30, 0.50],
  [0.20, 0.68], [0.10, 0.72],
];
function trackPointAt(progress) {
  const p = clamp(Number(progress) || 0, 0, 0.999999);
  const scaled = p * TRACK_PATH_POINTS.length;
  const i = Math.floor(scaled) % TRACK_PATH_POINTS.length;
  const j = (i + 1) % TRACK_PATH_POINTS.length;
  const f = scaled - Math.floor(scaled);
  const a = TRACK_PATH_POINTS[i], b = TRACK_PATH_POINTS[j];
  return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f };
}
function formatLapTime(value) {
  if (!Number.isFinite(value) || value == null) return '--:--.---';
  return `${value.toFixed(3)}s`;
}
function formatLapDelta(value) {
  if (!Number.isFinite(value) || value == null) return '--.---s';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(3)}s`;
}
// Sector status for the current lap: PB (purple) / faster than previous (green) / slower (yellow).
// snap.sectorColors is set by physics when a sector finishes; before that the sector is live.
export function sectorStatusFor(snap, idx) {
  if (!snap || !(idx >= 0 && idx < 3)) return null;
  const colors = snap.sectorColors || (snap.lastSectorColor ? [null, null, null] : [null, null, null]);
  const color = Array.isArray(colors) ? colors[idx] : null;
  if (color === 'purple' || color === 'green' || color === 'yellow') return color;
  return null;
}
export class Telemetry {
  constructor(carCatalog = []) {
    this.els = {}; this.ledEls = []; this.needle = null;
    this.engineStarted = false; this.startupSweepStartedAt = null;
    this.cache = {}; // per-frame elements resolved once (avoid getElementById @60fps)
    this.lastLedCount = -1; this.lastSpeed = -1; this.canvasCtx = null;
    this.dynoCtx = null; this.chartMode = 'live'; this.chartHover = null;
    this.replayRatio = null; this.replaySample = null; this.replayGhostProgress = null;
    this.liveHistory = []; this.liveRuns = []; this.latestSnap = null;
    this.gTrail = []; this.gPeak = { accel: 0, brake: 0, left: 0, right: 0 };
    this.gPeakCarId = null; this.gLimit = 2;
    this.trackCtx = null; this.lastTrackProgress = -1; this.lastTrackSector = -1;
    this.computeDelta = null; // injected by main.js — keeps telemetry.js DOM-only (no recorder import)
    this.carImages = { ...CAR_IMAGES };
    for (const car of carCatalog) {
      this.carImages[car.id] = {
        src: car.image || CAR_IMAGES.supra.src,
        alt: car.alt || car.name,
        caption: car.caption || car.name,
      };
    }
    for (const id of ['rpm-gauge','rpm-value','led-row','speed-value','gear-value','phom-dash','tire-temps','gforce-meter','telemetry-canvas','dyno-canvas','cockpit-stage','track-map-canvas','track-sector-label','track-current-lap','track-best-lap','track-delta'])
      this.els[id] = document.getElementById(id);
    this._buildLeds(); this._buildRpmTicks(); this._initChartTabs();
    this._buildTrackMap();
  }
  _initChartTabs() {
    const tabs = Array.from(document.querySelectorAll('[data-chart-tab]'));
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        this.chartMode = tab.dataset.chartTab === 'dyno' ? 'dyno' : 'live';
        tabs.forEach((button) => {
          const selected = button === tab;
          button.setAttribute('aria-selected', String(selected));
          button.tabIndex = selected ? 0 : -1;
        });
        document.querySelectorAll('[data-chart-panel]').forEach((panel) => {
          panel.hidden = panel.dataset.chartPanel !== this.chartMode;
        });
        if (this.chartMode === 'dyno') this.drawDyno(this.latestSnap);
        else this._drawLiveChart(this.liveHistory, this.liveRuns);
      });
      tab.addEventListener('keydown', (event) => {
        const index = tabs.indexOf(tab);
        const nextIndex = event.key === 'ArrowRight' ? (index + 1) % tabs.length
          : event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length
            : event.key === 'Home' ? 0
              : event.key === 'End' ? tabs.length - 1
                : -1;
        if (nextIndex < 0) return;
        event.preventDefault();
        tabs[nextIndex].focus();
        tabs[nextIndex].click();
      });
    });
    document.querySelectorAll('[data-chart-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.chartPanel !== this.chartMode;
    });
    const canvas = this.els['telemetry-canvas'];
    if (!canvas) return;
    canvas.addEventListener('pointermove', (event) => {
      const rect = canvas.getBoundingClientRect();
      this.chartHover = clamp((event.clientX - rect.left - 78) / Math.max(1, rect.width - 92), 0, 1);
      this._drawLiveChart(this.liveHistory, this.liveRuns);
    });
    canvas.addEventListener('pointerleave', () => {
      this.chartHover = null;
      const tooltip = document.getElementById('telemetry-tooltip');
      if (tooltip) tooltip.hidden = true;
      this._drawLiveChart(this.liveHistory, this.liveRuns);
    });
  }
  _chartContext(canvas, cacheKey) {
    if (!canvas) return null;
    const width = Math.max(1, canvas.clientWidth || 400);
    const height = Math.max(1, canvas.clientHeight || 180);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth; canvas.height = pixelHeight;
      this[cacheKey] = canvas.getContext('2d');
      this[cacheKey].setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (!this[cacheKey]) this[cacheKey] = canvas.getContext('2d');
    return { ctx: this[cacheKey], width, height };
  }
  _drawLiveChart(history, runs = []) {
    this.liveHistory = history || [];
    this.liveRuns = runs || [];
    if (this.chartMode !== 'live') return;
    const canvas = this.els['telemetry-canvas'];
    const size = this._chartContext(canvas, 'canvasCtx');
    if (!size) return;
    const { ctx, width: w, height: h } = size;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, w, h);
    const plotLeft = 78, plotRight = 14, plotTop = 8, plotBottom = 20;
    const plotWidth = Math.max(1, w - plotLeft - plotRight);
    const plotHeight = Math.max(1, h - plotTop - plotBottom);
    const laneHeight = plotHeight / 4;
    const compare = runs.length >= 2;
    const hasRuns = runs.length > 0;
    const ordered = (history || []).filter(Boolean).slice().sort((a, b) => a.t - b.t);
    const newest = ordered[ordered.length - 1];
    const start = newest ? Math.max(newest.t - 10000, ordered[0].t) : 0;
    const duration = newest ? Math.max(1, newest.t - start) : 10000;
    const activeSamples = hasRuns ? runs.flatMap((run) => run.samples || []) : ordered;
    const speedMax = Math.max(50, ...activeSamples.map((sample) => Number(sample.speed ?? sample.speedKmh ?? 0) || 0));
    const powerValues = activeSamples.map((sample) => sample.powerKw).filter(Number.isFinite);
    const rpmMax = Math.max(this.latestSnap?.profile?.maxRPM || 0, ...activeSamples.map((sample) => sample.rpm || 0), 1000);
    const kwMax = Math.max(50, this.latestSnap?.profile?.powerKW || 0, ...powerValues.map((v) => Math.abs(v)));
    const isEvChart = this.latestSnap?.profile?.engineType === 'EV' || powerValues.length > 0;
    const lanes = [
      { key: 'speed', altKeys: ['speedKmh'], label: 'SPEED', unit: 'km/h', min: 0, max: speedMax, color: '#f8fafc', format: (v) => `${Math.round(v)}` },
      isEvChart
        ? { key: 'powerKw', label: 'KW / REGEN', unit: 'kW', min: -kwMax * 0.35, max: kwMax, color: '#fbbf24', format: (v) => `${Math.round(v)}` }
        : { key: 'rpm', label: 'RPM', unit: 'rpm', min: 0, max: rpmMax, color: '#fbbf24', format: (v) => `${Math.round(v)}` },
      { key: 'throttle', label: 'THROTTLE', unit: '%', min: 0, max: 1, color: '#22c55e', format: (v) => `${Math.round(v * 100)}` },
      { key: 'brake', label: 'BRAKE', unit: '%', min: 0, max: 1, color: '#ef4444', format: (v) => `${Math.round(v * 100)}` },
    ];
    ctx.font = '10px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    for (let laneIndex = 0; laneIndex < lanes.length; laneIndex++) {
      const lane = lanes[laneIndex], top = plotTop + laneIndex * laneHeight;
      ctx.strokeStyle = '#263244'; ctx.lineWidth = 1;
      for (let tick = 0; tick <= 2; tick++) {
        const y = top + (laneHeight * tick) / 2;
        ctx.beginPath(); ctx.moveTo(plotLeft, y); ctx.lineTo(w - plotRight, y); ctx.stroke();
      }
      ctx.fillStyle = lane.color; ctx.textAlign = 'left'; ctx.fillText(lane.label, 5, top + 9);
      ctx.fillStyle = '#64748b'; ctx.fillText(lane.unit, 5, top + 22);
      ctx.textAlign = 'right'; ctx.fillStyle = '#94a3b8';
      ctx.fillText(lane.format(lane.max), plotLeft - 5, top + 6);
      ctx.fillText(lane.format(lane.min), plotLeft - 5, top + laneHeight - 5);
      const range = lane.max - lane.min || 1;
      const drawSeries = (samples, label, baseTime = start) => {
        ctx.beginPath();
        ctx.lineWidth = compare ? (label === 'A' ? 1.7 : 2.2) : 2;
        ctx.strokeStyle = compare ? (label === 'A' ? '#a8b2c1' : '#fb923c') : lane.color;
        ctx.setLineDash(compare && label === 'A' ? [6, 4] : []);
        let started = false;
        for (const sample of samples) {
          const value = sample[lane.key] ?? (lane.altKeys ? sample[lane.altKeys[0]] : undefined);
          const time = sample.relMs ?? sample.t;
          if (!Number.isFinite(value) || !Number.isFinite(time)) continue;
          const rel = sample.relMs != null ? clamp(time / 10000, 0, 1) : clamp((time - baseTime) / duration, 0, 1);
          const x = plotLeft + rel * plotWidth;
          const ratio = clamp((value - lane.min) / range, 0, 1);
          const y = top + laneHeight - 4 - ratio * (laneHeight - 8);
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      if (hasRuns) {
        for (const run of runs) drawSeries(run.samples || [], run.label);
      } else drawSeries(ordered, 'LIVE', start);
      ctx.setLineDash([]);
    }
    for (let tick = 0; tick <= 4; tick++) {
      const x = plotLeft + (plotWidth * tick) / 4;
      ctx.beginPath(); ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 1;
      ctx.moveTo(x, plotTop); ctx.lineTo(x, h - plotBottom); ctx.stroke();
      ctx.fillStyle = '#64748b'; ctx.textAlign = tick === 0 ? 'left' : tick === 4 ? 'right' : 'center';
      ctx.fillText(`${tick * 2.5}s`, x, h - 8);
    }
    ctx.textAlign = 'left';
    const cursorRatio = (this.replayRatio != null && Number.isFinite(this.replayRatio))
      ? clamp(this.replayRatio, 0, 1)
      : (this.chartHover != null ? clamp(this.chartHover, 0, 1) : null);
    if (cursorRatio != null) {
      const isReplay = this.replayRatio != null && Number.isFinite(this.replayRatio);
      const x = plotLeft + cursorRatio * plotWidth;
      ctx.beginPath(); ctx.setLineDash(isReplay ? [] : [3, 3]);
      ctx.strokeStyle = isReplay ? '#f5a623' : '#f8fafc'; ctx.lineWidth = isReplay ? 2 : 1;
      ctx.moveTo(x, plotTop); ctx.lineTo(x, h - plotBottom); ctx.stroke(); ctx.setLineDash([]);
      if (isReplay) {
        ctx.beginPath(); ctx.fillStyle = '#f5a623';
        ctx.arc(x, plotTop + 6, 4, 0, Math.PI * 2); ctx.fill();
        this._paintChartTooltip(ordered, hasRuns ? runs : [], cursorRatio, start, duration);
      } else {
        this._paintChartTooltip(ordered, hasRuns ? runs : [], cursorRatio, start, duration);
      }
    } else {
      const tooltip = document.getElementById('telemetry-tooltip');
      if (tooltip) tooltip.hidden = true;
    }
  }
  _paintChartTooltip(history, runs, ratio, start, duration) {
    const tooltip = document.getElementById('telemetry-tooltip');
    const canvas = this.els['telemetry-canvas'];
    if (!tooltip || !canvas) return;
    const nearest = (samples, isRun) => {
      let best = null, bestDelta = Infinity;
      for (const sample of samples) {
        const time = sample.relMs ?? sample.t;
        if (!Number.isFinite(time)) continue;
        const sampleRatio = isRun ? clamp(time / 10000, 0, 1) : clamp((time - start) / duration, 0, 1);
        const delta = Math.abs(sampleRatio - ratio);
        if (delta < bestDelta) { best = sample; bestDelta = delta; }
      }
      return best;
    };
    const format = (sample, label) => {
      if (!sample) return `${label}  --`;
      const speed = Number(sample.speed ?? sample.speedKmh ?? 0) || 0;
      const boost = Number.isFinite(sample.boostBar) ? `${sample.boostBar.toFixed(2)} bar` : '-- bar';
      const kw = Number.isFinite(sample.powerKw) ? `${Math.round(sample.powerKw)} kW` : null;
      const power = kw || `${Math.round(sample.rpm || 0).toLocaleString('en-US')} RPM`;
      const thr = Number.isFinite(sample.throttle) ? `${Math.round(sample.throttle * 100)}%` : '--%';
      const brk = Number.isFinite(sample.brake) ? `${Math.round(sample.brake * 100)}%` : '--%';
      return `${label}  ${speed.toFixed(1)} km/h  ·  ${power}  ·  Boost ${boost}\n     GA ${thr}  ·  PHANH ${brk}`;
    };
    const samples = runs.length
      ? runs.map((run) => format(nearest(run.samples || [], true), `Run ${run.label}`))
      : [format(nearest(history, false), 'LIVE')];
    const t = (ratio * 10).toFixed(2);
    const text = [`${t}s`, ...samples].join('\n');
    if (tooltip.textContent !== text) tooltip.textContent = text;
    const x = 78 + ratio * Math.max(1, canvas.clientWidth - 92);
    tooltip.style.left = `${x}px`;
    tooltip.hidden = false;
  }
  drawWaveform(history) {
    this._drawLiveChart(history, []);
  }
  drawRuns(runs) {
    this._drawLiveChart(this.liveHistory, runs);
  }
  drawDyno(snap = this.latestSnap) {
    if (!snap) return;
    const canvas = this.els['dyno-canvas'];
    const size = this._chartContext(canvas, 'dynoCtx');
    if (!size) return;
    const { ctx, width: w, height: h } = size;
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, w, h);
    const profile = snap.profile, curve = profile.torqueCurve || [];
    if (curve.length < 2) return;
    const maxRpm = profile.maxRPM;
    const boostFactor = profile.engineType === 'ICE-TURBO' ? 1 + Math.max(0, snap.boostBar || 0) * 0.45 : 1;
    const torqueAt = (rpm) => {
      let i = 1;
      while (i < curve.length && rpm > curve[i][0]) i++;
      if (i >= curve.length) return curve[curve.length - 1][1];
      const [r0, t0] = curve[i - 1], [r1, t1] = curve[i];
      return t0 + (t1 - t0) * clamp((rpm - r0) / Math.max(1, r1 - r0), 0, 1);
    };
    const points = Array.from({ length: 81 }, (_, i) => {
      const rpm = maxRpm * i / 80;
      const torque = torqueAt(rpm) * boostFactor;
      const hp = Math.min(torque * rpm / 9549 * 1.34102209, profile.engineType === 'EV' ? profile.horsepower || Infinity : Infinity);
      return { rpm, torque, hp };
    });
    const maxHp = Math.max(1, ...points.map((point) => point.hp)) * 1.12;
    const maxNm = Math.max(1, ...points.map((point) => point.torque)) * 1.12;
    const left = 48, right = 46, top = 20, bottom = 34;
    const plotW = Math.max(1, w - left - right), plotH = Math.max(1, h - top - bottom);
    ctx.font = '10px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    for (let tick = 0; tick <= 4; tick++) {
      const y = top + plotH * tick / 4;
      ctx.beginPath(); ctx.strokeStyle = '#263244'; ctx.lineWidth = 1; ctx.moveTo(left, y); ctx.lineTo(w - right, y); ctx.stroke();
      ctx.fillStyle = '#fb6b5b'; ctx.textAlign = 'right'; ctx.fillText(`${Math.round(maxHp * (1 - tick / 4))}`, left - 6, y);
      ctx.fillStyle = '#2dd4bf'; ctx.textAlign = 'left'; ctx.fillText(`${Math.round(maxNm * (1 - tick / 4))}`, w - right + 6, y);
    }
    for (let tick = 0; tick <= 4; tick++) {
      const x = left + plotW * tick / 4;
      ctx.beginPath(); ctx.strokeStyle = '#1e293b'; ctx.moveTo(x, top); ctx.lineTo(x, h - bottom); ctx.stroke();
      ctx.fillStyle = '#94a3b8'; ctx.textAlign = tick === 0 ? 'left' : tick === 4 ? 'right' : 'center';
      ctx.fillText(`${Math.round(maxRpm * tick / 4).toLocaleString('en-US')}`, x, h - 17);
    }
    ctx.fillStyle = '#fb6b5b'; ctx.textAlign = 'left'; ctx.fillText('HP', 5, 11);
    ctx.fillStyle = '#2dd4bf'; ctx.textAlign = 'right'; ctx.fillText('Nm', w - 3, 11);
    const drawCurve = (key, color, maxValue) => {
      ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      points.forEach((point, index) => {
        const x = left + point.rpm / maxRpm * plotW;
        const y = top + plotH - point[key] / maxValue * plotH;
        if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };
    drawCurve('hp', '#fb4b3e', maxHp);
    drawCurve('torque', '#2dd4bf', maxNm);
    const liveRatio = clamp(snap.rpm / maxRpm, 0, 1);
    const trackerX = left + liveRatio * plotW;
    const livePoint = points.reduce((best, point) => Math.abs(point.rpm - snap.rpm) < Math.abs(best.rpm - snap.rpm) ? point : best, points[0]);
    ctx.beginPath(); ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(248,250,252,.8)';
    ctx.moveTo(trackerX, top); ctx.lineTo(trackerX, h - bottom); ctx.stroke(); ctx.setLineDash([]);
    for (const [value, max, color] of [[livePoint.hp, maxHp, '#fb4b3e'], [livePoint.torque, maxNm, '#2dd4bf']]) {
      const y = top + plotH - value / max * plotH;
      ctx.beginPath(); ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 10;
      ctx.arc(trackerX, y, 4, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    }
    const hpEl = document.getElementById('dyno-hp-value');
    const hp = Math.max(0, snap.powerKw || 0) * 1.34102209;
    const output = `${Math.round(hp).toLocaleString('en-US')} HP`;
    if (hpEl && hpEl.textContent !== output) hpEl.textContent = output;
    const torqueEl = document.getElementById('dyno-torque-value');
    const torqueOutput = `${Math.round(livePoint.torque).toLocaleString('en-US')} Nm`;
    if (torqueEl && torqueEl.textContent !== torqueOutput) torqueEl.textContent = torqueOutput;
    this.updateDynoDynamics?.(snap, livePoint.torque);
    ctx.textAlign = 'left';
  }
  updateDynoDynamics(snap, liveTorqueNm, now = performance.now()) {
    if (!snap) return;
    if (!this.cache) this.cache = {};
    const running = Boolean(snap.engineStarted);
    const elapsed = now - (this._dynoDynLastAt ?? -Infinity);
    const throttlePassed = !running || elapsed >= 60;
    if (!throttlePassed) return;
    this._dynoDynLastAt = now;
    const d = dynoDynamicsFor(snap, liveTorqueNm);
    const fmtN = (v) => `${Math.round(Math.abs(v)).toLocaleString('en-US')} N`;
    const accelTxt = running
      ? `${(d.accelMs2 > 0 ? '+' : '')}${d.accelMs2.toFixed(2)} m/s²`
      : '0.00 m/s²';
    let aeroTxt = running ? `${fmtN(d.dragN)} · ${fmtN(d.downforceN)} DF` : '0 N';
    if (running && snap.profile?.engineType === 'ICE-NA' && Number.isFinite(snap.profile.drsThresholdKmh)) {
      aeroTxt += snap.drsOpen ? ' · DRS ON' : ' · DRS OFF';
    } else if (running && Number.isFinite(snap.tuning?.downforce)) {
      aeroTxt += ` · +${Math.round(snap.tuning.downforce)}%`;
    }
    this._setText('dyno-whp-value', running ? `${Math.round(d.wheelHp).toLocaleString('en-US')} WHP` : '0 WHP');
    this._setText('dyno-tractive-value', running ? fmtN(Math.abs(d.tractiveN)) : '0 N');
    this._setText('dyno-accel-value', accelTxt);
    this._setText('dyno-aero-value', aeroTxt);
    this._setText('dyno-rolling-value', running ? fmtN(d.rollingN) : '0 N');
    this._setText('dyno-ptw-value', `${Math.round(running ? d.powerToWeightHpT : dynoDynamicsFor(snap, liveTorqueNm).powerToWeightHpT)} HP/t`);
  }
  _buildLeds() {
    const row = this.els['led-row']; if (!row) return;
    row.innerHTML = '';
    for (let i = 0; i < LED_TOTAL; i++) {
      const d = document.createElement('div'); d.className = 'led';
      row.appendChild(d); this.ledEls.push(d);
    }
  }
  _needleEl() {
    const svg = this.els['rpm-gauge'];
    if (!svg || this.needle) return this.needle;
    const NS = 'http://www.w3.org/2000/svg';
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('class', 'rpm-needle');
    line.setAttribute('x1', '100'); line.setAttribute('y1', '100');
    line.setAttribute('x2', '100'); line.setAttribute('y2', '32');
    line.setAttribute('stroke', '#f8fafc'); line.setAttribute('stroke-width', '4');
    line.setAttribute('stroke-linecap', 'round');
    svg.appendChild(line); this.needle = line; return line;
  }
  _buildRpmTicks(profile) {
    const svg = this.els['rpm-gauge']; if (!svg) return;
    const isEV = profile?.engineType === 'EV';
    const minValue = isEV ? -Math.abs(profile.regenKW || 0) : 0;
    const maxValue = isEV ? profile.powerKW || 800 : profile?.maxRPM || 7500;
    const NS = 'http://www.w3.org/2000/svg';
    svg.replaceChildren();
    this.needle = null;
    const track = document.createElementNS(NS, 'path');
    track.setAttribute('d', 'M 32.5 139 A 78 78 0 1 1 167.5 139');
    track.setAttribute('class', 'rpm-track');
    svg.appendChild(track);
    const arc = document.createElementNS(NS, 'path');
    arc.setAttribute('d', 'M 32.5 139 A 78 78 0 1 1 167.5 139');
    arc.setAttribute('class', 'rpm-arc');
    arc.setAttribute('id', 'rpm-arc');
    svg.appendChild(arc);
    for (let i = 0; i <= 10; i++) {
      const tick = document.createElementNS(NS, 'line');
      tick.setAttribute('x1', '100'); tick.setAttribute('y1', '24');
      tick.setAttribute('x2', '100'); tick.setAttribute('y2', '34');
      tick.setAttribute('stroke', isEV ? '#22d3ee' : i >= (profile?.engineType === 'ICE-NA' ? 9 : 8) ? '#ef4444' : '#64748b');
      tick.setAttribute('stroke-width', '2');
      tick.setAttribute('transform', `rotate(${-120 + i * 24} 100 100)`);
      svg.appendChild(tick);
      if (i % 2 !== 0) continue;
      const ratio = i / 10;
      const value = minValue + (maxValue - minValue) * ratio;
      const angle = (-120 + ratio * 240) * Math.PI / 180;
      const label = document.createElementNS(NS, 'text');
      label.setAttribute('class', 'rpm-gauge-label');
      label.setAttribute('x', String(100 + Math.sin(angle) * 59));
      label.setAttribute('y', String(100 - Math.cos(angle) * 59 + 3));
      label.setAttribute('text-anchor', 'middle');
      label.textContent = isEV ? String(Math.round(value)) : `${Number((value / 1000).toFixed(1))}k`;
      svg.appendChild(label);
    }
  }
  _buildTires() {
    const box = this.els['tire-temps']; if (!box) return;
    box.innerHTML = '';
    for (const k of ['FL','FR','RL','RR']) {
      const card = document.createElement('div');
      card.className = 'tire-card'; card.id = `tire-${k}`;
      card.innerHTML = `<div class="tire-card-head"><strong>${k}</strong><span class="tire-avg" data-tire-avg>--°C</span></div>`
        + `<div class="tire-zones"><span class="tire-zone" data-zone="inner"><i>TRONG</i><b>--°C</b></span><span class="tire-zone" data-zone="middle"><i>GIỮA</i><b>--°C</b></span><span class="tire-zone" data-zone="outer"><i>NGOÀI</i><b>--°C</b></span></div>`
        + `<div class="tire-meta"><span>CORE <b data-tire-core>--°C</b></span><span><b data-tire-psi>--</b> PSI</span><span>WEAR <b data-tire-wear>0%</b></span></div>`
        + `<div class="brake-disc"><span>ĐĨA PHANH</span><div class="brake-disc-track" role="progressbar" aria-label="Nhiệt độ đĩa phanh ${k}" aria-valuemin="0" aria-valuemax="800"><i data-brake-fill></i></div><b data-brake-temp>--°C</b></div>`;
      box.appendChild(card);
    }
  }
  _buildGForce() {
    const box = this.els['gforce-meter']; if (!box) return;
    const limit = this.gLimit || 2;
    const ring = (g) => `<span class="g-ring" style="inset:${(1 - g / limit) * 50}%"></span>`;
    const rings = [0.5, 1, 1.5, 2].filter((g) => g < limit).map(ring).join('')
      + (limit > 2 ? [2.5, 3, 3.5].filter((g) => g <= limit).map(ring).join('') : '');
    box.innerHTML = `<div class="g-cross"></div>${rings}`
      + '<svg class="g-trail-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline id="g-trail" points=""></polyline>'
      + '<g id="g-peaks"><circle id="g-peak-accel" class="g-peak" r="2.2"></circle><circle id="g-peak-brake" class="g-peak" r="2.2"></circle><circle id="g-peak-left" class="g-peak" r="2.2"></circle><circle id="g-peak-right" class="g-peak" r="2.2"></circle></g></svg>'
      + '<div class="g-dot" id="g-dot"></div><span class="g-axis g-axis-x">LAT</span><span class="g-axis g-axis-y">LONG</span>';
    let readout = document.getElementById('g-readout');
    const extra = '<span data-tech-tip="Slip Ratio: phần trăm trượt giữa lốp và mặt đường. Lý tưởng 8–15% khi tăng/giảm tốc mạnh; vượt ~52% TC/ABS can thiệp — đường mưa ngưỡng TC sớm hơn (38%)."><span class="tech-term">SLIP</span> <b id="g-slip-value">0%</b></span>'
      + '<span class="g-electronic"><b id="tc-light" class="mini-lamp">TC</b><b id="abs-light" class="mini-lamp">ABS</b></span>'
      + '<span class="g-peaks-text">PEAK TĂNG <b id="g-peak-accel-value">0.00</b> · PHANH <b id="g-peak-brake-value">0.00</b> · TRÁI <b id="g-peak-left-value">0.00</b> · PHẢI <b id="g-peak-right-value">0.00</b></span>';
    if (!readout) {
      readout = document.createElement('div');
      readout.id = 'g-readout';
      readout.className = 'g-readout';
      readout.innerHTML = '<span>LAT <b id="g-lat-value">0.00</b> g</span><span>LONG <b id="g-long-value">0.00</b> g</span>' + extra + '<small class="g-source">Dữ liệu mô phỏng thời gian thực</small>';
      box.parentElement.appendChild(readout);
    } else if (!document.getElementById('g-slip-value')) {
      const source = readout.querySelector('.g-source');
      readout.insertAdjacentHTML('beforeend', extra);
      if (source) readout.appendChild(source);
    }
  }
  _auxGauge(title, minValue, maxValue, initial) {
    const tickMarks = Array.from({ length: 11 }, (_, i) => {
      const angle = (-130 + i * 26) * Math.PI / 180;
      const x1 = 110 + Math.sin(angle) * 67, y1 = 110 - Math.cos(angle) * 67;
      const x2 = 110 + Math.sin(angle) * 76, y2 = 110 - Math.cos(angle) * 76;
      return `<line class="aux-tick" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"></line>`;
    }).join('');
    return `<div class="aux-label">${title}</div><svg class="aux-gauge" viewBox="0 0 220 220" role="img" aria-label="${title} theo mô phỏng"><path class="aux-gauge-track" d="M 34 161 A 92 92 0 1 1 186 161"></path><path class="aux-gauge-arc" id="aux-gauge-arc" d="M 34 161 A 92 92 0 1 1 186 161"></path>${tickMarks}<line class="aux-needle" id="aux-needle" x1="110" y1="110" x2="110" y2="43"></line><circle class="aux-hub" cx="110" cy="110" r="7"></circle><text class="aux-gauge-bound" x="30" y="146">${minValue}</text><text class="aux-gauge-bound" x="190" y="146">${maxValue}</text></svg><div class="aux-value" id="aux-value">${initial}</div>`;
  }
  _buildAux(carId, profile) {
    const dash = this.els['phom-dash']; if (!dash) return;
    const auxType = auxTypeFor(profile);
    this.auxType = auxType;
    const kind = profile?.engineType === 'EV' ? 'ev' : Number.isFinite(profile?.drsThresholdKmh) ? 'f1' : profile?.engineType === 'ICE-TURBO' ? 'turbo' : 'generic';
    if (kind === 'turbo') {
      dash.innerHTML = this._auxGauge('Turbo Boost • Oil Temp • AFR • Fuel', profile.boostMin, profile.boostMax, `${(profile.boostMin ?? -0.8).toFixed(2)} bar`)
        + '<div class="aux-grid">'
        + '<div class="aux-stat"><span>BOOST</span><strong id="aux-boost-value">-- bar</strong></div>'
        + '<div class="aux-stat"><span>OIL TEMP</span><strong id="aux-oil-value">--°C</strong></div>'
        + '<div class="aux-stat"><span data-tech-tip="AFR (Air-Fuel Ratio): tỷ lệ gió/nhiên liệu. 14.7 là hỗn hợp cân bằng (ga nhỏ); tải cao ECU làm giàu ~12.3 (turbo) để bảo vệ động cơ, tiết kiệm/xả sạch cần gần 14.7."><span class="tech-term">AFR</span></span><strong id="aux-afr-value">--</strong></div>'
        + '<div class="aux-stat"><span>FUEL PRESS</span><strong id="aux-fuel-value">-- bar</strong></div></div>'
        + '<div class="aux-source">Supra MK4 · 2JZ-GTE · hòa khí giàu khi tải cao</div>';
      return;
    }
    if (kind === 'ev') {
      dash.innerHTML = this._auxGauge('Công suất / Regen • kW', -Math.abs(profile.regenKW || 0), profile.powerKW || 800, '0 kW')
        + '<div class="aux-grid">'
        + '<div class="aux-stat"><span>BATTERY SOC</span><strong id="aux-soc-value">--%</strong></div>'
        + '<div class="aux-stat"><span>CELL TEMP</span><strong id="aux-cell-value">--°C</strong></div>'
        + '<div class="aux-stat"><span data-tech-tip="Torque Vectoring: chia mô-men giữa cầu trước/sau (EV hai mô-tơ). Tăng % cầu trước khi vào cua/phanh để xe quay đầu nhanh, tăng cầu sau khi ga mạnh để bám thẳng."><span class="tech-term">TORQUE F/R</span></span><strong id="aux-torque-value">-- / --%</strong></div>'
        + '<button type="button" class="aux-stat aux-btn" id="regen-level-btn" aria-label="Đổi mức thu hồi năng lượng phanh"><span>REGEN LEVEL</span><strong id="aux-regen-value">L2</strong></button></div>'
        + '<div class="aux-source">APEX EV · bấm ô REGEN để đổi mức 1–3</div>';
      const regenBtn = dash.querySelector('#regen-level-btn');
      if (regenBtn) regenBtn.addEventListener('click', () => {
        if (typeof this.onRegenLevelRequest === 'function') this.onRegenLevelRequest();
      });
      return;
    }
    if (kind === 'f1' || auxType === 'drs') {
      dash.innerHTML = '<div class="aux-label">DRS • Brake Bias • Đĩa phanh carbon</div>'
        + '<svg class="drs-visual" viewBox="0 0 220 100" role="img" aria-label="Mô phỏng góc cánh DRS"><path class="drs-wing" d="M25 67 L194 46 L198 58 L28 80 Z"></path><path class="drs-flap" id="drs-flap" d="M83 59 L192 45 L196 57 L86 72 Z"></path><path class="drs-hinge" d="M82 61 L88 74"></path></svg>'
        + '<div class="drs-light" id="drs-light">CLOSED</div><div class="aux-value" id="aux-value">8°</div>'
        + '<div class="aux-grid"><div class="aux-stat"><span tabindex="0" data-tech-tip="DRS (Drag Reduction System): cánh gió sau mở phẳng từ 200 km/h khi ga > 10% để giảm lực cản và tăng tốc độ tối đa; tự đóng khi phanh hoặc nhả ga."><span class="tech-term">DRS STATE</span></span><strong id="aux-drs-state">CLOSED</strong></div>'
        + '<div class="aux-stat"><span tabindex="0" data-tech-tip="Brake Bias: tỷ lệ lực phanh dồn cho cầu trước. 56% F nghĩa là cầu trước chịu 56% lực phanh — đủ mạnh để phanh gấp mà không khóa bánh trước, xe vẫn ổn định."><span class="tech-term">BRAKE BIAS</span></span><strong id="aux-brake-bias-value">56% F</strong></div>'
        + '<div class="aux-stat"><span>ĐĨA PHANH MAX</span><strong id="aux-brake-disc-value">--°C</strong></div>'
        + '<div class="aux-stat"><span>SHIFT</span><strong id="aux-shift-value">LIVE</strong></div></div>'
        + '<div class="aux-source">Formula V10 · 18.500 RPM · đèn LED trên vô-lăng</div>';
      return;
    }
    const isBoost = auxType === 'boost';
    const minValue = isBoost ? profile.boostMin : 0;
    const maxValue = isBoost ? profile.boostMax : 100;
    const unit = isBoost ? 'bar' : '%';
    const title = isBoost ? 'Turbo boost • bar' : 'Mức chân ga • %';
    const initial = isBoost ? `${minValue.toFixed(2)} bar` : `0 ${unit}`;
    dash.innerHTML = this._auxGauge(title, minValue, maxValue, initial) + '<div class="aux-source">Số liệu thời gian thực từ mô phỏng</div>';
  }
  _buildTrackMap(progress = 0, sector = 1) {
    const canvas = this.els['track-map-canvas'];
    if (!canvas) return;
    const size = this._chartContext(canvas, 'trackCtx');
    if (!size) return;
    const { ctx, width: w, height: h } = size;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#08111f'; ctx.fillRect(0, 0, w, h);
    const padX = 18, padY = 14;
    const px = (pt) => padX + (Array.isArray(pt) ? pt[0] : pt.x) * Math.max(1, w - padX * 2);
    const py = (pt) => padY + (Array.isArray(pt) ? pt[1] : pt.y) * Math.max(1, h - padY * 2);
    const sectorColors = ['#38bdf8', '#fbbf24', '#fb7185'];
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (let s = 0; s < TRACK_PATH_POINTS.length; s++) {
      const a = TRACK_PATH_POINTS[s], b = TRACK_PATH_POINTS[(s + 1) % TRACK_PATH_POINTS.length];
      const mid = (s + 0.5) / TRACK_PATH_POINTS.length;
      const sectorIdx = mid < 0.38 ? 0 : mid < 0.68 ? 1 : 2;
      ctx.strokeStyle = sectorColors[sectorIdx];
      ctx.lineWidth = 5;
      ctx.globalAlpha = 0.32;
      ctx.beginPath(); ctx.moveTo(px(a), py(a)); ctx.lineTo(px(b), py(b)); ctx.stroke();
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px(a), py(a)); ctx.lineTo(px(b), py(b)); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const p = clamp(Number(progress) || 0, 0, 1);
    const car = trackPointAt(p);
    const cx = px(car), cy = py(car);
    ctx.beginPath(); ctx.fillStyle = '#f8fafc'; ctx.shadowColor = '#fbbf24'; ctx.shadowBlur = 10;
    ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    ctx.lineWidth = 2; ctx.strokeStyle = '#111827'; ctx.stroke();
    // Replay ghost: where the car was at the scrubber position (amber diamond).
    if (Number.isFinite(this.replayGhostProgress)) {
      const ghost = trackPointAt(clamp(this.replayGhostProgress, 0, 1));
      const gx = px(ghost), gy = py(ghost);
      ctx.save();
      ctx.translate(gx, gy); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#f5a623'; ctx.strokeStyle = '#111827'; ctx.lineWidth = 1.5;
      ctx.fillRect(-6, -6, 12, 12); ctx.strokeRect(-6, -6, 12, 12);
      ctx.restore();
      ctx.fillStyle = '#fbbf24'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillText('REPLAY', gx + 10, gy - 10);
    }
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'left';
    ctx.fillText('SUZUKA · 5.807 km', padX, 12);
    ctx.textAlign = 'right';
    const sectorText = `SECTOR ${sector || 1}`;
    ctx.fillText(sectorText, w - padX, 12);
    const poles = [0.18, 0.42, 0.68];
    ctx.textAlign = 'center';
    poles.forEach((pole, idx) => {
      const pt = trackPointAt(pole);
      ctx.fillStyle = '#0f172a'; ctx.strokeStyle = sectorColors[idx]; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(px(pt), py(pt), 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e2e8f0'; ctx.fillText(String(idx + 1), px(pt), py(pt));
    });
    this.lastTrackProgress = p; this.lastTrackSector = sector || 1;
  }
  _updateTrackMap(snap) {
    if (!snap) return;
    const progress = Number.isFinite(snap.trackProgress) ? snap.trackProgress : 0;
    const sector = snap.trackSector || (progress < 0.38 ? 1 : progress < 0.68 ? 2 : 3);
    const sectorEl = this.cache['track-sector-label'] || (this.cache['track-sector-label'] = document.getElementById('track-sector-label'));
    if (sectorEl) {
      const text = `Sector ${sector} / 3`;
      if (sectorEl.textContent !== text) sectorEl.textContent = text;
      sectorEl.dataset.sector = String(sector);
    }
    const currentEl = this.cache['track-current-lap'] || (this.cache['track-current-lap'] = document.getElementById('track-current-lap'));
    if (currentEl) {
      const text = formatLapTime(snap.currentLapS);
      if (currentEl.textContent !== text) currentEl.textContent = text;
    }
    const bestEl = this.cache['track-best-lap'] || (this.cache['track-best-lap'] = document.getElementById('track-best-lap'));
    if (bestEl) {
      const text = formatLapTime(snap.bestLapS);
      if (bestEl.textContent !== text) bestEl.textContent = text;
    }
    const deltaEl = this.cache['track-delta'] || (this.cache['track-delta'] = document.getElementById('track-delta'));
    if (deltaEl) {
      const text = formatLapDelta(snap.lapDeltaS);
      if (deltaEl.textContent !== text) deltaEl.textContent = text;
      deltaEl.classList.toggle('faster', Number.isFinite(snap.lapDeltaS) && snap.lapDeltaS < -0.005);
      deltaEl.classList.toggle('slower', Number.isFinite(snap.lapDeltaS) && snap.lapDeltaS > 0.005);
    }
    const ghostKey = Number.isFinite(this.replayGhostProgress) ? this.replayGhostProgress : null;
    if (Math.abs(progress - this.lastTrackProgress) > 0.002 || sector !== this.lastTrackSector
      || ghostKey !== this._lastGhostProgress) {
      this._lastGhostProgress = ghostKey;
      this._buildTrackMap(progress, sector);
    }
  }
  _updateTrackSystems(snap) {
    if (!snap) return;
    const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
    const set = (id, text) => this._setText(id, text);
    const warn = (id, level) => {
      if (!(id in this.cache)) this.cache[id] = document.getElementById(id);
      const el = this.cache[id];
      if (!el) return;
      el.classList.toggle('warn-amber', level === 1);
      el.classList.toggle('warn-red', level >= 2);
    };
    const fmtSector = (v) => (Number.isFinite(v) ? `${v.toFixed(3)}s` : '--:--.---');
    const sectorIdx = Math.max(0, Math.min(2, (snap.trackSector || 1) - 1));
    set('ts-s1', fmtSector(snap.sector1S));
    set('ts-s2', fmtSector(snap.sector2S));
    set('ts-s3', fmtSector(snap.sector3S));
    set('ts-s1-best', fmtSector(snap.bestSector1S));
    set('ts-s2-best', fmtSector(snap.bestSector2S));
    set('ts-s3-best', fmtSector(snap.bestSector3S));
    // --- Sector color coding (purple=PB, green=faster than prev <50ms, yellow=slower) ---
    const sectorColors = snap.sectorColors || [null, null, null];
    for (let i = 0; i < 3; i++) {
      const key = `ts-s${i + 1}`;
      if (!(key in this.cache)) this.cache[key] = document.getElementById(key);
      const el = this.cache[key];
      if (el) {
        el.classList.toggle('is-current', i === sectorIdx);
        // color class
        el.classList.remove('sector-purple', 'sector-green', 'sector-yellow');
        if (sectorColors[i]) el.classList.add(`sector-${sectorColors[i]}`);
      }
    }
    // --- Optimal Lap & Theoretical Delta ---
    if (Number.isFinite(snap.optimalLapS)) set('ts-optimal-lap', fmtSector(snap.optimalLapS));
    if (Number.isFinite(snap.theoreticalDeltaS)) {
      const delta = snap.theoreticalDeltaS;
      const sign = delta > 0 ? '+' : '';
      set('ts-theoretical-delta', `${sign}${delta.toFixed(3)}s`);
      const deltaEl = this.cache['ts-theoretical-delta'] || (this.cache['ts-theoretical-delta'] = document.getElementById('ts-theoretical-delta'));
      if (deltaEl) {
        deltaEl.classList.toggle('faster', delta < -0.005);
        deltaEl.classList.toggle('slower', delta > 0.005);
      }
    }
    set('ts-trap', `${Math.round(num(snap.trapSpeedKmh))} km/h`);
    set('ts-track-temp', `${Math.round(num(snap.trackTempC, 38))} °C`);
    set('ts-air-temp', `${Math.round(num(snap.airTempC, snap.ambientTempC ?? 32))} °C`);
    set('ts-grip', `${Math.round(num(snap.trackGripPct, num(snap.grip, 1) * 100))}%`);
    set('ts-brake-force', `${Math.round(num(snap.brakeForcePct))}%`);
    set('ts-brake-press', `${Math.round(num(snap.brakePressPct))}%`);
    set('ts-brake-bias', `${Math.round(num(snap.brakeBiasPctEff ?? snap.brakeBiasPct, 57))}%`);
    const fadeEl = set('ts-brake-fade', snap.brakeFade ? 'FADE' : 'OK');
    if (fadeEl) fadeEl.classList.toggle('warn-red', Boolean(snap.brakeFade));
    const dfN = num(snap.downforceN);
    set('ts-downforce', `${Math.round(dfN).toLocaleString('en-US')} N · ${Math.round(dfN / 9.81)} kg`);
    set('ts-cd', num(snap.dragCdEff ?? snap.dragCd, 0.3).toFixed(3));
    const isEV = snap.profile?.engineType === 'EV';
    const fuelPct = num(snap.fuelPct, 92);
    const socPct = num(snap.batterySocPct);
    // Update BOTH energy stats every frame (never leave a stale placeholder):
    // ICE shows Fuel %, EV shows SoC %; the inapplicable stat reads '--%'.
    set('ts-fuel-label', isEV ? 'Battery' : 'Fuel');
    const fuelShownPct = isEV ? socPct : fuelPct;
    set('ts-fuel', `${Math.round(fuelShownPct)}%`);
    set('ts-soc', isEV ? `${Math.round(socPct)}%` : '--%');
    warn('ts-fuel', fuelShownPct <= 10 ? 2 : fuelShownPct <= 25 ? 1 : 0);
    warn('ts-soc', isEV && socPct <= 10 ? 2 : isEV && socPct <= 25 ? 1 : 0);
    // --- New wear/warning flags ---
    if (Number.isFinite(snap.wearPct)) set('ts-wear', `${Math.round(snap.wearPct)}%`);
    if (snap.lowFuelWarning) warn('ts-fuel', 2);
    if (snap.tireWearWarning) warn('ts-wear', 2);
    if (snap.brakeFadeWarning) warn('ts-brake-fade', 2);
    set('ts-range', `${Math.round(num(snap.estRangeKm))} km`);
    const odoKm = num(snap.odometerKm, num(snap.distanceM) / 1000);
    set('ts-odometer', `${odoKm.toFixed(1)} km`);
    const transC = num(snap.transTempC);
    const diffC = num(snap.diffTempC);
    set('ts-trans-temp', `${Math.round(transC)} °C`);
    set('ts-diff-temp', `${Math.round(diffC)} °C`);
    warn('ts-trans-temp', transC >= 130 ? 2 : transC >= 110 ? 1 : 0);
    warn('ts-diff-temp', diffC >= 130 ? 2 : diffC >= 110 ? 1 : 0);
    set('ts-gear-ratio', num(snap.gearRatio, 0).toFixed(2));
  }
  setCar(carId, profile) {
    this.engineStarted = false;
    this.startupSweepStartedAt = null;
    document.body.dataset.car = carId;
    if (profile && profile.accentColor) document.body.style.setProperty('--vehicle-accent', profile.accentColor);
    else document.body.style.removeProperty('--vehicle-accent');
    const info = this.carImages[carId] || { src: CAR_IMAGES.supra.src, alt: profile?.name || carId, caption: profile?.name || carId };
    const img = document.getElementById('car-photo');
    if (img && info) { img.classList.remove('img-failed'); delete img.dataset.fallbackDone; img.src = info.src; img.alt = info.alt; }
    const cap = document.getElementById('car-photo-caption');
    if (cap && info) cap.textContent = info.caption;
    const stage = this.els['cockpit-stage'];
    if (stage && this.carImages.stage) stage.style.backgroundImage = `url("${this.carImages.stage}")`;
    this.gLimit = profile?.frictionLimitG || (Number.isFinite(profile?.drsThresholdKmh) ? 3.5 : 2);
    this.gTrail = []; this.gPeak = { accel: 0, brake: 0, left: 0, right: 0 }; this.gPeakCarId = carId;
    this._buildTires(); this._buildGForce();
    this._buildRpmTicks(profile);
    const isEV = profile?.engineType === 'EV';
    const gaugeLabel = document.getElementById('rpm-heading-label');
    if (gaugeLabel) gaugeLabel.textContent = isEV ? 'POWER / REGEN' : 'RPM';
    const gauge = this.els['rpm-gauge'];
    if (gauge) gauge.setAttribute('aria-label', isEV ? 'Đồng hồ công suất xả và thu hồi năng lượng' : 'Đồng hồ vòng tua động cơ');
    const shiftLabel = document.getElementById('shift-heading-label');
    if (shiftLabel) shiftLabel.textContent = isEV ? 'POWER FLOW' : 'SHIFT LIGHTS';
    const shiftHint = document.getElementById('shift-help');
    if (shiftHint) shiftHint.textContent = isEV ? 'Mức công suất xả hoặc tái sinh năng lượng đang hoạt động' : 'Đèn báo chuyển số theo vòng tua máy · EXHAUST nháy khi nổ bô';
    const exhaustLamp = document.getElementById('exhaust-lamp');
    if (exhaustLamp) exhaustLamp.hidden = isEV;
    this._buildAux(carId, profile);
    this._buildTrackMap(0, 1);
    this.cache = {}; // aux/tire/gforce DOM was rebuilt: re-resolve lazily, never cache detached nodes
    this._dynoDynLastAt = -Infinity;
    this.lastLedCount = -1; this.lastSpeed = -1; this.lastTrackProgress = -1; this.lastTrackSector = -1;
  }
  update(snap, now) {
    this.latestSnap = snap;
    const p = snap.profile;
    const isEV = p.engineType === 'EV';
    const gaugeMin = isEV ? -Math.abs(p.regenKW || 0) : 0;
    const gaugeMax = isEV ? p.powerKW || 800 : p.maxRPM;
    const gaugeValue = isEV ? snap.powerKw || 0 : snap.rpm;
    const actualRatio = clamp((gaugeValue - gaugeMin) / Math.max(1, gaugeMax - gaugeMin), 0, 1);
    if (snap.engineStarted && !this.engineStarted) this.startupSweepStartedAt = now;
    if (!snap.engineStarted) this.startupSweepStartedAt = null;
    this.engineStarted = Boolean(snap.engineStarted);
    let ratio = actualRatio;
    if (this.startupSweepStartedAt !== null) {
      const progress = clamp((now - this.startupSweepStartedAt) / 850, 0, 1);
      const sweep = progress < 0.5 ? progress * 2 : (1 - progress) * 2;
      ratio = actualRatio + (1 - actualRatio) * sweep;
      if (progress >= 1) this.startupSweepStartedAt = null;
    }
    const needle = this._needleEl();
    if (needle) needle.setAttribute('transform', `rotate(${-120 + ratio * 240} 100 100)`);
    const rpmArc = this.cache['rpm-arc'] || (this.cache['rpm-arc'] = document.getElementById('rpm-arc'));
    if (rpmArc) rpmArc.style.strokeDashoffset = String(327 * (1 - ratio));
    const rpmEl = this.els['rpm-value'];
    if (rpmEl) rpmEl.textContent = isEV
      ? `${Math.round(gaugeValue)} kW${gaugeValue < -0.5 ? ' · REGEN' : ''}`
      : `${Math.round(snap.rpm)} RPM`;
    const ledRatio = isEV
      ? clamp(gaugeValue < 0 ? Math.abs(gaugeValue) / Math.abs(p.regenKW || 1) : gaugeValue / (p.powerKW || 1), 0, 1)
      : actualRatio;
    const ledCount = Math.floor(ledRatio * LED_TOTAL);
    if (ledCount !== this.lastLedCount || ledCount >= LED_TOTAL) {
      this.lastLedCount = ledCount;
      if (ledCount >= LED_TOTAL) {
        const flash = Math.floor(now / 120) % 2 === 0;
        const flashColor = isEV ? '#22d3ee' : '#3b82f6';
        this.ledEls.forEach((el) => { el.style.background = flash ? flashColor : '#1d4ed8'; el.style.opacity = '1'; el.style.boxShadow = `0 0 12px ${flashColor}`; });
      } else {
        this.ledEls.forEach((el, i) => {
            if (i < ledCount) {
              const color = isEV
                ? (gaugeValue < 0 ? '#3b82f6' : '#22d3ee')
                : p.engineType === 'ICE-NA'
                  ? (i < 4 ? '#22c55e' : i < 8 ? '#facc15' : i < 13 ? '#ef4444' : '#3b82f6')
                  : (i < 8 ? '#22c55e' : i < 12 ? '#facc15' : '#ef4444');
              el.style.background = color; el.style.opacity = '1'; el.style.boxShadow = `0 0 10px ${color}`;
            } else { el.style.background = '#334155'; el.style.opacity = '0.35'; el.style.boxShadow = 'none'; }
        });
      }
    }
    const spd = Math.round(snap.speedKmh);
    if (spd !== this.lastSpeed) {
      this.lastSpeed = spd;
      const sv = this.els['speed-value']; if (sv) sv.textContent = String(spd);
      const roadSpeed = this.cache['road-speed-value'] || (this.cache['road-speed-value'] = document.getElementById('road-speed-value'));
      if (roadSpeed && roadSpeed.textContent !== String(spd)) roadSpeed.textContent = String(spd);
    }
    // Road-sim car reactions: steer the model's front wheel, flare the exhaust
    // flame with throttle, and speed up/slow down the road scroll with the pedals.
    // Neutral (no pedal input) = 1s cruise. Throttle full = 0.35s (fast), brake full = 2.6s (slow crawl).
    const roadScene = this.cache['road-drive-scene'] || (this.cache['road-drive-scene'] = document.getElementById('road-drive-scene'));
    if (roadScene) {
      const gas = clamp(Number.isFinite(snap.throttle) ? snap.throttle : 0, 0, 1);
      const brk = clamp(Number.isFinite(snap.brake) ? snap.brake : (snap.brakePressPct ?? 0) / 100, 0, 1);
      const steerDeg = clamp(Number.isFinite(snap.steerAngle) ? snap.steerAngle : (Number.isFinite(snap.steeringAngle) ? snap.steeringAngle : 0), -28, 28);
      const motion = clamp(1 - gas * 0.65 + brk * 1.6, 0.35, 2.6);
      roadScene.style.setProperty('--road-motion-duration', `${motion.toFixed(2)}s`);
      roadScene.style.setProperty('--exhaust-flame', gas.toFixed(2));
      roadScene.style.setProperty('--wheel-steer', `${steerDeg.toFixed(1)}deg`);
    }
    const gv = this.els['gear-value'];
    const gear = snap.profile.engineType === 'EV' ? 'EV' : String(snap.gear);
    if (gv && gv.textContent !== gear) gv.textContent = gear;
    const linearFill = this.cache['rpm-linear-fill'] || (this.cache['rpm-linear-fill'] = document.getElementById('rpm-linear-fill'));
    if (linearFill) linearFill.style.width = `${Math.round(ratio * 100)}%`;
    const linearMax = this.cache['rpm-linear-max'] || (this.cache['rpm-linear-max'] = document.getElementById('rpm-linear-max'));
    const linearMaxText = isEV ? `${Math.round(gaugeMax)} kW` : String(Math.round(p.maxRPM));
    if (linearMax && linearMax.textContent !== linearMaxText) linearMax.textContent = linearMaxText;
    const linearMin = this.cache['rpm-linear-min'] || (this.cache['rpm-linear-min'] = document.getElementById('rpm-linear-min'));
    const linearMinText = isEV ? `${Math.round(gaugeMin)} kW` : '0';
    if (linearMin && linearMin.textContent !== linearMinText) linearMin.textContent = linearMinText;
    const motecSpeed = this.cache['motec-speed-value'] || (this.cache['motec-speed-value'] = document.getElementById('motec-speed-value'));
    if (motecSpeed && motecSpeed.textContent !== String(spd)) motecSpeed.textContent = String(spd);
    const motecGear = this.cache['motec-gear-value'] || (this.cache['motec-gear-value'] = document.getElementById('motec-gear-value'));
    if (motecGear && motecGear.textContent !== gear) motecGear.textContent = gear;
    this._updateWarnings(snap, now);
    this._updateAux(snap); this._updateTires(snap); this._updateGForce(snap); this._updateTrackMap(snap); this._updateTrackSystems(snap);
    this.drawDyno(snap);
  }
  _updateWarnings(snap, now) {
    const turbo = snap.profile.engineType === 'ICE-TURBO';
    const overboost = turbo && (snap.overboostTime ?? 0) > 3;
    const temp = snap.profile.engineType !== 'EV' && snap.coolantTemp > 105;
    const tire = Math.max(snap.tireTemps?.FL || 0, snap.tireTemps?.FR || 0, snap.tireTemps?.RL || 0, snap.tireTemps?.RR || 0) > 105;
    const atRedline = snap.profile.engineType !== 'EV' && snap.rpm >= snap.profile.maxRPM * 0.985;
    const limiter = snap.profile.engineType !== 'EV' && (Boolean(snap.revLimiterCut) || atRedline);
    const paintLamp = (id, on, colorClass, blink = false) => {
      if (!(id in this.cache)) this.cache[id] = document.getElementById(id);
      const el = this.cache[id];
      if (!el) return;
      el.classList.toggle('on', on);
      el.classList.toggle('blink', on && blink);
      el.classList.toggle('on-red', on && colorClass === 'red');
      el.classList.toggle('on-orange', on && colorClass === 'orange');
      el.classList.toggle('on-yellow', on && colorClass === 'yellow');
      el.setAttribute('aria-pressed', String(on));
    };
    paintLamp('warn-overboost', overboost, 'red', true);
    paintLamp('warn-temp', temp, snap.coolantTemp > 112 ? 'red' : 'orange', snap.coolantTemp > 112);
    paintLamp('warn-tire', tire, 'yellow');
    paintLamp('warn-shift', limiter, 'red', true);
    if (!('rpm-area' in this.cache)) this.cache['rpm-area'] = document.getElementById('rpm-area');
    const gaugeArea = this.cache['rpm-area'];
    if (gaugeArea) gaugeArea.classList.toggle('shift-alert', limiter);
    const limp = this.cache['limp-badge'] || (this.cache['limp-badge'] = document.getElementById('limp-badge'));
    if (limp) limp.classList.toggle('on', Boolean(snap.limpMode));
  }
  _setText(id, text) {
    // Cache misses too (null): a missing id must not re-run getElementById every frame.
    if (!(id in this.cache)) this.cache[id] = document.getElementById(id);
    const el = this.cache[id];
    if (el && el.textContent !== text) el.textContent = text;
    return el;
  }
  _updateAux(snap) {
    const valEl = this.cache['aux-value'] || (this.cache['aux-value'] = document.getElementById('aux-value'));
    const type = this.auxType || auxTypeFor(snap.profile);
    const set = (id, text) => this._setText(id, text);
    if (type === 'power') {
      const kw = snap.powerKw ?? 0;
      const regen = Math.abs(snap.profile.regenKW || 0);
      const power = snap.profile.powerKW || 1;
      this._updateAuxGauge(clamp((kw + regen) / (power + regen), 0, 1));
      if (valEl) valEl.textContent = `${Math.round(kw)} kW`;
      set('aux-soc-value', `${Math.round(snap.batterySocPct ?? snap.batterySoC ?? 100)}% SoC`);
      set('aux-cell-value', `${Math.round(snap.batteryCellTempC ?? snap.coolantTemp ?? 0)}°C`);
      if (Number.isFinite(snap.torqueFrontPct)) set('aux-torque-value', `${Math.round(snap.torqueFrontPct)} / ${Math.round(snap.torqueRearPct ?? 100 - snap.torqueFrontPct)}%`);
      set('aux-regen-value', `L${snap.regenLevel ?? 2}`);
    } else if (type === 'drs') {
      const light = this.cache['drs-light'] || (this.cache['drs-light'] = document.getElementById('drs-light'));
      if (light) { light.textContent = snap.drsOpen ? 'OPEN' : 'CLOSED'; light.classList.toggle('open', snap.drsOpen); }
      const flap = this.cache['drs-flap'] || (this.cache['drs-flap'] = document.getElementById('drs-flap'));
      if (flap) flap.setAttribute('transform', `rotate(${snap.drsAngle - 8} 84 66)`);
      if (valEl) valEl.textContent = `${snap.drsAngle}°`;
      set('aux-drs-state', snap.drsOpen ? 'OPEN' : snap.drsAvailable ? 'READY' : 'CLOSED');
      set('aux-brake-bias-value', `${Math.round(snap.brakeBiasPct ?? snap.profile.brakeBiasPct ?? 56)}% F`);
      const discs = snap.tireDetailed ? Object.values(snap.tireDetailed).map((t) => t?.brakeDiscTempC).filter(Number.isFinite) : [];
      set('aux-brake-disc-value', discs.length ? `${Math.round(Math.max(...discs))}°C` : '--°C');
      set('aux-shift-value', snap.revLimiterCut ? 'SHIFT!' : 'LIVE');
    } else if (type === 'boost') {
      const range = snap.profile.boostMax - snap.profile.boostMin;
      this._updateAuxGauge(clamp((snap.boostBar - snap.profile.boostMin) / range, 0, 1));
      if (valEl) valEl.textContent = `${snap.boostBar.toFixed(2)} bar`;
      set('aux-boost-value', `${snap.boostBar.toFixed(2)} bar`);
      if (Number.isFinite(snap.oilTempC)) set('aux-oil-value', `${Math.round(snap.oilTempC)}°C`);
      if (Number.isFinite(snap.afr)) set('aux-afr-value', snap.afr.toFixed(1));
      if (Number.isFinite(snap.fuelPressureBar)) set('aux-fuel-value', `${snap.fuelPressureBar.toFixed(2)} bar`);
    } else {
      this._updateAuxGauge(clamp(snap.throttle, 0, 1));
      if (valEl) valEl.textContent = `${Math.round(snap.throttle * 100)} %`;
      if (Number.isFinite(snap.oilTempC)) set('aux-oil-value', `${Math.round(snap.oilTempC)}°C`);
      if (Number.isFinite(snap.afr)) set('aux-afr-value', snap.afr.toFixed(1));
    }
  }
  _updateAuxGauge(ratio) {
    const arc = this.cache['aux-gauge-arc'] || (this.cache['aux-gauge-arc'] = document.getElementById('aux-gauge-arc'));
    if (arc) arc.style.strokeDashoffset = String(398 * (1 - ratio));
    const needle = this.cache['aux-needle'] || (this.cache['aux-needle'] = document.getElementById('aux-needle'));
    if (needle) needle.setAttribute('transform', `rotate(${-130 + ratio * 260} 110 110)`);
  }
  _updateTires(snap) {
    const detailed = snap.tireDetailed || {};
    for (const k of ['FL','FR','RL','RR']) {
      const el = this.cache[`tire-${k}`] || (this.cache[`tire-${k}`] = document.getElementById(`tire-${k}`)); if (!el) continue;
      const t = detailed[k];
      const avg = Number.isFinite(t?.avgTempC) ? t.avgTempC : snap.tireTemps?.[k];
      if (Number.isFinite(avg)) {
        const avgEl = el.querySelector('[data-tire-avg]');
        const color = tempColor(avg);
        if (avgEl) {
          const text = `${avg.toFixed(0)}°C`;
          if (avgEl.textContent !== text) avgEl.textContent = text;
          if (avgEl.style.color !== color) avgEl.style.color = color;
        } else if (el.textContent !== `${k}: ${Math.round(avg)}°C`) el.textContent = `${k}: ${Math.round(avg)}°C`;
        if (el.style.background !== color) el.style.background = color;
        if (el.style.borderColor !== color) el.style.borderColor = color;
      }
      if (Array.isArray(t?.zones)) {
        el.querySelectorAll('[data-zone]').forEach((zoneEl) => {
          const idx = ['inner','middle','outer'].indexOf(zoneEl.dataset.zone);
          const value = Number(t.zones[idx]);
          if (!Number.isFinite(value)) return;
          const b = zoneEl.querySelector('b');
          if (b) {
            const text = `${value.toFixed(0)}°C`;
            if (b.textContent !== text) b.textContent = text;
            const color = tempColor(value);
            if (b.style.color !== color) b.style.color = color;
          }
        });
      }
      const coreEl = el.querySelector('[data-tire-core]');
      if (coreEl && Number.isFinite(t?.coreTempC)) {
        const text = `${t.coreTempC.toFixed(0)}°C`;
        if (coreEl.textContent !== text) coreEl.textContent = text;
        coreEl.style.color = tempColor(t.coreTempC);
      }
      const psiEl = el.querySelector('[data-tire-psi]');
      if (psiEl && Number.isFinite(t?.pressurePsi)) {
        const text = t.pressurePsi.toFixed(1);
        if (psiEl.textContent !== text) psiEl.textContent = text;
      }
      const wearEl = el.querySelector('[data-tire-wear]');
      if (wearEl && Number.isFinite(t?.wearPct)) {
        const text = `${Math.round(t.wearPct)}%`;
        if (wearEl.textContent !== text) wearEl.textContent = text;
      }
      const discTemp = Number(t?.brakeDiscTempC);
      if (Number.isFinite(discTemp)) {
        const brakeEl = el.querySelector('[data-brake-temp]');
        if (brakeEl) {
          const text = `${discTemp.toFixed(0)}°C`;
          if (brakeEl.textContent !== text) brakeEl.textContent = text;
          brakeEl.style.color = brakeDiscColor(discTemp);
        }
        const fill = el.querySelector('[data-brake-fill]');
        if (fill) {
          const maxDisc = snap.profile?.brakeDiscMaxTempC || 800;
          fill.style.width = `${clamp((discTemp / maxDisc) * 100, 0, 100)}%`;
          fill.style.background = brakeDiscColor(discTemp);
          fill.style.boxShadow = brakeDiscGlow(discTemp);
        }
        const track = el.querySelector('.brake-disc-track');
        if (track) track.setAttribute('aria-valuenow', String(Math.round(discTemp)));
      }
    }
    const coolant = this.cache['coolant-temp'] || (this.cache['coolant-temp'] = document.getElementById('coolant-temp'));
    if (coolant) {
      coolant.textContent = `COOLANT: ${Math.round(snap.coolantTemp)}°C`;
      coolant.style.background = snap.profile.engineType === 'EV'
        ? lerpColor('#3b82f6', '#22c55e', clamp((snap.coolantTemp - 20) / 35, 0, 1))
        : tempColor(snap.coolantTemp);
    }
  }
  _updateGForce(snap) {
    const dot = this.cache['g-dot'] || (this.cache['g-dot'] = document.getElementById('g-dot')); if (!dot) return;
    const limit = snap.gForceLimit || snap.profile?.frictionLimitG || this.gLimit || 2;
    if (limit !== this.gLimit) { this.gLimit = limit; this._buildGForce(); this.cache = {}; return this._updateGForce(snap); }
    const lat = clamp(snap.gLat, -limit, limit);
    const longitudinal = clamp(snap.gLong, -limit, limit);
    dot.style.left = `${50 + (lat / limit) * 50}%`;
    dot.style.top = `${50 - (longitudinal / limit) * 50}%`;
    const latValue = this.cache['g-lat-value'] || (this.cache['g-lat-value'] = document.getElementById('g-lat-value'));
    const longValue = this.cache['g-long-value'] || (this.cache['g-long-value'] = document.getElementById('g-long-value'));
    if (latValue) latValue.textContent = snap.gLat.toFixed(2);
    if (longValue) longValue.textContent = snap.gLong.toFixed(2);
    this._setText('g-slip-value', `${Math.round((snap.slipRatioPct ?? snap.slipRatio ?? 0) * (snap.slipRatioPct != null ? 1 : 100))}%`);
    const tc = this.cache['tc-light'] || (this.cache['tc-light'] = document.getElementById('tc-light'));
    if (tc) tc.classList.toggle('on', Boolean(snap.tractionControlActive ?? snap.tcActive));
    const abs = this.cache['abs-light'] || (this.cache['abs-light'] = document.getElementById('abs-light'));
    if (abs) abs.classList.toggle('on', Boolean(snap.absActive ?? snap.absLatched));
    if (!this.gPeak) this.gPeak = { accel: 0, brake: 0, left: 0, right: 0 };
    this.gPeak.accel = Math.max(this.gPeak.accel || 0, longitudinal);
    this.gPeak.brake = Math.max(this.gPeak.brake || 0, -longitudinal);
    this.gPeak.left = Math.max(this.gPeak.left || 0, -lat);
    this.gPeak.right = Math.max(this.gPeak.right || 0, lat);
    this._setText('g-peak-accel-value', this.gPeak.accel.toFixed(2));
    this._setText('g-peak-brake-value', this.gPeak.brake.toFixed(2));
    this._setText('g-peak-left-value', this.gPeak.left.toFixed(2));
    this._setText('g-peak-right-value', this.gPeak.right.toFixed(2));
    const toSvg = (la, lo) => `${(50 + (clamp(la, -limit, limit) / limit) * 50).toFixed(1)},${(50 - (clamp(lo, -limit, limit) / limit) * 50).toFixed(1)}`;
    if (!Array.isArray(this.gTrail)) this.gTrail = [];
    this.gTrail.push(toSvg(lat, longitudinal));
    if (this.gTrail.length > 90) this.gTrail.shift();
    if (!('g-trail' in this.cache)) this.cache['g-trail'] = document.getElementById('g-trail');
    const trail = this.cache['g-trail'];
    if (trail) trail.setAttribute('points', this.gTrail.join(' '));
    const peakEls = { accel: [0, this.gPeak.accel], brake: [0, -this.gPeak.brake], left: [-this.gPeak.left, 0], right: [this.gPeak.right, 0] };
    for (const [name, [pla, plo]] of Object.entries(peakEls)) {
      const peakId = `g-peak-${name}`;
      if (!(peakId in this.cache)) this.cache[peakId] = document.getElementById(peakId);
      const el = this.cache[peakId];
      if (!el) continue;
      const coords = toSvg(pla, plo).split(',');
      el.setAttribute('cx', coords[0]); el.setAttribute('cy', coords[1]);
    }
    this._updateCockpitFeel(snap, lat, longitudinal);
  }
  _updateCockpitFeel(snap, lat, longitudinal) {
    // In-car feel: body lean/pitch, vibration with RPM, speed vignette.
    // Throttle to every other frame to halve style writes.
    this._feelFlip = !this._feelFlip;
    if (this._feelFlip) return;
    const b = document.body;
    const rpmRatio = clamp(snap.rpm / snap.profile.maxRPM, 0, 1);
    const vib = document.body.classList.contains('engine-on') ? 0.8 + rpmRatio * 2.2 : rpmRatio * 0.7; // idle tremor ~1px -> redline ~3px, whole screen
    b.style.setProperty('--lean', `${(-lat * 1.0).toFixed(2)}deg`); // max ±2.0deg — with 1200px perspective the stage never overflows
    b.style.setProperty('--pitch', `${(longitudinal * 1.1).toFixed(2)}deg`);
    b.style.setProperty('--tremor', `${vib.toFixed(2)}px`);
    b.style.setProperty('--speedfx', clamp(snap.speedKmh / 300, 0, 1).toFixed(2));
  }
  flashBackfire() {
    const fig = this.cache['car-photo-figure'] || (this.cache['car-photo-figure'] = document.querySelector('.car-photo-figure'));
    if (fig) {
      fig.classList.remove('backfire-flash');
      void fig.offsetWidth; // restart CSS animation
      fig.classList.add('backfire-flash');
    }
    // EXHAUST/BACKFIRE lamp: alternate orange / violet-cyan per pop, then switch off.
    const lamp = document.getElementById('exhaust-lamp');
    if (!lamp) return;
    if (this._lampTimer) clearTimeout(this._lampTimer);
    let beat = 0;
    this._lampTimer = setInterval(() => {
      beat += 1;
      lamp.classList.add('on');
      lamp.classList.toggle('purple', beat % 2 === 0);
      if (beat >= 6) {
        clearInterval(this._lampTimer);
        this._lampTimer = null;
        lamp.classList.remove('on', 'purple');
      }
    }, 110);
  }
}
export default Telemetry;
