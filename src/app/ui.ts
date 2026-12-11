/**
 * Tiny DOM helpers. The studio is plain DOM on purpose: a few hundred
 * controls, rebuilt only when the selected panel changes, need no framework.
 */
type Attrs = Record<string, string | number | boolean | undefined | ((e: Event) => void)>

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue
    if (typeof value === 'function') node.addEventListener(key.replace(/^on/, '').toLowerCase(), value)
    else if (key === 'class') node.className = String(value)
    else if (value === true) node.setAttribute(key, '')
    else node.setAttribute(key, String(value))
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue
    node.append(child)
  }
  return node
}

/** Collapsible panels remember whether they were folded, by title, for the session. */
const folded = new Set<string>()

/** A collapsible properties panel, Blender style. */
export function section(title: string, ...children: (Node | null | false)[]): HTMLElement {
  const panel = el('details', { class: 'section', open: !folded.has(title) },
    el('summary', {}, el('h2', {}, title)),
    el('div', { class: 'section-body' }, ...children))
  panel.addEventListener('toggle', () => {
    if (panel.open) folded.delete(title)
    else folded.add(title)
  })
  return panel
}

export interface SliderOptions {
  readonly label: string
  readonly min: number
  readonly max: number
  readonly step: number
  readonly value: number
  readonly unit?: string
  readonly digits?: number
  /** When given, a reset button appears once the value drifts from it (Backspace on the field resets too). */
  readonly defaultValue?: number
  onInput(value: number): void
}

/**
 * A number field: the label and value sit inside a bar filled to the value.
 * Drag sideways to scrub (Shift for fine steps), click to type, arrow keys
 * step. While a drag is held the studio builds only the coarse LOD.
 */
export function slider(o: SliderOptions): HTMLElement {
  const digits = o.digits ?? (o.step >= 1 ? 0 : o.step >= 0.1 ? 1 : o.step >= 0.01 ? 2 : 3)
  const format = (v: number): string => `${v.toFixed(digits)}${o.unit ? ` ${o.unit}` : ''}`
  const clampSnap = (v: number): number => {
    const snapped = Math.round((v - o.min) / o.step) * o.step + o.min
    return Math.min(o.max, Math.max(o.min, Number(snapped.toFixed(6))))
  }
  let value = clampSnap(o.value)
  const fill = el('span', { class: 'num-fill' })
  const text = el('span', { class: 'num-value' })
  const box = el('div', {
    class: 'nf', role: 'slider', tabindex: 0, 'data-scrub': true,
    'aria-label': o.label, 'aria-valuemin': o.min, 'aria-valuemax': o.max,
  }, fill, el('span', { class: 'num-label' }, o.label), text)
  const field = el('div', { class: 'field num-field' }, box)
  const reset = o.defaultValue === undefined ? null
    : el('button', { type: 'button', class: 'reset', title: `Reset to ${format(o.defaultValue)}`, 'aria-label': `Reset ${o.label}` }, '↺') as HTMLButtonElement
  if (reset) field.append(reset)

  const paint = (): void => {
    fill.style.width = `${((value - o.min) / (o.max - o.min || 1)) * 100}%`
    text.textContent = format(value)
    box.setAttribute('aria-valuenow', String(value))
    box.setAttribute('aria-valuetext', format(value))
    if (o.defaultValue !== undefined) field.classList.toggle('changed', Math.abs(value - o.defaultValue) > o.step / 2)
  }
  const set = (v: number): void => {
    const next = clampSnap(v)
    if (next === value) return
    value = next
    paint()
    o.onInput(value)
  }
  reset?.addEventListener('click', () => { if (o.defaultValue !== undefined) set(o.defaultValue) })

  let drag: { x: number; v: number; moved: boolean } | null = null
  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || box.querySelector('input')) return
    drag = { x: e.clientX, v: value, moved: false }
    try { box.setPointerCapture(e.pointerId) } catch { /* not an active pointer (a synthetic event): scrub without capture */ }
  })
  box.addEventListener('pointermove', (e) => {
    if (!drag) return
    const dx = e.clientX - drag.x
    if (!drag.moved && Math.abs(dx) < 3) return
    drag.moved = true
    box.classList.add('scrubbing')
    const range = (o.max - o.min) * (e.shiftKey ? 0.1 : 1)
    set(drag.v + (dx / Math.max(80, box.clientWidth)) * range)
  })
  box.addEventListener('pointerup', () => {
    const clicked = drag && !drag.moved
    drag = null
    box.classList.remove('scrubbing')
    if (clicked) type()
  })
  box.addEventListener('keydown', (e) => {
    if (box.querySelector('input')) return
    const k = e.key
    if (k === 'ArrowRight' || k === 'ArrowUp') set(value + o.step * (e.shiftKey ? 10 : 1))
    else if (k === 'ArrowLeft' || k === 'ArrowDown') set(value - o.step * (e.shiftKey ? 10 : 1))
    else if (k === 'Enter') type()
    else if ((k === 'Backspace' || k === 'Delete') && o.defaultValue !== undefined) set(o.defaultValue)
    else return
    e.preventDefault()
    e.stopPropagation()
  })

  function type(): void {
    const input = el('input', { type: 'text', class: 'num-input', value: value.toFixed(digits), 'aria-label': o.label }) as HTMLInputElement
    box.append(input)
    input.focus()
    input.select()
    const finish = (commit: boolean): void => {
      if (!input.isConnected) return
      const typed = Number(input.value.replace(',', '.'))
      input.remove()
      if (commit && Number.isFinite(typed)) set(typed)
      box.focus()
    }
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') finish(true)
      if (e.key === 'Escape') finish(false)
    })
    input.addEventListener('blur', () => finish(true))
  }

  paint()
  return field
}

