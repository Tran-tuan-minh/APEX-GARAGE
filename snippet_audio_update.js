// snippet_audio_update.js — excerpt of AudioEngine.update() voice dispatch (see audio.js).
//
// Fixed: the previous excerpt started mid-block, so the `}` closing the turbo
// branch had no matching `if` in this file -> TS "'}' expected" at
// `} else if (v.kind === 'ev') {`. That condition also wrongly read
// `v.kind === 'supra' || v.kind === 'ev'`, which made the EV branch below
// unreachable and dereferenced `v.turbo`, which EV voices do not have.
// Source of truth: audio.js, AudioEngine.update().
//
// Hardened vs. the audio.js excerpt (formulas/time constants unchanged for
// valid input): every voice node is optional-chained so a partial voice
// cannot throw; telemetry is coerced to finite numbers so omitted/NaN
// inputs cannot produce NaN AudioParam targets (which Web Audio clamps to
// 0, killing the node); and the turbo frequency is clamped into
// [turboFreq.min, turboFreq.max] — the raw formula overshoots `max` for
// boostBar > 1 (e.g. 1.8 bar -> 2440 Hz on the Supra profile, cap 1600 Hz).

const TURBO_SPOOL_THRESHOLD_BAR = 0.3;
const TURBO_SPOOL_HEADROOM_BAR = 1.5; // vuot 1.5 bar tren nguong -> spool toi da
function clampRpmRatio(rpm, maxRpm) { if (!maxRpm || maxRpm <= 0) return 0; return Math.max(0, Math.min(1, rpm / maxRpm)); }
// Missing/non-finite telemetry falls back instead of poisoning AudioParams with NaN.
function finite(value, fallback) { return Number.isFinite(value) ? value : fallback; }

export function updateVoiceDispatch({ v, t, ratio, throttle, boostBar, snap, jdm, engineType, fluttering, tuneScale } = {}) {
  if (!v || !Number.isFinite(t)) return;
  const ratioSafe = clampRpmRatio(finite(ratio, 0), 1);
  const throttleSafe = finite(throttle, 0);
  const boostSafe = finite(boostBar, 0);
  const tuneScaleSafe = finite(tuneScale, 0.9); // audio.js default: 0.7 + 0.8 * 0.25
  if (v.kind === 'supra') {
    const minFreq = finite(jdm?.baseFreq?.min, 60), maxFreq = finite(jdm?.baseFreq?.max, 420);
    const fundFreq = minFreq + ratioSafe * (maxFreq - minFreq);
    v.main?.frequency?.setTargetAtTime(fundFreq, t, 0.03);
    if (engineType === 'ICE-TURBO' && jdm?.harmonics && v.sub) v.sub?.frequency?.setTargetAtTime(fundFreq * finite(jdm.harmonics[1], 1), t, 0.03);
    v.filter?.frequency?.setTargetAtTime(500 + throttleSafe * 2600, t, 0.08);
    if (v.turbo && jdm?.turboFreq) {
      const turboMin = finite(jdm.turboFreq.min, 0), turboMax = finite(jdm.turboFreq.max, turboMin);
      const turboFreq = turboMin + Math.max(0, boostSafe) * (turboMax - turboMin);
      v.turbo?.frequency?.setTargetAtTime(Math.max(turboMin, Math.min(turboMax, turboFreq)), t, 0.05);
    }
    // Turbo spool: im lang duoi 0.3 bar, rit tang dan khi vuot nguong (spec 0.3 bar)
    const spool = clampRpmRatio(Math.max(0, boostSafe - TURBO_SPOOL_THRESHOLD_BAR), TURBO_SPOOL_HEADROOM_BAR);
    const turboGainVal = (fluttering ? 0.22 : spool * finite(jdm?.turboGainBase, 0) * 2.2) * tuneScaleSafe;
    v.turboGain?.gain?.setTargetAtTime(Math.max(0, turboGainVal), t, 0.02);
  } else if (v.kind === 'ev') {
    v.main?.frequency?.setTargetAtTime(60 + ratioSafe * 1400, t, 0.03);
    v.harm?.frequency?.setTargetAtTime(120 + ratioSafe * 2800, t, 0.03);
    const powerKw = finite(snap?.powerKw, 0);
    v.whine?.frequency?.setTargetAtTime(500 + Math.abs(powerKw) * 4 + ratioSafe * 2500, t, 0.05);
  } else if (v.kind === 'f1') {
    v.main?.frequency?.setTargetAtTime(80 + ratioSafe * 900, t, 0.02);
    v.sub?.frequency?.setTargetAtTime(40 + ratioSafe * 450, t, 0.02);
  }
}
