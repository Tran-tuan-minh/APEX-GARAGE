// main.js — composition root (rAF 60fps, input, car switch, ignition)
import { CarEngine, CAR_PROFILES, registerCarProfile, stockTuningFor, tireCompoundFor, trackConditionFor } from './physics.js';
import { AudioEngine } from './audio.js';
import { Telemetry } from './telemetry.js';
import { createRunRecorder, createPerformanceTracker, computeDistanceDelta, runsToCsv, createSampleRun } from './recorder.js';
import { isCockpitToggleKey, cockpitToggleAction, telemetryCsvFilename } from './cockpit.js';
import { createRaceEngineer, createSpeechSpeaker } from './engineer.js';
import { compareThreeCars, bestInRow } from './head2head.js';
import {
  INPUT_SOURCE_LABELS,
  loadInputHubSettings,
  saveInputHubSettings,
  shapeGamepadSteer,
  shapeGamepadPedal,
  firstConnectedGamepad,
  gamepadSupportsRumble,
  createInputSourceTracker,
  rumbleEffectFor,
  selectRumbleEffect,
  tryPlayRumble,
} from './input-hub.js';

function loadVehicleCatalog() {
  const catalogElement = document.getElementById('vehicle-catalog');
  if (!catalogElement) throw new Error('Missing #vehicle-catalog in index.html');
  const entries = JSON.parse(catalogElement.textContent);
  if (!Array.isArray(entries)) throw new TypeError('#vehicle-catalog must contain a JSON array');
  return entries.map((entry) => {
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' ||
      typeof entry.name !== 'string' || !entry.profile || typeof entry.profile !== 'object') {
      throw new TypeError('Each extra vehicle needs id, name, and a physics profile');
    }
    const profile = CAR_PROFILES[entry.id] || registerCarProfile({ ...entry.profile, id: entry.id, name: entry.name });
    return { ...entry, profile };
  });
}

const vehicleCatalog = loadVehicleCatalog();
const engine = new CarEngine('supra');
engine.stopEngine();
try { const s = JSON.parse(localStorage.getItem(`apex-tuning-${engine.carId}`) || 'null'); if (s) engine.applyTuning(s); } catch { /* noop */ }
const audio = new AudioEngine();
const ui = new Telemetry(vehicleCatalog);
const runRecorder = createRunRecorder({});
const performanceTracker = createPerformanceTracker();
ui.computeDelta = (runA, runB) => computeDistanceDelta(runA, runB); // delta at same distance (100 m)
ui.onRegenLevelRequest = () => { if (typeof engine.cycleRegenLevel === 'function') engine.cycleRegenLevel(); };
let compareMode = false;
let selectedRecSlot = 'A';
let refreshRecorderButtons = () => {};
const keys = { throttle: 0, brake: 0, steer: 0 };
const gamepad = { throttle: 0, brake: 0, steer: 0, id: '', shiftUp: false, shiftDown: false, pad: null };
// --- Input Hub state (shared logic in input-hub.js) ---
let inputHubSettings = loadInputHubSettings();
const inputSourceTracker = createInputSourceTracker();
let lastRumbleAt = 0;
function pollGamepad(now = performance.now()) {
  const statusEl = document.getElementById('gamepad-status');
  let gp = null;
  try { gp = firstConnectedGamepad(navigator.getGamepads ? navigator.getGamepads() : []); } catch { gp = null; }
  if (!gp) {
    gamepad.throttle = 0; gamepad.brake = 0; gamepad.steer = 0;
    gamepad.shiftUp = false; gamepad.shiftDown = false; gamepad.pad = null;
    if (gamepad.id) { gamepad.id = ''; showGarageToast('Tay cầm đã ngắt kết nối.'); paintInputHubRumbleStatus(); }
    if (statusEl) { statusEl.textContent = '🎮 Chưa kết nối'; statusEl.classList.remove('on'); }
    return;
  }
  gamepad.pad = gp;
  const btn = (i) => (gp.buttons[i] && gp.buttons[i].pressed) ? (gp.buttons[i].value || 1) : 0;
  // RT (7) ga, LT (6) phanh; fallback nút A/B; lái stick trái X (0) / D-pad 14-15
  gamepad.throttle = shapeGamepadPedal(Math.max(btn(7), btn(0)), inputHubSettings);
  gamepad.brake = shapeGamepadPedal(Math.max(btn(6), btn(1)), inputHubSettings);
  gamepad.steer = shapeGamepadSteer(gp.axes[0] || 0, inputHubSettings) || (btn(15) ? 1 : 0) - (btn(14) ? 1 : 0);
  const up = btn(5) > 0, down = btn(4) > 0;
  if (ignition && driveMode === 'mt' && up && !gamepad.shiftUp) engine.shiftGear(1);
  if (ignition && driveMode === 'mt' && down && !gamepad.shiftDown) engine.shiftGear(-1);
  gamepad.shiftUp = up; gamepad.shiftDown = down;
  const padId = gp.id || 'gamepad';
  if (gamepad.id !== padId) { gamepad.id = padId; showGarageToast(`Đã kết nối tay cầm: ${padId.slice(0, 36)}`); paintInputHubRumbleStatus(); }
  if (statusEl) { statusEl.textContent = '🎮 ' + gamepad.id.slice(0, 36); statusEl.classList.add('on'); }
  if (gamepad.throttle > 0.02 || gamepad.brake > 0.02 || Math.abs(gamepad.steer) > 0.02 || up || down) inputSourceTracker.note('gamepad', now);
}
function maybePlayRumble(now, snap, hasBackfire) {
  if (!inputHubSettings.rumbleEnabled || !gamepad.pad) return;
  const effect = selectRumbleEffect({
    revLimiterCut: Boolean(snap?.revLimiterCut),
    absActive: Boolean(snap?.absActive),
    hasBackfire,
  });
  if (!effect || now - lastRumbleAt < effect.durationMs) return;
  lastRumbleAt = now;
  tryPlayRumble(gamepad.pad, effect);
}
const touch = { throttle: 0, brake: 0, steer: 0 };
const analog = { throttle: 0, brake: 0, steer: 0 }; // dragged cockpit controls (multi-touch safe)
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
let ignition = false;
let startupSequenceTimer = 0;
let driveMode = 'demo';
let demoStartedAt = performance.now();
let syncDriveModeButtons = () => {};
let last = performance.now();
const HISTORY_SIZE = 600;
const history = [];
let historyHead = 0;
function playStartupSequence() {
  window.clearTimeout(startupSequenceTimer);
  document.body.classList.add('startup-sequence');
  startupSequenceTimer = window.setTimeout(() => {
    document.body.classList.remove('startup-sequence');
    startupSequenceTimer = 0;
  }, 1100);
}
function mergeRawInput(now) {
  const throttle = Math.max(keys.throttle, analog.throttle, touch.throttle, gamepad.throttle);
  const brake = Math.max(keys.brake, analog.brake, touch.brake, gamepad.brake);
  let steer = keys.steer;
  if (analog.steer !== 0) steer = analog.steer;
  if (touch.steer !== 0) steer = touch.steer;
  if (gamepad.steer !== 0) steer = gamepad.steer;
  // Active-source tracking (~2s window) for Input Hub + Takeover hint.
  if (keys.throttle || keys.brake || keys.steer) inputSourceTracker.note('keyboard', now);
  if (analog.throttle || analog.brake || analog.steer) inputSourceTracker.note('cockpit', now);
  if (touch.throttle || touch.brake || touch.steer) inputSourceTracker.note('cockpit', now);
  return { throttle, brake, steer };
}
function readInput(now) {
  // pollGamepad runs every frame from loop() (even with ignition off); do not poll again here.
  const { throttle, brake, steer } = mergeRawInput(now);
  if (throttle || brake || steer) {
    // Manual takeover: real input during AUTO DEMO switches to AT so the driver is in control.
    if (driveMode === 'demo') {
      driveMode = 'at';
      engine.setManualMode(false);
      demoStartedAt = now;
      syncDriveModeButtons();
      showGarageToast('🎮 Đã chuyển sang lái tay (AT) — bạn đang điều khiển.');
    }
    return { throttle, brake, steer };
  }
  if (driveMode !== 'demo') return { throttle, brake, steer };
  inputSourceTracker.note('demo', now);
  const phase = ((now - demoStartedAt) / 1000) % 18;
  if (phase < 2) return { throttle: 0.38, brake: 0, steer: 0 };
  if (phase < 7) return { throttle: 1, brake: 0, steer: 0 };
  if (phase < 9) return { throttle: 0, brake: 0.9, steer: 0 };
  if (phase < 13) return { throttle: 0.78, brake: 0, steer: 0.58 };
  if (phase < 14.5) return { throttle: 0.2, brake: 0.45, steer: 0.35 };
  return { throttle: 0.82, brake: 0, steer: -0.62 };
}
function initControls() {
  const keyMap = {
    KeyW: 'throttle',
    KeyI: 'throttle',
    ArrowUp: 'throttle',
    KeyS: 'brake',
    KeyK: 'brake',
    ArrowDown: 'brake',
    Space: 'brake',
    KeyA: 'steerL',
    KeyJ: 'steerL',
    ArrowLeft: 'steerL',
    KeyD: 'steerR',
    KeyL: 'steerR',
    ArrowRight: 'steerR',
  };
  const keyboardPad = document.getElementById('keyboard-pad');
  const held = new Set();
  const isHeld = (action) => Array.from(held).some((code) => keyMap[code] === action);
  const apply = () => {
    keys.throttle = isHeld('throttle') ? 1 : 0;
    keys.brake = isHeld('brake') ? 1 : 0;
    keys.steer = isHeld('steerL') ? -1 : isHeld('steerR') ? 1 : 0;
  };
  if (keyboardPad) keyboardPad.addEventListener('pointerdown', () => keyboardPad.focus());
  const isEditable = (target) => target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input,textarea,select'));
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || isEditable(e.target)) return;
    if (driveMode === 'mt' && (e.code === 'KeyQ' || e.code === 'KeyE')) {
      e.preventDefault();
      if (!e.repeat) engine.shiftGear(e.code === 'KeyE' ? 1 : -1);
      return;
    }
    const action = keyMap[e.code];
    if (!action) return;
    if (e.target instanceof HTMLElement && e.target.closest('[role="slider"]') && e.code.startsWith('Arrow')) return;
    e.preventDefault();
    held.add(e.code);
    apply();
  });
  window.addEventListener('keyup', (e) => {
    if (isEditable(e.target)) return;
    const action = keyMap[e.code];
    if (!action) return;
    e.preventDefault();
    held.delete(e.code);
    apply();
  });
  window.addEventListener('blur', () => { held.clear(); apply(); });
  const bindTouch = (id, prop, val) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); touch[prop] = val; el.setPointerCapture?.(e.pointerId); });
    const off = (e) => { e.preventDefault(); touch[prop] = 0; };
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', () => { touch[prop] = 0; });
  };
  bindTouch('touch-ga', 'throttle', 1);
  bindTouch('touch-phan', 'brake', 1);
  bindTouch('touch-left', 'steer', -1);
  bindTouch('touch-right', 'steer', 1);
  initCockpitControls();
}
// --- Analog cockpit controls: real steering wheel + pedals ---
function initCockpitControls() {
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const wheel = document.getElementById('steering-wheel');
  const steerVal = document.getElementById('steer-val');
  const paintWheel = () => {
    const deg = analog.steer * 540;
    if (wheel) {
      wheel.style.transform = `rotate(${deg}deg)`;
      wheel.setAttribute('aria-valuenow', String(Math.round(deg)));
    }
    if (steerVal) steerVal.textContent = `${Math.round(deg)}°`;
  };
  if (wheel) {
    const angleFrom = (e) => {
      const r = wheel.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const dx = e.clientX - cx, dy = e.clientY - cy;
      let a = Math.atan2(dy, dx) * 180 / Math.PI + 90; // 0 = 12 o'clock
      if (a > 180) a -= 360; else if (a < -180) a += 360;
      return clamp(a / 540, -1, 1);
    };
    let wheelId = null;
    wheel.addEventListener('pointerdown', (e) => {
      if (wheelId !== null) return;
      wheelId = e.pointerId;
      try { wheel.setPointerCapture(e.pointerId); } catch { /* noop */ }
      e.preventDefault();
      analog.steer = angleFrom(e); paintWheel();
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== wheelId) return;
      analog.steer = angleFrom(e); paintWheel();
    });
    const releaseWheel = (e) => {
      if (e.pointerId !== wheelId) return;
      wheelId = null; analog.steer = 0; paintWheel();
    };
    wheel.addEventListener('pointerup', releaseWheel);
    wheel.addEventListener('pointercancel', releaseWheel);
    wheel.addEventListener('lostpointercapture', releaseWheel);
    wheel.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.25 : 0.05;
      if (e.key === 'ArrowLeft') { e.preventDefault(); analog.steer = clamp(analog.steer - step, -1, 1); paintWheel(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); analog.steer = clamp(analog.steer + step, -1, 1); paintWheel(); }
    });
    wheel.addEventListener('keyup', (e) => {
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) { analog.steer = 0; paintWheel(); }
    });
  }
  const paintPedal = (trackId, valId, value) => {
    const track = document.getElementById(trackId);
    const val = document.getElementById(valId);
    if (val) val.textContent = `${Math.round(value * 100)}%`;
    if (!track) return;
    track.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    const fill = track.querySelector('.pedal-fill');
    const pad = track.querySelector('.pedal-pad');
    if (fill) fill.style.height = `${value * 100}%`;
    if (pad) {
      const h = track.clientHeight || 132;
      pad.style.bottom = `${value * (h - 34)}px`;
    }
  };
  const bindPedal = (trackId, valId, prop) => {
    const track = document.getElementById(trackId);
    if (!track) return;
    const valueFrom = (e) => {
      const r = track.getBoundingClientRect();
      return clamp01(1 - (e.clientY - r.top) / r.height);
    };
    let pid = null;
    track.addEventListener('pointerdown', (e) => {
      if (pid !== null) return;
      pid = e.pointerId;
      try { track.setPointerCapture(e.pointerId); } catch { /* noop */ }
      e.preventDefault();
      analog[prop] = valueFrom(e); paintPedal(trackId, valId, analog[prop]);
    });
    track.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      analog[prop] = valueFrom(e); paintPedal(trackId, valId, analog[prop]);
    });
    const release = (e) => {
      if (e.pointerId !== pid) return;
      pid = null; analog[prop] = 0; paintPedal(trackId, valId, 0);
    };
    track.addEventListener('pointerup', release);
    track.addEventListener('pointercancel', release);
    track.addEventListener('lostpointercapture', release);
    track.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.25 : 0.05;
      if (e.key === 'ArrowDown') { e.preventDefault(); analog[prop] = clamp01(analog[prop] + step); paintPedal(trackId, valId, analog[prop]); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); analog[prop] = clamp01(analog[prop] - step); paintPedal(trackId, valId, analog[prop]); }
    });
    track.addEventListener('keyup', (e) => {
      if (['ArrowDown', 'ArrowUp'].includes(e.key)) { analog[prop] = 0; paintPedal(trackId, valId, 0); }
    });
  };
  bindPedal('pedal-throttle', 'throttle-val', 'throttle');
  bindPedal('pedal-brake', 'brake-val', 'brake');
  centerWheelSteer = () => { analog.steer = 0; paintWheel(); paintPedal('pedal-throttle', 'throttle-val', 0); paintPedal('pedal-brake', 'brake-val', 0); };
  paintWheel();
  paintPedal('pedal-throttle', 'throttle-val', analog.throttle);
  paintPedal('pedal-brake', 'brake-val', analog.brake);
}
// --- Cockpit title: ten xe + HP + redline + boost toi da ngay tren buong lai ---

