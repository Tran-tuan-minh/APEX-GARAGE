// cockpit.test.js — TDD for Full Cockpit toggle key + CSV filename slug (pure helpers).
import { describe, it, expect } from 'vitest';
import { isCockpitToggleKey, cockpitToggleAction, telemetryCsvFilename, sanitizeCarSlug } from '../cockpit.js';

describe('isCockpitToggleKey (phím F)', () => {
  it('true for plain f / F / KeyF', () => {
    expect(isCockpitToggleKey({ key: 'f' })).toBe(true);
    expect(isCockpitToggleKey({ key: 'F' })).toBe(true);
    expect(isCockpitToggleKey({ code: 'KeyF' })).toBe(true);
  });
  it('false with Ctrl/Alt/Meta modifiers or on key repeat', () => {
    expect(isCockpitToggleKey({ key: 'f', ctrlKey: true })).toBe(false);
    expect(isCockpitToggleKey({ key: 'f', altKey: true })).toBe(false);
    expect(isCockpitToggleKey({ key: 'f', metaKey: true })).toBe(false);
    expect(isCockpitToggleKey({ key: 'f', repeat: true })).toBe(false);
  });
  it('false while typing in input/textarea/select/contentEditable', () => {
    expect(isCockpitToggleKey({ key: 'f', target: { tagName: 'INPUT' } })).toBe(false);
    expect(isCockpitToggleKey({ key: 'f', target: { tagName: 'TEXTAREA' } })).toBe(false);
    expect(isCockpitToggleKey({ key: 'f', target: { tagName: 'SELECT' } })).toBe(false);
    expect(isCockpitToggleKey({ key: 'f', target: { isContentEditable: true } })).toBe(false);
    expect(isCockpitToggleKey({ key: 'f', target: { tagName: 'DIV' } })).toBe(true);
  });
  it('false for other keys / empty event', () => {
    expect(isCockpitToggleKey({ key: 'g' })).toBe(false);
    expect(isCockpitToggleKey({})).toBe(false);
    expect(isCockpitToggleKey(null)).toBe(false);
    expect(isCockpitToggleKey(undefined)).toBe(false);
  });
});

describe('cockpitToggleAction', () => {
  it('enter when inactive and not fullscreen', () => {
    expect(cockpitToggleAction({ isActive: false, isFullscreen: false })).toBe('enter');
  });
  it('exit when active OR fullscreen (Esc/FS exited but class stale)', () => {
    expect(cockpitToggleAction({ isActive: true, isFullscreen: false })).toBe('exit');
    expect(cockpitToggleAction({ isActive: false, isFullscreen: true })).toBe('exit');
    expect(cockpitToggleAction({ isActive: true, isFullscreen: true })).toBe('exit');
    expect(cockpitToggleAction()).toBe('enter'); // nothing active/fullscreen yet
  });
});

describe('telemetryCsvFilename / sanitizeCarSlug', () => {
  it('builds apex-telemetry-<slug>.csv', () => {
    expect(telemetryCsvFilename('supra')).toBe('apex-telemetry-supra.csv');
    expect(telemetryCsvFilename('Toyota Supra MK4!')).toBe('apex-telemetry-toyota-supra-mk4.csv');
  });
  it('strips path traversal / unsafe chars', () => {
    expect(sanitizeCarSlug('../../etc/passwd')).toBe('etc-passwd');
    expect(telemetryCsvFilename('../../etc')).toBe('apex-telemetry-etc.csv');
  });
  it('falls back to unknown for empty/null', () => {
    expect(sanitizeCarSlug('')).toBe('unknown');
    expect(sanitizeCarSlug(null)).toBe('unknown');
    expect(telemetryCsvFilename(undefined)).toBe('apex-telemetry-unknown.csv');
  });
});
