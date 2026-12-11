import {
  Color,
  DoubleSide,
  type Material,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
} from 'three'

import type { PaintSpec } from './spec.ts'

/**
 * Every material a vehicle uses, one per CHANNEL.
 *
 * A channel is a role, not a colour: `paint` is the body colour whatever it
 * is, `lightTail` is whatever the tail lamps are made of. Geometry is written
 * per channel and each channel becomes one mesh, so a vehicle is about a dozen
 * draw calls no matter how many panels, spokes and mods it has.
 *
 * Colour lives in the MATERIAL, not in the vertices: the vertex colour is only
 * a multiplier that darkens panel gaps. That is what lets a paint change be a
 * uniform update instead of a rebuild, which matters in a garage screen where
 * the player drags a colour picker.
 */
export type Channel =
  | 'paint'
  | 'paint2'
  | 'stripe'
  | 'trim'
  | 'chrome'
  | 'glass'
  | 'lightHead'
  | 'lightTail'
  | 'underbody'
  | 'interior'
  | 'tyre'
  | 'rim'
  | 'brake'
  | 'caliper'
  | 'lens'
  | 'plate'

export const CHANNELS: readonly Channel[] = [
  'paint', 'paint2', 'stripe', 'trim', 'chrome', 'glass', 'lightHead', 'lightTail',
  'underbody', 'interior', 'tyre', 'rim', 'brake', 'caliper', 'lens', 'plate',
]

export type VehicleMaterials = Record<Channel, Material>

function paintMaterial(name: string): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({ name, vertexColors: true, color: 0xffffff })
}

export function createMaterials(paint: PaintSpec): VehicleMaterials {
  const materials: VehicleMaterials = {
    paint: paintMaterial('vehicle-generator/paint'),
    paint2: paintMaterial('vehicle-generator/paint2'),
    stripe: paintMaterial('vehicle-generator/stripe'),
    trim: new MeshStandardMaterial({ name: 'vehicle-generator/trim', vertexColors: true, roughness: 0.62, metalness: 0.05 }),
    chrome: new MeshStandardMaterial({ name: 'vehicle-generator/chrome', vertexColors: true, color: 0xe8ecef, roughness: 0.08, metalness: 1 }),
    glass: new MeshPhysicalMaterial({
      name: 'vehicle-generator/glass',
      vertexColors: true,
      roughness: 0.02,
      metalness: 0,
      ior: 1.52,
      specularIntensity: 1,
      envMapIntensity: 1.4,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    }),
    lightHead: new MeshStandardMaterial({
      name: 'vehicle-generator/light-head',
      vertexColors: true,
      color: 0xdfe6ea,
      roughness: 0.1,
      metalness: 0.4,
      emissive: new Color(0xfff4de),
      emissiveIntensity: 0,
    }),
    lightTail: new MeshStandardMaterial({
      name: 'vehicle-generator/light-tail',
      vertexColors: true,
      color: 0x8a0f12,
      roughness: 0.18,
      metalness: 0.1,
      emissive: new Color(0xff1a14),
      emissiveIntensity: 0.25,
    }),
    underbody: new MeshStandardMaterial({ name: 'vehicle-generator/underbody', vertexColors: true, color: 0x1a1c1f, roughness: 0.9 }),
    interior: new MeshStandardMaterial({ name: 'vehicle-generator/interior', vertexColors: true, color: 0x1d1e21, roughness: 0.88 }),
    tyre: new MeshStandardMaterial({ name: 'vehicle-generator/tyre', vertexColors: true, color: 0x1c1c1e, roughness: 0.92 }),
    rim: new MeshPhysicalMaterial({ name: 'vehicle-generator/rim', vertexColors: true }),
    brake: new MeshStandardMaterial({ name: 'vehicle-generator/brake', vertexColors: true, color: 0x5d6166, roughness: 0.45, metalness: 0.85 }),
    caliper: new MeshStandardMaterial({ name: 'vehicle-generator/caliper', vertexColors: true, roughness: 0.4, metalness: 0.2 }),
    // Clear polycarbonate over the lamp reflectors.
    lens: new MeshPhysicalMaterial({
      name: 'vehicle-generator/lens',
      vertexColors: true,
      color: 0xf4f7fa,
      roughness: 0.02,
      metalness: 0,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      clearcoat: 1,
    }),
    plate: new MeshStandardMaterial({ name: 'vehicle-generator/plate', vertexColors: true, color: 0xe8e8e2, roughness: 0.45, metalness: 0.1 }),
  }
  applyPaint(materials, paint)
  return materials
}

