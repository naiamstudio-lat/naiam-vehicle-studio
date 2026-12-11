import type { Axle, BodyChannel } from './body.ts'
import { emitSubdivided } from './cage.ts'
import { emitFascia, type Fascia } from './fascia.ts'
import sedan from './cages/sedan.json'
import hatchback from './cages/hatchback.json'
import coupe from './cages/coupe.json'
import wagon from './cages/wagon.json'
import suv from './cages/suv.json'
import pickup from './cages/pickup.json'
import van from './cages/van.json'
import sports from './cages/sports.json'
import supercar from './cages/supercar.json'
import muscle from './cages/muscle.json'
import kei from './cages/kei.json'
import buggy from './cages/buggy.json'
import truck from './cages/truck.json'
import type { SinkSet } from './mesh.ts'
import type { BodySpec, LodLevel, PaintSpec } from './spec.ts'
import { edgeKey, type PolyMesh, subdivideTimes } from './subdiv.ts'

/**
 * Authored body cages: control meshes built by the Blender scripts in
 * assets/src (`bun run cages:build`) and checked in as JSON. The runtime never
 * needs Blender. A cage carries its quads, a panel/material tag per face,
 * crease sharpness per edge, the station list (windscreen, roof, deck, door
 * edges, bonnet and boot), the axles it was drawn round, anchors, and a table
 * of profile samples (top, belt, sill, widths) that the rest of the
 * generator — interior, engine bay, details, rig — is laid out from.
 */
export interface CageAsset {
  readonly format: string
  readonly style: string
  readonly base: { readonly length: number; readonly width: number; readonly height: number; readonly wheelbase: number; readonly frontOverhang: number; readonly wheelRadius: number }
  readonly positions: readonly number[]
  readonly faces: readonly (readonly number[])[]
  readonly tagNames: readonly string[]
  readonly faceTags: readonly number[]
  readonly creases: readonly (readonly [number, number, number])[]
  readonly stations: {
    readonly cowl: number; readonly deck: number; readonly roofFront: number; readonly roofRear: number
    readonly sideWindowRear: number; readonly sideWindowFront: number; readonly doorEdges: readonly number[]; readonly bPillar: number | null
  }
  readonly hood: readonly [number, number] | null
  readonly trunk: { readonly kind: 'lid' | 'tailgate'; readonly front: number; readonly rear: number } | null
  /** How far the nose face leans back from bumper to bonnet edge, metres. */
  readonly noseRake?: number
  /** The style's own lamps, grille and intakes (see fascia.ts). */
  readonly fascia?: Fascia
  readonly axles: readonly { readonly z: number; readonly radius: number }[]
  readonly archGap: number
  readonly anchors: Readonly<Record<string, readonly number[]>>
  readonly frame: { readonly columns: readonly string[]; readonly rows: readonly (readonly number[])[] }
}

const CAGES: Readonly<Record<string, CageAsset>> = Object.fromEntries(
  Object.entries({ sedan, hatchback, coupe, wagon, suv, pickup, van, sports, supercar, muscle, kei, buggy, truck }).map(([style, json]) => [style, json as unknown as CageAsset]),
)

export function cageFor(style: string): CageAsset | null {
  return CAGES[style] ?? null
}

/**
 * A cage fitted to a spec: Z remapped piecewise so the authored arches land
 * on the spec's axles (length, wheelbase and overhangs all morph at once),
 * X scaled to the width, Y scaled to the roof height and lifted by the ride.
 */
export interface FittedCage {
  readonly z: (s: number) => number
  readonly zInverse: (s: number) => number
  readonly sx: number
  readonly sy: number
  readonly ride: number
  readonly top: (s: number) => number
  readonly belt: (s: number) => number
  readonly sill: (s: number) => number
  readonly sillBase: (s: number) => number
  readonly halfWidth: (s: number) => number
  readonly topHalfWidth: (s: number) => number
  readonly cabin: (s: number) => number
  readonly surfaceY: (s: number, x: number) => number
  readonly cowlS: number
  readonly deckS: number
  readonly roofFrontS: number
  readonly roofRearS: number
  readonly sideWindowRear: number
  readonly sideWindowFront: number
  readonly doorEdges: number[]
  readonly hood: { readonly rearS: number; readonly frontS: number } | null
  readonly trunk: { readonly rearS: number; readonly frontS: number; readonly kind: 'lid' | 'tailgate' } | null
  /** How far the nose face sits behind the body's front end at height y. */
  readonly noseBack: (y: number) => number
  readonly asset: CageAsset
}

