// The pad voice's gain path, without a Web Audio context. The suite runs on
// Node, which has no AudioContext and no dependency is allowed for one, so this
// models the two things that decide the pad's own level: the wavetable crossfade
// and the filter sweep. Both laws come from src/padMath.ts, the same code the
// voice uses, and the numbers come from src/style.ts.

import test from 'node:test';
import assert from 'node:assert/strict';

import { buildCrossfadeCurves, cutoffSweepHz, equalPowerGains, flangerDelaySweep } from '../dist-test/padMath.js';
import { BAR_SECONDS, PAD } from '../dist-test/style.js';
import { rngFor } from '../dist-test/random.js';

const SR = 8000; // the pad has nothing above 1.5 kHz, so 8 kHz models it fully
const SECONDS = 60;

/** Adds one sine partial to a buffer by rotating a phasor. */
function addTone(buffer, frequency, amplitude) {
  const w = (2 * Math.PI * frequency) / SR;
  const c = Math.cos(w);
  const s = Math.sin(w);
  let x = 0;
  let y = amplitude;
  for (let i = 0; i < buffer.length; i++) {
    buffer[i] += y;
    const nx = x * c - y * s;
    const ny = x * s + y * c;
    x = nx;
    y = ny;
  }
}

function wavetable(partials, frequency, detunes) {
  const buffer = new Float32Array(SECONDS * SR);
  for (const detune of detunes) {
    const f = frequency * 2 ** (detune / 1200);
    for (let k = 0; k < partials.length; k++) addTone(buffer, f * (k + 1), partials[k] / detunes.length);
  }
  return buffer;
}

/** Two cascaded one-pole sections: close enough to the voice's 24 dB lowpass. */
function lowpass(buffer, cutoffAt) {
  const out = new Float32Array(buffer.length);
  let first = 0;
  let second = 0;
  let alpha = 0.5;
  for (let i = 0; i < buffer.length; i++) {
    if (i % 32 === 0) alpha = 1 - Math.exp((-2 * Math.PI * cutoffAt(i)) / SR);
    first = alpha * buffer[i] + (1 - alpha) * first;
    second = alpha * first + (1 - alpha) * second;
    out[i] = second;
  }
  return out;
}

function envelopeRangeDb(buffer, windowSeconds = 0.1, fromSeconds = 5) {
  const n = Math.round(windowSeconds * SR);
  const levels = [];
  for (let start = Math.round(fromSeconds * SR); start + n <= buffer.length; start += n) {
    let energy = 0;
    for (let i = start; i < start + n; i++) energy += buffer[i] * buffer[i];
    levels.push(20 * Math.log10(Math.max(Math.sqrt(energy / n), 1e-12)));
  }
  const min = Math.min(...levels);
  const max = Math.max(...levels);
  return { min, max, range: max - min };
}

/**
 * One sustained pad voice: both wavetables with the real partial sets and the
 * real unison spread, crossfaded by the position LFO pair, through the filter
 * sweep. `sweepFor` lets a test substitute a different cutoff range.
 */
function voiceEnvelope(seed, sweepFor = cutoffSweepHz) {
  const rng = rngFor(seed, 'pad-envelope-test');
  const frequency = 174.6; // F3, inside the pad register
  const detunes = (count, cents) =>
    Array.from({ length: count }, (_, u) => (u - (count - 1) / 2) * cents + (rng() * 4 - 2));

  const dark = wavetable(PAD.partialsDark, frequency, detunes(PAD.unison, PAD.unisonDetuneCents));
  const glassy = wavetable(PAD.partialsGlassy, frequency, detunes(PAD.unison, PAD.unisonDetuneCents));

  const base = PAD.cutoffHz[0] + rng() * (PAD.cutoffHz[1] - PAD.cutoffHz[0]);
  const depth = PAD.cutoffDepthHz[0] + rng() * (PAD.cutoffDepthHz[1] - PAD.cutoffDepthHz[0]);
  const sweep = sweepFor(base, depth);
  const lfoHz = 1 / (PAD.cutoffLfoBars * BAR_SECONDS);
  const phase = rng() * 2 * Math.PI;

  const mixed = new Float32Array(SECONDS * SR);
  const slowOne = PAD.wavetableLfoBars[0] + rng() * (PAD.wavetableLfoBars[1] - PAD.wavetableLfoBars[0]);
  const slowTwo = PAD.wavetableLfoBars[0] + rng() * (PAD.wavetableLfoBars[1] - PAD.wavetableLfoBars[0]);
  const phaseOne = rng() * 2 * Math.PI;
  const phaseTwo = rng() * 2 * Math.PI;

  for (let i = 0; i < mixed.length; i++) {
    const t = i / SR;
    // The two unipolar LFOs the voice sums: 0.62 and 0.38, so the position is 0..1.
    const position =
      0.62 * Math.sin(2 * Math.PI * (t / (slowOne * BAR_SECONDS)) + phaseOne) +
      0.38 * Math.sin(2 * Math.PI * (t / (slowTwo * BAR_SECONDS)) + phaseTwo);
    const gains = equalPowerGains(position);
    mixed[i] = gains.dark * dark[i] + gains.glassy * glassy[i];
  }

  const filtered = lowpass(mixed, (i) => {
    const t = i / SR;
    const lfo = (Math.sin(2 * Math.PI * lfoHz * t + phase) + 1) / 2;
    return sweep.min + lfo * (sweep.max - sweep.min);
  });
  return envelopeRangeDb(filtered);
}

