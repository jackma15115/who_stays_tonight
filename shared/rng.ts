/**
 * One random source for the rules engine and the bot behaviour layer.
 *
 * Real play uses Math.random. Tests and simulations install a seeded generator with
 * `setRng(mulberry32(seed))` so a match can be replayed exactly. The Go server has the same
 * generator (go-server/internal/engine/rng.go): the same seed gives the same sequence in both.
 */
export type Rng = () => number;

let current: Rng = Math.random;

/** Next random number in [0, 1). */
export function rnd(): number {
  return current();
}

/** Installs a random source; `null` restores Math.random. */
export function setRng(next: Rng | null): void {
  current = next ?? Math.random;
}

/** Random integer in [0, n). */
export function rndInt(n: number): number {
  return Math.floor(current() * n);
}

/** Small seeded generator (mulberry32). Only 32-bit integer steps, so Go reproduces it bit for bit. */
export function mulberry32(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
