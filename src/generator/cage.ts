import type { Axle, BodyChannel, BodyPart } from './body.ts'
import { type Sink, type SinkSet, type Vec3 } from './mesh.ts'
import type { LodLevel, PaintSpec } from './spec.ts'
import { edgeKey, type PolyMesh, subdivideTimes } from './subdiv.ts'

/**
 * The body skin as a subdivision surface.
 *
 * A coarse control cage is built from the body's profile curves: one ring of
 * eleven points per half section (under-pan, sill, flank, character line,
 * shoulder, glass, roof rail, roof), mirrored, at a list of stations that
 * includes every panel edge, every window edge and enough samples round each
 * wheel arch. Every cage face is tagged with its panel and material, and the
 * sill, character line, shoulder and roof rail are creased. Catmull-Clark
 * then smooths it — two levels on LOD0, one on LOD1, none on LOD2 — and the
 * tags travel with every child face, so doors, bonnet, boot and glass come
 * out of the subdivision already separated along their edges. Each opening
 * panel is shrunk back from its neighbours by half a panel gap, given a dark
 * flange into the gap, and a liner on its inside.
 */
export interface CageInput {
  readonly frontS: number
  readonly rearS: number
  readonly cowlS: number
  readonly deckS: number
  readonly roofFrontS: number
  readonly roofRearS: number
  readonly sideWindowRear: number
  readonly sideWindowFront: number
  readonly bPillarS: number | undefined
  readonly doorEdges: readonly number[]
  readonly hood: { readonly rearS: number; readonly frontS: number } | null
  readonly trunk: { readonly rearS: number; readonly frontS: number; readonly kind: 'lid' | 'tailgate' } | null
  readonly arches: readonly Axle[]
  readonly noseRound: number
  readonly tailRound: number
  readonly top: (s: number) => number
  readonly belt: (s: number) => number
  readonly sill: (s: number) => number
  readonly sillBase: (s: number) => number
  readonly halfWidth: (s: number) => number
  readonly topHalfWidth: (s: number) => number
  readonly surfaceY: (s: number, x: number) => number
  readonly cabin: (s: number) => number
  readonly bumperChannel: BodyChannel
  readonly paint: PaintSpec
  readonly lod: LodLevel
}

/** Ring points per half section, bottom centre (0) to top centre (10). */
const HALF = 12
const RING = 2 * HALF - 2
const GAP = 0.0025

