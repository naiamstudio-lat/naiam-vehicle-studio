import type { BodyFrame } from './body.ts'
import { clamp, lerp } from './curve.ts'
import type { Channel } from './materials.ts'
import {
  circle,
  emitBeam,
  emitCap,
  emitTube,
  roundedRect,
  roundPath,
  type Sink,
  type SinkSet,
  type Vec2,
  type Vec3,
} from './mesh.ts'
import type { Random } from './random.ts'
import type { LodLevel, ModKind, ModSpec, RimStyle, VehicleSpec } from './spec.ts'

/**
 * Modifications.
 *
 * A mod is two optional functions: `modifySpec` changes the vehicle BEFORE it
 * is built (a widebody widens the arches and the track, a lift raises the
 * body) and `build` adds geometry AFTER the body exists, placed against the
 * body's own profile curves rather than against fixed coordinates. That is
 * what makes every mod fit every body style: a roof rack asks the body where
 * its roof is.
 *
 * Mods are data (`{ kind, params }`), described by a parameter schema the
 * viewer turns into controls. Each one lands in its own named node
 * (`mod_roofRack`) so a game can hide, swap or break it off.
 */

export interface ModParamNumber {
  readonly key: string
  readonly label: string
  readonly type: 'number'
  readonly min: number
  readonly max: number
  readonly step: number
  readonly default: number
}

export interface ModParamSelect {
  readonly key: string
  readonly label: string
  readonly type: 'select'
  readonly options: readonly string[]
  readonly default: string
}

export type ModParam = ModParamNumber | ModParamSelect

export interface ModContext {
  readonly frame: BodyFrame
  readonly spec: VehicleSpec
  readonly sinks: SinkSet
  readonly lod: LodLevel
  readonly random: Random
  /** Half the distance between the wheel centres across the car. */
  readonly trackHalf: number
  /** Parent a mod node to a rigged part, so it moves with it. */
  attach(node: string, parent: string): void
}

export interface ModDefinition {
  readonly kind: ModKind
  readonly label: string
  readonly description: string
  readonly params: readonly ModParam[]
  modifySpec?(spec: VehicleSpec, params: Readonly<Record<string, number | string>>): VehicleSpec
  build?(ctx: ModContext, params: Readonly<Record<string, number | string>>): void
}

const num = (p: Readonly<Record<string, number | string>>, key: string): number => Number(p[key])
const str = (p: Readonly<Record<string, number | string>>, key: string): string => String(p[key])

/** Resolve a mod's parameters against its schema: defaults filled, numbers clamped. */
export function modParams(mod: ModSpec): Record<string, number | string> {
  const def = MODS[mod.kind]
  const out: Record<string, number | string> = {}
  for (const param of def.params) {
    const given = mod.params?.[param.key]
    if (param.type === 'number') {
      const v = typeof given === 'number' && Number.isFinite(given) ? given : param.default
      out[param.key] = clamp(v, param.min, param.max)
    } else {
      out[param.key] = typeof given === 'string' && param.options.includes(given) ? given : param.default
    }
  }
  return out
}

const sinkOf = (ctx: ModContext, node: string, channel: Channel): Sink => ctx.sinks.get(`${node}|${channel}`)
const tubeSegments = (lod: LodLevel): number => (lod === 0 ? 10 : lod === 1 ? 6 : 4)

/* -------------------------------------------------------------- the mods */

