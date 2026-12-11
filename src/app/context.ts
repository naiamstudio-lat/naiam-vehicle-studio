/** Shared studio state and small helpers every part of the studio reads. */
import { blendSpecs, type BodyStyle, type OpenablePart, preset, styleLabel, type VehicleSpec } from '../generator/index.ts'
import type { Library, LibraryEntry } from '../library/format.ts'
import { LibraryStore } from '../library/store.ts'
import { Stage } from './scene.ts'
import { el } from './ui.ts'

export type Tab = 'vehicle' | 'body' | 'part' | 'paint' | 'wheels' | 'rig'
export type ExportTarget = 'glb' | 'glb-lods' | 'spec'

export const state = {
  spec: preset('hatchback', 1) as VehicleSpec,
  blendWith: 'suv' as BodyStyle,
  blend: 0,
  tab: 'part' as Tab,
  cat: 'style',
  randomStyle: false,
  libraries: [] as Library[],
  libraryId: '',
  entryId: '' as string,
  checked: new Set<string>(),
  renaming: '',
  dirty: false,
  steer: 0,
  drive: false,
  speed: 0,
  open: {} as Partial<Record<OpenablePart, number>>,
  head: false,
  brake: false,
}

export const store = new LibraryStore()

export const notice = el('span', { class: 'notice' })
export let noticeTimer = 0
export function notify(text: string): void {
  notice.textContent = text
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.textContent = '' }, 4000)
}

export function effectiveSpec(): VehicleSpec {
  return state.blend > 0 ? blendSpecs(state.spec, { ...preset(state.blendWith, state.spec.seed), paint: state.spec.paint, mods: state.spec.mods }, state.blend) : state.spec
}

export function currentLibrary(): Library | undefined {
  return state.libraries.find((l) => l.id === state.libraryId)
}
export function currentEntry(): LibraryEntry | undefined {
  return currentLibrary()?.entries.find((e) => e.id === state.entryId)
}
export function currentName(): string {
  return currentEntry()?.name ?? styleLabel(state.spec.style)
}
export const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vehicle'

/** Rolls the open vehicle (undoable); `style` keeps it within one style. */
export let stage!: Stage
export function setStage(s: Stage): void { stage = s }
