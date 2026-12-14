// The generator owns the musical decisions: key, chord progression, voicing,
// note placement, the section plan, and how far ahead of the playhead the
// stream is written. Everything is a pure function of the seed and the bar
// index, so bar 400 of a seed is the same music however it is reached.

import {
  BAR_SECONDS,
  BARS_PER_CHORD,
  BASS,
  CHORDS_PER_CYCLE,
  MUSICAL_HORIZON_BARS,
  PAD,
  REFILL_BLOCK_BARS,
  SECTION_BARS,
} from './style.js';
import { mulberry32, randomRange, rngFor, type Rng } from './random.js';
import type { NoteEvent, ParamEvent, ScoreEvent, ScoreSnapshot, SectionEvent } from './score.js';

export type ModeName = 'aeolian' | 'dorian' | 'phrygian';

/** Minor-leaning scales only: the style never leaves a minor mode. */
const MODE_STEPS: Record<ModeName, readonly number[]> = {
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};

type Weighted = readonly (readonly [number, number])[];

const MODE_WEIGHTS: Weighted = [
  [0, 0.6], // aeolian
  [1, 0.25], // dorian
  [2, 0.15], // phrygian
];
const MODE_ORDER: readonly ModeName[] = ['aeolian', 'dorian', 'phrygian'];

/**
 * Degree transitions inside a minor key. Degrees are 0-based scale steps:
 * 0 i, 1 ii, 2 III, 3 iv, 4 v, 5 VI, 6 VII. The weights keep the grammar
 * minor-leaning and functional, and i-VII-VI-VII (the reference progression)
 * is one of the paths it can take.
 */
const TRANSITIONS: Record<number, Weighted> = {
  0: [[2, 0.2], [3, 0.25], [4, 0.1], [5, 0.2], [6, 0.25]],
  1: [[4, 0.4], [6, 0.3], [0, 0.3]],
  2: [[5, 0.3], [3, 0.2], [6, 0.25], [0, 0.2], [1, 0.05]],
  3: [[0, 0.25], [4, 0.15], [5, 0.3], [6, 0.2], [2, 0.1]],
  4: [[0, 0.3], [5, 0.35], [2, 0.15], [6, 0.15], [1, 0.05]],
  5: [[6, 0.35], [3, 0.2], [2, 0.15], [0, 0.2], [4, 0.1]],
  6: [[0, 0.35], [5, 0.25], [2, 0.15], [3, 0.15], [4, 0.1]],
};

/** Where a piece opens: usually on the tonic, sometimes on VI or iv. */
const OPENING: Weighted = [[0, 0.6], [5, 0.2], [3, 0.2]];

/**
 * Voicings, as [chord tone, octave] pairs. Tone 0 is the root, 1 the third,
 * 2 the fifth. The tutorial voices its pads by transposing the bass notes up,
 * which is what this is: the chord's own notes, spread across octaves 3 and 4,
 * every pitch taken from the scale.
 */
const VOICINGS: readonly (readonly (readonly [number, number])[])[] = [
  [[0, 3], [2, 3], [1, 4], [0, 4]],
  [[0, 3], [1, 4], [2, 4], [0, 4]],
  [[0, 3], [2, 3], [1, 3], [0, 4]],
  [[0, 3], [2, 4], [1, 4], [0, 4]],
  [[0, 3], [1, 3], [2, 3], [0, 4]],
];

export interface Piece {
  readonly seed: string;
  readonly tonic: number;
  readonly mode: ModeName;
  readonly steps: readonly number[];
}

