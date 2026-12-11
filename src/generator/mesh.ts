import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, Vector3 } from 'three'

/**
 * The generator's geometry vocabulary.
 *
 * Everything is built as GRIDS of points: a lofted body panel, a revolved
 * tyre, a tube swept along a path are all "rows × columns" of vertices. A grid
 * gets its normals from its own faces only, which is the whole trick behind
 * hard edges: two grids that meet along a crease share positions but not
 * normals, so the crease stays sharp while each panel stays smooth.
 *
 * Output goes into a `Sink` per material. A sink is an indexed triangle list
 * with position, normal, colour and uv, and ends up as exactly one mesh — so a
 * vehicle costs one draw call per material, not one per part.
 */

export type Vec3 = readonly [number, number, number]
export type Vec2 = readonly [number, number]
export type RGB = readonly [number, number, number]

export const WHITE: RGB = [1, 1, 1]
const ZERO2: Vec2 = [0, 0]

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
export const normalize = (a: Vec3, fallback: Vec3 = [0, 1, 0]): Vec3 => {
  const l = length(a)
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : fallback
}
export const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

/* -------------------------------------------------------------------- sink */

export class Sink {
  readonly positions: number[] = []
  readonly normals: number[] = []
  readonly colors: number[] = []
  readonly uvs: number[] = []
  readonly indices: number[] = []

  get vertexCount(): number {
    return this.positions.length / 3
  }

  get triangleCount(): number {
    return this.indices.length / 3
  }

  vertex(p: Vec3, n: Vec3, c: RGB = WHITE, uv: Vec2 = [0, 0]): number {
    this.positions.push(p[0], p[1], p[2])
    this.normals.push(n[0], n[1], n[2])
    this.colors.push(c[0], c[1], c[2])
    this.uvs.push(uv[0], uv[1])
    return this.vertexCount - 1
  }

  /**
   * Adds a triangle unless it has no area. Grids collapse to a point at a
   * pole and panel gaps put two stations at one place; those triangles draw
   * nothing but still cost, and they confuse exporters and physics cookers.
   */
  triangle(a: number, b: number, c: number): void {
    const p = this.positions
    const ux = p[b * 3]! - p[a * 3]!, uy = p[b * 3 + 1]! - p[a * 3 + 1]!, uz = p[b * 3 + 2]! - p[a * 3 + 2]!
    const vx = p[c * 3]! - p[a * 3]!, vy = p[c * 3 + 1]! - p[a * 3 + 1]!, vz = p[c * 3 + 2]! - p[a * 3 + 2]!
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    if (nx * nx + ny * ny + nz * nz < 1e-18) return
    this.indices.push(a, b, c)
  }

  /** A flat triangle with its own three vertices and the face normal. */
  flat(a: Vec3, b: Vec3, c: Vec3, colour: RGB = WHITE): void {
    const n = normalize(cross(sub(b, a), sub(c, a)))
    const i = this.vertex(a, n, colour)
    const j = this.vertex(b, n, colour)
    const k = this.vertex(c, n, colour)
    this.triangle(i, j, k)
  }

  toGeometry(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3))
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2))
    const count = this.vertexCount
    geometry.setIndex(count > 65535 ? new BufferAttribute(new Uint32Array(this.indices), 1)
      : new BufferAttribute(new Uint16Array(this.indices), 1))
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
  }
}

/** Named sinks; `get` creates on first use so builders never check for existence. */
export class SinkSet {
  readonly map = new Map<string, Sink>()

  get(name: string): Sink {
    let sink = this.map.get(name)
    if (!sink) {
      sink = new Sink()
      this.map.set(name, sink)
    }
    return sink
  }
}

/* --------------------------------------------------------------------- grid */

export interface Grid {
  /** rows[i][j]. Cells span (i, j) → (i + 1, j + 1). */
  readonly rows: readonly (readonly Vec3[])[]
  /** Close the grid in j (the last column joins the first). */
  readonly wrapJ?: boolean
  /** Close the grid in i. */
  readonly wrapI?: boolean
}

