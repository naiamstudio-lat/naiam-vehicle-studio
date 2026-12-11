/**
 * One-dimensional curves: the side profile of a car is a handful of these.
 *
 * Monotone cubic (Fritsch–Carlson) interpolation is used rather than
 * Catmull–Rom because it never overshoots. A roofline that dips below its own
 * keypoints between the windshield and the rear window reads as a dented
 * roof, and a Catmull–Rom spline through a steep windshield does exactly that.
 */
export interface Key {
  readonly t: number
  readonly y: number
}

export interface Curve {
  (t: number): number
}

export function monotoneCurve(input: readonly Key[]): Curve {
  const keys = [...input].sort((a, b) => a.t - b.t)
  // Collapse coincident keys; the slope computation divides by the spacing.
  const pts: Key[] = []
  for (const key of keys) {
    const last = pts[pts.length - 1]
    if (last && key.t - last.t < 1e-6) pts[pts.length - 1] = { t: last.t, y: (last.y + key.y) / 2 }
    else pts.push(key)
  }
  const n = pts.length
  if (n === 0) return () => 0
  if (n === 1) return () => pts[0]!.y

  const delta: number[] = []
  for (let i = 0; i < n - 1; i += 1) {
    delta.push((pts[i + 1]!.y - pts[i]!.y) / (pts[i + 1]!.t - pts[i]!.t))
  }
  const slope: number[] = new Array<number>(n).fill(0)
  slope[0] = delta[0]!
  slope[n - 1] = delta[n - 2]!
  for (let i = 1; i < n - 1; i += 1) {
    const a = delta[i - 1]!
    const b = delta[i]!
    slope[i] = a * b <= 0 ? 0 : (a + b) / 2
  }
  for (let i = 0; i < n - 1; i += 1) {
    const d = delta[i]!
    if (d === 0) { slope[i] = 0; slope[i + 1] = 0; continue }
    const a = slope[i]! / d
    const b = slope[i + 1]! / d
    const h = a * a + b * b
    if (h > 9) {
      const k = 3 / Math.sqrt(h)
      slope[i] = k * a * d
      slope[i + 1] = k * b * d
    }
  }

  return (t: number): number => {
    if (t <= pts[0]!.t) return pts[0]!.y
    if (t >= pts[n - 1]!.t) return pts[n - 1]!.y
    let lo = 0
    let hi = n - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (pts[mid]!.t <= t) lo = mid
      else hi = mid
    }
    const p0 = pts[lo]!
    const p1 = pts[hi]!
    const h = p1.t - p0.t
    const s = (t - p0.t) / h
    const s2 = s * s
    const s3 = s2 * s
    return (2 * s3 - 3 * s2 + 1) * p0.y
      + (s3 - 2 * s2 + s) * h * slope[lo]!
      + (-2 * s3 + 3 * s2) * p1.y
      + (s3 - s2) * h * slope[hi]!
  }
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1)
  return t * t * (3 - 2 * t)
}
