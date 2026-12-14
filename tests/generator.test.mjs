import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  Generator,
  chordDegreeForBar,
  derivePiece,
  progressionForCycle,
  voiceChord,
} from '../dist-test/generator.js';
import { serializeScore } from '../dist-test/score.js';
import {
  BAR_SECONDS,
  BARS_PER_CHORD,
  BASS,
  SECTION_BARS,
  MUSICAL_HORIZON_BARS,
} from '../dist-test/style.js';
import { rngFor } from '../dist-test/random.js';

const SEED_A = 'k7m2qp9x';
const SEED_B = 'r4t8wn3z';

/** The events alone, so tests compare music rather than how far a stream was filled. */
function canon(generator) {
  return serializeScore({ seed: generator.seed, bars: 0, events: generator.events });
}

test('the same seed produces the same score, event for event', () => {
  const first = new Generator(SEED_A);
  const second = new Generator(SEED_A);
  first.fillTo(200);
  second.fillTo(200);
  assert.equal(canon(first), canon(second));
  assert.ok(first.events.length > 100, 'expected a dense stream');
});

test('chunked refills match one-shot generation', () => {
  const oneShot = new Generator(SEED_A);
  oneShot.fillTo(200);

  // Drive the playhead up to the point where the horizon ends at bar 200, so
  // both generators are asked for the same music.
  const refilled = new Generator(SEED_A);
  for (let bar = 0; bar <= 200 - MUSICAL_HORIZON_BARS; bar += 1) refilled.ensureAhead(bar);

  assert.equal(canon(refilled), canon(oneShot));
});

test('bar 400 is the same music whether it is reached in one sitting or on demand', () => {
  const long = new Generator(SEED_A);
  long.fillTo(400);

  const stepped = new Generator(SEED_A);
  stepped.fillTo(200);
  stepped.fillTo(400);

  assert.equal(canon(stepped), canon(long));
});

test('a different seed produces a different progression', () => {
  const a = derivePiece(SEED_A);
  const b = derivePiece(SEED_B);
  const progressionA = [0, 1, 2, 3, 4, 5].map((cycle) => progressionForCycle(a, cycle).join('-'));
  const progressionB = [0, 1, 2, 3, 4, 5].map((cycle) => progressionForCycle(b, cycle).join('-'));
  assert.notDeepEqual(progressionA, progressionB);
  assert.notEqual(a.tonic + ':' + a.mode, b.tonic + ':' + b.mode);
});

test('no sixteen-bar cycle repeats the one before it', () => {
  const piece = derivePiece(SEED_A);
  let previous = progressionForCycle(piece, 0).join('-');
  for (let cycle = 1; cycle < 40; cycle++) {
    const current = progressionForCycle(piece, cycle).join('-');
    assert.notEqual(current, previous, `cycle ${cycle} repeats cycle ${cycle - 1}`);
    previous = current;
  }
});

test('every pitch stays in the key', () => {
  const generator = new Generator(SEED_A);
  generator.fillTo(240);
  const piece = generator.piece;
  const scale = new Set(piece.steps.map((step) => (piece.tonic + step) % 12));
  for (const event of generator.events) {
    if (event.kind !== 'note') continue;
    assert.ok(scale.has(event.pitch % 12), `pitch ${event.pitch} is outside the key`);
  }
});

test('chords change once every four bars and nothing else is played', () => {
  const generator = new Generator(SEED_A);
  generator.fillTo(120);
  const notes = generator.events.filter((event) => event.kind === 'note' && event.layer === 'pad');
  assert.ok(notes.length > 0);
  for (const note of notes) {
    assert.equal(note.bar % BARS_PER_CHORD, 0);
    assert.equal(note.time, note.bar * BAR_SECONDS);
    assert.equal(note.duration, BARS_PER_CHORD * BAR_SECONDS);
    assert.ok(note.velocity > 0 && note.velocity <= 1);
  }
  const barsWithNotes = [...new Set(notes.map((note) => note.bar))];
  assert.deepEqual(
    barsWithNotes,
    Array.from({ length: 30 }, (_, i) => i * BARS_PER_CHORD),
  );
});

test('a new section is written every thirty-two bars, with drift', () => {
  const generator = new Generator(SEED_A);
  generator.fillTo(200);
  const sections = generator.events.filter((event) => event.kind === 'section');
  assert.deepEqual(
    sections.map((event) => event.bar),
    Array.from({ length: Math.ceil(200 / SECTION_BARS) }, (_, i) => i * SECTION_BARS),
  );
  const params = generator.events.filter((event) => event.kind === 'param');
  assert.equal(params.length, sections.length * 2);
  for (const param of params) {
    assert.ok(param.value >= 0 && param.value <= 1);
    assert.ok(param.ramp > 0);
  }
  const brightness = sections.map((event) => event.brightness);
  assert.ok(new Set(brightness).size > 1);
});

