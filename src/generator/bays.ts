import type { BodyFrame } from './body.ts'
import { circle, emitBeam, emitTube, roundPath, type RGB, type SinkSet, type Vec3 } from './mesh.ts'
import type { LodLevel } from './spec.ts'

/**
 * What is under the bonnet and behind the boot lid.
 *
 * Front-engined cars get an engine bay under the bonnet: firewall, inner
 * wings, radiator support, strut towers, an engine with its cam cover and
 * intake, a radiator and fan, a battery, fluid reservoirs and hoses. The boot
 * gets a carpeted load floor, side trims and a spare-wheel well. A
 * mid-engined car swaps them: the engine sits behind the cabin under the rear
 * lid and the space under the bonnet is a carpeted front boot.
 *
 * Everything belongs to the body node, so it stays put when a lid opens. The
 * closed panels hide it, so LOD2 skips it and LOD1 keeps only the big shapes.
 */
export type EngineLayout = 'front' | 'mid'

interface Box {
  readonly s0: number
  readonly s1: number
  readonly floor: number
  readonly ceiling: number
  readonly half: number
  /** Half width of the opening at the skin: the ledges reach out to it. */
  readonly outer: number
}

const ALU: RGB = [0.78, 0.8, 0.82]
const CAST: RGB = [0.45, 0.46, 0.48]
const BLACK: RGB = [0.22, 0.22, 0.24]
const COOLANT: RGB = [0.95, 0.86, 0.7]
const WASHER: RGB = [0.45, 0.62, 0.95]
const CAP_YELLOW: RGB = [1, 0.82, 0.18]

export function buildBays(frame: BodyFrame, sinks: SinkSet, lod: LodLevel, layout: EngineLayout): void {
  if (lod === 2) return
  const front = frame.hood ? boxFor(frame, frame.hood.rearS + 0.04, frame.hood.frontS - 0.04, 0.05) : null
  const trunk = frame.trunk
  // The load space behind the rear seats, or under a lid behind the rear window.
  const rearLimit = trunk ? Math.min(trunk.kind === 'lid' ? frame.deckS - 0.02 : Math.max(frame.roofRearS + 0.05, frame.deckS + 0.05) - 0.02, trunk.frontS + 0.6) : 0
  const rear = trunk ? boxFor(frame, (trunk.kind === 'tailgate' ? frame.rearS + 0.1 : trunk.rearS + 0.04), rearLimit, 0.05) : null

  if (layout === 'mid') {
    if (rear) engine(frame, sinks, lod, rear, -1)
    if (front) cargo(frame, sinks, lod, front, false)
  } else {
    if (front) engine(frame, sinks, lod, front, 1)
    if (rear) cargo(frame, sinks, lod, rear, true, trunk?.kind === 'tailgate')
  }
}

/** The usable box between two stations: floor above the sill, ceiling under the panel. */
function boxFor(frame: BodyFrame, s0: number, s1: number, margin: number): Box | null {
  if (s1 - s0 < 0.3) return null
  const mid = (s0 + s1) / 2
  // Not the sill at mid: over a wheel arch that is the top of the arch.
  const floor = Math.min(frame.sill(s0), frame.sill(s1)) + 0.12
  const ceiling = Math.min(frame.top(s0), frame.top(s1), frame.top(mid)) - margin
  if (ceiling - floor < 0.15) return null
  // Inboard of the wheel wells, which sit at 62 % of the half width.
  const skin = Math.min(frame.halfWidth(s0), frame.halfWidth(s1), frame.halfWidth(mid))
  const half = skin * 0.6
  return { s0, s1, floor, ceiling, half, outer: skin - 0.03 }
}

