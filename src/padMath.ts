// The pad voice's pure arithmetic: the wavetable crossfade law and the filter
// sweep. Kept out of pad.ts, which needs a Web Audio context, so the test suite
// can check both without one.

/**
 * Gains for a crossfade position in [0, 1]: the dark table's gain and the
 * glassy table's.
 *
 * Equal power rather than linear. The two wavetables are different waveforms,
 * so their sum is only partly correlated, and a linear pair of gains (p, 1 - p)
 * dips by up to 3 dB in the middle of the sweep. cos/sin keeps the summed power
 * constant as the position moves, so the pad's level does not ride the LFO that
 * moves its timbre.
 */
export function equalPowerGains(position: number): { dark: number; glassy: number } {
  const clamped = Math.min(1, Math.max(0, position));
  return {
    dark: Math.cos((clamped * Math.PI) / 2),
    glassy: Math.sin((clamped * Math.PI) / 2),
  };
}

/**
 * The same law as a WaveShaper curve. The position is an audio-rate signal, so
 * the two gains are produced by shaping that signal rather than by setting a
 * value: points cover the shaper's -1 to 1 input range, and everything below 0
 * maps to the position 0 gain.
 */
export function buildCrossfadeCurves(points = 2048): { dark: Float32Array; glassy: Float32Array } {
  const dark = new Float32Array(points);
  const glassy = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const input = (i / (points - 1)) * 2 - 1;
    const gains = equalPowerGains(input);
    dark[i] = gains.dark;
    glassy[i] = gains.glassy;
  }
  return { dark, glassy };
}

export interface Sweep {
  readonly min: number;
  readonly max: number;
}

/**
 * The pad filter's cutoff sweep: base to base plus depth.
 *
 * The LFO supplies the whole cutoff, base included, and that is deliberate.
 * Connecting a signal to a Web Audio param does not add to the param's value:
 * Tone's connectSignal cancels the param's scheduled values and sets it to 0 at
 * time 0, so an LFO carrying only an offset replaces the base cutoff instead of
 * moving it. The filter then sweeps from 0 Hz, which silences the voice at the
 * bottom of every sweep. Carrying base to base + depth is the same movement with
 * the base included, and it stays correct whether or not the param is zeroed.
 */
export function cutoffSweepHz(baseHz: number, depthHz: number): Sweep {
  return { min: baseHz, max: baseHz + depthHz };
}

/**
 * The flanger's delay sweep, in seconds. Same trap as the cutoff: the delay
 * LFO has to carry the whole delay time, not just its movement, or the delay is
 * clamped at zero and the flanger stops being one.
 */
export function flangerDelaySweep(baseSeconds: number, depthSeconds: number): Sweep {
  return {
    min: Math.max(0, baseSeconds - depthSeconds),
    max: baseSeconds + depthSeconds,
  };
}
