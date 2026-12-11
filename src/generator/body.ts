import { buildCageSkin } from './cage.ts'
import { cageFor, emitCageAsset, fitCage } from './cageAsset.ts'
import { clamp, lerp, monotoneCurve, smoothstep, type Curve } from './curve.ts'
import {
  add,
  scale,
  cross,
  dot,
  emitBeam,
  emitCap,
  emitGrid,
  emitTube,
  roundedRect,
  type Grid,
  type RGB,
  type SinkSet,
  sub,
  type Vec2,
  type Vec3,
  WHITE,
} from './mesh.ts'
import type { BodySpec, LodLevel, PaintSpec } from './spec.ts'

/**
 * The lofted body.
 *
 * A car body here is a stack of cross-sections ("stations") along the length,
 * each one a loop of points, joined into a surface. Every station is computed
 * from four profile curves — sill, belt, top line and plan width — so the body
 * is defined by maybe twenty numbers and any station can be evaluated on its
 * own. That is what makes LODs free: the same curves sampled at a third of the
 * stations are the same car.
 *
 * The loop is split into BANDS (underbody, lower side, shoulder shelf,
 * greenhouse, top) and the length into SEGMENTS at the windshield base and the
 * rear-window base. Each band × segment is its own grid, so the creases where
 * a real car has a crease — the shoulder line, the rocker, the cowl — come out
 * sharp while every panel between them is smooth.
 *
 * Nothing is cut out with booleans. Wheel arches are the sill curve climbing
 * over the wheel, panel gaps are three stations close together with the middle
 * one pushed in, windows and lamps are the SAME surface assigned to a
 * different material. No CSG means no slivers and no T-junctions, and the
 * glass sits exactly flush because it is the body.
 */

export interface Axle {
  /** Longitudinal position (m, +z forward). */
  readonly s: number
  /** Wheel centre height (m). */
  readonly y: number
  /** Arch radius (m). */
  readonly archRadius: number
  /** Arch centre height — moves with the body, not the wheel. */
  readonly archY: number
}

export interface BodyFrame {
  readonly length: number
  readonly width: number
  readonly frontS: number
  readonly rearS: number
  readonly cowlS: number
  readonly deckS: number
  readonly roofFrontS: number
  readonly roofRearS: number
  /** Station → body top line at the side edge of the top band. */
  readonly top: (s: number) => number
  readonly belt: (s: number) => number
  readonly sill: (s: number) => number
  readonly halfWidth: (s: number) => number
  /** Half width of the top band (roof / bonnet) at a station. */
  readonly topHalfWidth: (s: number) => number
  /** Height of the outer skin at station s, lateral offset x, on the top. */
  readonly surfaceY: (s: number, x: number) => number
  readonly roofHeight: number
  readonly axles: readonly Axle[]
  /** Greenhouse fraction at a station: 0 on bonnet/boot, 1 under the roof. */
  readonly cabin: (s: number) => number
  readonly openables: readonly Openable[]
  /** Door edges, front to back (m). */
  readonly doorEdges: readonly number[]
  readonly hood: { readonly rearS: number; readonly frontS: number } | null
  /** The boot opening: a lid behind the rear window, or a tailgate that carries it. */
  readonly trunk: { readonly rearS: number; readonly frontS: number; readonly kind: 'lid' | 'tailgate' } | null
}

export interface BodyDetail {
  readonly stations: number
  readonly archSamples: number
  readonly endSamples: number
  readonly under: number
  readonly side: number
  readonly shelf: number
  readonly glass: number
  readonly top: number
  readonly gaps: boolean
}

export const BODY_DETAIL: Readonly<Record<LodLevel, BodyDetail>> = {
  0: { stations: 100, archSamples: 18, endSamples: 11, under: 3, side: 15, shelf: 2, glass: 7, top: 16, gaps: true },
  1: { stations: 40, archSamples: 9, endSamples: 5, under: 2, side: 7, shelf: 1, glass: 3, top: 8, gaps: true },
  2: { stations: 12, archSamples: 4, endSamples: 2, under: 1, side: 3, shelf: 1, glass: 1, top: 4, gaps: false },
}

/** Material channels the body writes into. The vehicle turns each into one mesh. */
export type BodyChannel =
  | 'interior'
  | 'lens'
  | 'plate'
  | 'paint'
  | 'paint2'
  | 'stripe'
  | 'trim'
  | 'chrome'
  | 'glass'
  | 'lightHead'
  | 'lightTail'
  | 'underbody'

/** Separately rigged pieces of the body. */
export type BodyPart = 'body' | 'doorFL' | 'doorFR' | 'doorRL' | 'doorRR' | 'hood' | 'trunk'

export interface Openable {
  readonly part: Exclude<BodyPart, 'body'>
  /** Hinge position in vehicle space. */
  readonly pivot: Vec3
  /** Hinge axis: 'y' for doors, 'x' for lids. */
  readonly axis: 'x' | 'y'
  /** Rotation about the axis at fully open (radians, signed). */
  readonly openAngle: number
}

type Band = 'under' | 'side' | 'shelf' | 'glass' | 'top'
const BANDS: readonly Band[] = ['under', 'side', 'shelf', 'glass', 'top']

interface Station {
  readonly s: number
  /** Door/bonnet gap depth multiplier at this station (0 = none). */
  readonly gap: number
  readonly gapKind: 'door' | 'lid' | null
}

interface Section {
  /** Half profile, x ≥ 0, split into bands. Consecutive bands share an endpoint. */
  readonly bands: Record<Band, Vec2[]>
  /** Per-point colour multiplier for the side band (door gaps). */
  readonly sideShade: number[]
  readonly topShade: number[]
  readonly shelfShade: number[]
  readonly cabin: number
}

/** Fraction positions of the extra top-band columns that let a pickup bed drop. */
const RAIL = [0.06, 0.08] as const

export interface BodyInput {
  readonly body: BodySpec
  readonly paint: PaintSpec
  readonly axles: readonly { readonly s: number; readonly radius: number }[]
  readonly ride: number
  readonly lod: LodLevel
  /** Extra arch flare from mods (m). */
  readonly flare: number
  /** 'cage' builds the skin as a subdivision surface; 'loft' is the older lofted bands. */
  readonly skin?: 'loft' | 'cage'
  /** Body style: picks an authored cage when one exists. */
  readonly style?: string
}