export function buildCageSkin(c: CageInput, sinks: SinkSet): void {
  const stations = cageStations(c)
  const positions: number[] = []
  const ringStart: number[] = []

  // --- rings
  for (const s of stations) {
    ringStart.push(positions.length / 3)
    const half = halfRing(c, s)
    for (let k = 0; k < HALF; k += 1) positions.push(half[k]![0], half[k]![1], s)
    for (let k = HALF - 2; k >= 1; k -= 1) positions.push(-half[k]![0], half[k]![1], s)
  }
  const ringIndex = (k: number, left: boolean): number => (left && k > 0 && k < HALF - 1 ? 2 * HALF - 2 - k : k)

  const faces: number[][] = []
  const groups: string[] = []
  const creases = new Map<number, number>()
  const v = (i: number, r: number): number => ringStart[i]! + (r % RING)

  // --- side faces between consecutive rings
  for (let i = 0; i < stations.length - 1; i += 1) {
    const mid = (stations[i]! + stations[i + 1]!) / 2
    for (let r = 0; r < RING; r += 1) {
      faces.push([v(i, r), v(i, r + 1), v(i + 1, r + 1), v(i + 1, r)])
      // Which segment of the half section this is, and on which side.
      const left = r >= HALF - 1
      const seg = left ? RING - 1 - r : r
      groups.push(tagSide(c, mid, seg, left ? -1 : 1, stations[i]!, stations[i + 1]!))
    }
  }
  // Longitudinal creases: sill, character line, shoulder, roof rail.
  const CREASE: Record<number, number> = { 3: 3, 5: 1, 7: 2, 9: 1.5 }
  for (let i = 0; i < stations.length - 1; i += 1) {
    for (const [k, sharp] of Object.entries(CREASE)) {
      for (const left of [false, true]) {
        const r = ringIndex(Number(k), left)
        creases.set(edgeKey(v(i, r), v(i + 1, r)), sharp)
      }
    }
  }
  // Power lines: two soft creases along the bonnet.
  for (let i = 0; i < stations.length - 1; i += 1) {
    const mid = (stations[i]! + stations[i + 1]!) / 2
    if (!c.hood || mid < c.hood.rearS || mid > c.hood.frontS) continue
    for (const left of [false, true]) {
      const r = ringIndex(10, left)
      creases.set(edgeKey(v(i, r), v(i + 1, r)), 1)
    }
  }
  // Window frames: the transverse edges where glass meets paint.
  for (let f = 0; f < faces.length; f += 1) {
    if (!groups[f]!.endsWith('|glass')) continue
    const face = faces[f]!
    for (let k = 0; k < 4; k += 1) creases.set(edgeKey(face[k]!, face[(k + 1) % 4]!), Math.max(creases.get(edgeKey(face[k]!, face[(k + 1) % 4]!)) ?? 0, 1))
  }

  // --- end caps: four columns (outer, middle, middle, outer), rows by height
  for (const [i, dir] of [[stations.length - 1, 1], [0, -1]] as const) {
    const base = ringStart[i]!
    const s = stations[i]!
    const bulge = dir * Math.min(0.11, (dir > 0 ? c.noseRound : c.tailRound) * 0.35 + 0.015)
    const midR: number[] = []
    const midL: number[] = []
    for (let k = 0; k < HALF; k += 1) {
      if (k === 0 || k === HALF - 1) { midR.push(base + k); midL.push(base + k); continue }
      const x = positions[(base + k) * 3]!
      const y = positions[(base + k) * 3 + 1]!
      const idx = positions.length / 3
      positions.push(x * 0.62, y, s + bulge * 0.6, -x * 0.62, y, s + bulge * 0.6)
      midR.push(idx)
      midL.push(idx + 1)
    }
    const centre = positions.length / 3
    void centre
    for (let k = 0; k < HALF - 1; k += 1) {
      const R0 = base + ringIndex(k, false), R1 = base + ringIndex(k + 1, false)
      const L0 = base + ringIndex(k, true), L1 = base + ringIndex(k + 1, true)
      const cells: [number[], 'outer' | 'mid', 1 | -1][] = [
        [[R0, R1, midR[k + 1]!, midR[k]!], 'outer', 1],
        [[midR[k]!, midR[k + 1]!, midL[k + 1]!, midL[k]!], 'mid', 1],
        [[midL[k]!, midL[k + 1]!, L1, L0], 'outer', -1],
      ]
      for (const [quad, column, side] of cells) {
        const uniq = quad.filter((q, n) => quad.indexOf(q) === n)
        if (uniq.length < 3) continue
        // Built facing +Z; the rear cap is turned round.
        faces.push(dir > 0 ? uniq : [...uniq].reverse())
        groups.push(tagEnd(c, k, column, side, dir))
      }
    }
  }

  // --- orientation: make the volume positive
  let volume = 0
  for (const face of faces) {
    for (let k = 1; k < face.length - 1; k += 1) {
      const a = face[0]!, b = face[k]!, d = face[k + 1]!
      volume += det(positions, a, b, d)
    }
  }
  if (volume < 0) for (const face of faces) face.reverse()

  const levels = c.lod === 0 ? 2 : c.lod === 1 ? 1 : 0
  const mesh = subdivideTimes({ positions, faces, groups, creases }, levels)
  emitSubdivided(mesh, sinks, c.lod)
}

