// The score: a timestamped event list in plain data. Nothing downstream of it
// makes a musical decision, and it serialises, so what is heard can be
// compared event for event against what a seed generates.

export type LayerId = 'pad' | 'bass';

export interface NoteEvent {
  readonly kind: 'note';
  /** Seconds from the start of the piece. */
  readonly time: number;
  readonly bar: number;
  readonly beat: number;
  readonly layer: LayerId;
  /** MIDI note number. */
  readonly pitch: number;
  /** Seconds the note is held before release. */
  readonly duration: number;
  readonly velocity: number;
  /** Seeds the voice's own randomisation, so the score stays musical. */
  readonly variant: number;
}

export interface ParamEvent {
  readonly kind: 'param';
  readonly time: number;
  readonly bar: number;
  readonly layer: LayerId;
  readonly target: 'brightness' | 'level';
  readonly value: number;
  /** Seconds to reach the value. */
  readonly ramp: number;
}

export interface SectionEvent {
  readonly kind: 'section';
  readonly time: number;
  readonly bar: number;
  readonly index: number;
  readonly brightness: number;
}

export type ScoreEvent = NoteEvent | ParamEvent | SectionEvent;

export interface ScoreSnapshot {
  readonly seed: string;
  readonly bars: number;
  readonly events: readonly ScoreEvent[];
}

const KIND_ORDER: Record<ScoreEvent['kind'], number> = { section: 0, param: 1, note: 2 };

export function compareEvents(a: ScoreEvent, b: ScoreEvent): number {
  if (a.time !== b.time) return a.time - b.time;
  const byKind = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  if (byKind !== 0) return byKind;
  const pitchA = a.kind === 'note' ? a.pitch : -1;
  const pitchB = b.kind === 'note' ? b.pitch : -1;
  return pitchA - pitchB;
}

/** Stable, chunk-independent serialisation: the determinism check compares this. */
export function serializeScore(snapshot: ScoreSnapshot): string {
  const events = [...snapshot.events].sort(compareEvents);
  return JSON.stringify({ seed: snapshot.seed, bars: snapshot.bars, events });
}