test('the stream keeps writing past the first horizon', () => {
  const generator = new Generator(SEED_A);
  generator.ensureAhead(0);
  assert.equal(generator.barsGenerated, MUSICAL_HORIZON_BARS);
  generator.ensureAhead(MUSICAL_HORIZON_BARS);
  assert.equal(generator.barsGenerated, MUSICAL_HORIZON_BARS * 2);
  const lastBar = generator.events[generator.events.length - 1].bar;
  assert.ok(lastBar > SECTION_BARS, 'expected music beyond the first section');
});

test('voicings are in key and inside the pad register', () => {
  const piece = derivePiece(SEED_B);
  const scale = new Set(piece.steps.map((step) => (piece.tonic + step) % 12));
  const rng = rngFor(SEED_B, 'voicing-test');
  for (let degree = 0; degree < 7; degree++) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const pitches = voiceChord(piece, degree, rng);
      assert.ok(pitches.length >= 3);
      for (const pitch of pitches) {
        assert.ok(scale.has(pitch % 12), `pitch ${pitch} left the key`);
        assert.ok(pitch >= 36 && pitch <= 84, `pitch ${pitch} left the pad register`);
      }
    }
  }
});

test('no panner, no built-in noise, no Math.random anywhere in the source', () => {
  const dir = 'src';
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.ts')) continue;
    const source = readFileSync(join(dir, file), 'utf8');
    assert.ok(!/StereoPanner|PannerNode|new\s+Tone\.Panner|\.pan\s*=/.test(source), `${file} widens or pans`);
    assert.ok(!/Tone\.Noise/.test(source), `${file} uses a noise node`);
    assert.ok(!/Math\.random/.test(source), `${file} uses Math.random`);
  }
});

test('the bass plays exactly one note per four bars, on the chord changes', () => {
  const generator = new Generator(SEED_A);
  generator.fillTo(120);
  const bass = generator.events.filter((event) => event.kind === 'note' && event.layer === 'bass');
  assert.equal(bass.length, 30);
  assert.deepEqual(
    bass.map((note) => note.bar),
    Array.from({ length: 30 }, (_, i) => i * BARS_PER_CHORD),
  );
  for (const note of bass) {
    assert.equal(note.time, note.bar * BAR_SECONDS);
    assert.equal(note.duration, BARS_PER_CHORD * BAR_SECONDS);
    assert.equal(note.beat, 0);
    assert.ok(note.velocity > 0 && note.velocity <= 1);
    assert.ok(Number.isInteger(note.variant));
  }
});

test('every bass note is in the key and inside the bass register', () => {
  const generator = new Generator(SEED_A);
  generator.fillTo(240);
  const piece = generator.piece;
  const scale = new Set(piece.steps.map((step) => (piece.tonic + step) % 12));
  const bass = generator.events.filter((event) => event.kind === 'note' && event.layer === 'bass');
  assert.ok(bass.length > 0);
  for (const note of bass) {
    assert.ok(scale.has(note.pitch % 12), `bass pitch ${note.pitch} is outside the key`);
    assert.ok(
      note.pitch >= BASS.registerMin && note.pitch <= BASS.registerMax,
      `bass pitch ${note.pitch} left the register`,
    );
  }
});

test('the bass root is the root of the chord the pad is playing', () => {
  const generator = new Generator(SEED_A);
  generator.fillTo(160);
  const piece = generator.piece;
  const notes = generator.events.filter((event) => event.kind === 'note');
  const bass = notes.filter((note) => note.layer === 'bass');
  assert.ok(bass.length > 0);
  for (const note of bass) {
    const degree = chordDegreeForBar(piece, note.bar);
    const rootPitchClass = (piece.tonic + piece.steps[degree % 7]) % 12;
    assert.equal(note.pitch % 12, rootPitchClass, `bar ${note.bar}: bass is not the chord root`);
    const pad = notes
      .filter((other) => other.layer === 'pad' && other.bar === note.bar)
      .map((other) => other.pitch % 12);
    assert.ok(pad.includes(rootPitchClass), `bar ${note.bar}: the pad does not play that root`);
  }
});

test('the same seed re-renders identical bass events', () => {
  const bassOf = (seed) => {
    const generator = new Generator(seed);
    generator.fillTo(200);
    return serializeScore({
      seed,
      bars: 0,
      events: generator.events.filter((event) => event.kind === 'note' && event.layer === 'bass'),
    });
  };
  assert.equal(bassOf(SEED_A), bassOf(SEED_A));
  assert.notEqual(bassOf(SEED_A), bassOf(SEED_B));
});

test('the bass draws from its own stream and leaves the pad exactly as it was', () => {
  const generator = new Generator(SEED_A);
  generator.fillTo(64);
  const piece = derivePiece(SEED_A);
  for (let bar = 0; bar < 64; bar += BARS_PER_CHORD) {
    const degree = chordDegreeForBar(piece, bar);
    const expected = voiceChord(piece, degree, rngFor(SEED_A, 'chord', bar)).sort((a, b) => a - b);
    const actual = generator.events
      .filter((event) => event.kind === 'note' && event.layer === 'pad' && event.bar === bar)
      .map((event) => event.pitch)
      .sort((a, b) => a - b);
    assert.deepEqual(actual, expected, `bar ${bar}: the pad changed when the bass was added`);
  }
});
