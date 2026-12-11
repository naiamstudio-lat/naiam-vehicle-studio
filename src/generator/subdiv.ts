/**
 * Catmull-Clark subdivision with semi-sharp creases and face groups.
 *
 * The body is authored as a coarse control cage: a few hundred quads whose
 * faces are tagged with the panel they belong to (bonnet, door, glass...) and
 * whose edges can be creased (shoulder line, sill, window frames). Each
 * subdivision step quadruples the faces, keeps every child face in its
 * parent's group, and turns a crease of sharpness s into two child edges of
 * sharpness s − 1, so a sharpness-2 crease stays crisp for two levels and
 * then softens: the semi-sharp creases of Pixar's OpenSubdiv, in miniature.
 *
 * Works on any closed or open polygon mesh; boundary edges behave as
 * infinitely sharp creases.
 */

export interface PolyMesh {
  /** x, y, z per vertex. */
  readonly positions: number[]
  /** Vertex indices per face, counter-clockwise seen from outside. */
  readonly faces: number[][]
  /** Group per face; children inherit it. */
  readonly groups: string[]
  /** Crease sharpness per edge, keyed by `edgeKey`. Missing = smooth. */
  readonly creases: Map<number, number>
}

const SHIFT = 1 << 21

export function edgeKey(a: number, b: number): number {
  return a < b ? a * SHIFT + b : b * SHIFT + a
}

