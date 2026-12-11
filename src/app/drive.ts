import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  type Texture,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RenderPipeline,
  Scene,
  Vector3,
  type WebGPURenderer,
} from 'three/webgpu'
import { pass, uniform } from 'three/tsl'
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

import { createRandom, createRig, generateVehicle, randomSpec, type Vehicle, type VehicleRig, type VehicleSpec } from '../generator/index.ts'

/** A built world, kept between plays: the static scenery and its centre line. */
interface World {
  readonly group: Group
  readonly curve: CatmullRomCurve3
  readonly length: number
  readonly table: Float32Array
  readonly step: number
  readonly sky: Color
  readonly disposables: { dispose(): void }[]
}

export interface DriveProgress {
  /** 0 to 1. */
  readonly done: number
  readonly label: string
}

/** Lets the browser paint between heavy steps, so a progress bar moves. */
const yieldToUi = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const wheelbaseOf = (v: Vehicle): number => Math.abs(v.wheels[0]!.position.z - v.wheels[2]!.position.z)

/**
 * Play mode: the current vehicle driving laps of a generated world.
 *
 * Two worlds. A CIRCUIT is a closed race track with red-and-white kerbs and
 * steel barriers; TRAFFIC is a four-lane ring road with pavements, buildings,
 * street lights and a dozen other generated cars sharing it.
 *
 * Every car follows the centre line of a closed spline at a lateral offset.
 * Speed comes from curvature (the tighter the bend, the slower), steering from
 * curvature through the wheelbase, body roll and pitch from the lateral and
 * longitudinal acceleration. Wheels roll at exactly the rate the car moves.
 *
 * The camera runs a small set of shots — chase, low front, tracking side,
 * helicopter, wheel arch — and moves between them with heavy damping, cutting
 * now and then. Drag to orbit the car while it drives; let go and the
 * director takes over again.
 */
export type DriveWorld = 'circuit' | 'traffic'

interface Agent {
  /** The car's root; traffic shares geometry and materials between clones. */
  group: Object3D
  rig: VehicleRig
  wheelbase: number
  s: number
  speed: number
  lane: number
  direction: 1 | -1
  maxSpeed: number
  lastSpeed: number
  roll: number
  pitch: number
}

type Shot = 'chase' | 'low' | 'side' | 'heli' | 'wheel' | 'front'

export class Drive {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(34, 1, 0.1, 2000)
  readonly controls: OrbitControls
  world: DriveWorld = 'circuit'
  #renderer: WebGPURenderer
  #content = new Group()
  #actors = new Group()
  #curve!: CatmullRomCurve3
  #length = 1
  #table: Float32Array = new Float32Array(0)
  #step = 0.5
  #worlds = new Map<string, World>()
  #vehicles: Vehicle[] = []
  #frameTimes: number[] = []
  #savedPixelRatio = 1
  #player: Agent | null = null
  #traffic: Agent[] = []
  #sun = new DirectionalLight(0xfff0dc, 3)
  #shot: Shot = 'chase'
  #shotTime = 0
  #shotIndex = 0
  #manual = false
  #manualRelease = 0
  #lastPlayerPos = new Vector3()
  #pipeline: RenderPipeline | null = null
  #focus = uniform(8)
  #disposables: { dispose(): void }[] = []
  speed = 0