function det(P: readonly number[], a: number, b: number, d: number): number {
  const ax = P[a * 3]!, ay = P[a * 3 + 1]!, az = P[a * 3 + 2]!
  const bx = P[b * 3]!, by = P[b * 3 + 1]!, bz = P[b * 3 + 2]!
  const dx = P[d * 3]!, dy = P[d * 3 + 1]!, dz = P[d * 3 + 2]!
  return ax * (by * dz - bz * dy) - ay * (bx * dz - bz * dx) + az * (bx * dy - by * dx)
}

/** Every panel and window edge, the arch shapes, the rounded ends, and fill. */
function cageStations(c: CageInput): number[] {
  const must: number[] = []
  const push = (s: number): void => { if (s > c.rearS + 0.01 && s < c.frontS - 0.01) must.push(s) }
  for (const arch of c.arches) {
    for (const f of [-1.06, -0.86, -0.5, 0, 0.5, 0.86, 1.06]) push(arch.s + f * arch.archRadius)
  }
  for (const f of [0.1, 0.32, 0.6, 0.9]) {
    push(c.frontS - c.noseRound * f)
    push(c.rearS + c.tailRound * f)
  }
  for (const s of [c.cowlS, c.deckS, c.roofFrontS, c.roofRearS, c.sideWindowRear, c.sideWindowFront, ...c.doorEdges]) push(s)
  if (c.bPillarS !== undefined) { push(c.bPillarS - 0.05); push(c.bPillarS + 0.05) }
  if (c.hood) { push(c.hood.rearS); push(c.hood.frontS) }
  if (c.trunk) { push(c.trunk.frontS); if (c.trunk.kind === 'lid') push(c.trunk.rearS) }
  // Lamp edges.
  push(c.frontS - 0.16)
  push(c.rearS + 0.14)
  const list = [c.rearS, ...must, c.frontS].sort((a, b) => a - b)
  const merged: number[] = []
  for (const s of list) {
    const last = merged[merged.length - 1]
    if (last !== undefined && s - last < 0.025) continue
    merged.push(s)
  }
  // Fill long spans so the surface has something to bend with.
  const out: number[] = []
  for (let k = 0; k < merged.length; k += 1) {
    const s = merged[k]!
    out.push(s)
    const next = merged[k + 1]
    if (next === undefined) continue
    const n = Math.floor((next - s) / 0.32)
    for (let j = 1; j <= n; j += 1) out.push(s + ((next - s) * j) / (n + 1))
  }
  return out
}

/** Half a section at station s: x ≥ 0, from the under-pan centre to the roof centre. */
function halfRing(c: CageInput, s: number): [number, number][] {
  const hw = c.halfWidth(s)
  const thw = Math.min(c.topHalfWidth(s), hw * 0.97)
  const sb = c.sillBase(s)
  const sl = c.sill(s)
  const bt = c.belt(s)
  const tp = Math.max(c.top(s), bt)
  const cab = c.cabin(s)
  const inArch = sl > sb + 0.015
  const floor = sb - 0.05
  const lowY = Math.max(sl + 0.05, sb + (bt - sb) * 0.33)
  const charY = Math.max(lowY + 0.04, sb + (bt - sb) * 0.72)
  const shoulderX = hw * 0.985
  const k7x = shoulderX + (thw - shoulderX) * 0.5
  const glassMidY = bt + (tp - bt) * 0.5
  const k7y = cab * glassMidY + (1 - cab) * c.surfaceY(s, k7x)
  const lampY = Math.max(charY + 0.02, bt - 0.065)
  return [
    [0, floor],
    [hw * 0.55, floor],
    inArch ? [hw * 0.62, sl] : [hw * 0.88, sb - 0.02],
    [hw * 0.94, sl],
    [hw * 0.985, Math.min(lowY, charY - 0.02)],
    [hw, Math.min(charY, lampY - 0.02)],
    [hw * 0.995, Math.min(lampY, bt - 0.012)],
    [shoulderX, bt],
    [k7x, Math.max(k7y, bt + 0.005)],
    [thw, Math.max(tp, bt + 0.01)],
    [thw * 0.5, c.surfaceY(s, thw * 0.5)],
    [0, c.surfaceY(s, 0)],
  ]
}

