import { mixHex } from './palette.ts'
import { createRandom, chance, jitter, pick, range } from './random.ts'
import { MODS, MOD_KINDS } from './mods.ts'
import { BODY_STYLES, preset } from './presets.ts'
import { palettesFor, randomColor } from './palette.ts'
import type { BodyStyle, ModSpec, PaintSpec, RimStyle, VehicleSpec } from './spec.ts'

/**
 * Blending and randomising specs.
 *
 * Because a spec is plain numbers, two body styles can be interpolated: a
 * hatchback 40 % of the way to an SUV is a crossover, and nobody had to model
 * one. Numbers interpolate, colours interpolate in RGB, and choices (a rim
 * style, a bumper finish) switch over at the midpoint.
 */
function blendValue(a: unknown, b: unknown, t: number): unknown {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t
  if (typeof a === 'string' && typeof b === 'string' && /^#[0-9a-f]{6}$/i.test(a) && /^#[0-9a-f]{6}$/i.test(b)) {
    return mixHex(a, b, t)
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const out: Record<string, unknown> = {}
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      out[key] = blendValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], t)
    }
    return out
  }
  return t < 0.5 ? a : b
}

export function blendSpecs(a: VehicleSpec, b: VehicleSpec, t: number): VehicleSpec {
  if (t <= 0) return a
  if (t >= 1) return b
  const out = blendValue(a, b, t) as VehicleSpec
  // Integers stay integers.
  return {
    ...out,
    seed: t < 0.5 ? a.seed : b.seed,
    body: { ...out.body, doors: t < 0.5 ? a.body.doors : b.body.doors },
    wheels: { ...out.wheels, spokes: Math.round(out.wheels.spokes) },
  }
}

const RIMS_BY_STYLE: Readonly<Record<BodyStyle, readonly RimStyle[]>> = {
  sedan: ['spoke', 'multispoke', 'mesh', 'turbine'],
  hatchback: ['spoke', 'multispoke', 'steelie', 'mesh'],
  coupe: ['multispoke', 'mesh', 'turbine', 'deepdish'],
  wagon: ['spoke', 'mesh', 'multispoke'],
  suv: ['spoke', 'multispoke', 'beadlock'],
  pickup: ['spoke', 'steelie', 'beadlock'],
  van: ['steelie', 'spoke'],
  sports: ['multispoke', 'mesh', 'turbine', 'deepdish'],
  supercar: ['turbine', 'multispoke', 'spoke'],
  muscle: ['deepdish', 'spoke', 'steelie'],
  kei: ['steelie', 'spoke', 'multispoke'],
  buggy: ['beadlock', 'steelie'],
  truck: ['steelie'],
}

/** Mods and the chance each style gets them when randomised. */
const MOD_ODDS: Readonly<Partial<Record<BodyStyle, Partial<Record<ModSpec['kind'], number>>>>> = {
  sedan: { spoiler: 0.15, exhaust: 0.4, suspension: 0.15, wheelSet: 0.2 },
  hatchback: { spoiler: 0.3, bodyKit: 0.2, exhaust: 0.4, suspension: 0.25, wheelSet: 0.25, roofRack: 0.15 },
  coupe: { spoiler: 0.4, bodyKit: 0.35, exhaust: 0.6, suspension: 0.3, wheelSet: 0.35, widebody: 0.15 },
  wagon: { roofRack: 0.45, exhaust: 0.3, wheelSet: 0.2 },
  suv: { roofRack: 0.45, bullBar: 0.25, suspension: 0.2, lightBar: 0.15, snorkel: 0.12, mudFlaps: 0.2 },
  pickup: { bullBar: 0.35, lightBar: 0.35, snorkel: 0.2, suspension: 0.35, mudFlaps: 0.35, roofRack: 0.1 },
  van: { roofRack: 0.5, mudFlaps: 0.3, bullBar: 0.1 },
  sports: { spoiler: 0.6, bodyKit: 0.5, exhaust: 0.8, widebody: 0.25, suspension: 0.4, wheelSet: 0.4 },
  supercar: { spoiler: 0.45, bodyKit: 0.6, exhaust: 0.9, widebody: 0.2 },
  muscle: { hoodScoop: 0.6, spoiler: 0.4, exhaust: 0.9, widebody: 0.15, suspension: 0.3 },
  kei: { roofRack: 0.3, spoiler: 0.15, mudFlaps: 0.2 },
  buggy: { lightBar: 0.5, bullBar: 0.3, snorkel: 0.2 },
  truck: { mudFlaps: 0.8, lightBar: 0.25, bullBar: 0.2 },
}

