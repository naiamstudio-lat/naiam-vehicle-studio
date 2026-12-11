import type { VehicleSpec } from '../generator/index.ts'
import { type Library, type LibraryEntry, newId, uniqueName } from './format.ts'

/**
 * Library operations and persistence.
 *
 * The operations are pure (library in, library out) so they are trivial to
 * test and to undo. Persistence is IndexedDB, one record per library; when
 * IndexedDB is unavailable (private mode, a locked-down webview) the store
 * keeps working in memory and says so through `persistent`.
 */

export function createLibrary(name: string): Library {
  const now = Date.now()
  return { id: newId('lib'), name, entries: [], created: now, updated: now }
}

export function addEntry(library: Library, name: string, spec: VehicleSpec, thumbnail?: string): [Library, LibraryEntry] {
  const now = Date.now()
  const entry: LibraryEntry = {
    id: newId('car'),
    name: uniqueName(name, library.entries.map((e) => e.name)),
    spec,
    created: now,
    updated: now,
    ...(thumbnail ? { thumbnail } : {}),
  }
  return [{ ...library, entries: [...library.entries, entry], updated: now }, entry]
}

export function updateEntry(library: Library, id: string, patch: Partial<Pick<LibraryEntry, 'name' | 'spec' | 'thumbnail'>>): Library {
  const now = Date.now()
  return {
    ...library,
    updated: now,
    entries: library.entries.map((e) => (e.id === id ? { ...e, ...patch, updated: now } : e)),
  }
}

export function renameEntry(library: Library, id: string, name: string): Library {
  const others = library.entries.filter((e) => e.id !== id).map((e) => e.name)
  return updateEntry(library, id, { name: uniqueName(name.trim() || 'Untitled', others) })
}

export function removeEntry(library: Library, id: string): Library {
  return { ...library, entries: library.entries.filter((e) => e.id !== id), updated: Date.now() }
}

export function duplicateEntry(library: Library, id: string): [Library, LibraryEntry | undefined] {
  const source = library.entries.find((e) => e.id === id)
  if (!source) return [library, undefined]
  const now = Date.now()
  const copy: LibraryEntry = {
    ...source,
    id: newId('car'),
    name: uniqueName(`${source.name} copy`, library.entries.map((e) => e.name)),
    created: now,
    updated: now,
  }
  const at = library.entries.indexOf(source)
  const entries = [...library.entries]
  entries.splice(at + 1, 0, copy)
  return [{ ...library, entries, updated: now }, copy]
}

export function moveEntry(library: Library, id: string, to: number): Library {
  const from = library.entries.findIndex((e) => e.id === id)
  if (from < 0) return library
  const entries = [...library.entries]
  const [item] = entries.splice(from, 1)
  entries.splice(Math.max(0, Math.min(entries.length, to)), 0, item!)
  return { ...library, entries, updated: Date.now() }
}

/* ------------------------------------------------------------ persistence */

const DB = 'vehicle-generator'
const STORE = 'libraries'

export class LibraryStore {
  #db: IDBDatabase | null = null
  #memory = new Map<string, Library>()
  persistent = false

  async open(): Promise<void> {
    if (typeof indexedDB === 'undefined') return
    try {
      this.#db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB, 1)
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' })
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      this.persistent = true
    } catch {
      this.#db = null
    }
  }

  async all(): Promise<Library[]> {
    if (!this.#db) return [...this.#memory.values()]
    const db = this.#db
    const list = await new Promise<Library[]>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll()
      request.onsuccess = () => resolve(request.result as Library[])
      request.onerror = () => reject(request.error)
    })
    return list.sort((a, b) => a.created - b.created)
  }

  async put(library: Library): Promise<void> {
    this.#memory.set(library.id, library)
    if (!this.#db) return
    const db = this.#db
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(library)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }

  async remove(id: string): Promise<void> {
    this.#memory.delete(id)
    if (!this.#db) return
    const db = this.#db
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }
}