export function fitCage(asset: CageAsset, body: BodySpec, axles: readonly { readonly s: number; readonly radius: number }[], ride: number): FittedCage {
  const b = asset.base
  const L = body.length
  // Authored anchors along Z, and where the spec wants them.
  // Only axles under the body anchor the morph: a cab-over truck's rear axle
  // sits under its load box, behind the cab the cage describes.
  const inside = (z: number, half: number): boolean => z > -half + 0.05 && z < half - 0.05
  const cageAxles = asset.axles.map((a) => a.z).filter((z) => inside(z, b.length / 2)).sort((p, q) => p - q)
  const from = [-b.length / 2, ...cageAxles, b.length / 2]
  const specAxles = axles.map((a) => a.s).filter((z) => inside(z, L / 2)).sort((p, q) => p - q)
  const to = [-L / 2, ...(specAxles.length === cageAxles.length ? specAxles : cageAxles.map((z) => z * L / b.length)), L / 2]
  const piecewise = (xs: readonly number[], ys: readonly number[]) => (v: number): number => {
    let k = 0
    while (k < xs.length - 2 && v > xs[k + 1]!) k += 1
    const t = (v - xs[k]!) / (xs[k + 1]! - xs[k]!)
    return ys[k]! + (ys[k + 1]! - ys[k]!) * t
  }
  const z = piecewise(from, to)
  const zInverse = piecewise(to, from)
  const sx = body.width / b.width
  // The cage's roof (at its edge) is the spec's roofHeight.
  const col = (name: string): number => asset.frame.columns.indexOf(name)
  const rows = asset.frame.rows
  const baseRoof = Math.max(...rows.map((r) => r[col('top')]!))
  const sy = body.roofHeight / baseRoof
  const sample = (name: string) => {
    const c = col(name)
    return (s: number): number => {
      const zz = zInverse(s)
      let k = 0
      while (k < rows.length - 2 && zz > rows[k + 1]![0]!) k += 1
      const r0 = rows[k]!, r1 = rows[k + 1]!
      const t = Math.min(1, Math.max(0, (zz - r0[0]!) / (r1[0]! - r0[0]! || 1)))
      return r0[c]! + (r1[c]! - r0[c]!) * t
    }
  }
  const topR = sample('top'), beltR = sample('belt'), sillR = sample('sill'), sillBaseR = sample('sillBase')
  const hwR = sample('halfWidth'), thwR = sample('topHalfWidth'), crownR = sample('crown'), cabinR = sample('cabin')
  const top = (s: number): number => topR(s) * sy + ride
  const topHalfWidth = (s: number): number => thwR(s) * sx
  const st = asset.stations
  const noseLow = sillBaseR(L / 2) * sy + ride
  const noseHigh = topR(L / 2) * sy + ride
  return {
    z, zInverse, sx, sy, ride,
    top,
    belt: (s) => beltR(s) * sy + ride,
    sill: (s) => sillR(s) * sy + ride,
    sillBase: (s) => sillBaseR(s) * sy + ride,
    halfWidth: (s) => hwR(s) * sx,
    topHalfWidth,
    cabin: cabinR,
    surfaceY: (s, x) => {
      const w = Math.max(1e-6, topHalfWidth(s))
      const xx = Math.min(Math.abs(x), w)
      return top(s) + crownR(s) * sy * (1 - (xx / w) ** 2)
    },
    cowlS: z(st.cowl), deckS: z(st.deck), roofFrontS: z(st.roofFront), roofRearS: z(st.roofRear),
    sideWindowRear: z(st.sideWindowRear), sideWindowFront: z(st.sideWindowFront),
    doorEdges: st.doorEdges.map(z),
    hood: asset.hood ? { rearS: z(asset.hood[0]), frontS: z(asset.hood[1]) } : null,
    trunk: asset.trunk ? { rearS: z(asset.trunk.rear), frontS: z(asset.trunk.front), kind: asset.trunk.kind } : null,
    noseBack: (y) => (asset.noseRake ?? 0) * Math.min(1, Math.max(0, (y - noseLow) / (noseHigh - noseLow || 1))),
    asset,
  }
}