test('the crossfade is equal power: the summed power does not move with position', () => {
  for (let i = 0; i <= 100; i++) {
    const gains = equalPowerGains(i / 100);
    const power = gains.dark ** 2 + gains.glassy ** 2;
    assert.ok(Math.abs(power - 1) < 1e-9, `position ${i / 100} gives power ${power}`);
    assert.ok(gains.dark >= 0 && gains.glassy >= 0, 'a crossfade gain went negative');
  }
  assert.ok(Math.abs(equalPowerGains(0).dark - 1) < 1e-9, 'position 0 should be the dark table alone');
  assert.ok(Math.abs(equalPowerGains(1).glassy - 1) < 1e-9, 'position 1 should be the glassy table alone');
  const middle = equalPowerGains(0.5);
  assert.ok(Math.abs(middle.dark - Math.SQRT1_2) < 1e-9 && Math.abs(middle.glassy - Math.SQRT1_2) < 1e-9);
});

test('the crossfade curves follow the same law and clamp outside the position range', () => {
  const curves = buildCrossfadeCurves(1024);
  assert.equal(curves.dark.length, 1024);
  assert.ok(Math.abs(curves.dark[0] - 1) < 1e-6, 'below the position range the dark table should be open');
  assert.ok(Math.abs(curves.glassy[0]) < 1e-6, 'below the position range the glassy table should be shut');
  assert.ok(Math.abs(curves.dark[1023]) < 1e-6);
  assert.ok(Math.abs(curves.glassy[1023] - 1) < 1e-6);
  for (let i = 0; i < 1024; i++) {
    const power = curves.dark[i] ** 2 + curves.glassy[i] ** 2;
    assert.ok(Math.abs(power - 1) < 1e-6, `curve point ${i} has power ${power}`);
  }
});

test('the filter never sweeps to a cutoff that silences the voice', () => {
  const rng = rngFor('cutoff-sweep-test', 'pad');
  for (let i = 0; i < 500; i++) {
    const base = PAD.cutoffHz[0] + rng() * (PAD.cutoffHz[1] - PAD.cutoffHz[0]);
    const depth = PAD.cutoffDepthHz[0] + rng() * (PAD.cutoffDepthHz[1] - PAD.cutoffDepthHz[0]);
    const sweep = cutoffSweepHz(base, depth);
    assert.ok(sweep.min >= PAD.cutoffHz[0], `sweep bottom ${sweep.min} Hz is below the base range`);
    assert.ok(sweep.min > 0, 'the filter reached 0 Hz, which silences the voice');
    assert.ok(Math.abs(sweep.max - (base + depth)) < 1e-9);
  }
});

test('the flanger delay LFO carries the delay time rather than replacing it', () => {
  const base = PAD.flanger.delayMs / 1000;
  const depth = PAD.flanger.depthMs / 1000;
  const sweep = flangerDelaySweep(base, depth);
  assert.ok(sweep.min > 0, 'the delay reached zero, so the flanger is a comb at the sample rate');
  assert.ok(Math.abs(sweep.min - (base - depth)) < 1e-12);
  assert.ok(Math.abs(sweep.max - (base + depth)) < 1e-12);
});

// The band. A single sustained voice still moves by about 17 dB as its three
// unison voices beat against each other, which is the chorus motion the style
// asks for; what it must not do is collapse. The defect this catches swept the
// filter from 0 Hz and took the voice to silence, a range of more than 60 dB.
const BAND_DB = 25;

test('the pad alone keeps its level inside a defined band while its LFOs move', () => {
  for (const seed of ['kh7m2pqa', 'k7m2qp9x', 'r4t8wn3z']) {
    const measured = voiceEnvelope(seed);
    assert.ok(
      measured.range < BAND_DB,
      `seed ${seed}: the pad's short-term envelope spans ${measured.range.toFixed(1)} dB (band ${BAND_DB} dB)`,
    );
  }
});

test('a cutoff sweep from zero fails the same band, so the test has teeth', () => {
  const broken = (base, depth) => ({ min: 0, max: depth });
  const measured = voiceEnvelope('kh7m2pqa', broken);
  assert.ok(
    measured.range > BAND_DB,
    `an offset-only cutoff LFO should collapse the envelope, but it spans only ${measured.range.toFixed(1)} dB`,
  );
});
