// The master bus: the pad bus corner at 2700 Hz, one shared reverb engine used
// as an insert with a per-layer send and dry gain, a limiter and the meter.
//
// The reverb is a feedback delay network, not convolution: eight delay lines, a
// damping lowpass in every loop, delay lengths modulated by a slow LFO, an 8 to
// 12 second decay and a 40 to 90 ms pre-delay. Left and right are tapped from
// different lines, so the width comes from the engine and never from a panner
// (README 4.4).
//
// The mixing matrix is deliberately lossy rather than a Hadamard: each line
// feeds itself and two neighbours, and its weights sum to one. That keeps the
// spectral radius at or below the per-line decay gain by construction, so the
// network cannot run away, and it still diffuses across lines. See the pull
// request for why the Hadamard version did not survive contact with Web Audio.

import * as Tone from 'tone';
import { MIX, PAD, REVERB } from './style.js';
import { randomRange, rngFor } from './random.js';
import { ceilingAmplitude, ceilingCurve } from './levelMath.js';

export interface Master {
  readonly padInput: Tone.Gain;
  readonly bassInput: Tone.Gain;
  rms(): number;
  peak(): number;
  setSend(value: number): void;
  dispose(): void;
}

interface Fdn {
  readonly input: AudioNode;
  readonly outL: AudioNode;
  readonly outR: AudioNode;
  dispose(): void;
}

/** Each line feeds itself and two neighbours; the weights sum to one. */
const MIXING: readonly (readonly [number, number])[] = [[0, 0.6], [1, 0.25], [3, 0.15]];

function createFdn(seed: string, context: BaseAudioContext): Fdn {
  const rng = rngFor(seed, 'reverb');
  const decaySeconds = randomRange(rng, REVERB.decaySeconds[0], REVERB.decaySeconds[1]);
  const dampingHz = randomRange(rng, REVERB.dampingHz[0], REVERB.dampingHz[1]);
  const modulationHz = randomRange(rng, REVERB.modulationHz[0], REVERB.modulationHz[1]);
  const depthSeconds = REVERB.modulationDepthMs / 1000;
  const count = REVERB.linesMs.length;

  const input = context.createGain();
  input.gain.value = 1 / Math.sqrt(count);
  const outL = context.createGain();
  const outR = context.createGain();

  const delays: DelayNode[] = [];
  const feedbacks: GainNode[] = [];
  const sums: GainNode[] = [];

  for (let i = 0; i < count; i++) {
    const lengthSeconds =
      (REVERB.linesMs[i] / 1000) * (1 + randomRange(rng, -REVERB.lengthJitter, REVERB.lengthJitter));
    const delay = context.createDelay(0.25);
    delay.delayTime.value = lengthSeconds;
    const damping = context.createBiquadFilter();
    damping.type = 'lowpass';
    damping.frequency.value = dampingHz;
    damping.Q.value = 0.3;
    const feedback = context.createGain();
    // Per-pass gain for this line's own length, so every line decays in T60.
    feedback.gain.value = 10 ** ((-3 * lengthSeconds) / decaySeconds);
    delay.connect(damping);
    damping.connect(feedback);
    delays.push(delay);
    feedbacks.push(feedback);
    sums.push(context.createGain());
  }

  for (let i = 0; i < count; i++) {
    for (const [offset, weight] of MIXING) {
      const tap = context.createGain();
      tap.gain.value = weight;
      feedbacks[i].connect(tap);
      tap.connect(sums[(i + offset) % count]);
    }
  }

  for (let j = 0; j < count; j++) {
    input.connect(sums[j]);
    sums[j].connect(delays[j]);
  }

  // Slow modulation of the delay lengths: the tail breathes and never settles
  // into a static metallic ring.
  const modulation = context.createOscillator();
  modulation.frequency.value = modulationHz;
  const depth = context.createGain();
  depth.gain.value = depthSeconds;
  modulation.connect(depth);
  modulation.start();
  delays.forEach((delay, i) => {
    const scale = context.createGain();
    scale.gain.value = i % 2 === 0 ? 1 : -1;
    depth.connect(scale);
    scale.connect(delay.delayTime);
  });

  const tapsL: readonly (readonly [number, number])[] = [[0, 0.62], [2, 0.36], [4, 0.22], [6, 0.14]];
  const tapsR: readonly (readonly [number, number])[] = [[1, 0.62], [3, 0.36], [5, 0.22], [7, 0.14]];
  for (const [index, gain] of tapsL) {
    const tap = context.createGain();
    tap.gain.value = gain;
    delays[index].connect(tap);
    tap.connect(outL);
  }
  for (const [index, gain] of tapsR) {
    const tap = context.createGain();
    tap.gain.value = gain;
    delays[index].connect(tap);
    tap.connect(outR);
  }

  return {
    input,
    outL,
    outR,
    dispose(): void {
      modulation.stop();
      modulation.disconnect();
      for (const node of [...delays, ...feedbacks, ...sums]) node.disconnect();
      input.disconnect();
      outL.disconnect();
      outR.disconnect();
    },
  };
}