/** Arches as the body frame describes them, from the spec's axles. */
export function cageArches(fit: FittedCage, axles: readonly { readonly s: number; readonly radius: number }[]): Axle[] {
  return axles.map((a) => ({ s: a.s, y: a.radius, archRadius: a.radius + fit.asset.archGap, archY: a.radius + fit.ride }))
}

/** Morphs, subdivides and emits the authored skin. */
export function emitCageAsset(fit: FittedCage, sinks: SinkSet, lod: LodLevel, paint: PaintSpec, bumperChannel: BodyChannel): void {
  const a = fit.asset
  const positions: number[] = []
  for (let i = 0; i < a.positions.length; i += 3) {
    positions.push(a.positions[i]! * fit.sx, a.positions[i + 1]! * fit.sy + fit.ride, fit.z(a.positions[i + 2]!))
  }
  const roof: BodyChannel = paint.twoTone === 'roof' || paint.twoTone === 'upper' ? 'paint2' : 'paint'
  const lower: BodyChannel = paint.twoTone === 'lower' ? 'paint2' : 'paint'
  const names = a.tagNames.map((t) => {
    const [part, channel] = t.split('|') as [string, string]
    const mapped = channel === 'roof' ? roof : channel === 'bumper' ? (bumperChannel === 'paint' ? lower : bumperChannel) : channel
    return `${part}|${mapped}`
  })
  const creases = new Map<number, number>()
  const mesh: PolyMesh = {
    positions,
    faces: a.faces.map((f) => [...f]),
    groups: a.faceTags.map((t) => names[t]!),
    creases,
  }
  for (const [p, q, s] of a.creases) creases.set(edgeKey(p, q), s)
  const levels = lod === 0 ? 2 : lod === 1 ? 1 : 0
  const skin = subdivideTimes(mesh, levels)
  if (paint.livery !== 'none') paintLivery(skin, fit, paint.livery)
  emitSubdivided(skin, sinks, lod)
  if (a.fascia) emitFascia(skin, a.fascia, sinks, lod, (x, y) => [x * fit.sx, y * fit.sy + fit.ride])
}

/**
 * Livery on an authored skin, with the lofted body's layout: twin stripes run
 * along the top either side of the centre line; a side stripe sits just under
 * the shoulder; a rally band covers the flank between the bumpers, with the
 * twin stripes on top. Painted faces that straddle a stripe's edge are cut
 * along it first (the cut point on an edge is shared by both faces, so no
 * cracks), then each piece moves to the stripe channel by where it sits.
 * Panel parts are kept, so stripes open with the doors.
 */
