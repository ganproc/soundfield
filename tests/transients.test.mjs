// The discontinuity check, and evidence that it has teeth.
//
// Node has no AudioContext and the repository takes no dependency for one, so
// this renders a model of the mix rather than the graph: the pad's two wavetable
// partial sets from src/style.ts, one chord every four bars with the tutorial's
// 5 s attack and 5 s decay to a 0.18 sustain, and the bass layer's sine
// fundamental with its 7.5 s attack. The analysis under test is the real one,
// src/transients.ts, which is what a render of the actual graph is checked with.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DISCONTINUITY_LIMIT,
  analyseDiscontinuities,
  passesDiscontinuityCheck,
} from '../dist-test/transients.js';
import { BAR_SECONDS, BARS_PER_CHORD, PAD } from '../dist-test/style.js';

const SR = 8000; // the pad and the bass both live below 1.5 kHz
const SECONDS = 90;
const CHORD_SECONDS = BARS_PER_CHORD * BAR_SECONDS;
const CHORDS = Math.ceil(SECONDS / CHORD_SECONDS);

/** Adds one sine partial to a buffer by rotating a phasor. */
function addTone(buffer, frequency, amplitude, envelope) {
  const w = (2 * Math.PI * frequency) / SR;
  const c = Math.cos(w);
  const s = Math.sin(w);
  let x = 0;
  let y = amplitude;
  for (let i = 0; i < buffer.length; i++) {
    buffer[i] += y * envelope[i];
    const nx = x * c - y * s;
    const ny = x * s + y * c;
    x = nx;
    y = ny;
  }
}

/** The pad's envelope for one chord: 5 s attack, 5 s decay, 0.18 sustain, 6 s release. */
function padEnvelope(length) {
  const envelope = new Float32Array(length);
  const attack = Math.round(PAD.attack * SR);
  const decay = Math.round(PAD.decay * SR);
  const release = Math.round(PAD.release * SR);
  const held = Math.round(CHORD_SECONDS * SR);
  for (let i = 0; i < length; i++) {
    if (i < attack) envelope[i] = i / attack;
    else if (i < attack + decay) envelope[i] = 1 - (1 - PAD.sustain) * ((i - attack) / decay);
    else envelope[i] = PAD.sustain;
    if (i > held) {
      const into = i - held;
      envelope[i] *= into < release ? 1 - into / release : 0;
    }
  }
  return envelope;
}

/** A 90 s mix: four pad voices per chord, plus the bass's sine fundamental. */
function renderModel() {
  const length = SECONDS * SR;
  const mix = new Float32Array(length);
  const chordPitches = [42, 49, 54, 61];

  for (let chord = 0; chord < CHORDS; chord++) {
    const start = Math.round(chord * CHORD_SECONDS * SR);
    const span = Math.min(length - start, Math.round((CHORD_SECONDS + PAD.release) * SR));
    if (span <= 0) break;
    const envelope = padEnvelope(span);
    for (const pitch of chordPitches) {
      const frequency = 440 * 2 ** ((pitch - 69) / 12);
      for (let k = 0; k < PAD.partialsDark.length; k++) {
        const partial = frequency * (k + 1);
        if (partial > SR / 2) break;
        const target = mix.subarray(start, start + span);
        const tone = new Float32Array(span);
        addTone(tone, partial, PAD.partialsDark[k] * 0.05, envelope);
        for (let i = 0; i < span; i++) target[i] += tone[i];
      }
    }
  }

  // The bass: one note per chord, 7.5 s attack, sine fundamental near 41 Hz.
  const bass = new Float32Array(length);
  const bassEnvelope = new Float32Array(length);
  const bassAttack = Math.round(7.5 * SR);
  for (let i = 0; i < length; i++) bassEnvelope[i] = Math.min(1, i / bassAttack);
  addTone(bass, 41.2, 0.22, bassEnvelope);
  for (let i = 0; i < length; i++) mix[i] += bass[i];

  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(mix[i]));
  const trim = peak > 0 ? 0.7 / peak : 1;
  for (let i = 0; i < length; i++) mix[i] *= trim;
  return mix;
}

const clean = renderModel();

test('a smooth 90 s mix has no step above its own material', () => {
  const report = analyseDiscontinuities([clean], SR);
  assert.equal(report.frames, SECONDS * SR);
  assert.ok(report.p999Step > 0, 'the model has content');
  assert.ok(
    report.ratio <= DISCONTINUITY_LIMIT,
    `largest step is ${report.ratio.toFixed(2)}x the material's p99.9 at ${report.worstSeconds.toFixed(2)} s`,
  );
  assert.ok(passesDiscontinuityCheck(report));
});

test('a single-sample spike at a reported transient time fails the check', () => {
  const spiked = Float32Array.from(clean);
  const index = Math.round(45.1 * SR);
  spiked[index] += 0.35;
  const report = analyseDiscontinuities([spiked], SR);
  assert.ok(
    report.ratio > DISCONTINUITY_LIMIT,
    `a one-sample spike should be caught, ratio was ${report.ratio.toFixed(2)}`,
  );
  assert.ok(Math.abs(report.worstSeconds - 45.1) <= 1 / SR);
  assert.equal(passesDiscontinuityCheck(report), false);
});

test('a spike 14 dB above the surrounding material fails, which is the reported signature', () => {
  const spiked = Float32Array.from(clean);
  const index = Math.round(85.3 * SR);
  let local = 0;
  for (let i = index - SR * 0.01; i < index + SR * 0.01; i++) local = Math.max(local, Math.abs(clean[i]));
  spiked[index] += local * 10 ** (14 / 20);
  const report = analyseDiscontinuities([spiked], SR);
  assert.ok(report.ratio > DISCONTINUITY_LIMIT);
  assert.equal(passesDiscontinuityCheck(report), false);
});

test('a spike in the right channel is caught when the left is clean', () => {
  const left = Float32Array.from(clean);
  const right = Float32Array.from(clean);
  right[Math.round(58.3 * SR)] += 0.35;
  const report = analyseDiscontinuities([left, right], SR);
  assert.ok(report.ratio > DISCONTINUITY_LIMIT);
  assert.ok(Math.abs(report.worstSeconds - 58.3) <= 1 / SR);
});

test('a silent buffer reports nothing rather than dividing by zero', () => {
  const report = analyseDiscontinuities([new Float32Array(SR)], SR);
  assert.equal(report.maxStep, 0);
  assert.equal(report.ratio, 0);
  assert.equal(passesDiscontinuityCheck(report), true);
});