function paintCockpitTitle() {

  const el = document.getElementById('cockpit-car-title');

  const nameEl = document.getElementById('cockpit-car-name');

  const specEl = document.getElementById('cockpit-car-spec');

  const p = engine.profile;

  if (nameEl) nameEl.textContent = p.name;

  if (specEl) {

    const hp = Number.isFinite(p.horsepower) ? p.horsepower + ' HP' : '';

    const redline = p.maxRPM ? 'Redline ' + Math.round(p.maxRPM).toLocaleString('vi-VN') + ' RPM' : '';

    let boost = '';

    if (p.engineType === 'ICE-TURBO') boost = 'Boost tối đa ' + (p.boostMax ?? 0).toFixed(1).replace('.', ',') + ' bar';

    else if (p.engineType === 'ICE-NA') boost = 'Boost 0 bar (NA)';

    specEl.textContent = [hp, redline, boost].filter(Boolean).join(' · ');

  }

  if (el) el.setAttribute('aria-label', 'Xe dang lai: ' + p.name);

}

// --- Boi canh toan trang (cross-fade 2 lop fixed) ---

const SCENE_IMAGES = {

  shibuya: 'assets/tokyo.jpg',

  fuji: 'assets/fuji.jpg',

  irohazaka: 'assets/touge.jpg',

  garage: 'assets/fuji-pagoda.jpg',

};

const mapPreloaded = new Set();

function preloadScene(sceneId) {

  const src = SCENE_IMAGES[sceneId];

  if (!src || mapPreloaded.has(sceneId)) return;

  mapPreloaded.add(sceneId);

  const img = new Image();

  img.src = src;

}

function syncGarageActive(carId) {

  document.querySelectorAll('.garage-car-card[data-garage-car]').forEach((card) => {

    const active = card.dataset.garageCar === carId;

    card.classList.toggle('is-active', active);

    card.setAttribute('aria-pressed', String(active));

    const badge = card.querySelector('.garage-active-label');

    if (badge) badge.hidden = !active;

  });

}

let selectVehicle = (carId) => { /* replaced by initCarSwitch */ };