function paintLivery(m: PolyMesh, fit: FittedCage, livery: PaintSpec['livery']): void {
  const P = m.positions
  let front = -Infinity, rear = Infinity
  for (let i = 2; i < P.length; i += 3) { front = Math.max(front, P[i]!); rear = Math.min(rear, P[i]!) }
  const twin = livery === 'stripes' || livery === 'rally'
  const STRIPE = 0.13, GAP = 0.13 * 0.25
  const band: readonly [number, number] | null = livery === 'side-stripe' ? [0.66, 0.74] : livery === 'rally' ? [0.28, 0.62] : null
  const rallyEnds: readonly [number, number] = [rear + 0.5, front - 0.55]

  // Per-vertex fields the stripe edges are drawn in.
  const fieldX = (q: number): number => P[q * 3]!
  const fieldZ = (q: number): number => P[q * 3 + 2]!
  const fieldV = (q: number): number => {
    const z = P[q * 3 + 2]!, sill = fit.sill(z)
    return (P[q * 3 + 1]! - sill) / Math.max(1e-6, fit.belt(z) - sill)
  }
  const cache = new Map<string, number>()
  const cut = (a: number, b: number, field: (q: number) => number, name: string, t: number): number => {
    const key = `${Math.min(a, b)}:${Math.max(a, b)}:${name}:${t}`
    const hit = cache.get(key)
    if (hit !== undefined) return hit
    const fa = field(a), fb = field(b)
    const u = (t - fa) / (fb - fa)
    const q = P.length / 3
    for (let k = 0; k < 3; k += 1) P.push(P[a * 3 + k]! + (P[b * 3 + k]! - P[a * 3 + k]!) * u)
    cache.set(key, q)
    return q
  }
  /** Splits a polygon where `field` crosses `t`: the pieces below and above. */
  const split = (poly: number[], field: (q: number) => number, name: string, t: number): number[][] => {
    const below: number[] = [], above: number[] = []
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!
      const fa = field(a), fb = field(b)
      ;(fa < t ? below : above).push(a)
      if ((fa < t) !== (fb < t)) {
        const q = cut(a, b, field, name, t)
        below.push(q)
        above.push(q)
      }
    }
    return [below, above].filter((p) => p.length >= 3)
  }
  const normalOf = (poly: readonly number[]): [number, number, number] => {
    let nx = 0, ny = 0, nz = 0
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!
      const ay = P[a * 3 + 1]!, az = P[a * 3 + 2]!, ax = P[a * 3]!
      const by = P[b * 3 + 1]!, bz = P[b * 3 + 2]!, bx = P[b * 3]!
      nx += (ay - by) * (az + bz); ny += (az - bz) * (ax + bx); nz += (ax - bx) * (ay + by)
    }
    const l = Math.hypot(nx, ny, nz) || 1
    return [nx / l, ny / l, nz / l]
  }
  const centre = (poly: readonly number[]): [number, number, number] => {
    let x = 0, y = 0, z = 0
    for (const q of poly) { x += P[q * 3]!; y += P[q * 3 + 1]!; z += P[q * 3 + 2]! }
    return [x / poly.length, y / poly.length, z / poly.length]
  }

  const faces: number[][] = []
  const groups: string[] = []
  m.faces.forEach((face, f) => {
    const group = m.groups[f]!
    const bar = group.indexOf('|')
    const channel = group.slice(bar + 1)
    if (channel !== 'paint' && channel !== 'paint2') { faces.push(face); groups.push(group); return }
    const [, up, ] = normalOf(face)
    const out = Math.abs(normalOf(face)[0])
    let pieces = [face]
    const cutAll = (field: (q: number) => number, name: string, ts: readonly number[]): void => {
      for (const t of ts) pieces = pieces.flatMap((p) => split(p, field, name, t))
    }
    if (twin && up > 0.45) cutAll(fieldX, 'x', [-STRIPE, -GAP, GAP, STRIPE])
    if (band && out > 0.45) {
      cutAll(fieldV, 'v', band)
      if (livery === 'rally') cutAll(fieldZ, 'z', rallyEnds)
    }
    for (const piece of pieces) {
      const [cx, cy, cz] = centre(piece)
      let stripe = false
      if (twin && up > 0.45) stripe = Math.abs(cx) < STRIPE && Math.abs(cx) > GAP
      if (!stripe && band && out > 0.45) {
        const sill = fit.sill(cz)
        const v = (cy - sill) / Math.max(1e-6, fit.belt(cz) - sill)
        stripe = v > band[0] && v < band[1] && (livery !== 'rally' || (cz > rallyEnds[0] && cz < rallyEnds[1]))
      }
      faces.push(piece)
      groups.push(stripe ? `${group.slice(0, bar)}|stripe` : group)
    }
  })
  m.faces.length = 0
  m.faces.push(...faces)
  m.groups.length = 0
  m.groups.push(...groups)
}
