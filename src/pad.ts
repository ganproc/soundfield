// The harmonic bed: the pad layer only. Two wavetables through one filter,
// unison voices, a free-running bipolar LFO on the wavetable position, a
// free-running unipolar LFO on the cutoff, a mono flanger, then the shared
// reverb through the master bus. Envelopes are the tutorial's: 5 s attack,
// 5 s decay, low sustain, 6 s release, so chords are never performed.

import * as Tone from 'tone';
import { BAR_SECONDS, PAD } from './style.js';
import { mulberry32, randomRange } from './random.js';
import { buildCrossfadeCurves, cutoffSweepHz, flangerDelaySweep } from './padMath.js';
import type { NoteEvent } from './score.js';

export interface PadLayer {
  readonly output: Tone.Gain;
  trigger(event: NoteEvent, when: number): void;
  setBrightness(value: number, ramp: number, when?: number): void;
  setLevel(value: number, ramp: number, when?: number): void;
  stop(when?: number): void;
  dispose(): void;
  activeVoices(): number;
}

interface Voice {
  release(when: number): void;
  dispose(): void;
}

interface Flanger {
  readonly input: Tone.Gain;
  readonly output: Tone.Gain;
  dispose(): void;
}

/** A mono flanger: a short delay modulated by a slow LFO, with feedback. */
function createFlanger(): Flanger {
  const input = new Tone.Gain(1);
  const output = new Tone.Gain(1);
  const dry = new Tone.Gain(1 - PAD.flanger.wet * 0.5);
  const wet = new Tone.Gain(PAD.flanger.wet);
  const delay = new Tone.Delay(PAD.flanger.delayMs / 1000, 0.05);
  const feedback = new Tone.Gain(PAD.flanger.feedback);
  // The delay LFO carries the whole delay time, not just its movement: a signal
  // connected to the delay param replaces its value rather than adding to it.
  const sweep = flangerDelaySweep(PAD.flanger.delayMs / 1000, PAD.flanger.depthMs / 1000);
  const lfo = new Tone.LFO({ frequency: PAD.flanger.rateHz, min: sweep.min, max: sweep.max }).start();

  input.connect(dry);
  dry.connect(output);
  input.connect(delay);
  delay.connect(wet);
  wet.connect(output);
  delay.connect(feedback);
  feedback.connect(delay);
  lfo.connect(delay.delayTime);

  return {
    input,
    output,
    dispose: () => {
      lfo.dispose();
      feedback.dispose();
      delay.dispose();
      wet.dispose();
      dry.dispose();
      output.dispose();
      input.dispose();
    },
  };
}

function mapBrightness(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  return PAD.brightnessHz[0] + clamped * (PAD.brightnessHz[1] - PAD.brightnessHz[0]);
}