function doorOf(c: CageInput, s: number): 'F' | 'R' | null {
  const e = c.doorEdges
  if (e.length >= 2 && s < e[0]! && s > e[1]!) return 'F'
  if (e.length >= 3 && s < e[1]! && s > e[2]!) return 'R'
  return null
}

function paintFor(c: CageInput, region: 'roof' | 'lower' | 'body'): BodyChannel {
  const t = c.paint.twoTone
  if (region === 'roof' && (t === 'roof' || t === 'upper')) return 'paint2'
  if (region === 'lower' && t === 'lower') return 'paint2'
  return 'paint'
}

/** Part and material of a side face: `seg` 0–9 from the under-pan up. */
function tagSide(c: CageInput, s: number, seg: number, side: 1 | -1, s0: number, s1: number): string {
  const door = doorOf(c, s)
  const doorPart = door ? (`door${door}${side > 0 ? 'L' : 'R'}` as BodyPart) : null
  const cab = Math.min(c.cabin(s0), c.cabin(s1))
  const nearFront = s > c.frontS - Math.min(0.42, c.noseRound + 0.22)
  const nearRear = s < c.rearS + Math.min(0.38, c.tailRound + 0.2)
  const inHood = c.hood !== null && s > c.hood.rearS && s < c.hood.frontS
  const trunk = c.trunk
  const inLid = trunk !== null && trunk.kind === 'lid' && s > trunk.rearS && s < trunk.frontS
  const inGate = trunk !== null && trunk.kind === 'tailgate' && s < trunk.frontS
  // seg: 0–2 under, 3 lower flank, 4–5 flank, 6 lamp band, 7–8 glass band, 9–10 top.
  if (seg <= 2) return `body|underbody`
  if (seg <= 6) {
    const part = doorPart ?? 'body'
    if ((nearFront || nearRear) && seg === 3) {
      return `body|${c.bumperChannel === 'paint' ? paintFor(c, 'lower') : c.bumperChannel}`
    }
    // Slim lamps that wrap a hand's width round the corner.
    if (seg === 6 && s > c.frontS - 0.2) return `body|lightHead`
    if (seg === 6 && s < c.rearS + 0.16) return `${c.trunk?.kind === 'lid' ? 'body' : 'body'}|lightTail`
    return `${part}|${seg === 3 ? paintFor(c, 'lower') : 'paint'}`
  }
  if (seg <= 8) {
    if (cab > 0.5) {
      const onPillar = c.bPillarS !== undefined && Math.abs(s - c.bPillarS) < 0.05
      const inWindow = s > c.sideWindowRear && s < c.sideWindowFront && !onPillar
      const part = doorPart ?? 'body'
      return `${inWindow ? part : 'body'}|${inWindow ? 'glass' : paintFor(c, 'roof')}`
    }
    if (seg === 8 && inHood) return `hood|paint`
    if (seg === 8 && inLid) return `trunk|paint`
    return `body|paint`
  }
  // Top: bonnet, windshield, roof, rear window, boot.
  if (inHood) return `hood|paint`
  if (inLid) return `trunk|paint`
  const windshield = s > c.roofFrontS && s < c.cowlS && cab > 0.3
  const rearWindow = s > c.deckS && s < c.roofRearS && cab > 0.3
  if (inGate) return `trunk|${rearWindow ? 'glass' : paintFor(c, 'roof')}`
  if (windshield || rearWindow) return `body|glass`
  return `body|${cab > 0.5 ? paintFor(c, 'roof') : 'paint'}`
}

