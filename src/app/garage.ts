/** The garage: collections and their vehicles. */
import { styleLabel } from '../generator/index.ts'
import { type Library, type LibraryEntry, normalizeSpec, parseLibrary, toLibraryFile } from '../library/format.ts'
import { addEntry, createLibrary, duplicateEntry, moveEntry, removeEntry, renameEntry } from '../library/store.ts'
import { rebuild, vehicle } from './build.ts'
import { currentLibrary, notify, slug, state, store } from './context.ts'
import { future, past, save, saveTimer } from './editing.ts'
import { exportTarget, runExport, TARGETS } from './exporting.ts'
import { icon, ICON } from './icons.ts'
import { renderInspector } from './inspector.ts'
import { garageHost } from './layout.ts'
import { renderMenubar } from './menubar.ts'
import { closePopover, openNew, popover } from './popovers.ts'
import { remember } from './prefs.ts'
import { renderAll } from './render.ts'
import { renderStatus } from './status.ts'
import { dialog, download, el, pickFile, showMenu } from './ui.ts'

export async function commitLibrary(library: Library): Promise<void> {
  state.libraries = state.libraries.map((l) => (l.id === library.id ? library : l))
  if (!state.libraries.some((l) => l.id === library.id)) state.libraries.push(library)
  await store.put(library)
  renderGarage()
}

export function renderGarage(): void {
  const lib = currentLibrary()
  const picker = el('select', { 'aria-label': 'Collection' }) as HTMLSelectElement
  for (const l of state.libraries) picker.append(el('option', { value: l.id, selected: l.id === state.libraryId }, `${l.name} · ${l.entries.length}`))
  picker.addEventListener('change', () => {
    state.libraryId = picker.value
    state.checked.clear()
    const first = currentLibrary()?.entries[0]
    if (first) loadEntry(first)
    else renderAll()
  })
  const add = el('button', { type: 'button', class: 'icon-button accent new-button', 'aria-label': 'New vehicle', title: 'New vehicle (N)' }, icon(ICON.plus, 12))
  add.addEventListener('click', () => (popover === 'new' ? closePopover() : openNew()))
  const more = el('button', { type: 'button', class: 'icon-button', 'aria-label': 'Collection menu' }, icon(ICON.more))
  more.addEventListener('click', () => {
    const r = more.getBoundingClientRect()
    showMenu(r.left, r.bottom + 4, [
      { label: 'New collection…', run: () => void newLibrary() },
      { label: 'Rename collection…', run: () => void renameLibrary() },
      { label: 'Import collection or spec JSON…', run: () => void importLibrary() },
      { label: 'Export collection JSON', run: () => exportLibrary() },
      'separator',
      { label: 'Tick all', run: () => { for (const e of lib?.entries ?? []) state.checked.add(e.id); renderGarage() } },
      { label: 'Untick all', run: () => { state.checked.clear(); renderGarage() } },
      'separator',
      { label: 'Delete collection…', danger: true, disabled: state.libraries.length <= 1, run: () => deleteLibrary() },
    ])
  })

  const list = el('ul', { class: 'entries', 'aria-label': 'Vehicles' })
  for (const [index, entry] of (lib?.entries ?? []).entries()) {
    const on = entry.id === state.entryId
    const tick = el('input', { type: 'checkbox', checked: state.checked.has(entry.id), 'aria-label': `Include ${entry.name} in export` }) as HTMLInputElement
    tick.addEventListener('click', (e) => e.stopPropagation())
    tick.addEventListener('change', () => {
      if (tick.checked) state.checked.add(entry.id)
      else state.checked.delete(entry.id)
      renderMenubar()
    })
    const name = state.renaming === entry.id ? renameInput(entry) : el('span', { class: 'name' }, entry.name)
    const row = el('li', { class: `entry${on ? ' on' : ''}`, draggable: 'true', title: `${styleLabel(entry.spec.style)} · seed ${entry.spec.seed}` },
      tick, el('span', { class: 'dot', style: `background:${entry.spec.paint.primary}` }), name, el('span', { class: 'meta' }, styleLabel(entry.spec.style)))
    row.addEventListener('click', () => { if (state.renaming !== entry.id) loadEntry(entry) })
    row.addEventListener('dblclick', () => { state.renaming = entry.id; renderGarage() })
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      showMenu(e.clientX, e.clientY, [
        { label: 'Open', run: () => loadEntry(entry) },
        { label: 'Rename', kbd: 'F2', run: () => { state.renaming = entry.id; renderGarage() } },
        { label: 'Duplicate', kbd: 'Ctrl+D', run: () => void duplicate(entry.id) },
        { label: `Export ${TARGETS[exportTarget].label}`, run: () => { loadEntry(entry); void runExport(exportTarget) } },
        'separator',
        { label: 'Delete', kbd: 'Del', danger: true, run: () => void deleteEntry(entry.id) },
      ])
    })
    row.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('text/plain', entry.id) })
    row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drop-over') })
    row.addEventListener('dragleave', () => row.classList.remove('drop-over'))
    row.addEventListener('drop', (e) => {
      e.preventDefault()
      row.classList.remove('drop-over')
      const id = e.dataTransfer?.getData('text/plain')
      if (id && lib) void commitLibrary(moveEntry(lib, id, index))
    })
    list.append(row)
  }
  garageHost.replaceChildren(
    el('header', { class: 'area-head' }, el('b', {}, 'Garage'), add, more),
    el('div', { class: 'lib-picker' }, picker),
    lib && lib.entries.length > 0 ? list
      : el('div', { class: 'empty' }, el('b', {}, 'No vehicles yet'), 'Press N for a new vehicle, or R to roll a random one.'),
  )
  renderStatus()
}