const SCENE_LABELS = Object.freeze({
  shibuya: 'Shibuya Scramble Crossing',
  fuji: 'Núi Phú Sĩ',
  irohazaka: 'Đường đèo Irohazaka',
  garage: 'Garage',
});
const CLUSTER_SKIN_LABELS = Object.freeze({
  amber: 'JDM AMBER ANALOG',
  nismo: 'NISMO DIGITAL MFD',
  motec: 'MOTEC RACE DASH',
});
let garageToastTimer = null;
function showGarageToast(message) {
  const toast = document.getElementById('garage-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  if (garageToastTimer) clearTimeout(garageToastTimer);
  garageToastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
}
function initClusterTheme() {
  const KEY = 'apex-cluster-theme';
  let theme = 'amber';
  try { theme = localStorage.getItem(KEY) || 'amber'; } catch { /* noop */ }
  if (!['amber', 'nismo', 'motec'].includes(theme)) theme = 'amber';
  const btns = document.querySelectorAll('[data-cluster-theme]');
  const paint = () => {
    document.body.dataset.theme = theme;
    btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.clusterTheme === theme)));
    const skinLabel = document.getElementById('cluster-skin-label');
    if (skinLabel) skinLabel.textContent = CLUSTER_SKIN_LABELS[theme] || CLUSTER_SKIN_LABELS.amber;
  };
  btns.forEach((b) => b.addEventListener('click', () => {
    theme = b.dataset.clusterTheme;
    try { localStorage.setItem(KEY, theme); } catch { /* private mode */ }
    paint();
  }));
  paint();
}
// --- Restored verbatim from index.html.bak Phase 5 (garage drawer + gallery details) ---
const galleryDetails = Object.freeze({
  r34: {
    title: 'Nissan Skyline GT-R R34 V-Spec II',
    summary: 'Thế hệ GT-R cuối cùng mang tên Skyline trước khi Nissan chuyển sang dòng GT-R độc lập. R34 kết hợp động cơ tăng áp với hệ dẫn động bốn bánh hiệu năng cao.',
    facts: [
      ['Thời gian sản xuất', '1999–2002'],
      ['Động cơ', 'RB26DETT, 2.6L I6 twin-turbo'],
      ['Dẫn động', 'Bốn bánh ATTESA E-TS'],
      ['Điểm nhận diện', 'Hộp số sàn 6 cấp; V-Spec II có nâng cấp khí động học'],
    ],
    sources: [['Nissan Skyline GT-R', 'https://en.wikipedia.org/wiki/Nissan_Skyline_GT-R']],
  },
  supra: {
    title: 'Toyota Supra MK4 (A80)',
    summary: 'Huyền thoại JDM dùng động cơ 2JZ-GTE twin-turbo thẳng hàng, nổi tiếng nhờ độ bền và tiềm năng độ công suất lớn.',
    facts: [
      ['Thời gian sản xuất', '1993–2002 (A80)'],
      ['Động cơ', '2JZ-GTE 3.0L I6 twin-turbo'],
      ['Hộp số', 'Sàn 6 cấp (6MT) trên bản Turbo'],
      ['Điểm nhận diện', 'Cánh gió sau lớn, đèn hậu tròn và thân xe cơ bắp'],
    ],
    sources: [['Toyota Supra', 'https://en.wikipedia.org/wiki/Toyota_Supra']],
  },
  nsx: {
    title: 'Honda NSX (NA1)',
    summary: 'Siêu xe Nhật Bản với động cơ V6 đặt giữa, khung nhôm và cảm giác lái chính xác — đối thủ trực tiếp của Ferrari thời kỳ đầu.',
    facts: [
      ['Thời gian sản xuất', '1990–2005 (NA1/NA2)'],
      ['Động cơ', 'C30A 3.0L V6 hút khí tự nhiên (NA1)'],
      ['Bố trí', 'Động cơ đặt giữa, dẫn động cầu sau'],
      ['Điểm nhận diện', 'Thân nhôm nguyên khối, đèn pop-up đời đầu'],
    ],
    sources: [['Honda NSX', 'https://en.wikipedia.org/wiki/Honda_NSX']],
  },
  rivals: {
    title: 'Nissan Skyline GT-R & Toyota Supra',
    summary: 'Hai biểu tượng Nhật Bản thường được đặt cạnh nhau: GT-R ưu tiên độ bám đường với AWD, còn Supra A80 là coupe cầu sau nổi tiếng với động cơ 2JZ.',
    facts: [
      ['Skyline GT-R', 'R34 · RB26DETT 2.6L twin-turbo · AWD'],
      ['Supra A80', '1993–2002 · 2JZ-GTE 3.0L twin-turbo · RWD'],
      ['Điểm chung', 'Động cơ tăng áp sáu xi-lanh thẳng hàng và cộng đồng độ xe lớn'],
    ],
    sources: [
      ['Nissan Skyline GT-R', 'https://en.wikipedia.org/wiki/Nissan_Skyline_GT-R'],
      ['Toyota Supra', 'https://en.wikipedia.org/wiki/Toyota_Supra'],
    ],
  },
  rx7: {
    title: 'Mazda RX-7 FD3S',
    summary: 'Thế hệ RX-7 thứ ba dùng động cơ rotary nhỏ gọn đặt trước và bố trí cầu sau, tạo nên chiếc coupe thể thao cân bằng, nhẹ.',
    facts: [
      ['Thời gian sản xuất', 'FD3S: 1991–2002'],
      ['Động cơ', '13B-REW rotary hai rotor'],
      ['Tăng áp', 'Twin-turbo tuần tự trên bản turbo'],
      ['Dẫn động', 'Cầu sau (FR)'],
    ],
    sources: [['Mazda RX-7', 'https://en.wikipedia.org/wiki/Mazda_RX-7']],
  },
  s15: {
    title: 'Nissan Silvia S15',
    summary: 'Silvia S15 là coupe thể thao cầu sau thuộc thế hệ cuối của dòng Silvia, được yêu thích trong văn hóa drift nhờ kích thước gọn và khả năng tùy chỉnh.',
    facts: [
      ['Thời gian sản xuất', '1999–2002'],
      ['Phiên bản Spec-R', 'SR20DET 2.0L turbo'],
      ['Bố trí', 'Động cơ trước, dẫn động cầu sau'],
      ['Lưu ý', 'Spec-S dùng động cơ hút khí tự nhiên; cấu hình tùy phiên bản'],
    ],
    sources: [['Nissan Silvia', 'https://en.wikipedia.org/wiki/Nissan_Silvia']],
  },
  f1: {
    title: 'Formula V10',
    summary: 'Xe đua công thức một động cơ V10 nạp khí tự nhiên vòng tua 18.500 RPM, cánh gió chủ động DRS mở từ 200 km/h giúp giảm lực cản trên đoạn thẳng.',
    facts: [
      ['Động cơ', '3.0L V10 hút khí tự nhiên'],
      ['Vòng tua tối đa', '18.500 RPM'],
      ['Công suất', '950 HP'],
      ['DRS', 'Mở từ 200 km/h khi ga > 10%'],
    ],
    sources: [['Formula One', 'https://en.wikipedia.org/wiki/Formula_One']],
  },
  ae86: {
    title: 'Toyota AE86 Sprinter Trueno',
    summary: 'AE86 là biến thể thể thao cầu sau của Corolla thế hệ E80. Trueno thường được nhận diện bằng cụm đèn pop-up; Levin dùng đèn trước cố định.',
    facts: [
      ['Thời gian sản xuất', '1983–1987'],
      ['Động cơ tiêu biểu', '4A-GE 1.6L DOHC'],
      ['Dẫn động', 'Cầu sau (FR)'],
      ['Di sản', 'Nổi tiếng trong đua xe đường núi và văn hóa đại chúng Nhật Bản'],
    ],
    sources: [['Toyota Corolla E80', 'https://en.wikipedia.org/wiki/Toyota_Corolla_(E80)']],
  },
  shibuya: {
    title: 'Shibuya Scramble Crossing',
    summary: 'Nằm cạnh ga Shibuya ở Tokyo, giao lộ nổi tiếng này cho phép người đi bộ băng qua nhiều hướng cùng lúc khi đèn tín hiệu chuyển.',
    facts: [
      ['Địa điểm', 'Quận Shibuya, Tokyo, Nhật Bản'],
      ['Đặc trưng', 'Nhiều lối sang đường giao nhau'],
      ['Điểm gần đó', 'Ga Shibuya và tượng chó Hachiko'],
      ['Không khí', 'Màn hình lớn, biển hiệu và dòng người tạo nên cảnh đêm đặc trưng'],
    ],
    sources: [['Shibuya Crossing', 'https://en.wikipedia.org/wiki/Shibuya_Crossing']],
  },
  fuji: {
    title: 'Núi Phú Sĩ (Mount Fuji)',
    summary: 'Núi lửa dạng tầng nằm giữa hai tỉnh Yamanashi và Shizuoka, là ngọn núi cao nhất Nhật Bản và một biểu tượng văn hóa của đất nước.',
    facts: [
      ['Độ cao', '3.776 m'],
      ['Vị trí', 'Ranh giới tỉnh Yamanashi và Shizuoka'],
      ['Di sản', 'Được UNESCO ghi danh là Di sản Thế giới năm 2013'],
      ['Cảnh trong ảnh', 'Hồ Kawaguchi là một trong các hồ Phú Sĩ ở chân núi'],
    ],
    sources: [['Mount Fuji', 'https://en.wikipedia.org/wiki/Mount_Fuji']],
  },
  yabitsu: {
    title: 'Đèo Yabitsu (Yabitsu Tōge)',
    summary: 'Tōge (峠) nghĩa là đèo hoặc đường vượt núi trong tiếng Nhật. Yabitsu là một đèo ở tỉnh Kanagawa; ảnh giới thiệu khung cảnh đường núi quanh co thường thấy ở Nhật Bản.',
    facts: [
      ['Tên tiếng Nhật', 'ヤビツ峠 (Yabitsu Tōge)'],
      ['Địa điểm', 'Tỉnh Kanagawa, Nhật Bản'],
      ['Đặc trưng', 'Đường đèo núi với nhiều đoạn cua'],
      ['Thuật ngữ', '“Tōge” có nghĩa là đèo / đường vượt núi'],
    ],
    sources: [['Yabitsu Pass (Japanese)', 'https://ja.wikipedia.org/wiki/%E3%83%A4%E3%83%93%E3%83%84%E5%B3%A0']],
  },
});

function initGalleryDetails() {
  const gallery = document.getElementById('jdm-gallery');
  const dialog = document.getElementById('gallery-detail-dialog');
  const closeButton = document.getElementById('close-gallery-detail');
  const title = document.getElementById('gallery-detail-title');
  const image = document.getElementById('gallery-detail-image');
  const summary = document.getElementById('gallery-detail-summary');
  const facts = document.getElementById('gallery-detail-facts');
  const sources = document.getElementById('gallery-detail-sources');
  if (!gallery || !dialog || !closeButton || !title || !image || !summary || !facts || !sources) {
    console.error('Gallery details could not initialize: required dialog elements are missing.');
    return;
  }
  gallery.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const trigger = event.target.closest('.gallery-image-button[data-gallery-id]');
    if (!trigger || !gallery.contains(trigger)) return;
    const detail = galleryDetails[trigger.dataset.galleryId];
    if (!detail) {
      console.error(`Gallery details are missing for "${trigger.dataset.galleryId}".`);
      return;
    }
    const sourceImage = trigger.querySelector('img');
    title.textContent = detail.title;
    summary.textContent = detail.summary;
    image.src = sourceImage?.currentSrc || sourceImage?.src || '';
    image.alt = sourceImage?.alt || detail.title;
    facts.replaceChildren(...detail.facts.map(([label, value]) => {
      const row = document.createElement('li');
      const name = document.createElement('strong');
      const description = document.createElement('span');
      name.textContent = label;
      description.textContent = value;
      row.append(name, description);
      return row;
    }));
    sources.replaceChildren(...detail.sources.map(([label, href]) => {
      const link = document.createElement('a');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = `Nguồn: ${label}`;
      return link;
    }));
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });
  closeButton.addEventListener('click', () => dialog.close?.());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dialog.close();
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
    }
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close?.();
  });
}

function initGarageMaps() {
  const gallery = document.getElementById('jdm-gallery');
  const toggleBtn = document.getElementById('garage-toggle');
  if (!gallery) return;
  const carCards = gallery.querySelectorAll('.garage-car-card[data-garage-car]');
  const sceneCards = gallery.querySelectorAll('.map-scene-card[data-scene]');
  const bgBack = document.getElementById('scene-bg-back');
  const bgFront = document.getElementById('scene-bg-front');
  let frontIsFront = true;
  const applyScene = (sceneId) => {
    const src = SCENE_IMAGES[sceneId] || '';
    document.body.dataset.scene = sceneId || 'garage';
    sceneCards.forEach((card) => {
      const active = (card.dataset.scene || 'garage') === (sceneId || 'garage');
      card.classList.toggle('is-active', active);
      card.setAttribute('aria-pressed', String(active));
    });
    if (!bgBack || !bgFront) return;
    const showEl = frontIsFront ? bgFront : bgBack;
    const hideEl = frontIsFront ? bgBack : bgFront;
    showEl.style.backgroundImage = src ? 'url("' + src + '")' : 'none';
    showEl.classList.add('is-visible');
    hideEl.classList.remove('is-visible');
    frontIsFront = !frontIsFront;
  };
  sceneCards.forEach((card) => {
    preloadScene(card.dataset.scene);
    card.addEventListener('click', () => applyScene(card.dataset.scene || 'garage'));
  });
  // Thu/mo thanh bang nut mep duoi man hinh (nho trang thai localStorage).
  const COLLAPSE_KEY = 'apex-garage-collapsed';
  const backdrop = document.getElementById('garage-backdrop');
  const paintToggle = () => {
    const isOpen = gallery.classList.contains('is-open');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', String(isOpen));
      toggleBtn.textContent = isOpen ? '🏁 JDM Garage & Maps ▼ Thu gọn' : '🏁 Mở Garage & Bản đồ ▲';
    }
    backdrop?.classList.toggle('show', isOpen);
    document.body.classList.toggle('garage-open', isOpen);
  };
  const setOpen = (open) => {
    gallery.classList.toggle('is-open', open);
    gallery.classList.remove('is-collapsed');
    try { localStorage.setItem(COLLAPSE_KEY, open ? '0' : '1'); } catch { /* private mode */ }
    paintToggle();
  };
  let startOpen = false;
  try { startOpen = localStorage.getItem(COLLAPSE_KEY) === '0'; } catch { /* noop */ }
  setOpen(startOpen);
  if (toggleBtn) toggleBtn.addEventListener('click', () => setOpen(!gallery.classList.contains('is-open')));
  backdrop?.addEventListener('click', () => setOpen(false));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && gallery.classList.contains('is-open')) setOpen(false); });
  applyScene(document.body.dataset.scene || 'garage');
  carCards.forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.garage-detail-btn')) return;
      selectVehicle(card.dataset.garageCar);
    });
    card.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('.garage-detail-btn')) {
        e.preventDefault(); selectVehicle(card.dataset.garageCar);
      }
    });
  });
  gallery.querySelectorAll('.garage-detail-btn[data-detail-car]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const detail = galleryDetails[btn.dataset.detailCar];
      const dialog = document.getElementById('gallery-detail-dialog');
      if (!detail || !dialog) return;
      document.getElementById('gallery-detail-title').textContent = detail.title;
      document.getElementById('gallery-detail-summary').textContent = detail.summary;
      const imgEl = document.getElementById('gallery-detail-image');
      const imgMap = { supra: 'assets/supra.jpg', r34: 'assets/skyline-r34.jpg', rx7: 'assets/rx7.jpg', s15: 'assets/silvia.jpg', ae86: 'assets/ae86.jpg', nsx: 'assets/supra.jpg' };
      imgEl.src = imgMap[btn.dataset.detailCar] || 'assets/supra.jpg';
      imgEl.alt = detail.title;
      document.getElementById('gallery-detail-facts').replaceChildren(...detail.facts.map(([label, value]) => {
        const row = document.createElement('li');
        const name = document.createElement('strong'); const description = document.createElement('span');
        name.textContent = label; description.textContent = value; row.append(name, description); return row;
      }));
      document.getElementById('gallery-detail-sources').replaceChildren(...detail.sources.map(([label, href]) => {
        const link = document.createElement('a'); link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = `Nguồn: ${label}`; return link;
      }));
      if (!imgEl.getAttribute('src')) imgEl.src = 'assets/supra.jpg';
      if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    });
  });
}


