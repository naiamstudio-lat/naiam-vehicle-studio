import type { BufferGeometry } from 'three'

import type { Channel } from './materials.ts'
import {
  circle,
  emitCap,
  emitGrid,
  emitTube,
  type Grid,
  revolveX,
  roundedRect,
  type Sink,
  SinkSet,
  type Vec2,
  type Vec3,
} from './mesh.ts'
import type { LodLevel, WheelSpec } from './spec.ts'

/**
 * A wheel, in its own frame: the axle is X, the outer face looks down +X and
 * the centre is the origin. Right-hand wheels are the same geometry turned
 * 180° about Y by the rig, so one wheel is built per axle and shared by both
 * sides — the GLB carries it once.
 *
 * Split into what SPINS (tyre, rim, disc) and what does not (the caliper,
 * which steers with the wheel but stays put while it turns). A caliper that
 * rotates with the rim is the first thing anyone notices in a replay.
 */
export interface WheelGeometry {
  readonly spin: ReadonlyMap<Channel, BufferGeometry>
  readonly fixed: ReadonlyMap<Channel, BufferGeometry>
  readonly triangles: number
}

const SEGMENTS: Readonly<Record<LodLevel, number>> = { 0: 60, 1: 32, 2: 14 }

export function buildWheel(spec: WheelSpec, lod: LodLevel): WheelGeometry {
  const spin = new SinkSet()
  const fixed = new SinkSet()
  const segments = SEGMENTS[lod]
  const R = spec.radius
  const W = spec.width
  const rr = R * Math.min(0.82, Math.max(0.45, spec.rimRatio))
  const hw = W / 2

  buildTyre(spin.get('tyre'), spec, lod, segments, R, rr, hw)
  const face = buildRim(spin.get('rim'), spin.get('brake'), spec, lod, segments, rr, hw)
  if (lod < 2) buildCaliper(fixed.get('caliper'), rr, face)

  const toMap = (set: SinkSet): Map<Channel, BufferGeometry> => {
    const out = new Map<Channel, BufferGeometry>()
    for (const [name, sink] of set.map) if (sink.triangleCount > 0) out.set(name as Channel, sink.toGeometry())
    return out
  }
  const triangles = [...spin.map.values(), ...fixed.map.values()].reduce((n, s) => n + s.triangleCount, 0)
  return { spin: toMap(spin), fixed: toMap(fixed), triangles }
}

/* ------------------------------------------------------------------- tyre */

function buildTyre(sink: Sink, spec: WheelSpec, lod: LodLevel, segments: number, R: number, rr: number, hw: number): void {
  const wall = R - rr
  // Closed profile walked inner bead → up the inner wall → across the tread
  // (+X) → down the outer wall → back along the bead seat.
  const treadCols = lod === 0 ? 8 : lod === 1 ? 6 : 3
  const profile: { p: Vec2; tread: number }[] = []
  profile.push({ p: [-hw * 0.9, rr], tread: -1 })
  profile.push({ p: [-hw * 0.99, rr + wall * 0.3], tread: -1 })
  profile.push({ p: [-hw, rr + wall * 0.62], tread: -1 })
  profile.push({ p: [-hw * 0.96, rr + wall * 0.88], tread: -2 })
  for (let k = 0; k <= treadCols; k += 1) {
    const u = k / treadCols
    const x = -hw * 0.86 + u * hw * 1.72
    const r = R - wall * 0.03 * (2 * u - 1) ** 2
    profile.push({ p: [x, r], tread: k })
  }
  profile.push({ p: [hw * 0.96, rr + wall * 0.88], tread: -2 })
  profile.push({ p: [hw, rr + wall * 0.62], tread: -1 })
  profile.push({ p: [hw * 0.99, rr + wall * 0.3], tread: -1 })
  profile.push({ p: [hw * 0.9, rr], tread: -1 })
  profile.push({ p: [0, rr * 0.985], tread: -1 })

  const depth = spec.tread === 'offroad' ? wall * 0.1 : wall * 0.045
  const groove = (col: number, j: number): number => {
    if (lod === 2) return 0
    if (col === -2) {
      // Shoulder lugs: offroad tyres bite with their shoulders.
      return spec.tread === 'offroad' && j % 2 === 0 ? -depth * 0.8 : 0
    }
    if (col < 0) return 0
    const mid = treadCols / 2
    const d = Math.abs(col - mid)
    switch (spec.tread) {
      case 'road':
        if (Math.abs(d - treadCols * 0.18) < 0.51) return depth
        return (j % 6 === 0 && d < treadCols * 0.38) ? depth * 0.4 : 0
      case 'sport':
        if (Math.abs(d - treadCols * 0.22) < 0.51) return depth
        return ((j + (col < mid ? col : treadCols - col)) % 9 === 0 && d > 1) ? depth * 0.6 : 0
      case 'offroad':
        if (d < 0.6) return (Math.floor(j / 2) % 2 === 0) ? depth : 0
        return ((Math.floor(j / 2) + col) % 2 === 0) ? depth : 0
    }
  }

  const rows: Vec3[][] = profile.map(({ p: [x, r], tread }) => {
    const row: Vec3[] = []
    for (let j = 0; j < segments; j += 1) {
      const a = (j / segments) * Math.PI * 2
      const rad = r - groove(tread, j)
      row.push([x, Math.cos(a) * rad, Math.sin(a) * rad])
    }
    return row
  })
  const grid: Grid = { rows, wrapJ: true, wrapI: true }
  // The profile walks outward, so the revolve faces out without a flip.
  emitGrid(grid, { sink, colorAt: (i) => (profile[i]!.tread === -1 ? [0.82, 0.82, 0.84] : [1, 1, 1]) })
}