export interface EmitOptions {
  /** Which sink a cell goes to; null skips the cell. Defaults to `sink`. */
  readonly sinkFor?: (i: number, j: number) => Sink | null
  readonly sink?: Sink
  readonly colorAt?: (i: number, j: number) => RGB
  readonly uvAt?: (i: number, j: number) => Vec2
  /** Reverse the winding (a mirrored panel). */
  readonly flip?: boolean
  readonly transform?: Matrix4
}

/**
 * Emits a grid as smooth-shaded triangles.
 *
 * Normals are area-weighted across the grid's own faces and nothing else. A
 * degenerate cell (zero area, where a band collapses to a line) contributes
 * nothing, which is what lets a body band shrink to nothing along a station
 * without corrupting its neighbours' shading.
 */
export function emitGrid(grid: Grid, options: EmitOptions): void {
  const rowsIn = grid.rows
  const ni = rowsIn.length
  const nj = rowsIn[0]?.length ?? 0
  if (ni < 2 && !grid.wrapI) return
  if (nj < 2 && !grid.wrapJ) return

  const matrix = options.transform
  const normalMatrix = matrix ? new Matrix3().getNormalMatrix(matrix) : undefined
  const tmp = new Vector3()
  const rows: Vec3[][] = rowsIn.map((row) => row.map((p) => {
    if (!matrix) return p
    tmp.set(p[0], p[1], p[2]).applyMatrix4(matrix)
    return [tmp.x, tmp.y, tmp.z] as Vec3
  }))

  const cellsI = grid.wrapI ? ni : ni - 1
  const cellsJ = grid.wrapJ ? nj : nj - 1
  const at = (i: number, j: number): Vec3 => rows[i % ni]![j % nj]!
  const flip = options.flip === true

  // --- normals over the whole grid (scalar maths: this loop is the
  // generator's hottest, and tuples allocate)
  const acc = new Float64Array(ni * nj * 3)
  const sign = flip ? -1 : 1
  const add3 = (i: number, j: number, x: number, y: number, z: number): void => {
    const k = ((i % ni) * nj + (j % nj)) * 3
    acc[k] = acc[k]! + x
    acc[k + 1] = acc[k + 1]! + y
    acc[k + 2] = acc[k + 2]! + z
  }
  for (let i = 0; i < cellsI; i += 1) {
    for (let j = 0; j < cellsJ; j += 1) {
      const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j + 1), d = at(i + 1, j)
      const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]
      const cx = c[0] - a[0], cy = c[1] - a[1], cz = c[2] - a[2]
      const dx = d[0] - a[0], dy = d[1] - a[1], dz = d[2] - a[2]
      const n1x = sign * (by * cz - bz * cy), n1y = sign * (bz * cx - bx * cz), n1z = sign * (bx * cy - by * cx)
      const n2x = sign * (cy * dz - cz * dy), n2y = sign * (cz * dx - cx * dz), n2z = sign * (cx * dy - cy * dx)
      add3(i, j, n1x + n2x, n1y + n2y, n1z + n2z)
      add3(i, j + 1, n1x, n1y, n1z)
      add3(i + 1, j + 1, n1x + n2x, n1y + n2y, n1z + n2z)
      add3(i + 1, j, n2x, n2y, n2z)
    }
  }
  const normalAt = (i: number, j: number): Vec3 => {
    const k = ((i % ni) * nj + (j % nj)) * 3
    const x = acc[k]!, y = acc[k + 1]!, z = acc[k + 2]!
    const len = Math.sqrt(x * x + y * y + z * z)
    let n: Vec3 = len > 1e-12 ? [x / len, y / len, z / len] : [0, 1, 0]
    if (normalMatrix) {
      tmp.set(n[0], n[1], n[2]).applyMatrix3(normalMatrix).normalize()
      n = [tmp.x, tmp.y, tmp.z]
    }
    return n
  }

  // --- emission, one vertex cache per sink (typed, -1 = not yet emitted)
  const caches = new Map<Sink, Int32Array>()
  const index = (sink: Sink, i: number, j: number): number => {
    let cache = caches.get(sink)
    if (!cache) { cache = new Int32Array(ni * nj).fill(-1); caches.set(sink, cache) }
    const ii = i % ni
    const jj = j % nj
    const key = ii * nj + jj
    let v = cache[key]!
    if (v < 0) {
      v = sink.vertex(at(ii, jj), normalAt(ii, jj), options.colorAt?.(ii, jj) ?? WHITE,
        options.uvAt?.(ii, jj) ?? ZERO2)
      cache[key] = v
    }
    return v
  }

  for (let i = 0; i < cellsI; i += 1) {
    for (let j = 0; j < cellsJ; j += 1) {
      const sink = options.sinkFor ? options.sinkFor(i, j) : options.sink ?? null
      if (!sink) continue
      const a = index(sink, i, j)
      const b = index(sink, i, j + 1)
      const c = index(sink, i + 1, j + 1)
      const d = index(sink, i + 1, j)
      if (flip) {
        sink.triangle(a, c, b)
        sink.triangle(a, d, c)
      } else {
        sink.triangle(a, b, c)
        sink.triangle(a, c, d)
      }
    }
  }
}

