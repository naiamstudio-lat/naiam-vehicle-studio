/**
 * Development only: a scrub benchmark run inside the real window (the Tauri
 * webview has no devtools to profile with). It drags the first number field of
 * the Body tab back and forth for two seconds, the way a person would, and
 * reports frame times to the dev server's terminal. Triggered over the HMR
 * socket: `curl localhost:5173/__vehicle-generator/bench`.
 */
import { createMaterials, generateVehicle } from '../generator/index.ts'
import { vehicle } from './build.ts'
import { stage, state } from './context.ts'
import { renderInspector } from './inspector.ts'

async function scrubBench(): Promise<void> {
  const send = (message: string): void => { import.meta.hot?.send('vehicle-generator:bench', { message }) }
  const tab = state.tab
  state.tab = 'body'
  renderInspector()
  const field = document.querySelector<HTMLElement>('.nf')
  if (!field) { send('no number field found'); return }
  const r = field.getBoundingClientRect()
  const frames: number[] = []
  let last = performance.now()
  let on = true
  const tick = (t: number): void => { frames.push(t - last); last = t; if (on) requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
  const move = (x: number, type: string): void => { field.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, pointerId: 9, button: 0 })) }
  move(r.left + 30, 'pointerdown')
  for (let i = 0; i < 120; i += 1) {
    move(r.left + 30 + (i < 60 ? i : 120 - i) * 1.5, 'pointermove')
    await new Promise((res) => setTimeout(res, 16))
  }
  move(r.left + 30, 'pointerup')
  dispatchEvent(new PointerEvent('pointerup', { pointerId: 9 }))
  on = false
  const f = frames.slice(3).sort((a, b) => a - b)
  const at = (q: number): string => (f[Math.min(f.length - 1, Math.floor(f.length * q))] ?? 0).toFixed(1)
  send(`scrub: ${f.length} frames · median ${at(0.5)} ms · p90 ${at(0.9)} ms · max ${at(1)} ms · over 20 ms: ${f.filter((x) => x > 20).length} · ${navigator.userAgent.includes('Chrome') ? 'Chromium' : 'WebKit'}`)
  state.tab = tab
  renderInspector()
}

/**
 * What one scrub step costs without the frame loop (a hidden window has none):
 * build the coarse level, swap it in, draw, and wait for the GPU, with fresh
 * materials and with one shared set.
 */
async function stepBench(): Promise<void> {
  const send = (message: string): void => { import.meta.hot?.send('vehicle-generator:bench', { message }) }
  const device = (stage.renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } }).device
  const done = async (): Promise<void> => { if (device) await device.queue.onSubmittedWorkDone() }
  const base = state.spec
  for (const mode of ['fresh', 'shared'] as const) {
    const shared = createMaterials(base.paint)
    const times: number[] = []
    let prev: ReturnType<typeof generateVehicle> | null = null
    for (let i = 0; i < 24; i += 1) {
      const spec = { ...base, body: { ...base.body, length: base.body.length + (i % 12) * 0.02 } }
      const t0 = performance.now()
      const v = generateVehicle(spec, { lods: [2], interior: false, ...(mode === 'shared' ? { materials: shared } : {}) })
      stage.setVehicle(v, false)
      stage.render()
      await done()
      times.push(performance.now() - t0)
      prev?.dispose()
      prev = v
    }
    prev?.dispose()
    const f = times.slice(4).sort((a, b) => a - b)
    const at = (q: number): string => (f[Math.min(f.length - 1, Math.floor(f.length * q))] ?? 0).toFixed(1)
    send(`step (${mode} materials, ${stage.backend}): median ${at(0.5)} ms · p90 ${at(0.9)} ms · max ${at(1)} ms`)
  }
  if (vehicle) stage.setVehicle(vehicle, false)
}

if (import.meta.env.DEV) {
  import.meta.hot?.on('vehicle-generator:step', () => { void stepBench() })
  import.meta.hot?.on('vehicle-generator:bench', () => { void scrubBench() })
}
