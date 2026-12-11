import {
  AnimationClip,
  Euler,
  type Material,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from 'three'

/**
 * The rig: everything that moves, found by NAME and by `userData.vehicleGenerator` tags.
 *
 * The rig never holds references handed over at build time. It walks a node
 * tree and reads the tags, which is the whole point: a GLB exported from here
 * and loaded back into a game is the same tree with the same tags (glTF keeps
 * `userData` as `extras`), so `createRig(gltf.scene)` drives the imported car
 * exactly like the one that was generated in memory.
 *
 * Every moving node rotates about its own origin. The origins were placed at
 * the hinges and axles when the vehicle was built, so opening a door is a
 * single rotation — no pivot maths at runtime, in this rig or in anyone
 * else's engine.
 */

export type OpenablePart = 'doorFL' | 'doorFR' | 'doorRL' | 'doorRR' | 'hood' | 'trunk'

export type RigTag =
  | { readonly role: 'wheel'; readonly id: string; readonly steer: boolean; readonly drive: boolean; readonly radius: number; readonly width: number }
  | { readonly role: 'wheelCamber'; readonly id: string }
  | { readonly role: 'wheelSpin'; readonly id: string }
  | { readonly role: 'openable'; readonly part: OpenablePart; readonly axis: 'x' | 'y'; readonly openAngle: number }
  | { readonly role: 'steeringWheel'; readonly ratio: number }

export const tagOf = (object: Object3D): RigTag | undefined =>
  (object.userData as { vehicleGenerator?: RigTag }).vehicleGenerator

export interface VehicleRig {
  /** Front-wheel steering angle in radians, positive to the left. Also turns the steering wheel. */
  setSteer(angle: number): void
  getSteer(): number
  /** Absolute wheel rotation about the axles (radians, positive rolls forward). */
  setWheelSpin(angle: number): void
  getWheelSpin(): number
  /** Opens a door, the bonnet or the boot: 0 = shut, 1 = fully open. */
  open(part: OpenablePart, amount: number): void
  openAmount(part: OpenablePart): number
  readonly openables: readonly OpenablePart[]
  setBrake(on: boolean): void
  setHeadlights(on: boolean): void
  /** Rolls the wheels for a vehicle moving at `speed` m/s for `dt` seconds. */
  update(dt: number, speed: number): void
  /**
   * Leans the sprung body on its suspension: roll (radians, positive leans
   * right), pitch (positive dips the nose) and heave (metres). The wheels stay
   * on the ground; everything else tilts about a point at axle height.
   */
  setBodyPose(roll: number, pitch: number, heave?: number): void
  /** Wheel ids with their hub positions, radii and flags. */
  readonly wheels: readonly RigWheel[]
}

export interface RigWheel {
  readonly id: string
  readonly steer: boolean
  readonly drive: boolean
  readonly radius: number
  readonly width: number
  /** Hub centre in the rig root's space. */
  readonly position: Vector3
}

export function createRig(root: Object3D): VehicleRig {
  const wheelNodes = new Map<string, Object3D[]>()
  const spinNodes: Object3D[] = []
  const openNodes = new Map<OpenablePart, { nodes: Object3D[]; axis: 'x' | 'y'; angle: number }>()
  const steeringWheels: { node: Object3D; ratio: number }[] = []
  const wheels = new Map<string, RigWheel>()
  const heads = new Set<MeshStandardMaterial>()
  const tails = new Set<MeshStandardMaterial>()

  root.updateMatrixWorld(true)
  const rootInverse = root.matrixWorld.clone().invert()
  root.traverse((object) => {
    const tag = tagOf(object)
    if (object instanceof Mesh) {
      const list = (Array.isArray(object.material) ? object.material : [object.material]) as Material[]
      for (const m of list) {
        if (m.name.includes('light-head')) heads.add(m as MeshStandardMaterial)
        if (m.name.includes('light-tail')) tails.add(m as MeshStandardMaterial)
      }
    }
    if (!tag) return
    switch (tag.role) {
      case 'wheel': {
        const list = wheelNodes.get(tag.id) ?? []
        list.push(object)
        wheelNodes.set(tag.id, list)
        if (!wheels.has(tag.id)) {
          const position = new Vector3().setFromMatrixPosition(object.matrixWorld).applyMatrix4(rootInverse)
          wheels.set(tag.id, { id: tag.id, steer: tag.steer, drive: tag.drive, radius: tag.radius, width: tag.width, position })
        }
        break
      }
      case 'wheelSpin':
        spinNodes.push(object)
        break
      case 'openable': {
        const entry = openNodes.get(tag.part) ?? { nodes: [], axis: tag.axis, angle: tag.openAngle }
        entry.nodes.push(object)
        openNodes.set(tag.part, entry)
        break
      }
      case 'steeringWheel':
        steeringWheels.push({ node: object, ratio: tag.ratio })
        break
      default:
        break
    }
  })

  // Ackermann geometry from where the wheels actually are.
  const list = [...wheels.values()]
  const front = list.filter((w) => w.steer)
  const rear = list.filter((w) => !w.steer)
  const avg = (ws: RigWheel[], f: (w: RigWheel) => number): number => ws.reduce((s, w) => s + f(w), 0) / Math.max(1, ws.length)
  const wheelbase = front.length && rear.length ? Math.abs(avg(front, (w) => w.position.z) - avg(rear, (w) => w.position.z)) : 2.7
  const track = front.length >= 2 ? Math.abs(front[0]!.position.x - front[1]!.position.x) : 1.5

  // The sprung mass: every sibling of a wheel node that is not a wheel.
  const sprung: { node: Object3D; position: Vector3; quaternion: Quaternion }[] = []
  const parents = new Set<Object3D>()
  for (const nodes of wheelNodes.values()) for (const n of nodes) if (n.parent) parents.add(n.parent)
  for (const parent of parents) {
    for (const child of parent.children) {
      const tag = tagOf(child)
      if (tag && (tag.role === 'wheel' || tag.role === 'wheelCamber' || tag.role === 'wheelSpin')) continue
      sprung.push({ node: child, position: child.position.clone(), quaternion: child.quaternion.clone() })
    }
  }
  const openByNode = new Map<Object3D, { axis: 'x' | 'y'; angle: number; part: OpenablePart }>()
  for (const [part, entry] of openNodes) for (const n of entry.nodes) openByNode.set(n, { axis: entry.axis, angle: entry.angle, part })
  const pose = new Quaternion()
  let heaveY = 0
  const pivotY = [...wheels.values()][0]?.radius ?? 0.33
  const tmpQ = new Quaternion()
  const tmpV = new Vector3()
  const axisX = new Vector3(1, 0, 0)
  const axisY = new Vector3(0, 1, 0)
  const applySprung = (): void => {
    for (const s of sprung) {
      tmpV.copy(s.position).sub(new Vector3(0, pivotY, 0)).applyQuaternion(pose).add(new Vector3(0, pivotY + heaveY, 0))
      s.node.position.copy(tmpV)
      s.node.quaternion.copy(pose).multiply(s.quaternion)
      const open = openByNode.get(s.node)
      if (open) {
        const t = openState.get(open.part) ?? 0
        s.node.quaternion.multiply(tmpQ.setFromAxisAngle(open.axis === 'x' ? axisX : axisY, open.angle * t))
      }
    }
  }

  let steer = 0
  let spin = 0
  const openState = new Map<OpenablePart, number>()
  let brake = false
  let head = false
  const applyLights = (): void => {
    for (const m of heads) m.emissiveIntensity = head ? 2.4 : 0
    for (const m of tails) m.emissiveIntensity = brake ? 3 : head ? 0.9 : 0.25
  }

  return {
    wheels: list,
    openables: [...openNodes.keys()],
    setSteer(angle) {
      steer = angle
      const t = Math.tan(Math.abs(angle))
      for (const [id, nodes] of wheelNodes) {
        const info = wheels.get(id)
        if (!info?.steer) continue
        let a = angle
        if (t > 1e-6) {
          // Inner wheel turns tighter than the outer one.
          const r = wheelbase / t
          const left = info.position.x > 0
          const inner = (angle > 0) === left
          a = Math.sign(angle) * Math.atan(wheelbase / (r + (inner ? -track / 2 : track / 2)))
        }
        for (const node of nodes) node.rotation.y = a
      }
      for (const { node, ratio } of steeringWheels) node.rotation.z = -angle * ratio
    },
    getSteer: () => steer,
    setWheelSpin(angle) {
      spin = angle
      for (const node of spinNodes) node.rotation.x = angle
    },
    getWheelSpin: () => spin,
    open(part, amount) {
      const entry = openNodes.get(part)
      if (!entry) return
      const t = Math.min(1, Math.max(0, amount))
      openState.set(part, t)
      for (const node of entry.nodes) {
        if (openByNode.has(node) && sprung.some((s) => s.node === node)) continue
        node.rotation[entry.axis] = entry.angle * t
      }
      applySprung()
    },
    openAmount: (part) => openState.get(part) ?? 0,
    setBrake(on) { brake = on; applyLights() },
    setHeadlights(on) { head = on; applyLights() },
    update(dt, speed) {
      const radius = list[0]?.radius ?? 0.33
      this.setWheelSpin(spin + (speed * dt) / radius)
    },
    setBodyPose(roll, pitch, heave = 0) {
      // Positive pitch dips the nose (+Z), so it is a negative turn about +X.
      pose.setFromEuler(new Euler(-pitch, 0, -roll, 'XZY'))
      heaveY = heave
      applySprung()
    },
  }
}

/**
 * glTF animation clips for everything that opens, plus one wheel revolution.
 * Track names use node names, which is how glTF addresses animation targets,
 * so the clips survive export as long as the names do.
 */
export function rigAnimations(root: Object3D): AnimationClip[] {
  const clips: AnimationClip[] = []
  const seen = new Set<string>()
  const spinTracks: QuaternionKeyframeTrack[] = []
  root.traverse((object) => {
    const tag = tagOf(object)
    if (!tag) return
    if (tag.role === 'openable' && !seen.has(object.name)) {
      seen.add(object.name)
      const axis = tag.axis === 'x' ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)
      const closed = new Quaternion()
      const open = new Quaternion().setFromAxisAngle(axis, tag.openAngle)
      clips.push(new AnimationClip(`open_${object.name}`, 1, [
        new QuaternionKeyframeTrack(`${object.name}.quaternion`, [0, 1], [...closed.toArray(), ...open.toArray()]),
      ]))
    }
    if (tag.role === 'wheelSpin') {
      const values: number[] = []
      const times: number[] = []
      for (let k = 0; k <= 4; k += 1) {
        times.push(k / 4)
        values.push(...new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (k / 4) * Math.PI * 2).toArray())
      }
      spinTracks.push(new QuaternionKeyframeTrack(`${object.name}.quaternion`, times, values))
    }
  })
  if (spinTracks.length) clips.push(new AnimationClip('wheels_roll', 1, spinTracks))
  return clips
}