/** A tub: floor, two side walls, and the two end walls. */
function tub(sinks: SinkSet, box: Box, channel: 'underbody' | 'interior', colour?: RGB, lowRear = false): void {
  const sink = sinks.get(`body|${channel}`)
  const { s0, s1, floor, ceiling, half, outer } = box
  const h = ceiling - floor
  const opts = colour ? { colour } : {}
  // Ledges (the tops of the inner wings) from the tub wall out to the skin,
  // so nothing past the tub shows the road.
  for (const side of [-1, 1]) {
    const x = side * (half + outer) / 2
    emitBeam(sink, [x, ceiling - 0.01, s0], [x, ceiling - 0.01, s1], outer - half + 0.02, 0.02, 0.005, opts)
  }
  emitBeam(sink, [0, floor, s0], [0, floor, s1], half * 2, 0.03, 0.01, opts)
  for (const x of [-half, half]) emitBeam(sink, [x, floor + h / 2, s0], [x, floor + h / 2, s1], 0.03, h, 0.01, opts)
  for (const s of [s0, s1]) {
    // Behind a tailgate the back wall is only the bumper's height: a load lip.
    const wall = lowRear && s === s0 ? Math.min(h, 0.18) : h
    emitBeam(sink, [-half, floor + wall / 2, s], [half, floor + wall / 2, s], 0.03, wall, 0.01, opts)
  }
}

/**
 * An engine bay in `box`. `facing` is +1 when the front of the car is at
 * box.s1 (front engine) and -1 for an engine behind the cabin, where the
 * radiator end sits at the back of the car.
 */
