/**
 * Deterministic randomness.
 *
 * The same seed must give the same vehicle on every machine, every run: a
 * game that stores `{ style: 'hatchback', seed: 1234 }` in a save file expects
 * the same car when it loads it. `Math.random()` is therefore never used
 * anywhere in the generator.
 *
 * mulberry32: 32-bit state, fast, statistically fine for shape variation.
 */
export type Random = () => number

export function createRandom(seed: number): Random {
  let state = (Math.floor(seed) ^ 0x9e3779b9) >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Uniform value in [min, max). */
export function range(random: Random, min: number, max: number): number {
  return min + (max - min) * random()
}

/** Symmetric deviation in [-amount, +amount). */
export function jitter(random: Random, amount: number): number {
  return (random() * 2 - 1) * amount
}

export function pick<T>(random: Random, list: readonly T[]): T {
  const item = list[Math.floor(random() * list.length) % list.length]
  if (item === undefined) throw new Error('pick() from an empty list')
  return item
}

export function chance(random: Random, probability: number): boolean {
  return random() < probability
}