export function buildBody(input: BodyInput, sinks: SinkSet): BodyFrame {
  const { body, paint, ride, lod } = input
  const detail = BODY_DETAIL[lod]
  const L = body.length
  const halfW = body.width / 2
  const frontS = L / 2
  const rearS = -L / 2
  const sOf = (t: number): number => rearS + t * L
  const tOf = (s: number): number => (s - rearS) / L
  // An authored cage, when the style has one, supplies the profile below.
  const A = input.skin === 'cage' && input.style ? (() => {
    const asset = cageFor(input.style)
    return asset ? fitCage(asset, body, input.axles, ride) : null
  })() : null

  // --- stations along the length, kept in a strictly increasing order
  const deck = clamp(body.deck, 0.005, 0.9)
  const roofRear = clamp(body.roofRear, deck + 0.01, 0.95)
  const roofFront = clamp(body.roofFront, roofRear + 0.02, 0.97)
  const cowl = clamp(body.cowl, roofFront + 0.01, 0.985)
  const cowlS = A ? A.cowlS : sOf(cowl)
  const deckS = A ? A.deckS : sOf(deck)
  const roofFrontS = A ? A.roofFrontS : sOf(roofFront)
  const roofRearS = A ? A.roofRearS : sOf(roofRear)

  // --- profile curves, in metres above the ground, before ride height
  const nr = Math.min(body.noseRound, L * 0.12)
  const tr = Math.min(body.tailRound, L * 0.12)
  const frontCurve = monotoneCurve([
    { t: cowl, y: body.hoodHeight },
    { t: lerp(cowl, 1, 0.55), y: lerp(body.hoodHeight, body.noseHeight, 0.42) },
    { t: 1 - nr / L, y: body.noseHeight },
    { t: 1, y: body.noseHeight - nr * 0.5 },
  ])
  const roofMid = (roofFront + roofRear) / 2
  const cabinCurve = monotoneCurve([
    { t: deck, y: body.deckHeight },
    { t: roofRear, y: body.roofHeight - body.roofCrown * 0.2 },
    { t: roofMid, y: body.roofHeight },
    { t: roofFront, y: body.roofHeight - body.roofCrown * 0.15 },
    { t: cowl, y: body.hoodHeight },
  ])
  const rearCurve = monotoneCurve([
    { t: 0, y: body.tailHeight - tr * 0.5 },
    { t: Math.min(tr / L, deck * 0.6), y: body.tailHeight },
    { t: deck, y: body.deckHeight },
  ])
  const topRaw: Curve = (t) => (t >= cowl ? frontCurve(t) : t >= deck ? cabinCurve(t) : rearCurve(t))
  const beltRaw: Curve = (t) => {
    if (t >= cowl || t <= deck) return topRaw(t)
    const u = (t - deck) / (cowl - deck)
    // The belt rises toward the rear, but only so far: on a van or a wagon the
    // tail is roof-high and a belt aimed at it would turn the side glass into
    // one long wedge.
    const rearBelt = Math.min(body.deckHeight, body.hoodHeight + 0.16)
    return Math.min(topRaw(t), lerp(rearBelt, body.hoodHeight, u) + Math.sin(u * Math.PI) * 0.01)
  }

  const arches = input.axles
    .map((axle): Axle => {
      const archRadius = axle.radius + body.archGap
      return { s: axle.s, y: axle.radius, archRadius, archY: axle.radius + ride }
    })
    .filter((axle) => axle.s - axle.archRadius > rearS + 0.02 && axle.s + axle.archRadius < frontS - 0.02)

  const endLift = Math.min(0.1, Math.max(0, (body.noseHeight - body.sill) * 0.22))
  const sillBase0 = (s: number): number => {
    const t = tOf(s)
    const front = arches.length ? Math.max(...arches.map((a) => a.s)) : frontS * 0.6
    const rear = arches.length ? Math.min(...arches.map((a) => a.s)) : rearS * 0.6
    const liftF = smoothstep(front + (arches[0]?.archRadius ?? 0.3), frontS, s)
    const liftR = smoothstep(rear - (arches[0]?.archRadius ?? 0.3), rearS, s)
    void t
    return body.sill + ride + endLift * Math.max(liftF, liftR * 0.8)
  }
  const ARCH_EDGE = 0.014
  const sillBase = A ? A.sillBase : sillBase0
  const sill0 = (s: number): number => {
    let y = sillBase(s)
    for (const arch of arches) {
      const d = Math.abs(s - arch.s)
      if (d <= arch.archRadius) {
        y = Math.max(y, arch.archY + Math.sqrt(arch.archRadius * arch.archRadius - d * d))
      } else if (d < arch.archRadius + ARCH_EDGE) {
        // The vertical lip of the arch opening, one station wide.
        const k = (d - arch.archRadius) / ARCH_EDGE
        y = Math.max(y, lerp(arch.archY, sillBase(s), k))
      }
    }
    return y
  }
  const sill = A ? A.sill : sill0
  const top = A ? A.top : (s: number): number => topRaw(tOf(s)) + ride
  const belt = A ? A.belt : (s: number): number => beltRaw(tOf(s)) + ride

  const halfWidth0 = (s: number): number => {
    const t = tOf(s)
    let w = halfW * (1 - body.noseTaper * smoothstep(0.55, 1, t) - body.tailTaper * smoothstep(0.45, 0, t))
    const eF = frontS - s
    const eR = s - rearS
    if (eF < nr) w -= nr - Math.sqrt(Math.max(0, nr * nr - (nr - eF) * (nr - eF)))
    if (eR < tr) w -= tr - Math.sqrt(Math.max(0, tr * tr - (tr - eR) * (tr - eR)))
    return Math.max(halfW * 0.25, w)
  }

  // Flare: the side swells outward around each arch, most at arch height.
  const flareAmount = body.flare + input.flare
  const halfWidth = A ? A.halfWidth : halfWidth0
  const flareAt0 = (s: number): number => {
    let f = 0
    for (const arch of arches) {
      const d = Math.abs(s - arch.s) / (arch.archRadius * 1.35)
      if (d < 1) f = Math.max(f, Math.cos(d * Math.PI / 2) ** 2)
    }
    return f * flareAmount
  }

  // The authored half width already includes its flare.
  const flareAt = A ? (): number => 0 : flareAt0
  const cabin = A ? A.cabin : (s: number): number => clamp((top(s) - belt(s)) / 0.16, 0, 1)
  const topHalfWidth0 = (s: number): number => {
    const wb = halfWidth(s) * body.greenhouseWidth
    return lerp(wb, wb * (1 - body.tumblehome), cabin(s))
  }
  const topHalfWidth = A ? A.topHalfWidth : topHalfWidth0


  // --- door and lid gaps
  const frontArch = arches.length ? arches.reduce((a, b) => (a.s > b.s ? a : b)) : undefined
  const rearArch = arches.length > 1 ? arches.reduce((a, b) => (a.s < b.s ? a : b)) : undefined
  //
  // These lines are computed at EVERY level of detail, even where no groove is
  // drawn: they are also where the doors, bonnet and boot lid are cut off the
  // body, and a door that exists on LOD0 and not on LOD2 would make the rig
  // disagree with itself.
  const bed = body.bed
  const bedStart = bed ? sOf(bed.start) : 0
  const bedEnd = bed ? sOf(bed.end) : 0
  const gapLines: { s: number; kind: 'door' | 'lid' }[] = []
  const doorEdges: number[] = []
  {
    // A cab-over sits its door ON TOP of the front wheel; everything else puts
    // the door between the arches.
    const overArch = frontArch !== undefined
      && belt(frontArch.s) - (frontArch.archY + frontArch.archRadius) > 0.45
    const doorFront = overArch ? cowlS - 0.04
      : Math.min(cowlS - 0.04, (frontArch ? frontArch.s - frontArch.archRadius : cowlS) - 0.06)
    let doorLimit = Math.max(rearArch ? rearArch.s + rearArch.archRadius + 0.05 : rearS + 0.2, deckS + 0.08)
    if (bed) doorLimit = Math.max(doorLimit, bedStart + 0.1)
    if (body.doors >= 1 && doorFront - doorLimit > 0.6) {
      doorEdges.push(doorFront)
      if (body.doors === 1) {
        doorEdges.push(Math.max(doorLimit, doorFront - clamp((doorFront - doorLimit) * 0.8, 0.8, 1.3)))
      } else {
        const b = doorFront - clamp((doorFront - doorLimit) * 0.52, 0.7, 1.1)
        doorEdges.push(b, Math.max(doorLimit, b - 0.85))
      }
    }
    for (const s of doorEdges) gapLines.push({ s, kind: 'door' })
  }
  // Bonnet: between a gap just ahead of the windshield and one behind the nose.
  const hoodRearS = A?.hood ? A.hood.rearS : cowlS + 0.05
  const hoodFrontS = A?.hood ? A.hood.frontS : frontS - Math.max(0.1, nr * 0.75)
  const hasHood = A ? A.hood !== null : hoodFrontS - hoodRearS > 0.3
  if (hasHood) gapLines.push({ s: hoodRearS, kind: 'lid' }, { s: hoodFrontS, kind: 'lid' })
  // Boot: a lid on a three-box car, a top-hinged tailgate on everything else
  // that has a cabin and no bed.
  const trunkKind: 'lid' | 'tailgate' | null = A ? A.trunk?.kind ?? null : bed ? null
    : deck >= 0.1 ? 'lid'
      : body.roofHeight - body.hoodHeight > 0.2 ? 'tailgate' : null
  const trunkRearS = A?.trunk ? A.trunk.rearS : rearS + Math.max(0.08, tr * 0.7)
  const trunkFrontS = A?.trunk ? A.trunk.frontS : trunkKind === 'lid' ? deckS - 0.05 : roofRearS - 0.02
  // A tailgate is mostly the rear face, so on a square-backed car (wagon, van)
  // its run along the roof can be only a few centimetres.
  const hasTrunk = trunkKind === 'lid' ? trunkFrontS - trunkRearS > 0.2 : trunkKind === 'tailgate' && trunkFrontS - rearS > 0.04
  if (hasTrunk) {
    gapLines.push({ s: trunkFrontS, kind: 'lid' })
    if (trunkKind === 'lid') gapLines.push({ s: trunkRearS, kind: 'lid' })
  }
  if (A) doorEdges.splice(0, doorEdges.length, ...A.doorEdges)
  const bPillarS = doorEdges[1]
  const BED_WALL = 0.05
  const bedDent = (s: number): number => {
    if (!bed) return 0
    if (s <= bedStart + BED_WALL * 0.5 || s >= bedEnd - BED_WALL * 0.5) return 0
    return 1
  }

  // --- station list
  const must: Station[] = []
  const pushMust = (s: number, gap = 0, gapKind: 'door' | 'lid' | null = null): void => {
    if (s > rearS + 1e-4 && s < frontS - 1e-4) must.push({ s, gap, gapKind })
  }
  for (const arch of arches) {
    for (let k = 0; k <= detail.archSamples; k += 1) {
      pushMust(arch.s - arch.archRadius * Math.cos((k / detail.archSamples) * Math.PI))
    }
    pushMust(arch.s - arch.archRadius - ARCH_EDGE)
    pushMust(arch.s + arch.archRadius + ARCH_EDGE)
  }
  for (let k = 1; k <= detail.endSamples; k += 1) {
    const f = 1 - Math.cos((k / (detail.endSamples + 1)) * Math.PI / 2)
    pushMust(frontS - f * nr * 1.4)
    pushMust(rearS + f * tr * 1.4)
  }
  pushMust(cowlS)
  pushMust(deckS)
  pushMust(roofFrontS)
  pushMust(roofRearS)
  if (bed) {
    for (const s of [bedStart, bedStart + BED_WALL * 0.5 + 0.002, bedEnd - BED_WALL * 0.5 - 0.002, bedEnd]) pushMust(s)
  }
  const GAP_W = 0.005
  for (const g of gapLines) {
    if (detail.gaps) {
      pushMust(g.s - GAP_W)
      pushMust(g.s, 1, g.kind)
      pushMust(g.s + GAP_W)
    } else {
      pushMust(g.s)
    }
  }
  const ds = L / detail.stations
  const base: Station[] = []
  for (let k = 0; k <= detail.stations; k += 1) base.push({ s: rearS + k * ds, gap: 0, gapKind: null })
  const filtered = base.filter((b) =>
    b.s <= rearS + 1e-9 || b.s >= frontS - 1e-9 || must.every((m) => Math.abs(m.s - b.s) > ds * 0.35))
  const stations = [...filtered, ...must].sort((a, b) => a.s - b.s)
  const unique: Station[] = []
  for (const st of stations) {
    const last = unique[unique.length - 1]
    if (last && st.s - last.s < 1e-4) {
      if (st.gap > last.gap) unique[unique.length - 1] = st
      continue
    }
    unique.push(st)
  }

  // Top-band column positions, as fractions from the side edge to the centre.
  const fractions: number[] = []
  for (let k = 0; k <= detail.top; k += 1) fractions.push(k / detail.top)
  for (const r of RAIL) if (!fractions.some((f) => Math.abs(f - r) < 1e-6)) fractions.push(r)
  fractions.sort((a, b) => a - b)
  const railIndex = fractions.findIndex((f) => Math.abs(f - RAIL[1]) < 1e-9)

  // --- the section at a station
  const GAP_DEPTH = 0.006
  const GAP_SHADE = 0.22
  // The character line: a crease along the flank, above which the side leans
  // in. It is a real kink in the surface and a split in the normals, which is
  // what lets a highlight run the length of the car and break at it.
  const CHAR_V = 0.58
  // Lamp zones on the side band (station range and height fraction).
  const headStart = frontS - (0.2 + nr * 0.35)
  const tailEnd = rearS + (0.14 + tr * 0.3)
  const HEAD_V = [0.62, 0.93] as const
  const TAIL_V = [0.58, 0.9] as const
  const LAMP_RECESS = 0.014
  const lampRecess = (s: number, v: number): number => {
    let d = 0
    if (s > headStart) {
      const fv = clamp((v - HEAD_V[0]) / (HEAD_V[1] - HEAD_V[0]), 0, 1)
      d = Math.sqrt(Math.sin(fv * Math.PI)) * clamp((s - headStart) / 0.07, 0, 1)
    } else if (s < tailEnd) {
      const fv = clamp((v - TAIL_V[0]) / (TAIL_V[1] - TAIL_V[0]), 0, 1)
      d = Math.sqrt(Math.sin(fv * Math.PI)) * clamp((tailEnd - s) / 0.06, 0, 1)
    }
    return d * LAMP_RECESS
  }
  const sideVs: number[] = []
  for (let k = 0; k <= detail.side; k += 1) sideVs.push(k / detail.side)
  if (detail.side >= 6 && !sideVs.some((v) => Math.abs(v - CHAR_V) < 1e-6)) sideVs.push(CHAR_V)
  sideVs.sort((a, b) => a - b)
  /** Index of the character-line row in the side band (the band starts with the sill chamfer). */
  const charRow = detail.side >= 6 ? sideVs.indexOf(CHAR_V) + 1 : -1

  const sectionAt = (st: Station, recess = true): Section => {
    const s = st.s
    const y0 = sill(s)
    const yb = Math.max(belt(s), y0 + 0.02)
    const gh = cabin(s)
    const w = halfWidth(s)
    const wb = w * body.greenhouseWidth
    const wt = topHalfWidth(s)
    const yShelf = yb + 0.012 * gh
    const yt = Math.max(top(s), yShelf)
    const crown = lerp(body.hoodCrown, body.roofCrown, gh)
    const flare = flareAt(s)
    const c1 = Math.min(0.05, (yb - y0) * 0.18)

    const bulge = 0.012 + 0.05 * (1 - body.sideBulge)
    const xSide = (v: number): number => {
      const e = 2 * v - 1
      const round = w * bulge * e * e
      // Flare is strongest a third of the way up the side, where arches bulge.
      const f = flare * Math.max(0, Math.sin(Math.min(1, v * 1.4) * Math.PI)) * (v < 0.72 ? 1 : 1 - (v - 0.72) / 0.28)
      return w - round + f
    }

    const doorGap = st.gapKind === 'door' ? st.gap : 0
    const lidGap = st.gapKind === 'lid' ? st.gap : 0

    const under: Vec2[] = []
    const x0 = xSide(0) - c1
    for (let k = 0; k <= detail.under; k += 1) under.push([(k / detail.under) * x0, y0])

    const side: Vec2[] = [[x0, y0]]
    const sideShade: number[] = [1]
    const lean = charRow > 0 ? 0.035 * (1 - body.sideBulge * 0.5) : 0
    for (const v of sideVs) {
      const groove = doorGap * Math.sin(v * Math.PI)
      const upper = v > CHAR_V ? (v - CHAR_V) * lean * (yb - y0) : 0
      const lamp = recess ? lampRecess(s, v) : 0
      side.push([xSide(v) - GAP_DEPTH * groove - upper - lamp, y0 + c1 + (yb - y0 - c1) * v])
      sideShade.push(doorGap > 0 && v > 0 && v < 1 ? GAP_SHADE : 1)
    }

    const shelf: Vec2[] = []
    const shelfShade: number[] = []
    const shelfStart = side[side.length - 1]!
    for (let k = 0; k <= detail.shelf; k += 1) {
      const v = k / detail.shelf
      const groove = lidGap * Math.sin(v * Math.PI)
      shelf.push([lerp(shelfStart[0], wb, v), lerp(shelfStart[1], yShelf, v) - GAP_DEPTH * groove])
      shelfShade.push(lidGap > 0 && v > 0 && v < 1 ? GAP_SHADE : 1)
    }

    const glass: Vec2[] = []
    for (let k = 0; k <= detail.glass; k += 1) {
      const v = k / detail.glass
      glass.push([lerp(wb, wt, v) + 0.012 * gh * Math.sin(v * Math.PI), lerp(yShelf, yt, v)])
    }

    const dent = bedDent(s)
    const floorY = bed ? yt - bed.depth : yt
    const topPts: Vec2[] = []
    const topShade: number[] = []
    fractions.forEach((f, idx) => {
      const x = wt * (1 - f)
      let y = yt + crown * (1 - (x / Math.max(wt, 1e-6)) ** 2)
      if (dent > 0 && f >= RAIL[1] - 1e-9) y = lerp(y, floorY, dent)
      const inner = idx > 0 && idx < fractions.length - 1
      const groove = inner ? lidGap * Math.sin(f * Math.PI) : 0
      topPts.push([x, y - GAP_DEPTH * groove])
      topShade.push(lidGap > 0 && inner ? GAP_SHADE : 1)
    })

    return { bands: { under, side, shelf, glass, top: topPts }, sideShade, topShade, shelfShade, cabin: gh }
  }

  const sections = unique.map((st) => sectionAt(st))
  // The same surface without the lamp recesses: where the lenses go.
  const flatSections = unique.map((st) => sectionAt(st, false))
  const sideV = (k: number): number => (k <= 0 ? 0 : sideVs[k - 1] ?? 1)

  // --- classification
  const L2 = { front: Math.min(0.42, nr + 0.22), rear: Math.min(0.38, tr + 0.2) }
  const bumperChannel: BodyChannel = body.bumpers === 'black' ? 'trim' : body.bumpers === 'chrome' ? 'chrome' : 'paint'
  const sideWindowRear = A ? A.sideWindowRear : lerp(deckS, roofRearS, 0.45)
  const sideWindowFront = A ? A.sideWindowFront : lerp(roofFrontS, cowlS, 0.45)
  const stripeHalf = 0.13

  const paintOr2 = (region: 'roof' | 'lower' | 'upper'): BodyChannel =>
    paint.twoTone === region || (paint.twoTone === 'upper' && region === 'roof') ? 'paint2' : 'paint'

  const classify = (band: Band, s: number, v: number, j: number, cols: number, x: number, gh: number): BodyChannel => {
    switch (band) {
      case 'under':
        return 'underbody'
      case 'side': {
        const nearFront = s > frontS - L2.front
        const nearRear = s < rearS + L2.rear
        if ((nearFront || nearRear) && v < 0.36) return bumperChannel === 'paint' ? paintOr2('lower') : bumperChannel
        if (s > headStart && v > HEAD_V[0] && v < HEAD_V[1]) return 'lightHead'
        if (s < tailEnd && v > TAIL_V[0] && v < TAIL_V[1]) return 'lightTail'
        if (paint.livery === 'side-stripe' && v > 0.66 && v < 0.74) return 'stripe'
        if (paint.livery === 'rally' && v > 0.28 && v < 0.62 && s < frontS - L2.front - 0.1 && s > rearS + L2.rear + 0.1) {
          return 'stripe'
        }
        if (v < 0.4 && paint.twoTone === 'lower') return 'paint2'
        return paint.twoTone === 'upper' && v > 0.7 ? 'paint2' : 'paint'
      }
      case 'shelf':
        return paint.twoTone === 'upper' ? 'paint2' : 'paint'
      case 'glass': {
        if (gh < 0.05) return paint.twoTone === 'upper' ? 'paint2' : 'paint'
        const inWindow = s > sideWindowRear && s < sideWindowFront
        const onPillar = bPillarS !== undefined && Math.abs(s - bPillarS) < 0.05
        // Rubber at the bottom row and a painted frame at the top, when there
        // are rows enough to spare; at low detail the whole band is glass.
        const framed = cols >= 4
        if (framed && j === 0 && inWindow) return 'trim'
        if (inWindow && !onPillar && (!framed || j < cols - 1)) return 'glass'
        if (onPillar && inWindow) return 'trim'
        return paintOr2('roof')
      }
      case 'top': {
        const inBed = bed !== null && s > bedStart + 0.02 && s < bedEnd - 0.02 && j >= railIndex - 1
        if (inBed) return 'trim'
        const windshield = s > roofFrontS + 0.015 && s < cowlS - 0.008 && gh > 0.2
        const rearWindow = s > deckS + 0.01 && s < roofRearS - 0.015 && gh > 0.2
        if ((windshield || rearWindow) && j >= railIndex) return 'glass'
        if ((paint.livery === 'stripes' || paint.livery === 'rally') && x < stripeHalf && x > stripeHalf * 0.25) {
          return 'stripe'
        }
        if (s < cowlS && s > deckS && gh > 0.2) return paintOr2('roof')
        return paint.twoTone === 'upper' ? 'paint2' : 'paint'
      }
    }
  }

  // --- which rigged part a cell belongs to
  const doorOf = (s: number): 'F' | 'R' | null => {
    if (doorEdges.length < 2) return null
    if (s < doorEdges[0]! && s > doorEdges[1]!) return 'F'
    if (doorEdges.length > 2 && s < doorEdges[1]! && s > doorEdges[2]!) return 'R'
    return null
  }
  const partOf = (band: Band, s: number, side: 1 | -1): BodyPart => {
    if (band === 'side' || band === 'shelf' || band === 'glass') {
      const door = doorOf(s)
      if (door) return `door${door}${side > 0 ? 'L' : 'R'}` as BodyPart
    }
    if (band === 'top') {
      if (hasHood && s > hoodRearS && s < hoodFrontS) return 'hood'
      if (hasTrunk && s < trunkFrontS && (trunkKind !== 'lid' || s > trunkRearS)) return 'trunk'
    }
    return 'body'
  }
  const key = (part: BodyPart, channel: BodyChannel): string => `${part}|${channel}`

  if (input.skin !== 'cage') {
  // --- emission
  const segmentsAt: number[] = [0]
  unique.forEach((st, i) => {
    if (i > 0 && i < unique.length - 1 && (Math.abs(st.s - cowlS) < 1e-4 || Math.abs(st.s - deckS) < 1e-4)) {
      segmentsAt.push(i)
    }
  })
  segmentsAt.push(unique.length - 1)

  const to3 = (p: Vec2, s: number, side: 1 | -1): Vec3 => [p[0] * side, p[1], s]
  const expectedFor = (band: Band, side: 1 | -1): Vec3 => {
    switch (band) {
      case 'under': return [0, -1, 0]
      case 'side': return [side, 0, 0]
      case 'shelf': return [side * 0.3, 1, 0]
      case 'glass': return [side, 0.5, 0]
      case 'top': return [0, 1, 0]
    }
  }

  for (let g = 0; g < segmentsAt.length - 1; g += 1) {
    const i0 = segmentsAt[g]!
    const i1 = segmentsAt[g + 1]!
    for (const band of BANDS) {
      for (const side of [1, -1] as const) {
        const rows: Vec3[][] = []
        for (let i = i0; i <= i1; i += 1) {
          rows.push(sections[i]!.bands[band].map((p) => to3(p, unique[i]!.s, side)))
        }
        const grid: Grid = { rows }
        const cols = rows[0]!.length - 1
        // Orientation from the geometry rather than by hand: sum the cell
        // normals and compare with the direction the band faces.
        let sum: Vec3 = [0, 0, 0]
        for (let i = 0; i < rows.length - 1; i += 1) {
          for (let j = 0; j < cols; j += 1) {
            const a = rows[i]![j]!, b = rows[i]![j + 1]!, c = rows[i + 1]![j + 1]!
            sum = add(sum, cross(sub(b, a), sub(c, a)))
          }
        }
        const flip = dot(sum, expectedFor(band, side)) < 0
        const shadeFor = (i: number, j: number): RGB => {
          const sec = sections[i0 + i]!
          const k = band === 'side' ? sec.sideShade[j] : band === 'top' ? sec.topShade[j] : band === 'shelf' ? sec.shelfShade[j] : 1
          const v = k ?? 1
          return v === 1 ? WHITE : [v, v, v]
        }
        const cellV = (j: number): number => (band === 'side' ? (sideV(j) + sideV(j + 1)) / 2 : (j + 0.5) / cols)
        const channelAt = (i: number, j: number): { part: BodyPart; channel: BodyChannel } => {
          const mid = (unique[i0 + i]!.s + unique[i0 + i + 1]!.s) / 2
          const pa = rows[i]![j]!
          const pc = rows[i + 1]![j + 1]!
          const x = Math.abs((pa[0] + pc[0]) / 2)
          const gh = (sections[i0 + i]!.cabin + sections[i0 + i + 1]!.cabin) / 2
          return { part: partOf(band, mid, side), channel: classify(band, mid, cellV(j), j, cols, x, gh) }
        }
        // The side band is emitted as two grids split at the character line,
        // so the crease keeps a hard edge.
        const ranges: [number, number][] = band === 'side' && charRow > 0 && charRow < cols ? [[0, charRow], [charRow, cols]] : [[0, cols]]
        for (const [c0, c1] of ranges) {
          emitGrid({ rows: rows.map((row) => row.slice(c0, c1 + 1)) }, {
            flip,
            colorAt: (i, j) => shadeFor(i, j + c0),
            uvAt: (i, j) => [tOf(unique[i0 + i]!.s), (BANDS.indexOf(band) + (j + c0) / Math.max(1, cols)) / BANDS.length],
            sinkFor: (i, j) => {
              const { part, channel } = channelAt(i, j + c0)
              return sinks.get(key(part, channel))
            },
          })
        }
        // Clear lenses over the recessed lamps, on the unrecessed surface.
        if (band === 'side') {
          const lensRows: Vec3[][] = []
          for (let i = i0; i <= i1; i += 1) lensRows.push(flatSections[i]!.bands.side.map((p) => to3(p, unique[i]!.s, side)))
          emitGrid({ rows: lensRows }, {
            flip,
            sinkFor: (i, j) => {
              const { part, channel } = channelAt(i, j)
              return channel === 'lightHead' || channel === 'lightTail' ? sinks.get(key(part, 'lens')) : null
            },
          })
        }

        // The inside of an opening panel: a door card behind a door, a liner
        // under a bonnet. The same cells, pushed inward and turned around.
        if (band === 'side' || band === 'shelf' || band === 'top') {
          const inward: Vec3 = band === 'top' ? [0, -0.035, 0] : [-side * 0.05, band === 'shelf' ? -0.02 : 0, 0]
          const inner: Grid = { rows: rows.map((row) => row.map((p) => add(p, inward))) }
          emitGrid(inner, {
            flip: !flip,
            sinkFor: (i, j) => {
              const mid = (unique[i0 + i]!.s + unique[i0 + i + 1]!.s) / 2
              const part = partOf(band, mid, side)
              if (part === 'body') return null
              void j
              return sinks.get(key(part, band === 'top' ? 'underbody' : 'interior'))
            },
          })
        }
      }
    }
  }

  // --- end caps: two inset rings and a centre, bulged slightly outward
  const ringAt = (i: number): { pts: Vec3[]; tags: { band: Band; v: number }[] } => {
    const sec = sections[i]!
    const s = unique[i]!.s
    const half: { p: Vec2; band: Band; v: number }[] = []
    for (const band of BANDS) {
      const pts = sec.bands[band]
      pts.forEach((p, k) => {
        if (half.length > 0 && k === 0) return
        half.push({ p, band, v: k / Math.max(1, pts.length - 1) })
      })
    }
    const right = half.map((h) => ({ q: to3(h.p, s, 1), band: h.band, v: h.v }))
    const left = half.slice(1, -1).reverse().map((h) => ({ q: to3(h.p, s, -1), band: h.band, v: h.v }))
    const all = [...right, ...left]
    return { pts: all.map((a) => a.q), tags: all.map((a) => ({ band: a.band, v: a.v })) }
  }

  const emitEnd = (i: number, dir: 1 | -1): void => {
    const { pts, tags } = ringAt(i)
    const n = pts.length
    let cx = 0, cy = 0
    for (const p of pts) { cx += p[0]; cy += p[1] }
    cx /= n; cy /= n
    const s = unique[i]!.s
    const bulge = dir * Math.min(0.05, (dir > 0 ? nr : tr) * 0.25 + 0.01)
    const inset = (k: number, f: number, push: number): Vec3 => {
      const p = pts[k]!
      return [cx + (p[0] - cx) * f, cy + (p[1] - cy) * f, s + push]
    }
    const levels = lod === 2 ? [1] : [1, 0.86, 0.5]
    const rows = levels.map((f, level) => pts.map((_, k) => (level === 0 ? pts[k]! : inset(k, f, bulge * (1 - f * f)))))
    const channelFor = (level: number, k: number): BodyChannel => {
      const tag = tags[k]!
      const x = Math.abs(pts[k]![0])
      const w = halfWidth(s)
      if (tag.band === 'under') return 'underbody'
      if (tag.band === 'side') {
        if (level === 0 && tag.v > 0.62 && tag.v < 0.93 && x > w * 0.45) return dir > 0 ? 'lightHead' : 'lightTail'
        if (tag.v < 0.36) return bumperChannel === 'paint' ? paintOr2('lower') : bumperChannel
        if (dir > 0 && level > 0 && tag.v < 0.62) return 'trim'
        return 'paint'
      }
      if (tag.band === 'glass') return 'paint'
      return paint.twoTone === 'upper' ? 'paint2' : 'paint'
    }
    // Check orientation against the direction the end faces.
    let sum: Vec3 = [0, 0, 0]
    if (rows.length > 1) {
      for (let k = 0; k < n; k += 1) {
        const a = rows[0]![k]!, b = rows[0]![(k + 1) % n]!, c = rows[1]![(k + 1) % n]!
        sum = add(sum, cross(sub(b, a), sub(c, a)))
      }
    }
    const flip = rows.length > 1 && dot(sum, [0, 0, dir]) < 0
    // On a tailgate car the rear face above the bumper is the tailgate.
    const gate = dir < 0 && hasTrunk && trunkKind === 'tailgate'
    // The gate is the flat of the rear face above the bumper. The outer ring
    // (roof edge, corner pillars and the lamps on them) stays on the body, as
    // on a real tailgate.
    const bumperTop = sill(s) + (belt(s) - sill(s)) * 0.36
    const inner = rows[rows.length - 1]!
    const upper = (k: number): boolean => inner[k]![1] > bumperTop
    // The rings stay on the body as the gate's frame; the gate is the flat
    // inner face (or the part of it above the bumper), so its edge is clean.
    if (rows.length > 1) {
      emitGrid({ rows, wrapJ: true }, {
        flip,
        sinkFor: (level, k) => sinks.get(key('body', channelFor(level, k))),
      })
    }
    const centre: Vec3 = [cx, cy, s + bulge]
    // emitCap wants the loop counter-clockwise seen from the side it faces.
    let turn: Vec3 = [0, 0, 0]
    for (let k = 0; k < n; k += 1) turn = add(turn, cross(sub(inner[k]!, centre), sub(inner[(k + 1) % n]!, centre)))
    const ccw = dot(turn, [0, 0, dir]) >= 0
    const capChannel: BodyChannel = dir > 0 ? 'trim' : 'paint'
    const ks = [...Array(n).keys()]
    const upperKs = gate ? ks.filter(upper) : []
    if (upperKs.length >= 3 && upperKs.length <= n - 3) {
      // Two caps, split along a chord: the tailgate's and the bumper's.
      // Each run is contiguous round the loop; start it after the gap.
      const run = (inside: (k: number) => boolean): number[] => {
        const start = ks.find((k) => inside(k) && !inside((k - 1 + n) % n)) ?? 0
        const out: number[] = []
        for (let k = start; inside(k % n) && out.length < n; k += 1) out.push(k % n)
        return out
      }
      for (const [part, inside] of [['trunk', upper], ['body', (k: number) => !upper(k)]] as const) {
        const idx = run(inside)
        // Share the chord's ends so the two caps meet.
        const loopK = part === 'trunk' ? idx : [(idx[0]! - 1 + n) % n, ...idx, (idx[idx.length - 1]! + 1) % n]
        const pts = loopK.map((k) => inner[k]!)
        const c: Vec3 = scale(pts.reduce((a, p) => add(a, p), [0, 0, 0] as Vec3), 1 / pts.length)
        emitCap(sinks.get(key(part, capChannel)), ccw ? pts : [...pts].reverse(), [c[0], c[1], s + bulge])
      }
    } else {
      // A tall square back: the whole inner face is above the bumper.
      const part: BodyPart = gate && upperKs.length === n ? 'trunk' : 'body'
      emitCap(sinks.get(key(part, capChannel)), ccw ? inner : [...inner].reverse(), centre)
    }
    // A rear window in the tailgate's face: square-backed cars carry their
    // rear glass here, not on the roof.
    if (gate && upperKs.length >= 3) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
      for (const k of upperKs) {
        const p = inner[k]!
        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1])
      }
      // Upper part of the gate; belt() is no guide at a square back, where it
      // sweeps up to the roof.
      const y0 = minY + (maxY - minY) * 0.38
      const y1 = maxY - 0.07
      const x1 = maxX - 0.07
      const x0 = minX + 0.07
      if (y1 - y0 > 0.18 && x1 - x0 > 0.4) {
        const z = s + bulge + dir * 0.006
        const glass = sinks.get(key('trunk', 'glass'))
        // Wound to face out of the back (−Z).
        const a: Vec3 = [x0, y0, z], b: Vec3 = [x1, y0, z], c: Vec3 = [x1, y1, z], d: Vec3 = [x0, y1, z]
        if (dir < 0) { glass.flat(a, c, b); glass.flat(a, d, c) } else { glass.flat(a, b, c); glass.flat(a, c, d) }
        // A dark surround so the glass reads as set into the gate.
        const frame = sinks.get(key('trunk', 'trim'))
        const m = 0.025
        const zf = z - dir * 0.002
        const A: Vec3 = [x0 - m, y0 - m, zf], B: Vec3 = [x1 + m, y0 - m, zf], C: Vec3 = [x1 + m, y1 + m, zf], D: Vec3 = [x0 - m, y1 + m, zf]
        if (dir < 0) { frame.flat(A, C, B); frame.flat(A, D, C) } else { frame.flat(A, B, C); frame.flat(A, C, D) }
      }
    }
  }
  emitEnd(unique.length - 1, 1)
  emitEnd(0, -1)

  // --- wheel wells: a dark wall inboard of each arch closes the tunnel
  for (const arch of arches) {
    const steps = Math.max(4, detail.archSamples)
    const loop: Vec2[] = []
    const floor = Math.min(sillBase(arch.s - arch.archRadius), sillBase(arch.s + arch.archRadius)) + 0.01
    loop.push([arch.s + arch.archRadius, floor])
    for (let k = 0; k <= steps; k += 1) {
      const a = (k / steps) * Math.PI
      loop.push([arch.s + Math.cos(a) * arch.archRadius, arch.archY + Math.sin(a) * arch.archRadius])
    }
    loop.push([arch.s - arch.archRadius, floor])
    const xw = halfWidth(arch.s) * 0.62
    const sink = sinks.get(key('body', 'underbody'))
    for (const side of [1, -1] as const) {
      const pts: Vec3[] = loop.map(([s, y]) => [xw * side, y, s])
      const cs = arch.s
      const cyw = (floor + arch.archY + arch.archRadius) / 2
      const centre: Vec3 = [xw * side, cyw, cs]
      let turn: Vec3 = [0, 0, 0]
      for (let k = 0; k < pts.length; k += 1) turn = add(turn, cross(sub(pts[k]!, centre), sub(pts[(k + 1) % pts.length]!, centre)))
      emitCap(sink, dot(turn, [side, 0, 0]) >= 0 ? pts : [...pts].reverse(), centre)
    }
  }

  }

  // --- details: arch lips, mirrors, handles, wipers, plates, grille
  const at = (s: number): Section => sectionAt({ s, gap: 0, gapKind: null })
  const sidePoint = (s: number, v: number): Vec2 => {
    const pts = at(s).bands.side
    const k = Math.max(1, Math.min(pts.length - 1, 1 + Math.round(v * (pts.length - 2))))
    return pts[k]!
  }
  const lipSteps = lod === 0 ? 18 : lod === 1 ? 8 : 0
  if (lipSteps > 0) {
    for (const arch of arches) {
      for (const side of [1, -1] as const) {
        const path: Vec3[] = []
        for (let k = 0; k <= lipSteps; k += 1) {
          const a = Math.PI * (0.02 + 0.96 * (k / lipSteps))
          const s = arch.s + Math.cos(a) * arch.archRadius
          const p = at(s).bands.side[1]!
          path.push([side * (p[0] - 0.004), sill(s) + 0.008, s])
        }
        // A rolled lip: the edge of the sheet turned in around the opening.
        emitTube(sinks.get(key('body', 'paint')), roundedRect(0.026, 0.022, 0.009, 2), path, { up: [side, 0, 0] })
      }
    }
  }

  if (lod < 2 && cabin((roofFrontS + cowlS) / 2) > 0.4) {
    // Mirrors, on the front doors when there are doors.
    const s = cowlS - 0.14
    for (const side of [1, -1] as const) {
      const door = doorOf(s)
      const part: BodyPart = door ? (`door${door}${side > 0 ? 'L' : 'R'}` as BodyPart) : 'body'
      const wb = halfWidth(s) * body.greenhouseWidth
      const y = belt(s) + 0.07
      const sink = sinks.get(key(part, paint.twoTone === 'upper' ? 'paint2' : 'paint'))
      emitTube(sinks.get(key(part, 'trim')), roundedRect(0.05, 0.025, 0.008, 1), [[side * (wb - 0.02), y - 0.03, s], [side * (wb + 0.07), y - 0.01, s - 0.01]], { up: [0, 1, 0] })
      emitTube(sink, roundedRect(0.1, 0.13, 0.04, 3), [[side * (wb + 0.05), y, s - 0.02], [side * (wb + 0.2), y + 0.01, s - 0.03]], {
        up: [0, 0, 1],
        scaleAt: (i) => (i === 0 ? 0.8 : 1),
      })
      emitTube(sinks.get(key(part, 'chrome')), roundedRect(0.085, 0.11, 0.035, 2), [[side * (wb + 0.065), y, s - 0.052], [side * (wb + 0.19), y + 0.01, s - 0.06]], { up: [0, 0, 1] })
    }

    // Door handles, on each door near its trailing edge.
    const spans: ['F' | 'R', number][] = []
    if (doorEdges.length >= 2) spans.push(['F', doorEdges[1]!])
    if (doorEdges.length >= 3) spans.push(['R', doorEdges[2]!])
    for (const [row, rear] of spans) {
      const s = rear + 0.16
      for (const side of [1, -1] as const) {
        const part = `door${row}${side > 0 ? 'L' : 'R'}` as BodyPart
        const p = sidePoint(s, 0.82)
        const x = side * (p[0] + 0.006)
        const channel: BodyChannel = body.bumpers === 'chrome' ? 'chrome' : body.bumpers === 'black' ? 'trim' : 'paint'
        emitBeam(sinks.get(key(part, channel)), [x, p[1], s - 0.08], [x, p[1], s + 0.08], 0.018, 0.026, 0.008, { up: [0, 1, 0] })
      }
    }

    // Wipers resting at the base of the windshield.
    const ws = cowlS - 0.05
    const wy = top(ws) + 0.02
    for (const x0 of [-halfWidth(ws) * 0.42, halfWidth(ws) * 0.12]) {
      emitBeam(sinks.get(key('body', 'trim')), [x0, wy, ws], [x0 + halfWidth(ws) * 0.5, wy + 0.035, ws - 0.03], 0.012, 0.018, 0.004, { up: [0, 1, 0] })
    }
  }

  if (lod < 2) {
    const plate = (s: number, y: number, dir: 1 | -1): void => {
      emitBeam(sinks.get(key('body', 'trim')), [-0.27, y, s], [0.27, y, s], 0.012, 0.13, 0.004, { up: [0, 0, dir] })
      // 5 mm proud of its surround, so the two faces never fight for depth.
      emitBeam(sinks.get(key('body', 'plate')), [-0.255, y, s + dir * 0.007], [0.255, y, s + dir * 0.007], 0.008, 0.11, 0.003, { up: [0, 0, dir] })
    }
    const bulgeF = Math.min(0.05, nr * 0.25 + 0.01)
    const bulgeR = Math.min(0.05, tr * 0.25 + 0.01)
    const yF = sill(frontS - 0.02) + 0.17
    const yR = sill(rearS + 0.02) + (body.tailHeight + ride - sill(rearS + 0.02)) * 0.42
    // An authored cage may lean its nose back; keep the plate and grille on it.
    const noseBack = A ? A.noseBack : (): number => 0
    plate(frontS + bulgeF * 0.7 + 0.008 - noseBack(yF), yF, 1)
    plate(rearS - bulgeR * 0.7 - 0.008, yR, -1)

    // Grille: slats and bars across the dark intake, proud of the nose. A body
    // with its own fascia draws its grille there instead.
    if (!A?.asset.fascia) {
      const g0 = sill(frontS - 0.02)
      const g1 = belt(frontS - 0.02)
      const gyLow = lerp(g0, g1, 0.4)
      const gyHigh = lerp(g0, g1, 0.62)
      const sg = frontS + bulgeF * 0.9 + 0.004 - noseBack((gyLow + gyHigh) / 2)
      const gw = halfWidth(frontS - 0.03) * 0.5
      const slats = lod === 0 ? 5 : 3
      for (let k = 0; k < slats; k += 1) {
        const y = lerp(gyLow, gyHigh, (k + 0.5) / slats)
        emitBeam(sinks.get(key('body', body.bumpers === 'chrome' ? 'chrome' : 'trim')), [-gw, y, sg], [gw, y, sg], 0.012, 0.01, 0.003, { up: [0, 1, 0] })
      }
      if (lod === 0) {
        for (let k = 0; k <= 8; k += 1) {
          const x = lerp(-gw, gw, k / 8)
          emitBeam(sinks.get(key('body', 'trim')), [x, gyLow, sg - 0.003], [x, gyHigh, sg - 0.003], 0.008, 0.012, 0.002, { up: [0, 0, 1] })
        }
      }
    }
  }

  const openables: Openable[] = []
  const doorSpans: ['F' | 'R', number, number][] = []
  if (doorEdges.length >= 2) doorSpans.push(['F', doorEdges[0]!, doorEdges[1]!])
  if (doorEdges.length >= 3) doorSpans.push(['R', doorEdges[1]!, doorEdges[2]!])
  for (const [row, front] of doorSpans) {
    for (const side of [1, -1] as const) {
      const s = front - 0.006
      const y = (sill(s) + belt(s)) / 2
      openables.push({
        part: `door${row}${side > 0 ? 'L' : 'R'}` as Openable['part'],
        pivot: [side * (halfWidth(s) - 0.02), y, s],
        axis: 'y',
        // The rear edge swings outward: negative about +Y on the left (+X) side.
        openAngle: -side * 1.15,
      })
    }
  }
  if (hasHood) {
    openables.push({ part: 'hood', pivot: [0, top(hoodRearS) + body.hoodCrown * 0.5, hoodRearS], axis: 'x', openAngle: -0.95 })
  }
  if (hasTrunk) {
    openables.push({
      part: 'trunk',
      pivot: [0, top(trunkFrontS) + lerp(body.hoodCrown, body.roofCrown, cabin(trunkFrontS)), trunkFrontS],
      axis: 'x',
      openAngle: trunkKind === 'lid' ? 1.05 : 1.25,
    })
  }

  const surfaceY0 = (s: number, x: number): number => {
    const wt = topHalfWidth(s)
    const crown = lerp(body.hoodCrown, body.roofCrown, cabin(s))
    const xx = Math.min(Math.abs(x), wt)
    return Math.max(top(s), belt(s)) + crown * (1 - (xx / Math.max(wt, 1e-6)) ** 2)
  }
  const surfaceY = A ? A.surfaceY : surfaceY0


  if (A) {
    emitCageAsset(A, sinks, lod, paint, bumperChannel)
  } else if (input.skin === 'cage') {
    buildCageSkin({
      frontS, rearS, cowlS, deckS, roofFrontS, roofRearS, sideWindowRear, sideWindowFront, bPillarS,
      doorEdges, hood: hasHood ? { rearS: hoodRearS, frontS: hoodFrontS } : null,
      trunk: hasTrunk && trunkKind ? { rearS: trunkRearS, frontS: trunkFrontS, kind: trunkKind } : null,
      arches, noseRound: nr, tailRound: tr, top, belt, sill, sillBase,
      halfWidth: (s) => halfWidth(s) + flareAt(s) * 0.5, topHalfWidth, surfaceY, cabin,
      bumperChannel, paint, lod,
    }, sinks)
  }

  return {
    length: L,
    width: body.width,
    frontS,
    rearS,
    cowlS,
    deckS,
    roofFrontS,
    roofRearS,
    top,
    belt,
    sill,
    halfWidth: (s) => halfWidth(s) + flareAt(s) * 0.5,
    topHalfWidth,
    surfaceY,
    roofHeight: body.roofHeight + ride,
    axles: arches,
    cabin,
    openables,
    doorEdges,
    hood: hasHood ? { rearS: hoodRearS, frontS: hoodFrontS } : null,
    trunk: hasTrunk && trunkKind ? { rearS: trunkRearS, frontS: trunkFrontS, kind: trunkKind } : null,
  }
}