/**
 * A flat fan closing a loop of points: end caps, discs, the nose of a body.
 * The loop must be counter-clockwise when seen from the side the cap faces.
 */
export function emitCap(
  sink: Sink,
  loop: readonly Vec3[],
  centre: Vec3,
  colour: RGB = WHITE,
  transform?: Matrix4,
): void {
  const tmp = new Vector3()
  const place = (p: Vec3): Vec3 => {
    if (!transform) return p
    tmp.set(p[0], p[1], p[2]).applyMatrix4(transform)
    return [tmp.x, tmp.y, tmp.z]
  }
  const c = place(centre)
  const pts = loop.map(place)
  let n: Vec3 = [0, 0, 0]
  for (let k = 0; k < pts.length; k += 1) {
    n = add(n, cross(sub(pts[k]!, c), sub(pts[(k + 1) % pts.length]!, c)))
  }
  const normal = normalize(n)
  const centreIndex = sink.vertex(c, normal, colour)
  const ring = pts.map((p) => sink.vertex(p, normal, colour))
  for (let k = 0; k < ring.length; k += 1) {
    sink.triangle(centreIndex, ring[k]!, ring[(k + 1) % ring.length]!)
  }
}

/* ---------------------------------------------------------------- revolve */

/**
 * Revolves a profile around the X axis. Profile points are (x, radius).
 *
 * Walk the profile so the solid is on the LEFT of the direction of travel in
 * the (x, r) plane and the faces point outward: a tyre goes up its inner
 * sidewall, across the tread toward +x, down the outer sidewall.
 */
export function revolveX(profile: readonly Vec2[], segments: number, closedProfile = false, phase = 0): Grid {
  const rows = profile.map(([x, r]) => {
    const row: Vec3[] = []
    for (let j = 0; j < segments; j += 1) {
      const a = phase + (j / segments) * Math.PI * 2
      row.push([x, Math.cos(a) * r, Math.sin(a) * r])
    }
    return row
  })
  return { rows, wrapJ: true, wrapI: closedProfile }
}

/* ------------------------------------------------------------------ sweep */

export interface SweepFrame {
  readonly point: Vec3
  readonly tangent: Vec3
  readonly side: Vec3
  readonly normal: Vec3
}

/**
 * Parallel-transport frames along a polyline.
 *
 * The first frame takes its side vector from `up`; each later frame rotates
 * the previous one by the smallest turn that follows the path. A frame built
 * from `up` at every point instead would spin 180° the moment a snorkel pipe
 * passes through vertical.
 */
export function frames(path: readonly Vec3[], up: Vec3 = [0, 1, 0]): SweepFrame[] {
  const n = path.length
  const tangents: Vec3[] = path.map((_, i) => {
    const a = path[Math.max(0, i - 1)]!
    const b = path[Math.min(n - 1, i + 1)]!
    return normalize(sub(b, a), [0, 0, 1])
  })
  const out: SweepFrame[] = []
  let side = normalize(cross(tangents[0]!, up), [1, 0, 0])
  if (length(cross(tangents[0]!, up)) < 1e-6) side = normalize(cross(tangents[0]!, [1, 0, 0]), [0, 0, 1])
  for (let i = 0; i < n; i += 1) {
    const t = tangents[i]!
    side = normalize(sub(side, scale(t, dot(side, t))), side)
    const normal = normalize(cross(t, side))
    out.push({ point: path[i]!, tangent: t, side, normal })
  }
  return out
}

