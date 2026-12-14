// The master ceiling: the curve the last node in the chain shapes the mix with.
//
// A Web Audio compressor cannot hold a ceiling. Its curve is normalised so that
// 0 dBFS in is 0 dBFS out, which means a peak that reaches full scale is passed
// at full scale however hard the ratio is set; that is why the mix's peaks rose
// with the makeup gain and landed above it. So the ceiling is a shaper, and its
// job is narrow: leave everything below the knee untouched, and bring whatever
// is above it to just under the ceiling.
//
// The mix's loudest moment is not a transient. Measured on the 90 s render of
// seed kh7m2pqa, the signal stays within 1 dB of its peak for about 60 ms either
// side, so this is a sustained section being shaved by a decibel or so, not a
// click being caught. Below the knee the curve is the identity, so the gain is
// unchanged and the dynamics are untouched; above it, tanh reaches the ceiling
// asymptotically, with a slope of one at the knee so nothing kinks.

export interface CeilingShape {
  readonly ceiling: number;
  readonly knee: number;
}

/** The ceiling as a linear amplitude, from a level in dBFS. */
export function ceilingAmplitude(ceilingDb: number): number {
  return 10 ** (ceilingDb / 20);
}

/**
 * The shaped value for an input sample. Inputs beyond the shaper's ±1 range are
 * clamped by the WaveShaper itself, and this curve is already flat there.
 */
export function shapeSample(x: number, shape: CeilingShape): number {
  const magnitude = Math.abs(x);
  if (magnitude <= shape.knee) return x;
  const span = shape.ceiling - shape.knee;
  if (span <= 0) return Math.sign(x) * shape.ceiling;
  const shaped = shape.knee + span * Math.tanh((magnitude - shape.knee) / span);
  return Math.sign(x) * shaped;
}

/** The WaveShaper curve: `points` samples across the shaper's -1 to 1 input. */
export function ceilingCurve(shape: CeilingShape, points = 4096): Float32Array {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const input = (i / (points - 1)) * 2 - 1;
    curve[i] = shapeSample(input, shape);
  }
  return curve;
}