/** Part and material of an end-cap face: `row` 0–9 from the bottom. */
function tagEnd(c: CageInput, row: number, column: 'outer' | 'mid', side: 1 | -1, dir: 1 | -1): string {
  void side
  // row: 0–1 under, 2 splitter / diffuser, 3 lower fascia, 4–5 fascia, 6 lamp band, 7+ lids.
  if (row <= 1) return 'body|underbody'
  if (row === 2) return 'body|trim'
  const bumper = `body|${c.bumperChannel === 'paint' ? paintFor(c, 'lower') : c.bumperChannel}`
  if (dir > 0) {
    if (row === 3) return column === 'mid' ? 'body|trim' : bumper
    if (row === 4) return column === 'mid' ? 'body|trim' : 'body|paint'
    if (row === 5) return 'body|paint'
    if (row === 6) return column === 'outer' ? 'body|lightHead' : 'body|trim'
    return c.hood && row >= 8 ? 'hood|paint' : 'body|paint'
  }
  const gate = c.trunk?.kind === 'tailgate'
  const lid = c.trunk?.kind === 'lid'
  if (row === 3) return column === 'mid' ? 'body|trim' : bumper
  // A full-width light bar across the boot.
  if (row === 6) return `${gate || lid ? 'trunk' : 'body'}|lightTail`
  if (gate && row >= 4 && column === 'mid') return 'trunk|paint'
  if ((gate || lid) && row >= 7) return 'trunk|paint'
  return 'body|paint'
}

