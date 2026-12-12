// input-hub.js — pure helpers for Controller & Input Hub (no DOM access): unit-testable core.
// Browser wiring lives in index.html (inline) and main.js; these decide *what* to do.

export const INPUT_HUB_SETTINGS_KEY = 'apex-input-hub-settings';
export const INPUT_HUB_LIMITS = Object.freeze({
  steeringSensitivity: Object.freeze({ min: 0.5, max: 2.0, def: 1 }),
  deadzonePct: Object.freeze({ min: 0, max: 30, def: 12 }),
});
export const DEFAULT_INPUT_HUB_SETTINGS = Object.freeze({
  steeringSensitivity: 1,
  deadzonePct: 12,
  rumbleEnabled: true,
});
export const INPUT_SOURCE_LABELS = Object.freeze({
  demo: '🤖 Auto Demo',
  keyboard: '⌨️ Bàn phím',
  cockpit: '🖱️ Buồng lái ảo',
  gamepad: '🎮 Tay cầm',
});
export const INPUT_SOURCE_WINDOW_MS = 2000;

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return n < min ? min : n > max ? max : n;
}

/** Steering sensitivity multiplier, clamped to the slider range 0.5x–2.0x. */
export function clampSteeringSensitivity(value) {
  const { min, max, def } = INPUT_HUB_LIMITS.steeringSensitivity;
  return clampNumber(value, min, max, def);
}

/** Gamepad deadzone as a percentage, clamped to the slider range 0%–30%. */
export function clampDeadzonePct(value) {
  const { min, max, def } = INPUT_HUB_LIMITS.deadzonePct;
  return clampNumber(value, min, max, def);
}

/** Sanitize any persisted/raw settings object into a complete, clamped copy. */
export function normalizeInputHubSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    steeringSensitivity: clampSteeringSensitivity(src.steeringSensitivity),
    deadzonePct: clampDeadzonePct(src.deadzonePct),
    rumbleEnabled: src.rumbleEnabled !== false,
  };
}

function defaultStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** Load settings from storage (falls back to defaults on any error). */
export function loadInputHubSettings(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem?.(INPUT_HUB_SETTINGS_KEY);
    return normalizeInputHubSettings(raw ? JSON.parse(raw) : null);
  } catch { return normalizeInputHubSettings(null); }
}

/** Persist settings (sanitized copy); returns the sanitized settings. */
export function saveInputHubSettings(settings, storage = defaultStorage()) {
  const clean = normalizeInputHubSettings(settings);
  try { storage?.setItem?.(INPUT_HUB_SETTINGS_KEY, JSON.stringify(clean)); } catch { /* private mode */ }
  return clean;
}


/**
 * Axial deadzone with rescale: |v| <= dz -> 0, otherwise remapped to full range.
 * Accepts a signed axis value or a 0..1 pedal value (sign preserved).
 */
export function applyDeadzone(value, deadzoneFraction) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 0;
  const dz = clampNumber(deadzoneFraction, 0, 0.95, 0);
  const mag = Math.abs(v);
  if (mag <= dz) return 0;
  const scaled = (mag - dz) / (1 - dz);
  const out = v < 0 ? -scaled : scaled;
  return out < -1 ? -1 : out > 1 ? 1 : out;
}

/** Apply steering sensitivity and clamp to [-1, 1]. */
export function applySteeringSensitivity(value, sensitivity) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 0;
  const out = v * clampSteeringSensitivity(sensitivity ?? 1);
  return out < -1 ? -1 : out > 1 ? 1 : out;
}

/** Shape one raw gamepad axis: deadzone first, then sensitivity. */
export function shapeGamepadSteer(rawAxis, settings) {
  const clean = normalizeInputHubSettings(settings);
  return applySteeringSensitivity(applyDeadzone(rawAxis, clean.deadzonePct / 100), clean.steeringSensitivity);
}

/** Shape one raw gamepad trigger/pedal (0..1): deadzone with rescale, clamped 0..1. */
export function shapeGamepadPedal(rawValue, settings) {
  const clean = normalizeInputHubSettings(settings);
  const out = applyDeadzone(rawValue, clean.deadzonePct / 100);
  return out < 0 ? 0 : out > 1 ? 1 : out;
}

