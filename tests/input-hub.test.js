// input-hub.test.js — TDD for Input Hub pure helpers (clamps, deadzone, tracker, rumble).
import { describe, it, expect, vi } from 'vitest';
import {
  INPUT_HUB_SETTINGS_KEY,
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
} from '../input-hub.js';

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    map,
  };
}

describe('clampSteeringSensitivity / clampDeadzonePct', () => {
  it('clamps sensitivity to 0.5x–2.0x, default 1', () => {
    expect(clampSteeringSensitivity(0.1)).toBe(0.5);
    expect(clampSteeringSensitivity(3)).toBe(2);
    expect(clampSteeringSensitivity(1.25)).toBe(1.25);
    expect(clampSteeringSensitivity(NaN)).toBe(1);
    expect(clampSteeringSensitivity(undefined)).toBe(1);
  });
  it('clamps deadzone to 0%–30%, default 12', () => {
    expect(clampDeadzonePct(-5)).toBe(0);
    expect(clampDeadzonePct(50)).toBe(30);
    expect(clampDeadzonePct(8)).toBe(8);
    expect(clampDeadzonePct('x')).toBe(12);
  });
});

describe('normalize / load / save settings', () => {
  it('defaults when raw is missing/invalid', () => {
    expect(normalizeInputHubSettings(null)).toEqual({ steeringSensitivity: 1, deadzonePct: 12, rumbleEnabled: true });
    expect(normalizeInputHubSettings(undefined)).toEqual({ steeringSensitivity: 1, deadzonePct: 12, rumbleEnabled: true });
  });
  it('clamps persisted values and keeps explicit rumble=false', () => {
    expect(normalizeInputHubSettings({ steeringSensitivity: 9, deadzonePct: -2, rumbleEnabled: false }))
      .toEqual({ steeringSensitivity: 2, deadzonePct: 0, rumbleEnabled: false });
  });
  it('round-trips through storage under the hub key', () => {
    const storage = fakeStorage();
    const saved = saveInputHubSettings({ steeringSensitivity: 1.4, deadzonePct: 20, rumbleEnabled: false }, storage);
    expect(saved).toEqual({ steeringSensitivity: 1.4, deadzonePct: 20, rumbleEnabled: false });
    expect(JSON.parse(storage.map.get(INPUT_HUB_SETTINGS_KEY))).toEqual(saved);
    expect(loadInputHubSettings(storage)).toEqual(saved);
  });
  it('falls back to defaults on corrupt JSON / throwing storage', () => {
    expect(loadInputHubSettings(fakeStorage({ [INPUT_HUB_SETTINGS_KEY]: '{broken' })))
      .toEqual({ steeringSensitivity: 1, deadzonePct: 12, rumbleEnabled: true });
    const boom = { getItem() { throw new Error('nope'); }, setItem() { throw new Error('nope'); } };
    expect(loadInputHubSettings(boom)).toEqual({ steeringSensitivity: 1, deadzonePct: 12, rumbleEnabled: true });
    expect(() => saveInputHubSettings({ steeringSensitivity: 2 }, boom)).not.toThrow();
  });
});


describe('applyDeadzone (axial, rescaled)', () => {
  it('zeroes values at/below the deadzone and rescales above it', () => {
    expect(applyDeadzone(0.05, 0.12)).toBe(0);
    expect(applyDeadzone(0.12, 0.12)).toBe(0);
    expect(applyDeadzone(-0.1, 0.12)).toBe(0);
    expect(applyDeadzone(1, 0.12)).toBe(1);
    expect(applyDeadzone(-1, 0.12)).toBe(-1);
    expect(applyDeadzone(0.5, 0)).toBe(0.5);
    // (0.5 - 0.25) / (1 - 0.25) = 1/3
    expect(applyDeadzone(0.5, 0.25)).toBeCloseTo(1 / 3, 6);
    expect(applyDeadzone(-0.5, 0.25)).toBeCloseTo(-1 / 3, 6);
  });
  it('is safe for non-finite input', () => {
    expect(applyDeadzone(NaN, 0.1)).toBe(0);
    expect(applyDeadzone(0.5, NaN)).toBe(0.5);
  });
});

