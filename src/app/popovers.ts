/** Popovers anchored in the window, and the New vehicle one. */
import { blendSpecs, BODY_STYLES, type BodyStyle, preset, randomSpec, styleLabel } from '../generator/index.ts'
import { addEntry } from '../library/store.ts'
import { currentLibrary, notify, state } from './context.ts'
import { commitLibrary, loadEntry } from './garage.ts'
import { icon, ICON } from './icons.ts'
import { popHost } from './layout.ts'
import { renderMenubar } from './menubar.ts'
import { el, segmented, select } from './ui.ts'

export let popover: 'export' | 'new' | null = null
export function closePopover(): void {
  popover = null
  popHost.replaceChildren()
  renderMenubar()
}
window.addEventListener('pointerdown', (e) => {
  if (!popover) return
  const t = e.target as Element
  if (popHost.contains(t) || t.closest('.export-split, .new-button')) return
  closePopover()
}, true)

export function popHeader(title: string): HTMLElement {
  const close = el('button', { type: 'button', class: 'icon-button', 'aria-label': 'Close' }, icon(ICON.close))
  close.addEventListener('click', closePopover)
  return el('header', {}, el('b', {}, title), close)
}

export function openNew(): void {
  let style: BodyStyle = state.spec.style
  let origin: 'preset' | 'random' | 'blend' = 'preset'
  let partner: BodyStyle = style === 'suv' ? 'sedan' : 'suv'
  const body = el('div', { class: 'pop-body' })
  const create = async (): Promise<void> => {
    const lib = currentLibrary()
    if (!lib) return
    const seed = origin === 'random' ? Math.floor(Math.random() * 1e6) : 1
    const spec = origin === 'random' ? randomSpec(seed, { style })
      : origin === 'blend' ? blendSpecs(preset(style, 1), preset(partner, 1), 0.5)
      : preset(style, 1)
    const [next, entry] = addEntry(lib, styleLabel(style), spec)
    await commitLibrary(next)
    closePopover()
    loadEntry(entry)
    notify(`Created “${entry.name}”`)
  }
  const paint = (): void => {
    const grid = el('div', { class: 'style-grid' })
    for (const s of BODY_STYLES) {
      const b = el('button', { type: 'button', 'aria-pressed': String(s === style), class: s === style ? 'on' : '' }, styleLabel(s))
      b.addEventListener('click', () => { style = s; paint() })
      grid.append(b)
    }
    const go = el('button', { type: 'button', class: 'primary' }, 'Create')
    go.addEventListener('click', () => void create())
    body.replaceChildren(
      grid,
      segmented([{ value: 'preset', label: 'Preset' }, { value: 'random', label: 'Random' }, { value: 'blend', label: 'Blend two' }], origin, (v) => { origin = v; paint() }),
      origin === 'blend' ? select('Blend with', BODY_STYLES.filter((s) => s !== style).map((s) => ({ value: s, label: styleLabel(s) })), partner, (v) => { partner = v as BodyStyle }) : el('span', {}),
      el('footer', {}, el('span', { class: 'hint' }, `Into “${currentLibrary()?.name ?? ''}”`), go),
    )
  }
  paint()
  showPopover('new', el('section', { class: 'popover new-pop', role: 'dialog', 'aria-label': 'New vehicle' }, popHeader('New vehicle'), body))
}

/** Shows one popover, replacing any open one. */
export function showPopover(kind: 'export' | 'new', node: HTMLElement): void {
  popover = kind
  popHost.replaceChildren(node)
}
