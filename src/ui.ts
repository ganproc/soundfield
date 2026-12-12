// Generate, the seed field, stop, and a level meter. Nothing else.

export interface GenerateRequest {
  readonly typed: string;
  readonly edited: boolean;
}

export interface UiHooks {
  onGenerate(request: GenerateRequest): void;
  onStop(): void;
}

export interface Ui {
  setSeed(seed: string): void;
  setPlaying(playing: boolean): void;
  setStatus(text: string): void;
  setLevel(rms: number, peak: number): void;
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing element #${id}`);
  return found as T;
}

function decibels(value: number): string {
  if (value <= 0.000001) return '-inf dB';
  return `${(20 * Math.log10(value)).toFixed(1)} dB`;
}

export function mountUi(hooks: UiHooks): Ui {
  const generate = element<HTMLButtonElement>('generate');
  const stop = element<HTMLButtonElement>('stop');
  const copy = element<HTMLButtonElement>('copy');
  const seed = element<HTMLInputElement>('seed');
  const status = element<HTMLParagraphElement>('status');
  const meterFill = element<HTMLDivElement>('meter-fill');
  const meterValue = element<HTMLSpanElement>('meter-value');

  let edited = false;
  seed.addEventListener('input', () => {
    edited = true;
  });

  generate.addEventListener('click', () => {
    const request = { typed: seed.value, edited };
    edited = false;
    hooks.onGenerate(request);
  });

  stop.addEventListener('click', () => hooks.onStop());

  copy.addEventListener('click', () => {
    const value = seed.value.trim();
    if (!value) return;
    const done = (): void => {
      copy.textContent = 'Copied';
      window.setTimeout(() => {
        copy.textContent = 'Copy';
      }, 1200);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(value).then(done, () => {
        seed.select();
      });
    } else {
      seed.select();
    }
  });

  return {
    setSeed(value: string): void {
      seed.value = value;
      edited = false;
    },
    setPlaying(playing: boolean): void {
      stop.disabled = !playing;
      generate.textContent = playing ? 'Generate again' : 'Generate';
      document.body.dataset.playing = playing ? 'true' : 'false';
    },
    setStatus(text: string): void {
      status.textContent = text;
    },
    setLevel(rms: number, peak: number): void {
      // -60 dB to 0 dB across the meter, so quiet material still moves.
      const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
      const ratio = Number.isFinite(db) ? Math.min(1, Math.max(0, (db + 60) / 60)) : 0;
      meterFill.style.width = `${(ratio * 100).toFixed(1)}%`;
      meterFill.dataset.peak = peak > 0.98 ? 'hot' : 'ok';
      meterValue.textContent = decibels(rms);
    },
  };
}
