// cockpit.js — pure helpers for SimHub Full Cockpit Mode (no DOM access): unit-testable core.
// main.js owns all DOM/Fullscreen side effects; these decide *what* to do.

/** True when the event is a plain `C` or `F` toggle (no modifiers/repeat, not typing in a form field). */
export function isCockpitToggleKey(event) {
  if (!event || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return false;
  const target = event.target;
  if (target) {
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return false;
  }
  return String(event.key || '').toLowerCase() === 'c' || String(event.key || '').toLowerCase() === 'f' || event.code === 'KeyC' || event.code === 'KeyF';
}

/** 'enter' only when inactive and not already in browser fullscreen; otherwise 'exit'. */
export function cockpitToggleAction({ isActive = false, isFullscreen = false } = {}) {
  return isActive || isFullscreen ? 'exit' : 'enter';
}

/** Filesystem-safe slug: lowercase, ASCII-ish, no path separators / traversal. */
export function sanitizeCarSlug(value) {
  const slug = String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'unknown';
}

/** apex-telemetry-<car>.csv */
export function telemetryCsvFilename(carId) {
  return `apex-telemetry-${sanitizeCarSlug(carId)}.csv`;
}

export default { isCockpitToggleKey, cockpitToggleAction, sanitizeCarSlug, telemetryCsvFilename };