export const MODS: Readonly<Record<ModKind, ModDefinition>> = {
  spoiler: {
    kind: 'spoiler',
    label: 'Spoiler',
    description: 'Boot lip, ducktail or a strut-mounted wing; a roof spoiler on hatchbacks.',
    params: [
      { key: 'style', label: 'Style', type: 'select', options: ['lip', 'ducktail', 'wing'], default: 'wing' },
      { key: 'size', label: 'Size', type: 'number', min: 0.5, max: 1.6, step: 0.05, default: 1 },
      { key: 'height', label: 'Wing height', type: 'number', min: 0.08, max: 0.45, step: 0.01, default: 0.22 },
    ],
    build(ctx, p) {
      const { frame, spec } = ctx
      const size = num(p, 'size')
      const style = str(p, 'style')
      const threeBox = spec.body.deck > 0.12 && !spec.body.bed
      const s = threeBox ? frame.rearS + Math.max(0.1, spec.body.tailRound * 0.8) : frame.roofRearS + 0.01
      const y = frame.surfaceY(s, 0)
      const half = frame.topHalfWidth(s) * (threeBox ? 0.92 : 0.95)
      const node = 'mod_spoiler'
      const paint = sinkOf(ctx, node, 'paint')
      // On a boot lid the spoiler rides the lid; on a hatch it sits on the
      // roof, ahead of the tailgate hinge, and stays with the body.
      if (threeBox) ctx.attach(node, 'trunk')
      if (style === 'lip' || !threeBox) {
        const h = 0.03 * size
        emitBeam(paint, [-half, y + h * 0.3, s], [half, y + h * 0.3, s], 0.1 * size, h, h * 0.4, { up: [0, 1, 0] })
        return
      }
      if (style === 'ducktail') {
        const section: Vec2[] = [[0.1 * size, 0], [-0.1 * size, 0], [-0.11 * size, 0.05 * size], [0.08 * size, 0.012]]
        emitTube(paint, section.map(([u, v]) => [v, u] as Vec2), [[-half, y - 0.005, s], [half, y - 0.005, s]], { up: [0, 0, 1] })
        return
      }
      const height = num(p, 'height')
      const chord = 0.26 * size
      const span = Math.min(half * 2.05, spec.body.width * 0.98)
      const wingY = y + height
      // Airfoil: sweep a cambered section across the car.
      const airfoil: Vec2[] = []
      const n = ctx.lod === 0 ? 10 : 5
      for (let k = 0; k <= n; k += 1) {
        const u = k / n
        airfoil.push([lerp(chord / 2, -chord / 2, u), 0.022 * size * Math.sin(u * Math.PI) + 0.012 * (1 - u)])
      }
      for (let k = n - 1; k >= 1; k -= 1) {
        const u = k / n
        airfoil.push([lerp(chord / 2, -chord / 2, u), -0.006 * size * Math.sin(u * Math.PI)])
      }
      const section = airfoil.map(([u, v]) => [-v, u] as Vec2)
      emitTube(sinkOf(ctx, node, 'trim'), section, [[span / 2, wingY, s - 0.02], [-span / 2, wingY, s - 0.02]], { up: [0, 0, 1] })
      // End plates and struts.
      for (const side of [1, -1]) {
        const x = side * span / 2
        emitBeam(paint, [x, wingY - 0.06, s - 0.02], [x, wingY + 0.06, s - 0.02], 0.012, chord * 1.15, 0.004, { up: [0, 0, 1] })
        const sx = side * half * 0.62
        emitBeam(paint, [sx, y - 0.01, s + 0.02], [sx, wingY, s - 0.01], 0.018, 0.09 * size, 0.006, { up: [0, 0, 1] })
      }
    },
  },

  bodyKit: {
    kind: 'bodyKit',
    label: 'Body kit',
    description: 'Front splitter, side skirts and a finned rear diffuser.',
    params: [
      { key: 'splitter', label: 'Splitter', type: 'number', min: 0, max: 1, step: 0.05, default: 0.7 },
      { key: 'skirts', label: 'Side skirts', type: 'number', min: 0, max: 1, step: 0.05, default: 0.7 },
      { key: 'diffuser', label: 'Diffuser', type: 'number', min: 0, max: 1, step: 0.05, default: 0.7 },
    ],
    build(ctx, p) {
      const { frame } = ctx
      const trim = sinkOf(ctx, 'mod_bodyKit', 'trim')
      const splitter = num(p, 'splitter')
      if (splitter > 0) {
        const s = frame.frontS - 0.08
        const y = frame.sill(s) - 0.005
        const w = frame.halfWidth(s) * 0.92
        emitBeam(trim, [-w, y, s + 0.02 + 0.06 * splitter], [w, y, s + 0.02 + 0.06 * splitter], 0.18 + 0.1 * splitter, 0.018, 0.006, { up: [0, 1, 0] })
      }
      const skirts = num(p, 'skirts')
      if (skirts > 0 && frame.axles.length >= 2) {
        const front = Math.max(...frame.axles.map((a) => a.s - a.archRadius)) - 0.04
        const rear = Math.min(...frame.axles.map((a) => a.s + a.archRadius)) + 0.04
        for (const side of [1, -1]) {
          const mid = (front + rear) / 2
          const x = side * (frame.halfWidth(mid) - 0.03 + 0.02 * skirts)
          const y = frame.sill(mid) + 0.015 - 0.02 * skirts
          emitBeam(trim, [x, y, rear], [x, y, front], 0.05 + 0.03 * skirts, 0.07, 0.015, { up: [0, 1, 0] })
        }
      }
      const diffuser = num(p, 'diffuser')
      if (diffuser > 0) {
        const s = frame.rearS + 0.12
        const y = frame.sill(s) + 0.01
        const w = frame.halfWidth(s) * 0.75
        emitBeam(trim, [-w, y, s + 0.06], [w, y, s + 0.06], 0.3, 0.02, 0.006, { up: [0, 1, 0] })
        const fins = 4
        for (let k = 0; k < fins; k += 1) {
          const x = lerp(-w * 0.8, w * 0.8, k / (fins - 1))
          emitBeam(trim, [x, y + 0.01, s + 0.2], [x, y + 0.01, s - 0.11 - 0.05 * diffuser], 0.012, 0.05 + 0.05 * diffuser, 0.004, { up: [0, 1, 0] })
        }
      }
    },
  },

  widebody: {
    kind: 'widebody',
    label: 'Widebody',
    description: 'Wider arches with bolt-on fender flares, and a wider track to fill them.',
    params: [
      { key: 'flare', label: 'Flare', type: 'number', min: 0.02, max: 0.12, step: 0.005, default: 0.06 },
      { key: 'rivets', label: 'Bolt-on lip', type: 'number', min: 0, max: 1, step: 1, default: 1 },
    ],
    modifySpec(spec, p) {
      const flare = num(p, 'flare')
      return {
        ...spec,
        body: { ...spec.body, flare: spec.body.flare + flare },
        chassis: { ...spec.chassis, track: spec.chassis.track + (flare * 1.6) / spec.body.width },
      }
    },
    build(ctx, p) {
      if (num(p, 'rivets') < 1) return
      const trim = sinkOf(ctx, 'mod_widebody', 'trim')
      for (const arch of ctx.frame.axles) {
        for (const side of [1, -1]) {
          const path: Vec3[] = []
          const steps = ctx.lod === 0 ? 14 : ctx.lod === 1 ? 7 : 4
          for (let k = 0; k <= steps; k += 1) {
            const a = Math.PI * (0.04 + 0.92 * (k / steps))
            const s = arch.s + Math.cos(a) * (arch.archRadius + 0.02)
            const y = arch.archY + Math.sin(a) * (arch.archRadius + 0.02)
            path.push([side * (ctx.frame.halfWidth(s) - 0.005), y, s])
          }
          emitTube(trim, roundedRect(0.06, 0.035, 0.012, 1), path, { up: [side, 0, 0] })
        }
      }
    },
  },

  suspension: {
    kind: 'suspension',
    label: 'Suspension',
    description: 'Lowered or lifted: moves the body relative to the wheels.',
    params: [
      { key: 'height', label: 'Ride height', type: 'number', min: -0.08, max: 0.2, step: 0.005, default: -0.04 },
    ],
    modifySpec(spec, p) {
      const height = num(p, 'height')
      return { ...spec, chassis: { ...spec.chassis, rideHeight: spec.chassis.rideHeight + height } }
    },
  },

  wheelSet: {
    kind: 'wheelSet',
    label: 'Wheel set',
    description: 'Aftermarket wheels: rim style, size, width, offset and camber.',
    params: [
      {
        key: 'rim',
        label: 'Rim',
        type: 'select',
        options: ['spoke', 'multispoke', 'mesh', 'turbine', 'steelie', 'deepdish', 'beadlock'],
        default: 'multispoke',
      },
      { key: 'spokes', label: 'Spokes', type: 'number', min: 3, max: 12, step: 1, default: 6 },
      { key: 'size', label: 'Diameter', type: 'number', min: 0.85, max: 1.3, step: 0.01, default: 1.05 },
      { key: 'rimRatio', label: 'Rim / tyre', type: 'number', min: 0.5, max: 0.8, step: 0.01, default: 0.7 },
      { key: 'width', label: 'Width', type: 'number', min: 0.8, max: 1.5, step: 0.01, default: 1.1 },
      { key: 'offset', label: 'Offset', type: 'number', min: -0.02, max: 0.08, step: 0.005, default: 0.02 },
      { key: 'camber', label: 'Camber', type: 'number', min: -0.14, max: 0.02, step: 0.005, default: -0.03 },
    ],
    modifySpec(spec, p) {
      return {
        ...spec,
        wheels: {
          ...spec.wheels,
          rim: str(p, 'rim') as RimStyle,
          spokes: Math.round(num(p, 'spokes')),
          radius: spec.wheels.radius * num(p, 'size'),
          rimRatio: num(p, 'rimRatio'),
          width: spec.wheels.width * num(p, 'width'),
          offset: num(p, 'offset'),
          camber: num(p, 'camber'),
        },
      }
    },
  },

  bullBar: {
    kind: 'bullBar',
    label: 'Bull bar',
    description: 'Tubular push bar across the nose.',
    params: [
      { key: 'height', label: 'Height', type: 'number', min: 0.2, max: 0.7, step: 0.01, default: 0.45 },
      { key: 'finish', label: 'Finish', type: 'select', options: ['black', 'chrome'], default: 'black' },
    ],
    build(ctx, p) {
      const { frame } = ctx
      const sink = sinkOf(ctx, 'mod_bullBar', str(p, 'finish') === 'chrome' ? 'chrome' : 'trim')
      const s = frame.frontS + 0.08
      const low = frame.sill(frame.frontS - 0.05) + 0.05
      const high = low + num(p, 'height')
      const w = frame.halfWidth(frame.frontS - 0.2) * 0.72
      const seg = circle(0.03, tubeSegments(ctx.lod))
      const hoop = roundPath([[-w, low, s - 0.06], [-w, high, s], [w, high, s], [w, low, s - 0.06]], 0.12, ctx.lod === 0 ? 4 : 2)
      emitTube(sink, seg, hoop)
      emitTube(sink, circle(0.022, tubeSegments(ctx.lod)), [[-w, lerp(low, high, 0.45), s - 0.02], [w, lerp(low, high, 0.45), s - 0.02]])
      for (const x of [-w * 0.35, w * 0.35]) {
        emitTube(sink, circle(0.022, tubeSegments(ctx.lod)), [[x, low - 0.02, s - 0.04], [x, high, s]])
      }
    },
  },

  roofRack: {
    kind: 'roofRack',
    label: 'Roof rack',
    description: 'Rails and crossbars, optionally a cargo basket.',
    params: [
      { key: 'bars', label: 'Crossbars', type: 'number', min: 2, max: 6, step: 1, default: 3 },
      { key: 'basket', label: 'Basket', type: 'number', min: 0, max: 1, step: 1, default: 0 },
    ],
    build(ctx, p) {
      const { frame } = ctx
      if (frame.cabin((frame.roofFrontS + frame.roofRearS) / 2) < 0.5) return
      const trim = sinkOf(ctx, 'mod_roofRack', 'trim')
      const a = frame.roofRearS + 0.06
      const b = frame.roofFrontS - 0.06
      if (b - a < 0.3) return
      const railY = (s: number): number => frame.surfaceY(s, frame.topHalfWidth(s) * 0.85) + 0.05
      const seg = tubeSegments(ctx.lod)
      for (const side of [1, -1]) {
        const path: Vec3[] = []
        for (let k = 0; k <= 6; k += 1) {
          const s = lerp(a, b, k / 6)
          path.push([side * frame.topHalfWidth(s) * 0.85, railY(s), s])
        }
        emitTube(trim, roundedRect(0.03, 0.03, 0.01, 1), path, { up: [0, 1, 0] })
        for (const s of [a + 0.03, b - 0.03]) {
          const x = side * frame.topHalfWidth(s) * 0.85
          emitTube(trim, circle(0.012, seg), [[x, railY(s) - 0.07, s], [x, railY(s), s]])
        }
      }
      const bars = Math.round(num(p, 'bars'))
      for (let k = 0; k < bars; k += 1) {
        const s = lerp(a + 0.1, b - 0.1, bars === 1 ? 0.5 : k / (bars - 1))
        const w = frame.topHalfWidth(s) * 0.9
        emitBeam(trim, [-w, railY(s) + 0.025, s], [w, railY(s) + 0.025, s], 0.04, 0.02, 0.006, { up: [0, 1, 0] })
      }
      if (num(p, 'basket') >= 1) {
        const y = railY((a + b) / 2) + 0.12
        const s0 = a + 0.1
        const s1 = b - 0.1
        const w = frame.topHalfWidth((a + b) / 2) * 0.82
        const loop = roundPath([[-w, y, s0], [w, y, s0], [w, y, s1], [-w, y, s1], [-w, y, s0]], 0.1, 2)
        emitTube(trim, circle(0.012, seg), loop)
        for (const [x, s] of [[-w, s0], [w, s0], [w, s1], [-w, s1]] as const) {
          emitTube(trim, circle(0.01, seg), [[x, y - 0.1, s], [x, y, s]])
        }
      }
    },
  },

  snorkel: {
    kind: 'snorkel',
    label: 'Snorkel',
    description: 'Raised air intake up the A-pillar.',
    params: [
      { key: 'side', label: 'Side', type: 'select', options: ['right', 'left'], default: 'right' },
    ],
    build(ctx, p) {
      const { frame } = ctx
      const side = str(p, 'side') === 'left' ? 1 : -1
      const trim = sinkOf(ctx, 'mod_snorkel', 'trim')
      const s0 = frame.cowlS + 0.28
      const x0 = side * (frame.halfWidth(s0) + 0.035)
      const y0 = frame.belt(s0) - 0.18
      const s1 = frame.cowlS + 0.02
      const y1 = frame.roofHeight + 0.02
      const x1 = side * (frame.halfWidth(s1) * 0.93 + 0.04)
      const path = roundPath([[x0, y0, s0], [x0, frame.belt(s0) + 0.05, s0 - 0.03], [x1, y1 - 0.05, s1], [x1, y1 + 0.02, s1 + 0.02]], 0.1, 3)
      emitTube(trim, roundedRect(0.08, 0.06, 0.025, 2), path, { up: [side, 0, 0] })
      emitBeam(trim, [x1, y1 + 0.02, s1 - 0.04], [x1, y1 + 0.02, s1 + 0.13], 0.1, 0.1, 0.03, { up: [0, 1, 0] })
    },
  },

  exhaust: {
    kind: 'exhaust',
    label: 'Exhaust',
    description: 'Tailpipe tips out of the rear valance.',
    params: [
      { key: 'tips', label: 'Tips', type: 'number', min: 1, max: 4, step: 1, default: 2 },
      { key: 'style', label: 'Shape', type: 'select', options: ['round', 'oval', 'square'], default: 'round' },
      { key: 'size', label: 'Size', type: 'number', min: 0.6, max: 1.8, step: 0.05, default: 1 },
    ],
    build(ctx, p) {
      const { frame } = ctx
      const chrome = sinkOf(ctx, 'mod_exhaust', 'chrome')
      const soot = sinkOf(ctx, 'mod_exhaust', 'underbody')
      const tips = Math.round(num(p, 'tips'))
      const size = num(p, 'size')
      const r = 0.035 * size
      const s = frame.rearS
      const y = frame.sill(s + 0.2) + 0.04
      const w = frame.halfWidth(s + 0.2) * 0.55
      const positions: number[] = tips === 1 ? [-w] : tips === 2 ? [-w, w] : tips === 3 ? [-w, 0, w] : [-w - r * 1.2, -w + r * 1.2, w - r * 1.2, w + r * 1.2]
      const style = str(p, 'style')
      const section: Vec2[] = style === 'square' ? roundedRect(r * 2.2, r * 1.6, r * 0.3, 1)
        : style === 'oval' ? circle(r, 12).map(([u, v]) => [u * 1.5, v * 0.8] as Vec2)
          : circle(r, tubeSegments(ctx.lod) + 2)
      for (const x of positions) {
        emitTube(chrome, section, [[x, y, s + 0.25], [x, y, s - 0.05]], { up: [0, 1, 0], caps: false })
        const inner: Vec3[] = section.map(([u, v]) => [x + u * 0.82, y + v * 0.82, s - 0.03] as Vec3)
        emitCap(soot, [...inner].reverse(), [x, y, s - 0.03])
      }
    },
  },

  hoodScoop: {
    kind: 'hoodScoop',
    label: 'Hood scoop',
    description: 'Raised intake on the bonnet — rides with it when it opens.',
    params: [
      { key: 'size', label: 'Size', type: 'number', min: 0.5, max: 1.5, step: 0.05, default: 1 },
    ],
    build(ctx, p) {
      const { frame } = ctx
      if (!frame.hood) return
      const size = num(p, 'size')
      ctx.attach('mod_hoodScoop', 'hood')
      const paint = sinkOf(ctx, 'mod_hoodScoop', 'paint')
      const s0 = lerp(frame.hood.rearS, frame.hood.frontS, 0.25)
      const s1 = lerp(frame.hood.rearS, frame.hood.frontS, 0.65)
      const w = 0.28 * size
      const path: Vec3[] = []
      for (let k = 0; k <= 6; k += 1) {
        const s = lerp(s0, s1, k / 6)
        path.push([0, frame.surfaceY(s, 0) - 0.01, s])
      }
      const h = 0.07 * size
      emitTube(paint, roundedRect(w, h * 2, h * 0.6, 2), path, {
        up: [0, 1, 0],
        scaleAt: (i) => 0.45 + 0.55 * Math.sin(Math.min(1, (i / 6) * 1.3) * Math.PI / 2),
      })
      const mouth: Vec3 = [0, frame.surfaceY(s1, 0) + h * 0.35, s1 + 0.003]
      const hole: Vec3[] = circle(1, 12).map(([u, v]) => [mouth[0] + u * w * 0.4, mouth[1] + v * h * 0.5, mouth[2]] as Vec3)
      emitCap(sinkOf(ctx, 'mod_hoodScoop', 'trim'), hole, mouth)
    },
  },

  lightBar: {
    kind: 'lightBar',
    label: 'Light bar',
    description: 'Roof-mounted LED bar; lights up with the headlights.',
    params: [
      { key: 'width', label: 'Width', type: 'number', min: 0.4, max: 1, step: 0.05, default: 0.85 },
    ],
    build(ctx, p) {
      const { frame } = ctx
      const cabinS = frame.roofFrontS - 0.1
      const onRoof = frame.cabin(cabinS) > 0.5
      const s = onRoof ? cabinS : frame.frontS - 0.15
      const y = (onRoof ? frame.surfaceY(s, 0) : frame.top(s) + 0.1) + 0.07
      const w = frame.topHalfWidth(s) * num(p, 'width')
      const trim = sinkOf(ctx, 'mod_lightBar', 'trim')
      emitBeam(trim, [-w, y, s], [w, y, s], 0.07, 0.07, 0.015, { up: [0, 1, 0] })
      const lamps = sinkOf(ctx, 'mod_lightBar', 'lightHead')
      const n = ctx.lod === 2 ? 1 : 6
      for (let k = 0; k < n; k += 1) {
        const x0 = lerp(-w * 0.92, w * 0.92, k / n) + 0.01
        const x1 = lerp(-w * 0.92, w * 0.92, (k + 1) / n) - 0.01
        emitBeam(lamps, [x0, y, s + 0.034], [x1, y, s + 0.034], 0.012, 0.05, 0.004, { up: [0, 0, 1] })
      }
      for (const side of [1, -1]) {
        emitBeam(trim, [side * w * 0.8, y, s], [side * w * 0.8, onRoof ? frame.surfaceY(s, w * 0.8) : frame.top(s), s], 0.03, 0.02, 0.005, { up: [0, 0, 1] })
      }
    },
  },

  rollCage: {
    kind: 'rollCage',
    label: 'Roll cage',
    description: 'Tubular cage: main hoop, A-pillar tubes and a roof frame.',
    params: [
      { key: 'height', label: 'Height', type: 'number', min: 0.7, max: 1.3, step: 0.02, default: 1 },
    ],
    build(ctx, p) {
      const { frame } = ctx
      const sink = sinkOf(ctx, 'mod_rollCage', 'trim')
      const seg = circle(0.024, tubeSegments(ctx.lod))
      const rear = lerp(frame.deckS, frame.cowlS, 0.2)
      const front = frame.cowlS - 0.05
      const base = (s: number): number => frame.belt(s) - 0.02
      const topY = Math.max(frame.roofHeight, base(rear) + 0.25) + 0.25 * num(p, 'height')
      const w = frame.halfWidth(rear) * 0.82
      const wf = frame.halfWidth(front) * 0.8
      const topRear = rear + 0.25
      const topFront = front - 0.45
      const hoop = roundPath([[-w, base(rear), rear], [-w * 0.9, topY, topRear], [w * 0.9, topY, topRear], [w, base(rear), rear]], 0.12, ctx.lod === 0 ? 4 : 2)
      emitTube(sink, seg, hoop)
      for (const side of [1, -1]) {
        emitTube(sink, seg, roundPath([[side * wf, base(front), front], [side * w * 0.9, topY, topFront], [side * w * 0.9, topY, topRear]], 0.1, 2))
      }
      emitTube(sink, seg, [[-w * 0.9, topY, topFront], [w * 0.9, topY, topFront]])
      emitTube(sink, seg, [[-w * 0.85, topY - 0.02, topRear], [w * 0.85, base(rear) + 0.2, rear]])
      for (const side of [1, -1]) {
        emitTube(sink, seg, [[side * w * 0.85, topY - 0.05, topRear], [side * w * 0.7, base(rear) - 0.02, frame.rearS + 0.3]])
      }
    },
  },

  mudFlaps: {
    kind: 'mudFlaps',
    label: 'Mud flaps',
    description: 'Rubber flaps behind each wheel.',
    params: [
      { key: 'length', label: 'Length', type: 'number', min: 0.15, max: 0.45, step: 0.01, default: 0.26 },
    ],
    build(ctx, p) {
      const trim = sinkOf(ctx, 'mod_mudFlaps', 'trim')
      const len = num(p, 'length')
      for (const arch of ctx.frame.axles) {
        const s = arch.s - arch.archRadius - 0.03
        for (const side of [1, -1]) {
          const x = side * ctx.trackHalf
          const top = ctx.frame.sill(s + 0.02) + 0.02
          emitBeam(trim, [x, top, s], [x, Math.max(0.06, top - len), s], ctx.spec.wheels.width * 1.1, 0.008, 0.002, { up: [0, 0, 1] })
        }
      }
    },
  },
}

export const MOD_KINDS = Object.keys(MODS) as ModKind[]

/** Applies every mod's `modifySpec` in order and returns the spec that is actually built. */
export function applyModSpecs(spec: VehicleSpec): VehicleSpec {
  let out = spec
  for (const mod of spec.mods) {
    const def = MODS[mod.kind]
    if (def?.modifySpec) out = def.modifySpec(out, modParams(mod))
  }
  return out
}