export function subdivide(mesh: PolyMesh): PolyMesh {
  const P = mesh.positions
  const nv = P.length / 3

  // --- edges: endpoints and adjacent faces
  const edgeIndex = new Map<number, number>()
  const edgeA: number[] = []
  const edgeB: number[] = []
  const edgeFaces: number[][] = []
  const faceEdges: number[][] = []
  for (let f = 0; f < mesh.faces.length; f += 1) {
    const face = mesh.faces[f]!
    const list: number[] = []
    for (let k = 0; k < face.length; k += 1) {
      const a = face[k]!
      const b = face[(k + 1) % face.length]!
      const key = edgeKey(a, b)
      let e = edgeIndex.get(key)
      if (e === undefined) {
        e = edgeA.length
        edgeIndex.set(key, e)
        edgeA.push(a)
        edgeB.push(b)
        edgeFaces.push([])
      }
      edgeFaces[e]!.push(f)
      list.push(e)
    }
    faceEdges.push(list)
  }
  const ne = edgeA.length
  const sharpOf = (e: number): number => (edgeFaces[e]!.length < 2 ? Infinity : mesh.creases.get(edgeKey(edgeA[e]!, edgeB[e]!)) ?? 0)

  // --- face points
  const out: number[] = new Array((nv + ne + mesh.faces.length) * 3)
  const facePoint = new Float64Array(mesh.faces.length * 3)
  for (let f = 0; f < mesh.faces.length; f += 1) {
    const face = mesh.faces[f]!
    let x = 0, y = 0, z = 0
    for (const v of face) { x += P[v * 3]!; y += P[v * 3 + 1]!; z += P[v * 3 + 2]! }
    const n = face.length
    facePoint[f * 3] = x / n; facePoint[f * 3 + 1] = y / n; facePoint[f * 3 + 2] = z / n
    const o = (nv + ne + f) * 3
    out[o] = x / n; out[o + 1] = y / n; out[o + 2] = z / n
  }

  // --- edge points
  for (let e = 0; e < ne; e += 1) {
    const a = edgeA[e]!, b = edgeB[e]!
    const mx = (P[a * 3]! + P[b * 3]!) / 2, my = (P[a * 3 + 1]! + P[b * 3 + 1]!) / 2, mz = (P[a * 3 + 2]! + P[b * 3 + 2]!) / 2
    const s = sharpOf(e)
    let x = mx, y = my, z = mz
    if (s < 1) {
      const fs = edgeFaces[e]!
      let fx = 0, fy = 0, fz = 0
      for (const f of fs) { fx += facePoint[f * 3]!; fy += facePoint[f * 3 + 1]!; fz += facePoint[f * 3 + 2]! }
      fx /= fs.length; fy /= fs.length; fz /= fs.length
      const sx = (mx + fx) / 2, sy = (my + fy) / 2, sz = (mz + fz) / 2
      x = sx + (mx - sx) * s; y = sy + (my - sy) * s; z = sz + (mz - sz) * s
    }
    const o = (nv + e) * 3
    out[o] = x; out[o + 1] = y; out[o + 2] = z
  }

  // --- vertex points
  const vertEdges: number[][] = Array.from({ length: nv }, () => [])
  const vertFaces: number[][] = Array.from({ length: nv }, () => [])
  for (let e = 0; e < ne; e += 1) { vertEdges[edgeA[e]!]!.push(e); vertEdges[edgeB[e]!]!.push(e) }
  for (let f = 0; f < mesh.faces.length; f += 1) for (const v of mesh.faces[f]!) vertFaces[v]!.push(f)
  for (let v = 0; v < nv; v += 1) {
    const px = P[v * 3]!, py = P[v * 3 + 1]!, pz = P[v * 3 + 2]!
    const edges = vertEdges[v]!
    const faces = vertFaces[v]!
    const n = edges.length
    // Smooth rule.
    let qx = 0, qy = 0, qz = 0
    for (const f of faces) { qx += facePoint[f * 3]!; qy += facePoint[f * 3 + 1]!; qz += facePoint[f * 3 + 2]! }
    qx /= faces.length || 1; qy /= faces.length || 1; qz /= faces.length || 1
    let rx = 0, ry = 0, rz = 0
    for (const e of edges) {
      const a = edgeA[e]!, b = edgeB[e]!
      rx += (P[a * 3]! + P[b * 3]!) / 2; ry += (P[a * 3 + 1]! + P[b * 3 + 1]!) / 2; rz += (P[a * 3 + 2]! + P[b * 3 + 2]!) / 2
    }
    rx /= n || 1; ry /= n || 1; rz /= n || 1
    const smooth = n >= 3
      ? [(qx + 2 * rx + (n - 3) * px) / n, (qy + 2 * ry + (n - 3) * py) / n, (qz + 2 * rz + (n - 3) * pz) / n]
      : [px, py, pz]
    // Crease rule from the sharp edges at this vertex.
    const sharp: number[] = []
    let total = 0
    for (const e of edges) {
      const s = sharpOf(e)
      if (s > 0) { sharp.push(e); total += Math.min(s, 1e3) }
    }
    let x = smooth[0]!, y = smooth[1]!, z = smooth[2]!
    if (sharp.length >= 2) {
      let hard: number[]
      if (sharp.length === 2) {
        const o1 = edgeA[sharp[0]!] === v ? edgeB[sharp[0]!]! : edgeA[sharp[0]!]!
        const o2 = edgeA[sharp[1]!] === v ? edgeB[sharp[1]!]! : edgeA[sharp[1]!]!
        hard = [
          (6 * px + P[o1 * 3]! + P[o2 * 3]!) / 8,
          (6 * py + P[o1 * 3 + 1]! + P[o2 * 3 + 1]!) / 8,
          (6 * pz + P[o1 * 3 + 2]! + P[o2 * 3 + 2]!) / 8,
        ]
      } else {
        hard = [px, py, pz]
      }
      const k = Math.min(1, total / sharp.length)
      x = x + (hard[0]! - x) * k; y = y + (hard[1]! - y) * k; z = z + (hard[2]! - z) * k
    }
    out[v * 3] = x; out[v * 3 + 1] = y; out[v * 3 + 2] = z
  }

  // --- faces, groups and child creases
  const faces: number[][] = []
  const groups: string[] = []
  for (let f = 0; f < mesh.faces.length; f += 1) {
    const face = mesh.faces[f]!
    const fe = faceEdges[f]!
    const n = face.length
    for (let k = 0; k < n; k += 1) {
      const v = face[k]!
      const eNext = fe[k]!
      const ePrev = fe[(k - 1 + n) % n]!
      faces.push([v, nv + eNext, nv + ne + f, nv + ePrev])
      groups.push(mesh.groups[f]!)
    }
  }
  const creases = new Map<number, number>()
  for (let e = 0; e < ne; e += 1) {
    if (edgeFaces[e]!.length < 2) continue
    const s = mesh.creases.get(edgeKey(edgeA[e]!, edgeB[e]!)) ?? 0
    if (s <= 1) continue
    creases.set(edgeKey(edgeA[e]!, nv + e), s - 1)
    creases.set(edgeKey(nv + e, edgeB[e]!), s - 1)
  }
  return { positions: out, faces, groups, creases }
}

export function subdivideTimes(mesh: PolyMesh, levels: number): PolyMesh {
  let m = mesh
  for (let k = 0; k < levels; k += 1) m = subdivide(m)
  return m
}