export interface RandomOptions {
  /** Pin the body style; otherwise one is drawn. */
  readonly style?: BodyStyle
  /** 0 = stock proportions, 1 = strong variation. */
  readonly variation?: number
  /** Draw mods for the style (default true). */
  readonly mods?: boolean
}

/** A random, fully specified vehicle — the same seed always gives the same one. */
export function randomSpec(seed: number, options: RandomOptions = {}): VehicleSpec {
  const random = createRandom(seed)
  const style = options.style ?? pick(random, BODY_STYLES)
  const base = preset(style, seed)
  const v = options.variation ?? 0.5
  const vary = (value: number, amount: number): number => value * (1 + jitter(random, amount * v))

  const b = base.body
  const body = {
    ...b,
    length: vary(b.length, 0.06),
    width: vary(b.width, 0.04),
    roofHeight: vary(b.roofHeight, 0.04),
    hoodHeight: vary(b.hoodHeight, 0.04),
    noseHeight: vary(b.noseHeight, 0.05),
    deckHeight: vary(b.deckHeight, 0.04),
    tumblehome: Math.max(0, vary(b.tumblehome, 0.3)),
    sideBulge: Math.min(1, Math.max(0, b.sideBulge + jitter(random, 0.3 * v))),
    noseRound: vary(b.noseRound, 0.25),
    tailRound: vary(b.tailRound, 0.25),
    roofFront: b.roofFront + jitter(random, 0.02 * v),
    cowl: b.cowl + jitter(random, 0.02 * v),
  }
  // Lengths move the axles with them, so the overhangs keep their proportion.
  const scale = body.length / b.length
  const chassis = {
    ...base.chassis,
    wheelbase: base.chassis.wheelbase * scale,
    frontOverhang: base.chassis.frontOverhang * scale,
  }

  const { color, finish } = randomColor(random, style)
  const palette = pick(random, palettesFor(style))
  const twoTone = chance(random, 0.12) ? pick(random, ['roof', 'lower'] as const) : base.paint.twoTone
  const livery = chance(random, style === 'sports' || style === 'muscle' || style === 'buggy' ? 0.35 : 0.08)
    ? pick(random, ['stripes', 'side-stripe', 'rally'] as const)
    : base.paint.livery
  const paint: PaintSpec = {
    ...base.paint,
    primary: color,
    finish,
    secondary: pick(random, palette.colors),
    stripe: pick(random, ['#f4f4f2', '#101114', '#e8b81a', '#c3261f']),
    twoTone,
    livery,
    rim: pick(random, ['#b9bec4', '#2a2c30', '#d7d9dc', '#6d6f73', '#c9a45a']),
    rimFinish: pick(random, ['satin', 'satin', 'chrome', 'painted'] as const),
    caliper: pick(random, ['#9aa0a6', '#c3261f', '#d9a21b', '#2f7de1', '#1a1a1a']),
    tint: range(random, 0.15, 0.8),
  }

  const wheels = {
    ...base.wheels,
    rim: pick(random, RIMS_BY_STYLE[style]),
    spokes: Math.round(range(random, 5, 10)),
  }

  const mods: ModSpec[] = [...base.mods]
  if (options.mods !== false) {
    const odds = MOD_ODDS[style] ?? {}
    for (const kind of MOD_KINDS) {
      const p = odds[kind]
      if (!p || !chance(random, p) || mods.some((m) => m.kind === kind)) continue
      const params: Record<string, number | string> = {}
      for (const param of MODS[kind].params) {
        if (param.type === 'number') {
          const steps = Math.round((param.max - param.min) / param.step)
          params[param.key] = param.min + Math.round(random() * steps) * param.step
        } else {
          params[param.key] = pick(random, param.options)
        }
      }
      if (kind === 'suspension') {
        params.height = style === 'pickup' || style === 'suv' || style === 'buggy' ? range(random, 0.04, 0.14) : range(random, -0.06, -0.02)
      }
      mods.push({ kind, params })
    }
  }

  return { ...base, seed, body, chassis, paint, wheels, mods }
}
