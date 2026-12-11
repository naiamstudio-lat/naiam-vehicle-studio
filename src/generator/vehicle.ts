import {
  type AnimationClip,
  Box3,
  type BufferGeometry,
  Group,
  LOD,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Vector3,
} from 'three'

import { type BodyFrame, buildBody, type Openable } from './body.ts'
import { cageFor } from './cageAsset.ts'
import { buildCollider, type VehicleCollider } from './collider.ts'
import { clamp } from './curve.ts'
import { buildBays } from './bays.ts'
import { buildInterior, type SteeringRig } from './interior.ts'
import { applyPaint, type Channel, CHANNELS, createMaterials, disposeMaterials, type VehicleMaterials } from './materials.ts'
import { circle, emitBeam, emitTube, SinkSet, type Vec3 } from './mesh.ts'
import { applyModSpecs, MODS, modParams } from './mods.ts'
import { createRandom } from './random.ts'
import { createRig, rigAnimations, type RigTag, type VehicleRig } from './rig.ts'
import type { LodLevel, PaintSpec, VehicleSpec } from './spec.ts'
import { buildWheel, type WheelGeometry } from './wheel.ts'

export type WheelId = 'FL' | 'FR' | 'RL' | 'RR'

export interface WheelInfo {
  readonly id: WheelId
  readonly axle: 'front' | 'rear'
  readonly side: 'left' | 'right'
  /** Hub centre in vehicle space. */
  readonly position: Vector3
  readonly radius: number
  readonly width: number
  readonly steer: boolean
  readonly drive: boolean
}

export interface LodInfo {
  readonly level: LodLevel
  readonly group: Group
  readonly triangles: number
  readonly meshes: number
}

export interface Vehicle {
  /** The spec as built, after every mod has had its say. */
  readonly spec: VehicleSpec
  /** The spec as requested. */
  readonly source: VehicleSpec
  /** Root to add to a scene. Holds `lod`. */
  readonly group: Group
  /** three.js LOD switching between the generated levels by distance. */
  readonly lod: LOD
  readonly lods: readonly LodInfo[]
  readonly wheels: readonly WheelInfo[]
  readonly collider: VehicleCollider
  /** Bounds of the most detailed level, doors shut. */
  readonly bounds: Box3
  readonly materials: VehicleMaterials
  readonly rig: VehicleRig
  /** glTF-ready clips: `open_<part>` per opening panel and `wheels_roll`. */
  readonly animations: readonly AnimationClip[]
  /** Updates colours and finishes in place. Two-tone and livery layout need a rebuild. */
  setPaint(paint: PaintSpec): void
  dispose(): void
}

export interface GenerateOptions {
  /** Levels to build. Default: all three. */
  readonly lods?: readonly LodLevel[]
  readonly interior?: boolean
  /**
   * Body skin construction. 'cage' is the subdivision surface, 'loft' the
   * older lofted bands. Default: the cage for the styles that have one.
   */
  readonly skin?: 'loft' | 'cage'
  /** LOD switch distances in metres, scaled by vehicle length / 4.5 m. */
  readonly lodDistances?: readonly [number, number, number]
  /**
   * Materials to reuse instead of creating new ones: repainted for this spec
   * and left alone by `dispose()`. An editor rebuilding the car many times a
   * second passes the same set so the renderer never compiles new shaders.
   */
  readonly materials?: VehicleMaterials
}

const LOD_SUFFIX = (level: LodLevel): string => (level === 0 ? '' : `_LOD${level}`)

/** Clamps a resolved spec into ranges the generator can build without breaking. */
export function sanitizeSpec(spec: VehicleSpec): VehicleSpec {
  const b = spec.body
  const w = spec.wheels
  const minRide = -(b.archGap - 0.012)
  const hood = Math.max(b.hoodHeight, b.sill + 0.15)
  return {
    ...spec,
    body: {
      ...b,
      length: clamp(b.length, 2, 8),
      width: clamp(b.width, 1.2, 2.6),
      sill: clamp(b.sill, 0.05, 1),
      hoodHeight: hood,
      noseHeight: clamp(b.noseHeight, b.sill + 0.1, hood),
      roofHeight: Math.max(b.roofHeight, hood),
      deckHeight: Math.max(b.deckHeight, b.sill + 0.12),
      tailHeight: Math.max(b.tailHeight, b.sill + 0.1),
      tumblehome: clamp(b.tumblehome, 0, 0.45),
      greenhouseWidth: clamp(b.greenhouseWidth, 0.6, 1),
      sideBulge: clamp(b.sideBulge, 0, 1),
      archGap: clamp(b.archGap, 0.015, 0.2),
      flare: clamp(b.flare, 0, 0.2),
    },
    wheels: {
      ...w,
      radius: clamp(w.radius, 0.18, 0.7),
      width: clamp(w.width, 0.1, 0.45),
      rimRatio: clamp(w.rimRatio, 0.45, 0.82),
      spokes: Math.round(clamp(w.spokes, 3, 12)),
      camber: clamp(w.camber, -0.2, 0.1),
    },
    chassis: {
      ...spec.chassis,
      wheelbase: clamp(spec.chassis.wheelbase, 1.5, 6),
      track: clamp(spec.chassis.track, 0.6, 1.1),
      rideHeight: clamp(spec.chassis.rideHeight, minRide, 0.4),
    },
  }
}