export function select(label: string, options: readonly { value: string; label: string }[], value: string, onChange: (v: string) => void): HTMLElement {
  const s = el('select', {}) as HTMLSelectElement
  for (const o of options) s.append(el('option', { value: o.value, selected: o.value === value }, o.label))
  s.addEventListener('change', () => onChange(s.value))
  return el('label', { class: 'field' }, el('span', { class: 'field-label' }, label), s)
}

export function colour(label: string, value: string, onInput: (v: string) => void): HTMLElement {
  const input = el('input', { type: 'color', value }) as HTMLInputElement
  const hex = el('code', { class: 'hex' }, value)
  input.addEventListener('input', () => {
    hex.textContent = input.value
    onInput(input.value)
  })
  return el('label', { class: 'field' }, el('span', { class: 'field-label' }, label), el('span', { class: 'colour-row' }, input, hex))
}

/** Equal-width pill group. */
export function segmented<T extends string>(
  options: readonly { value: T; label: string; title?: string }[],
  value: T,
  onChange: (v: T) => void,
): HTMLElement {
  const group = el('div', { class: 'pills', role: 'radiogroup' })
  const paint = (current: T): void => {
    for (const b of group.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', b.dataset.value === current)
  }
  for (const o of options) {
    const b = el('button', { type: 'button', 'data-value': o.value, title: o.title }, o.label)
    b.addEventListener('click', () => { paint(o.value); onChange(o.value) })
    group.append(b)
  }
  paint(value)
  return group
}

export function toggle(label: string, value: boolean, onChange: (v: boolean) => void, kbd?: string): HTMLButtonElement {
  const b = el('button', { type: 'button', class: 'toggle', 'aria-pressed': String(value) },
    el('span', {}, label), kbd ? el('kbd', {}, kbd) : null) as HTMLButtonElement
  b.addEventListener('click', () => {
    const next = b.getAttribute('aria-pressed') !== 'true'
    b.setAttribute('aria-pressed', String(next))
    onChange(next)
  })
  return b
}

export function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', { type: 'button', class: cls }, label) as HTMLButtonElement
  b.addEventListener('click', onClick)
  return b
}

export function download(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = el('a', { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = el('input', { type: 'file', accept }) as HTMLInputElement
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null))
    input.click()
  })
}

/* ------------------------------------------------------------ menus, dialogs */

export interface MenuItem {
  readonly label: string
  readonly kbd?: string
  readonly checked?: boolean
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly run?: () => void
}
export type MenuEntry = MenuItem | 'separator'

let openMenu: HTMLElement | null = null
export function closeMenu(): void {
  openMenu?.remove()
  openMenu = null
}

export function showMenu(x: number, y: number, entries: readonly MenuEntry[]): void {
  closeMenu()
  const list = el('div', { class: 'menu-list', role: 'menu' })
  for (const entry of entries) {
    if (entry === 'separator') { list.append(el('hr', {})); continue }
    const row = el('button', { type: 'button', class: `menu-row${entry.danger ? ' danger' : ''}`, disabled: entry.disabled },
      el('i', {}, entry.checked ? '✓' : ''), el('span', {}, entry.label), entry.kbd ? el('kbd', {}, entry.kbd) : el('span', {}))
    row.addEventListener('click', () => { closeMenu(); entry.run?.() })
    list.append(row)
  }
  document.body.append(list)
  const r = list.getBoundingClientRect()
  list.style.left = `${Math.min(x, window.innerWidth - r.width - 6)}px`
  list.style.top = `${Math.min(y, window.innerHeight - r.height - 6)}px`
  openMenu = list
}

window.addEventListener('pointerdown', (e) => {
  if (openMenu && !openMenu.contains(e.target as Node)) closeMenu()
}, true)
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu() })

export function dialog(title: string, body: HTMLElement, actions: readonly { label: string; primary?: boolean; run?: () => void }[]): () => void {
  const close = (): void => backdrop.remove()
  const footer = el('footer', {})
  for (const a of actions) {
    footer.append(button(a.label, () => { close(); a.run?.() }, a.primary ? 'primary' : ''))
  }
  const box = el('div', { class: 'dialog', role: 'dialog', 'aria-label': title },
    el('header', {}, el('h3', {}, title), button('✕', close, 'icon')),
    el('div', { class: 'dialog-body' }, body),
    footer)
  const backdrop = el('div', { class: 'backdrop' }, box)
  backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) close() })
  document.body.append(backdrop)
  return close
}