function engine(frame: BodyFrame, sinks: SinkSet, lod: LodLevel, box: Box, facing: 1 | -1): void {
  const { s0, s1, floor, ceiling, half } = box
  const under = sinks.get('body|underbody')
  const metal = sinks.get('body|brake')
  const trim = sinks.get('body|trim')
  const accent = sinks.get('body|caliper')
  const plastic = sinks.get('body|plate')
  const chrome = sinks.get('body|chrome')
  tub(sinks, box, 'underbody')

  const len = s1 - s0
  const mid = (s0 + s1) / 2
  const h = ceiling - floor
  // The radiator end and the firewall end.
  const nose = facing > 0 ? s1 : s0
  const wall = facing > 0 ? s0 : s1
  const toNose = (d: number): number => nose - facing * d
  const fromWall = (d: number): number => wall + facing * d

  // Engine: block, head, cam cover. Inline, sat a little behind the bay centre.
  const blockLen = Math.min(0.62, len * 0.5)
  const blockW = Math.min(0.48, half * 0.95)
  const bc = fromWall(Math.max(blockLen / 2 + 0.12, len * 0.42))
  const bA = bc - blockLen / 2
  const bB = bc + blockLen / 2
  const blockTop = floor + Math.min(h * 0.62, 0.42)
  emitBeam(metal, [0, (floor + 0.02 + blockTop) / 2, bA], [0, (floor + 0.02 + blockTop) / 2, bB], blockW, blockTop - floor - 0.02, 0.03, { colour: CAST })
  const headTop = Math.min(ceiling - 0.04, blockTop + 0.1)
  emitBeam(metal, [0, (blockTop + headTop) / 2, bA + 0.02], [0, (blockTop + headTop) / 2, bB - 0.02], blockW * 0.82, headTop - blockTop, 0.02, { colour: ALU })
  const coverTop = Math.min(ceiling - 0.015, headTop + 0.06)
  if (coverTop > headTop + 0.015) {
    emitBeam(accent, [0, (headTop + coverTop) / 2, bA + 0.05], [0, (headTop + coverTop) / 2, bB - 0.05], blockW * 0.62, coverTop - headTop, 0.025)
    if (lod === 0) {
      // Ribs and an oil filler cap on the cam cover.
      for (let k = 1; k <= 4; k += 1) {
        const s = bA + 0.05 + ((bB - bA - 0.1) * k) / 5
        emitBeam(accent, [-blockW * 0.28, coverTop, s], [blockW * 0.28, coverTop, s], 0.012, 0.012, 0.004, { colour: [0.8, 0.8, 0.8] })
      }
      emitTube(trim, circle(0.03, 10), [[blockW * 0.18, coverTop - 0.01, bc], [blockW * 0.18, coverTop + 0.02, bc]], { colour: BLACK })
    }
  }

  // Intake: a plenum along one side of the head with runners into it, and an
  // air box toward the nose with a duct to the plenum.
  const plenumX = -blockW * 0.52
  const plenumY = Math.min(ceiling - 0.05, headTop - 0.02)
  emitTube(metal, circle(0.045, lod === 0 ? 10 : 6), [[plenumX, plenumY, bA + 0.04], [plenumX, plenumY, bB - 0.04]], { colour: ALU })
  if (lod === 0) {
    for (let k = 0; k < 4; k += 1) {
      const s = bA + 0.08 + ((bB - bA - 0.16) * k) / 3
      emitTube(metal, circle(0.018, 6), roundPath([[plenumX, plenumY, s], [plenumX + 0.06, blockTop + 0.03, s], [-blockW * 0.2, blockTop + 0.03, s]], 0.03, 2), { colour: ALU, caps: false })
    }
  }
  // The end of the engine that faces the radiator.
  const noseEnd = facing > 0 ? bB : bA
  const boxS = toNose(0.24)
  const boxX = -Math.min(half - 0.16, blockW * 0.5 + 0.14)
  const boxTop = Math.min(ceiling - 0.03, floor + h * 0.85)
  emitBeam(trim, [boxX, boxTop - 0.08, boxS - 0.12], [boxX, boxTop - 0.08, boxS + 0.12], 0.24, 0.16, 0.03, { colour: BLACK })
  emitTube(under, circle(0.05, lod === 0 ? 10 : 6), roundPath([
    [boxX, boxTop - 0.08, boxS - facing * 0.12],
    [boxX, plenumY, noseEnd + facing * 0.08],
    [plenumX, plenumY, noseEnd - facing * 0.02],
  ], 0.06, 3), { caps: false })

  // Radiator with its fan shroud, across the nose end.
  const radS = toNose(0.07)
  const radH = Math.min(h * 0.8, 0.5)
  emitBeam(trim, [-half * 0.85, floor + 0.05 + radH / 2, radS], [half * 0.85, floor + 0.05 + radH / 2, radS], 0.05, radH, 0.01, { colour: [0.35, 0.36, 0.38] })
  emitTube(under, circle(Math.min(radH * 0.42, 0.2), lod === 0 ? 20 : 10), [[0, floor + 0.05 + radH / 2, radS - facing * 0.03], [0, floor + 0.05 + radH / 2, radS - facing * 0.09]])
  // Hoses from the radiator to the engine.
  if (lod === 0) {
    emitTube(under, circle(0.022, 6), roundPath([[half * 0.6, floor + 0.05 + radH * 0.85, radS - facing * 0.03], [blockW * 0.3, headTop - 0.02, noseEnd + facing * 0.06], [blockW * 0.2, headTop - 0.02, noseEnd - facing * 0.02]], 0.05, 2), { caps: false })
    emitTube(under, circle(0.022, 6), roundPath([[-half * 0.6, floor + 0.08, radS - facing * 0.03], [-blockW * 0.3, floor + 0.12, noseEnd + facing * 0.06], [-blockW * 0.3, floor + 0.12, noseEnd - facing * 0.02]], 0.05, 2), { caps: false })
  }

  // Strut towers, where the front wheels are (only in a front bay).
  if (facing > 0) {
    const axle = frame.axles.reduce((a, b) => (Math.abs(b.s - mid) < Math.abs(a.s - mid) ? b : a))
    if (axle.s > s0 + 0.1 && axle.s < s1 - 0.1) {
      for (const x of [-(half - 0.1), half - 0.1]) {
        const top = Math.min(ceiling - 0.03, floor + h * 0.88)
        emitTube(under, circle(0.085, lod === 0 ? 12 : 6), [[x, floor, axle.s], [x, top, axle.s]])
        if (lod === 0) emitTube(chrome, circle(0.03, 8), [[x, top, axle.s], [x, top + 0.02, axle.s]], { colour: CAST })
      }
    }
  }

  // Battery in one rear corner, reservoirs in the others.
  const side = half - 0.17
  const corner = fromWall(0.16)
  const batTop = Math.min(ceiling - 0.03, floor + 0.3)
  emitBeam(trim, [side, (floor + batTop) / 2, corner - 0.11], [side, (floor + batTop) / 2, corner + 0.11], 0.18, batTop - floor, 0.015, { colour: BLACK })
  if (lod === 0) {
    emitTube(accent, circle(0.014, 6), [[side + 0.05, batTop, corner - 0.06], [side + 0.05, batTop + 0.02, corner - 0.06]])
    emitTube(chrome, circle(0.014, 6), [[side - 0.05, batTop, corner - 0.06], [side - 0.05, batTop + 0.02, corner - 0.06]])
  }
  const reservoir = (x: number, s: number, colour: RGB, cap: RGB): void => {
    const top = Math.min(ceiling - 0.04, floor + h * 0.75)
    emitBeam(plastic, [x, (floor + 0.06 + top) / 2, s - 0.06], [x, (floor + 0.06 + top) / 2, s + 0.06], 0.12, top - floor - 0.06, 0.03, { colour })
    if (lod === 0) emitTube(plastic, circle(0.028, 8), [[x, top, s], [x, top + 0.03, s]], { colour: cap })
  }
  reservoir(-side, corner, COOLANT, BLACK)
  reservoir(-side + 0.02, fromWall(0.36) + facing * 0.02, [0.92, 0.9, 0.85], CAP_YELLOW)
  reservoir(side, toNose(0.25), WASHER, [0.25, 0.4, 0.9])
}

