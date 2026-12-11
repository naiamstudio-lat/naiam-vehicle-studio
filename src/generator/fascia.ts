import type { Sink, SinkSet, Vec3 } from './mesh.ts'
import type { PolyMesh } from './subdiv.ts'

/**
 * Fascias: a style's own lamps, grille and intakes, laid onto the front and
 * rear faces of its skin.
 *
 * The subdivided skin's front (or rear) faces are rasterised into a height
 * field: for each point (x, y) on the face, how far forward (or back) the skin
 * reaches. A fascia element is a shape on that face (a slim swept lamp, a round
 * one, a tall grille) whose mesh is sampled across the shape and lifted onto
 * the field a few millimetres proud, so it follows every curve of the nose
 * without cutting into it or floating off it. Lamps get a dark bezel under the
 * lens; grilles can carry horizontal slats.
 */
export interface FasciaShape {
  /** Centre: x from the centre line (+ is the car's left), y above the ground. Metres, cage space. */
  readonly x: number
  readonly y: number
  /** Full width and height. */
  readonly w: number
  readonly h: number
  /** Superellipse exponent: 2 is an ellipse, 4 a soft box, 10 nearly square. */
  readonly round?: number
  /** Horizontal shift of the top edge against the bottom (a swept lamp). */
  readonly skew?: number
  /** Width of the top edge as a fraction of the bottom's. */
  readonly taper?: number
  /** Rotation in degrees, positive lifting the outer end. */
  readonly tilt?: number
  readonly channel: 'lightHead' | 'lightTail' | 'trim' | 'chrome' | 'paint' | 'underbody'
  /** Also draw the shape mirrored to the right side. */
  readonly mirror?: boolean
  /** A dark rim this wide around a lamp, under the lens. */
  readonly bezel?: number
  /** Horizontal bars across a grille. */
  readonly slats?: number
  /** The rigged panel it rides on: 'body' (default), 'trunk' (a tailgate's lamps) or 'hood'. */
  readonly part?: 'body' | 'trunk' | 'hood'
}

export interface Fascia {
  readonly front: readonly FasciaShape[]
  readonly rear: readonly FasciaShape[]
}

interface Field {
  readonly at: (x: number, y: number) => number | null
  readonly dir: 1 | -1
}

const CELL = 0.01

/** The skin's front (dir 1) or rear (dir -1) face as a height field in z. */
function faceField(skin: PolyMesh, dir: 1 | -1): Field {
  const P = skin.positions
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  const tris: number[][] = []
  for (const face of skin.faces) {
    for (let k = 1; k < face.length - 1; k += 1) {
      const a = face[0]!, b = face[k]!, c = face[k + 1]!
      const ux = P[b * 3]! - P[a * 3]!, uy = P[b * 3 + 1]! - P[a * 3 + 1]!, uz = P[b * 3 + 2]! - P[a * 3 + 2]!
      const vx = P[c * 3]! - P[a * 3]!, vy = P[c * 3 + 1]! - P[a * 3 + 1]!, vz = P[c * 3 + 2]! - P[a * 3 + 2]!
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      const nl = Math.hypot(nx, ny, nz) || 1
      if (nz / nl * dir < 0.2) continue
      tris.push([a, b, c])
      for (const q of [a, b, c]) {
        x0 = Math.min(x0, P[q * 3]!); x1 = Math.max(x1, P[q * 3]!)
        y0 = Math.min(y0, P[q * 3 + 1]!); y1 = Math.max(y1, P[q * 3 + 1]!)
      }
    }
  }
  if (tris.length === 0) return { at: () => null, dir }
  const nx = Math.ceil((x1 - x0) / CELL) + 1, ny = Math.ceil((y1 - y0) / CELL) + 1
  const grid = new Float64Array(nx * ny).fill(NaN)
  for (const [a, b, c] of tris) {
    const ax = P[a! * 3]!, ay = P[a! * 3 + 1]!, az = P[a! * 3 + 2]!
    const bx = P[b! * 3]!, by = P[b! * 3 + 1]!, bz = P[b! * 3 + 2]!
    const cx = P[c! * 3]!, cy = P[c! * 3 + 1]!, cz = P[c! * 3 + 2]!
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(den) < 1e-12) continue
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / CELL)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / CELL))
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - y0) / CELL)), j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by, cy) - y0) / CELL))
    for (let j = j0; j <= j1; j += 1) {
      const py = y0 + j * CELL
      for (let i = i0; i <= i1; i += 1) {
        const px = x0 + i * CELL
        const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
        const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
        const l3 = 1 - l1 - l2
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue
        const z = l1 * az + l2 * bz + l3 * cz
        const g = grid[j * nx + i]!
        if (Number.isNaN(g) || z * dir > g * dir) grid[j * nx + i] = z
      }
    }
  }
  const sample = (i: number, j: number): number => (i < 0 || j < 0 || i >= nx || j >= ny ? NaN : grid[j * nx + i]!)
  return {
    dir,
    at: (x, y) => {
      const fx = (x - x0) / CELL, fy = (y - y0) / CELL
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j
      const a = sample(i, j), b = sample(i + 1, j), c = sample(i, j + 1), d = sample(i + 1, j + 1)
      if ([a, b, c, d].some(Number.isNaN)) {
        // At the face's edge use whichever neighbour exists.
        const known = [a, b, c, d].filter((t) => !Number.isNaN(t))
        return known.length >= 2 ? known.reduce((p, q) => p + q, 0) / known.length : null
      }
      return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
    },
  }
}

