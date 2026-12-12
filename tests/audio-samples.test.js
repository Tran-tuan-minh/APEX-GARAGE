import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../audio.js';

afterEach(() => vi.unstubAllGlobals());

describe('Vehicle audio samples', () => {
  it('maps supplied clips to vehicle IDs and keeps synth audio for unmatched cars', () => {
    const audio = new AudioEngine();
    for (const carId of ['supra', 'ev', 'f1', 's15', 'ae86', 'nsx', 'r34', 'rx7']) {
      audio.setCar(carId, { engineType: 'ICE-TURBO' });
      expect(audio.sampleTrackId).toBe(carId);
    }

    audio.setCar('unmatched-car', { engineType: 'ICE-NA' });
    expect(audio.sampleTrackId).toBeNull();

    audio.setJdmProfile('ae86');
    expect(audio.sampleTrackId).toBe('ae86');
  });

  it('loads the browser-compatible named AE86 sample first', async () => {
    const audio = new AudioEngine();
    const decoded = { duration: 1 };
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    });
    audio.ctx = { decodeAudioData: vi.fn().mockResolvedValue(decoded) };
    vi.stubGlobal('fetch', fetcher);

    await expect(audio._loadAudioBuffer('ae86')).resolves.toBe(decoded);
    expect(fetcher).toHaveBeenCalledWith('assets/audio/AE86 Trueno.mp3');
  });

  it('uses a matching sound profile for every catalog vehicle and clamps volume', () => {
    const audio = new AudioEngine();
    for (const carId of ['supra', 'ev', 'f1', 'r34', 'rx7', 's15', 'ae86', 'nsx']) {
      audio.setCar(carId, { engineType: 'ICE-TURBO' });
      expect(audio.jdmProfileId).toBe(carId);
      expect(audio.sampleTrackId).toBe(carId);
    }

    expect(audio.setVolume(0.75)).toBe(0.75);
    expect(audio.setVolume(2)).toBe(1);
    expect(audio.setVolume(-1)).toBe(0);
    expect(audio.setVolume(Number.NaN)).toBe(0);
  });
});
