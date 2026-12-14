// The sub bass drone: the foundation layer (README 3.1). One note per four bars,
// the drawn chord's root in octave 1, so the drone and the pad are harmonically
// locked. A sine fundamental with a quiet triangle beside it, gently saturated,
// low-passed, and played polyphonically: a new note attacks over 7.5 s while the
// previous one is still releasing over 8 s, so a note change is a crossfade
// rather than an event. Movement is a free-running cutoff LFO and a few cents of
// pitch drift, never a performed note. Everything is centred: no panner.

import * as Tone from 'tone';
import { BAR_SECONDS, BASS } from './style.js';
import { cutoffSweepHz } from './padMath.js';
import { mulberry32, randomRange } from './random.js';
import type { NoteEvent } from './score.js';

export interface BassLayer {
  readonly output: Tone.Gain;
  trigger(event: NoteEvent, when: number): void;
  stop(when?: number): void;
  dispose(): void;
  activeVoices(): number;
}

interface Voice {
  release(when: number): void;
  dispose(): void;
}

/**
 * A soft tanh shaper. Its small-signal slope is exactly one (tanh(drive*x)/drive),
 * so it adds harmonics without also adding level, and its output can never pass
 * tanh(drive)/drive, so nothing downstream clips on it.
 */
function saturationCurve(drive: number): Float32Array {
  const length = 2048;
  const curve = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = (i / (length - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / drive;
  }
  return curve;
}

export function createBassLayer(destination: Tone.InputNode): BassLayer {
  const voiceBus = new Tone.Gain(1);
  const output = new Tone.Gain(1);
  const shaper = new Tone.WaveShaper(saturationCurve(BASS.drive));

  voiceBus.connect(shaper);
  shaper.connect(output);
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

    // A sine fundamental with a quiet triangle beside it: the sine carries the
    // weight, the triangle adds just enough harmonic for small speakers, and the
    // shaper below supplies the rest.
    const sine = keep(new Tone.Oscillator({ type: 'sine', frequency }).start(when));
    const triangle = keep(new Tone.Oscillator({ type: 'triangle', frequency }).start(when));
    const triangleGain = keep(new Tone.Gain(BASS.triangleMix));
    const mix = keep(new Tone.Gain(1));
    sine.connect(mix);
    triangle.connect(triangleGain);
    triangleGain.connect(mix);

    // Pitch bloom: each note arrives a few cents flat and settles sharp over the
    // attack, then drifts on a free-running LFO of four to eight bars. Small
    // enough that it is never heard as a pitch event, large enough that the
    // drone does not sit still.
    //
    // The bloom and the drift are summed into one detune signal before it reaches
    // the oscillators, because a signal connected to a param replaces the param's
    // scheduled values rather than adding to them (see cutoffSweepHz in
    // padMath.ts). Connecting the drift LFO straight to detune would cancel the
    // bloom ramp and leave the note drifting around zero.
    const bloom = keep(new Tone.Signal(BASS.bloomStartCents));
    bloom.setValueAtTime(BASS.bloomStartCents, when);
    bloom.linearRampToValueAtTime(BASS.bloomEndCents, when + BASS.attack);
    const driftBars = randomRange(rng, BASS.driftBars[0], BASS.driftBars[1]);
    const drift = keep(
      new Tone.LFO({
        frequency: 1 / (driftBars * BAR_SECONDS),
        min: -BASS.driftCents,
        max: BASS.driftCents,
        phase: rng() * 360,
      }).start(when),
    );
    const detune = keep(new Tone.Add(0));
    bloom.connect(detune);
    drift.connect(detune.addend);
    detune.connect(sine.detune);
    detune.connect(triangle.detune);

    // The cutoff LFO carries the whole cutoff, base included, for the reason the
    // pad's does: a signal connected to the frequency param replaces the param's
    // value, so an LFO carrying only the depth would sweep this filter from 0 Hz
    // and the drone would vanish at the bottom of every sweep.
    const baseCutoff = randomRange(rng, BASS.cutoffHz[0], BASS.cutoffHz[1]);
    const depth = randomRange(rng, BASS.cutoffDepthHz[0], BASS.cutoffDepthHz[1]);
    const cutoff = cutoffSweepHz(baseCutoff, depth);
    const filter = keep(
      new Tone.Filter({ type: 'lowpass', frequency: cutoff.min, Q: BASS.filterQ, rolloff: -24 }),
    );
    const cutoffBars = randomRange(rng, BASS.cutoffLfoBars[0], BASS.cutoffLfoBars[1]);
    const cutoffLfo = keep(
      new Tone.LFO({
        frequency: 1 / (cutoffBars * BAR_SECONDS),
        min: cutoff.min,
        max: cutoff.max,
        phase: rng() * 360,
      }).start(when),
    );
    cutoffLfo.connect(filter.frequency);

    const envelope = keep(
      new Tone.AmplitudeEnvelope({
        attack: BASS.attack,
        decay: BASS.decay,
        sustain: BASS.sustain,
        release: BASS.release,
      }),
    );
    const gain = keep(new Tone.Gain(BASS.level * event.velocity));

    mix.connect(filter);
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

    const lifeMs = Math.max(50, (attackAt - Tone.now() + event.duration + BASS.release + 2) * 1000);
    const voice: Voice = {
      release: (at: number): void => {
        envelope.triggerRelease(Math.max(at, Tone.now()));
        schedule(() => {
          voices.delete(voice);
          dispose();
        }, (BASS.release + 1) * 1000);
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
      // Two voices normally overlap; the cap only bounds a backgrounded tab that
      // resumes having missed several note changes at once.
      while (voices.size >= BASS.maxVoices) {
        const oldest = voices.values().next().value as Voice | undefined;
        if (!oldest) break;
        voices.delete(oldest);
        oldest.release(when);
      }
      voices.add(createVoice(event, when));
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
      shaper.dispose();
      voiceBus.dispose();
    },
    activeVoices(): number {
      return voices.size;
    },
  };
}