export function createPadLayer(destination: Tone.InputNode): PadLayer {
  const voiceBus = new Tone.Gain(1);
  const flanger = createFlanger();
  // Section brightness opens and closes the bed without touching the fixed
  // 2700 Hz bus corner in master/.
  const brightness = new Tone.Filter({ type: 'lowpass', frequency: PAD.brightnessHz[1], Q: 0.4, rolloff: -12 });
  const output = new Tone.Gain(1);

  voiceBus.connect(flanger.input);
  flanger.output.connect(brightness);
  brightness.connect(output);
  output.connect(destination);

  const voices = new Set<Voice>();
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const schedule = (fn: () => void, delayMs: number): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, delayMs);
    timers.add(timer);
  };

  const createVoice = (event: NoteEvent, when: number): Voice => {
    const rng = mulberry32(event.variant >>> 0);
    const nodes: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(node: T): T => {
      nodes.push(node);
      return node;
    };
    const frequency = Tone.Frequency(event.pitch, 'midi').toFrequency();

    // Two wavetables, three unison voices each, crossfaded by the position LFO.
    // Both gains start at zero and are driven entirely by the shaped position
    // signal, so nothing here can drift with a param value that is not meant to
    // be there.
    const wavetableGains = [keep(new Tone.Gain(0)), keep(new Tone.Gain(0))];
    const partialSets: readonly (readonly number[])[] = [PAD.partialsDark, PAD.partialsGlassy];
    for (let w = 0; w < partialSets.length; w++) {
      for (let u = 0; u < PAD.unison; u++) {
        const osc = keep(
          new Tone.Oscillator({ type: 'custom', partials: [...partialSets[w]], frequency }).start(when),
        );
        osc.detune.value = (u - (PAD.unison - 1) / 2) * PAD.unisonDetuneCents + randomRange(rng, -2, 2);
        const gain = keep(new Tone.Gain(1 / PAD.unison));
        osc.connect(gain);
        gain.connect(wavetableGains[w]);
      }
    }

    const position = keep(new Tone.Gain(1));
    const slowOne = randomRange(rng, PAD.wavetableLfoBars[0], PAD.wavetableLfoBars[1]);
    const slowTwo = randomRange(rng, PAD.wavetableLfoBars[0], PAD.wavetableLfoBars[1]);
    const lfoOne = keep(
      new Tone.LFO({ frequency: 1 / (slowOne * BAR_SECONDS), min: 0, max: 0.62, phase: rng() * 360 }).start(when),
    );
    const lfoTwo = keep(
      new Tone.LFO({ frequency: 1 / (slowTwo * BAR_SECONDS), min: 0, max: 0.38, phase: rng() * 360 }).start(when),
    );
    lfoOne.connect(position);
    lfoTwo.connect(position);
    // Equal-power crossfade: each gain is its own shaped copy of the position,
    // cos(p*pi/2) for the dark table and sin(p*pi/2) for the glassy one, so the
    // summed power stays constant as the position moves. The previous wiring
    // drove the second gain from an inverted copy of the same signal, which
    // makes the two tables sum against each other instead of crossfading.
    const curves = buildCrossfadeCurves();
    const darkCurve = keep(new Tone.WaveShaper(curves.dark));
    const glassyCurve = keep(new Tone.WaveShaper(curves.glassy));
    position.connect(darkCurve);
    position.connect(glassyCurve);
    darkCurve.connect(wavetableGains[0].gain);
    glassyCurve.connect(wavetableGains[1].gain);

    // One filter per voice, its cutoff swept by a free-running unipolar LFO at
    // four bars, exactly the tutorial's pad filter movement. The LFO carries
    // the whole cutoff, base included, because a signal connected to the
    // frequency param replaces the param's own value rather than adding to it:
    // an offset-only LFO swept the filter from 0 Hz and the voice vanished at
    // the bottom of every sweep. See cutoffSweepHz in padMath.ts.
    const baseCutoff = randomRange(rng, PAD.cutoffHz[0], PAD.cutoffHz[1]);
    const depth = randomRange(rng, PAD.cutoffDepthHz[0], PAD.cutoffDepthHz[1]);
    const cutoff = cutoffSweepHz(baseCutoff, depth);
    const filter = keep(new Tone.Filter({ type: 'lowpass', frequency: cutoff.min, Q: PAD.filterQ, rolloff: -24 }));
    const cutoffLfo = keep(
      new Tone.LFO({
        frequency: 1 / (PAD.cutoffLfoBars * BAR_SECONDS),
        min: cutoff.min,
        max: cutoff.max,
        phase: rng() * 360,
      }).start(when),
    );
    cutoffLfo.connect(filter.frequency);

    const envelope = keep(
      new Tone.AmplitudeEnvelope({
        attack: PAD.attack,
        decay: PAD.decay,
        sustain: PAD.sustain,
        release: PAD.release,
      }),
    );
    const gain = keep(new Tone.Gain(PAD.level * event.velocity));

    wavetableGains[0].connect(filter);
    wavetableGains[1].connect(filter);
    filter.connect(envelope);
    envelope.connect(gain);
    gain.connect(voiceBus);

    const attackAt = Math.max(when, Tone.now() + 0.005);
    envelope.triggerAttackRelease(event.duration, attackAt, 1);

    const dispose = (): void => {
      for (const node of nodes) {
        try {
          node.dispose();
        } catch {
          // A node already disposed with its parent: nothing to do.
        }
      }
      nodes.length = 0;
    };

    const lifeMs = Math.max(50, (attackAt - Tone.now() + event.duration + PAD.release + 2) * 1000);
    const voice: Voice = {
      release: (at: number): void => {
        envelope.triggerRelease(Math.max(at, Tone.now()));
        schedule(() => {
          voices.delete(voice);
          dispose();
        }, (PAD.release + 1) * 1000);
      },
      dispose,
    };
    schedule(() => {
      voices.delete(voice);
      dispose();
    }, lifeMs);

    return voice;
  };

  return {
    output,
    trigger(event: NoteEvent, when: number): void {
      voices.add(createVoice(event, when));
    },
    setBrightness(value: number, ramp: number, when?: number): void {
      brightness.frequency.rampTo(mapBrightness(value), ramp, when);
    },
    setLevel(value: number, ramp: number, when?: number): void {
      output.gain.rampTo(Math.min(1, Math.max(0, value)), ramp, when);
    },
    stop(when?: number): void {
      const at = when ?? Tone.now();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      for (const voice of voices) voice.release(at);
      voices.clear();
    },
    dispose(): void {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      for (const voice of voices) voice.dispose();
      voices.clear();
      output.dispose();
      brightness.dispose();
      flanger.dispose();
      voiceBus.dispose();
    },
    activeVoices(): number {
      return voices.size;
    },
  };
}
