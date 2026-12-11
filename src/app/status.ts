/** The status bar. */
import { lastBuildMs, vehicle } from './build.ts'
import { currentName, notice, stage, state, store } from './context.ts'
import { statusbar } from './layout.ts'
import { el } from './ui.ts'

export function renderStatus(): void {
  const size = vehicle?.bounds.getSize(vehicle.bounds.min.clone())
  const lod0 = vehicle?.lods.find((l) => l.level === 0)
  const shown = stage.visibleLevel()
  statusbar.replaceChildren(
    el('span', { class: 'hints' }, 'Drag orbit · Right-drag pan · Wheel zoom · F frame · ↑↓ part · ←→ variant · F3 search'),
    notice,
    el('span', { class: 'stats' },
      vehicle ? `${currentName()} · LOD${shown ?? '–'} on screen · LOD0 ${lod0?.triangles.toLocaleString('en') ?? '–'} tris · ${size!.z.toFixed(2)} × ${size!.x.toFixed(2)} × ${size!.y.toFixed(2)} m · ${lastBuildMs.toFixed(0)} ms` : ''),
    el('span', { class: state.dirty ? 'saving' : 'saved' }, state.dirty ? 'Saving…' : store.persistent ? 'Saved' : 'In memory only'),
    el('span', { class: 'backend' }, stage.backend),
  )
}