/* -------------------------------------------------------------------- rim */

interface RimFace {
  /** X of the spoke face at the hub and at the lip. */
  readonly hubX: number
  readonly lipX: number
}

function buildRim(
  rim: Sink,
  brake: Sink,
  spec: WheelSpec,
  lod: LodLevel,
  segments: number,
  rr: number,
  hw: number,
): RimFace {
  const deep = spec.rim === 'deepdish'
  const lipDepth = deep ? Math.min(hw * 0.9, 0.06 + spec.dish) : 0.012
  const lipX = hw * 0.9
  const faceX = lipX - lipDepth
  const hubX = faceX - Math.max(0, spec.dish) + 0.02

  // Barrel and lip: a thin closed shell.
  const barrel: Vec2[] = [
    [-hw * 0.86, rr * 0.9],
    [-hw * 0.86, rr * 0.985],
    [lipX - 0.004, rr * 0.985],
    [lipX, rr * 1.035],
    [lipX + 0.012, rr * 1.03],
    [lipX + 0.012, rr * 0.955],
    [faceX, rr * 0.93],
  ]
  emitGrid(revolveX(barrel, segments, true), { sink: rim })

  // Brake disc behind the spokes.
  if (lod < 2) {
    const disc: Vec2[] = [[-0.01, rr * 0.28], [-0.01, rr * 0.8], [0.012, rr * 0.8], [0.012, rr * 0.28]]
    emitGrid(revolveX(disc, Math.max(12, segments / 2), true), { sink: brake })
  }

  // Hub with a centre cap, closed on the axis.
  const hubR = rr * 0.27
  const hub: Vec2[] = [
    [hubX - 0.05, 0],
    [hubX - 0.05, hubR],
    [hubX + 0.01, hubR],
    [hubX + 0.018, hubR * 0.62],
    [hubX + 0.024, 0],
  ]
  emitGrid(revolveX(hub, Math.max(10, segments / 3)), { sink: rim })

  if (lod === 2) {
    // A plain disc face: the spoke pattern is sub-pixel at LOD2 distances.
    const discFace: Vec2[] = [[faceX, rr * 0.93], [faceX - 0.01, rr * 0.3], [hubX, rr * 0.28]]
    emitGrid(revolveX(discFace, segments), { sink: rim })
    return { hubX, lipX: faceX }
  }

  // Lug nuts.
  const lugs = spec.spokes % 2 === 0 && spec.spokes >= 6 ? 6 : 5
  for (let k = 0; k < lugs; k += 1) {
    const a = (k / lugs) * Math.PI * 2
    const y = Math.cos(a) * rr * 0.17
    const z = Math.sin(a) * rr * 0.17
    emitTube(rim, circle(0.011, 6), [[hubX, y, z], [hubX + 0.022, y, z]])
  }

  const n = Math.max(3, Math.round(spec.spokes))
  const inner = rr * 0.24
  const outer = rr * 0.94
  const spoke = (a0: number, a1: number, width: number, thick: number, bend = 0): void => {
    const steps = bend === 0 ? 1 : 4
    const path: Vec3[] = []
    for (let k = 0; k <= steps; k += 1) {
      const u = k / steps
      const a = a0 + (a1 - a0) * u + bend * Math.sin(u * Math.PI)
      const r = inner + (outer - inner) * u
      // Concave: the spoke dips from the hub face toward the lip face.
      const x = hubX + (faceX - hubX) * u + 0.01 * Math.sin(u * Math.PI)
      path.push([x, Math.cos(a) * r, Math.sin(a) * r])
    }
    emitTube(rim, roundedRect(width, thick, Math.min(width, thick) * 0.3, 1), path, {
      up: [1, 0, 0],
      scaleAt: (i) => 1 - 0.25 * (i / steps),
    })
  }

  switch (spec.rim) {
    case 'spoke':
    case 'deepdish':
    case 'beadlock':
      for (let k = 0; k < n; k += 1) {
        const a = (k / n) * Math.PI * 2
        spoke(a, a, rr * (1.1 / n) * 1.25, 0.03)
      }
      break
    case 'multispoke':
      for (let k = 0; k < n; k += 1) {
        const a = (k / n) * Math.PI * 2
        spoke(a - 0.06, a - 0.1, rr * 0.07, 0.026)
        spoke(a + 0.06, a + 0.1, rr * 0.07, 0.026)
      }
      break
    case 'mesh':
      for (let k = 0; k < n * 2; k += 1) {
        const a = (k / (n * 2)) * Math.PI * 2
        spoke(a, a + 0.42, rr * 0.05, 0.02)
        spoke(a, a - 0.42, rr * 0.05, 0.018)
      }
      break
    case 'turbine':
      for (let k = 0; k < n * 2; k += 1) {
        const a = (k / (n * 2)) * Math.PI * 2
        spoke(a, a + 0.35, rr * 0.08, 0.02, 0.12)
      }
      break
    case 'steelie': {
      // A pressed dish with round vents between the stiffening ribs.
      const dish: Vec2[] = [
        [faceX, rr * 0.93],
        [faceX - 0.012, rr * 0.8],
        [faceX + 0.006, rr * 0.62],
        [faceX - 0.004, rr * 0.45],
        [hubX, rr * 0.28],
      ]
      emitGrid(revolveX(dish, segments), { sink: rim })
      const vents = n
      for (let k = 0; k < vents; k += 1) {
        const a = ((k + 0.5) / vents) * Math.PI * 2
        const r = rr * 0.63
        const x = faceX + 0.0085
        const loop: Vec3[] = circle(rr * 0.085, 10).map(([u, v]) => [x, Math.cos(a) * r + u, Math.sin(a) * r + v] as Vec3)
        emitCap(brake, loop, [x, Math.cos(a) * r, Math.sin(a) * r], [0.25, 0.25, 0.25])
      }
      break
    }
  }

  if (spec.rim === 'beadlock') {
    const ring: Vec2[] = [[lipX + 0.012, rr * 0.9], [lipX + 0.026, rr * 0.9], [lipX + 0.026, rr * 1.04], [lipX + 0.012, rr * 1.04]]
    emitGrid(revolveX(ring, segments, true), { sink: rim })
    const bolts = n * 3
    for (let k = 0; k < bolts; k += 1) {
      const a = (k / bolts) * Math.PI * 2
      const y = Math.cos(a) * rr * 0.97
      const z = Math.sin(a) * rr * 0.97
      emitTube(rim, circle(0.006, 6), [[lipX + 0.026, y, z], [lipX + 0.036, y, z]])
    }
  }

  return { hubX, lipX: faceX }
}

function buildCaliper(sink: Sink, rr: number, face: RimFace): void {
  // A block clamped over the top-rear of the disc, inboard of the spokes.
  const r = rr * 0.72
  const path: Vec3[] = []
  for (let k = 0; k <= 4; k += 1) {
    const a = Math.PI * 0.62 + (k / 4) * 0.7
    path.push([face.hubX - 0.035, Math.sin(a) * r, Math.cos(a) * r])
  }
  emitTube(sink, roundedRect(0.05, rr * 0.2, 0.012, 1), path, { up: [1, 0, 0] })
}
