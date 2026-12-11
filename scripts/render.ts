/**
 * Offline renders, no browser.
 *
 *   bun scripts/render.ts                     contact sheet of every body style
 *   bun scripts/render.ts --style pickup      one style, large
 *   bun scripts/render.ts --random 12         a sheet of random vehicles
 *   bun scripts/render.ts --lods sedan        LOD0 / LOD1 / LOD2 side by side
 *   bun scripts/render.ts --rig hatchback     doors, bonnet and boot open, wheels steered
 *   bun scripts/render.ts --out media         write into media/ instead of renders/
 */
import { mkdir, writeFile } from 'node:fs/promises'


import {
  BODY_STYLES,
  type BodyStyle,
  generateVehicle,
  type LodLevel,
  preset,
  randomSpec,
  type VehicleSpec,
} from '../src/generator/index.ts'
import { encodePng, render, tile, type Frame } from './raster.ts'

const args = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] : undefined
}
const outDir = flag('out') ?? 'renders'
const size = Number(flag('size') ?? 360)
await mkdir(outDir, { recursive: true })

function shot(spec: VehicleSpec, level: LodLevel = 0, pose?: (v: ReturnType<typeof generateVehicle>) => void, w = size, h = Math.round(size * 0.62)): Frame {
  const vehicle = generateVehicle(spec, { lods: [level] })
  pose?.(vehicle)
  const frame = render(vehicle.lods[0]!.group, { width: w, height: h })
  vehicle.dispose()
  return frame
}

const style = flag('style') as BodyStyle | undefined
const lods = flag('lods') as BodyStyle | undefined
const rig = flag('rig') as BodyStyle | undefined
const random = flag('random')

if (style) {
  await writeFile(`${outDir}/${style}.png`, encodePng(shot(preset(style), 0, undefined, 1200, 720)))
  console.log(`${style} → ${outDir}/${style}.png`)
} else if (lods) {
  const frames = ([0, 1, 2] as const).map((level) => shot(preset(lods), level))
  await writeFile(`${outDir}/lods.png`, encodePng(tile(frames, 3)))
  console.log(`${lods} LOD0/1/2 → ${outDir}/lods.png`)
} else if (rig) {
  const frame = shot(preset(rig), 0, (v) => {
    for (const part of v.rig.openables) v.rig.open(part, 1)
    v.rig.setSteer(0.45)
    v.rig.setHeadlights(true)
    v.rig.setBrake(true)
  }, 1200, 720)
  await writeFile(`${outDir}/rig.png`, encodePng(frame))
  console.log(`${rig} rigged → ${outDir}/rig.png`)
} else if (random) {
  const count = Number(random)
  const frames: Frame[] = []
  for (let k = 0; k < count; k += 1) frames.push(shot(randomSpec(1000 + k)))
  await writeFile(`${outDir}/random.png`, encodePng(tile(frames, 4)))
  console.log(`${count} random vehicles → ${outDir}/random.png`)
} else {
  const frames: Frame[] = []
  for (const s of BODY_STYLES) {
    frames.push(shot(preset(s)))
    console.log(`  ${s}`)
  }
  const sheet = tile(frames, 4)
  await writeFile(`${outDir}/styles.png`, encodePng(sheet))
  console.log(`${frames.length} styles → ${outDir}/styles.png (${sheet.width}×${sheet.height})`)
}
