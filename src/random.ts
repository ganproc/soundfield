// One seeded PRNG, threaded through every random decision in the piece, so a
// seed reproduces the same music on any machine (README 4.5). Nothing here
// touches Web Audio, and no audible source is a browser noise node.

export const SEED_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const SEED_LENGTH = 8;

export type Rng = () => number;

/** Lower-case, strip anything outside the seed alphabet, cap the length. */
export function normalizeSeed(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  return cleaned.slice(0, SEED_LENGTH);
}

export function isValidSeed(raw: string): boolean {
  const seed = normalizeSeed(raw);
  if (seed.length !== SEED_LENGTH) return false;
  for (const ch of seed) if (!SEED_ALPHABET.includes(ch)) return false;
  return true;
}

/** FNV-1a followed by the xmur3 avalanche, so short seeds still spread well. */
export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * An independent stream per decision. Every random draw in the piece names the
 * seed and the thing it belongs to, so bar 400 is the same music whether it is
 * reached in one sitting or generated on demand.
 */
export function rngFor(seed: string, ...parts: (string | number)[]): Rng {
  return mulberry32(hashString([seed, ...parts.map(String)].join('|')));
}

export function randomInt(rng: Rng, minInclusive: number, maxInclusive: number): number {
  return minInclusive + Math.floor(rng() * (maxInclusive - minInclusive + 1));
}

export function randomRange(rng: Rng, min: number, max: number): number {
  return min + rng() * (max - min);
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) throw new Error('pick() from an empty list');
  return item;
}

/** Draws a new seed from the platform CSPRNG. Only the draw is unseeded. */
export function drawSeed(): string {
  const bytes = new Uint32Array(SEED_LENGTH);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < SEED_LENGTH; i++) {
    out += SEED_ALPHABET[(bytes[i] as number) % SEED_ALPHABET.length];
  }
  return out;
}