function initCarSwitch() {
  const selector = document.getElementById('car-selector');
  // Buttons ship as static markup in index.html (visible even before/without
  // module load). Reuse them by data-car; only create any missing ones for
  // cars added to #vehicle-catalog later (e.g. via #vehicle-profile-example).
  const existing = new Set(
    [...selector.querySelectorAll('button[data-car]')].map((b) => b.dataset.car),
  );
  vehicleCatalog.forEach((car) => {
    if (existing.has(car.id)) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.car = car.id;
    button.textContent = car.label || car.name;
    if (car.profile.accentColor) button.style.setProperty('--car-accent', car.profile.accentColor);
    selector.appendChild(button);
  });
  const buttons = document.querySelectorAll('#car-selector button[data-car]');
  const setActive = (carId) => {
    buttons.forEach((b) => b.classList.toggle('active', b.dataset.car === carId));
    ui.setCar(carId, engine.profile);
  };
  selectVehicle = (carId) => {
    if (!carId) return;
    engine.switchCar(carId);
    if (ignition) {
      engine.startEngine();
      playStartupSequence();
    } else {
      engine.stopEngine();
    }
    if (driveMode === 'mt' && engine.profile.engineType === 'EV') driveMode = 'at';
    engine.setManualMode(driveMode === 'mt');
    syncDriveModeButtons();
    applyStoredTuning(carId);
    syncTuningSliders();
    audio.setCar(carId, engine.profile);
    syncSoundProfileButtons();
    setActive(carId);
    syncGarageActive(carId);
    paintCockpitTitle();
    renderPerformanceBox();
    refreshSampleRun();
    paintReplayCursor();
    showGarageToast(`Đã nạp cấu hình: ${engine.profile.name}`);
  };
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => selectVehicle(btn.dataset.car));
  });


  setActive(engine.carId);
  syncGarageActive(engine.carId);
  paintCockpitTitle();
}
function initIgnition() {
  const btn = document.getElementById('ignition');
  // paint() only renders state — it must never start the engine. (Auto-start
  // here made the OFF click bounce straight back ON while in AUTO DEMO, and
  // left the boot state ON, breaking the ignition toggle contract.)
  // Engine start on demo entry lives in initDriveMode()'s click handler.
  const paint = () => {
    btn.textContent = ignition ? 'Ignition ON — tắt máy' : 'Ignition OFF — nổ máy';
    btn.setAttribute('aria-pressed', String(ignition));
    btn.classList.toggle('on', ignition);
    document.body.classList.toggle('engine-on', ignition);
  };
  btn.addEventListener('click', () => {
    ignition = !ignition;
    if (ignition) {
      audio.init();
      if (typeof engine.startEngine === 'function') engine.startEngine();
      playStartupSequence();
    } else {
      window.clearTimeout(startupSequenceTimer);
      startupSequenceTimer = 0;
      document.body.classList.remove('startup-sequence');
      audio.stop();
      if (typeof engine.stopEngine === 'function') engine.stopEngine();
    }
    paint();
    paintReplayCursor(); // sample is ready even before first REC RUN
  });
  paint();
}
function initImageFallback() {
  // CSP-safe 3-layer fallback: primary -> data-fallback -> assets/supra.jpg -> hide <img>.
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLImageElement)) return;
    const fb = t.dataset.fallback;
    if (fb && !t.src.endsWith(fb)) { t.src = fb; return; }
    if (!t.dataset.fallbackDone && !t.src.endsWith('assets/supra.jpg')) {
      t.dataset.fallbackDone = '1'; t.src = 'assets/supra.jpg'; return;
    }
    t.classList.add('img-failed');
  }, true);
}
// --- Garage tuning (per-car, persisted in localStorage) ---
const TUNING_KEY = (carId) => `apex-tuning-${carId}`;
function loadTuning(carId) {
  try {
    const raw = localStorage.getItem(TUNING_KEY(carId));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveTuning(carId) {
  try { localStorage.setItem(TUNING_KEY(carId), JSON.stringify(engine.tuning)); } catch { /* private mode */ }
}
function applyStoredTuning(carId) {
  const saved = loadTuning(carId);
  if (saved) engine.applyTuning(saved);
  else engine.applyStockPreset(); // JDM Legends car selected -> factory stock tuning
}
let syncTuningSliders = () => {};
function initTuning() {
  const dialog = document.getElementById('tuning-dialog');
  const openBtn = document.getElementById('tuning-toggle');
  if (!dialog || !openBtn) return;
  const sliders = {
    boostBar: document.getElementById('tuning-boost'),
    finalDrive: document.getElementById('tuning-finaldrive'),
    downforce: document.getElementById('tuning-downforce'),
  };
  const outputs = {
    boostBar: document.getElementById('tuning-boost-val'),
    finalDrive: document.getElementById('tuning-finaldrive-val'),
    downforce: document.getElementById('tuning-downforce-val'),
  };
  const carLabel = document.getElementById('tuning-car-name');
  const fmt = {
    boostBar: (v) => `${v.toFixed(1)} Bar`,
    finalDrive: (v) => v.toFixed(2),
    downforce: (v) => `${Math.round(v)}%`,
  };
  const tireBtns = Array.from(document.querySelectorAll('.tuning-tire-btn[data-tire-type]'));
  const tireVal = document.getElementById('tuning-tire-val');
  const fdMode = document.getElementById('tuning-finaldrive-mode');
  const paintTuningExtras = () => {
    const stock = stockTuningFor(engine.profile);
    if (fdMode) {
      fdMode.textContent = engine.isStockTuning() ? 'Stock'
        : engine.tuning.finalDrive < stock.finalDrive ? 'Long Gear'
        : engine.tuning.finalDrive > stock.finalDrive ? 'Short Gear' : 'Stock';
    }
    tireBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.tireType === engine.tuning.tireType));
    });
    if (tireVal) tireVal.textContent = tireCompoundFor(engine.tuning.tireType).label;
    paintTuningPreview();
  };
  syncTuningSliders = () => {
    for (const key of Object.keys(sliders)) {
      const v = engine.tuning[key];
      if (sliders[key]) sliders[key].value = String(v);
      if (outputs[key]) outputs[key].textContent = fmt[key](v);
    }
    if (carLabel) carLabel.textContent = engine.profile.name;
    const boostRow = document.getElementById('tuning-boost-row');
    if (boostRow) boostRow.hidden = engine.profile.engineType !== 'ICE-TURBO';
    paintTuningExtras();
  };
  for (const key of Object.keys(sliders)) {
    const el = sliders[key];
    if (!el) continue;
    el.addEventListener('input', () => {
      engine.applyTuning({ [key]: Number(el.value) });
      if (outputs[key]) outputs[key].textContent = fmt[key](engine.tuning[key]);
      if (key === 'finalDrive') paintTuningExtras();
      else paintTuningPreview();
      saveTuning(engine.carId);
    });
  }
  tireBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      engine.applyTuning({ tireType: btn.dataset.tireType });
      if (tireVal) tireVal.textContent = tireCompoundFor(engine.tuning.tireType).label;
      paintTuningExtras();
      saveTuning(engine.carId);
    });
  });
  const resetBtn = document.getElementById('tuning-reset');
  if (resetBtn) resetBtn.addEventListener('click', () => {
    engine.applyStockPreset();
    try { localStorage.removeItem(TUNING_KEY(engine.carId)); } catch { /* noop */ }
    syncTuningSliders();
  });
  openBtn.addEventListener('click', () => {
    syncTuningSliders();
    // Non-modal drawer: driver keeps steering/pedals live while tuning.
    if (dialog.open) { dialog.close(); return; }
    if (typeof dialog.show === 'function') dialog.show();
    else dialog.setAttribute('open', '');
  });
  const closeBtn = document.getElementById('close-tuning');
  if (closeBtn) closeBtn.addEventListener('click', () => dialog.close?.());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close?.(); });
  syncTuningSliders();
}
const DELTA_TARGET_M = 100;
// TIME DELTA at the SAME distance (100 m): B vs A. Negative = B covered 100 m sooner (faster).
function computeRunDeltaA(runA, runB) {
  return runA && runB ? computeDistanceDelta(runA, runB, DELTA_TARGET_M) : null;
}
function formatDeltaText(delta) {
  if (delta == null || !Number.isFinite(delta)) return '--';
  const sign = delta > 0 ? '+' : '';
  const word = delta < -0.005 ? ' FASTER' : delta > 0.005 ? ' SLOWER' : '';
  return `${sign}${delta.toFixed(2)}s${word}`;
}
function updateDeltaBadge() {
  const badge = document.getElementById('time-delta-value');
  if (!badge) return;
  const runA = runRecorder.getRun('A');
  const runB = runRecorder.getRun('B');
  const delta = computeRunDeltaA(runA, runB);
  const badgeText = formatDeltaText(delta);
  if (badge.textContent !== badgeText) badge.textContent = badgeText;
  badge.classList.toggle('faster', delta != null && delta < -0.005);
  badge.classList.toggle('slower', delta != null && delta > 0.005);
}
function slotSummary(run, emptyText) {
  if (!run) return emptyText;
  const dist = Number.isFinite(run.totalDistanceM) ? run.totalDistanceM : 0;
  const top = Number.isFinite(run.topSpeedKmh) ? run.topSpeedKmh : 0;
  return `${dist.toFixed(0)}m · ${top.toFixed(0)}km/h`;
}
function updateSlots() {
  const elA = document.getElementById('slot-a-info');
  const elB = document.getElementById('slot-b-info');
  const textA = slotSummary(runRecorder.getRun('A'), 'Chưa ghi');
  const textB = slotSummary(runRecorder.getRun('B'), 'Chưa ghi');
  if (elA && elA.textContent !== textA) elA.textContent = textA;
  if (elB && elB.textContent !== textB) elB.textContent = textB;
}
function renderPerformanceBox() {
  const record = performanceTracker.bestRuns().find((result) => result.carId === engine.carId);
  const name = document.getElementById('performance-car-name');
  const zeroTo100 = document.getElementById('performance-zero-to-100');
  const hundredTo200 = document.getElementById('performance-hundred-to-200');
  const quarterMile = document.getElementById('performance-quarter-mile');
  const trapSpeed = document.getElementById('performance-trap-speed');
  if (name) name.textContent = engine.profile.name;
  if (zeroTo100) zeroTo100.textContent = record?.zeroTo100 ? `${record.zeroTo100.timeS.toFixed(2)} s` : '--';
  if (hundredTo200) hundredTo200.textContent = record?.hundredTo200 ? `${record.hundredTo200.timeS.toFixed(2)} s` : '--';
  if (quarterMile) quarterMile.textContent = record?.quarterMile ? `${record.quarterMile.timeS.toFixed(2)} s` : '--';
  if (trapSpeed) trapSpeed.textContent = record?.quarterMile ? `Trap ${record.quarterMile.trapSpeedKmh.toFixed(1)} km/h` : 'Trap -- km/h';
}
function exportRunsCsv() {
  const pairs = runRecorder.runs().map((run) => [run.label, run]);
  if (!pairs.length) return false;
  const tuningConfig = engine.tuning.boostBar > 0.8 ? 'Tuned' : 'Stock';
  const csv = runsToCsv(pairs, {
    carName: engine.profile.name, tuningConfig, runsOnly: false,
    performanceRecords: performanceTracker.bestRuns(),
  });
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = telemetryCsvFilename(engine.carId);
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
  return true;
}
function initRunRecorder() {
  const recBtn = document.getElementById('rec-run-btn');
  const exportBtn = document.getElementById('export-csv-btn');
  const compareBtn = document.getElementById('compare-btn');
  const clearBtn = document.getElementById('clear-slots-btn');
  const slotAButton = document.getElementById('rec-slot-a-btn');
  const slotBButton = document.getElementById('rec-slot-b-btn');
  const recLabelEl = document.getElementById('rec-label'); // cached once — no querySelector @60fps
  const hasRecUI = Boolean(recBtn && exportBtn);
  let lastRecLabel = null;
  const paint = () => {
    const recording = runRecorder.isRecording();
    const runs = runRecorder.runs();
    const both = Boolean(runRecorder.getRun('A') && runRecorder.getRun('B'));
    for (const [button, slot] of [[slotAButton, 'A'], [slotBButton, 'B']]) {
      if (!button) continue;
      button.setAttribute('aria-pressed', String(selectedRecSlot === slot));
      button.disabled = recording;
    }
    // REC button: blinking dot lives in markup (<span class="rec-dot">), so only the
    // label span is updated — and only when the 0.1s readout actually changes (@60fps-safe).
    if (recBtn) {
      const label = recording
        ? `REC RUN ${(runRecorder.remainingMs() / 1000).toFixed(1)}s`
        : 'REC RUN (10s)';
      if (recording && label === lastRecLabel) return; // countdown tenth unchanged — skip all DOM work
      lastRecLabel = label;
      const labelEl = recLabelEl;
      if (labelEl) { if (labelEl.textContent !== label) labelEl.textContent = label; }
      else if (recBtn.textContent !== label) recBtn.textContent = label;
      recBtn.setAttribute('aria-pressed', String(recording));
      recBtn.classList.toggle('recording', recording);
      recBtn.disabled = recording;
    }
    if (exportBtn) exportBtn.disabled = runs.length === 0;
    if (compareBtn) {
      compareBtn.disabled = !both;
      compareBtn.classList.toggle('active', compareMode && both);
      compareBtn.setAttribute('aria-pressed', String(compareMode && both));
    }
    if (clearBtn) clearBtn.disabled = runs.length === 0 && !recording && performanceTracker.bestRuns().length === 0;
    updateSlots();
    updateDeltaBadge();
  };
  refreshRecorderButtons = paint;
  if (!hasRecUI) return; // older markup without REC controls — badges updated elsewhere
  recBtn.addEventListener('click', () => {
    if (runRecorder.isRecording()) return;
    runRecorder.start(engine.carId, selectedRecSlot);
    paint();
  });
  if (slotAButton) slotAButton.addEventListener('click', () => { selectedRecSlot = 'A'; paint(); paintReplayCursor(); });
  if (slotBButton) slotBButton.addEventListener('click', () => { selectedRecSlot = 'B'; paint(); paintReplayCursor(); });
  exportBtn.addEventListener('click', () => { exportRunsCsv(); });
  const resetBestBtn = document.getElementById('reset-best-btn');
  if (resetBestBtn) resetBestBtn.addEventListener('click', () => {
    performanceTracker.clear();
    renderPerformanceBox();
    showGarageToast('Đã xóa kỷ lục tăng tốc của xe đang chọn.');
    paint();
  });
  if (compareBtn) compareBtn.addEventListener('click', () => {
    if (!runRecorder.getRun('A') || !runRecorder.getRun('B')) return;
    compareMode = !compareMode;
    document.getElementById('telemetry')?.classList.toggle('compare-on', compareMode);
    paint();
  });
  if (clearBtn) clearBtn.addEventListener('click', () => {
    runRecorder.clear();
    performanceTracker.clear();
    selectedRecSlot = 'A';
    renderPerformanceBox();
    compareMode = false;
    document.getElementById('telemetry')?.classList.remove('compare-on');
    paint();
    paintReplayCursor(); // sample is the replay source again after CLEAR
  });
  updateDeltaBadge();
  updateSlots();
  paint();
}
// --- SimHub Full Cockpit Mode: focused gauges + native fullscreen (phone/tablet trước vô-lăng) ---
let fullCockpitActive = false;
function initFullCockpit() {
  const btn = document.getElementById('full-cockpit-btn');
  const exitBtn = document.getElementById('exit-cockpit-btn');
  const cockpit = document.getElementById('cockpit');
  if (!cockpit) return;
  const paint = () => {
    document.body.classList.toggle('full-cockpit', fullCockpitActive);
    if (btn) {
      btn.textContent = fullCockpitActive ? 'Thoát Cockpit Mode' : 'SIMHUB COCKPIT MODE';
      btn.setAttribute('aria-pressed', String(fullCockpitActive));
    }
    if (exitBtn) exitBtn.setAttribute('aria-pressed', String(fullCockpitActive));
    // Canvas bitmap follows its CSS box; force a redraw at the new size on enter/exit.
    requestAnimationFrame(() => { ui.lastTrackProgress = -1; ui.lastTrackSector = -1; ui.cache = {}; });
  };
  const enter = async () => {
    fullCockpitActive = true;
    paint();
    try { await cockpit.requestFullscreen?.(); } catch { /* fullscreen denied -> class-only mode */ }
  };
  const exit = async () => {
    fullCockpitActive = false;
    paint();
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* noop */ }
  };
  const toggle = async () => {
    const action = cockpitToggleAction({ isActive: fullCockpitActive, isFullscreen: Boolean(document.fullscreenElement) });
    if (action === 'enter') await enter(); else await exit();
  };
  if (btn) btn.addEventListener('click', () => { toggle(); });
  if (exitBtn) exitBtn.addEventListener('click', () => { toggle(); });
  // Phím F toàn cục (trừ khi đang gõ chữ / giữ modifier / repeat — cockpit.js pure guard).
  window.addEventListener('keydown', (e) => {
    if (!isCockpitToggleKey(e)) return;
    e.preventDefault();
    toggle();
  });
  // Người dùng thoát fullscreen bằng Esc / nút hệ thống -> tắt luôn class mode.
  document.addEventListener('fullscreenchange', () => {
    if (fullCockpitActive && !document.fullscreenElement) {
      fullCockpitActive = false;
      paint();
    }
  });
  paint();
}
// --- ENGINE & TURBO SOUND widget: mute toggle + JDM sound profile switcher ---
let syncSoundProfileButtons = () => {};
function initSoundWidget() {
  const muteBtn = document.getElementById('sound-mute-btn');
  const headerMuteBtn = document.getElementById('mute-toggle');
  const profileSelect = document.getElementById('sound-profile-select');
  if (!muteBtn && !headerMuteBtn) return;
  const paintMute = () => {
    const muted = audio.soundMuted;
    if (muteBtn) {
      muteBtn.textContent = muted ? '🔇 SOUND OFF' : '🔊 SOUND ON';
      muteBtn.setAttribute('aria-pressed', String(muted));
      muteBtn.setAttribute('aria-label', muted ? 'Bật tiếng động cơ' : 'Tắt tiếng động cơ');
    }
    if (headerMuteBtn) {
      headerMuteBtn.textContent = muted ? '🔇 MUTED' : '🔊 MUTE';
      headerMuteBtn.setAttribute('aria-pressed', String(muted));
      headerMuteBtn.setAttribute('aria-label', muted ? 'Bật tiếng động cơ' : 'Tắt tiếng động cơ');
    }
  };
  const toggleMute = () => {
    audio.setSoundMuted(!audio.soundMuted);
    paintMute();
  };
  syncSoundProfileButtons = () => {
    if (profileSelect) profileSelect.value = audio.jdmProfileId;
  };
  if (muteBtn) muteBtn.addEventListener('click', toggleMute);
  if (headerMuteBtn) headerMuteBtn.addEventListener('click', toggleMute);
  if (profileSelect) profileSelect.addEventListener('change', () => {
    audio.setJdmProfile(profileSelect.value);
    syncSoundProfileButtons();
  });
  paintMute();
  syncSoundProfileButtons();
}
// --- Controller & Input Hub: live visualizer + sensitivity/deadzone + rumble test ---
let inputHubDialogOpen = false;
let inputHubEls = null;
function paintInputHubRumbleStatus() {
  const el = inputHubEls?.rumbleStatus;
  if (!el) return;
  const pad = gamepad.pad;
  if (!pad) { el.textContent = 'Chưa có tay cầm (cắm tay cầm rồi bấm Test Rung).'; return; }
  if (!inputHubSettings.rumbleEnabled) { el.textContent = 'Rung đang tắt — bật công tắc để thử.'; return; }
  el.textContent = gamepadSupportsRumble(pad)
    ? 'Tay cầm hỗ trợ rung sẵn sàng.'
    : 'Tay cầm này không hỗ trợ vibrationActuator.';
}
function activeInputSourceForMode(now) {
  // Fresh signal (<~2s) wins; otherwise fall back to the mode's own source so AT/MT never claim Auto Demo.
  return inputSourceTracker.activeSource(now, driveMode === 'demo' ? 'demo' : 'keyboard');
}
function paintInputHub(input, now) {
  const els = inputHubEls;
  if (!els) return;
  const c01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const cS = (v) => (v < -1 ? -1 : v > 1 ? 1 : v);
  const setMeter = (fill, val, bar, pct) => {
    if (fill) fill.style.width = `${Math.round(Math.abs(pct))}%`;
    if (val) val.textContent = `${Math.round(pct)}%`;
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round(pct)));
  };
  setMeter(els.throttleFill, els.throttleVal, els.throttleBar, c01(input.throttle || 0) * 100);
  setMeter(els.brakeFill, els.brakeVal, els.brakeBar, c01(input.brake || 0) * 100);
  setMeter(els.steerFill, els.steerVal, els.steerBar, cS(input.steer || 0) * 100);
  els.shiftUp?.classList.toggle('on', Boolean(gamepad.shiftUp));
  els.shiftDown?.classList.toggle('on', Boolean(gamepad.shiftDown));
  if (els.source) {
    const label = INPUT_SOURCE_LABELS[activeInputSourceForMode(now)] || INPUT_SOURCE_LABELS.demo;
    const text = `Nguồn điều khiển: ${label}`;
    if (els.source.textContent !== text) els.source.textContent = text;
  }
}
function initInputHub() {
  const dialog = document.getElementById('input-hub-dialog');
  const openBtn = document.getElementById('input-hub-toggle');
  if (!dialog || !openBtn) return;
  const $ = (id) => document.getElementById(id);
  inputHubEls = {
    source: $('input-hub-active-source'),
    throttleFill: $('input-hub-throttle-fill'), throttleVal: $('input-hub-throttle-val'),
    throttleBar: $('input-hub-throttle-fill')?.parentElement,
    brakeFill: $('input-hub-brake-fill'), brakeVal: $('input-hub-brake-val'),
    brakeBar: $('input-hub-brake-fill')?.parentElement,
    steerFill: $('input-hub-steer-fill'), steerVal: $('input-hub-steer-val'),
    steerBar: $('input-hub-steer-fill')?.parentElement,
    shiftUp: $('input-hub-shift-up'), shiftDown: $('input-hub-shift-down'),
    sensitivity: $('input-hub-sensitivity'), sensitivityVal: $('input-hub-sensitivity-val'),
    deadzone: $('input-hub-deadzone'), deadzoneVal: $('input-hub-deadzone-val'),
    rumbleToggle: $('input-hub-rumble-toggle'), testRumble: $('input-hub-test-rumble'),
    rumbleStatus: $('input-hub-rumble-status'),
  };
  const els = inputHubEls;
  const fmtSens = () => `${inputHubSettings.steeringSensitivity.toFixed(2).replace(/0$/, '')}x`;
  const syncFromSettings = () => {
    if (els.sensitivity) els.sensitivity.value = String(inputHubSettings.steeringSensitivity);
    if (els.sensitivityVal) els.sensitivityVal.textContent = fmtSens();
    if (els.deadzone) els.deadzone.value = String(Math.round(inputHubSettings.deadzonePct));
    if (els.deadzoneVal) els.deadzoneVal.textContent = `${Math.round(inputHubSettings.deadzonePct)}%`;
    if (els.rumbleToggle) {
      els.rumbleToggle.setAttribute('aria-pressed', String(inputHubSettings.rumbleEnabled));
      els.rumbleToggle.textContent = inputHubSettings.rumbleEnabled ? 'Rung: Bật' : 'Rung: Tắt';
    }
    paintInputHubRumbleStatus();
  };
  els.sensitivity?.addEventListener('input', () => {
    inputHubSettings = saveInputHubSettings({ ...inputHubSettings, steeringSensitivity: Number(els.sensitivity.value) });
    if (els.sensitivityVal) els.sensitivityVal.textContent = fmtSens();
  });
  els.deadzone?.addEventListener('input', () => {
    inputHubSettings = saveInputHubSettings({ ...inputHubSettings, deadzonePct: Number(els.deadzone.value) });
    if (els.deadzoneVal) els.deadzoneVal.textContent = `${Math.round(inputHubSettings.deadzonePct)}%`;
  });
  els.rumbleToggle?.addEventListener('click', () => {
    inputHubSettings = saveInputHubSettings({ ...inputHubSettings, rumbleEnabled: !inputHubSettings.rumbleEnabled });
    syncFromSettings();
  });
  els.testRumble?.addEventListener('click', async () => {
    const pad = gamepad.pad;
    if (!pad) { els.rumbleStatus.textContent = 'Chưa có tay cầm — cắm tay cầm rồi thử lại.'; return; }
    if (!gamepadSupportsRumble(pad)) { els.rumbleStatus.textContent = 'Tay cầm này không hỗ trợ rung (vibrationActuator).'; return; }
    // Test rumble fires even when the toggle is off so support is verifiable; events still respect the toggle.
    const ok = await tryPlayRumble(pad, rumbleEffectFor('test'));
    els.rumbleStatus.textContent = ok
      ? (inputHubSettings.rumbleEnabled ? 'Đã rung thử — tay cầm có phản hồi tốt.' : 'Đã rung thử (công tắc đang Tắt — rung sự kiện sẽ không chạy).')
      : 'Không rung được (trình duyệt/tay cầm từ chối).';
  });
  const paintOpen = () => {
    inputHubDialogOpen = dialog.open;
    openBtn.setAttribute('aria-expanded', String(dialog.open));
    if (dialog.open) syncFromSettings();
  };
  openBtn.addEventListener('click', () => {
    if (dialog.open) { dialog.close(); return; }
    // Non-modal: driver keeps steering/pedals live while the visualizer is open.
    if (typeof dialog.show === 'function') dialog.show();
    else dialog.setAttribute('open', '');
    paintOpen();
  });
  $('close-input-hub')?.addEventListener('click', () => dialog.close?.());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close?.(); });
  dialog.addEventListener('close', paintOpen);
  window.addEventListener('gamepadconnected', (e) => {
    // Cache the pad for instant rumble status; pollGamepad() owns the toast/#gamepad-status update.
    gamepad.pad = e.gamepad || gamepad.pad;
    paintInputHubRumbleStatus();
  });
  window.addEventListener('gamepaddisconnected', (e) => {
    if (gamepad.pad && e.gamepad && gamepad.pad.index === e.gamepad.index) gamepad.pad = null;
    paintInputHubRumbleStatus();
  });
  syncFromSettings();
}

