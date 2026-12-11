/*
 * The studio: one window, laid out like a 3D editor. A top bar (menus,
 * command search, Drive and the Export button), the garage and the customs
 * categories on the left, the viewport with its variant shelf in the middle,
 * a properties editor with vertical tabs on the right, a status bar below.
 * Every edit saves itself and can be undone. This file only boots it.
 */
import './devlog.ts'
import './studio.css'
import './layout.ts'
import './keys.ts'

import { BODY_STYLES, preset, styleLabel } from '../generator/index.ts'
import { addEntry, createLibrary } from '../library/store.ts'
import { rebuild, vehicle } from './build.ts'
import { currentLibrary, setStage, stage, state, store } from './context.ts'
import { category } from './customs.ts'
import { canvas, menubar, monitor } from './layout.ts'
import { markWindowReady, renderMenubar } from './menubar.ts'
import { drive, perfHud, perfOn, resize, speedo } from './play.ts'
import { remembered } from './prefs.ts'
import { renderAll } from './render.ts'
import { restoreSession } from './resume.ts'
import './showcase.ts'
import './devbench.ts'
import { Stage } from './scene.ts'
import { renderStatus } from './status.ts'
import { el } from './ui.ts'
import { mountWindowControls } from './windowbar.ts'

try {
  setStage(await Stage.create(canvas))
} catch (error) {
  monitor.append(el('div', { class: 'fatal' }, el('b', {}, 'The renderer could not start.'), el('span', {}, String(error))))
  throw error
}

/* ------------------------------------------------------------------ garage */

await store.open()
state.libraries = await store.all()
if (state.libraries.length === 0) {
  // First run: a starter garage with one of every body style.
  let lib = createLibrary('Starter garage')
  for (const style of BODY_STYLES) [lib] = addEntry(lib, styleLabel(style), preset(style))
  state.libraries = [lib]
  await store.put(lib)
} else {
  // Starter entries never saved over (updated === created) are still the
  // preset they were seeded from; refresh them so a preset change reaches an
  // old garage instead of the studio showing the frozen copy.
  for (const lib of state.libraries) {
    if (lib.name !== 'Starter garage') continue
    const stale = lib.entries.filter((e) => e.updated === e.created && e.name === styleLabel(e.spec.style) && JSON.stringify(e.spec) !== JSON.stringify(preset(e.spec.style)))
    if (stale.length === 0) continue
    const fresh = { ...lib, entries: lib.entries.map((e) => (stale.includes(e) ? { ...e, spec: preset(e.spec.style) } : e)) }
    state.libraries = state.libraries.map((l) => (l.id === lib.id ? fresh : l))
    await store.put(fresh)
  }
}
// Open the vehicle that was open last; the garage's first one only on a first run.
const [lastLibrary, lastEntry] = remembered('last-open', '').split('/')
const reopened = state.libraries.find((l) => l.id === lastLibrary)
state.libraryId = (reopened ?? state.libraries[0]!).id
const first = currentLibrary()?.entries.find((e) => e.id === lastEntry) ?? currentLibrary()?.entries[0]
if (first) {
  state.entryId = first.id
  state.spec = first.spec
}

// In development a reload (a Vite full reload, a cage rebuilt by
// `cages:watch`) comes back where it left off: the same entry, tab, part and
// camera, and unsaved edits. A clean entry is re-read so it shows the current preset.
restoreSession()
renderMenubar()
await mountWindowControls(menubar)
markWindowReady()
renderAll()

/* ------------------------------------------------------------- render loop */

new ResizeObserver(resize).observe(monitor)
resize()
rebuild(true)
stage.look(category().view)

let last = performance.now()
let prevFrame = performance.now()
let lodShown: number | null = null
stage.renderer.setAnimationLoop(() => {
  const now = performance.now()
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  if (drive?.active) {
    drive.sample(now - prevFrame)
    prevFrame = now
    drive.update(dt)
    drive.render()
    speedo.textContent = `${Math.round(drive.speed * 3.6)} km/h`
    if (perfOn) {
      const s = drive.stats
      perfHud.textContent = `${s.median.toFixed(1)} ms median · ${s.p95.toFixed(1)} ms p95 · ${s.fps.toFixed(0)} fps\nready in ${drive.readyMs.toFixed(0)} ms (${Object.entries(drive.timings).map(([k, v]) => `${k} ${v}`).join(', ')})`
    }
    return
  }
  prevFrame = now
  if (vehicle && state.drive) vehicle.rig.update(dt, state.speed || 8)
  stage.render()
  const shown = stage.visibleLevel()
  if (shown !== lodShown) { lodShown = shown; renderStatus() }
})