  constructor(renderer: WebGPURenderer, canvas: HTMLCanvasElement, environment: Texture | null) {
    this.#renderer = renderer
    // The studio's reflection environment: paint and glass need something to reflect.
    this.scene.environment = environment
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.enabled = false
    this.controls.addEventListener('start', () => { this.#manual = true })
    this.controls.addEventListener('end', () => { this.#manualRelease = 2.5 })
    this.scene.add(this.#actors)
    this.#sun.castShadow = true
    // 1024 is plenty for a 44 m box round one car, and a quarter of the fill.
    this.#sun.shadow.mapSize.set(1024, 1024)
    const sc = this.#sun.shadow.camera
    sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 260
    this.#sun.shadow.bias = -0.0005
    this.#sun.shadow.normalBias = 0.03
    this.scene.add(new HemisphereLight(0xdfeaf5, 0x4a4436, 0.9), this.#sun, this.#sun.target)
    try {
      // Depth of field focused on the car: background bokeh is most of what
      // separates a cinematic shot from a game camera.
      const scenePass = pass(this.scene, this.camera)
      const pipeline = new RenderPipeline(renderer)
      pipeline.outputNode = dof(scenePass.getTextureNode(), scenePass.getViewZNode(), this.#focus, uniform(14), uniform(0.9))
      this.#pipeline = pipeline
    } catch {
      this.#pipeline = null
    }
  }

  #ready = false

  /** True once `prepare` has finished and until `stop`. */
  get active(): boolean {
    return this.#ready && this.#player !== null
  }

  /**
   * Builds everything Play needs before the first frame: the world (cached
   * per world and seed), the player, the traffic, and every shader, compiled
   * up front so the first seconds of driving do not stall. Yields between
   * steps so a loading screen can show progress; `signal` cancels.
   */
  async prepare(spec: VehicleSpec, world: DriveWorld, onProgress: (p: DriveProgress) => void, signal?: AbortSignal): Promise<boolean> {
    const t0 = performance.now()
    this.stop()
    this.world = world
    this.timings = {}
    let mark = t0
    let current = 'start'
    const step = async (done: number, label: string): Promise<boolean> => {
      const now = performance.now()
      this.timings[current] = Math.round(now - mark)
      mark = now
      current = label
      onProgress({ done, label })
      await yieldToUi()
      return !signal?.aborted
    }
    if (!await step(0.02, 'Laying out the world')) return false
    const key = `${world}:${spec.seed}`
    let w = this.#worlds.get(key)
    if (!w) {
      w = this.#buildWorld(createRandom(spec.seed * 31 + (world === 'circuit' ? 1 : 2)))
      this.#worlds.set(key, w)
    }
    this.#useWorld(w)
    if (!await step(0.3, 'Building your car')) return this.#abort()
    const player = generateVehicle(spec, { lods: [0, 1] })
    this.#vehicles.push(player)
    player.rig.setHeadlights(world === 'traffic')
    this.#actors.add(player.group)
    this.#player = {
      group: player.group, rig: player.rig, wheelbase: wheelbaseOf(player), s: 0, speed: 0,
      lane: world === 'circuit' ? 0 : -1.75, direction: 1, maxSpeed: world === 'circuit' ? 46 : 16, lastSpeed: 0, roll: 0, pitch: 0,
    }
    if (world === 'traffic') {
      if (!await step(0.45, 'Generating traffic')) return this.#abort()
      await this.#spawnTraffic(createRandom(spec.seed * 31 + 7), (k, n) => onProgress({ done: 0.45 + 0.25 * (k / n), label: `Generating traffic ${k}/${n}` }), signal)
      if (signal?.aborted) return this.#abort()
    }
    this.#shotTime = 0
    this.#shotIndex = 0
    this.#shot = 'chase'
    this.#manual = false
    this.#place(this.#player, 0)
    this.#snapCamera()
    if (!await step(0.75, 'Compiling shaders')) return this.#abort()
    // Compile every pipeline now instead of on first sight while driving.
    await this.#renderer.compileAsync(this.scene, this.camera)
    if (!await step(0.95, 'Warming up')) return this.#abort()
    this.#savedPixelRatio = this.#renderer.getPixelRatio()
    this.#renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio, 1.25))
    // Warm-up frames, waiting for the GPU each time: pipelines finish
    // compiling in the GPU process, and the first present otherwise waits
    // on them (a one-second hitch a few frames into driving).
    const device = (this.#renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } }).device
    for (let k = 0; k < 3; k += 1) {
      this.render()
      await device?.queue.onSubmittedWorkDone()
      await new Promise((resolve) => requestAnimationFrame(resolve))
      if (signal?.aborted) return this.#abort()
    }
    this.#frameTimes = []
    this.#ready = true
    this.timings[current] = Math.round(performance.now() - mark)
    this.readyMs = performance.now() - t0
    onProgress({ done: 1, label: 'Ready' })
    return true
  }

  /** Time the last `prepare` took, in milliseconds, and per step. */
  readyMs = 0
  timings: Record<string, number> = {}

  #abort(): false {
    this.stop()
    return false
  }

  stop(): void {
    this.#ready = false
    for (const v of this.#vehicles) v.dispose()
    this.#vehicles = []
    this.#player = null
    this.#traffic = []
    this.#actors.clear()
    this.controls.enabled = false
    if (this.#savedPixelRatio !== this.#renderer.getPixelRatio()) this.#renderer.setPixelRatio(this.#savedPixelRatio)
  }

  /** Records a frame time; `stats` reads the median and 95th percentile. */
  sample(ms: number): void {
    this.#frameTimes.push(ms)
    if (this.#frameTimes.length > 240) this.#frameTimes.shift()
  }

  get stats(): { median: number; p95: number; fps: number } {
    const sorted = [...this.#frameTimes].sort((x, y) => x - y)
    if (!sorted.length) return { median: 0, p95: 0, fps: 0 }
    const median = sorted[sorted.length >> 1]!
    return { median, p95: sorted[Math.floor(sorted.length * 0.95)]!, fps: 1000 / median }
  }

  #useWorld(w: World): void {
    this.scene.remove(this.#content)
    this.#content = w.group
    this.scene.add(w.group)
    this.#curve = w.curve
    this.#length = w.length
    this.#table = w.table
    this.#step = w.step
    this.scene.background = w.sky
    this.scene.fog = new Fog(w.sky, 120, 650)
    this.scene.environmentIntensity = 0.8
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height)
    this.camera.updateProjectionMatrix()
  }

  /* ------------------------------------------------------------- world */

  #buildWorld(random: () => number): World {
    const circuit = this.world === 'circuit'
    this.#content = new Group()
    this.#disposables = []
    // Control points round a loop, radius jittered so every seed draws a new track.
    const points: Vector3[] = []
    const n = circuit ? 14 : 10
    const base = circuit ? 140 : 230
    for (let k = 0; k < n; k += 1) {
      const a = (k / n) * Math.PI * 2
      const r = base * (circuit ? 0.65 + random() * 0.55 : 0.85 + random() * 0.25)
      const stretch = circuit ? 1.35 : 1.15
      points.push(new Vector3(Math.cos(a) * r * stretch, 0, Math.sin(a) * r))
    }
    this.#curve = new CatmullRomCurve3(points, true, 'centripetal', 0.5)
    this.#length = this.#curve.getLength()
    // The centre line sampled every half metre: position, tangent and
    // curvature by lookup instead of a spline evaluation per query.
    this.#step = 0.5
    const count = Math.ceil(this.#length / this.#step)
    this.#table = new Float32Array(count * 5)
    for (let i = 0; i < count; i += 1) {
      const u = Math.min(1, (i * this.#step) / this.#length)
      const p = this.#curve.getPointAt(u)
      const t = this.#curve.getTangentAt(u)
      this.#table.set([p.x, p.z, t.x, t.z, 0], i * 5)
    }
    for (let i = 0; i < count; i += 1) {
      const a0 = (i - 4 + count) % count
      const b0 = (i + 4) % count
      const ax = this.#table[a0 * 5 + 2]!, az = this.#table[a0 * 5 + 3]!
      const bx = this.#table[b0 * 5 + 2]!, bz = this.#table[b0 * 5 + 3]!
      this.#table[i * 5 + 4] = -Math.atan2(ax * bz - az * bx, ax * bx + az * bz) / (8 * this.#step)
    }
    const sky = circuit ? new Color(0x9fb8d0) : new Color(0xb9c2cc)

    const ground = new Mesh(new PlaneGeometry(3000, 3000), this.#mat(circuit ? 0x4f6a3a : 0x5d6a4a, 0.95))
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.02
    ground.receiveShadow = true
    this.#content.add(ground)

    const halfRoad = circuit ? 6.5 : 7.4
    this.#content.add(this.#ribbon(-halfRoad, halfRoad, 0, this.#mat(0x2f3134, 0.88)))
    if (circuit) {
      // Kerbs: alternating red and white blocks on both edges.
      this.#content.add(this.#ribbon(halfRoad, halfRoad + 1.2, 0.03, this.#mat(0xffffff, 0.6), 3, 0))
      this.#content.add(this.#ribbon(halfRoad, halfRoad + 1.2, 0.03, this.#mat(0xc62b24, 0.6), 3, 1))
      this.#content.add(this.#ribbon(-halfRoad - 1.2, -halfRoad, 0.03, this.#mat(0xffffff, 0.6), 3, 0))
      this.#content.add(this.#ribbon(-halfRoad - 1.2, -halfRoad, 0.03, this.#mat(0xc62b24, 0.6), 3, 1))
      // Gravel run-off and steel barriers.
      this.#content.add(this.#ribbon(halfRoad + 1.2, halfRoad + 9, 0.005, this.#mat(0xb7a98c, 1)))
      this.#content.add(this.#ribbon(-halfRoad - 9, -halfRoad - 1.2, 0.005, this.#mat(0xb7a98c, 1)))
      for (const side of [1, -1]) {
        const off = side * (halfRoad + 9.2)
        this.#content.add(this.#wall(off, 0.45, 0.8, this.#mat(0xb8bcc0, 0.35, 0.8)))
        this.#posts(off, 4, 0.75, this.#mat(0x6d7176, 0.5, 0.6))
      }
      // Start / finish: a chequered strip and a gantry.
      this.#content.add(this.#ribbon(-halfRoad, halfRoad, 0.01, this.#mat(0xf2f2f2, 0.7), 0, 0, 2))
      this.#gantry(halfRoad)
    } else {
      // Lane lines: dashed centre lines between lanes, a solid double line in the middle.
      for (const off of [-3.6, 3.6]) this.#content.add(this.#ribbon(off - 0.07, off + 0.07, 0.01, this.#mat(0xeeeeee, 0.6), 6, 0))
      this.#content.add(this.#ribbon(-0.2, -0.08, 0.01, this.#mat(0xe8c140, 0.6)))
      this.#content.add(this.#ribbon(0.08, 0.2, 0.01, this.#mat(0xe8c140, 0.6)))
      this.#content.add(this.#ribbon(halfRoad, halfRoad + 3, 0.15, this.#mat(0x9a9a96, 0.85)))
      this.#content.add(this.#ribbon(-halfRoad - 3, -halfRoad, 0.15, this.#mat(0x9a9a96, 0.85)))
      this.#buildings(halfRoad + 5, random)
      this.#lamps(halfRoad + 1.2)
    }
    this.#trees(circuit ? halfRoad + 22 : halfRoad + 34, random)
    // Static scenery: matrices are computed once, not every frame.
    this.#content.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false })
    return { group: this.#content, curve: this.#curve, length: this.#length, table: this.#table, step: this.#step, sky, disposables: this.#disposables }
  }

  #mat(color: number, roughness: number, metalness = 0): MeshStandardMaterial {
    const m = new MeshStandardMaterial({ color, roughness, metalness })
    this.#disposables.push(m)
    return m
  }

  /** Frame at arc length s: position, tangent and the left-hand normal. */
  #frame(s: number): { p: Vector3; t: Vector3; n: Vector3 } {
    const T = this.#table
    const count = T.length / 5
    const x = (((s / this.#step) % count) + count) % count
    const i = Math.floor(x) % count
    const j = (i + 1) % count
    const f = x - Math.floor(x)
    const at = (o: number): number => T[i * 5 + o]! + (T[j * 5 + o]! - T[i * 5 + o]!) * f
    const p = new Vector3(at(0), 0, at(1))
    const t = new Vector3(at(2), 0, at(3)).normalize()
    const n = new Vector3(t.z, 0, -t.x)
    return { p, t, n }
  }

  /** Signed curvature at s (positive turns left), from the table. */
  #curvature(s: number): number {
    const count = this.#table.length / 5
    const i = Math.floor((((s / this.#step) % count) + count) % count) % count
    return this.#table[i * 5 + 4]!
  }

  /**
   * A strip along the track between two lateral offsets. `dash` splits it
   * into blocks of that length; `phase` picks every other one (kerbs).
   */
  #ribbon(off0: number, off1: number, y: number, material: MeshStandardMaterial, dash = 0, phase = 0, only = 0): Mesh {
    const step = 1.5
    const count = Math.ceil(this.#length / step)
    const pos: number[] = []
    const idx: number[] = []
    const emitQuad = (s0: number, s1: number): void => {
      const a = this.#frame(s0)
      const b = this.#frame(s1)
      const base = pos.length / 3
      for (const [f, o] of [[a, off0], [a, off1], [b, off0], [b, off1]] as const) {
        pos.push(f.p.x + f.n.x * o, y, f.p.z + f.n.z * o)
      }
      idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
    }
    if (only > 0) {
      emitQuad(0, only)
    } else if (dash > 0) {
      const blocks = Math.floor(this.#length / dash)
      for (let k = phase; k < blocks; k += 2) {
        const s0 = k * dash
        const segs = Math.max(1, Math.round(dash / step))
        for (let j = 0; j < segs; j += 1) emitQuad(s0 + (j / segs) * dash, s0 + ((j + 1) / segs) * dash)
      }
    } else {
      for (let k = 0; k < count; k += 1) emitQuad(k * step, Math.min(this.#length, (k + 1) * step))
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    // Normals all point up for a flat strip; make sure.
    const nrm = g.getAttribute('normal')
    for (let i = 0; i < nrm.count; i += 1) nrm.setXYZ(i, 0, 1, 0)
    this.#disposables.push(g)
    const mesh = new Mesh(g, material)
    mesh.receiveShadow = true
    return mesh
  }

  /** A vertical rail (Armco) along the track. */
  #wall(off: number, y0: number, y1: number, material: MeshStandardMaterial): Mesh {
    const step = 2
    const count = Math.ceil(this.#length / step)
    const pos: number[] = []
    const idx: number[] = []
    for (let k = 0; k <= count; k += 1) {
      const f = this.#frame(Math.min(this.#length, k * step))
      pos.push(f.p.x + f.n.x * off, y0, f.p.z + f.n.z * off, f.p.x + f.n.x * off, y1, f.p.z + f.n.z * off)
      if (k < count) {
        const b = k * 2
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3, b, b + 1, b + 2, b + 1, b + 3, b + 2)
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    this.#disposables.push(g)
    const mesh = new Mesh(g, material)
    mesh.castShadow = true
    return mesh
  }

  #instances(geometry: BufferGeometry, material: MeshStandardMaterial, matrices: Matrix4[], shadows = true): void {
    if (matrices.length === 0) return
    const mesh = new InstancedMesh(geometry, material, matrices.length)
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.castShadow = shadows
    mesh.receiveShadow = true
    this.#disposables.push(geometry)
    this.#content.add(mesh)
  }

  #posts(off: number, every: number, height: number, material: MeshStandardMaterial): void {
    const list: Matrix4[] = []
    for (let s = 0; s < this.#length; s += every) {
      const f = this.#frame(s)
      list.push(new Matrix4().makeTranslation(f.p.x + f.n.x * off, height / 2, f.p.z + f.n.z * off))
    }
    this.#instances(new BoxGeometry(0.12, height, 0.12), material, list)
  }

  #gantry(half: number): void {
    const f = this.#frame(1)
    const m = this.#mat(0x22262b, 0.5, 0.4)
    for (const side of [1, -1]) {
      const pole = new Mesh(new BoxGeometry(0.4, 6, 0.4), m)
      pole.position.set(f.p.x + f.n.x * side * (half + 2), 3, f.p.z + f.n.z * side * (half + 2))
      pole.castShadow = true
      this.#disposables.push(pole.geometry)
      this.#content.add(pole)
    }
    const beam = new Mesh(new BoxGeometry((half + 2) * 2, 1.1, 0.5), this.#mat(0xd8dde2, 0.4))
    beam.position.set(f.p.x, 6.2, f.p.z)
    beam.rotation.y = Math.atan2(f.n.x, f.n.z) + Math.PI / 2
    this.#disposables.push(beam.geometry)
    this.#content.add(beam)
  }

  #buildings(off: number, random: () => number): void {
    const list: Matrix4[] = []
    for (let s = 0; s < this.#length; s += 14 + random() * 10) {
      const f = this.#frame(s)
      for (const side of [1, -1]) {
        if (random() < 0.15) continue
        const w = 10 + random() * 10
        const d = 10 + random() * 14
        const h = 8 + random() * 34
        const o = side * (off + d / 2 + random() * 3)
        const m = new Matrix4().compose(
          new Vector3(f.p.x + f.n.x * o, h / 2, f.p.z + f.n.z * o),
          new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(f.t.x, f.t.z)),
          new Vector3(w, h, d),
        )
        list.push(m)
      }
    }
    this.#instances(new BoxGeometry(1, 1, 1), this.#mat(0x9aa3ab, 0.8), list)
  }

  #lamps(off: number): void {
    const poles: Matrix4[] = []
    for (let s = 0; s < this.#length; s += 30) {
      const f = this.#frame(s)
      for (const side of [1, -1]) {
        poles.push(new Matrix4().makeTranslation(f.p.x + f.n.x * side * off, 4, f.p.z + f.n.z * side * off))
      }
    }
    this.#instances(new CylinderGeometry(0.08, 0.11, 8, 8), this.#mat(0x4a4f55, 0.5, 0.6), poles)
  }

  #trees(off: number, random: () => number): void {
    const crowns: Matrix4[] = []
    const trunks: Matrix4[] = []
    for (let s = 0; s < this.#length; s += 9 + random() * 12) {
      const f = this.#frame(s)
      for (const side of [1, -1]) {
        if (random() < 0.3) continue
        const o = side * (off + random() * 40)
        const h = 5 + random() * 7
        const x = f.p.x + f.n.x * o
        const z = f.p.z + f.n.z * o
        crowns.push(new Matrix4().compose(new Vector3(x, h * 0.62, z), new Quaternion(), new Vector3(h * 0.32, h * 0.7, h * 0.32)))
        trunks.push(new Matrix4().compose(new Vector3(x, h * 0.15, z), new Quaternion(), new Vector3(1, h * 0.3, 1)))
      }
    }
    this.#instances(new ConeGeometry(1, 1, 7), this.#mat(0x3d5a32, 0.9), crowns)
    this.#instances(new CylinderGeometry(0.18, 0.25, 1, 6), this.#mat(0x4a3a2a, 0.9), trunks)
  }

  /**
   * Fourteen cars from five generated models. Clones share geometry and
   * materials, so the GPU sees five sets of buffers, not fourteen, and each
   * clone gets its own rig. LOD2 only: traffic is never close to the camera
   * for long, and it does not cast shadows.
   */
  async #spawnTraffic(random: () => number, progress: (k: number, n: number) => void, signal?: AbortSignal): Promise<void> {
    // Drive on the right: lanes right of the centre line (negative offsets,
    // since +offset is left) run with the track, the others against it.
    const lanes = [-1.75, -5.25, 1.75, 5.25]
    const models: Vehicle[] = []
    const unique = 5
    for (let k = 0; k < unique; k += 1) {
      if (signal?.aborted) return
      const spec = randomSpec(Math.floor(random() * 1e6), { mods: false })
      const v = generateVehicle(spec, { lods: [2], interior: false })
      v.rig.setHeadlights(true)
      v.group.traverse((o) => { o.castShadow = false })
      models.push(v)
      this.#vehicles.push(v)
      progress(k + 1, unique)
      await yieldToUi()
    }
    for (let k = 0; k < 14; k += 1) {
      const lane = lanes[k % lanes.length]!
      const model = models[k % unique]!
      const group = k < unique ? model.group : model.group.clone(true)
      const rig = k < unique ? model.rig : createRig(group)
      this.#actors.add(group)
      const agent: Agent = {
        group, rig, wheelbase: wheelbaseOf(model), s: (k / 14) * this.#length + 40 + random() * 20, speed: 10 + random() * 5, lane,
        direction: lane < 0 ? 1 : -1, maxSpeed: 11 + random() * 6, lastSpeed: 0, roll: 0, pitch: 0,
      }
      this.#traffic.push(agent)
      this.#place(agent, 0)
    }
  }

  /* ------------------------------------------------------------- motion */

  #place(agent: Agent, dt: number): void {
    const v = agent
    const { p, t, n } = this.#frame(agent.s)
    const pos = p.clone().addScaledVector(n, agent.lane)
    const heading = agent.direction > 0 ? t : t.clone().negate()
    v.group.position.copy(pos)
    v.group.rotation.set(0, Math.atan2(heading.x, heading.z), 0)
    const k = this.#curvature(agent.s) * agent.direction
    v.rig.setSteer(Math.atan(v.wheelbase * k))
    v.rig.update(dt, agent.speed)
    if (dt > 0) {
      const lateral = agent.speed * agent.speed * k
      const longitudinal = (agent.speed - agent.lastSpeed) / dt
      // Springs and dampers, roughly: the body chases its target lean.
      const ease = 1 - Math.exp(-dt * 4)
      agent.roll += (Math.max(-0.07, Math.min(0.07, -lateral * 0.0065)) - agent.roll) * ease
      agent.pitch += (Math.max(-0.04, Math.min(0.04, longitudinal * 0.004)) - agent.pitch) * ease
      v.rig.setBodyPose(agent.roll, agent.pitch)
      v.rig.setBrake(longitudinal < -2.5)
    }
    agent.lastSpeed = agent.speed
  }

  #advance(agent: Agent, dt: number, ahead: number): void {
    // Look ahead for the tightest bend and slow for it: v = sqrt(a_lat / κ).
    let k = 0
    for (let d = 0; d <= ahead; d += ahead / 6) k = Math.max(k, Math.abs(this.#curvature(agent.s + d * agent.direction)))
    const target = Math.min(agent.maxSpeed, Math.sqrt(7.5 / Math.max(k, 1e-4)))
    const accel = target > agent.speed ? 4.5 : -9
    agent.speed = Math.max(0, agent.speed + Math.sign(target - agent.speed) * Math.min(Math.abs(target - agent.speed), Math.abs(accel) * dt))
    agent.s = (agent.s + agent.speed * dt * agent.direction + this.#length) % this.#length
  }

  update(dt: number): void {
    const player = this.#player
    if (!player) return
    this.#advance(player, dt, Math.max(20, player.speed * 2.2))
    if (this.world === 'circuit') {
      // Racing line: drift toward the outside before a bend, clip the inside in it.
      const kNow = this.#curvature(player.s)
      const kAhead = this.#curvature(player.s + 30)
      const line = Math.max(-3.6, Math.min(3.6, (kNow * 900) - (kAhead * 500)))
      player.lane += (line - player.lane) * (1 - Math.exp(-dt * 0.8))
    }
    this.#place(player, dt)
    this.speed = player.speed

    // Traffic: keep a gap to whoever is ahead in the same lane.
    for (const agent of this.#traffic) {
      let gap = Infinity
      for (const other of this.#traffic) {
        if (other === agent || other.lane !== agent.lane) continue
        const d = ((other.s - agent.s) * agent.direction + this.#length) % this.#length
        gap = Math.min(gap, d)
      }
      if (agent.lane === player.lane || Math.abs(agent.lane - player.lane) < 1) {
        const d = ((player.s - agent.s) * agent.direction + this.#length) % this.#length
        gap = Math.min(gap, d)
      }
      this.#advance(agent, dt, 25)
      if (gap < 14) agent.speed = Math.max(0, agent.speed - 12 * dt)
      this.#place(agent, dt)
    }
    if (this.world === 'traffic') {
      // The player keeps a gap too.
      for (const agent of this.#traffic) {
        if (agent.lane !== player.lane) continue
        const d = ((agent.s - player.s) + this.#length) % this.#length
        if (d < 16) player.speed = Math.min(player.speed, agent.speed)
      }
    }

    // The sun's shadow follows the car.
    const at = player.group.position
    this.#sun.position.set(at.x + 60, 90, at.z + 40)
    this.#sun.target.position.copy(at)
    this.#sun.target.updateMatrixWorld()

    this.#direct(dt)
  }

  /* ------------------------------------------------------------- camera */

  #shotPosition(shot: Shot, car: Object3D): { eye: Vector3; look: Vector3 } {
    const fwd = new Vector3(0, 0, 1).applyQuaternion(car.quaternion)
    const left = new Vector3(1, 0, 0).applyQuaternion(car.quaternion)
    const p = car.position
    const at = (f: number, l: number, y: number): Vector3 => p.clone().addScaledVector(fwd, f).addScaledVector(left, l).setY(p.y + y)
    switch (shot) {
      case 'chase': return { eye: at(-7.5, 0.6, 2.1), look: at(4, 0, 0.9) }
      case 'low': return { eye: at(7, 2.4, 0.45), look: at(0, 0, 0.7) }
      case 'side': return { eye: at(0.5, 6.5, 1.1), look: at(0.5, 0, 0.75) }
      case 'heli': return { eye: at(-16, -9, 10), look: at(6, 0, 0) }
      case 'wheel': return { eye: at(2.2, 1.9, 0.35), look: at(-1, 0, 0.6) }
      case 'front': return { eye: at(9, -1.5, 1.3), look: at(0, 0, 0.8) }
    }
  }

  #snapCamera(): void {
    if (!this.#player) return
    const { eye, look } = this.#shotPosition(this.#shot, this.#player.group)
    this.camera.position.copy(eye)
    this.camera.lookAt(look)
    this.controls.target.copy(look)
    this.#lastPlayerPos.copy(this.#player.group.position)
  }

  #direct(dt: number): void {
    const car = this.#player!.group
    const delta = car.position.clone().sub(this.#lastPlayerPos)
    this.#lastPlayerPos.copy(car.position)

    if (this.#manual) {
      // Orbiting: carry the camera along with the car, keep looking at it.
      this.controls.enabled = true
      this.camera.position.add(delta)
      this.controls.target.copy(car.position).setY(car.position.y + 0.8)
      this.controls.update()
      if (this.#manualRelease > 0) {
        this.#manualRelease -= dt
        if (this.#manualRelease <= 0) this.#manual = false
      }
      this.#focus.value = this.camera.position.distanceTo(car.position)
      return
    }
    this.controls.enabled = true

    this.#shotTime += dt
    const order: Shot[] = ['chase', 'low', 'side', 'chase', 'wheel', 'heli', 'front', 'chase']
    if (this.#shotTime > 7) {
      this.#shotTime = 0
      this.#shotIndex = (this.#shotIndex + 1) % order.length
      const next = order[this.#shotIndex]!
      // Some changes are cuts, some are long dollies; alternate.
      const cut = this.#shotIndex % 2 === 0
      this.#shot = next
      if (cut) { this.#snapCamera(); return }
    }
    const { eye, look } = this.#shotPosition(this.#shot, car)
    const ease = 1 - Math.exp(-dt * (this.#shot === 'chase' ? 3.5 : 1.6))
    this.camera.position.add(delta).lerp(eye, ease)
    this.controls.target.add(delta).lerp(look, 1 - Math.exp(-dt * 5))
    // A little breathing in the lens with speed.
    const fov = 32 + Math.min(8, this.speed * 0.15)
    this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-dt * 2))
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.controls.target)
    this.#focus.value = this.camera.position.distanceTo(car.position)
  }

  render(): void {
    if (this.#pipeline) {
      try {
        this.#pipeline.render()
        return
      } catch {
        this.#pipeline = null
      }
    }
    this.#renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.stop()
    for (const w of this.#worlds.values()) for (const d of w.disposables) d.dispose()
    this.#worlds.clear()
    this.controls.dispose()
  }
}
