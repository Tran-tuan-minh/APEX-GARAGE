// audio.js â€” Web Audio synthesis + JDM engine/turbo sound widget (created only from Ignition click -> autoplay-safe).
const FLUTTER_DURATION = 0.8;
const TURBO_SPOOL_THRESHOLD_BAR = 0.3;
const TURBO_SPOOL_HEADROOM_BAR = 1.5; // vuot 1.5 bar tren nguong -> spool toi da
// ---------- JDM sound profiles ----------
const JDM_SOUND_PROFILES = {
  supra: { id: 'supra', name: '2JZ-GTE Twin-Turbo (Supra)', engineType: 'ICE-TURBO', idleRpm: 800, maxRpm: 8500,
    baseFreq: { min: 60, max: 420 }, harmonics: [1.0, 0.55, 0.35, 0.22, 0.14],
    turboFreq: { min: 550, max: 1600 }, turboGainBase: 0.04,
    bov: { enabled: true, stutterBursts: 7, stutterRateHz: 24, crackleIntensity: 0.55 }, accentColor: '#f5a623' },
  r34: { id: 'r34', name: 'RB26DETT Twin-Turbo (Skyline GT-R R34)', engineType: 'ICE-TURBO', idleRpm: 800, maxRpm: 7000,
    baseFreq: { min: 55, max: 380 }, harmonics: [1.0, 0.6, 0.4, 0.25, 0.16],
    turboFreq: { min: 600, max: 1800 }, turboGainBase: 0.05,
    bov: { enabled: true, stutterBursts: 9, stutterRateHz: 28, crackleIntensity: 0.6 }, accentColor: '#00E5FF' },
  rx7: { id: 'rx7', name: '13B-REW Rotary (RX-7 FD3S)', engineType: 'ICE-TURBO', idleRpm: 850, maxRpm: 9000,
    baseFreq: { min: 70, max: 500 }, harmonics: [1.0, 0.45, 0.28, 0.18],
    turboFreq: { min: 700, max: 2000 }, turboGainBase: 0.06,
    bov: { enabled: true, stutterBursts: 11, stutterRateHz: 32, crackleIntensity: 0.65 }, accentColor: '#f5a623' },
  ae86: { id: 'ae86', name: '4A-GE NA (AE86 Trueno)', engineType: 'ICE-NA', idleRpm: 900, maxRpm: 7800,
    baseFreq: { min: 65, max: 340 }, harmonics: [1.0, 0.5, 0.3],
    turboFreq: { min: 0, max: 0 }, turboGainBase: 0,
    bov: { enabled: false, stutterBursts: 0, stutterRateHz: 0, crackleIntensity: 0.25 }, accentColor: '#e8e8e8' },
  nsx: { id: 'nsx', name: 'C30A V6 NA (Honda NSX)', engineType: 'ICE-NA', idleRpm: 850, maxRpm: 8000,
    baseFreq: { min: 55, max: 360 }, harmonics: [1.0, 0.65, 0.4, 0.2],
    turboFreq: { min: 0, max: 0 }, turboGainBase: 0,
    bov: { enabled: false, stutterBursts: 0, stutterRateHz: 0, crackleIntensity: 0.3 }, accentColor: '#d42b2b' },
};
function buildJdmProfile(carId) { return JDM_SOUND_PROFILES[carId] || JDM_SOUND_PROFILES.supra; }

// BOV "stutututu" helper â€” rapid noise bursts when throttling down from high boost.
function bovStutter(audioCtx, masterGain, profile, now) {
  const bov = profile.bov; if (!bov.enabled) return;
  const burstMs = 1000 / bov.stutterRateHz;
  for (let i = 0; i < bov.stutterBursts; i++) {
    const startAt = now + i * (burstMs / 1000);
    const src = audioCtx.createBufferSource();
    const len = Math.floor(audioCtx.sampleRate * 0.045);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const d = buf.getChannelData(0); for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / len);
    src.buffer = buf;
    const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 1600; bp.Q.value = 1.0 + Math.random();
    const g = audioCtx.createGain(); const peak = 0.18 + bov.crackleIntensity * 0.45;
    g.gain.setValueAtTime(0.0001, startAt); g.gain.exponentialRampToValueAtTime(peak, startAt + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, startAt + 0.04);
    src.connect(bp); bp.connect(g); g.connect(masterGain);
    src.onended = () => { try { src.disconnect(); } catch {} try { bp.disconnect(); } catch {} try { g.disconnect(); } catch {}; };
    src.start(startAt, 0, 0.045);
  }
}
export class AudioEngine {
  // Class body omitted in this header snippet -- full implementation in audio.js.
}
