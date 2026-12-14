// Every constant the piece is built from, in one place. The numbers come from
// the tutorial the style is reconstructed from; see README section 3.

export const APP_VERSION = '0.1.0';

export const BPM = 72;
export const BEATS_PER_BAR = 4;
export const BAR_SECONDS = (60 / BPM) * BEATS_PER_BAR; // 3.333...
export const BARS_PER_CHORD = 4;
export const CHORDS_PER_CYCLE = 4;
export const CYCLE_BARS = BARS_PER_CHORD * CHORDS_PER_CYCLE; // 16
export const SECTION_CYCLES = 2;
export const SECTION_BARS = CYCLE_BARS * SECTION_CYCLES; // 32

// Musical horizon: how far ahead of the playhead the generator writes.
export const MUSICAL_HORIZON_BARS = 32;
export const REFILL_BLOCK_BARS = 8;

// Scheduling horizon: how far ahead of the clock the transport hands events to voices.
export const SCHEDULING_HORIZON_SECONDS = 1.2;
export const TICK_MS = 200;

// Harmonic bed. Attack 5 s, decay 5 s, release 6 s, low sustain: the tutorial's
// pad envelope. The filter LFO is free-running and unipolar at four bars; the
// wavetable LFO is free-running and bipolar at one to two bars.
export const PAD = {
  attack: 5,
  decay: 5,
  sustain: 0.18,
  release: 6,
  cutoffLfoBars: 4,
  wavetableLfoBars: [1, 2] as const,
  cutoffHz: [380, 720] as const,
  cutoffDepthHz: [280, 620] as const,
  filterQ: 0.9,
  unison: 3,
  unisonDetuneCents: 7,
  level: 0.17,
  busLowpassHz: 2700,
  brightnessHz: [1250, 2600] as const,
  sectionRampSeconds: 8,
  // The two wavetables the tutorial crossfades: a dark woolly one in the low
  // mids, and a glassy one above it. Web Audio cannot morph a wavetable, so
  // these are two PeriodicWaves with the position crossfaded.
  partialsDark: [1, 0.42, 0.16, 0.08, 0.04, 0.02, 0.01] as const,
  partialsGlassy: [1, 0.06, 0.5, 0.03, 0.34, 0.02, 0.22, 0.01] as const,
  flanger: { delayMs: 4.2, depthMs: 1.6, rateHz: 0.07, feedback: 0.45, wet: 0.35 },
};

// Sub bass drone: the drawn chord's root in octave 1, one note per four bars,
// attack 7.5 s, decay 7.5 s, sustain 0.68, release 8 s. A new note starts before
// the previous one has released, so note changes crossfade and never pump.
// Movement is a free-running cutoff LFO of four to eight bars and a few cents of
// pitch drift; the register and the envelope are what keep it architectural.
export const BASS = {
  registerMin: 24, // MIDI C1, 32.7 Hz
  registerMax: 35, // MIDI B1, 61.7 Hz
  attack: 7.5,
  decay: 7.5,
  sustain: 0.68,
  release: 8,
  cutoffHz: [90, 140] as const,
  cutoffDepthHz: [40, 85] as const,
  filterQ: 0.8,
  cutoffLfoBars: [4, 8] as const,
  triangleMix: 0.18,
  drive: 2.4,
  bloomStartCents: -7,
  bloomEndCents: 1,
  driftCents: 4,
  driftBars: [4, 8] as const,
  level: 0.045,
  maxVoices: 4,
  velocity: [0.85, 1] as const,
};

// One large reverb across every layer, used as an insert: a per-layer send and
// a per-layer dry gain into one shared engine (README 4.4). The bass is mostly
// dry and sends less than the pad, so the low end does not mud the shared space.

export const REVERB = {
  linesMs: [29.7, 37.1, 41.1, 43.7, 47.3, 53.9, 59.3, 67.1] as const,
  decaySeconds: [8, 12] as const,
  dampingHz: [3200, 5600] as const,
  preDelayMs: [40, 90] as const,
  modulationHz: [0.03, 0.09] as const,
  modulationDepthMs: 0.7,
  lengthJitter: 0.05,
  send: 0.62,
  dry: 0.55,
  bassSend: 0.26,
  bassDry: 0.9,
  wetTrim: 0.75,
};

// The level pass (M2). M1 played at about -34 LUFS integrated, which is too
// quiet to judge, so one static makeup gain at the master bus brings the mix to
// roughly -17 LUFS and a limiter at -1 dBTP catches the occasional peak. It is
// gain staging and peak control, not compression: nothing is squashing the
// dynamics, and the per-layer levels above are unchanged.
// The level pass lives here: one static makeup gain, and one ceiling at the end
// of the chain. The ceiling is a shaper rather than a compressor because a Web
// Audio compressor's curve is normalised to pass 0 dBFS at 0 dBFS, so it cannot
// hold a peak under full scale; see src/levelMath.ts. Measured on the 90 s render
// of seed kh7m2pqa, the loudest moment is sustained for about 60 ms either side,
// so what the ceiling removes is a decibel or so of one section's level, not a
// transient.
export const MIX = {
  masterDb: 10.9,
  ceilingDb: -1,
  ceilingKnee: 0.75,
};