export function renameInput(entry: LibraryEntry): HTMLElement {
  const input = el('input', { type: 'text', value: entry.name, 'aria-label': 'Vehicle name' }) as HTMLInputElement
  const finish = (commit: boolean): void => {
    if (state.renaming !== entry.id) return
    state.renaming = ''
    const lib = currentLibrary()
    if (commit && lib) void commitLibrary(renameEntry(lib, entry.id, input.value))
    else renderGarage()
    renderInspector()
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true)
    if (e.key === 'Escape') finish(false)
    e.stopPropagation()
  })
  input.addEventListener('click', (e) => e.stopPropagation())
  input.addEventListener('blur', () => finish(true))
  setTimeout(() => { input.focus(); input.select() })
  return input
}

export function loadEntry(entry: LibraryEntry): void {
  if (state.dirty) void save()
  const styleChanged = entry.spec.style !== state.spec.style
  state.entryId = entry.id
  state.spec = entry.spec
  // The studio reopens on the vehicle that was open last, not the first in the garage.
  remember('last-open', `${state.libraryId}/${entry.id}`)
  state.blend = 0
  state.dirty = false
  past.length = 0
  future.length = 0
  rebuild(styleChanged || !vehicle)
  renderAll()
}

export async function duplicate(id: string): Promise<void> {
  const lib = currentLibrary()
  if (!lib || !id) return
  if (state.dirty) await save()
  const [next, copy] = duplicateEntry(currentLibrary()!, id)
  await commitLibrary(next)
  if (copy) { loadEntry(copy); notify(`Duplicated as “${copy.name}”`) }
}

export async function deleteEntry(id: string): Promise<void> {
  const lib = currentLibrary()
  if (!lib || !id) return
  const entry = lib.entries.find((e) => e.id === id)
  const index = lib.entries.findIndex((e) => e.id === id)
  const next = removeEntry(lib, id)
  state.checked.delete(id)
  clearTimeout(saveTimer)
  state.dirty = false
  await commitLibrary(next)
  if (state.entryId === id) {
    const neighbour = next.entries[Math.min(index, next.entries.length - 1)]
    if (neighbour) loadEntry(neighbour)
    else { state.entryId = ''; renderAll() }
  }
  if (entry) notify(`Deleted “${entry.name}”`)
}

export async function newLibrary(): Promise<void> {
  const name = window.prompt('Collection name', `Garage ${state.libraries.length + 1}`)
  if (!name) return
  const lib = createLibrary(name.trim().slice(0, 80) || 'Garage')
  state.libraryId = lib.id
  state.entryId = ''
  state.checked.clear()
  await commitLibrary(lib)
  renderAll()
}

export async function renameLibrary(): Promise<void> {
  const lib = currentLibrary()
  if (!lib) return
  const name = window.prompt('Rename collection', lib.name)
  if (!name) return
  await commitLibrary({ ...lib, name: name.trim().slice(0, 80) || lib.name, updated: Date.now() })
}

export function deleteLibrary(): void {
  const lib = currentLibrary()
  if (!lib || state.libraries.length <= 1) return
  dialog('Delete collection', el('p', {}, `Delete “${lib.name}” and its ${lib.entries.length} vehicles? Export it first if you may want it back.`), [
    { label: 'Cancel' },
    {
      label: 'Delete', primary: true, run: () => {
        state.libraries = state.libraries.filter((l) => l.id !== lib.id)
        void store.remove(lib.id)
        state.libraryId = state.libraries[0]!.id
        state.checked.clear()
        const first = currentLibrary()?.entries[0]
        if (first) loadEntry(first)
        else { state.entryId = ''; renderAll() }
        notify(`Deleted collection “${lib.name}”`)
      },
    },
  ])
}

export async function importLibrary(): Promise<void> {
  const file = await pickFile('.json,application/json')
  if (!file) return
  try {
    const raw = JSON.parse(await file.text()) as unknown
    if (raw && typeof raw === 'object' && (raw as { format?: string }).format) {
      const lib = parseLibrary(raw)
      state.libraryId = lib.id
      state.checked.clear()
      await commitLibrary(lib)
      const first = lib.entries[0]
      if (first) loadEntry(first)
      notify(`Imported “${lib.name}” · ${lib.entries.length} vehicles`)
      return
    }
    // A single spec JSON: add it to the current collection instead.
    const spec = normalizeSpec(raw)
    const [next, entry] = addEntry(currentLibrary()!, file.name.replace(/\.json$/i, ''), spec)
    await commitLibrary(next)
    loadEntry(entry)
    notify('Imported one vehicle')
  } catch (error) {
    dialog('Import failed', el('p', {}, String(error instanceof Error ? error.message : error)), [{ label: 'OK', primary: true }])
  }
}

export function exportLibrary(): void {
  const lib = currentLibrary()
  if (!lib) return
  download(`${slug(lib.name)}.vehicle-generator.json`, JSON.stringify(toLibraryFile(lib), null, 2), 'application/json')
}
