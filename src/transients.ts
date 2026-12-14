// Discontinuity analysis for a rendered buffer.
//
// The failure this checks for is an isolated jump between two neighbouring
// samples: a voice disposed or a parameter stepped at an arbitrary moment
// leaves a step of a few milliseconds' worth of signal in one sample. A
// limiter cannot absorb it, because a limiter's gain envelope moves over
// milliseconds and the jump is one sample wide, so these are also what stops a
// mix being pushed to its loudness target.
//
// The test is relative rather than absolute: a buffer passes when its largest
// sample-to-sample step is within DISCONTINUITY_LIMIT times the buffer's own
// 99.9th percentile step. Material with real content has plenty of large steps
// at its loudest moments, so an absolute ceiling would either miss small
// spikes or reject a loud passage, and a spike is by definition a step the
// material does not otherwise produce.
//
// This module is deliberately free of Web Audio: it takes channel data, so the
// same rule can be applied to an offline render in the browser or to a model of
// one in the Node test suite.

export interface DiscontinuityReport {
  readonly frames: number;
  readonly sampleRate: number;
  /** The 99th and 99.9th percentile sample-to-sample steps, in sample units. */
  readonly p99Step: number;
  readonly p999Step: number;
  /** The largest step anywhere in the buffer, and where it is. */
  readonly maxStep: number;
  readonly worstSeconds: number;
  /** maxStep divided by p999Step: 1 is material that never steps unusually. */
  readonly ratio: number;
}

/**
 * How far above its own p99.9 a buffer's largest step may sit. A pure tone or a
 * smooth pad sits near 1 to 2; a single-sample spike lands in the tens.
 */
export const DISCONTINUITY_LIMIT = 4;

function percentile(sorted: Float64Array, fraction: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(fraction * (sorted.length - 1))));
  return sorted[index];
}

export function analyseDiscontinuities(
  channels: readonly Float32Array[],
  sampleRate: number,
): DiscontinuityReport {
  const frames = channels.length > 0 ? channels[0].length : 0;
  if (frames < 2 || channels.length === 0) {
    return { frames, sampleRate, p99Step: 0, p999Step: 0, maxStep: 0, worstSeconds: 0, ratio: 0 };
  }

  const steps = new Float64Array(frames - 1);
  for (let c = 0; c < channels.length; c++) {
    const data = channels[c];
    if (c === 0) {
      for (let i = 1; i < frames; i++) steps[i - 1] = Math.abs(data[i] - data[i - 1]);
    } else {
      for (let i = 1; i < frames; i++) {
        const step = Math.abs(data[i] - data[i - 1]);
        if (step > steps[i - 1]) steps[i - 1] = step;
      }
    }
  }

  let maxStep = 0;
  let worst = 0;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] > maxStep) {
      maxStep = steps[i];
      worst = i;
    }
  }

  const sorted = Float64Array.from(steps).sort();
  const p999Step = percentile(sorted, 0.999);
  return {
    frames,
    sampleRate,
    p99Step: percentile(sorted, 0.99),
    p999Step,
    maxStep,
    worstSeconds: (worst + 1) / sampleRate,
    ratio: p999Step > 0 ? maxStep / p999Step : 0,
  };
}

/** True when the buffer has no step the material itself does not produce. */
export function passesDiscontinuityCheck(report: DiscontinuityReport): boolean {
  return report.ratio <= DISCONTINUITY_LIMIT;
}
