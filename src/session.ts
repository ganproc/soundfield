// Seed handling, start and stop, and the wiring between the generator, the
// transport, the voices and the master bus.

import * as Tone from 'tone';
import { Generator } from './generator.js';
import { createBassLayer, type BassLayer } from './bass.js';
import { createMaster, type Master } from './master.js';
import { createPadLayer, type PadLayer } from './pad.js';
import { LiveTransport, type TransportStatus } from './transport.js';
import { drawSeed, isValidSeed, normalizeSeed } from './random.js';

export interface SessionStatus {
  readonly playing: boolean;
  readonly seed: string | null;
  readonly bar: number;
  readonly barsGenerated: number;
  readonly dispatched: number;
  readonly voices: number;
  readonly bassVoices: number;
  readonly rms: number;
  readonly peak: number;
}

const IDLE: TransportStatus = {
  bar: 0,
  barsGenerated: 0,
  dispatched: 0,
  voices: 0,
  bassVoices: 0,
};

export class Session {
  private master: Master | null = null;
  private pad: PadLayer | null = null;
  private bass: BassLayer | null = null;
  private generator: Generator | null = null;
  private transport: LiveTransport | null = null;
  private currentSeed: string | null = null;
  private transportStatus: TransportStatus = IDLE;

  get seed(): string | null {
    return this.currentSeed;
  }

  get playing(): boolean {
    return this.transport !== null;
  }

  /** Starts a piece. Audio must be unlocked by a user gesture before this call. */
  async start(rawSeed: string): Promise<string> {
    const seed = isValidSeed(rawSeed) ? normalizeSeed(rawSeed) : drawSeed();
    await Tone.start();
    this.stop();
    this.currentSeed = seed;
    this.master = createMaster(seed);
    this.pad = createPadLayer(this.master.padInput);
    this.bass = createBassLayer(this.master.bassInput);
    this.generator = new Generator(seed);
    this.transport = new LiveTransport(this.generator, this.pad, this.bass, (status) => {
      this.transportStatus = status;
    });
    this.transport.start();
    return seed;
  }

  stop(): void {
    this.transport?.stop();
    this.transport = null;
    this.pad?.stop();
    this.pad?.dispose();
    this.pad = null;
    this.bass?.stop();
    this.bass?.dispose();
    this.bass = null;
    this.master?.dispose();
    this.master = null;
    this.generator = null;
    this.transportStatus = IDLE;
  }

  setSend(value: number): void {
    this.master?.setSend(value);
  }

  status(): SessionStatus {
    return {
      playing: this.transport !== null,
      seed: this.currentSeed,
      ...this.transportStatus,
      rms: this.master?.rms() ?? 0,
      peak: this.master?.peak() ?? 0,
    };
  }
}
