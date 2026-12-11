/** Development only: a reload comes back where it left off. */
import type { BodyStyle, VehicleSpec } from '../generator/index.ts'
import { setResumeView } from './build.ts'
import { stage, state, type Tab } from './context.ts'
import { CATEGORIES } from './customs.ts'
import { markDirty } from './editing.ts'
import { TABS } from './inspector.ts'

export const RESUME = 'vehicle-generator:resume'
export interface Resume {
  readonly libraryId: string; readonly entryId: string; readonly spec: VehicleSpec; readonly dirty: boolean
  readonly tab: Tab; readonly cat: string; readonly blendWith: BodyStyle; readonly blend: number
  readonly camera: number[]; readonly target: number[]
}
/**
 * Restores the entry, tab, part and camera a development reload left, and
 * remembers them for the next one. Runs after the garage is loaded.
 */
export function restoreSession(): void {
  if (!import.meta.env.DEV) return
  let saved: Resume | null = null
  try { saved = JSON.parse(sessionStorage.getItem(RESUME) ?? 'null') as Resume | null } catch { saved = null }
  const lib = saved && state.libraries.find((l) => l.id === saved.libraryId)
  const entry = lib && lib.entries.find((e) => e.id === saved!.entryId)
  if (saved && lib) {
    state.libraryId = lib.id
    state.entryId = entry ? entry.id : ''
    state.spec = saved.dirty || !entry ? saved.spec : entry.spec
    state.dirty = saved.dirty
    if (TABS.some((t) => t.id === saved.tab)) state.tab = saved.tab
    if (CATEGORIES.some((c) => c.id === saved.cat)) state.cat = saved.cat
    state.blendWith = saved.blendWith
    state.blend = saved.blend
    setResumeView({ camera: saved.camera, target: saved.target })
    if (state.dirty) markDirty()
  }
  const keep = (): void => {
    if (!stage) return
    const resume: Resume = {
      libraryId: state.libraryId, entryId: state.entryId, spec: state.spec, dirty: state.dirty,
      tab: state.tab, cat: state.cat, blendWith: state.blendWith, blend: state.blend,
      camera: stage.camera.position.toArray(), target: stage.controls.target.toArray(),
    }
    try { sessionStorage.setItem(RESUME, JSON.stringify(resume)) } catch { /* storage blocked: start fresh next time */ }
  }
  // WebKit does not always fire pagehide on a dev reload, so the session is also kept every second.
  addEventListener('pagehide', keep)
  setInterval(keep, 1000)
  import.meta.hot?.on('vite:beforeFullReload', keep)
}