/** First connected pad from a getGamepads()-style list, or null. */
export function firstConnectedGamepad(pads) {
  if (!pads) return null;
  for (const p of pads) { if (p && p.connected) return p; }
  return null;
}

/** True when the pad exposes a usable vibrationActuator.playEffect. */
export function gamepadSupportsRumble(gamepad) {
  return Boolean(gamepad && gamepad.vibrationActuator && typeof gamepad.vibrationActuator.playEffect === 'function');
}

/**
 * Tracks which input source produced signal most recently (within ~2s).
 * note() is cheap and allocation-free so it is safe to call every rAF frame.
 */
export function createInputSourceTracker({ windowMs = INPUT_SOURCE_WINDOW_MS } = {}) {
  const lastSeen = { demo: -Infinity, keyboard: -Infinity, cockpit: -Infinity, gamepad: -Infinity };
  return {
    note(source, now) {
      if (source in lastSeen && Number.isFinite(now)) lastSeen[source] = now;
    },
    activeSource(now, fallback = 'demo') {
      const t = Number.isFinite(now) ? now : 0;
      let best = null;
      let bestAt = -Infinity;
      for (const source of Object.keys(lastSeen)) {
        const at = lastSeen[source];
        if (at > bestAt && t - at <= windowMs) { best = source; bestAt = at; }
      }
      return best || (fallback in lastSeen ? fallback : 'demo');
    },
    reset() {
      for (const source of Object.keys(lastSeen)) lastSeen[source] = -Infinity;
    },
  };
}

/** Rumble effect for an event kind; null when no rumble should fire. */
export function rumbleEffectFor(kind) {
  switch (kind) {
    case 'backfire': return Object.freeze({ strongMagnitude: 0.8, weakMagnitude: 0.3, durationMs: 180 });
    case 'limiter': return Object.freeze({ strongMagnitude: 0.55, weakMagnitude: 0.55, durationMs: 90 });
    case 'abs': return Object.freeze({ strongMagnitude: 0.45, weakMagnitude: 0.45, durationMs: 140 });
    case 'test': return Object.freeze({ strongMagnitude: 0.7, weakMagnitude: 0.7, durationMs: 350 });
    default: return null;
  }
}

/**
 * Pick the rumble effect for this frame. Priority: backfire > limiter > ABS.
 * Returns null when nothing applies (caller also handles enabled/support checks).
 */
export function selectRumbleEffect({ revLimiterCut = false, absActive = false, hasBackfire = false } = {}) {
  if (hasBackfire) return rumbleEffectFor('backfire');
  if (revLimiterCut) return rumbleEffectFor('limiter');
  if (absActive) return rumbleEffectFor('abs');
  return null;
}

/**
 * Play a dual-rumble effect if supported. Never throws/rejects:
 * resolves true when playEffect was invoked, false otherwise.
 */
export async function tryPlayRumble(gamepad, effect) {
  if (!gamepadSupportsRumble(gamepad) || !effect) return false;
  try {
    await gamepad.vibrationActuator.playEffect('dual-rumble', {
      strongMagnitude: clampNumber(effect.strongMagnitude, 0, 1, 0),
      weakMagnitude: clampNumber(effect.weakMagnitude, 0, 1, 0),
      duration: clampNumber(effect.durationMs, 1, 2000, 100),
    });
    return true;
  } catch { return false; }
}

export default {
  INPUT_HUB_SETTINGS_KEY,
  INPUT_HUB_LIMITS,
  DEFAULT_INPUT_HUB_SETTINGS,
  INPUT_SOURCE_LABELS,
  INPUT_SOURCE_WINDOW_MS,
  clampSteeringSensitivity,
  clampDeadzonePct,
  normalizeInputHubSettings,
  loadInputHubSettings,
  saveInputHubSettings,
  applyDeadzone,
  applySteeringSensitivity,
  shapeGamepadSteer,
  shapeGamepadPedal,
  firstConnectedGamepad,
  gamepadSupportsRumble,
  createInputSourceTracker,
  rumbleEffectFor,
  selectRumbleEffect,
  tryPlayRumble,
};