import { BODY_STYLES, MOD_KINDS, preset } from '../generator/index.ts'
import type { BodyStyle, ModSpec, VehicleSpec } from '../generator/index.ts'

/**
 * Vehicle libraries: named collections of saved specs.
 *
 * An entry stores the SPEC, never the mesh. A spec is a few hundred bytes of
 * JSON and regenerates the same vehicle byte for byte, so a library of a
 * thousand cars is smaller than one exported GLB and never goes stale when the
 * generator improves.
 *
 * The file format is versioned and forgiving: a spec missing fields (saved by
 * an older version, or written by hand) is completed from its style's preset
 * instead of being rejected.
 */
export interface LibraryEntry {
  readonly id: string
  readonly name: string
  readonly spec: VehicleSpec
  readonly created: number
  readonly updated: number
  /** Small PNG data URL, optional. */
  readonly thumbnail?: string
}

export interface Library {
  readonly id: string
  readonly name: string
  readonly entries: readonly LibraryEntry[]
  readonly created: number
  readonly updated: number
}

export const LIBRARY_FORMAT = 'vehicle-generator-library'
export const LIBRARY_VERSION = 1

export interface LibraryFile {
  readonly format: typeof LIBRARY_FORMAT
  readonly version: number
  readonly name: string
  readonly entries: readonly { readonly name: string; readonly spec: VehicleSpec; readonly created?: number; readonly updated?: number }[]
}

let counter = 0
export function newId(prefix = 'id'): string {
  counter += 1
  const random = Math.floor(Math.random() * 0xffffffff).toString(36)
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${random}`
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Completes a possibly partial spec from its style's preset. */
export function normalizeSpec(raw: unknown): VehicleSpec {
  if (!isObject(raw)) throw new Error('spec is not an object')
  const style = BODY_STYLES.includes(raw.style as BodyStyle) ? (raw.style as BodyStyle) : 'sedan'
  const base = preset(style)
  const merge = <T extends object>(fallback: T, value: unknown): T => {
    if (!isObject(value)) return fallback
    const out: Record<string, unknown> = { ...(fallback as Record<string, unknown>) }
    for (const [key, v] of Object.entries(fallback)) {
      const given = value[key]
      if (given === undefined) continue
      if (typeof v === 'number' && typeof given === 'number' && Number.isFinite(given)) out[key] = given
      else if (typeof v === 'string' && typeof given === 'string') out[key] = given
      else if (v === null || isObject(v) || isObject(given)) out[key] = given
    }
    return out as T
  }
  const mods: ModSpec[] = Array.isArray(raw.mods)
    ? raw.mods.filter((m): m is ModSpec => isObject(m) && MOD_KINDS.includes(m.kind as ModSpec['kind']))
      .map((m) => ({ kind: m.kind, ...(isObject(m.params) ? { params: m.params as ModSpec['params'] } : {}) }))
    : [...base.mods]
  return {
    style,
    seed: typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? Math.floor(raw.seed) : base.seed,
    body: merge(base.body, raw.body),
    wheels: merge(base.wheels, raw.wheels),
    chassis: merge(base.chassis, raw.chassis),
    cargo: merge(base.cargo, raw.cargo),
    paint: merge(base.paint, raw.paint),
    mods,
  }
}

export function toLibraryFile(library: Library): LibraryFile {
  return {
    format: LIBRARY_FORMAT,
    version: LIBRARY_VERSION,
    name: library.name,
    entries: library.entries.map((e) => ({ name: e.name, spec: e.spec, created: e.created, updated: e.updated })),
  }
}

/** Parses and validates a library file. Throws with a readable message. */
export function parseLibrary(raw: unknown): Library {
  if (!isObject(raw)) throw new Error('not a library file')
  if (raw.format !== LIBRARY_FORMAT) throw new Error(`not a ${LIBRARY_FORMAT} file`)
  if (typeof raw.version !== 'number' || raw.version > LIBRARY_VERSION) {
    throw new Error(`unsupported library version ${String(raw.version)}`)
  }
  if (!Array.isArray(raw.entries)) throw new Error('library has no entries array')
  const now = Date.now()
  const entries: LibraryEntry[] = raw.entries.map((e: unknown, i: number) => {
    if (!isObject(e)) throw new Error(`entry ${i + 1} is not an object`)
    return {
      id: newId('car'),
      name: typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 80) : `Vehicle ${i + 1}`,
      spec: normalizeSpec(e.spec),
      created: typeof e.created === 'number' ? e.created : now,
      updated: typeof e.updated === 'number' ? e.updated : now,
    }
  })
  return {
    id: newId('lib'),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : 'Imported library',
    entries,
    created: now,
    updated: now,
  }
}

/** "Name", "Name copy", "Name copy 2", … unique within a list. */
export function uniqueName(name: string, taken: readonly string[]): string {
  if (!taken.includes(name)) return name
  const base = name.replace(/ copy( \d+)?$/, '')
  for (let k = 1; ; k += 1) {
    const candidate = k === 1 ? `${base} copy` : `${base} copy ${k}`
    if (!taken.includes(candidate)) return candidate
  }
}
