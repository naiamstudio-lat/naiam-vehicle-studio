/** Export: the split button, the export popover and the writers. */
import { exportVehicleGlb, generateVehicle } from '../generator/index.ts'
import type { LibraryEntry } from '../library/format.ts'
import { zip } from '../library/zip.ts'
import { vehicle } from './build.ts'
import { currentEntry, currentLibrary, currentName, effectiveSpec, type ExportTarget, notify, slug, state } from './context.ts'
import { icon, ICON } from './icons.ts'
import { renderMenubar } from './menubar.ts'
import { remember, remembered } from './prefs.ts'
import { closePopover, popHeader, popover, showPopover } from './popovers.ts'
import { download, el } from './ui.ts'

export let exportTarget = remembered('export-target', 'glb') as ExportTarget

export const TARGETS: Readonly<Record<ExportTarget, { label: string; short: string; badge: string; note: string; file: (name: string) => string }>> = {
  glb: { label: 'GLB', short: 'GLB', badge: 'GLB', note: 'Model, rig animations and collider in one file, for any engine or 3D tool.', file: (n) => `${n}.glb` },
  'glb-lods': { label: 'GLB with all LODs', short: 'GLB · LODs', badge: 'LOD', note: 'The same file with LOD1 and LOD2 alongside LOD0, named for engines that pick a level by distance.', file: (n) => `${n}-lods.glb` },
  spec: { label: 'Spec JSON', short: 'Spec', badge: '{ }', note: 'A few hundred bytes that rebuild this exact vehicle, vertex for vertex.', file: (n) => `${n}.json` },
}
export const PLANNED = [['GD', 'Godot 4'], ['U', 'Unity'], ['UE', 'Unreal 5']] as const

/** The vehicles an export covers: the ticked ones, or the open one. */
export function exportSet(): LibraryEntry[] {
  const lib = currentLibrary()
  const ticked = lib?.entries.filter((e) => state.checked.has(e.id)) ?? []
  if (ticked.length > 0) return ticked
  const entry = currentEntry()
  return entry ? [entry] : []
}

export function exportButton(): HTMLElement {
  const n = exportSet().length
  const main = el('button', { type: 'button', class: 'export-main', title: 'Ctrl+E' }, icon(ICON.export),
    n > 1 ? `Export ${n} · ${TARGETS[exportTarget].short}` : `Export · ${TARGETS[exportTarget].short}`)
  main.addEventListener('click', () => void runExport(exportTarget))
  const more = el('button', { type: 'button', class: 'export-more', 'aria-label': 'Export options', 'aria-expanded': String(popover === 'export') }, icon(ICON.chevron, 12))
  more.addEventListener('click', () => (popover === 'export' ? closePopover() : openExport()))
  return el('div', { class: 'export-split' }, main, more)
}

export async function runExport(target: ExportTarget): Promise<void> {
  const set = exportSet()
  if (set.length === 0) { notify('Nothing to export'); return }
  if (set.length === 1 && set[0]!.id === state.entryId) {
    const name = slug(set[0]!.name)
    if (target === 'spec') download(TARGETS.spec.file(name), JSON.stringify(effectiveSpec(), null, 2), 'application/json')
    else if (vehicle) {
      const buffer = await exportVehicleGlb(vehicle, { lod: target === 'glb-lods' ? 'all' : 0 })
      download(TARGETS[target].file(name), buffer, 'model/gltf-binary')
      notify(`Exported ${TARGETS[target].file(name)} · ${(buffer.byteLength / 1024).toFixed(0)} KB`)
      return
    }
    notify(`Exported ${TARGETS[target].file(name)}`)
    return
  }
  const files: { name: string; data: Uint8Array }[] = []
  const used = new Set<string>()
  for (const [i, entry] of set.entries()) {
    notify(`Exporting ${i + 1} / ${set.length}…`)
    await new Promise((r) => setTimeout(r))
    let name = slug(entry.name)
    for (let k = 2; used.has(name); k += 1) name = `${slug(entry.name)}-${k}`
    used.add(name)
    if (target === 'spec') {
      files.push({ name: TARGETS.spec.file(name), data: new TextEncoder().encode(JSON.stringify(entry.spec, null, 2)) })
      continue
    }
    const v = generateVehicle(entry.spec, { lods: target === 'glb-lods' ? [0, 1, 2] : [0] })
    const buffer = await exportVehicleGlb(v, { lod: target === 'glb-lods' ? 'all' : 0 })
    v.dispose()
    files.push({ name: TARGETS[target].file(name), data: new Uint8Array(buffer) })
  }
  download(`${slug(currentLibrary()?.name ?? 'vehicles')}-${set.length}.zip`, zip(files), 'application/zip')
  notify(`Exported ${set.length} vehicles`)
}

export function openExport(): void {
  const set = exportSet()
  const body = el('div', { class: 'pop-body' })
  const paint = (): void => {
    const targets = el('div', { class: 'targets', role: 'radiogroup', 'aria-label': 'Format' })
    for (const id of Object.keys(TARGETS) as ExportTarget[]) {
      const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(id === exportTarget), class: `target${id === exportTarget ? ' on' : ''}` },
        el('span', { class: 'badge' }, TARGETS[id].badge), el('span', {}, TARGETS[id].label))
      b.addEventListener('click', () => { exportTarget = id; remember('export-target', id); paint(); renderMenubar() })
      targets.append(b)
    }
    for (const [badge, label] of PLANNED) {
      targets.append(el('button', { type: 'button', class: 'target', disabled: true, title: 'Planned: one-click import into the engine' },
        el('span', { class: 'badge' }, badge), el('span', {}, label), el('small', {}, 'planned')))
    }
    const names = set.map((e) => TARGETS[exportTarget].file(slug(e.name)))
    const files = el('ul', { class: 'files' }, ...(set.length > 1
      ? [el('li', {}, el('code', {}, `${slug(currentLibrary()?.name ?? 'vehicles')}-${set.length}.zip`), el('span', {}, `${set.length} files`)), ...names.slice(0, 4).map((n) => el('li', { class: 'inner' }, el('code', {}, n))), ...(names.length > 4 ? [el('li', { class: 'inner' }, el('span', {}, `and ${names.length - 4} more`))] : [])]
      : names.map((n) => el('li', {}, el('code', {}, n)))))
    const go = el('button', { type: 'button', class: 'primary' }, icon(ICON.export), set.length > 1 ? `Export ${set.length} vehicles` : 'Export')
    go.addEventListener('click', () => { closePopover(); void runExport(exportTarget) })
    body.replaceChildren(
      targets,
      el('p', { class: 'hint' }, TARGETS[exportTarget].note),
      files,
      el('p', { class: 'hint' }, set.length > 1 ? 'Ticked vehicles in the garage are exported together.' : 'Tick vehicles in the garage to export several at once.'),
      el('footer', {}, el('span', { class: 'hint' }, 'Saved to your downloads'), go),
    )
  }
  paint()
  showPopover('export', el('section', { class: 'popover export-pop', role: 'dialog', 'aria-label': 'Export' },
    popHeader(set.length > 1 ? `Export ${set.length} vehicles` : `Export ${set[0]?.name ?? currentName()}`), body))
  renderMenubar()
}
