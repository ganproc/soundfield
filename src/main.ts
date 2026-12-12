import { Session, type SessionStatus } from './session.js';
import { mountUi } from './ui.js';
import { APP_VERSION } from './style.js';
import { Generator } from './generator.js';
import { serializeScore } from './score.js';
import { drawSeed, isValidSeed, normalizeSeed } from './random.js';

const session = new Session();

const ui = mountUi({
  onGenerate(request): void {
    const useTyped = request.edited && isValidSeed(request.typed);
    const seed = useTyped ? normalizeSeed(request.typed) : drawSeed();
    void start(seed);
  },
  onStop(): void {
    session.stop();
    ui.setPlaying(false);
    ui.setStatus('stopped');
  },
});

async function start(seed: string): Promise<void> {
  ui.setStatus('starting');
  try {
    const running = await session.start(seed);
    ui.setSeed(running);
    ui.setPlaying(true);
    ui.setStatus('playing');
  } catch (error) {
    ui.setPlaying(false);
    ui.setStatus(`audio did not start: ${error instanceof Error ? error.message : String(error)}`);
    console.error(error);
  }
}

let lastPaint = 0;
function frame(now: number): void {
  const status: SessionStatus = session.status();
  ui.setLevel(status.rms, status.peak);
  if (now - lastPaint > 200) {
    lastPaint = now;
    if (status.playing) {
      ui.setStatus(`playing · bar ${status.bar} · ${status.barsGenerated} bars written`);
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Diagnostics: what the page is playing, and the score a seed generates. Used by
// the milestone checks; it makes no musical decision.
interface SoundfieldDiagnostics {
  readonly version: string;
  seed(): string | null;
  status(): SessionStatus;
  rms(): number;
  drawSeed(): string;
  setSend(value: number): void;
  dumpScore(seed: string, bars?: number): string;
}

// Temporary: expose Tone for isolated graph probes during verification.
import * as Tone from 'tone';
(window as unknown as Record<string, unknown>).__Tone = Tone;

declare global {
  interface Window {
    soundfield: SoundfieldDiagnostics;
  }
}

window.soundfield = {
  version: APP_VERSION,
  seed: () => session.seed,
  status: () => session.status(),
  rms: () => session.status().rms,
  drawSeed,
  setSend: (value: number) => session.setSend(value),
  dumpScore(seed: string, bars = 200): string {
    const generator = new Generator(seed);
    generator.fillTo(bars);
    return serializeScore(generator.snapshot());
  },
};