describe('applySteeringSensitivity / shapeGamepad*', () => {
  it('scales and clamps to [-1, 1] (steer) / [0, 1] (pedal)', () => {
    expect(applySteeringSensitivity(0.4, 2)).toBeCloseTo(0.8, 6);
    expect(applySteeringSensitivity(0.9, 2)).toBe(1);
    expect(applySteeringSensitivity(-0.9, 2)).toBe(-1);
    const settings = { steeringSensitivity: 2, deadzonePct: 0, rumbleEnabled: true };
    expect(shapeGamepadSteer(0.4, settings)).toBeCloseTo(0.8, 6);
    expect(shapeGamepadSteer(0.05, { steeringSensitivity: 1, deadzonePct: 12 })).toBe(0);
    expect(shapeGamepadPedal(-0.5, settings)).toBe(0);
    expect(shapeGamepadPedal(1, settings)).toBe(1);
    expect(shapeGamepadPedal(0.1, { steeringSensitivity: 1, deadzonePct: 12 })).toBe(0);
  });
});

describe('firstConnectedGamepad / gamepadSupportsRumble', () => {
  it('picks the first connected pad or null', () => {
    expect(firstConnectedGamepad(null)).toBeNull();
    expect(firstConnectedGamepad([])).toBeNull();
    expect(firstConnectedGamepad([null, { connected: false }])).toBeNull();
    const pad = { connected: true };
    expect(firstConnectedGamepad([{ connected: false }, pad])).toBe(pad);
  });
  it('detects vibrationActuator.playEffect', () => {
    expect(gamepadSupportsRumble(null)).toBe(false);
    expect(gamepadSupportsRumble({})).toBe(false);
    expect(gamepadSupportsRumble({ vibrationActuator: {} })).toBe(false);
    expect(gamepadSupportsRumble({ vibrationActuator: { playEffect: () => {} } })).toBe(true);
  });
});

describe('createInputSourceTracker (~2s window)', () => {
  it('reports the most recent source inside the window, else the fallback', () => {
    const tracker = createInputSourceTracker();
    expect(tracker.activeSource(1000)).toBe('demo');
    tracker.note('keyboard', 1000);
    expect(tracker.activeSource(1500)).toBe('keyboard');
    tracker.note('gamepad', 2000);
    expect(tracker.activeSource(2500)).toBe('gamepad');
    expect(tracker.activeSource(2000 + 2001, 'demo')).toBe('demo'); // expired -> fallback
    tracker.note('cockpit', 5000);
    expect(tracker.activeSource(5100)).toBe('cockpit');
    tracker.note('bogus', 5200); // unknown source ignored
    expect(tracker.activeSource(5200)).toBe('cockpit');
    tracker.reset();
    expect(tracker.activeSource(5200)).toBe('demo');
  });
  it('honours a custom window', () => {
    const tracker = createInputSourceTracker({ windowMs: 500 });
    tracker.note('keyboard', 100);
    expect(tracker.activeSource(300)).toBe('keyboard');
    expect(tracker.activeSource(700)).toBe('demo');
  });
});

describe('rumble effects', () => {
  it('maps kinds to magnitudes/durations, unknown -> null', () => {
    expect(rumbleEffectFor('backfire')).toEqual({ strongMagnitude: 0.8, weakMagnitude: 0.3, durationMs: 180 });
    expect(rumbleEffectFor('limiter').strongMagnitude).toBeGreaterThan(0);
    expect(rumbleEffectFor('abs').durationMs).toBeGreaterThan(0);
    expect(rumbleEffectFor('test').durationMs).toBeGreaterThan(0);
    expect(rumbleEffectFor('nope')).toBeNull();
  });
  it('selects by priority backfire > limiter > abs, else null', () => {
    expect(selectRumbleEffect({})).toBeNull();
    expect(selectRumbleEffect({ absActive: true })).toEqual(rumbleEffectFor('abs'));
    expect(selectRumbleEffect({ revLimiterCut: true, absActive: true })).toEqual(rumbleEffectFor('limiter'));
    expect(selectRumbleEffect({ revLimiterCut: true, hasBackfire: true })).toEqual(rumbleEffectFor('backfire'));
  });
  it('tryPlayRumble calls dual-rumble only when supported and never throws', async () => {
    const playEffect = vi.fn(async () => {});
    const pad = { vibrationActuator: { playEffect } };
    await expect(tryPlayRumble(pad, rumbleEffectFor('test'))).resolves.toBe(true);
    expect(playEffect).toHaveBeenCalledWith('dual-rumble', { strongMagnitude: 0.7, weakMagnitude: 0.7, duration: 350 });
    await expect(tryPlayRumble(null, rumbleEffectFor('test'))).resolves.toBe(false);
    await expect(tryPlayRumble(pad, null)).resolves.toBe(false);
    const rejecting = { vibrationActuator: { playEffect: async () => { throw new Error('denied'); } } };
    await expect(tryPlayRumble(rejecting, rumbleEffectFor('test'))).resolves.toBe(false);
  });
});