function paintSimulationStatusSource(now) {
  // Append the live input source to #simulation-status (tracker window ~2s).
  const status = document.getElementById('simulation-status');
  if (!status) return;
  const label = INPUT_SOURCE_LABELS[activeInputSourceForMode(now)] || INPUT_SOURCE_LABELS.demo;
  const base = driveMode === 'demo' ? 'AUTO DEMO · TEST TRACK'
    : driveMode === 'at' ? 'AT · W/A/S/D'
      : 'MT · W/A/S/D · Q/E';
  // Manual source while in DEMO is transient (takeover flips to AT next readInput), so only suffix when it differs.
  const text = label === INPUT_SOURCE_LABELS.demo ? base : `${base} · ${label}`;
  if (status.textContent !== text) status.textContent = text;
  status.classList.toggle('paused', driveMode !== 'demo');
}
// --- Track/Weather + Live Race Engineer (log + optional VN/EN speech) ---
let raceEngineer = null;
let speechSpeaker = null;
let engineerLang = 'vi';
function appendEngineerEntry(entry) {
  if (!entry) return;
  const logEl = document.getElementById('engineer-log');
  if (logEl) {
    const li = document.createElement('li');
    li.dataset.level = entry.level || 'info';
    li.textContent = entry.text;
    logEl.prepend(li);
    while (logEl.children.length > 30) logEl.removeChild(logEl.lastChild);
  }
  speechSpeaker?.speak(entry.text);
}
function paintEngineerLog() {
  const logEl = document.getElementById('engineer-log');
  if (!logEl || !raceEngineer) return;
  logEl.replaceChildren(...raceEngineer.entries().reverse().map((entry) => {
    const li = document.createElement('li');
    li.dataset.level = entry.level || 'info';
    li.textContent = entry.text;
    return li;
  }));
}
function initRaceEngineer() {
  raceEngineer = createRaceEngineer({ lang: engineerLang });
  const synthAdapter = 'speechSynthesis' in window ? {
    speak: (u) => window.speechSynthesis.speak(u),
    cancel: () => window.speechSynthesis.cancel(),
    Utterance: window.SpeechSynthesisUtterance,
  } : null;
  speechSpeaker = createSpeechSpeaker(synthAdapter, { lang: engineerLang });
  const toggle = document.getElementById('engineer-speech-toggle');
  const paintToggle = () => {
    if (!toggle) return;
    const on = speechSpeaker.isEnabled();
    toggle.setAttribute('aria-pressed', String(on));
    toggle.textContent = synthAdapter ? (on ? '🎙️ Giọng nói: Bật' : '🎙️ Giọng nói: Tắt') : '🎙️ Giọng nói: Không hỗ trợ';
    toggle.disabled = !synthAdapter;
  };
  toggle?.addEventListener('click', () => {
    speechSpeaker.setEnabled(!speechSpeaker.isEnabled());
    paintToggle();
    if (speechSpeaker.isEnabled()) appendEngineerEntry(raceEngineer.announce('engine-started', {}, performance.now()));
  });
  const langSelect = document.getElementById('engineer-lang-select');
  langSelect?.addEventListener('change', () => {
    engineerLang = langSelect.value === 'en' ? 'en' : 'vi';
    raceEngineer.setLang(engineerLang);
    speechSpeaker.setLang(engineerLang);
  });
  paintToggle();
  paintEngineerLog();
}
function handleEngineerEvents(events, now) {
  for (const e of events || []) {
    if (e.type !== 'track-condition-changed') continue;
    appendEngineerEntry(raceEngineer?.announce('weather-changed', trackConditionFor(e.conditionId), now));
  }
}
function initTrackWeather() {
  const select = document.getElementById('track-condition-select');
  if (!select) return;
  select.value = engine.snapshot().trackConditionId || 'dry';
  select.addEventListener('change', () => {
    engine.setTrackCondition(select.value);
  });
}
// --- Head-to-Head: 3-car comparison drawer (Supra vs EV vs Formula V10) ---
function renderHead2Head() {
  const dialog = document.getElementById('head2head-dialog');
  if (!dialog) return;
  const profiles = {
    supra: CAR_PROFILES.supra,
    ev: CAR_PROFILES.ev,
    f1: CAR_PROFILES.f1,
  };
  const rows = compareThreeCars({ profiles, bestRuns: performanceTracker.bestRuns() });
  const fmt = {
    zeroTo100S: (v) => Number.isFinite(v) ? `${v.toFixed(2)} s` : '--',
    hundredTo200S: (v) => Number.isFinite(v) ? `${v.toFixed(2)} s` : '--',
    powerToWeightKwT: (v) => Number.isFinite(v) ? `${Math.round(v)} kW/t` : '--',
    maxCorneringG: (v) => Number.isFinite(v) ? `${v.toFixed(1)} g` : '--',
    braking100to0M: (v) => Number.isFinite(v) ? `${v.toFixed(1)} m` : '--',
  };
  const lowerBetter = { zeroTo100S: true, hundredTo200S: true, braking100to0M: true };
  for (const key of Object.keys(fmt)) {
    const winner = bestInRow(rows, key, lowerBetter[key] ?? false);
    rows.forEach((row, idx) => {
      const cell = dialog.querySelectorAll(`td[data-h2h="${key}"]`)[idx];
      if (!cell) return;
      cell.textContent = fmt[key](row[key]);
      cell.classList.toggle('is-best', winner != null && winner.id === row.id);
    });
  }
}
// --- Instruction: top-bar button opens the features/controls catalog dialog ---
function initHelp() {
  const dialog = document.getElementById('help-dialog');
  const openBtn = document.getElementById('help-button');
  if (!dialog || !openBtn) return;
  const paintOpen = () => openBtn.setAttribute('aria-expanded', String(dialog.open));
  openBtn.addEventListener('click', () => {
    if (dialog.open) { dialog.close(); return; }
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    paintOpen();
  });
  document.getElementById('close-help')?.addEventListener('click', () => dialog.close?.());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close?.(); });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); dialog.close(); paintOpen(); });
  dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); dialog.close(); paintOpen(); } });
  dialog.addEventListener('close', paintOpen);
}
function initHead2Head() {
  const dialog = document.getElementById('head2head-dialog');
  const openBtn = document.getElementById('head2head-toggle');
  if (!dialog || !openBtn) return;
  const open = () => {
    renderHead2Head();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };
  openBtn.addEventListener('click', open);
  document.getElementById('close-head2head')?.addEventListener('click', () => dialog.close?.());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close?.(); });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); dialog.close(); });
  dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); dialog.close(); } });
}
// --- Tech Tooltip Mode: hover/focus explanations for telemetry terms ---
function initTechTips() {
  const toggle = document.getElementById('tech-tips-toggle');
  if (!toggle) return;
  const KEY = 'apex-tech-tips';
  let on = false;
  try { on = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }
  const paint = () => {
    document.body.classList.toggle('tech-tips-on', on);
    toggle.setAttribute('aria-pressed', String(on));
  };
  toggle.addEventListener('click', () => {
    on = !on;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ }
    paint();
  });
  paint();
}
function initDriveMode() {
  const buttons = document.querySelectorAll('[data-drive-mode]');
  const status = document.getElementById('simulation-status');
  if (!buttons.length) return;
  const update = () => {
    buttons.forEach((button) => {
      const selected = button.dataset.driveMode === driveMode;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('active', selected);
      button.disabled = button.dataset.driveMode === 'mt' && engine.profile.engineType === 'EV';
    });
    if (status) {
      status.textContent = driveMode === 'demo' ? 'AUTO DEMO · TEST TRACK'
        : driveMode === 'at' ? 'AT · W/A/S/D'
          : 'MT · W/A/S/D · Q/E';
      status.classList.toggle('paused', driveMode !== 'demo');
    }
  };
  syncDriveModeButtons = update;
  buttons.forEach((button) => button.addEventListener('click', () => {
    if (button.disabled) return;
    driveMode = button.dataset.driveMode;
    if (driveMode === 'demo' && !ignition) {
      ignition = true;
      if (typeof engine.startEngine === 'function') engine.startEngine();
      playStartupSequence();
      const ignBtn = document.getElementById('ignition');
      if (ignBtn) { ignBtn.textContent = 'Ignition ON — tắt máy'; ignBtn.setAttribute('aria-pressed', 'true'); ignBtn.classList.add('on'); }
      document.body.classList.add('engine-on');
    }
    engine.setManualMode(driveMode === 'mt');
    demoStartedAt = performance.now();
    update();
  }));
  update();
}
function paintDriverControls(input) {
  for (const [control, value] of [['throttle', input.throttle], ['brake', input.brake]]) {
    const fill = document.getElementById(`${control}-meter-fill`);
    const output = document.getElementById(`${control}-meter-value`);
    const percent = Math.round(value * 100);
    if (fill) fill.style.width = `${percent}%`;
    if (fill?.parentElement) fill.parentElement.setAttribute('aria-valuenow', String(percent));
    if (output) output.textContent = `${percent}%`;
  }
}
// --- Quick cockpit cluster: Gear-/+, Reset/Center, status chips, Refuel & Cool ---
let paintQuickCockpit = () => {};
let centerWheelSteer = () => { analog.steer = 0; };
function initQuickCockpit() {
  const downBtn = document.getElementById('gear-down-btn');
  const upBtn = document.getElementById('gear-up-btn');
  const modeLabel = document.getElementById('gear-mode-label');
  const resetBtn = document.getElementById('reset-run-btn');
  const refuelBtn = document.getElementById('refuel-cool-btn');
  const alertBox = document.getElementById('cockpit-alert');
  const alertText = document.getElementById('cockpit-alert-text');
  const cache = {};
  const el = (id) => cache[id] || (cache[id] = document.getElementById(id));
  const paintChips = (snap) => {
    if (!snap) return;
    const isEV = snap.profile?.engineType === 'EV';
    const energy = isEV ? (snap.batterySocPct ?? snap.batterySoC ?? 100) : (snap.fuelPct ?? 92);
    const gripPct = snap.trackGripPct ?? (snap.grip != null ? snap.grip * 100 : 100);
    const wear = snap.wearPct ?? 0;
    const fuelLabel = el('quick-fuel-label');
    if (fuelLabel) fuelLabel.textContent = isEV ? 'PIN' : 'FUEL';
    const setText = (id, text) => { const n = el(id); if (n && n.textContent !== text) n.textContent = text; };
    const chipWarn = (id, level) => {
      const n = el(id); if (!n) return;
      n.classList.toggle('warn-amber', level === 1);
      n.classList.toggle('warn-red', level >= 2);
    };
    setText('quick-fuel-value', `${Math.round(energy)}%`);
    chipWarn('quick-fuel-chip', snap.lowFuelWarning || energy <= 10 ? 2 : energy <= 25 ? 1 : 0);
    setText('quick-grip-value', `${Math.round(gripPct)}%`);
    chipWarn('quick-grip-chip', gripPct < 70 ? 2 : gripPct < 85 ? 1 : 0);
    setText('quick-brake-value', snap.brakeFade ? 'FADE' : 'OK');
    chipWarn('quick-brake-chip', snap.brakeFade ? 2 : 0);
    setText('quick-tire-value', `${Math.round(wear)}%`);
    chipWarn('quick-tire-chip', snap.tireWearWarning || wear >= 80 ? 2 : wear >= 60 ? 1 : 0);
    const problems = [];
    if (snap.lowFuelWarning || energy <= 15) problems.push(isEV ? 'Pin sắp cạn' : 'Nhiên liệu sắp hết');
    if (snap.tireWearWarning || wear >= 80) problems.push('Lốp mòn cao');
    if (snap.brakeFade || snap.brakeFadeWarning) problems.push('Phanh quá nhiệt (FADE)');
    if (alertBox) {
      alertBox.hidden = problems.length === 0;
      if (problems.length && alertText) {
        const text = `⚠️ ${problems.join(' · ')} — nạp đầy & làm mát để test tiếp:`;
        if (alertText.textContent !== text) alertText.textContent = text;
      }
    }
    const isMT = driveMode === 'mt' && !isEV;
    const modeText = isEV ? 'EV · NO GEAR' : driveMode === 'demo' ? 'AUTO DEMO' : driveMode === 'at' ? 'AT' : 'MT';
    if (modeLabel) {
      if (modeLabel.textContent !== modeText) modeLabel.textContent = modeText;
      modeLabel.classList.toggle('is-mt', isMT);
    }
    if (downBtn) downBtn.disabled = !isMT;
    if (upBtn) upBtn.disabled = !isMT;
  };
  const shiftBy = (dir) => {
    if (driveMode !== 'mt' || engine.profile.engineType === 'EV') return;
    engine.shiftGear(dir);
  };
  downBtn?.addEventListener('click', () => shiftBy(-1));
  upBtn?.addEventListener('click', () => shiftBy(1));
  resetBtn?.addEventListener('click', () => {
    if (typeof engine.resetRun === 'function') engine.resetRun();
    centerWheelSteer();
    analog.throttle = 0; analog.brake = 0; analog.steer = 0;
    keys.throttle = 0; keys.brake = 0; keys.steer = 0;
    touch.throttle = 0; touch.brake = 0; touch.steer = 0;
    history.length = 0; historyHead = 0;
    ui.lastTrackProgress = -1; ui.lastTrackSector = -1; ui.cache = {};
    demoStartedAt = performance.now();
    showGarageToast('↺ Đã đưa xe về điểm xuất phát (sạch).');
  });
  refuelBtn?.addEventListener('click', () => {
    if (typeof engine.pitStop === 'function') engine.pitStop();
    showGarageToast('⛽ Đã nạp đầy & làm mát phanh/lốp.');
  });
  paintQuickCockpit = paintChips;
}
// --- Telemetry replay / scrubber: seek + play/pause + 0.25x/0.5x/1x, synced to track map ---
const REPLAY_DURATION_MS = 10000;
const replayState = { playing: false, speed: 1, ratio: 0, lastFrameAt: 0, els: null };
let sampleRun = null; // built-in per-car 10s demo; kept OUT of slots A/B so delta/CSV/CLEAR stay honest
function refreshSampleRun() {
  try { sampleRun = createSampleRun({ ...engine.profile, id: engine.carId }); }
  catch { /* keep previous sample */ }
  return sampleRun;
}
function replaySourceSamples() {
  const runs = runRecorder.runs();
  const pref = runs.find((r) => r.label === selectedRecSlot) || runs[0] || null;
  if (pref && Array.isArray(pref.samples) && pref.samples.length && !pref.sample) {
    return { samples: pref.samples, label: `ĐỢT ${pref.label || ''}`.trim() };
  }
  if (sampleRun && Array.isArray(sampleRun.samples) && sampleRun.samples.length) {
    return { samples: sampleRun.samples, label: 'MẪU THEO XE' };
  }
  const live = (history || []).filter(Boolean).slice().sort((a, b) => a.t - b.t);
  if (live.length) return { samples: live, label: 'LIVE' };
  return { samples: [], label: '' };
}
function replaySampleAt(samples, ratio) {
  if (!samples || !samples.length) return null;
  const targetMs = clamp01(ratio) * REPLAY_DURATION_MS;
  let best = null;
  let bestDelta = Infinity;
  for (const s of samples) {
    let ms = null;
    if (s.relMs != null) ms = s.relMs;
    else if (s.t != null) ms = s.t - samples[0].t;
    if (ms == null || !Number.isFinite(ms)) continue;
    const delta = Math.abs(ms - targetMs);
    if (delta < bestDelta) { best = s; bestDelta = delta; }
  }
  return best;
}
function formatReplaySample(sample, label) {
  if (!sample) return 'Chưa có mẫu — hãy REC RUN (ĐỢT A/B) rồi kéo scrubber.';
  const speed = Number(sample.speed ?? sample.speedKmh ?? 0) || 0;
  const rpm = Number.isFinite(sample.rpm) ? `${Math.round(sample.rpm).toLocaleString('en-US')} RPM` : '-- RPM';
  const aux = Number.isFinite(sample.boostBar)
    ? `Boost ${sample.boostBar.toFixed(2)} bar`
    : (Number.isFinite(sample.powerKw) ? `${Math.round(sample.powerKw)} kW` : 'Boost -- bar');
  const thr = Number.isFinite(sample.throttle) ? `${Math.round(sample.throttle * 100)}%` : '--%';
  const brk = Number.isFinite(sample.brake) ? `${Math.round(sample.brake * 100)}%` : '--%';
  const gear = sample.gear === '' || sample.gear == null ? '--' : sample.gear;
  return `${label} · ${speed.toFixed(1)} km/h · ${rpm} · Số ${gear} · ${aux} · GA ${thr} · PHANH ${brk}`;
}
function paintReplayCursor() {
  const els = replayState.els;
  if (!els) return;
  const { samples, label } = replaySourceSamples();
  const has = samples.length > 0;
  const ratio = clamp01(replayState.ratio);
  const sample = has ? replaySampleAt(samples, ratio) : null;
  ui.replayRatio = has ? ratio : null;
  ui.replaySample = sample;
  ui.replayGhostProgress = sample && Number.isFinite(sample.trackProgress) ? sample.trackProgress : null;
  if (els.scrubber && has && document.activeElement !== els.scrubber) {
    els.scrubber.value = String(Math.round(ratio * 1000));
  }
  if (els.timeLabel) {
    const text = `${(ratio * 10).toFixed(2)}s / 10.00s`;
    if (els.timeLabel.textContent !== text) els.timeLabel.textContent = text;
  }
  if (els.sampleLabel) {
    const text = has ? formatReplaySample(sample, label) : 'Chưa có mẫu — hãy REC RUN hoặc kéo scrubber';
    if (els.sampleLabel.textContent !== text) els.sampleLabel.textContent = text;
  }
  if (els.scrubber) els.scrubber.disabled = !has;
  if (els.playBtn) els.playBtn.disabled = !has;
}
function setReplayPlaying(playing) {
  replayState.playing = Boolean(playing);
  replayState.lastFrameAt = performance.now();
  const els = replayState.els;
  if (els?.playBtn) {
    els.playBtn.textContent = replayState.playing ? '⏸ Pause' : '▶ Play';
    els.playBtn.setAttribute('aria-pressed', String(replayState.playing));
  }
}
function initTelemetryReplay() {
  const scrubber = document.getElementById('telemetry-scrubber');
  const playBtn = document.getElementById('replay-play-btn');
  const timeLabel = document.getElementById('replay-time-label');
  const sampleLabel = document.getElementById('replay-sample-label');
  if (!scrubber || !playBtn) return;
  replayState.els = { scrubber, playBtn, timeLabel, sampleLabel };
  scrubber.addEventListener('input', () => {
    replayState.ratio = clamp01(Number(scrubber.value) / 1000);
    setReplayPlaying(false);
    paintReplayCursor();
  });
  playBtn.addEventListener('click', () => {
    if (replayState.ratio >= 1) replayState.ratio = 0;
    setReplayPlaying(!replayState.playing);
    paintReplayCursor();
  });
  document.querySelectorAll('[data-replay-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const speed = Number(btn.dataset.replaySpeed);
      if (Number.isFinite(speed) && speed > 0) replayState.speed = speed;
      document.querySelectorAll('[data-replay-speed]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b === btn));
      });
    });
  });
  paintReplayCursor();
}
function tickReplay(now) {
  if (!replayState.playing) return;
  const dtMs = Math.max(0, now - replayState.lastFrameAt);
  replayState.lastFrameAt = now;
  replayState.ratio = clamp01(replayState.ratio + (dtMs * replayState.speed) / REPLAY_DURATION_MS);
  if (replayState.ratio >= 1) setReplayPlaying(false);
  paintReplayCursor();
}
// --- Garage Tuning live preview: accel / top speed / grip / heat vs stock ---
function estimateTuningPreview(tuning, profile) {
  const stock = stockTuningFor(profile || engine.profile);
  const t = tuning || engine.tuning;
  const p = profile || engine.profile;
  const clampN = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const isTurbo = p.engineType === 'ICE-TURBO';
  const boostOf = (x) => (isTurbo ? x.boostBar : (p.boostMax ?? 0));
  const fdOf = (x) => x.finalDrive;
  const dfOf = (x) => x.downforce;
  const gripOf = (x) => (1 + (dfOf(x) / 100) * 0.5) * (tireCompoundFor(x.tireType).gripFactor ?? 1);
  const accelScore = (x) => 1
    + (isTurbo ? (boostOf(x) - 0.8) * 0.55 : 0)
    + (fdOf(x) - (stock.finalDrive || fdOf(x))) * 0.22
    - (dfOf(x) / 100) * 0.06;
  const baseAccel = Math.max(2.2, 6.4 - (p.horsepower || 250) / 220);
  const accelS = clampN(baseAccel / Math.max(0.4, accelScore(t)), 1.8, 14);
  const accelStockS = clampN(baseAccel / Math.max(0.4, accelScore(stock)), 1.8, 14);
  const gearFactor = clampN((p.finalDrive || fdOf(t)) / fdOf(t), 0.6, 1.15);
  const aeroFactor = 1 - (dfOf(t) / 100) * 0.08;
  const topSpeedKmh = Math.min(p.maxSpeedKmh, p.maxSpeedKmh * gearFactor * aeroFactor);
  const topSpeedStockKmh = Math.min(p.maxSpeedKmh, p.maxSpeedKmh * clampN((p.finalDrive || fdOf(stock)) / fdOf(stock), 0.6, 1.15) * (1 - (dfOf(stock) / 100) * 0.08));
  const gripPct = Math.round(gripOf(t) * 100);
  const gripStockPct = Math.round(gripOf(stock) * 100);
  const heatScore = (x) => clampN(1
    + (isTurbo ? Math.max(0, boostOf(x) - 1.2) * 1.6 : 0)
    + (gripOf(x) - 1) * 0.8
    + Math.max(0, fdOf(x) - (stock.finalDrive || fdOf(x))) * 0.18
    + (dfOf(x) / 100) * 0.35, 0.6, 2.6);
  return {
    accelS, accelStockS, topSpeedKmh, topSpeedStockKmh,
    gripPct, gripStockPct, heat: heatScore(t), heatStock: heatScore(stock),
  };
}
function paintTuningPreview() {
  const root = document.getElementById('tuning-preview');
  if (!root) return;
  const est = estimateTuningPreview(engine.tuning, engine.profile);
  const set = (id, text) => {
    const n = document.getElementById(id);
    if (n && n.textContent !== text) n.textContent = text;
  };
  const setDelta = (id, delta, kind, unit) => {
    const n = document.getElementById(id);
    if (!n) return;
    let cls = 'flat';
    let text = 'ổn định';
    const threshold = unit === 's' ? 0.03 : unit === 'km/h' ? 1 : 0.02;
    if (Math.abs(delta) > threshold) {
      const up = delta > 0;
      const good = kind === 'accel' || kind === 'heat' ? !up : up;
      cls = good ? (kind === 'accel' || kind === 'heat' ? 'down-good' : 'up-good')
        : (kind === 'accel' || kind === 'heat' ? 'down-bad' : 'up-bad');
      const arrow = up ? '↑' : '↓';
      const mag = unit === 's' ? `${Math.abs(delta).toFixed(2)}s` : unit === 'km/h' ? `${Math.round(Math.abs(delta))} km/h` : `${Math.abs(delta).toFixed(1)}%`;
      text = `${arrow} ${mag}`;
    }
    if (n.textContent !== text) n.textContent = text;
    n.className = `preview-delta ${cls}`;
  };
  set('preview-accel', est.accelS.toFixed(2) + ' s');
  setDelta('preview-accel-delta', est.accelS - est.accelStockS, 'accel', 's');
  set('preview-topspeed', `${Math.round(est.topSpeedKmh)} km/h`);
  setDelta('preview-topspeed-delta', est.topSpeedKmh - est.topSpeedStockKmh, 'topspeed', 'km/h');
  set('preview-grip', `${est.gripPct}%`);
  setDelta('preview-grip-delta', est.gripPct - est.gripStockPct, 'grip', '%');
  const heatLabel = est.heat < 0.9 ? 'Thấp' : est.heat < 1.15 ? 'Trung bình' : est.heat < 1.5 ? 'Cao' : 'Rất cao';
  set('preview-heat', `${heatLabel} (${est.heat.toFixed(2)}x)`);
  setDelta('preview-heat-delta', (est.heat - est.heatStock) * 100, 'heat', '%');
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  // Poll the pad every rAF frame regardless of ignition/AudioContext so #gamepad-status,
  // the source tracker and the Input Hub visualizer stay live; readInput() still gates driving on ignition.
  pollGamepad(now);
  const requestedInput = ignition ? readInput(now) : mergeRawInput(now);
  const input = ignition && engine.startupActive
    ? { throttle: 0, brake: 0, steer: 0 }
    : requestedInput;
  paintDriverControls(input);
  const snap = ignition ? engine.step(input, dt) : engine.snapshot();
  const events = engine.drainEvents();
  handleEngineerEvents(events, now);
  if (raceEngineer) {
    for (const entry of raceEngineer.evaluate(snap, now)) appendEngineerEntry(entry);
  }
  if (ignition) {
    audio.update(snap, events);
    const hasBackfire = events.some((e) => e.type === 'exhaust-backfire');
    maybePlayRumble(now, snap, hasBackfire);
  }
  paintSimulationStatusSource(now);
  if (inputHubDialogOpen) paintInputHub(requestedInput, now);
  if (events.some((e) => e.type === 'exhaust-backfire')) ui.flashBackfire?.();
  else if (events.some((e) => e.type === 'gear-shift' && (e.rpm ?? 0) > 6500)) ui.flashBackfire?.();
  ui.update(snap, now);
  paintQuickCockpit(snap);
  if (ignition && performanceTracker.update({
    t: now, carId: snap.profile.id, carName: snap.profile.name,
    speedKmh: snap.speedKmh, throttle: input.throttle, brake: input.brake, gear: snap.gear,
  })) {
    renderPerformanceBox();
    const best0100 = performanceTracker.bestRuns().find((result) => result.carId === engine.carId)?.zeroTo100;
    if (best0100) appendEngineerEntry(raceEngineer?.praiseRecord(best0100, now));
  }
  const finished = runRecorder.push({
    t: now, speedKmh: snap.speedKmh, rpm: snap.rpm,
    gear: snap.profile.engineType === 'EV' ? 'EV' : snap.gear,
    boostBar: snap.profile.engineType === 'ICE-TURBO' ? snap.boostBar : null,
    powerKw: snap.profile.engineType === 'EV' ? snap.powerKw : null,
    throttle: input.throttle, brake: input.brake, tireTemps: snap.tireTemps,
    gLat: snap.gLat, gLong: snap.gLong, trackProgress: snap.trackProgress,
  });
  if (runRecorder.isRecording()) refreshRecorderButtons(); // countdown tick (@10.0s -> 0.0s)
  if (finished) {
    selectedRecSlot = finished.label === 'A' ? 'B' : 'A';
    const recLabel = document.getElementById('rec-label');
    if (recLabel) recLabel.textContent = 'REC RUN (10s)';
    // Once both slots are filled, switch to overlay compare automatically.
    if (runRecorder.getRun('A') && runRecorder.getRun('B')) {
      compareMode = true;
      document.getElementById('telemetry')?.classList.add('compare-on');
    }
    refreshRecorderButtons();
    updateDeltaBadge();
    paintReplayCursor();
  }
  // Ring buffer: O(1) append, no array shift @60fps.
  const sample = {
    t: now, speed: snap.speedKmh, rpm: snap.rpm,
    throttle: input.throttle, brake: input.brake,
    powerKw: snap.profile.engineType === 'EV' ? snap.powerKw : null,
    boostBar: snap.profile.engineType === 'ICE-TURBO' ? snap.boostBar : null,
    maxSpeed: snap.profile.maxSpeedKmh, maxRpm: snap.profile.maxRPM,
  };
  if (history.length < HISTORY_SIZE) history.push(sample);
  else { history[historyHead] = sample; historyHead = (historyHead + 1) % HISTORY_SIZE; }
  const runsNow = runRecorder.runs();
  const realRuns = runsNow.filter((r) => !r.sample);
  const replayActive = replayState.playing || replayState.ratio > 0;
  if (compareMode && realRuns.length > 1 && !runRecorder.isRecording()) ui.drawRuns(realRuns);
  else if (replayActive && !compareMode && realRuns.length && !runRecorder.isRecording()) ui.drawRuns(realRuns);
  else if (!compareMode && sampleRun && !realRuns.length && !runRecorder.isRecording()) ui.drawRuns([sampleRun]);
  else ui.drawWaveform(history);
  tickReplay(now);
}
function init() {
  initControls();
  initCarSwitch();
  renderPerformanceBox();
  initIgnition();
  initDriveMode();
  initRunRecorder();
  initFullCockpit();
  initSoundWidget();
  initGarageMaps();
  initGalleryDetails();
  initTuning();
  initInputHub();
  initRaceEngineer();
  initTrackWeather();
  initHelp();
  initHead2Head();
  initTechTips();
  initImageFallback();
  initClusterTheme();
  initQuickCockpit();
  initTelemetryReplay();
  refreshSampleRun();
  paintReplayCursor();
  requestAnimationFrame(loop);
}
init();
window.__apexMainReady = true;
