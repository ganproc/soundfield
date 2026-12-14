// One clock: the audio context. A ticker runs every 200 ms, tops the score
// stream up so the musical horizon stays full, and hands every event inside the
// scheduling horizon to its voice. Nothing is generated at the moment it is
// heard except the first bars, which are written before playback starts.

import * as Tone from 'tone';
import { BAR_SECONDS, SCHEDULING_HORIZON_SECONDS, TICK_MS } from './style.js';
import type { BassLayer } from './bass.js';
import type { Generator } from './generator.js';
import type { PadLayer } from './pad.js';
import type { ScoreEvent } from './score.js';

export interface TransportStatus {
  readonly bar: number;
  readonly barsGenerated: number;
  readonly dispatched: number;
  readonly voices: number;
  readonly bassVoices: number;
}

export class LiveTransport {
  private timer: ReturnType<typeof setInterval> | null = null;
  private startTime = 0;
  private next = 0;
  private status: TransportStatus = {
    bar: 0,
    barsGenerated: 0,
    dispatched: 0,
    voices: 0,
    bassVoices: 0,
  };

  constructor(
    private readonly generator: Generator,
    private readonly pad: PadLayer,
    private readonly bass: BassLayer,
    private readonly onStatus?: (status: TransportStatus) => void,
  ) {}

  start(): void {
    if (this.timer !== null) return;
    this.startTime = Tone.now() + 0.25;
    this.generator.ensureAhead(0);
    this.dispatch();
    this.timer = setInterval(() => this.dispatch(), TICK_MS);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  currentBar(): number {
    const elapsed = Tone.now() - this.startTime;
    return Math.max(0, Math.floor(elapsed / BAR_SECONDS));
  }

  latest(): TransportStatus {
    return this.status;
  }

  private dispatch(): void {
    const now = Tone.now();
    const bar = this.currentBar();
    this.generator.ensureAhead(bar);

    const horizon = now + SCHEDULING_HORIZON_SECONDS;
    const events = this.generator.events;
    while (this.next < events.length) {
      const event = events[this.next] as ScoreEvent;
      const absolute = this.startTime + event.time;
      if (absolute > horizon) break;
      // A backgrounded tab can miss a tick; late events are played, not dropped.
      this.apply(event, Math.max(absolute, now));
      this.next += 1;
    }

    this.status = {
      bar,
      barsGenerated: this.generator.barsGenerated,
      dispatched: this.next,
      voices: this.pad.activeVoices() + this.bass.activeVoices(),
      bassVoices: this.bass.activeVoices(),
    };
    this.onStatus?.(this.status);
  }

  private apply(event: ScoreEvent, when: number): void {
    switch (event.kind) {
      case 'note':
        // Both layers ride one stream; the layer id picks the voice.
        if (event.layer === 'bass') this.bass.trigger(event, when);
        else this.pad.trigger(event, when);
        break;
      case 'param':
        if (event.target === 'brightness') this.pad.setBrightness(event.value, event.ramp, when);
        else this.pad.setLevel(event.value, event.ramp, when);
        break;
      case 'section':
        break;
    }
  }
}
