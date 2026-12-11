import {
  ACESFilmicToneMapping,
  Box3,
  CanvasTexture,
  CircleGeometry,
  Color,
  DataTexture,
  LinearMipmapLinearFilter,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  MultiplyBlending,
  RepeatWrapping,
  Vector2,
  DirectionalLight,
  GridHelper,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  Sphere,
  Vector3,
  WebGPURenderer,
  WireframeGeometry,
} from 'three/webgpu'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

import type { LodLevel, Vehicle } from '../generator/index.ts'

export type LodMode = 'auto' | LodLevel

/** Where the camera looks from when a part is picked: the part faces the viewer. */
export type CameraView = 'side' | 'front34' | 'rear34' | 'front' | 'rear' | 'top' | 'wheel'
const VIEWS: Readonly<Record<CameraView, readonly [number, number, number]>> = {
  side: [1, 0.16, 0.02],
  front34: [0.78, 0.34, 0.82],
  rear34: [0.78, 0.38, -0.82],
  front: [0.08, 0.22, 1],
  rear: [0.08, 0.3, -1],
  top: [0.35, 1.5, 0.3],
  wheel: [1, 0.1, 0.7],
}

/**
 * The viewport: renderer, lights, ground, camera and the per-vehicle overlays
 * (wireframe, collider). WebGPU where the browser has it, three's own WebGL2
 * backend where it does not — same code, the renderer picks.
 */
export class Stage {
  readonly renderer: WebGPURenderer
  readonly scene = new Scene()
  // near/far kept within 1:2000 so surfaces a few millimetres apart (plates,
  // lamps, stripes) do not fight for depth.
  readonly camera = new PerspectiveCamera(32, 1, 0.1, 200)
  readonly controls: OrbitControls
  readonly backend: string
  #key = new DirectionalLight(0xfff1e0, 2.4)
  #grid = new GridHelper(40, 40, 0x3a414a, 0x22272d)
  #shadow = new Mesh(new PlaneGeometry(40, 40), new ShadowMaterial({ opacity: 0.38, transparent: true }))
  #floor = new Mesh(new CircleGeometry(30, 96), new MeshStandardMaterial({ color: 0x15181c, roughness: 0.55, metalness: 0, transparent: true, alphaMap: fadeTexture() }))
  #contact = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: MultiplyBlending, premultipliedAlpha: true }))
  readonly studio = new Group()
  #flakes = flakeTexture()
  #vehicle: Vehicle | null = null
  #wire: LineSegments[] = []
  #wireMaterial = new LineBasicMaterial({ color: 0x7fd0ff, transparent: true, opacity: 0.35, depthWrite: false })
  #collider: Mesh | null = null
  #colliderMaterial = new MeshBasicMaterial({ color: 0xff7a2f, wireframe: true, transparent: true, opacity: 0.55 })
  lodMode: LodMode = 'auto'
  wireframe = false
  showCollider = false