const FINISH: Record<PaintSpec['finish'], {
  roughness: number
  metalness: number
  clearcoat: number
  clearcoatRoughness: number
  iridescence: number
}> = {
  solid: { roughness: 0.42, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.12, iridescence: 0 },
  metallic: { roughness: 0.34, metalness: 0.72, clearcoat: 1, clearcoatRoughness: 0.06, iridescence: 0 },
  pearl: { roughness: 0.3, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 0.75 },
  matte: { roughness: 0.82, metalness: 0.08, clearcoat: 0, clearcoatRoughness: 0.5, iridescence: 0 },
}

/** Updates colours and finishes in place — no geometry is touched. */
export function applyPaint(materials: VehicleMaterials, paint: PaintSpec): void {
  const finish = FINISH[paint.finish]
  for (const [channel, hex] of [['paint', paint.primary], ['paint2', paint.secondary], ['stripe', paint.stripe]] as const) {
    const m = materials[channel] as MeshPhysicalMaterial
    m.color.set(hex)
    m.roughness = finish.roughness
    m.metalness = finish.metalness
    m.clearcoat = finish.clearcoat
    m.clearcoatRoughness = finish.clearcoatRoughness
    m.iridescenceIOR = 1.45
    // Only switching a feature on or off changes the shader; values do not.
    // Recompiling on every repaint stalls an editor that repaints each frame.
    m.iridescence = finish.iridescence
    if (m.userData.finish !== paint.finish) m.needsUpdate = true
    m.userData.finish = paint.finish
  }
  const trim = materials.trim as MeshStandardMaterial
  trim.color.set(paint.trim)

  const rim = materials.rim as MeshPhysicalMaterial
  rim.color.set(paint.rim)
  if (paint.rimFinish === 'chrome') {
    rim.roughness = 0.07; rim.metalness = 1; rim.clearcoat = 0
  } else if (paint.rimFinish === 'satin') {
    rim.roughness = 0.45; rim.metalness = 0.75; rim.clearcoat = 0
  } else {
    rim.roughness = 0.35; rim.metalness = 0.3; rim.clearcoat = 0.8; rim.clearcoatRoughness = 0.1
  }
  if (rim.userData.rimFinish !== paint.rimFinish) rim.needsUpdate = true
  rim.userData.rimFinish = paint.rimFinish

  ;(materials.caliper as MeshStandardMaterial).color.set(paint.caliper)

  const glass = materials.glass as MeshPhysicalMaterial
  const tint = Math.min(1, Math.max(0, paint.tint))
  // Real glass is dark and reflective, not milky: a dim green-grey body
  // colour, mostly transparent, getting darker and denser with the tint.
  glass.color.setRGB(0.1 - 0.08 * tint, 0.13 - 0.1 * tint, 0.13 - 0.1 * tint)
  glass.opacity = 0.2 + 0.62 * tint
}

export function setLights(materials: VehicleMaterials, state: { readonly head: boolean; readonly brake: boolean }): void {
  ;(materials.lightHead as MeshStandardMaterial).emissiveIntensity = state.head ? 2.4 : 0
  ;(materials.lightTail as MeshStandardMaterial).emissiveIntensity = state.brake ? 3 : state.head ? 0.9 : 0.25
}

export function disposeMaterials(materials: VehicleMaterials): void {
  for (const m of Object.values(materials)) m.dispose()
}
