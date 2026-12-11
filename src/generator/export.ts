import type { Object3D } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

import type { LodLevel } from './spec.ts'
import type { Vehicle } from './vehicle.ts'

export interface GlbOptions {
  /** Which level to export. Default 0. `'all'` puts every level in one file. */
  readonly lod?: LodLevel | 'all'
  /** Include the open/roll animation clips. Default true. */
  readonly animations?: boolean
}

/**
 * Binary glTF of a vehicle.
 *
 * What survives the trip, and why each one matters to a game:
 *  - the node hierarchy with every pivot at its hinge or axle, so a door is
 *    opened by rotating one node;
 *  - `userData.vehicleGenerator` tags as glTF `extras`, which `createRig()` reads back;
 *  - vertex colours (panel-gap shading) as COLOR_0;
 *  - clearcoat and iridescence through KHR_materials_* extensions;
 *  - the animation clips, addressed by node name.
 */
export async function exportVehicleGlb(vehicle: Vehicle, options: GlbOptions = {}): Promise<ArrayBuffer> {
  const which = options.lod ?? 0
  let root: Object3D
  if (which === 'all') {
    root = vehicle.lod
  } else {
    const level = vehicle.lods.find((l) => l.level === which) ?? vehicle.lods[0]!
    root = level.group
  }
  const exporter = new GLTFExporter()
  const result = await exporter.parseAsync(root, {
    binary: true,
    trs: true,
    onlyVisible: false,
    includeCustomExtensions: false,
    animations: options.animations === false || which !== 0 ? [] : [...vehicle.animations],
  })
  if (!(result instanceof ArrayBuffer)) throw new Error('GLTFExporter did not return binary output')
  return result
}
