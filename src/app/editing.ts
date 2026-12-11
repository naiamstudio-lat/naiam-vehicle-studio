/** Changing the spec: every edit is an undo step and saves itself shortly after. */
import { type BodyStyle, type PaintSpec, preset, randomSpec, styleLabel, type VehicleSpec } from '../generator/index.ts'
import { addEntry, updateEntry } from '../library/store.ts'
import { rebuild, vehicle } from './build.ts'
import { currentLibrary, effectiveSpec, notify, stage, state } from './context.ts'
import { commitLibrary } from './garage.ts'
import { renderAll } from './render.ts'
import { renderStatus } from './status.ts'

export const past: { spec: VehicleSpec; blend: number }[] = []
export const future: { spec: VehicleSpec; blend: number }[] = []
export let lastPush = 0
/** One undo step per gesture: edits within half a second of each other merge. */
export function checkpoint(): void {
  const now = performance.now()
  if (now - lastPush > 500) {
    past.push({ spec: state.spec, blend: state.blend })
    if (past.length > 200) past.shift()
    future.length = 0
  }
  lastPush = now
}
export function undo(): void {
  const prev = past.pop()
  if (!prev) { notify('Nothing to undo'); return }
  future.push({ spec: state.spec, blend: state.blend })
  restore(prev)
}
export function redo(): void {
  const next = future.pop()
  if (!next) { notify('Nothing to redo'); return }
  past.push({ spec: state.spec, blend: state.blend })
  restore(next)
}
export function restore(snapshot: { spec: VehicleSpec; blend: number }): void {
  const styleChanged = snapshot.spec.style !== state.spec.style
  state.spec = snapshot.spec
  state.blend = snapshot.blend
  lastPush = 0
  markDirty()
  rebuild(styleChanged)
  renderAll()
}

export function edit(mutate: (spec: VehicleSpec) => VehicleSpec, frame = false): void {
  checkpoint()
  state.spec = mutate(state.spec)
  markDirty()
  rebuild(frame)
}

export function editPaint(patch: Partial<PaintSpec>, needsRebuild = false): void {
  checkpoint()
  state.spec = { ...state.spec, paint: { ...state.spec.paint, ...patch } }
  markDirty()
  if (needsRebuild) rebuild()
  else {
    vehicle?.setPaint(state.spec.paint)
    stage.refreshPaint(state.spec.paint.finish)
  }
}

export let saveTimer = 0
/** Edits save themselves: the open entry is written shortly after the last change. */
export function markDirty(): void {
  state.dirty = true
  renderStatus()
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void save(), 600)
}

export async function save(): Promise<void> {
  clearTimeout(saveTimer)
  const lib = currentLibrary()
  if (!lib) return
  if (state.entryId && lib.entries.some((e) => e.id === state.entryId)) {
    await commitLibrary(updateEntry(lib, state.entryId, { spec: effectiveSpec() }))
  } else {
    const [next, entry] = addEntry(lib, styleLabel(state.spec.style), effectiveSpec())
    state.entryId = entry.id
    await commitLibrary(next)
  }
  state.dirty = false
  renderStatus()
}

/** A customs category: a numbered list of variants on the shelf and a panel of exact values. */
export function setStyle(style: BodyStyle): void {
  state.blend = 0
  edit((prev) => ({ ...preset(style, prev.seed), paint: prev.paint, mods: prev.mods.filter((m) => m.kind !== 'rollCage').concat(preset(style).mods) }), true)
}

export function randomise(style?: BodyStyle): void {
  const seed = Math.floor(Math.random() * 1e6)
  checkpoint()
  lastPush = 0
  const next = randomSpec(seed, style ? { style } : {})
  const styleChanged = next.style !== state.spec.style
  state.spec = next
  state.blend = 0
  markDirty()
  rebuild(styleChanged)
  renderAll()
}

/** The next seed of the same style, keeping the mods. */
export function nextSeed(): void {
  edit((s) => ({ ...randomSpec(s.seed + 1, { style: s.style }), mods: s.mods }))
  renderAll()
}

/** Back to the style's preset at the current seed. */
export function resetToPreset(): void {
  edit((s) => preset(s.style, s.seed), true)
  renderAll()
}