export function createMaster(seed: string): Master {
  const rng = rngFor(seed, 'master');
  const preDelaySeconds = randomRange(rng, REVERB.preDelayMs[0], REVERB.preDelayMs[1]) / 1000;
  const raw = Tone.getContext().rawContext as unknown as AudioContext;

  const padInput = new Tone.Gain(1);
  const busEq = new Tone.Filter({ type: 'lowpass', frequency: PAD.busLowpassHz, Q: 0.4, rolloff: -12 });
  const dryGain = new Tone.Gain(REVERB.dry);
  const sendGain = new Tone.Gain(REVERB.send);
  // The bass takes the same shared reverb as an insert, mostly dry and with a
  // smaller send, so its low end does not muddy the space the pads sit in.
  const bassInput = new Tone.Gain(1);
  const bassDry = new Tone.Gain(REVERB.bassDry);
  const bassSend = new Tone.Gain(REVERB.bassSend);
  const preDelay = new Tone.Delay(preDelaySeconds, 0.3);
  const fdn = createFdn(seed, raw);
  const merge = raw.createChannelMerger(2);
  const wetTrim = new Tone.Gain(REVERB.wetTrim);
  const sum = new Tone.Gain(1);
  // The level pass: one static makeup gain here, then peak control at the end of
  // the chain. Nothing else in the mix changes.
  const masterGain = new Tone.Gain(10 ** (MIX.masterDb / 20));
  // The ceiling: identity below the knee, tanh to just under MIX.ceilingDb above
  // it. See src/levelMath.ts for why this is a shaper and not a compressor.
  const ceilingShape = { ceiling: ceilingAmplitude(MIX.ceilingDb), knee: MIX.ceilingKnee };
  const ceiling = new Tone.WaveShaper(ceilingCurve(ceilingShape));
  const analyser = raw.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.3;
  const samples = new Float32Array(analyser.fftSize);

  padInput.connect(busEq);
  busEq.connect(dryGain);
  dryGain.connect(sum);
  busEq.connect(sendGain);
  sendGain.connect(preDelay);
  bassInput.connect(bassDry);
  bassDry.connect(sum);
  bassInput.connect(bassSend);
  bassSend.connect(preDelay);
  preDelay.connect(fdn.input);
  fdn.outL.connect(merge, 0, 0);
  fdn.outR.connect(merge, 0, 1);
  merge.connect(wetTrim.input);
  wetTrim.connect(sum);
  sum.connect(masterGain);
  masterGain.connect(ceiling);
  ceiling.connect(analyser);
  analyser.connect(raw.destination);

  return {
    padInput,
    bassInput,
    rms(): number {
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (let i = 0; i < samples.length; i++) energy += samples[i] * samples[i];
      return Math.sqrt(energy / samples.length);
    },
    peak(): number {
      analyser.getFloatTimeDomainData(samples);
      let max = 0;
      for (let i = 0; i < samples.length; i++) max = Math.max(max, Math.abs(samples[i]));
      return max;
    },
    setSend(value: number): void {
      sendGain.gain.rampTo(value, 0.2);
    },
    dispose(): void {
      analyser.disconnect();
      fdn.dispose();
      ceiling.dispose();
      masterGain.dispose();
      sum.dispose();
      wetTrim.dispose();
      merge.disconnect();
      preDelay.dispose();
      sendGain.dispose();
      dryGain.dispose();
      busEq.dispose();
      padInput.dispose();
      bassSend.dispose();
      bassDry.dispose();
      bassInput.dispose();
    },
  };
}
