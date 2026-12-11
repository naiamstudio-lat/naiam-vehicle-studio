/**
 * Development only: a showcase that steps the open vehicle through every body
 * style, keeping its paint and mods, then puts it back exactly as it was.
 * Nothing is saved or added to undo. Triggered over the HMR socket (see
 * vite.config.ts): `curl localhost:5173/__vehicle-generator/showcase?interval=300`.
 */
import { BODY_STYLES, preset } from '../generator/index.ts'
import { rebuild } from './build.ts'
import { state } from './context.ts'
import { renderAll } from './render.ts'

let running = false

export async function runShowcase(interval: number): Promise<void> {
  if (running) return
  running = true
  const original = { spec: state.spec, blend: state.blend }
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  try {
    state.blend = 0
    for (const style of BODY_STYLES) {
      state.spec = { ...preset(style, original.spec.seed), paint: original.spec.paint, mods: original.spec.mods }
      rebuild(true)
      renderAll()
      await sleep(interval)
    }
  } finally {
    state.spec = original.spec
    state.blend = original.blend
    rebuild(true)
    renderAll()
    running = false
  }
}

if (import.meta.env.DEV) {
  import.meta.hot?.on('vehicle-generator:showcase', (data: { interval?: number }) => {
    void runShowcase(Math.max(50, Number(data.interval) || 300))
  })
}