function weightedPick(rng: Rng, entries: Weighted): number {
  let total = 0;
  for (const [, weight] of entries) total += weight;
  let roll = rng() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

export function derivePiece(seed: string): Piece {
  const rng = rngFor(seed, 'piece');
  const tonic = Math.floor(rng() * 12);
  const mode = MODE_ORDER[weightedPick(rng, MODE_WEIGHTS)];
  return { seed, tonic, mode, steps: MODE_STEPS[mode] };
}

const cycleCache = new Map<string, readonly number[]>();

function drawCycle(rng: Rng, opening: Weighted): number[] {
  const degrees = [weightedPick(rng, opening)];
  while (degrees.length < CHORDS_PER_CYCLE) {
    const last = degrees[degrees.length - 1];
    degrees.push(weightedPick(rng, TRANSITIONS[last]));
  }
  return degrees;
}

function sameDegrees(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

/**
 * Four chords, one per four bars. A new cycle is drawn for every sixteen bars
 * from a fresh stream, so a session does not repeat a sixteen-bar block: the
 * progression walks through the grammar rather than looping one pattern.
 */
export function progressionForCycle(piece: Piece, cycle: number): readonly number[] {
  const cacheKey = `${piece.seed}#${cycle}`;
  const cached = cycleCache.get(cacheKey);
  if (cached) return cached;

  const rng = rngFor(piece.seed, 'cycle', cycle);
  let degrees: number[];
  let previous: readonly number[] | null = null;
  if (cycle > 0) {
    previous = progressionForCycle(piece, cycle - 1);
    const opening: Weighted = TRANSITIONS[previous[previous.length - 1]];
    degrees = drawCycle(rng, opening);
  } else {
    degrees = drawCycle(rng, OPENING);
  }

  for (let attempt = 0; attempt < 8 && previous && sameDegrees(degrees, previous); attempt++) {
    const opening: Weighted = TRANSITIONS[previous[previous.length - 1]];
    degrees = drawCycle(rng, opening);
  }

  cycleCache.set(cacheKey, degrees);
  return degrees;
}

export function chordDegreeForBar(piece: Piece, bar: number): number {
  const slot = Math.floor(bar / BARS_PER_CHORD);
  const cycle = Math.floor(slot / CHORDS_PER_CYCLE);
  return progressionForCycle(piece, cycle)[slot % CHORDS_PER_CYCLE];
}

export interface SectionPlan {
  readonly index: number;
  readonly brightness: number;
  readonly level: number;
}

export function sectionForBar(piece: Piece, section: number): SectionPlan {
  const rng = rngFor(piece.seed, 'section', section);
  return {
    index: section,
    brightness: 0.3 + rng() * 0.55,
    level: 0.8 + rng() * 0.2,
  };
}

/** Semitones above the tonic for a scale degree, octaves included. */
function scaleOffset(steps: readonly number[], degree: number): number {
  const wrapped = ((degree % 7) + 7) % 7;
  return steps[wrapped] + 12 * Math.floor(degree / 7);
}

/**
 * The pitches of one chord, in key by construction: chord tones are scale
 * degrees, and an inversion only moves them by octaves.
 */
export function voiceChord(piece: Piece, degree: number, rng: Rng): number[] {
  const tones = [
    piece.tonic + scaleOffset(piece.steps, degree),
    piece.tonic + scaleOffset(piece.steps, degree + 2),
    piece.tonic + scaleOffset(piece.steps, degree + 4),
  ];
  const template = VOICINGS[Math.floor(rng() * VOICINGS.length)];
  const pitches = new Set<number>();
  for (const [toneIndex, octave] of template) {
    const pitchClass = ((tones[toneIndex] % 12) + 12) % 12;
    pitches.add(12 * (octave + 1) + pitchClass);
  }
  // The tutorial's third pad is a faint dissonant layer. Here it is a rare
  // in-key second or sixth above the chord, quiet enough not to be a voice.
  if (rng() < 0.28) {
    const neighbour = degree + (rng() < 0.5 ? 1 : 5);
    const pitchClass = ((piece.tonic + scaleOffset(piece.steps, neighbour)) % 12 + 12) % 12;
    pitches.add(12 * 5 + pitchClass);
  }
  return [...pitches].sort((a, b) => a - b);
}

function round(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export class Generator {
  readonly seed: string;
  readonly piece: Piece;
  private readonly buffer: ScoreEvent[] = [];
  private bars = 0;

  constructor(seed: string) {
    this.seed = seed;
    this.piece = derivePiece(seed);
  }

  get events(): readonly ScoreEvent[] {
    return this.buffer;
  }

  get barsGenerated(): number {
    return this.bars;
  }

  /** Writes bars up to barCount. Each bar is independent, so chunking is free. */
  fillTo(barCount: number): void {
    while (this.bars < barCount) {
      this.generateBar(this.bars);
      this.bars += 1;
    }
  }

  /** Tops the stream up in eight-bar blocks until the musical horizon is full. */
  ensureAhead(currentBar: number, horizonBars: number = MUSICAL_HORIZON_BARS): void {
    const target = Math.max(0, currentBar) + horizonBars;
    while (this.bars < target) {
      this.fillTo(Math.min(target, this.bars + REFILL_BLOCK_BARS));
    }
  }

  snapshot(): ScoreSnapshot {
    return { seed: this.seed, bars: this.bars, events: this.buffer };
  }

  private generateBar(bar: number): void {
    const time = bar * BAR_SECONDS;

    if (bar % SECTION_BARS === 0) {
      const section = sectionForBar(this.piece, bar / SECTION_BARS);
      const header: SectionEvent = {
        kind: 'section',
        time,
        bar,
        index: section.index,
        brightness: round(section.brightness, 4),
      };
      const brightness: ParamEvent = {
        kind: 'param',
        time,
        bar,
        layer: 'pad',
        target: 'brightness',
        value: round(section.brightness, 4),
        ramp: PAD.sectionRampSeconds,
      };
      const level: ParamEvent = {
        kind: 'param',
        time,
        bar,
        layer: 'pad',
        target: 'level',
        value: round(section.level, 4),
        ramp: PAD.sectionRampSeconds,
      };
      this.buffer.push(header, brightness, level);
    }

    if (bar % BARS_PER_CHORD !== 0) return;

    const degree = chordDegreeForBar(this.piece, bar);
    const rng = rngFor(this.seed, 'chord', bar);
    const pitches = voiceChord(this.piece, degree, rng);
    const duration = BARS_PER_CHORD * BAR_SECONDS;

    for (const pitch of pitches) {
      const note: NoteEvent = {
        kind: 'note',
        time,
        bar,
        beat: 0,
        layer: 'pad',
        pitch,
        duration,
        velocity: round(0.78 + rng() * 0.22, 3),
        variant: Math.floor(rng() * 0xffffffff) >>> 0,
      };
      this.buffer.push(note);
    }

    // The sub bass rides the same stream as its own layer: one note per four
    // bars, the same chord's root placed in octave 1, so the two layers are
    // harmonically locked by construction. It draws from its own stream, so
    // adding this layer leaves the pad's music for a seed exactly as M1 wrote it.
    const bassRng = rngFor(this.seed, 'bass', bar);
    const rootPitchClass = ((this.piece.tonic + scaleOffset(this.piece.steps, degree)) % 12 + 12) % 12;
    const bass: NoteEvent = {
      kind: 'note',
      time,
      bar,
      beat: 0,
      layer: 'bass',
      pitch: BASS.registerMin + rootPitchClass,
      duration,
      velocity: round(randomRange(bassRng, BASS.velocity[0], BASS.velocity[1]), 3),
      variant: Math.floor(bassRng() * 0xffffffff) >>> 0,
    };
    this.buffer.push(bass);
  }
}

/** A voice's own randomness, derived from the variant the generator wrote. */
export function voiceRng(variant: number): Rng {
  return mulberry32(variant >>> 0);
}
