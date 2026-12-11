/** The customs categories on the left and the variant shelf under the viewport. */
import { BODY_STYLES, MOD_KINDS, type ModKind, MODS, type ModSpec, styleLabel } from '../generator/index.ts'
import { vehicle } from './build.ts'
import { stage, state } from './context.ts'
import { edit, editPaint, setStyle } from './editing.ts'
import { bodyPanel, paintPanel, renderInspector, rigPanel, wheelsPanel } from './inspector.ts'
import { customsList, shelf } from './layout.ts'
import type { CameraView } from './scene.ts'
import { renderToolbar } from './toolbar.ts'
import { el, section, select, slider } from './ui.ts'

export interface Category {
  readonly id: string
  readonly label: string
  readonly view: CameraView
  variants(): readonly string[]
  current(): number
  apply(index: number): void
  panel(): HTMLElement[]
}

export const RIMS = ['spoke', 'multispoke', 'mesh', 'turbine', 'steelie', 'deepdish', 'beadlock'] as const
export const FINISHES = ['solid', 'metallic', 'pearl', 'matte'] as const
export const MOD_VIEW: Readonly<Record<ModKind, CameraView>> = {
  spoiler: 'rear34', bodyKit: 'front34', widebody: 'front34', suspension: 'side', wheelSet: 'wheel', bullBar: 'front',
  roofRack: 'top', snorkel: 'front34', exhaust: 'rear', hoodScoop: 'front34', lightBar: 'front34', rollCage: 'top', mudFlaps: 'rear34',
}
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ')

export function modCategory(kind: ModKind): Category {
  const def = MODS[kind]
  const choice = def.params.find((p) => p.type === 'select')
  const options = choice?.type === 'select' ? choice.options : []
  const fitted = (): ModSpec | undefined => state.spec.mods.find((m) => m.kind === kind)
  return {
    id: kind,
    label: def.label,
    view: MOD_VIEW[kind],
    variants: () => ['None', ...(options.length ? options.map(cap) : ['Fitted'])],
    current: () => {
      const m = fitted()
      if (!m) return 0
      if (!choice) return 1
      return Math.max(0, options.indexOf(String(m.params?.[choice.key] ?? choice.default))) + 1
    },
    apply: (i) => edit((sp) => {
      const rest = sp.mods.filter((m) => m.kind !== kind)
      if (i === 0) return { ...sp, mods: rest }
      const prev = sp.mods.find((m) => m.kind === kind)
      const params = choice ? { ...prev?.params, [choice.key]: options[i - 1]! } : prev?.params
      return { ...sp, mods: [...rest, params ? { kind, params } : { kind }] }
    }),
    panel: () => {
      const current = fitted()
      if (!current) return [section(def.label, el('p', { class: 'hint' }, def.description), el('p', { class: 'hint' }, 'Pick a variant on the shelf below the viewport to fit it.'))]
      const fields = def.params.filter((p) => p !== choice).map((param) => {
        const value = current.params?.[param.key] ?? param.default
        const set = (v: number | string): void => edit((sp) => ({
          ...sp,
          mods: sp.mods.map((m): ModSpec => (m.kind === kind ? { kind, params: { ...m.params, [param.key]: v } } : m)),
        }))
        return param.type === 'number'
          ? slider({ label: param.label, min: param.min, max: param.max, step: param.step, value: Number(value), defaultValue: param.default, onInput: set })
          : select(param.label, param.options.map((o) => ({ value: o, label: cap(o) })), String(value), set)
      })
      return [section(def.label, el('p', { class: 'hint' }, def.description), ...fields)]
    },
  }
}

export const CATEGORIES: readonly Category[] = [
  {
    id: 'style', label: 'Body style', view: 'side',
    variants: () => BODY_STYLES.map(styleLabel),
    current: () => BODY_STYLES.indexOf(state.spec.style),
    apply: (i) => setStyle(BODY_STYLES[i]!),
    panel: () => bodyPanel(),
  },
  {
    id: 'paint', label: 'Paint', view: 'front34',
    variants: () => FINISHES.map(cap),
    current: () => FINISHES.indexOf(state.spec.paint.finish as typeof FINISHES[number]),
    apply: (i) => editPaint({ finish: FINISHES[i]! }),
    panel: () => paintPanel(),
  },
  {
    id: 'wheels', label: 'Wheels', view: 'wheel',
    variants: () => RIMS.map(cap),
    current: () => RIMS.indexOf(state.spec.wheels.rim),
    apply: (i) => edit((sp) => ({ ...sp, wheels: { ...sp.wheels, rim: RIMS[i]! } })),
    panel: () => wheelsPanel(),
  },
  ...MOD_KINDS.map(modCategory),
  {
    id: 'rig', label: 'Doors and rig', view: 'side',
    variants: () => ['Closed', 'Doors open', 'All open'],
    current: () => {
      const parts = vehicle?.rig.openables ?? []
      const open = parts.filter((p) => (state.open[p] ?? 0) > 0.5)
      if (open.length === 0) return 0
      return open.length === parts.length ? 2 : 1
    },
    apply: (i) => {
      for (const p of vehicle?.rig.openables ?? []) {
        state.open[p] = i === 2 || (i === 1 && p.startsWith('door')) ? 1 : 0
        vehicle?.rig.open(p, state.open[p]!)
      }
      renderCustoms()
      if (state.tab === 'rig' || state.tab === 'part') renderInspector()
    },
    panel: () => rigPanel(),
  },
]
export const category = (): Category => CATEGORIES.find((c) => c.id === state.cat) ?? CATEGORIES[0]!

export function pickCategory(id: string): void {
  state.cat = id
  state.tab = 'part'
  stage.look(category().view)
  renderCustoms()
  renderInspector()
}

export function fitVariant(index: number): void {
  const c = category()
  const n = c.variants().length
  c.apply(((index % n) + n) % n)
  renderCustoms()
  renderInspector()
}

export function renderCustoms(): void {
  customsList.replaceChildren(...CATEGORIES.map((c, i) => {
    const on = c.id === state.cat
    const variants = c.variants()
    const b = el('button', { type: 'button', class: `row${on ? ' on' : ''}`, 'aria-current': String(on) },
      el('span', { class: 'num' }, String(i + 1).padStart(2, '0')),
      el('span', { class: 'name' }, c.label),
      el('span', { class: 'meta' }, variants[c.current()] ?? ''))
    b.addEventListener('click', () => pickCategory(c.id))
    return el('li', {}, b)
  }))
  const c = category()
  const current = c.current()
  const cards = c.variants().map((name, i) => {
    const on = i === current
    const b = el('button', { type: 'button', role: 'option', 'aria-selected': String(on), class: `variant${on ? ' on' : ''}` },
      el('span', { class: 'num' }, String(i).padStart(2, '0')), el('span', { class: 'name' }, name), on ? el('span', { class: 'fitted' }, 'FITTED') : null)
    b.addEventListener('click', () => fitVariant(i))
    return b
  })
  const index = CATEGORIES.indexOf(c)
  shelf.replaceChildren(
    el('header', {}, el('span', { class: 'num' }, String(index + 1).padStart(2, '0')), el('b', {}, c.label),
      el('span', { class: 'meta' }, `${cards.length} variants`), el('div', { class: 'spacer' }), el('span', { class: 'meta' }, '← → browse')),
    el('div', { class: 'variants', role: 'listbox', 'aria-label': `${c.label} variants` }, ...cards),
  )
  shelf.querySelector('.variant.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  renderToolbar()
}