/** Triangulates the limit mesh into the sinks, opening the panel gaps. */
export function emitSubdivided(m: PolyMesh, sinks: SinkSet, lod: LodLevel): void {
  const P = m.positions
  const nv = P.length / 3
  // Smooth normals over the whole skin, ignoring panels and materials.
  const N = new Float64Array(nv * 3)
  for (const face of m.faces) {
    for (let k = 1; k < face.length - 1; k += 1) {
      const a = face[0]!, b = face[k]!, d = face[k + 1]!
      const ux = P[b * 3]! - P[a * 3]!, uy = P[b * 3 + 1]! - P[a * 3 + 1]!, uz = P[b * 3 + 2]! - P[a * 3 + 2]!
      const wx = P[d * 3]! - P[a * 3]!, wy = P[d * 3 + 1]! - P[a * 3 + 1]!, wz = P[d * 3 + 2]! - P[a * 3 + 2]!
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
      for (const q of [a, b, d]) { N[q * 3] = N[q * 3]! + nx; N[q * 3 + 1] = N[q * 3 + 1]! + ny; N[q * 3 + 2] = N[q * 3 + 2]! + nz }
    }
  }
  const normal = (q: number): Vec3 => {
    const x = N[q * 3]!, y = N[q * 3 + 1]!, z = N[q * 3 + 2]!
    const l = Math.hypot(x, y, z) || 1
    return [x / l, y / l, z / l]
  }

  // Panels: which parts touch each vertex.
  const partOfFace = m.groups.map((g) => g.slice(0, g.indexOf('|')))
  const partsAt: Set<string>[] = Array.from({ length: nv }, () => new Set())
  m.faces.forEach((face, f) => { for (const q of face) partsAt[q]!.add(partOfFace[f]!) })
  // Half a gap back from each neighbour, along the surface, into the panel.
  const shift = new Map<string, Vec3>()
  if (lod < 2) {
    const pull = new Map<string, [number, number, number]>()
    m.faces.forEach((face, f) => {
      const part = partOfFace[f]!
      let cx = 0, cy = 0, cz = 0
      for (const q of face) { cx += P[q * 3]!; cy += P[q * 3 + 1]!; cz += P[q * 3 + 2]! }
      cx /= face.length; cy /= face.length; cz /= face.length
      for (const q of face) {
        if (partsAt[q]!.size < 2) continue
        const key = `${q}|${part}`
        const acc = pull.get(key) ?? [0, 0, 0]
        acc[0] += cx - P[q * 3]!; acc[1] += cy - P[q * 3 + 1]!; acc[2] += cz - P[q * 3 + 2]!
        pull.set(key, acc)
      }
    })
    for (const [key, d] of pull) {
      const q = Number(key.slice(0, key.indexOf('|')))
      const n = normal(q)
      const along = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]
      const t: Vec3 = [d[0] - n[0] * along, d[1] - n[1] * along, d[2] - n[2] * along]
      const l = Math.hypot(t[0], t[1], t[2])
      if (l > 1e-9) shift.set(key, [t[0] / l * GAP, t[1] / l * GAP, t[2] / l * GAP])
    }
  }
  const at = (q: number, part: string): Vec3 => {
    const d = shift.get(`${q}|${part}`)
    return d ? [P[q * 3]! + d[0], P[q * 3 + 1]! + d[1], P[q * 3 + 2]! + d[2]] : [P[q * 3]!, P[q * 3 + 1]!, P[q * 3 + 2]!]
  }

  const caches = new Map<Sink, Map<number, number>>()
  const vertexIn = (sink: Sink, q: number, part: string): number => {
    let cache = caches.get(sink)
    if (!cache) { cache = new Map(); caches.set(sink, cache) }
    let id = cache.get(q)
    if (id === undefined) { id = sink.vertex(at(q, part), normal(q)); cache.set(q, id) }
    return id
  }
  m.faces.forEach((face, f) => {
    const group = m.groups[f]!
    const part = partOfFace[f]!
    const sink = sinks.get(group)
    const ids = face.map((q) => vertexIn(sink, q, part))
    for (let k = 1; k < ids.length - 1; k += 1) sink.triangle(ids[0]!, ids[k]!, ids[k + 1]!)
    // The inside of an opening panel: a door card, a bonnet liner.
    if (part !== 'body' && lod < 2) {
      const inner = sinks.get(`${part}|${part.startsWith('door') ? 'interior' : 'underbody'}`)
      const depth = part.startsWith('door') ? 0.045 : 0.03
      const pts = face.map((q) => {
        const p = at(q, part)
        const n = normal(q)
        return inner.vertex([p[0] - n[0] * depth, p[1] - n[1] * depth, p[2] - n[2] * depth], [-n[0], -n[1], -n[2]])
      })
      for (let k = 1; k < pts.length - 1; k += 1) inner.triangle(pts[0]!, pts[k + 1]!, pts[k]!)
    }
  })

  // Flanges: a dark strip down into every panel gap, from both sides.
  if (lod < 2) {
    const edgeFaces = new Map<number, number[]>()
    m.faces.forEach((face, f) => {
      for (let k = 0; k < face.length; k += 1) {
        const key = edgeKey(face[k]!, face[(k + 1) % face.length]!)
        const list = edgeFaces.get(key)
        if (list) list.push(f)
        else edgeFaces.set(key, [f])
      }
    })
    m.faces.forEach((face, f) => {
      const part = partOfFace[f]!
      for (let k = 0; k < face.length; k += 1) {
        const a = face[k]!, b = face[(k + 1) % face.length]!
        const others = edgeFaces.get(edgeKey(a, b))!
        if (!others.some((o) => o !== f && partOfFace[o] !== part)) continue
        const sink = sinks.get(`${part}|underbody`)
        const pa = at(a, part), pb = at(b, part)
        const na = normal(a), nb = normal(b)
        const d = 0.018
        const qa: Vec3 = [pa[0] - na[0] * d, pa[1] - na[1] * d, pa[2] - na[2] * d]
        const qb: Vec3 = [pb[0] - nb[0] * d, pb[1] - nb[1] * d, pb[2] - nb[2] * d]
        // Facing out of the panel, into the gap.
        sink.flat(pa, qa, qb)
        sink.flat(pa, qb, pb)
      }
    })
  }
}