/** A carpeted load space; `spare` adds a spare-wheel well in the floor. */
function cargo(frame: BodyFrame, sinks: SinkSet, lod: LodLevel, box: Box, spare: boolean, gate = false): void {
  const carpet: RGB = [0.55, 0.55, 0.57]
  tub(sinks, box, 'interior', carpet, gate)
  if (lod !== 0) return
  const sink = sinks.get('body|interior')
  const { s0, s1, floor, half } = box
  // A pull strap at the lip.
  emitBeam(sinks.get('body|trim'), [0, floor + 0.02, s0 + 0.06], [0, floor + 0.02, s0 + 0.16], 0.04, 0.006, 0.002, { colour: BLACK })
  void sink
  // Tie-down loops in the corners.
  for (const x of [-half + 0.08, half - 0.08]) {
    for (const s of [s0 + 0.1, s1 - 0.1]) {
      emitTube(sinks.get('body|chrome'), circle(0.008, 5), roundPath([[x, floor + 0.06, s - 0.03], [x, floor + 0.09, s], [x, floor + 0.06, s + 0.03]], 0.02, 2), { caps: false })
    }
  }
  if (!spare) return
  // The spare: a tyre lying flat in its well, sunk into the load floor.
  const r = Math.min(0.3, half * 0.6, (s1 - s0) * 0.4)
  if (r < 0.15) return
  const c: Vec3 = [0, floor + 0.005, (s0 + s1) / 2]
  const ring: Vec3[] = []
  const n = 16
  for (let k = 0; k <= n; k += 1) {
    const a = (k / n) * Math.PI * 2
    ring.push([c[0] + Math.cos(a) * r * 0.78, c[1], c[2] + Math.sin(a) * r * 0.78])
  }
  emitTube(sinks.get('body|tyre'), circle(r * 0.2, 8), ring, { caps: false })
  emitTube(sinks.get('body|rim'), circle(r * 0.62, 16), [[c[0], c[1] - 0.01, c[2]], [c[0], c[1] + 0.035, c[2]]], { up: [0, 0, 1] })
  // The well's rim, a dark lip round the tyre.
  const lip: Vec3[] = ring.map((p) => [c[0] + (p[0] - c[0]) * 1.32, floor + 0.018, c[2] + (p[2] - c[2]) * 1.32])
  emitTube(sinks.get('body|underbody'), circle(0.015, 5), lip, { caps: false })
  void frame
}
