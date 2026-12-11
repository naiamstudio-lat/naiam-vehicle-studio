/**
 * vehicle-generator — procedural, game-ready vehicles for three.js.
 *
 *   const car = generateVehicle(preset('hatchback'))
 *   scene.add(car.group)
 *   car.rig.setSteer(0.3)
 *   car.rig.open('doorFL', 1)
 */
export { generateVehicle, sanitizeSpec } from './vehicle.ts'
export type { GenerateOptions, LodInfo, Vehicle, WheelId, WheelInfo } from './vehicle.ts'
export { preset, BODY_STYLES, DEFAULT_PAINT, styleLabel } from './presets.ts'
export { blendSpecs, randomSpec } from './blend.ts'
export type { RandomOptions } from './blend.ts'
export { MODS, MOD_KINDS, modParams, applyModSpecs } from './mods.ts'
export type { ModDefinition, ModParam, ModParamNumber, ModParamSelect } from './mods.ts'
export { PALETTES, palettesFor, mixHex } from './palette.ts'
export type { Palette } from './palette.ts'
export { createRig, rigAnimations, tagOf } from './rig.ts'
export type { OpenablePart, RigTag, RigWheel, VehicleRig } from './rig.ts'
export { exportVehicleGlb } from './export.ts'
export type { GlbOptions } from './export.ts'
export { applyPaint, CHANNELS, createMaterials } from './materials.ts'
export type { Channel, VehicleMaterials } from './materials.ts'
export type { VehicleCollider } from './collider.ts'
export { createRandom } from './random.ts'
export type * from './spec.ts'
