// fallback.js — classic script (runs under file:// where ES modules are CORS-blocked).
// Only handles clicks while main.js has not reported ready; no-op once main.js runs.
(function () {
  'use strict';
  if (window.__apexFallbackReady) return;
  window.__apexFallbackReady = true;
  var $ = function (id) { return document.getElementById(id); };
  var mainReady = function () { return window.__apexMainReady === true; };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* noop */ } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* noop */ } }
  };
  var toastTimer = null;
  function toast(msg) {
    var el = $('garage-toast'); if (!el) return;
    el.textContent = msg; el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  var catalog = {};
  try {
    JSON.parse($('vehicle-catalog').textContent || '[]').forEach(function (c) { catalog[c.id] = c; });
  } catch (e) { /* keep empty */ }
  var carId = document.body.dataset.car || 'supra';
  var ignitionOn = false;
  var startupTimer = null;
  function paintIgnition() {
    var btn = $('ignition'); if (!btn) return;
    btn.textContent = ignitionOn ? 'Ignition ON — tắt máy' : 'Ignition OFF — nổ máy';
    btn.setAttribute('aria-pressed', String(ignitionOn));
    btn.classList.toggle('on', ignitionOn);
    document.body.classList.toggle('engine-on', ignitionOn);
  }
  function startupFx() {
    document.body.classList.add('startup-sequence');
    if (startupTimer) clearTimeout(startupTimer);
    startupTimer = setTimeout(function () { document.body.classList.remove('startup-sequence'); }, 1100);
  }
  var fbGear = 1, fbDist = 0, fbFuel = 92, fbSector = 1, fbLapStart = 0, fbLapTimes = { '1': null, '2': null, '3': null };
  var fbLapDist = 0;
  var fbBestLap = null, fbOdoBase = 0;
  function gearForSpeed(p, spd) {
    if (!p || p.engineType === 'EV') return 1;
    var max = p.maxSpeedKmh || 290;
    var g = 1 + Math.floor(Math.max(0, Math.min(1, spd / max)) * ((p.gears ? p.gears.length : 6) - 1));
    return Math.max(1, g);
  }
  function fmtLap(sec) {
    if (!sec || !isFinite(sec)) return '--:--.---';
    var m = Math.floor(sec / 60), s = sec - m * 60;
    return String(m) + ':' + (s < 10 ? '0' : '') + s.toFixed(3);
  }
  function drawFallbackTrack() {
    var cv = $('track-map-canvas'); if (!cv || !cv.getContext) return;
    var c = cv.getContext('2d'); if (!c) return;
    var W = cv.width || 640, H = cv.height || 300;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#0b1220'; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(148,163,184,.25)'; c.lineWidth = 1;
    for (var gx = 0; gx < W; gx += 40) { c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, H); c.stroke(); }
    for (var gy = 0; gy < H; gy += 40) { c.beginPath(); c.moveTo(0, gy); c.lineTo(W, gy); c.stroke(); }
    var pts = [];
    var a = 0.62 * W, b = 0.34 * H, cx = W / 2, cy = H / 2;
    for (var i = 0; i <= 120; i++) {
      var t = (i / 120) * Math.PI * 2;
      var r = 1 + 0.18 * Math.sin(t * 3 + 1.2);
      pts.push([cx + Math.cos(t) * a * r, cy + Math.sin(t) * b * r]);
    }
    c.strokeStyle = '#475569'; c.lineWidth = 14; c.lineJoin = 'round';
    c.beginPath(); pts.forEach(function (q, idx) { if (idx === 0) c.moveTo(q[0], q[1]); else c.lineTo(q[0], q[1]); }); c.stroke();
    c.strokeStyle = '#94a3b8'; c.lineWidth = 3;
    c.beginPath(); pts.forEach(function (q, idx) { if (idx === 0) c.moveTo(q[0], q[1]); else c.lineTo(q[0], q[1]); }); c.stroke();
    c.strokeStyle = '#22d3ee'; c.lineWidth = 2; c.setLineDash([8, 7]);
    c.beginPath(); pts.forEach(function (q, idx) { if (idx === 0) c.moveTo(q[0], q[1]); else c.lineTo(q[0], q[1]); }); c.stroke();
    c.setLineDash([]);
    [0, 0.33, 0.66].forEach(function (fr) {
      var idx = Math.floor(fr * 120);
      c.fillStyle = '#facc15'; c.beginPath(); c.arc(pts[idx][0], pts[idx][1], 5, 0, Math.PI * 2); c.fill();
    });
    var lapLen = (catalog[carId] && catalog[carId].profile && catalog[carId].profile.trackLengthM) || 5807;
    var frac = lapLen > 0 ? ((fbDist % lapLen) / lapLen) : 0;
    var carPt = pts[Math.floor(frac * 120)];
    var trail = c.createRadialGradient(carPt[0], carPt[1], 2, carPt[0], carPt[1], 26);
    trail.addColorStop(0, 'rgba(34,211,238,.9)'); trail.addColorStop(1, 'rgba(34,211,238,0)');
    c.fillStyle = trail; c.beginPath(); c.arc(carPt[0], carPt[1], 26, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(carPt[0], carPt[1], 7, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#22d3ee'; c.font = 'bold 12px sans-serif';
    c.fillText('S' + fbSector, 14, 22);
  }
  function paintFallbackSystems(now) {
    var lapLen = (catalog[carId] && catalog[carId].profile && catalog[carId].profile.trackLengthM) || 5807;
    var frac = lapLen > 0 ? ((fbDist % lapLen) / lapLen) : 0;
    fbSector = frac < 0.33 ? 1 : frac < 0.66 ? 2 : 3;
    var set = function (id, txt) { var el = $(id); if (el) el.textContent = txt; };
    set('track-sector-label', 'Sector ' + fbSector + ' / 3');
    if (!fbLapStart && ignitionOn) fbLapStart = now;
    var cur = fbLapStart ? (now - fbLapStart) / 1000 : 0;
    set('track-current-lap', cur > 0 ? fmtLap(cur) : '--:--.---');
    var s1 = fbLapTimes['1'], s2 = fbLapTimes['2'], s3 = fbLapTimes['3'];
    set('ts-s1', fmtLap(s1)); set('ts-s2', fmtLap(s2)); set('ts-s3', fmtLap(s3));
    if (s1 != null) set('ts-s1-best', fmtLap(s1));
    if (s2 != null) set('ts-s2-best', fmtLap(s2));
    if (s3 != null) set('ts-s3-best', fmtLap(s3));
    var total = (s1 != null && s2 != null && s3 != null) ? s1 + s2 + s3 : null;
    set('track-best-lap', fmtLap(fbBestLap));
    set('ts-optimal-lap', fmtLap(total));
    set('ts-trap', Math.round(fbSpeed) + ' km/h');
    set('ts-odometer', (fbOdoBase + fbDist / 1000).toFixed(1) + ' km');
    set('ts-fuel', Math.max(0, Math.round(fbFuel)) + '%');
    set('ts-trans-temp', Math.round(62 + (fbSpeed / 250) * 55) + ' °C');
    set('ts-diff-temp', Math.round(55 + (fbSpeed / 250) * 45) + ' °C');
    drawFallbackTrack();
  }
  var fbPrevSpeedKmh = 0, fbAccelMs2 = 0, fbBoostBar = -0.8;
  var fbGLat = 0, fbGLong = 0, fbGLimit = 2, fbGTrail = [];
  var fbGPeak = { accel: 0, brake: 0, left: 0, right: 0 };
  function fbGToSvg(la, lo, limit) {
    var x = 50 + (clampFb(la, -limit, limit) / limit) * 50;
    var y = 50 - (clampFb(lo, -limit, limit) / limit) * 50;
    return x.toFixed(1) + ',' + y.toFixed(1);
  }
  // Mirror telemetry.js _buildGForce(): trail svg + peak dots + SLIP/TC/ABS/PEAK readout (idempotent).
  function fbBuildGForce(limit) {
    var box = $('gforce-meter'); if (!box || $('g-trail')) return;
    var readout = $('g-readout');
    var extra = '<span><span class="tech-term">SLIP</span> <b id="g-slip-value">0%</b></span>'
      + '<span class="g-electronic"><b id="tc-light" class="mini-lamp">TC</b><b id="abs-light" class="mini-lamp">ABS</b></span>'
      + '<span class="g-peaks-text">PEAK TANG <b id="g-peak-accel-value">0.00</b> · PHANH <b id="g-peak-brake-value">0.00</b> · TRAI <b id="g-peak-left-value">0.00</b> · PHAI <b id="g-peak-right-value">0.00</b></span>';
    box.innerHTML = '<div class="g-cross"></div>'
      + '<span class="g-ring" style="inset:37.5%"></span><span class="g-ring" style="inset:25%"></span><span class="g-ring" style="inset:12.5%"></span>'
      + '<svg class="g-trail-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline id="g-trail" points=""></polyline>'
      + '<g id="g-peaks"><circle id="g-peak-accel" class="g-peak" r="2.2"></circle><circle id="g-peak-brake" class="g-peak" r="2.2"></circle><circle id="g-peak-left" class="g-peak" r="2.2"></circle><circle id="g-peak-right" class="g-peak" r="2.2"></circle></g></svg>'
      + '<div class="g-dot" id="g-dot"></div><span class="g-axis g-axis-x">LAT</span><span class="g-axis g-axis-y">LONG</span>';
    if (!readout) {
      readout = document.createElement('div');
      readout.id = 'g-readout'; readout.className = 'g-readout';
      readout.innerHTML = '<span>LAT <b id="g-lat-value">0.00</b> g</span><span>LONG <b id="g-long-value">0.00</b> g</span>' + extra + '<small class="g-source">Du lieu mo phong thoi gian thuc</small>';
      box.parentElement.appendChild(readout);
    } else if (!$('g-slip-value')) {
      var src = readout.querySelector('.g-source');
      readout.insertAdjacentHTML('beforeend', extra);
      if (src) readout.appendChild(src);
    }
    fbGTrail = [];
  }
  function resetFallbackGForce() {
    fbGLat = 0; fbGLong = 0; fbGTrail = [];
    var trail = $('g-trail'); if (trail) trail.setAttribute('points', '');
    ['g-peak-accel', 'g-peak-brake', 'g-peak-left', 'g-peak-right'].forEach(function (id) {
      var el = $(id); if (el) { el.setAttribute('cx', '50'); el.setAttribute('cy', '50'); }
    });
    var dot = $('g-dot'); if (dot) { dot.style.left = '50%'; dot.style.top = '50%'; }
    fbSetDyno('g-lat-value', '0.00'); fbSetDyno('g-long-value', '0.00');
  }
  // Mirror physics.js G computation (gLat/gLong smoothing) + telemetry.js _updateGForce paint.
  function paintFallbackGForce(p, steer, thr, brk, dt) {
    if (!p || !ignitionOn) return;
    var limit = p.frictionLimitG || (p.drsThresholdKmh != null ? 3.5 : 2);
    if (limit !== fbGLimit) {
      fbGLimit = limit;
      var box = $('gforce-meter'); if (box) box.innerHTML = '<div class="g-cross"></div><div class="g-dot" id="g-dot"></div><span class="g-axis g-axis-x">LAT</span><span class="g-axis g-axis-y">LONG</span>';
      fbGPeak = { accel: 0, brake: 0, left: 0, right: 0 };
    }
    fbBuildGForce(limit);
    var G = 9.81, speedMs = fbSpeed / 3.6;
    // Steer angle (deg) tapers with speed like physics.js: full lock low speed, ~1 deg at top speed.
    var steerDeg = steer * (Math.abs(speedMs) > 3 ? Math.max(1, 28 - Math.abs(speedMs) * 0.45) : 0);
    var latRaw = (Math.abs(speedMs) > 3 ? steerDeg * Math.PI / 180 * (speedMs * speedMs) / 12 / G : 0);
    if (p.grip) latRaw *= p.grip;
    var gLongRaw = -fbAccelMs2 / G;
    var smooth = 1 - Math.exp(-dt * 10);
    fbGLat += (clampFb(latRaw, -3, 3) - fbGLat) * smooth;
    fbGLong += (gLongRaw - fbGLong) * smooth;
    if (!isFinite(fbGLat)) fbGLat = 0;
    if (!isFinite(fbGLong)) fbGLong = 0;
    var lat = clampFb(fbGLat, -limit, limit);
    var lon = clampFb(fbGLong, -limit, limit);
    var dot = $('g-dot'); if (!dot) return;
    dot.style.left = (50 + (lat / limit) * 50) + '%';
    dot.style.top = (50 - (lon / limit) * 50) + '%';
    fbSetDyno('g-lat-value', fbGLat.toFixed(2));
    fbSetDyno('g-long-value', fbGLong.toFixed(2));
    fbGPeak.accel = Math.max(fbGPeak.accel, lon);
    fbGPeak.brake = Math.max(fbGPeak.brake, -lon);
    fbGPeak.left = Math.max(fbGPeak.left, -lat);
    fbGPeak.right = Math.max(fbGPeak.right, lat);
    fbSetDyno('g-peak-accel-value', fbGPeak.accel.toFixed(2));
    fbSetDyno('g-peak-brake-value', fbGPeak.brake.toFixed(2));
    fbSetDyno('g-peak-left-value', fbGPeak.left.toFixed(2));
    fbSetDyno('g-peak-right-value', fbGPeak.right.toFixed(2));
    fbGTrail.push(fbGToSvg(lat, lon, limit));
    if (fbGTrail.length > 90) fbGTrail.shift();
    var trail = $('g-trail'); if (trail) trail.setAttribute('points', fbGTrail.join(' '));
    var peakPos = { 'g-peak-accel': [0, fbGPeak.accel], 'g-peak-brake': [0, -fbGPeak.brake], 'g-peak-left': [-fbGPeak.left, 0], 'g-peak-right': [fbGPeak.right, 0] };
    Object.keys(peakPos).forEach(function (id) {
      var el = $(id); if (!el) return;
      var c = fbGToSvg(peakPos[id][0], peakPos[id][1], limit).split(',');
      el.setAttribute('cx', c[0]); el.setAttribute('cy', c[1]);
    });
    var slipPct = Math.round(clampFb(brk * 70 + thr * 45, 0, 100));
    fbSetDyno('g-slip-value', slipPct + '%');
    var tc = $('tc-light'); if (tc) tc.classList.toggle('on', slipPct > 52 && thr > 0.1);
    var abs = $('abs-light'); if (abs) abs.classList.toggle('on', brk > 0.12 && Math.abs(fbGLong) > 0.5);
  }
  function fbTorqueAt(p, rpm) {
    var curve = p.torqueCurve || [];
    if (curve.length < 2) return 0;
    if (rpm <= curve[0][0]) return curve[0][1];
    for (var i = 1; i < curve.length; i++) {
      if (rpm <= curve[i][0]) {
        var x0 = curve[i - 1][0], y0 = curve[i - 1][1], x1 = curve[i][0], y1 = curve[i][1];
        return y0 + ((rpm - x0) / Math.max(1, x1 - x0)) * (y1 - y0);
      }
    }
    return curve[curve.length - 1][1];
  }
  function fbSetDyno(id, txt) { var el = $(id); if (el && el.textContent !== txt) el.textContent = txt; }
  function resetFallbackDyno() {
    fbSetDyno('dyno-whp-value', '0 WHP');
    fbSetDyno('dyno-tractive-value', '0 N');
    fbSetDyno('dyno-accel-value', '0.00 m/s²');
    fbSetDyno('dyno-aero-value', '0 N');
    fbSetDyno('dyno-rolling-value', '0 N');
    fbSetDyno('dyno-ptw-value', '0 HP/t');
    fbSetDyno('dyno-hp-value', '0 HP');
    fbSetDyno('dyno-torque-value', '0 Nm');
  }
  // Mirror telemetry.js dynoDynamicsFor() with fallback state (fbRpm/fbSpeed/fbGear).
  function paintFallbackDyno(p, thr, dt) {
    if (!p || !ignitionOn) return;
    var isEV = p.engineType === 'EV';
    var mass = (p.mass > 0 ? p.mass : 1000);
    var speedMs = fbSpeed / 3.6;
    var inst = dt > 0 ? ((fbSpeed - fbPrevSpeedKmh) / 3.6) / dt : 0;
    fbPrevSpeedKmh = fbSpeed;
    fbAccelMs2 += (inst - fbAccelMs2) * Math.min(1, dt * 8);
    if (!isFinite(fbAccelMs2)) fbAccelMs2 = 0;
    fbAccelMs2 = clampFb(fbAccelMs2, -14, 14);
    if (!isEV && p.engineType === 'ICE-TURBO') {
      var sr = clamp01fb((fbRpm - 3500) / 700);
      var spool = sr * sr * (3 - 2 * sr);
      var bMin = (p.boostMin != null ? p.boostMin : -0.8), bMax = (p.boostMax != null ? p.boostMax : 0.8);
      var bTarget = thr > 0.05 ? bMin + (bMax - bMin) * spool * thr : bMin;
      fbBoostBar += (bTarget - fbBoostBar) * (1 - Math.exp(-dt / 0.85));
      fbBoostBar = clampFb(fbBoostBar, bMin, 2.2);
    } else fbBoostBar = (p.boostMin != null ? p.boostMin : 0);
    var boostFactor = p.engineType === 'ICE-TURBO' ? 1 + Math.max(0, fbBoostBar) * 0.45 : 1;
    var effTorque = fbTorqueAt(p, fbRpm) * boostFactor;
    var powerKw = isEV ? thr * (p.powerKW || 800) : (effTorque * fbRpm) / 9549;
    powerKw = Math.max(0, powerKw || 0);
    var wheelKw = powerKw * (isEV ? 0.95 : 0.86);
    var tractiveN = 0;
    if (isEV) {
      var v = Math.max(Math.abs(speedMs), 1);
      var force = (thr * (p.powerKW || 800) * 1000) / v;
      var fdEv = p.finalDrive || 7.2, g0 = (p.gears && p.gears[0]) || 1;
      force = Math.min(force, (effTorque * g0 * fdEv / 0.32) * thr);
      tractiveN = thr < 0.05 ? 0 : force;
    } else {
      var gratio = (((p.gears && p.gears[fbGear - 1]) || (p.gears && p.gears[0]) || 1) * (p.finalDrive || 3));
      tractiveN = (effTorque * gratio / 0.33) * thr;
    }
    var cd = p.dragCd != null ? p.dragCd : 0.3;
    if (p.engineType === 'ICE-NA' && p.drsThresholdKmh != null) cd = (fbSpeed >= p.drsThresholdKmh && thr > 0.1) ? (p.dragCdDRS != null ? p.dragCdDRS : cd) : (p.dragCdNormal != null ? p.dragCdNormal : cd);
    var dragN = Math.abs(0.5 * 1.225 * cd * (p.frontalArea || 2) * speedMs * Math.abs(speedMs));
    var dfBase = p.engineType === 'ICE-NA' ? ((fbSpeed >= (p.drsThresholdKmh || 200) && thr > 0.1) ? 620 : 1450) : isEV ? 380 : 140;
    var downforceN = Math.min(20000, dfBase * Math.pow(Math.min(12, Math.pow(fbSpeed / 100, 2)), 1));
    var rollingN = Math.abs((p.rollingRes || 0.015) * mass * 9.81 * Math.tanh(speedMs * 2));
    var fmtN = function (x) { return Math.round(Math.abs(x)).toLocaleString('en-US') + ' N'; };
    var accelMs2 = Math.abs(fbAccelMs2) < 0.005 ? 0 : fbAccelMs2;
    var aeroTxt = fmtN(dragN) + ' · ' + fmtN(downforceN) + ' DF';
    if (p.engineType === 'ICE-NA' && p.drsThresholdKmh != null) aeroTxt += (fbSpeed >= p.drsThresholdKmh && thr > 0.1) ? ' · DRS ON' : ' · DRS OFF';
    else aeroTxt += ' · +0%';
    fbSetDyno('dyno-whp-value', Math.round(wheelKw * 1.34102209).toLocaleString('en-US') + ' WHP');
    fbSetDyno('dyno-tractive-value', fmtN(tractiveN));
    fbSetDyno('dyno-accel-value', (accelMs2 > 0 ? '+' : '') + accelMs2.toFixed(2) + ' m/s²');
    fbSetDyno('dyno-aero-value', aeroTxt);
    fbSetDyno('dyno-rolling-value', fmtN(rollingN));
    fbSetDyno('dyno-ptw-value', Math.round((wheelKw * 1.34102209) / (mass / 1000)) + ' HP/t');
    fbSetDyno('dyno-hp-value', Math.round(powerKw * 1.34102209).toLocaleString('en-US') + ' HP');
    fbSetDyno('dyno-torque-value', Math.round(effTorque).toLocaleString('en-US') + ' Nm');
  }

  var AUDIO_FILES = {
    supra: 'Toyata Supra MK4.mp3', ev: 'APEX EV-GT1.mp3', f1: 'Formula V10.mp3',
    s15: 'Silvia S15.mp3', ae86: 'AE86 Trueno.mp3', nsx: 'Honda NSX.mp3',
    r34: 'Skyline GT-R R34.mp3', rx7: 'RX-7 FD3S.mp3'
  };
  var sampleAudio = null;
  var fbLoopOn = false;
  var fbRpm = 0, fbSpeed = 0, fbLast = 0;
  var fbDriveMode = 'demo';
  var fbAnalog = { throttle: 0, brake: 0, steer: 0 };
  var fbKeys = { throttle: 0, brake: 0, steer: 0 };
  var fbHeldCodes = {};
  function startFallbackAudio() {
    if (mainReady()) return;
    if (!sampleAudio) {
      sampleAudio = new Audio();
      sampleAudio.loop = true;
      sampleAudio.preload = 'auto';
      document.body.appendChild(sampleAudio);
    }
    var file = AUDIO_FILES[carId] || AUDIO_FILES.supra;
    var src = encodeURI('assets/audio/' + file);
    if (sampleAudio.getAttribute('src') !== src) sampleAudio.src = src;
    sampleAudio.muted = document.body.classList.contains('fallback-muted');
    sampleAudio.play().catch(function () { /* autoplay may need another click */ });
    if (!fbLoopOn) { fbLoopOn = true; fbLast = performance.now(); requestAnimationFrame(fbTick); }
  }
  function stopFallbackAudio() {
    document.body.style.removeProperty('--tremor'); // stop whole-screen shake on ignition-off
    var roadScene = $('road-drive-scene');
    if (roadScene) { roadScene.style.removeProperty('--exhaust-flame'); roadScene.style.removeProperty('--wheel-steer'); roadScene.style.removeProperty('--road-motion-duration'); }
    clearFbInputs();
    if (sampleAudio) { sampleAudio.pause(); }
    fbRpm = 0; fbSpeed = 0; fbGear = 1; fbDist = 0; fbFuel = 92; fbSector = 1; fbLapStart = 0; fbLapDist = 0; fbLapTimes = { '1': null, '2': null, '3': null };
    fbPrevSpeedKmh = 0; fbAccelMs2 = 0; fbBoostBar = -0.8; fbPerfActive = null; resetFallbackDyno(); resetFallbackGForce();
    var rv = $('rpm-value'); if (rv) rv.textContent = '0 RPM';
    var sv = $('speed-value'); if (sv) sv.textContent = '0';
    var rsv = $('road-speed-value'); if (rsv) rsv.textContent = '0';
  }
  function fbTick(now) {
    if (!fbLoopOn || mainReady() || !ignitionOn) { fbLoopOn = false; if (!mainReady() && fbReplay.playing) fbStartReplayLoop(); return; }
    var dt = Math.min(0.05, (now - fbLast) / 1000); fbLast = now;
    var p = (catalog[carId] && catalog[carId].profile) || {};
    var idle = p.idleTarget || 850, maxRpm = p.maxRPM || 7500;
    var man = { throttle: Math.max(fbKeys.throttle, fbAnalog.throttle), brake: Math.max(fbKeys.brake, fbAnalog.brake), steer: fbAnalog.steer !== 0 ? fbAnalog.steer : fbKeys.steer };
    var manActive = man.throttle > 0.001 || man.brake > 0.001 || Math.abs(man.steer) > 0.001;
    if (manActive && fbDriveMode === 'demo') { setDriveMode('at'); toast('🎮 Đã chuyển sang lái tay (AT) — bạn đang điều khiển.'); }
    var thr, brk;
    if (manActive || fbDriveMode !== 'demo') { thr = man.throttle; brk = man.brake; }
    else {
      var phase = (now / 1000) % 18;
      thr = phase < 2 ? 0.38 : phase < 7 ? 1 : phase < 9 ? 0 : phase < 13 ? 0.78 : phase < 14.5 ? 0.2 : 0.82;
      brk = phase >= 7 && phase < 9 ? 0.9 : phase >= 13 && phase < 14.5 ? 0.45 : 0;
    }
    // Road-sim car reactions (file://): front wheel steers with the wheel, exhaust
    // flame flares with throttle, road/wheel scroll speeds up on gas and crawls on brake.
    // Neutral = 1s cruise; full throttle = 0.35s; full brake = 2.6s.
    var roadScene = $('road-drive-scene');
    if (roadScene) {
      var gasFb = Math.max(0, Math.min(1, thr || 0)), brkFb = Math.max(0, Math.min(1, brk || 0));
      var motionFb = Math.max(0.35, Math.min(2.6, 1 - gasFb * 0.65 + brkFb * 1.6));
      roadScene.style.setProperty('--road-motion-duration', motionFb.toFixed(2) + 's');
      roadScene.style.setProperty('--exhaust-flame', gasFb.toFixed(2));
      roadScene.style.setProperty('--wheel-steer', (Math.max(-1, Math.min(1, man.steer || 0)) * 28).toFixed(1) + 'deg');
    }
    var targetRpm = idle + thr * (maxRpm - idle) * 0.92;
    fbRpm += (targetRpm - fbRpm) * Math.min(1, dt * (thr > 0.5 ? 2.2 : 3.5));
    var ratio = Math.max(0, Math.min(1, fbRpm / maxRpm));
    document.body.style.setProperty('--tremor', (0.8 + ratio * 2.2).toFixed(2) + 'px'); // whole-screen shake on ignition: idle ~1px -> redline ~3px
    var targetSpeed = p.engineType === 'EV' ? Math.pow(ratio, 1.4) * 220 : thr * (p.maxSpeedKmh || 290) * 0.72;
    targetSpeed *= (1 - brk * 0.85);
    fbSpeed += (targetSpeed - fbSpeed) * Math.min(1, dt * (targetSpeed > fbSpeed ? 0.55 : (brk > 0 ? 2.2 : 1.1)));
    var rv = $('rpm-value'); if (rv) rv.textContent = Math.round(fbRpm).toLocaleString('vi-VN') + ' RPM';
    var sv = $('speed-value'); if (sv) sv.textContent = String(Math.round(fbSpeed));
    var rsv = $('road-speed-value'); if (rsv) rsv.textContent = String(Math.round(fbSpeed));
    var lapLen = p.trackLengthM || 5807;
    fbDist += (fbSpeed * 1000 / 3600) * dt;
    if (lapLen > 0 && fbDist >= fbLapDist + lapLen) {
      var lapTime = (now - fbLapStart) / 1000;
      if (fbLapStart && lapTime > 5 && (!fbBestLap || lapTime < fbBestLap)) fbBestLap = lapTime;
      fbLapDist += lapLen; fbLapStart = now;
      fbLapTimes = { '1': null, '2': null, '3': null };
    } else {
      var fracNow = lapLen > 0 ? ((fbDist - fbLapDist) / lapLen) : 0;
      var sectorNow = fracNow < 0.33 ? 1 : fracNow < 0.66 ? 2 : 3;
      var sectorKey = String(sectorNow);
      if (sectorNow !== fbSector && fbLapStart) fbLapTimes[sectorKey] = (now - fbLapStart) / 1000;
    }
    fbFuel = Math.max(0, fbFuel - dt * (0.02 + thr * 0.1));
    fbGear = (fbDriveMode === 'mt' && carId !== 'ev') ? fbGear : gearForSpeed(p, fbSpeed);
    paintFbMeters(thr, brk);
    if (fbDriveMode !== 'demo') paintFbWheel(man.steer);
    var gv = $('gear-value'); if (gv) gv.textContent = String(fbGear);
    var mgv = $('motec-gear-value'); if (mgv) mgv.textContent = String(fbGear);
    var msv = $('motec-speed-value'); if (msv) msv.textContent = String(Math.round(fbSpeed));
    var gr = $('ts-gear-ratio');
    if (gr && p.gears && p.gears[fbGear - 1] != null) gr.textContent = Number(p.gears[fbGear - 1]).toFixed(2);
    paintFallbackSystems(now);
    paintFallbackDyno(p, thr, dt);
    paintFallbackGForce(p, man.steer, thr, brk, dt);
    fbPerfUpdate(now, thr, brk);
    fbLiveHist.push({ t: now, speed: fbSpeed, rpm: Math.round(fbRpm), gear: p.engineType === 'EV' ? 'EV' : fbGear, boostBar: p.engineType === 'ICE-TURBO' ? fbBoostBar : null, powerKw: p.engineType === 'EV' ? thr * (p.powerKW || 800) : null, throttle: thr, brake: brk });
    if (fbLiveHist.length > 900) fbLiveHist.splice(0, fbLiveHist.length - 900);
    fbPushRec(now, thr, brk);
    if (fbRec) fbPaintRecorderUI();
    fbDrawChart();
    fbTickReplay(now);
    if (sampleAudio) sampleAudio.playbackRate = Math.min(1.85, Math.max(0.65, 0.65 + ratio * 1.2));
    requestAnimationFrame(fbTick);
  }
  var TIRE_LABELS = { street: 'Street Tires', 'semi-slick': 'Semi-Slick Racing' };
  function paintTuning() {
    var car = catalog[carId]; if (!car) return;
    var p = car.profile || {};
    var saved = null;
    try { saved = JSON.parse(store.get('apex-tuning-' + carId) || 'null'); } catch (e) { saved = null; }
    var t = saved || { boostBar: 0.8, finalDrive: p.finalDrive || 3.13, downforce: 0, tireType: 'street' };
    var setVal = function (id, outId, v, fmt) {
      var el = $(id), out = $(outId);
      if (el) el.value = String(v);
      if (out) out.textContent = fmt(v);
    };
    setVal('tuning-boost', 'tuning-boost-val', t.boostBar, function (v) { return Number(v).toFixed(1) + ' Bar'; });
    setVal('tuning-finaldrive', 'tuning-finaldrive-val', t.finalDrive, function (v) { return Number(v).toFixed(2); });
    setVal('tuning-downforce', 'tuning-downforce-val', t.downforce, function (v) { return Math.round(v) + '%'; });
    var nameEl = $('tuning-car-name'); if (nameEl) nameEl.textContent = car.name;
    var boostRow = $('tuning-boost-row'); if (boostRow) boostRow.hidden = p.engineType !== 'ICE-TURBO';
    var tireVal = $('tuning-tire-val');
    if (tireVal) tireVal.textContent = TIRE_LABELS[t.tireType] || 'Street Tires';
    document.querySelectorAll('.tuning-tire-btn[data-tire-type]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.tireType === t.tireType));
    });
    var fdMode = $('tuning-finaldrive-mode');
    if (fdMode) fdMode.textContent = Number(t.finalDrive) === Number(p.finalDrive) ? 'Stock' : (Number(t.finalDrive) < Number(p.finalDrive) ? 'Long Gear' : 'Short Gear');
  }
  function selectCar(id) {
    var car = catalog[id]; if (!car) return;
    carId = id;
    if (ignitionOn) startFallbackAudio();
    var p = car.profile || {};
    document.body.dataset.car = id;
    if (p.accentColor) document.body.style.setProperty('--vehicle-accent', p.accentColor);
    else document.body.style.removeProperty('--vehicle-accent'); // fallback to CSS body[data-car] default paint, mirrors telemetry.js setCar
    document.querySelectorAll('#car-selector button[data-car]').forEach(function (b) {
      b.classList.toggle('active', b.dataset.car === id);
    });
    document.querySelectorAll('.garage-car-card[data-garage-car]').forEach(function (card) {
      var active = card.dataset.garageCar === id;
      card.classList.toggle('is-active', active);
      card.setAttribute('aria-pressed', String(active));
      var badge = card.querySelector('.garage-active-label');
      if (badge) badge.hidden = !active;
    });
    var nameEl = $('cockpit-car-name'); if (nameEl) nameEl.textContent = car.name;
    var specEl = $('cockpit-car-spec');
    if (specEl) {
      var parts = [];
      if (p.horsepower) parts.push(p.horsepower + ' HP');
      if (p.maxRPM) parts.push('Redline ' + Math.round(p.maxRPM).toLocaleString('vi-VN') + ' RPM');
      if (p.engineType === 'ICE-TURBO') parts.push('Boost tối đa ' + (p.boostMax || 0).toFixed(1).replace('.', ',') + ' bar');
      else if (p.engineType === 'ICE-NA') parts.push('Boost 0 bar (NA)');
      specEl.textContent = parts.join(' · ');
    }
    var title = $('cockpit-car-title');
    if (title) title.setAttribute('aria-label', 'Xe dang lai: ' + car.name);
    var img = $('car-photo');
    if (img && car.image) { img.src = car.image; img.alt = car.alt || car.name; img.dataset.fallback = car.image; }
    var cap = $('car-photo-caption'); if (cap) cap.textContent = car.caption || car.name;
    var perf = $('performance-car-name'); if (perf) perf.textContent = car.name;
    fbGear = 1;
    if (id === 'ev') setDriveMode('at'); else paintGearButtons();
    paintTuning();
    refreshFbSampleRun(); fbPaintReplayCursor(); fbPaintRecorderUI(); fbDrawChart(); fbPaintPerf();
    toast('Đã nạp cấu hình: ' + car.name);
  }
  function clamp01fb(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function clampFb(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function paintFbWheel(steer) {
    var wheel = $('steering-wheel'); if (!wheel) return;
    var deg = Math.round((steer || 0) * 540);
    wheel.style.transform = 'rotate(' + deg + 'deg)';
    wheel.setAttribute('aria-valuenow', String(deg));
    var sv = $('steer-val'); if (sv) sv.textContent = deg + '°';
  }
  function paintFbPedal(trackId, valId, value) {
    var track = $(trackId); var val = $(valId);
    if (val) val.textContent = Math.round(value * 100) + '%';
    if (!track) return;
    track.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    var fill = track.querySelector('.pedal-fill');
    var pad = track.querySelector('.pedal-pad');
    if (fill) fill.style.height = (value * 100) + '%';
    if (pad) {
      var h = track.clientHeight || 50;
      pad.style.bottom = (value * Math.max(0, h - 34)) + 'px';
    }
  }
  function paintFbMeters(thr, brk) {
    [['throttle', thr], ['brake', brk]].forEach(function (pair) {
      var pct = Math.round((pair[1] || 0) * 100);
      var fill = $(pair[0] + '-meter-fill');
      var out = $(pair[0] + '-meter-value');
      if (fill) { fill.style.width = pct + '%'; if (fill.parentElement) fill.parentElement.setAttribute('aria-valuenow', String(pct)); }
      if (out) out.textContent = pct + '%';
    });
    paintFbPedal('pedal-throttle', 'throttle-val', Math.max(fbKeys.throttle, fbAnalog.throttle, thr || 0));
    paintFbPedal('pedal-brake', 'brake-val', Math.max(fbKeys.brake, fbAnalog.brake, brk || 0));
  }
  function clearFbInputs() {
    fbAnalog.throttle = 0; fbAnalog.brake = 0; fbAnalog.steer = 0;
    fbKeys.throttle = 0; fbKeys.brake = 0; fbKeys.steer = 0; fbHeldCodes = {};
    paintFbWheel(0);
    paintFbPedal('pedal-throttle', 'throttle-val', 0);
    paintFbPedal('pedal-brake', 'brake-val', 0);
    paintFbMeters(0, 0);
  }
  function paintGearButtons() {
    var isMT = fbDriveMode === 'mt' && carId !== 'ev';
    ['gear-down-btn', 'gear-up-btn'].forEach(function (id) { var b = $(id); if (b) b.disabled = !isMT; });
  }
  function shiftFbGear(dir) {
    if (fbDriveMode !== 'mt' || carId === 'ev') return;
    var p = (catalog[carId] && catalog[carId].profile) || {};
    var maxG = (p.gears && p.gears.length) || 6;
    fbGear = Math.max(1, Math.min(maxG, fbGear + dir));
    var gv = $('gear-value'); if (gv) gv.textContent = String(fbGear);
    var mgv = $('motec-gear-value'); if (mgv) mgv.textContent = String(fbGear);
    var gr = $('ts-gear-ratio');
    if (gr && p.gears && p.gears[fbGear - 1] != null) gr.textContent = Number(p.gears[fbGear - 1]).toFixed(2);
  }
  // --- Telemetry REC/replay (file://): sample kept OUT of slots A/B ---
  var FB_REC_MS = 10000, fbSelectedSlot = 'A', fbCompareMode = false;
  var fbRuns = { A: null, B: null }, fbRec = null, fbSampleRun = null;
  var fbReplay = { playing: false, speed: 1, ratio: 0, lastAt: 0 };
  var fbLiveHist = [];
  function fbClamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function fbSmooth01(v) { var x = fbClamp(v, 0, 1); return x * x * (3 - 2 * x); }
  function fbNum(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function createFbSampleRun(profile) {
    var p = profile || {}, isEV = p.engineType === 'EV', isTurbo = p.engineType === 'ICE-TURBO';
    var maxSpeed = fbNum(p.maxSpeedKmh, 290) > 0 ? p.maxSpeedKmh : 290;
    var maxRpm = fbNum(p.maxRPM, 7500) > 0 ? p.maxRPM : 7500;
    var idle = isEV ? 0 : fbNum(p.idleTarget, 850);
    var hp = fbNum(p.horsepower, 300) > 0 ? p.horsepower : 300;
    var mass = fbNum(p.mass, 1300) > 0 ? p.mass : 1300;
    var powerKW = fbNum(p.powerKW, hp / 1.34102209);
    var regenKW = Math.abs(fbNum(p.regenKW, powerKW * 0.35));
    var bMin = fbNum(p.boostMin, -0.8), bMax = fbNum(p.boostMax, 0.8);
    var gears = (p.gears && p.gears.length) ? p.gears : [1];
    var lastR = gears[gears.length - 1] || 1;
    var tops = gears.map(function (g) { return Math.max(15, maxSpeed * (lastR / g) * 0.98); });
    var tau = fbClamp(3.2 * (mass / 1000) / (hp / 300), 1.1, 5);
    var trackLen = fbNum(p.trackLengthM, 5807) > 0 ? p.trackLengthM : 5807;
    var samples = [], speed = 0, thr = 0, brk = 0, boost = bMin, dist = 0, prevSp = 0, prevT = 0, gLong = 0, src = null;
    for (var relMs = 0; relMs <= FB_REC_MS; relMs += 100) {
      var sec = relMs / 1000, dt = relMs === 0 ? 0 : (relMs - prevT) / 1000;
      if (dt > 0) {
        var pThr = sec < 5.5 ? 1 : sec < 7 ? 0.25 : 0.88;
        var pBrk = sec >= 5.5 && sec < 7 ? 0.8 : 0;
        var tgt = sec < 5.5 ? maxSpeed * 0.82 : sec < 7 ? maxSpeed * 0.36 : maxSpeed * 0.88;
        thr += (pThr - thr) * Math.min(1, dt * 7); brk += (pBrk - brk) * Math.min(1, dt * 9);
        var rate = tgt > speed ? 1 - Math.exp(-dt / tau) : 1 - Math.exp(-dt / 0.55);
        prevSp = speed; speed += (tgt - speed) * rate;
        dist += 0.5 * (prevSp / 3.6 + speed / 3.6) * dt;
        gLong += (-((speed - prevSp) / Math.max(dt, 1e-6) / 3.6) / 9.81 - gLong) * Math.min(1, dt * 6);
        if (isTurbo) {
          var ra = isEV ? 1500 : idle + (speed / maxSpeed) * (maxRpm - idle);
          var bt = thr > 0.05 ? bMin + (bMax - bMin) * fbSmooth01((ra - 3500) / 700) * thr : bMin;
          boost += (bt - boost) * (1 - Math.exp(-dt / 0.85));
        }
        prevT = relMs;
      }
      var rpm, gear;
      if (isEV) { gear = 'EV'; rpm = Math.round(1200 + (speed / maxSpeed) * maxRpm * 0.62 + Math.sin(sec * 9) * 40); }
      else {
        var g = gears.length - 1;
        while (g > 0 && speed < tops[g - 1] * 0.88) g -= 1;
        while (g < gears.length - 1 && speed > tops[g] * 0.92) g += 1;
        gear = g + 1;
        rpm = Math.round(fbClamp(idle + (speed / Math.max(tops[g], 1)) * (maxRpm * 0.94 - idle) + Math.sin(sec * 11 + g) * 25, idle, maxRpm));
        if (thr < 0.05 && brk < 0.05) rpm = Math.round(idle + speed * 2);
      }
      var pw = isEV ? (brk > 0.08 ? -brk * regenKW * 0.85 : thr * powerKW * fbClamp(speed / 45, 0.22, 1)) : null;
      var corner = sec > 6.4 && sec < 8.6 ? Math.sin(((sec - 6.4) / 2.2) * Math.PI) : 0;
      var tb2 = 84 + (speed / maxSpeed) * 26 + sec * 0.4;
      samples.push({ t: relMs, relMs: relMs, speed: Math.round(speed * 100) / 100, rpm: rpm, gear: gear,
        boostBar: isTurbo ? Math.round(boost * 100) / 100 : null, powerKw: pw == null ? null : Math.round(pw * 10) / 10,
        throttle: Math.round(fbClamp(thr, 0, 1) * 1000) / 1000, brake: Math.round(fbClamp(brk, 0, 1) * 1000) / 1000,
        gLat: Math.round(corner * 1.15 * 100) / 100, gLong: Math.round(gLong * 100) / 100,
        trackProgress: (0.12 + dist / trackLen) % 1, distanceM: Math.round(dist * 10) / 10,
        tireTemps: { FL: Math.round(tb2), FR: Math.round(tb2 + 2), RL: Math.round(tb2 + 4), RR: Math.round(tb2 + 6) } });
      src = samples[samples.length - 1];
    }
    var topS = 0; samples.forEach(function (s) { if (s.speed > topS) topS = s.speed; });
    return { label: 'A', carId: carId, sample: true, samples: samples, totalDistanceM: Math.round(dist * 10) / 10, topSpeedKmh: topS, startedAt: new Date().toISOString(), driveMode: 'demo' };
  }
  function refreshFbSampleRun() {
    try { var c = catalog[carId]; fbSampleRun = createFbSampleRun(c && c.profile ? c.profile : {}); } catch (e) { /* keep prev */ }
    return fbSampleRun;
  }
  function fbReplaySource() {
    var pref = fbRuns[fbSelectedSlot] || fbRuns.A || fbRuns.B || null;
    if (pref && pref.samples && pref.samples.length && !pref.sample) return { samples: pref.samples, label: 'ĐỢT ' + (pref.label || '') };
    if (fbSampleRun && fbSampleRun.samples && fbSampleRun.samples.length) return { samples: fbSampleRun.samples, label: 'MẪU THEO XE' };
    if (fbLiveHist.length) return { samples: fbLiveHist, label: 'LIVE' };
    return { samples: [], label: '' };
  }
  function fbSampleAt(samples, ratio) {
    if (!samples || !samples.length) return null;
    var target = fbClamp(ratio, 0, 1) * FB_REC_MS, best = null, bd = Infinity;
    for (var i = 0; i < samples.length; i++) {
      var s = samples[i], ms = s.relMs != null ? s.relMs : (s.t != null ? s.t - samples[0].t : null);
      if (ms == null || !isFinite(ms)) continue;
      var d = Math.abs(ms - target); if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  function fbFormatSample(sample, label) {
    if (!sample) return 'Chưa có mẫu — hãy REC RUN hoặc kéo scrubber';
    var sp = isFinite(sample.speed) ? sample.speed : 0;
    var rpm = isFinite(sample.rpm) ? Math.round(sample.rpm).toLocaleString('en-US') + ' RPM' : '-- RPM';
    var bst = (sample.boostBar != null && isFinite(sample.boostBar)) ? 'Boost ' + sample.boostBar.toFixed(2) + ' bar' : (sample.powerKw != null && isFinite(sample.powerKw) ? Math.round(sample.powerKw) + ' kW' : '-- bar');
    var thr = isFinite(sample.throttle) ? Math.round(sample.throttle * 100) + '%' : '--%';
    var brk = isFinite(sample.brake) ? Math.round(sample.brake * 100) + '%' : '--%';
    var gear = (sample.gear === '' || sample.gear == null) ? '--' : sample.gear;
    return label + ' · ' + sp.toFixed(1) + ' km/h · ' + rpm + ' · Số ' + gear + ' · ' + bst + ' · GA ' + thr + ' · PHANH ' + brk;
  }
  function fbPaintReplayCursor() {
    var src = fbReplaySource(), has = src.samples.length > 0, ratio = fbClamp(fbReplay.ratio, 0, 1);
    var sample = has ? fbSampleAt(src.samples, ratio) : null;
    var scrub = $('telemetry-scrubber'), play = $('replay-play-btn'), tl = $('replay-time-label'), sl = $('replay-sample-label');
    if (scrub) { if (has && document.activeElement !== scrub) scrub.value = String(Math.round(ratio * 1000)); scrub.disabled = !has; }
    if (play) play.disabled = !has;
    if (tl) tl.textContent = (ratio * 10).toFixed(2) + 's / 10.00s';
    if (sl) sl.textContent = has ? fbFormatSample(sample, src.label) : 'Chưa có mẫu — hãy REC RUN hoặc kéo scrubber';
    return sample;
  }
  function fbSetReplayPlaying(on) {
    fbReplay.playing = !!on; fbReplay.lastAt = performance.now();
    if (fbReplay.playing) fbStartReplayLoop();
    var b = $('replay-play-btn'); if (!b) return;
    b.textContent = fbReplay.playing ? '⏸ Pause' : '▶ Play';
    b.setAttribute('aria-pressed', String(fbReplay.playing));
  }
  function fbTimeAtDist(samples, targetM) {
    if (!samples || samples.length < 2) return null;
    var t0 = samples[0].relMs != null ? samples[0].relMs : samples[0].t, prev = null, prevD = 0;
    for (var i = 0; i < samples.length; i++) {
      var s = samples[i], t = s.relMs != null ? s.relMs : s.t, sp = s.speed;
      if (!isFinite(t) || !isFinite(sp)) continue;
      var d = prevD;
      if (prev && t > prev.t) d = prevD + 0.5 * (prev.speed / 3.6 + sp / 3.6) * ((t - prev.t) / 1000);
      if (d >= targetM) { if (!prev || d <= prevD) return t - t0; var f = (targetM - prevD) / (d - prevD); return (prev.t + f * (t - prev.t)) - t0; }
      prev = { t: t, speed: sp }; prevD = d;
    }
    return null;
  }
  function fbSlotSummary(run) { return run ? Math.round(run.totalDistanceM || 0) + 'm · ' + Math.round(run.topSpeedKmh || 0) + 'km/h' : 'Chưa ghi'; }
  function fbPaintRecorderUI() {
    var recording = !!fbRec, runA = fbRuns.A, runB = fbRuns.B, both = !!(runA && runB);
    var aInfo = $('slot-a-info'), bInfo = $('slot-b-info');
    if (aInfo) aInfo.textContent = fbSlotSummary(runA);
    if (bInfo) bInfo.textContent = fbSlotSummary(runB);
    ['A', 'B'].forEach(function (slot) { var b = $(slot === 'A' ? 'rec-slot-a-btn' : 'rec-slot-b-btn'); if (b) { b.setAttribute('aria-pressed', String(fbSelectedSlot === slot)); b.disabled = recording; } });
    var recBtn = $('rec-run-btn');
    if (recBtn) {
      var remain = fbRec ? Math.max(0, FB_REC_MS - (performance.now() - fbRec.startT)) : FB_REC_MS;
     recBtn.setAttribute('aria-pressed', String(recording)); recBtn.classList.toggle('recording', recording); recBtn.disabled = recording;
      var lbl = $('rec-label'); if (lbl) lbl.textContent = recording ? 'REC RUN ' + (remain / 1000).toFixed(1) + 's' : 'REC RUN (10s)';
    }
    var exp = $('export-csv-btn'); if (exp) exp.disabled = !(runA || runB);
    var cmp = $('compare-btn'); if (cmp) { cmp.disabled = !both; cmp.classList.toggle('active', fbCompareMode && both); cmp.setAttribute('aria-pressed', String(fbCompareMode && both)); }
    var clr = $('clear-slots-btn'); if (clr) clr.disabled = !(runA || runB) && !recording && !fbPerfHasBest() && !fbPerfActive;
    var badge = $('time-delta-value');
    if (badge) {
      var ta = runA ? fbTimeAtDist(runA.samples, 100) : null, tb = runB ? fbTimeAtDist(runB.samples, 100) : null;
      var delta = (ta == null || tb == null) ? null : (tb - ta) / 1000;
      badge.textContent = delta == null ? '--' : (delta > 0 ? '+' : '') + delta.toFixed(2) + 's' + (delta < -0.005 ? ' FASTER' : delta > 0.005 ? ' SLOWER' : '');
      badge.classList.toggle('faster', delta != null && delta < -0.005);
      badge.classList.toggle('slower', delta != null && delta > 0.005);
    }
  }
  function fbDrawChart() {
    var cv = $('telemetry-canvas'); if (!cv) return;
    var W = cv.clientWidth || cv.width || 800, H = cv.clientHeight || cv.height || 160;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    var c = cv.getContext('2d'); if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H); c.fillStyle = '#0b1220'; c.fillRect(0, 0, W, H);
    var p = (catalog[carId] && catalog[carId].profile) || {};
    var compare = fbCompareMode && fbRuns.A && fbRuns.B && !fbRec;
    var replayActive = fbReplay.playing || fbReplay.ratio > 0;
    var prefRun = fbRuns[fbSelectedSlot] || fbRuns.A || fbRuns.B || null;
    var runs = compare ? [fbRuns.A, fbRuns.B] : (replayActive && !fbRec && prefRun ? [prefRun] : (!fbRec && fbSampleRun && (!fbRuns.A && !fbRuns.B || replayActive) ? [fbSampleRun] : []));
    var all = runs.length ? runs.reduce(function (a, r) { return a.concat(r.samples || []); }, []) : fbLiveHist;
    var spMax = 50, rpmMax = p.maxRPM || 7500, kwMax = Math.max(50, p.powerKW || 0);
    all.forEach(function (s) { if (isFinite(s.speed)) spMax = Math.max(spMax, s.speed); if (isFinite(s.rpm)) rpmMax = Math.max(rpmMax, s.rpm); if (s.powerKw != null && isFinite(s.powerKw)) kwMax = Math.max(kwMax, Math.abs(s.powerKw)); });
    var isEV = p.engineType === 'EV' || all.some(function (s) { return s.powerKw != null && isFinite(s.powerKw); });
    var lanes = [
      { key: 'speed', label: 'SPEED', unit: 'km/h', min: 0, max: spMax, color: '#f8fafc' },
      isEV ? { key: 'powerKw', label: 'KW / REGEN', unit: 'kW', min: -kwMax * 0.35, max: kwMax, color: '#fbbf24' }
        : { key: 'rpm', label: 'RPM', unit: 'rpm', min: 0, max: rpmMax, color: '#fbbf24' },
      { key: 'throttle', label: 'THROTTLE', unit: '%', min: 0, max: 1, color: '#22c55e' },
      { key: 'brake', label: 'BRAKE', unit: '%', min: 0, max: 1, color: '#ef4444' }];
    var L = 78, R = W - 14, T = 8, B = H - 20, lh = (B - T) / 4;
    c.font = '10px system-ui, sans-serif'; c.textBaseline = 'middle';
    lanes.forEach(function (lane, li) {
      var top = T + li * lh, range = lane.max - lane.min || 1;
      c.strokeStyle = '#263244'; c.lineWidth = 1;
      for (var tk = 0; tk <= 2; tk++) { var y = top + lh * tk / 2; c.beginPath(); c.moveTo(L, y); c.lineTo(R, y); c.stroke(); }
      c.fillStyle = lane.color; c.textAlign = 'left'; c.fillText(lane.label, 5, top + 9);
      c.fillStyle = '#64748b'; c.fillText(lane.unit, 5, top + 22);
      c.fillStyle = '#94a3b8'; c.textAlign = 'right';
      c.fillText(String(Math.round(lane.max)), L - 5, top + 6); c.fillText(String(Math.round(lane.min)), L - 5, top + lh - 5);
      var series = runs.length ? runs : [{ label: 'LIVE', samples: fbLiveHist }];
      series.forEach(function (run) {
        var samples = run.samples || [];
        var color = compare ? (run.label === 'A' ? '#a8b2c1' : '#fb923c') : lane.color;
        c.beginPath(); c.lineWidth = compare ? (run.label === 'A' ? 1.7 : 2.2) : 2; c.strokeStyle = color;
        c.setLineDash(compare && run.label === 'A' ? [6, 4] : []);
        var started = false;
        var baseT = samples.length ? samples[0].t : 0;
        var dur = runs.length ? FB_REC_MS : Math.max(1, samples.length ? samples[samples.length - 1].t - baseT : FB_REC_MS);
        samples.forEach(function (s) {
          var v = s[lane.key]; if (lane.key === 'speed' && v == null) v = s.speedKmh; if (v == null || !isFinite(v)) return;
          var t = s.relMs != null ? s.relMs : s.t; if (!isFinite(t)) return;
          var rel = runs.length ? fbClamp(t / FB_REC_MS, 0, 1) : fbClamp((t - baseT) / dur, 0, 1);
          var x = L + rel * (R - L), yy = top + lh - 4 - fbClamp((v - lane.min) / range, 0, 1) * (lh - 8);
          if (!started) { c.moveTo(x, yy); started = true; } else c.lineTo(x, yy);
        });
        c.stroke(); c.setLineDash([]);
      });
    });
    for (var tick = 0; tick <= 4; tick++) {
      var x2 = L + (R - L) * tick / 4;
      c.beginPath(); c.strokeStyle = '#1e293b'; c.lineWidth = 1; c.moveTo(x2, T); c.lineTo(x2, B); c.stroke();
      c.fillStyle = '#64748b'; c.textAlign = tick === 0 ? 'left' : tick === 4 ? 'right' : 'center'; c.fillText((tick * 2.5) + 's', x2, H - 8);
    }
    if (replayActive && runs.length) {
      var cx = L + fbClamp(fbReplay.ratio, 0, 1) * (R - L);
      c.beginPath(); c.strokeStyle = '#f5a623'; c.lineWidth = 2; c.moveTo(cx, T); c.lineTo(cx, B); c.stroke();
      c.beginPath(); c.fillStyle = '#f5a623'; c.arc(cx, T + 6, 4, 0, Math.PI * 2); c.fill();
    }
    c.textAlign = 'left';
  }
  function fbDrawGhost(sample) {
    var cv = $('track-map-canvas'); if (!cv || !sample || !isFinite(sample.trackProgress)) return;
    var pts = [], W = cv.width || 640, H = cv.height || 300, a = 0.62 * W, b = 0.34 * H;
    for (var i = 0; i <= 120; i++) { var t = i / 120 * Math.PI * 2, r = 1 + 0.18 * Math.sin(t * 3 + 1.2); pts.push([W / 2 + Math.cos(t) * a * r, H / 2 + Math.sin(t) * b * r]); }
    var gp = pts[Math.floor(fbClamp(sample.trackProgress, 0, 0.999) * 120)];
    var c = cv.getContext('2d'); if (!c) return;
    c.save(); c.translate(gp[0], gp[1]); c.rotate(Math.PI / 4);
    c.fillStyle = '#f5a623'; c.strokeStyle = '#111827'; c.lineWidth = 1.5; c.fillRect(-6, -6, 12, 12); c.strokeRect(-6, -6, 12, 12); c.restore();
    c.fillStyle = '#fbbf24'; c.font = 'bold 10px sans-serif'; c.fillText('REPLAY', gp[0] + 10, gp[1] - 10);
  }
  // Drag performance (file://): mirror recorder.js createPerformanceTracker — best per car, RAM only.
  var FB_QM_METERS = 402.336;
  var fbPerfBest = {}, fbPerfActive = null;
  function fbPerfHasBest() { for (var k in fbPerfBest) { if (fbPerfBest.hasOwnProperty(k)) return true; } return false; }
  function fbPerfRecord(key, result) {
    var b = fbPerfBest[carId] || (fbPerfBest[carId] = { zeroTo100: null, hundredTo200: null, quarterMile: null });
    if (b[key] && b[key].timeS <= result.timeS) return false;
    b[key] = result; return true;
  }
  function fbPerfUpdate(now, thr, brk) {
    var speed = Math.max(0, fbSpeed), changed = false;
    if (fbPerfActive && (fbPerfActive.carId !== carId || now - fbPerfActive.prevT > 250)) fbPerfActive = null;
    if (!fbPerfActive) {
      if (speed <= 2 && thr >= 0.2 && brk < 0.5) fbPerfActive = { carId: carId, startT: now, prevT: now, prevSpeed: speed, distanceM: 0, t100: null };
      return;
    }
    var a = fbPerfActive, dt = now - a.prevT;
    if (!(dt > 0) || dt > 250) return;
    if (speed <= 2 && thr < 0.2) { fbPerfActive = null; return; }
    var prevSpeed = a.prevSpeed, prevT = a.prevT, distBefore = a.distanceM;
    var distAfter = distBefore + 0.5 * (prevSpeed / 3.6 + speed / 3.6) * (dt / 1000);
    var atSpeed = function (target) {
      if (prevSpeed >= target || speed < target || speed <= prevSpeed) return null;
      return (prevT + ((target - prevSpeed) / (speed - prevSpeed)) * dt - a.startT) / 1000;
    };
    var t100 = atSpeed(100);
    if (t100 != null && a.t100 == null) { a.t100 = t100; changed = fbPerfRecord('zeroTo100', { timeS: t100 }) || changed; }
    var t200 = atSpeed(200);
    if (t200 != null && a.t100 != null) changed = fbPerfRecord('hundredTo200', { timeS: t200 - a.t100 }) || changed;
    if (distBefore < FB_QM_METERS && distAfter >= FB_QM_METERS && distAfter > distBefore) {
      var frac = (FB_QM_METERS - distBefore) / (distAfter - distBefore);
      changed = fbPerfRecord('quarterMile', { timeS: ((prevT + frac * dt - a.startT) / 1000), trapSpeedKmh: prevSpeed + frac * (speed - prevSpeed) }) || changed;
    }
    a.distanceM = distAfter; a.prevT = now; a.prevSpeed = speed;
    if (changed) fbPaintPerf();
  }
  function fbPaintPerf() {
    var rec = fbPerfBest[carId] || null;
    var set = function (id, txt) { var el = $(id); if (el && el.textContent !== txt) el.textContent = txt; };
    set('performance-car-name', (catalog[carId] && catalog[carId].name) || carId);
    set('performance-zero-to-100', rec && rec.zeroTo100 ? rec.zeroTo100.timeS.toFixed(2) + ' s' : '--');
    set('performance-hundred-to-200', rec && rec.hundredTo200 ? rec.hundredTo200.timeS.toFixed(2) + ' s' : '--');
    set('performance-quarter-mile', rec && rec.quarterMile ? rec.quarterMile.timeS.toFixed(2) + ' s' : '--');
    set('performance-trap-speed', rec && rec.quarterMile ? 'Trap ' + rec.quarterMile.trapSpeedKmh.toFixed(1) + ' km/h' : 'Trap -- km/h');
    fbPaintRecorderUI();
  }
  function fbTickReplay(now) {
    if (!fbReplay.playing) return;
    var dt = Math.max(0, now - fbReplay.lastAt); fbReplay.lastAt = now;
    fbReplay.ratio = fbClamp(fbReplay.ratio + dt * fbReplay.speed / FB_REC_MS, 0, 1);
    if (fbReplay.ratio >= 1) fbSetReplayPlaying(false);
    var s = fbPaintReplayCursor(); fbDrawChart(); if (s) fbDrawGhost(s);
  }
  // Replay-only ticker so Play advances even with Ignition OFF (fbTick stops then);
  // hands off automatically while the drive loop (fbLoopOn) is running.
  var fbReplayLoopOn = false;
  function fbStartReplayLoop() {
    if (fbReplayLoopOn || fbLoopOn) return;
    fbReplayLoopOn = true;
    var step = function (now) {
      if (!fbReplay.playing || mainReady() || fbLoopOn) { fbReplayLoopOn = false; return; }
      fbTickReplay(now);
      if (fbReplay.playing) requestAnimationFrame(step); else fbReplayLoopOn = false;
    };
    requestAnimationFrame(step);
  }
  function fbCsvEsc(v) { var s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function fbExportCsv() {
    var pairs = [];
    if (fbRuns.A) pairs.push(['A', fbRuns.A]);
    if (fbRuns.B) pairs.push(['B', fbRuns.B]);
    if (!pairs.length) { toast('Chưa có đợt ghi nào để xuất CSV.'); return; }
    var lines = ['Time_s,Car_Model,Speed_kmh,RPM,Gear,Boost_or_Power,Throttle_pct,Brake_pct,Distance_m,Tire_Temp_Avg_C'];
    pairs.forEach(function (pair) {
      var run = pair[1];
      run.samples.forEach(function (s, idx) {
        var rel = (s.relMs != null ? s.relMs : s.t) / 1000;
        var gear = (s.gear === 'EV' || s.gear === 'N' || s.gear === 'R') ? s.gear : (isFinite(s.gear) ? String(Math.round(s.gear)) : '');
        var aux = isFinite(s.boostBar) ? s.boostBar : (isFinite(s.powerKw) ? s.powerKw : null);
        var tt = s.tireTemps || {}, vals = [tt.FL, tt.FR, tt.RL, tt.RR].filter(isFinite);
        var tAvg = vals.length ? vals.reduce(function (x, y) { return x + y; }, 0) / vals.length : null;
        var f2 = function (v) { return isFinite(v) ? Number(v).toFixed(2) : ''; };
        lines.push([f2(rel), fbCsvEsc(run.carId || carId), f2(s.speed), Math.round(s.rpm || 0), gear, f2(aux), f2((s.throttle || 0) * 100), f2((s.brake || 0) * 100), f2(s.distanceM), f2(tAvg)].join(','));
      });
    });
    var blob = new Blob(['\ufeff' + lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    try {
      var link = document.createElement('a'); link.href = url;
      link.download = 'apex-telemetry-' + carId + '.csv';
      document.body.appendChild(link); link.click(); link.remove();
      toast('Đã xuất CSV telemetry.');
    } finally { URL.revokeObjectURL(url); }
  }
  function fbStartRec(now) {
    if (fbRec) return;
    fbRec = { startT: now, lastT: -Infinity, buf: [], dist: 0, prevSp: null, prevT: null, carId: carId, label: fbSelectedSlot };
    fbPaintRecorderUI();
    toast('⏺ Đang ghi 10s — đợt ' + fbSelectedSlot + '…');
  }
  function fbPushRec(now, thr, brk) {
    if (!fbRec) return;
    if (now - fbRec.startT >= FB_REC_MS) { fbFinishRec(); return; }
    if (now - fbRec.lastT < 100) return;
    fbRec.lastT = now;
    var sp = fbSpeed;
    if (fbRec.prevSp != null && now > fbRec.prevT) fbRec.dist += 0.5 * (fbRec.prevSp / 3.6 + sp / 3.6) * ((now - fbRec.prevT) / 1000);
    fbRec.prevSp = sp; fbRec.prevT = now;
    var p = (catalog[carId] && catalog[carId].profile) || {};
    var lapLen = p.trackLengthM || 5807;
    fbRec.buf.push({ t: now, relMs: now - fbRec.startT, speed: sp, rpm: Math.round(fbRpm),
      gear: p.engineType === 'EV' ? 'EV' : fbGear,
      boostBar: p.engineType === 'ICE-TURBO' ? Math.round(fbBoostBar * 100) / 100 : null,
      powerKw: p.engineType === 'EV' ? Math.round(thr * (p.powerKW || 800) * 1000 / 9549 * 0 + thr * (p.powerKW || 800)) : null,
      throttle: fbClamp(thr || 0, 0, 1), brake: fbClamp(brk || 0, 0, 1),
      gLat: Math.round((fbGLat || 0) * 100) / 100, gLong: Math.round((fbGLong || 0) * 100) / 100,
      trackProgress: lapLen > 0 ? ((fbDist % lapLen) / lapLen) : 0,
      distanceM: Math.round(fbRec.dist * 10) / 10,
      tireTemps: { FL: 84, FR: 86, RL: 88, RR: 90 } });
  }
  function fbFinishRec() {
    if (!fbRec) return;
    var topS = 0; fbRec.buf.forEach(function (s) { if (s.speed > topS) topS = s.speed; });
    var run = { label: fbRec.label, carId: fbRec.carId, samples: fbRec.buf.slice(), totalDistanceM: fbRec.dist, topSpeedKmh: topS, startedAt: new Date().toISOString(), driveMode: fbDriveMode };
    fbRuns[run.label] = run; fbRec = null;
    fbSelectedSlot = run.label === 'A' ? 'B' : 'A';
    if (fbRuns.A && fbRuns.B) { fbCompareMode = true; var tel = $('telemetry'); if (tel) tel.classList.add('compare-on'); }
    fbPaintRecorderUI(); fbPaintReplayCursor(); fbDrawChart();
    toast('⏺ Đã ghi đợt ' + run.label + ': ' + Math.round(run.totalDistanceM) + 'm · ' + Math.round(topS) + 'km/h');
  }
  function setDriveMode(mode) {
    fbDriveMode = mode;
    document.querySelectorAll('[data-drive-mode]').forEach(function (b) {
      var sel = b.dataset.driveMode === mode;
      b.setAttribute('aria-pressed', String(sel));
      b.classList.toggle('active', sel);
      if (b.dataset.driveMode === 'mt') b.disabled = carId === 'ev';
    });
    var st = $('simulation-status');
    if (st) {
      st.textContent = mode === 'demo' ? 'AUTO DEMO · TEST TRACK' : mode === 'at' ? 'AT · W/A/S/D' : 'MT · W/A/S/D · Q/E';
      st.classList.toggle('paused', mode !== 'demo');
    }
    var lbl = $('gear-mode-label');
    if (lbl) lbl.textContent = carId === 'ev' ? 'EV · NO GEAR' : mode === 'demo' ? 'AUTO DEMO' : mode.toUpperCase();
    paintGearButtons();
  }
  var SCENES = { shibuya: 'assets/tokyo.jpg', fuji: 'assets/fuji.jpg', irohazaka: 'assets/touge.jpg', garage: 'assets/fuji-pagoda.jpg' };
  var frontIsFront = true;
  function applyScene(scene) {
    scene = scene || 'garage';
    document.body.dataset.scene = scene;
    document.querySelectorAll('.map-scene-card[data-scene]').forEach(function (c) {
      var active = c.dataset.scene === scene;
      c.classList.toggle('is-active', active);
      c.setAttribute('aria-pressed', String(active));
    });
    var back = $('scene-bg-back'), front = $('scene-bg-front');
    if (!back || !front) return;
    var showEl = frontIsFront ? front : back;
    var hideEl = frontIsFront ? back : front;
    showEl.style.backgroundImage = SCENES[scene] ? 'url("' + SCENES[scene] + '")' : 'none';
    showEl.classList.add('is-visible'); hideEl.classList.remove('is-visible');
    frontIsFront = !frontIsFront;
  }
  function paintGarage() {
    var g = $('jdm-gallery'); if (!g) return;
    var open = g.classList.contains('is-open');
    var btn = $('garage-toggle');
    if (btn) {
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? '🏁 JDM Garage & Maps ▼ Thu gọn' : '🏁 Mở Garage & Bản đồ ▲';
    }
    var bd = $('garage-backdrop'); if (bd) bd.classList.toggle('show', open);
    document.body.classList.toggle('garage-open', open);
  }
  function setGarage(open) {
    var g = $('jdm-gallery'); if (!g) return;
    g.classList.toggle('is-open', open);
    g.classList.remove('is-collapsed');
    store.set('apex-garage-collapsed', open ? '0' : '1');
    paintGarage();
  }
  function openDialog(id, modal) {
    var d = $(id); if (!d || d.open) return;
    try {
      if (modal && typeof d.showModal === 'function') d.showModal();
      else if (typeof d.show === 'function') d.show();
      else d.setAttribute('open', '');
    } catch (e) { d.setAttribute('open', ''); }
  }
  function closeDialog(id) {
    var d = $(id); if (!d) return;
    if (typeof d.close === 'function') d.close(); else d.removeAttribute('open');
  }
  var DETAIL_IMAGES = { supra: 'assets/supra.jpg', r34: 'assets/skyline-r34.jpg', rx7: 'assets/rx7.jpg', s15: 'assets/silvia.jpg', ae86: 'assets/ae86.jpg', nsx: 'assets/supra.jpg' };
  function handleClick(e) {
    if (mainReady()) return;
    var t = e.target;
    if (!(t instanceof Element)) return;
    var carBtn = t.closest('#car-selector button[data-car]');
    if (carBtn) { selectCar(carBtn.dataset.car); if (ignitionOn) startupFx(); return; }
    if (t.closest('#ignition')) {
      ignitionOn = !ignitionOn;
      if (ignitionOn) { startupFx(); startFallbackAudio(); refreshFbSampleRun(); fbPaintReplayCursor(); fbDrawChart(); } else { stopFallbackAudio(); if (startupTimer) { clearTimeout(startupTimer); document.body.classList.remove('startup-sequence'); } }
      paintIgnition(); return;
    }
    var modeBtn = t.closest('[data-drive-mode]');
    if (modeBtn) {
      if (modeBtn.disabled) return;
      setDriveMode(modeBtn.dataset.driveMode);
      if (modeBtn.dataset.driveMode === 'demo' && !ignitionOn) { ignitionOn = true; startupFx(); paintIgnition(); startFallbackAudio(); }
      return;
    }
    var themeBtn = t.closest('[data-cluster-theme]');
    if (themeBtn) {
      document.body.dataset.theme = themeBtn.dataset.clusterTheme;
      document.querySelectorAll('[data-cluster-theme]').forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.dataset.clusterTheme === themeBtn.dataset.clusterTheme));
      });
      var labels = { amber: 'JDM AMBER ANALOG', nismo: 'NISMO DIGITAL MFD', motec: 'MOTEC RACE DASH' };
      var skin = $('cluster-skin-label'); if (skin) skin.textContent = labels[themeBtn.dataset.clusterTheme] || labels.amber;
      store.set('apex-cluster-theme', themeBtn.dataset.clusterTheme);
      return;
    }
    if (t.closest('#garage-toggle')) { var g = $('jdm-gallery'); setGarage(!(g && g.classList.contains('is-open'))); return; }
    if (t.closest('#garage-backdrop')) { setGarage(false); return; }
    var sceneCard = t.closest('.map-scene-card[data-scene]');
    if (sceneCard) { applyScene(sceneCard.dataset.scene); return; }
    var detailBtn = t.closest('.garage-detail-btn[data-detail-car]');
    if (detailBtn) {
      e.stopPropagation();
      var c = catalog[detailBtn.dataset.detailCar];
      if (c) {
        var dt = $('gallery-detail-title'); if (dt) dt.textContent = c.name;
        var ds = $('gallery-detail-summary'); if (ds) ds.textContent = c.caption || '';
        var di = $('gallery-detail-image');
        if (di) { di.src = DETAIL_IMAGES[detailBtn.dataset.detailCar] || c.image || 'assets/supra.jpg'; di.alt = c.name; }
      }
      openDialog('gallery-detail-dialog', true); return;
    }
    var garageCard = t.closest('.garage-car-card[data-garage-car]');
    if (garageCard) { selectCar(garageCard.dataset.garageCar); if (ignitionOn) startupFx(); return; }
    if (t.closest('#tuning-toggle')) {
      var td = $('tuning-dialog');
      if (td && td.open) closeDialog('tuning-dialog'); else { paintTuning(); openDialog('tuning-dialog', false); }
      return;
    }
    if (t.closest('#help-button')) { openDialog('help-dialog', true); var hb = $('help-button'); if (hb) hb.setAttribute('aria-expanded', 'true'); return; }
    if (t.closest('#input-hub-toggle')) { openDialog('input-hub-dialog', false); return; }
    if (t.closest('#head2head-toggle')) { openDialog('head2head-dialog', true); return; }
    if (t.closest('#full-cockpit-btn') || t.closest('#exit-cockpit-btn')) {
      document.body.classList.toggle('full-cockpit');
      toast(document.body.classList.contains('full-cockpit') ? 'Đã vào SIMHUB Cockpit Mode (chế độ dự phòng).' : 'Đã thoát Cockpit Mode.');
      return;
    }
    if (t.closest('#mute-toggle') || t.closest('#sound-mute-btn')) {
      var on = document.body.classList.toggle('fallback-muted');
      var muteBtn = $('mute-toggle');
      if (muteBtn) { muteBtn.textContent = on ? '🔇 MUTED' : '🔊 MUTE'; muteBtn.setAttribute('aria-pressed', String(on)); }
      var sndBtn = $('sound-mute-btn');
      if (sndBtn) { sndBtn.textContent = on ? '🔇 SOUND OFF' : '🔊 SOUND ON'; sndBtn.setAttribute('aria-pressed', String(on)); }
      if (sampleAudio) sampleAudio.muted = on;
      return;
    }
    if (t.closest('#tech-tips-toggle')) {
      var tipsOn = document.body.classList.toggle('tech-tips-on');
      var tt = $('tech-tips-toggle'); if (tt) tt.setAttribute('aria-pressed', String(tipsOn));
      store.set('apex-tech-tips', tipsOn ? '1' : '0'); return;
    }
    if (t.closest('#close-tuning')) { closeDialog('tuning-dialog'); return; }
    if (t.closest('#close-help')) { closeDialog('help-dialog'); return; }
    if (t.closest('#close-input-hub')) { closeDialog('input-hub-dialog'); return; }
    if (t.closest('#close-gallery-detail')) { closeDialog('gallery-detail-dialog'); return; }
    if (t.closest('#close-head2head')) { closeDialog('head2head-dialog'); return; }
    var tireBtn = t.closest('.tuning-tire-btn[data-tire-type]');
    if (tireBtn) {
      try {
        var savedT = JSON.parse(store.get('apex-tuning-' + carId) || 'null') || {};
        savedT.tireType = tireBtn.dataset.tireType;
        store.set('apex-tuning-' + carId, JSON.stringify(savedT));
      } catch (err) { /* noop */ }
      paintTuning(); return;
    }
    if (t.closest('#tuning-reset')) { store.del('apex-tuning-' + carId); paintTuning(); toast('Đã reset tuning về mặc định.'); return; }
    if (t.closest('#reset-run-btn')) {
      clearFbInputs(); fbPerfActive = null; fbDist = 0; fbLapDist = 0; fbSector = 1; fbLapStart = ignitionOn ? performance.now() : 0;
      fbLapTimes = { '1': null, '2': null, '3': null }; fbFuel = 92; drawFallbackTrack();
      toast('↺ Đã đưa xe về điểm xuất phát (chế độ dự phòng).');
      return;
    }
    if (t.closest('#gear-up-btn')) { shiftFbGear(1); return; }
    if (t.closest('#gear-down-btn')) { shiftFbGear(-1); return; }
    if (t.closest('#refuel-cool-btn')) { fbFuel = 100; toast('⛽ Đã nạp đầy & làm mát phanh/lốp (chế độ dự phòng).'); return; }
    if (t.closest('#rec-run-btn')) {
      if (!ignitionOn) { ignitionOn = true; startupFx(); paintIgnition(); startFallbackAudio(); }
      fbStartRec(performance.now()); fbPaintRecorderUI(); return;
    }
    if (t.closest('#rec-slot-a-btn')) { fbSelectedSlot = 'A'; fbPaintRecorderUI(); fbPaintReplayCursor(); fbDrawChart(); return; }
    if (t.closest('#rec-slot-b-btn')) { fbSelectedSlot = 'B'; fbPaintRecorderUI(); fbPaintReplayCursor(); fbDrawChart(); return; }
    if (t.closest('#export-csv-btn')) { fbExportCsv(); return; }
    if (t.closest('#compare-btn')) {
      if (!fbRuns.A || !fbRuns.B) return;
      fbCompareMode = !fbCompareMode;
      var telCmp = $('telemetry'); if (telCmp) telCmp.classList.toggle('compare-on', fbCompareMode);
      fbPaintRecorderUI(); fbDrawChart(); return;
    }
    if (t.closest('#reset-best-btn')) { delete fbPerfBest[carId]; fbPerfActive = null; fbPaintPerf(); toast('Đã xóa kỷ lục tăng tốc của xe đang chọn.'); return; }
    if (t.closest('#clear-slots-btn')) {
      fbRuns = { A: null, B: null }; fbRec = null; fbSelectedSlot = 'A'; fbCompareMode = false; fbPerfBest = {}; fbPerfActive = null; fbPaintPerf();
      var telClr = $('telemetry'); if (telClr) telClr.classList.remove('compare-on');
      fbPaintRecorderUI(); fbPaintReplayCursor(); fbDrawChart();
      toast('Đã xóa các đợt ghi telemetry.'); return;
    }
    if (t.closest('#replay-play-btn')) {
      fbPaintReplayCursor();
      if (fbReplay.ratio >= 1) fbReplay.ratio = 0;
      fbSetReplayPlaying(!fbReplay.playing); fbPaintReplayCursor(); fbDrawChart(); return;
    }
    if (t.closest('[data-replay-speed]')) {
      var spBtn = t.closest('[data-replay-speed]'), spd = Number(spBtn.dataset.replaySpeed);
      if (isFinite(spd) && spd > 0) fbReplay.speed = spd;
      document.querySelectorAll('[data-replay-speed]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === spBtn)); });
      return;
    }
  }
  document.addEventListener('click', handleClick, true);
  document.addEventListener('keydown', function (e) {
    if (mainReady()) return;
    if (e.key === 'Escape') {
      var g = $('jdm-gallery');
      if (g && g.classList.contains('is-open')) setGarage(false);
      if ($('help-dialog') && $('help-dialog').open) closeDialog('help-dialog');
      var hb = $('help-button'); if (hb) hb.setAttribute('aria-expanded', 'false');
    }
    var card = e.target && e.target.closest ? e.target.closest('.garage-car-card[data-garage-car]') : null;
    if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectCar(card.dataset.garageCar); }
  });
  ['tuning-boost', 'tuning-finaldrive', 'tuning-downforce'].forEach(function (id) {
    var el = $(id); if (!el) return;
    el.addEventListener('input', function () {
      if (mainReady()) return;
      try {
        var savedT = JSON.parse(store.get('apex-tuning-' + carId) || 'null') || {};
        savedT[id === 'tuning-boost' ? 'boostBar' : id === 'tuning-finaldrive' ? 'finalDrive' : 'downforce'] = Number(el.value);
        if (savedT.boostBar == null) savedT.boostBar = 0.8;
        if (savedT.finalDrive == null) savedT.finalDrive = (catalog[carId] && catalog[carId].profile && catalog[carId].profile.finalDrive) || 3.13;
        if (savedT.downforce == null) savedT.downforce = 0;
        if (!savedT.tireType) savedT.tireType = 'street';
        store.set('apex-tuning-' + carId, JSON.stringify(savedT));
      } catch (err) { /* noop */ }
      paintTuning();
    });
  });
  document.querySelectorAll('dialog').forEach(function (d) {
    d.addEventListener('click', function (e) { if (!mainReady() && e.target === d) { if (typeof d.close === 'function') d.close(); else d.removeAttribute('open'); } });
  });
  // Analog cockpit: draggable steering wheel + pedals (file:// fallback, mirrors main.js initCockpitControls)
  var fbWheel = $('steering-wheel');
  if (fbWheel) {
    var fbWheelId = null;
    var fbAngleFrom = function (e) {
      var r = fbWheel.getBoundingClientRect();
      var dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      var a = Math.atan2(dy, dx) * 180 / Math.PI + 90;
      if (a > 180) a -= 360; else if (a < -180) a += 360;
      return clampFb(a / 540, -1, 1);
    };
    fbWheel.addEventListener('pointerdown', function (e) {
      if (mainReady() || fbWheelId !== null) return;
      fbWheelId = e.pointerId;
      try { fbWheel.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      e.preventDefault();
      fbAnalog.steer = fbAngleFrom(e); paintFbWheel(fbAnalog.steer);
    });
    fbWheel.addEventListener('pointermove', function (e) {
      if (mainReady() || e.pointerId !== fbWheelId) return;
      fbAnalog.steer = fbAngleFrom(e); paintFbWheel(fbAnalog.steer);
    });
    var fbReleaseWheel = function (e) {
      if (e.pointerId !== fbWheelId) return;
      fbWheelId = null; fbAnalog.steer = 0; paintFbWheel(0);
    };
    fbWheel.addEventListener('pointerup', fbReleaseWheel);
    fbWheel.addEventListener('pointercancel', fbReleaseWheel);
    fbWheel.addEventListener('lostpointercapture', fbReleaseWheel);
  }
  function bindFbPedal(trackId, valId, prop) {
    var track = $(trackId); if (!track) return;
    var pid = null;
    var valueFrom = function (e) {
      var r = track.getBoundingClientRect();
      return clamp01fb(1 - (e.clientY - r.top) / Math.max(1, r.height));
    };
    track.addEventListener('pointerdown', function (e) {
      if (mainReady() || pid !== null) return;
      pid = e.pointerId;
      try { track.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      e.preventDefault();
      fbAnalog[prop] = valueFrom(e); paintFbPedal(trackId, valId, fbAnalog[prop]);
    });
    track.addEventListener('pointermove', function (e) {
      if (mainReady() || e.pointerId !== pid) return;
      fbAnalog[prop] = valueFrom(e); paintFbPedal(trackId, valId, fbAnalog[prop]);
    });
    var release = function (e) {
      if (e.pointerId !== pid) return;
      pid = null; fbAnalog[prop] = 0; paintFbPedal(trackId, valId, 0);
    };
    track.addEventListener('pointerup', release);
    track.addEventListener('pointercancel', release);
    track.addEventListener('lostpointercapture', release);
  }
  bindFbPedal('pedal-throttle', 'throttle-val', 'throttle');
  bindFbPedal('pedal-brake', 'brake-val', 'brake');
  // Keyboard driving (file:// fallback, mirrors main.js initControls keyMap)
  var FB_KEYMAP = { KeyW: 'throttle', KeyI: 'throttle', ArrowUp: 'throttle', KeyS: 'brake', KeyK: 'brake', ArrowDown: 'brake', Space: 'brake', KeyA: 'steerL', KeyJ: 'steerL', ArrowLeft: 'steerL', KeyD: 'steerR', KeyL: 'steerR', ArrowRight: 'steerR' };
  function fbApplyKeys() {
    var has = function (act) { for (var code in fbHeldCodes) { if (fbHeldCodes.hasOwnProperty(code) && FB_KEYMAP[code] === act) return true; } return false; };
    fbKeys.throttle = has('throttle') ? 1 : 0;
    fbKeys.brake = has('brake') ? 1 : 0;
    fbKeys.steer = has('steerL') ? -1 : has('steerR') ? 1 : 0;
  }
  function fbIsEditable(target) { return target instanceof HTMLElement && (target.isContentEditable || target.matches('input,textarea,select')); }
  var fbKeyboardPad = $('keyboard-pad');
  if (fbKeyboardPad) fbKeyboardPad.addEventListener('pointerdown', function () { fbKeyboardPad.focus(); });
  document.addEventListener('keydown', function (e) {
    if (mainReady() || e.ctrlKey || e.altKey || e.metaKey || fbIsEditable(e.target)) return;
    if (fbDriveMode === 'mt' && (e.code === 'KeyQ' || e.code === 'KeyE')) {
      e.preventDefault();
      if (!e.repeat) shiftFbGear(e.code === 'KeyE' ? 1 : -1);
      return;
    }
    var action = FB_KEYMAP[e.code];
    if (!action) return;
    if (e.target instanceof HTMLElement && e.target.closest && e.target.closest('[role="slider"]') && e.code.indexOf('Arrow') === 0) return;
    e.preventDefault();
    fbHeldCodes[e.code] = true; fbApplyKeys();
    if (fbDriveMode !== 'demo') paintFbWheel(fbAnalog.steer !== 0 ? fbAnalog.steer : fbKeys.steer);
  });
  document.addEventListener('keyup', function (e) {
    if (mainReady() || fbIsEditable(e.target)) return;
    if (!FB_KEYMAP[e.code]) return;
    e.preventDefault();
    delete fbHeldCodes[e.code]; fbApplyKeys();
    if (fbDriveMode !== 'demo') paintFbWheel(fbAnalog.steer !== 0 ? fbAnalog.steer : fbKeys.steer);
  });
  window.addEventListener('blur', function () { fbHeldCodes = {}; fbApplyKeys(); });
  var fbScrub = $('telemetry-scrubber');
  if (fbScrub) fbScrub.addEventListener('input', function () {
    if (mainReady()) return;
    fbReplay.ratio = fbClamp(Number(fbScrub.value) / 1000, 0, 1);
    fbSetReplayPlaying(false);
    var s2 = fbPaintReplayCursor(); fbDrawChart(); if (s2) fbDrawGhost(s2);
  });
  paintIgnition();
  paintTuning();
  setDriveMode('demo');
  refreshFbSampleRun(); fbPaintReplayCursor(); fbPaintRecorderUI(); fbDrawChart(); fbPaintPerf();
  paintFbWheel(0);
  paintFbPedal('pedal-throttle', 'throttle-val', 0);
  paintFbPedal('pedal-brake', 'brake-val', 0);
  paintFbMeters(0, 0);
  var initialScene = document.body.dataset.scene || 'garage';
  if (SCENES[initialScene]) {
    var fbEl = frontIsFront ? $('scene-bg-front') : $('scene-bg-back');
    if (fbEl) { fbEl.style.backgroundImage = 'url("' + SCENES[initialScene] + '")'; fbEl.classList.add('is-visible'); }
  }
  document.querySelectorAll('.map-scene-card[data-scene="' + initialScene + '"]').forEach(function (c) { c.classList.add('is-active'); c.setAttribute('aria-pressed', 'true'); });
  drawFallbackTrack();
  if (store.get('apex-garage-collapsed') === '0') setGarage(true);
})();