  private constructor(readonly canvas: HTMLCanvasElement, renderer: WebGPURenderer) {
    this.renderer = renderer
    this.backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2'
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFSoftShadowMap
    // Filmic tone mapping: highlights roll off instead of clipping, which is
    // most of the difference between "rendered" and "photographed" paint.
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05

    this.scene.background = new Color(0x15191e)
    const pmrem = new PMREMGenerator(renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this.scene.environmentIntensity = 0.9

    this.#key.position.set(-5, 9, 6)
    this.#key.castShadow = true
    this.#key.shadow.mapSize.set(2048, 2048)
    this.#key.shadow.bias = -0.0004
    this.#key.shadow.normalBias = 0.02
    const s = this.#key.shadow.camera
    s.left = -6; s.right = 6; s.top = 6; s.bottom = -6; s.near = 0.5; s.far = 30
    this.scene.add(this.#key, new HemisphereLight(0xbcd0e6, 0x2a2622, 0.45))

    // A dark studio floor that takes the key light's shadow, a soft contact
    // shadow right under the car (the ambient occlusion a shadow map is too
    // coarse to give), and the grid as an optional overlay.
    this.#floor.rotation.x = -Math.PI / 2
    this.#floor.receiveShadow = true
    this.#shadow.rotation.x = -Math.PI / 2
    this.#shadow.position.y = 0.0005
    this.#shadow.receiveShadow = true
    this.#contact.rotation.x = -Math.PI / 2
    this.#contact.position.y = 0.002
    this.#contact.renderOrder = 1
    ;(this.#contact.material as MeshBasicMaterial).map = contactTexture()
    this.#grid.position.y = 0.003
    this.#grid.visible = false
    this.studio.add(this.#floor, this.#shadow, this.#contact, this.#grid)
    this.scene.add(this.studio)
    this.scene.fog = null

    this.camera.position.set(5.0, 1.45, 5.4)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.target.set(0, 0.7, 0)
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.autoRotateSpeed = 0.8
  }

  static async create(canvas: HTMLCanvasElement): Promise<Stage> {
    const renderer = new WebGPURenderer({ canvas, antialias: true, forceWebGL: new URLSearchParams(location.search).has('webgl') })
    await renderer.init()
    return new Stage(canvas, renderer)
  }

  set grid(on: boolean) { this.#grid.visible = on }
  get grid(): boolean { return this.#grid.visible }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (w === 0 || h === 0) return
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /** Swaps the displayed vehicle. `frame` refits the camera (first load, style change). */
  setVehicle(vehicle: Vehicle, frame: boolean): void {
    if (this.#vehicle) this.scene.remove(this.#vehicle.group)
    this.#vehicle = vehicle
    this.scene.add(vehicle.group)
    this.applyLod()
    this.applyWireframe()
    this.applyCollider()
    this.refreshPaint()
    const size = vehicle.bounds.getSize(new Vector3())
    const centre = vehicle.bounds.getCenter(new Vector3())
    this.#contact.scale.set(size.x * 1.35, size.z * 1.18, 1)
    this.#contact.position.set(centre.x, 0.002, centre.z)
    if (frame) this.frame()
  }

  /**
   * Metallic flake, studio only: a fine noise normal map under the clearcoat.
   * Kept out of the generator so exported GLBs carry no texture.
   */
  refreshPaint(finish?: Vehicle['spec']['paint']['finish']): void {
    const v = this.#vehicle
    if (!v) return
    const f = finish ?? v.spec.paint.finish
    const metallic = f === 'metallic' || f === 'pearl'
    for (const channel of ['paint', 'paint2', 'stripe'] as const) {
      const m = v.materials[channel] as MeshPhysicalMaterial
      const map = metallic ? this.#flakes : null
      if (m.normalMap === map) continue
      m.normalMap = map
      m.normalScale = new Vector2(0.045, 0.045)
      m.needsUpdate = true
    }
  }

  #turn: { from: Vector3; to: Vector3; t0: number } | null = null

  /** Swings the camera round the car to a view, keeping its distance. */
  look(view: CameraView): void {
    const from = this.camera.position.clone().sub(this.controls.target).normalize()
    const to = new Vector3(...VIEWS[view]).normalize()
    if (from.angleTo(to) < 0.02) return
    this.#turn = { from, to, t0: performance.now() }
  }

  #applyTurn(): void {
    const turn = this.#turn
    if (!turn) return
    const t = Math.min(1, (performance.now() - turn.t0) / 450)
    const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
    const distance = this.camera.position.distanceTo(this.controls.target)
    const dir = turn.from.clone().lerp(turn.to, e).normalize()
    this.camera.position.copy(this.controls.target).addScaledVector(dir, distance)
    if (t >= 1) this.#turn = null
  }

  frame(): void {
    if (!this.#vehicle) return
    const box = this.#vehicle.bounds
    const sphere = box.getBoundingSphere(new Sphere())
    const centre = box.getCenter(new Vector3())
    const dir = this.camera.position.clone().sub(this.controls.target).normalize()
    this.resize()
    const vfov = (this.camera.fov * Math.PI) / 180
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect)
    const distance = (sphere.radius * 1.12) / Math.sin(Math.min(vfov, hfov) / 2)
    this.controls.target.copy(centre)
    this.camera.position.copy(centre).addScaledVector(dir.lengthSq() > 0 ? dir : new Vector3(0.7, 0.3, 0.7).normalize(), distance)
    // Zooming stops at the car's skin instead of passing into it.
    this.controls.minDistance = sphere.radius * 1.02
    this.controls.maxDistance = distance * 4
    this.controls.update()
  }

  applyLod(): void {
    const v = this.#vehicle
    if (!v) return
    const lod = v.lod
    if (this.lodMode === 'auto') {
      lod.autoUpdate = true
    } else {
      lod.autoUpdate = false
      for (const level of lod.levels) level.object.visible = false
      const wanted = v.lods.find((l) => l.level === this.lodMode) ?? v.lods[0]!
      wanted.group.visible = true
    }
  }

  /** The level currently on screen. */
  visibleLevel(): LodLevel | null {
    const v = this.#vehicle
    if (!v) return null
    for (const info of v.lods) if (info.group.visible) return info.level
    return null
  }

  applyWireframe(): void {
    for (const line of this.#wire) { line.removeFromParent(); line.geometry.dispose() }
    this.#wire = []
    const v = this.#vehicle
    if (!v || !this.wireframe) return
    v.group.traverse((o: Object3D) => {
      if (!(o instanceof Mesh)) return
      const line = new LineSegments(new WireframeGeometry(o.geometry), this.#wireMaterial)
      line.renderOrder = 2
      o.add(line)
      this.#wire.push(line)
    })
  }

  applyCollider(): void {
    this.#collider?.removeFromParent()
    this.#collider = null
    const v = this.#vehicle
    if (!v || !this.showCollider) return
    this.#collider = new Mesh(v.collider.hull, this.#colliderMaterial)
    this.#collider.renderOrder = 3
    v.group.add(this.#collider)
  }

  get vehicleBounds(): Box3 | null {
    return this.#vehicle?.bounds ?? null
  }

  render(): void {
    this.#applyTurn()
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }
}

/** Fine random normals: one texel is a flake about 2 mm across on the body. */
function flakeTexture(): DataTexture {
  const n = 256
  const data = new Uint8Array(n * n * 4)
  let seed = 1234567
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < n * n; i += 1) {
    const x = (rand() * 2 - 1) * 0.6
    const y = (rand() * 2 - 1) * 0.6
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y))
    data[i * 4] = Math.round((x * 0.5 + 0.5) * 255)
    data[i * 4 + 1] = Math.round((y * 0.5 + 0.5) * 255)
    data[i * 4 + 2] = Math.round((z * 0.5 + 0.5) * 255)
    data[i * 4 + 3] = 255
  }
  const texture = new DataTexture(data, n, n)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.repeat.set(9, 6)
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

/** Radial fade so the floor dissolves into the background instead of ending in a horizon. */
function fadeTexture(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 128)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(0.35, '#ffffff')
  g.addColorStop(1, '#000000')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  return new CanvasTexture(canvas)
}

/** A soft rounded-rectangle darkening for under the car. */
function contactTexture(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, 256, 256)
  ctx.filter = 'blur(18px)'
  ctx.fillStyle = 'rgba(0,0,0,0.78)'
  ctx.beginPath()
  ctx.roundRect(52, 34, 152, 188, 40)
  ctx.fill()
  return new CanvasTexture(canvas)
}
