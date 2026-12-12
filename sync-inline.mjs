import { readFileSync, writeFileSync } from 'node:fs';
const base = 'C:/Users/trant/pex-ev-cockpit/my-web/JDM cars/';
let idx = readFileSync(base + 'index.html', 'utf8');
const phys = readFileSync(base + 'physics.js', 'utf8').replace(/\r\n/g, '\n');
const telem = readFileSync(base + 'telemetry.js', 'utf8').replace(/\r\n/g, '\n');
const hadCRLF = idx.includes('\r\n');
idx = idx.replace(/\r\n/g, '\n');
const count = (s, n) => s.split(n).length - 1;
function rep(needle, replacement, label) {
  const c = count(idx, needle);
  if (c !== 1) throw new Error(label + ': expected 1 occurrence, found ' + c);
  idx = idx.replace(needle, replacement);
  console.log('OK  ' + label);
}
function sliceBetween(src, startMarker, endMarker, label) {
  const a = src.indexOf(startMarker);
  if (a < 0) throw new Error(label + ': start marker missing');
  const b = src.indexOf(endMarker, a + startMarker.length);
  if (b < 0) throw new Error(label + ': end marker missing');
  return src.slice(a, b);
}
if (count(idx, 'function sectorIndexAt') !== 0) throw new Error('precheck: sectorIndexAt already present');
if (count(idx, 'resetTrackSystems(this);') !== 1) throw new Error('precheck: expected resetTrackSystems(this); x1 (stopEngine), found ' + count(idx, 'resetTrackSystems(this);'));
if (count(idx, 'this.odometerM') !== 0) throw new Error('precheck: odometerM already present');
if (count(idx, '_updateTrackSystems') !== 0) throw new Error('precheck: _updateTrackSystems already present');
if (count(idx, 'this.dragCdEff = Number.isFinite') !== 0) throw new Error('precheck: dragCdEff assignment already present');
console.log('prechecks passed');

// 1) sectorIndexAt + resetTrackSystems after trackSectorAt
const helpers = sliceBetween(phys, 'function sectorIndexAt(progress) {', 'function sectorDeltaAt(progress, elapsedS, bestLapS) {', 'helpers');
rep(
  'function trackSectorAt(progress) {\n  const p = clamp(Number(progress) || 0, 0, 1);\n  return p < TRACK_SECTORS[0].end ? 1 : p < TRACK_SECTORS[1].end ? 2 : 3;\n}',
  'function trackSectorAt(progress) {\n  const p = clamp(Number(progress) || 0, 0, 1);\n  return p < TRACK_SECTORS[0].end ? 1 : p < TRACK_SECTORS[1].end ? 2 : 3;\n}\n' + helpers.trimEnd(),
  'sectorIndexAt/resetTrackSystems');

// 2) Constructor fields
const ctorFields = [
  '    this.sectorTimesS = [null, null, null]; this.bestSectorTimesS = [null, null, null];',
  '    this.sectorIdx = 0; this.sectorStartS = 0;',
  '    this.trapSpeedKmh = 0; this.speedTrapIdx = 0;',
  '    this.odometerM = 0;',
  '    this.brakeForcePct = 0; this.brakePressPct = 0; this.brakeFade = false;',
  '    this.downforceN = 0; this.dragCdEff = p.dragCd ?? 0.3;',
  '    this.fuelPct = 92; this.estRangeKm = 0;',
  "    this.transTempC = p.engineType === 'EV' ? 34 : 68; this.diffTempC = p.engineType === 'EV' ? 34 : 72;",
  '    this.trackTempC = 38; this.trackGripPct = 100;',
].join('\n');
rep(
  '    this.trackDistanceM = 0; this.bestLapS = null; this.currentLapStartDistanceM = 0;\n    this.lapElapsedS = 0; this.currentLapS = null; this.lastLapS = null;\n    this.tuning = this._defaultTuning(p);',
  '    this.trackDistanceM = 0; this.bestLapS = null; this.currentLapStartDistanceM = 0;\n    this.lapElapsedS = 0; this.currentLapS = null; this.lastLapS = null;\n' + ctorFields + '\n    this.tuning = this._defaultTuning(p);',
  'constructor fields');