/** A point of a shape: (u, v) in [-1, 1]² on its square grid, mapped onto the superellipse. */
function shapePoint(s: FasciaShape, side: 1 | -1, u: number, v: number, grow: number): [number, number] {
  const n = s.round ?? 4
  const r = Math.max(Math.abs(u), Math.abs(v))
  let px = 0, py = 0
  if (r > 1e-9) {
    const du = u / r, dv = v / r
    const f = (Math.abs(du) ** n + Math.abs(dv) ** n) ** (1 / n)
    px = du / f * r
    py = dv / f * r
  }
  const top = (py + 1) / 2
  const w = s.w / 2 * (1 + ((s.taper ?? 1) - 1) * top) + grow
  const h = s.h / 2 + grow
  let x = px * w + (s.skew ?? 0) * (top - 0.5)
  let y = py * h
  const t = ((s.tilt ?? 0) * Math.PI) / 180
  ;[x, y] = [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)]
  return [side * (s.x + x), s.y + y]
}

/** Lays one shape onto the field: a grid of quads a little proud of the skin. */
function emitShape(sink: Sink, field: Field, s: FasciaShape, side: 1 | -1, lift: number, grow: number, steps: [number, number], map: (x: number, y: number) => [number, number]): void {
  const [nu, nv] = steps
  const ids: (number | null)[] = []
  const pos: (Vec3 | null)[] = []
  for (let j = 0; j <= nv; j += 1) {
    for (let i = 0; i <= nu; i += 1) {
      const [cx, cy] = shapePoint(s, side, (i / nu) * 2 - 1, (j / nv) * 2 - 1, grow)
      const [x, y] = map(cx, cy)
      const z = field.at(x, y)
      pos.push(z === null ? null : [x, y, z + field.dir * lift])
    }
  }
  const normalAt = (i: number, j: number): Vec3 => {
    const p = pos[j * (nu + 1) + i]!
    const e = 0.01
    const zx1 = field.at(p[0] + e, p[1]), zx0 = field.at(p[0] - e, p[1]), zy1 = field.at(p[0], p[1] + e), zy0 = field.at(p[0], p[1] - e)
    const dzdx = zx1 !== null && zx0 !== null ? (zx1 - zx0) / (2 * e) : 0
    const dzdy = zy1 !== null && zy0 !== null ? (zy1 - zy0) / (2 * e) : 0
    const n: Vec3 = [-dzdx * field.dir, -dzdy * field.dir, 1]
    const l = Math.hypot(n[0], n[1], n[2])
    return [n[0] / l * field.dir, n[1] / l * field.dir, n[2] / l * field.dir]
  }
  for (let j = 0; j <= nv; j += 1) {
    for (let i = 0; i <= nu; i += 1) {
      const p = pos[j * (nu + 1) + i]
      ids.push(p ? sink.vertex(p, normalAt(i, j)) : null)
    }
  }
  for (let j = 0; j < nv; j += 1) {
    for (let i = 0; i < nu; i += 1) {
      const a = ids[j * (nu + 1) + i], b = ids[j * (nu + 1) + i + 1], c = ids[(j + 1) * (nu + 1) + i + 1], d = ids[(j + 1) * (nu + 1) + i]
      if (a == null || b == null || c == null || d == null) continue
      // Counter-clockwise seen from outside: the grid runs +x, +y, so flip for
      // the rear face and for the mirrored side.
      const flip = (field.dir < 0) !== (side < 0)
      if (flip) { sink.triangle(a, c, b); sink.triangle(a, d, c) } else { sink.triangle(a, b, c); sink.triangle(a, c, d) }
    }
  }
}

/** Lays a style's fascia onto its morphed skin. `map` takes cage (x, y) to the fitted body's. */
export function emitFascia(skin: PolyMesh, fascia: Fascia, sinks: SinkSet, lod: 0 | 1 | 2, map: (x: number, y: number) => [number, number]): void {
  const steps: [number, number] = lod === 0 ? [14, 6] : lod === 1 ? [8, 3] : [6, 2]
  for (const [shapes, dir] of [[fascia.front, 1], [fascia.rear, -1]] as const) {
    if (shapes.length === 0) continue
    const field = faceField(skin, dir)
    for (const s of shapes) {
      const part = s.part ?? 'body'
      for (const side of s.mirror ? [1, -1] as const : [1] as const) {
        if (s.bezel && lod < 2) emitShape(sinks.get(`${part}|trim`), field, s, side, 0.003, s.bezel, steps, map)
        emitShape(sinks.get(`${part}|${s.channel}`), field, s, side, 0.005, 0, steps, map)
        if (s.slats && lod === 0) {
          const bar: FasciaShape = { ...s, h: 0.012, round: 8, bezel: undefined, slats: undefined, channel: 'chrome' }
          for (let k = 0; k < s.slats; k += 1) {
            const y = s.y - s.h / 2 + (s.h * (k + 1)) / (s.slats + 1)
            emitShape(sinks.get(`${part}|chrome`), field, { ...bar, y, w: s.w * 0.92 }, side, 0.009, 0, [steps[0], 1], map)
          }
        }
      }
    }
  }
}