interface NodeInfo {
  pivot: Vec3
  parent?: string
  basis?: Quaternion
  tag?: RigTag
}

/** Generates a vehicle. Pure: the same spec gives the same geometry, byte for byte. */
export function generateVehicle(source: VehicleSpec, options: GenerateOptions = {}): Vehicle {
  const spec = sanitizeSpec(applyModSpecs(source))
  const levels = [...new Set(options.lods ?? [0, 1, 2])].sort() as LodLevel[]
  if (levels.length === 0) throw new Error('generateVehicle: at least one LOD level is required')
  const shared = options.materials
  const materials = shared ?? createMaterials(spec.paint)
  if (shared) applyPaint(shared, spec.paint)

  const L = spec.body.length
  const frontAxleS = L / 2 - spec.chassis.frontOverhang
  const rearAxleS = frontAxleS - spec.chassis.wheelbase
  const R = spec.wheels.radius
  const trackHalf = (spec.body.width * spec.chassis.track) / 2 + spec.wheels.offset
  const drive = spec.chassis.drive
  // A cambered wheel leans on the edge of its tread, so the hub comes down
  // until that edge, not the centre line, touches the ground.
  const camber = Math.abs(spec.wheels.camber)
  const hubY = R * Math.cos(camber) + spec.wheels.width * 0.43 * Math.sin(camber)

  const wheelInfos: WheelInfo[] = (['FL', 'FR', 'RL', 'RR'] as const).map((id) => {
    const front = id[0] === 'F'
    const left = id[1] === 'L'
    return {
      id,
      axle: front ? 'front' : 'rear',
      side: left ? 'left' : 'right',
      position: new Vector3(left ? trackHalf : -trackHalf, hubY, front ? frontAxleS : rearAxleS),
      radius: R,
      width: spec.wheels.width,
      steer: front,
      drive: drive === 'awd' || (drive === 'fwd' ? front : !front),
    }
  })

  const lod = new LOD()
  lod.name = 'vehicle_lod'
  const lodInfos: LodInfo[] = []
  const geometries: BufferGeometry[] = []
  let frame0: BodyFrame | undefined

  const scaleD = L / 4.5
  const distances = options.lodDistances ?? [0, 22, 60]

  for (const level of levels) {
    const { group, frame } = buildLevel(level)
    frame0 ??= frame
    let triangles = 0
    let meshes = 0
    group.traverse((o) => {
      if (!(o instanceof Mesh)) return
      meshes += 1
      const index = o.geometry.getIndex()
      triangles += (index ? index.count : o.geometry.getAttribute('position').count) / 3
    })
    lod.addLevel(group, distances[level] * scaleD)
    lodInfos.push({ level, group, triangles, meshes })
  }

  const group = new Group()
  group.name = `vehicle_${spec.style}`
  group.add(lod)
  group.userData.vehicleGenerator = { spec: source }

  const rig = createRig(group)
  const animations = rigAnimations(lodInfos[0]!.group)

  // Collider from the coarsest level available — hull input size does not
  // need hero detail.
  const coarse = lodInfos[lodInfos.length - 1]!.group
  const f = frame0!
  const collider = buildCollider(coarse, {
    lowY: f.sill(0),
    beltY: f.belt((f.cowlS + f.deckS) / 2),
    frontS: f.cowlS,
    rearS: Math.max(f.roofRearS, f.deckS),
  })

  const bounds = new Box3().setFromObject(lodInfos[0]!.group)

  let disposed = false
  return {
    spec,
    source,
    group,
    lod,
    lods: lodInfos,
    wheels: wheelInfos,
    collider,
    bounds,
    materials,
    rig,
    animations,
    setPaint(paint) {
      applyPaint(materials, paint)
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const g of geometries) g.dispose()
      collider.hull.dispose()
      if (!shared) disposeMaterials(materials)
    },
  }

  /* ------------------------------------------------------------ one level */

  function buildLevel(level: LodLevel): { group: Group; frame: BodyFrame } {
    const sinks = new SinkSet()
    const nodes = new Map<string, NodeInfo>()
    const parents = new Map<string, string>()

    const frame = buildBody({
      body: spec.body,
      paint: spec.paint,
      axles: [{ s: frontAxleS, radius: R }, { s: rearAxleS, radius: R }],
      ride: spec.chassis.rideHeight,
      lod: level,
      flare: 0,
      skin: options.skin ?? (cageFor(spec.style) ? 'cage' : 'loft'),
      style: spec.style,
    }, sinks)

    nodes.set('body', { pivot: [0, 0, 0] })
    for (const o of frame.openables) nodes.set(o.part, openableNode(o))

    let steering: SteeringRig | null = null
    if (options.interior !== false) steering = buildInterior(frame, sinks, level)

    buildChassisExtras(frame, sinks, level)

    const random = createRandom(spec.seed * 7919 + level)
    for (const mod of spec.mods) {
      const def = MODS[mod.kind]
      if (!def?.build) continue
      def.build({
        frame,
        spec,
        sinks,
        lod: level,
        random,
        trackHalf,
        attach: (node, parent) => parents.set(node, parent),
      }, modParams(mod))
    }

    const group = new Group()
    group.name = `LOD${level}`

    // Create nodes for every sink owner, in dependency order: parents first.
    const owners = new Set<string>()
    for (const key of sinks.map.keys()) owners.add(key.split('|')[0]!)
    for (const owner of owners) {
      if (nodes.has(owner)) continue
      if (owner === 'steering' && steering) {
        nodes.set(owner, {
          pivot: steering.pivot,
          basis: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
            new Vector3(1, 0, 0),
            new Vector3(0, Math.cos(steering.tilt), Math.sin(steering.tilt)),
            new Vector3(0, -Math.sin(steering.tilt), Math.cos(steering.tilt)),
          )),
          tag: { role: 'steeringWheel', ratio: 13 },
        })
        continue
      }
      const parent = parents.get(owner)
      if (parent && nodes.has(parent)) nodes.set(owner, { pivot: nodes.get(parent)!.pivot, parent })
      else nodes.set(owner, { pivot: [0, 0, 0] })
    }

    const objects = new Map<string, Object3D>()
    const suffix = LOD_SUFFIX(level)
    const nodeFor = (name: string): Object3D => {
      const existing = objects.get(name)
      if (existing) return existing
      const info = nodes.get(name) ?? { pivot: [0, 0, 0] as Vec3 }
      const parentObject = info.parent ? nodeFor(info.parent) : group
      const parentPivot = info.parent ? (nodes.get(info.parent)?.pivot ?? [0, 0, 0]) : [0, 0, 0]
      let object: Object3D
      if (name === 'steering' && info.basis) {
        // Column node carries the tilt; the wheel node under it only spins.
        const column = new Object3D()
        column.name = `steering_column${suffix}`
        column.position.set(info.pivot[0], info.pivot[1], info.pivot[2])
        column.quaternion.copy(info.basis)
        parentObject.add(column)
        object = new Object3D()
        object.name = `steering_wheel${suffix}`
        column.add(object)
      } else {
        object = new Object3D()
        object.name = `${name}${suffix}`
        object.position.set(info.pivot[0] - parentPivot[0]!, info.pivot[1] - parentPivot[1]!, info.pivot[2] - parentPivot[2]!)
        parentObject.add(object)
      }
      if (info.tag) object.userData.vehicleGenerator = info.tag
      objects.set(name, object)
      return object
    }

    for (const [key, sink] of sinks.map) {
      if (sink.triangleCount === 0) continue
      const [owner, channel] = key.split('|') as [string, Channel]
      if (!CHANNELS.includes(channel)) throw new Error(`unknown channel ${channel}`)
      const info = nodes.get(owner) ?? { pivot: [0, 0, 0] as Vec3 }
      const geometry = sink.toGeometry()
      const toLocal = new Matrix4().compose(
        new Vector3(...info.pivot),
        info.basis ?? new Quaternion(),
        new Vector3(1, 1, 1),
      ).invert()
      geometry.applyMatrix4(toLocal)
      geometries.push(geometry)
      const mesh = new Mesh(geometry, materials[channel])
      mesh.name = `${owner === 'steering' ? 'steering_wheel' : owner}_${channel}${suffix}`
      mesh.castShadow = channel !== 'glass'
      // Glass after everything opaque, so whatever is behind it is already drawn.
      if (channel === 'glass') mesh.renderOrder = 2
      mesh.receiveShadow = true
      nodeFor(owner).add(mesh)
    }

    // Wheels: one geometry per axle spec, shared by both sides.
    const wheelGeometry: WheelGeometry = buildWheel(spec.wheels, level)
    for (const g of [...wheelGeometry.spin.values(), ...wheelGeometry.fixed.values()]) geometries.push(g)
    for (const info of wheelInfos) {
      const left = info.side === 'left'
      const steer = new Object3D()
      steer.name = `wheel_${info.id}${suffix}`
      steer.position.copy(info.position)
      steer.userData.vehicleGenerator = {
        role: 'wheel', id: info.id, steer: info.steer, drive: info.drive, radius: info.radius, width: info.width,
      } satisfies RigTag
      const camber = new Object3D()
      camber.name = `wheel_${info.id}_camber${suffix}`
      // Negative camber tilts the top of each wheel toward the car's centre.
      camber.rotation.z = left ? -spec.wheels.camber : spec.wheels.camber
      camber.userData.vehicleGenerator = { role: 'wheelCamber', id: info.id } satisfies RigTag
      const spin = new Object3D()
      spin.name = `wheel_${info.id}_spin${suffix}`
      spin.userData.vehicleGenerator = { role: 'wheelSpin', id: info.id } satisfies RigTag
      steer.add(camber)
      camber.add(spin)
      for (const [channel, geometry] of wheelGeometry.spin) {
        const mesh = new Mesh(geometry, materials[channel])
        mesh.name = `wheel_${info.id}_${channel}${suffix}`
        if (!left) mesh.rotation.y = Math.PI
        mesh.castShadow = true
        mesh.receiveShadow = true
        spin.add(mesh)
      }
      for (const [channel, geometry] of wheelGeometry.fixed) {
        const mesh = new Mesh(geometry, materials[channel])
        mesh.name = `wheel_${info.id}_${channel}${suffix}`
        if (!left) mesh.rotation.y = Math.PI
        camber.add(mesh)
      }
      group.add(steer)
    }

    return { group, frame }
  }

  function openableNode(o: Openable): NodeInfo {
    return { pivot: o.pivot, tag: { role: 'openable', part: o.part, axis: o.axis, openAngle: o.openAngle } }
  }

  /** Engine bay, chassis rails, cargo module: the parts that are not lofted. */
  function buildChassisExtras(frame: BodyFrame, sinks: SinkSet, level: LodLevel): void {
    const under = sinks.get('body|underbody')
    buildBays(frame, sinks, level, spec.style === 'supercar' ? 'mid' : 'front')

    const cargo = spec.cargo
    if (cargo.type === 'none' || cargo.length <= 0) return
    const start = frame.rearS - 0.12
    const end = start - cargo.length
    const floor = R * 2 + 0.12 + spec.chassis.rideHeight
    const w = spec.body.width / 2
    // Chassis rails from under the cab to the end of the load bed.
    for (const x of [-w * 0.38, w * 0.38]) {
      emitBeam(under, [x, floor - 0.2, frame.frontS - 0.4], [x, floor - 0.2, end + 0.2], 0.1, 0.22, 0.02)
    }
    const paint = sinks.get('cargo|paint')
    const trim = sinks.get('cargo|trim')
    emitBeam(trim, [0, floor - 0.04, start], [0, floor - 0.04, end], w * 2, 0.08, 0.02)
    if (cargo.type === 'box') {
      const h = cargo.height
      emitBeam(paint, [0, floor + h / 2, start - 0.02], [0, floor + h / 2, end + 0.02], w * 2, h, 0.05)
      // Door seams and hinge bars on the back.
      if (level < 2) {
        emitBeam(trim, [0.004, floor + h / 2, end + 0.01], [0.004, floor + h / 2, end - 0.004], 0.012, h * 0.94, 0.002)
        for (const x of [-w * 0.6, w * 0.6]) {
          for (const y of [0.2, 0.5, 0.8]) {
            emitBeam(sinks.get('cargo|chrome'), [x - 0.1, floor + h * y, end - 0.006], [x + 0.1, floor + h * y, end - 0.006], 0.03, 0.012, 0.004, { up: [0, 1, 0] })
          }
        }
      }
    } else {
      const side = 0.35
      for (const x of [-w + 0.03, w - 0.03]) {
        emitBeam(paint, [x, floor + side / 2, start], [x, floor + side / 2, end], 0.05, side, 0.015)
      }
      emitBeam(paint, [-w + 0.03, floor + side / 2, end + 0.025], [w - 0.03, floor + side / 2, end + 0.025], 0.05, side, 0.015)
      emitBeam(paint, [-w + 0.03, floor + 0.5, start - 0.03], [w - 0.03, floor + 0.5, start - 0.03], 0.06, 1, 0.015)
    }
    // Rear lamps on the cargo sill.
    for (const x of [-w * 0.8, w * 0.8]) {
      emitBeam(sinks.get('cargo|lightTail'), [x - 0.12, floor - 0.12, end + 0.01], [x + 0.12, floor - 0.12, end + 0.01], 0.03, 0.08, 0.01, { up: [0, 1, 0] })
    }
  }
}

export type { BodyFrame }