export interface SweepOptions {
  readonly closed?: boolean
  readonly up?: Vec3
  /** Per-station scale of the section, for tapered tubes and wings. */
  readonly scaleAt?: (i: number) => number
}

/**
 * Sweeps a 2D section along a path. Section points are (side, normal)
 * offsets; walk them counter-clockwise for outward faces.
 */
export function sweep(section: readonly Vec2[], path: readonly Vec3[], options: SweepOptions = {}): {
  grid: Grid
  frames: SweepFrame[]
} {
  const fs = frames(path, options.up)
  const rows = fs.map((f, i) => {
    const s = options.scaleAt?.(i) ?? 1
    return section.map(([u, v]) => add(f.point, add(scale(f.side, u * s), scale(f.normal, v * s))))
  })
  return { grid: { rows, wrapJ: options.closed ?? true }, frames: fs }
}

/** Emits a closed-section sweep with both ends capped. */
export function emitTube(
  sink: Sink,
  section: readonly Vec2[],
  path: readonly Vec3[],
  options: SweepOptions & { readonly colour?: RGB; readonly transform?: Matrix4; readonly caps?: boolean } = {},
): void {
  const { grid } = sweep(section, path, options)
  const colour = options.colour ?? WHITE
  emitGrid(grid, { sink, colorAt: () => colour, transform: options.transform })
  if (options.caps === false) return
  const first = grid.rows[0]!
  const last = grid.rows[grid.rows.length - 1]!
  const centroid = (row: readonly Vec3[]): Vec3 =>
    scale(row.reduce<Vec3>((s, p) => add(s, p), [0, 0, 0]), 1 / row.length)
  emitCap(sink, [...first].reverse(), centroid(first), colour, options.transform)
  emitCap(sink, last, centroid(last), colour, options.transform)
}

/** Circle section, counter-clockwise. */
export function circle(radius: number, segments: number): Vec2[] {
  const out: Vec2[] = []
  for (let k = 0; k < segments; k += 1) {
    const a = (k / segments) * Math.PI * 2
    out.push([Math.cos(a) * radius, Math.sin(a) * radius])
  }
  return out
}

/**
 * Rounded rectangle section, counter-clockwise. `bevel` is the corner radius;
 * `corner` the number of segments per corner (1 = a single chamfer facet).
 */
export function roundedRect(width: number, height: number, bevel: number, corner = 1): Vec2[] {
  const hw = width / 2
  const hh = height / 2
  const r = Math.max(0, Math.min(bevel, hw * 0.49, hh * 0.49))
  const centres: Vec2[] = [[hw - r, hh - r], [-hw + r, hh - r], [-hw + r, -hh + r], [hw - r, -hh + r]]
  const out: Vec2[] = []
  centres.forEach(([cx, cy], q) => {
    for (let k = 0; k <= corner; k += 1) {
      const a = (q + k / corner) * (Math.PI / 2)
      out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
  })
  return out
}

/** A bevelled beam from a to b. */
export function emitBeam(
  sink: Sink,
  a: Vec3,
  b: Vec3,
  width: number,
  height: number,
  bevel: number,
  options: { readonly up?: Vec3; readonly colour?: RGB; readonly transform?: Matrix4 } = {},
): void {
  emitTube(sink, roundedRect(width, height, bevel), [a, b], options)
}

/** Rounds the interior corners of a polyline with `steps` extra points each. */
export function roundPath(path: readonly Vec3[], radius: number, steps = 3): Vec3[] {
  if (path.length < 3 || radius <= 0) return [...path]
  const out: Vec3[] = [path[0]!]
  for (let i = 1; i < path.length - 1; i += 1) {
    const p = path[i]!
    const toPrev = sub(path[i - 1]!, p)
    const toNext = sub(path[i + 1]!, p)
    const r = Math.min(radius, length(toPrev) * 0.45, length(toNext) * 0.45)
    const a = add(p, scale(normalize(toPrev), r))
    const b = add(p, scale(normalize(toNext), r))
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps
      // Quadratic Bézier with the corner as the control point.
      const q = add(add(scale(a, (1 - t) * (1 - t)), scale(p, 2 * (1 - t) * t)), scale(b, t * t))
      out.push(q)
    }
  }
  out.push(path[path.length - 1]!)
  return out
}