// 3) switchCar resets
const switchFields = [
  '    resetTrackSystems(this);',
  '    this.odometerM = 0;',
  '    this.brakeForcePct = 0; this.brakePressPct = 0; this.brakeFade = false;',
  '    this.downforceN = 0; this.dragCdEff = p.dragCd ?? (p.dragCdNormal ?? 0.3);',
  '    this.fuelPct = 92; this.estRangeKm = 0;',
  "    this.transTempC = p.engineType === 'EV' ? 34 : 68; this.diffTempC = p.engineType === 'EV' ? 34 : 72;",
  '    this.trackTempC = 38; this.trackGripPct = 100;',
].join('\n');
rep(
  '    this.trackDistanceM = 0; this.currentLapStartDistanceM = 0; this.bestLapS = null;\n    this.lapElapsedS = 0; this.currentLapS = null; this.lastLapS = null;\n    this.tuning = this._defaultTuning(p);',
  '    this.trackDistanceM = 0; this.currentLapStartDistanceM = 0; this.bestLapS = null;\n    this.lapElapsedS = 0; this.currentLapS = null; this.lastLapS = null;\n' + switchFields + '\n    this.tuning = this._defaultTuning(p);',
  'switchCar resets');

// 4) Effective Cd assignment
rep(
  '    Cd += (this.tuning.downforce / 100) * 0.18; // wing drag: grip traded for top speed\n    const dragForce = 0.5 * AIR_DENSITY * Cd * p.frontalArea * this.speedMs * Math.abs(this.speedMs);',
  '    Cd += (this.tuning.downforce / 100) * 0.18; // wing drag: grip traded for top speed\n    this.dragCdEff = Number.isFinite(Cd) ? Cd : 0.3;\n    const dragForce = 0.5 * AIR_DENSITY * Cd * p.frontalArea * this.speedMs * Math.abs(this.speedMs);',
  'dragCdEff assignment');

// 5) Brake/downforce/fuel/thermal + sector/trap/odometer/range timing block (sliced from physics.js)
const stepBlock = sliceBetween(phys,
  '    // --- Brake force / fade, downforce, fuel & drivetrain thermal (track-systems panel) ---',
  '    if (!isEV && boost > WARNING_OVERBOOST_BAR)', 'step block');
rep(
  '    // --- Live track map timing (Suzuka-length loop, distance integrated) ---\n    const trackLen = p.trackLengthM || 5807;\n    this.trackDistanceM += Math.abs(this.speedMs) * dt;\n    this.lapElapsedS += dt;\n    if (this.trackDistanceM - this.currentLapStartDistanceM >= trackLen) {\n      this.lastLapS = this.lapElapsedS;\n      if (this.bestLapS == null || this.lapElapsedS < this.bestLapS) this.bestLapS = this.lapElapsedS;\n      this.currentLapStartDistanceM += trackLen;\n      this.lapElapsedS = 0;\n    }\n    this.currentLapS = this.lapElapsedS;',
  stepBlock.trimEnd(),
  'brake/aero/fuel + sector timing block');

// 6) snapshot() new fields (sliced from physics.js)
const snapFields = sliceBetween(phys, '      sectorTimesS: [...this.sectorTimesS],', '      revLimiterCut:', 'snapshot fields');
rep(
  '      lapDeltaS: sectorDeltaAt(trackProgress, this.currentLapS, bestLapS),\n      distanceM: this.trackDistanceM,',
  '      lapDeltaS: sectorDeltaAt(trackProgress, this.currentLapS, bestLapS),\n' + snapFields.trimEnd(),
  'snapshot fields');

// 7) Telemetry._updateTrackSystems (sliced from telemetry.js) after _updateTrackMap
const telemMethod = sliceBetween(telem, '  _updateTrackSystems(snap) {', '  setCar(carId, profile) {', 'telemetry method');
rep(
  '    if (Math.abs(progress - this.lastTrackProgress) > 0.002 || sector !== this.lastTrackSector) this._buildTrackMap(progress, sector);\n  }\n  setCar(carId, profile) {',
  '    if (Math.abs(progress - this.lastTrackProgress) > 0.002 || sector !== this.lastTrackSector) this._buildTrackMap(progress, sector);\n  }\n' + telemMethod + '  setCar(carId, profile) {',
  'Telemetry._updateTrackSystems');

// 8) update() hook
rep(
  'this._updateAux(snap); this._updateTires(snap); this._updateGForce(snap); this._updateTrackMap(snap);',
  'this._updateAux(snap); this._updateTires(snap); this._updateGForce(snap); this._updateTrackMap(snap); this._updateTrackSystems(snap);',
  'update() hook');

// Restore original line endings and write back
const out = hadCRLF ? idx.replace(/\n/g, '\r\n') : idx;
writeFileSync(base + 'index.html', out, 'utf8');
console.log('WROTE index.html (crlf=' + hadCRLF + ', bytes=' + Buffer.byteLength(out) + ')');

// Extract the inline module script for a node --check syntax pass.
const matches = [...out.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
if (!matches.length) throw new Error('no inline module script found');
const biggest = matches.sort((a, b) => b.length - a.length)[0];
writeFileSync(base + '.inline-module-check.mjs', biggest, 'utf8');
console.log('WROTE .inline-module-check.mjs (bytes=' + Buffer.byteLength(biggest) + ', scripts=' + matches.length + ')');
