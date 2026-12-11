/** Command search (F3). */
import { BODY_STYLES, styleLabel } from '../generator/index.ts'
import { currentLibrary } from './context.ts'
import { CATEGORIES, pickCategory } from './customs.ts'
import { setStyle } from './editing.ts'
import { loadEntry } from './garage.ts'
import { menus } from './menubar.ts'
import { renderAll } from './render.ts'
import { dialog, el } from './ui.ts'

export function openPalette(): void {
  const commands: { label: string; kbd?: string; run: () => void }[] = []
  for (const [menu, entries] of menus()) {
    for (const e of entries()) if (e !== 'separator' && !e.disabled && e.run) commands.push({ label: `${menu}: ${e.label}`, kbd: e.kbd, run: e.run })
  }
  for (const c of CATEGORIES) commands.push({ label: `Part: ${c.label}`, run: () => pickCategory(c.id) })
  for (const s of BODY_STYLES) commands.push({ label: `Body style: ${styleLabel(s)}`, run: () => { setStyle(s); renderAll() } })
  for (const e of currentLibrary()?.entries ?? []) commands.push({ label: `Open: ${e.name}`, run: () => loadEntry(e) })
  const input = el('input', { type: 'text', placeholder: 'Type a command, a part, a style or a vehicle', 'aria-label': 'Search commands' }) as HTMLInputElement
  const list = el('ul', { class: 'palette-list', role: 'listbox' })
  let shown: typeof commands = []
  let active = 0
  const close = dialog('Search', el('div', { class: 'palette' }, input, list), [])
  const paint = (): void => {
    const q = input.value.trim().toLowerCase()
    shown = commands.filter((c) => q.split(/\s+/).every((w) => c.label.toLowerCase().includes(w))).slice(0, 12)
    active = Math.min(active, Math.max(0, shown.length - 1))
    list.replaceChildren(...shown.map((c, i) => {
      const row = el('li', { role: 'option', 'aria-selected': String(i === active), class: i === active ? 'on' : '' }, el('span', {}, c.label), c.kbd ? el('kbd', {}, c.kbd) : el('span', {}))
      row.addEventListener('click', () => { close(); c.run() })
      return row
    }))
  }
  input.addEventListener('input', () => { active = 0; paint() })
  input.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'ArrowDown') { active = Math.min(shown.length - 1, active + 1); paint(); e.preventDefault() }
    if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); paint(); e.preventDefault() }
    if (e.key === 'Enter' && shown[active]) { close(); shown[active]!.run() }
    if (e.key === 'Escape') close()
  })
  paint()
  setTimeout(() => input.focus())
}
