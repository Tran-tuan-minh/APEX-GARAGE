// engineer.js — pure Live Race Engineer core (no DOM/speech): warning rules + message catalogue.
export const ENGINEER_MAX_LOG = 30;
const RULE_COOLDOWN_MS = 12000;
const RECENT_WINDOW_MS = 20000;

function maxTireTempC(snap) {
  let max = null;
  for (const source of [snap?.tireTemps, snap?.tires, snap?.tireDetailed]) {
    if (!source) continue;
    for (const k of ['FL', 'FR', 'RL', 'RR']) {
      const v = Number(source[k]?.avgTempC ?? source[k]);
      if (Number.isFinite(v)) max = max == null ? v : Math.max(max, v);
    }
  }
  return max;
}

export function engineerWarnings(snap, nowMs) {
  if (!snap || !Number.isFinite(nowMs)) return [];
  const profile = snap.profile || {};
  const warnings = [];
  const tireC = maxTireTempC(snap);
  if (tireC != null && tireC > 105) warnings.push({ rule: 'tire-overheat', level: 'warn', value: tireC });
  if (snap.drsOpen && Number.isFinite(profile.drsThresholdKmh)) warnings.push({ rule: 'drs-open', level: 'info', value: snap.drsAngle ?? 32 });
  if (profile.engineType === 'EV' && Number.isFinite(snap.batterySocPct) && snap.batterySocPct < 25) {
    warnings.push({ rule: 'low-battery', level: 'warn', value: snap.batterySocPct });
  }
  if (snap.limpMode) warnings.push({ rule: 'limp-mode', level: 'warn', value: null });
  if (snap.trackConditionId === 'rain' && (snap.tractionControlActive || snap.tcActive)) {
    warnings.push({ rule: 'wet-tc', level: 'info', value: snap.slipRatioPct ?? 0 });
  }
  return warnings;
}

const MESSAGES = {
  vi: {
    'tire-overheat': (w) => `Cảnh báo: lốp quá nhiệt ${Math.round(w.value)}°C — giảm tải vào cua.`,
    'drs-open': (w) => `DRS đã mở ${Math.round(w.value)}° trên Formula V10 — giữ ga ổn định.`,
    'low-battery': (w) => `Pin còn ${Math.round(w.value)}% — APEX EV sẽ hụt công suất ở ngưỡng thấp.`,
    'limp-mode': () => 'Limp mode kích hoạt: công suất −15% do quá nhiệt/overboost — nhả ga.',
    'wet-tc': (w) => `Đường ướt: độ trượt ${Math.round(w.value)}% — TC đang giữ ga, vào cua nhẹ tay.`,
    'record-0-100': (v) => `Kỷ lục mới 0–100 km/h: ${v.timeS.toFixed(2)} giây. Tuyệt vời!`,
    'weather-changed': (c) => `Điều kiện đường: ${c.label}.`,
    'engine-started': () => 'Race Engineer đã kết nối. Chúc lái an toàn!',
  },
  en: {
    'tire-overheat': (w) => `Warning: tires overheating at ${Math.round(w.value)}°C — ease off in corners.`,
    'drs-open': (w) => `DRS open ${Math.round(w.value)}° on the Formula V10 — hold throttle steady.`,
    'low-battery': (w) => `Battery at ${Math.round(w.value)}% — the APEX EV will lose power near the floor.`,
    'limp-mode': () => 'Limp mode active: power −15% from overheating/overboost — lift off.',
    'wet-tc': (w) => `Wet track: ${Math.round(w.value)}% slip — traction control is holding throttle.`,
    'record-0-100': (v) => `New 0–100 km/h record: ${v.timeS.toFixed(2)} seconds. Excellent!`,
    'weather-changed': (c) => `Track condition: ${c.labelEn || c.label}.`,
    'engine-started': () => 'Race Engineer connected. Drive safe!',
  },
};

export function engineerMessage(rule, lang, payload) {
  const pack = MESSAGES[lang] || MESSAGES.vi;
  const fn = pack[rule] || MESSAGES.vi[rule] || (() => rule);
  return fn(payload || {});
}

export function createRaceEngineer({ lang: initialLang = 'vi', maxLog = ENGINEER_MAX_LOG } = {}) {
  let lang = initialLang === 'en' ? 'en' : 'vi';
  const log = [];
  const lastFiredAt = new Map();
  const fired = new Map();
  function append(rule, level, text, nowMs) {
    const t = Number.isFinite(nowMs) ? nowMs : Date.now();
    log.push({ rule, level, text, t });
    if (log.length > maxLog) log.splice(0, log.length - maxLog);
    return log[log.length - 1];
  }
  function evaluate(snap, nowMs) {
    const added = [];
    for (const w of engineerWarnings(snap, nowMs)) {
      const last = lastFiredAt.get(w.rule);
      if (last != null && nowMs - last < RULE_COOLDOWN_MS) continue;
      lastFiredAt.set(w.rule, nowMs);
      fired.set(w.rule, nowMs);
      added.push(append(w.rule, w.level, engineerMessage(w.rule, lang, w), nowMs));
    }
    return added;
  }
  function praiseRecord(result, nowMs) {
    if (!result || !Number.isFinite(result.timeS)) return null;
    return append('record-0-100', 'success', engineerMessage('record-0-100', lang, result), nowMs);
  }
  function announce(rule, payload, nowMs, level = 'info') {
    return append(rule, level, engineerMessage(rule, lang, payload), nowMs);
  }
  function clear() { log.length = 0; lastFiredAt.clear(); fired.clear(); }
  function setLang(v) { lang = v === 'en' ? 'en' : 'vi'; return lang; }
  return {
    evaluate, praiseRecord, announce, clear, setLang, lang: () => lang,
    entries: () => log.slice(),
    firedAgoMs: (rule, nowMs) => (fired.has(rule) ? nowMs - fired.get(rule) : null),
    recentCount: (nowMs) => Array.from(fired.values()).filter((t) => nowMs - t <= RECENT_WINDOW_MS).length,
  };
}

/** VN/EN speech via injected synth (browser window.speechSynthesis in production, fake in tests). */
export function createSpeechSpeaker(synth, { lang = 'vi' } = {}) {
  let enabled = false;
  let currentLang = lang === 'en' ? 'en' : 'vi';
  function speak(text) {
    if (!enabled || !synth || typeof synth.speak !== 'function' || !text) return false;
    try {
      const Utterance = synth.Utterance;
      const u = Utterance ? new Utterance(text) : { text };
      u.lang = currentLang === 'en' ? 'en-US' : 'vi-VN';
      u.rate = 1.0;
      if (typeof synth.cancel === 'function') synth.cancel();
      synth.speak(u);
      return true;
    } catch { return false; }
  }
  return {
    speak,
    setEnabled(v) { enabled = Boolean(v); if (!enabled && synth && typeof synth.cancel === 'function') { try { synth.cancel(); } catch { /* noop */ } } return enabled; },
    isEnabled: () => enabled,
    setLang(v) { currentLang = v === 'en' ? 'en' : 'vi'; return currentLang; },
    lang: () => currentLang,
  };
}
export default { createRaceEngineer, createSpeechSpeaker, engineerWarnings, engineerMessage, ENGINEER_MAX_LOG };

