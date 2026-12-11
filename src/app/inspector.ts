/** The properties editor: vertical tabs and their panels. */
import { BODY_STYLES, type BodyStyle, type OpenablePart, type PaintSpec, PALETTES, preset, styleLabel, type VehicleSpec } from '../generator/index.ts'
import { renameEntry } from '../library/store.ts'
import { rebuild, vehicle } from './build.ts'
import { currentLibrary, currentName, effectiveSpec, state, type Tab } from './context.ts'
import { cap, category, FINISHES, renderCustoms, RIMS } from './customs.ts'
import { checkpoint, edit, editPaint, markDirty, setStyle } from './editing.ts'
import { commitLibrary } from './garage.ts'
import { icon } from './icons.ts'
import { inspector } from './layout.ts'
import { renderAll } from './render.ts'
import { button, colour, el, section, segmented, select, slider, toggle } from './ui.ts'

export const TABS: readonly { id: Tab; label: string; icon: string }[] = [
  { id: 'vehicle', label: 'Vehicle', icon: 'M3 13l2-5a2 2 0 0 1 2-1h10a2 2 0 0 1 2 1l2 5v5h-3M3 13v5h3M3 13h18M6 18a2 2 0 1 0 4 0M14 18a2 2 0 1 0 4 0' },
  { id: 'body', label: 'Body and proportions', icon: 'M4 20V4h16v16zM4 12h16M12 4v16' },
  { id: 'part', label: 'Selected part', icon: 'M14 6l4 4-8 8H6v-4zM12 8l4 4' },
  { id: 'paint', label: 'Paint', icon: 'M12 3a9 9 0 1 0 0 18c1 0 2-1 2-2s-1-2 0-3 3 0 4-1a9 9 0 0 0-6-12zM7.5 11h.01M10 7.5h.01M15 7.5h.01' },
  { id: 'wheels', label: 'Wheels', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v6M12 15v6M3 12h6M15 12h6' },
  { id: 'rig', label: 'Rig and lights', icon: 'M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z' },
]

export function renderInspector(): void {
  const rail = el('nav', { class: 'rail', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Properties' })
  for (const t of TABS) {
    const b = el('button', { type: 'button', role: 'tab', 'aria-selected': String(state.tab === t.id), 'aria-label': t.label, title: t.label, class: state.tab === t.id ? 'on' : '' }, icon(t.icon, 16))
    b.addEventListener('click', () => { state.tab = t.id; renderInspector() })
    rail.append(b)
  }
  const tab = TABS.find((t) => t.id === state.tab)!
  const panels = state.tab === 'vehicle' ? vehiclePanel()
    : state.tab === 'body' ? bodyPanel()
    : state.tab === 'part' ? category().panel()
    : state.tab === 'paint' ? paintPanel()
    : state.tab === 'wheels' ? wheelsPanel()
    : rigPanel()
  const scroll = inspector.querySelector('.panel-body')?.scrollTop ?? 0
  const body = el('div', { class: 'panel-body' }, ...panels,
    el('p', { class: 'hint foot' }, 'Drag a field to scrub (Shift: fine), click to type, ↺ resets. Ctrl+Z undoes anything.'))
  inspector.replaceChildren(rail, el('div', { class: 'props' },
    el('header', { class: 'area-head' }, el('b', {}, state.tab === 'part' ? category().label : tab.label), el('span', { class: 'meta' }, currentName())),
    body))
  body.scrollTop = scroll
}

export function vehiclePanel(): HTMLElement[] {
  const s = state.spec
  const nameInput = el('input', { type: 'text', value: currentName(), 'aria-label': 'Name' }) as HTMLInputElement
  nameInput.addEventListener('change', () => {
    const lib = currentLibrary()
    if (lib && state.entryId) void commitLibrary(renameEntry(lib, state.entryId, nameInput.value)).then(() => renderInspector())
  })
  const seedInput = el('input', { type: 'number', value: s.seed, min: 0, step: 1, 'aria-label': 'Seed' }) as HTMLInputElement
  seedInput.addEventListener('change', () => edit((prev) => ({ ...prev, seed: Math.max(0, Math.floor(Number(seedInput.value) || 0)) })))
  return [
    section('Vehicle',
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Name'), nameInput),
      select('Style', BODY_STYLES.map((st) => ({ value: st, label: styleLabel(st) })), s.style, (v) => { setStyle(v as BodyStyle); renderAll() }),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Seed'), seedInput),
      toggle('Randomise picks the style too', state.randomStyle, (v) => { state.randomStyle = v })),
    section('Blend',
      select('With', BODY_STYLES.map((st) => ({ value: st, label: styleLabel(st) })), state.blendWith, (v) => { state.blendWith = v as BodyStyle; rebuild() }),
      slider({ label: 'Amount', min: 0, max: 1, step: 0.01, value: state.blend, defaultValue: 0, onInput: (v) => { checkpoint(); state.blend = v; markDirty(); rebuild() } }),
      button('Bake blend into spec', () => { checkpoint(); state.spec = effectiveSpec(); state.blend = 0; markDirty(); rebuild(); renderInspector() }, 'wide')),
  ]
}

export function bodyPanel(): HTMLElement[] {
  const s = state.spec
  const stock = preset(s.style, s.seed)
  const num = (label: string, get: (sp: VehicleSpec) => number, set: (sp: VehicleSpec, v: number) => VehicleSpec, min: number, max: number, step: number, unit = 'm'): HTMLElement =>
    slider({ label, min, max, step, value: get(s), unit, defaultValue: get(stock), onInput: (v) => edit((prev) => set(prev, v)) })
  const b = (key: keyof VehicleSpec['body'], label: string, min: number, max: number, step: number, unit = 'm'): HTMLElement =>
    num(label, (sp) => sp.body[key] as number, (sp, v) => ({ ...sp, body: { ...sp.body, [key]: v } }), min, max, step, unit)
  const c = (key: 'wheelbase' | 'frontOverhang' | 'track' | 'rideHeight', label: string, min: number, max: number, step: number, unit = 'm'): HTMLElement =>
    num(label, (sp) => sp.chassis[key], (sp, v) => ({ ...sp, chassis: { ...sp.chassis, [key]: v } }), min, max, step, unit)
  return [
    section('Proportions',
      b('length', 'Length', 2.4, 7, 0.01), b('width', 'Width', 1.3, 2.5, 0.01),
      b('roofHeight', 'Roof', 0.8, 3.2, 0.01), b('hoodHeight', 'Bonnet', 0.5, 1.8, 0.01), b('noseHeight', 'Nose', 0.4, 1.6, 0.01),
      b('deckHeight', 'Deck', 0.5, 3, 0.01), b('tailHeight', 'Tail', 0.5, 3, 0.01), b('sill', 'Sill', 0.08, 0.8, 0.005)),
    section('Profile',
      b('cowl', 'Windshield base', 0.4, 0.97, 0.005, ''), b('roofFront', 'Roof front', 0.3, 0.95, 0.005, ''),
      b('roofRear', 'Roof rear', 0.01, 0.8, 0.005, ''), b('deck', 'Rear window base', 0.005, 0.7, 0.005, ''),
      b('noseRound', 'Nose radius', 0.02, 0.6, 0.01), b('tailRound', 'Tail radius', 0.02, 0.6, 0.01),
      b('tumblehome', 'Tumblehome', 0, 0.45, 0.01, ''), b('sideBulge', 'Side bulge', 0, 1, 0.01, ''),
      b('roofCrown', 'Roof crown', 0, 0.15, 0.005), b('flare', 'Arch flare', 0, 0.15, 0.005),
      select('Doors per side', [{ value: '0', label: 'None' }, { value: '1', label: 'One' }, { value: '2', label: 'Two' }], String(s.body.doors),
        (v) => edit((sp) => ({ ...sp, body: { ...sp.body, doors: Number(v) as 0 | 1 | 2 } }))),
      select('Bumpers', [{ value: 'painted', label: 'Painted' }, { value: 'black', label: 'Black' }, { value: 'chrome', label: 'Chrome' }], s.body.bumpers,
        (v) => edit((sp) => ({ ...sp, body: { ...sp.body, bumpers: v as VehicleSpec['body']['bumpers'] } })))),
    section('Chassis',
      c('wheelbase', 'Wheelbase', 1.8, 5, 0.01), c('frontOverhang', 'Front overhang', 0.4, 1.6, 0.01),
      c('track', 'Track', 0.7, 1.05, 0.005, ''), c('rideHeight', 'Ride height', -0.08, 0.3, 0.005),
      select('Drive', [{ value: 'fwd', label: 'Front' }, { value: 'rwd', label: 'Rear' }, { value: 'awd', label: 'All' }], s.chassis.drive,
        (v) => edit((sp) => ({ ...sp, chassis: { ...sp.chassis, drive: v as VehicleSpec['chassis']['drive'] } })))),
  ]
}

export function wheelsPanel(): HTMLElement[] {
  const s = state.spec
  const stock = preset(s.style, s.seed)
  const w = (key: 'radius' | 'width' | 'rimRatio' | 'offset' | 'camber' | 'spokes', label: string, min: number, max: number, step: number, unit = 'm'): HTMLElement =>
    slider({ label, min, max, step, value: s.wheels[key], unit, defaultValue: stock.wheels[key], onInput: (v) => edit((prev) => ({ ...prev, wheels: { ...prev.wheels, [key]: v } })) })
  return [
    section('Wheels',
      select('Rim', RIMS.map((r) => ({ value: r, label: cap(r) })), s.wheels.rim,
        (v) => { edit((sp) => ({ ...sp, wheels: { ...sp.wheels, rim: v as VehicleSpec['wheels']['rim'] } })); renderCustoms() }),
      w('spokes', 'Spokes', 3, 12, 1, ''), w('radius', 'Radius', 0.22, 0.6, 0.005), w('width', 'Width', 0.12, 0.4, 0.005),
      w('rimRatio', 'Rim / tyre', 0.45, 0.8, 0.01, ''), w('offset', 'Offset', -0.03, 0.1, 0.005), w('camber', 'Camber', -0.15, 0.05, 0.005, 'rad')),
    section('Tyres',
      select('Tread', [{ value: 'road', label: 'Road' }, { value: 'sport', label: 'Sport' }, { value: 'offroad', label: 'Off-road' }], s.wheels.tread,
        (v) => edit((sp) => ({ ...sp, wheels: { ...sp.wheels, tread: v as VehicleSpec['wheels']['tread'] } })))),
  ]
}

export function paintPanel(): HTMLElement[] {
  const p = state.spec.paint
  const palettes = PALETTES.map((palette) => {
    const row = el('div', { class: 'swatches' })
    for (const hex of palette.colors) {
      const sw = el('button', { type: 'button', class: `swatch${p.primary === hex ? ' on' : ''}`, title: hex, 'aria-label': `${palette.label} ${hex}`, style: `background:${hex}` })
      sw.addEventListener('click', () => { editPaint({ primary: hex }); renderInspector() })
      sw.addEventListener('contextmenu', (e) => { e.preventDefault(); editPaint({ secondary: hex }); renderInspector() })
      row.append(sw)
    }
    return el('div', {}, el('div', { class: 'palette-name' }, palette.label), row)
  })
  return [
    section('Colours',
      colour('Primary', p.primary, (v) => editPaint({ primary: v })),
      colour('Secondary', p.secondary, (v) => editPaint({ secondary: v })),
      select('Two-tone', [{ value: 'none', label: 'None' }, { value: 'roof', label: 'Roof' }, { value: 'lower', label: 'Lower body' }, { value: 'upper', label: 'Upper body' }], p.twoTone,
        (v) => editPaint({ twoTone: v as PaintSpec['twoTone'] }, true))),
    section('Finish',
      segmented(FINISHES.map((f) => ({ value: f, label: cap(f) })), p.finish, (v) => { editPaint({ finish: v as PaintSpec['finish'] }); renderCustoms() })),
    section('Palettes', el('p', { class: 'hint' }, 'Click: primary · right-click: secondary'), ...palettes),
    section('Livery',
      select('Pattern', [{ value: 'none', label: 'None' }, { value: 'stripes', label: 'Twin stripes' }, { value: 'side-stripe', label: 'Side stripe' }, { value: 'rally', label: 'Rally' }], p.livery,
        (v) => editPaint({ livery: v as PaintSpec['livery'] }, true)),
      colour('Stripe', p.stripe, (v) => editPaint({ stripe: v }))),
    section('Details',
      colour('Rims', p.rim, (v) => editPaint({ rim: v })),
      segmented(['painted', 'satin', 'chrome'].map((f) => ({ value: f, label: cap(f) })), p.rimFinish, (v) => editPaint({ rimFinish: v as PaintSpec['rimFinish'] })),
      colour('Trim', p.trim, (v) => editPaint({ trim: v })),
      colour('Calipers', p.caliper, (v) => editPaint({ caliper: v })),
      slider({ label: 'Glass tint', min: 0, max: 1, step: 0.01, value: p.tint, onInput: (v) => editPaint({ tint: v }) })),
  ]
}

export function rigPanel(): HTMLElement[] {
  if (!vehicle) return [el('p', { class: 'hint' }, 'Building…')]
  const rig = vehicle.rig
  const opens = rig.openables.map((part) => slider({
    label: partLabel(part), min: 0, max: 1, step: 0.01, value: state.open[part] ?? 0, defaultValue: 0,
    onInput: (v) => { state.open[part] = v; rig.open(part, v) },
  }))
  return [
    section('Steering',
      slider({ label: 'Steer', min: -0.6, max: 0.6, step: 0.01, value: state.steer, unit: 'rad', defaultValue: 0, onInput: (v) => { state.steer = v; rig.setSteer(v) } }),
      toggle('Roll the wheels', state.drive, (v) => { state.drive = v }, 'Space'),
      slider({ label: 'Speed', min: -10, max: 30, step: 0.5, value: state.speed || 8, unit: 'm/s', onInput: (v) => { state.speed = v } })),
    section('Lights',
      toggle('Headlights', state.head, (v) => { state.head = v; rig.setHeadlights(v) }, 'L'),
      toggle('Brake lights', state.brake, (v) => { state.brake = v; rig.setBrake(v) }, 'B')),
    section(`Opening panels · ${rig.openables.length}`,
      ...(opens.length ? opens : [el('p', { class: 'hint' }, 'Nothing on this body opens.')])),
    section('Wheels',
      el('div', { class: 'mono-list' },
        ...vehicle.wheels.map((w) => el('div', {}, `${w.id}  r ${w.radius.toFixed(3)}  ${w.steer ? 'steer ' : ''}${w.drive ? 'drive' : ''}`)))),
  ]
}
export const partLabel = (part: OpenablePart): string => ({
  doorFL: 'Door front-left', doorFR: 'Door front-right', doorRL: 'Door rear-left', doorRR: 'Door rear-right', hood: 'Bonnet', trunk: 'Boot / tailgate',
})[part]
