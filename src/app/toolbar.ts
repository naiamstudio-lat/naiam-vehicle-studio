/** The viewport toolbar: shading, LOD, overlays. */
import { vehicle } from './build.ts'
import { stage, state } from './context.ts'
import { category, renderCustoms } from './customs.ts'
import { randomise } from './editing.ts'
import { icon, ICON } from './icons.ts'
import { toolbar } from './layout.ts'
import type { CameraView, LodMode } from './scene.ts'
import { renderStatus } from './status.ts'
import { el, segmented } from './ui.ts'

export const viewLabel = (v: CameraView): string => ({ side: 'side', front34: 'front three-quarter', rear34: 'rear three-quarter', front: 'front', rear: 'rear', top: 'from above', wheel: 'front wheel' })[v]

export function renderToolbar(): void {
  const randomButton = el('button', { type: 'button', class: 'ghost' }, icon(ICON.dice), 'Randomise', el('kbd', {}, 'R'))
  randomButton.addEventListener('click', () => randomise(state.randomStyle ? undefined : state.spec.style))
  const doors = vehicle?.rig.openables ?? []
  const anyOpen = doors.some((p) => (state.open[p] ?? 0) > 0.5)
  toolbar.replaceChildren(
    segmented<string>([{ value: 'material', label: 'Material' }, { value: 'wire', label: 'Wire' }], stage.wireframe ? 'wire' : 'material', (v) => setWireframe(v === 'wire')),
    segmented<string>([
      { value: 'auto', label: 'LOD auto', title: 'Switch LOD by distance' },
      { value: '0', label: '0' }, { value: '1', label: '1' }, { value: '2', label: '2' },
    ], String(stage.lodMode), (v) => setLod(v === 'auto' ? 'auto' : (Number(v) as 0 | 1 | 2))),
    barToggle('Collider', stage.showCollider, setCollider),
    barToggle('Open doors', anyOpen, (on) => { for (const p of doors) { state.open[p] = on ? 1 : 0; vehicle?.rig.open(p, state.open[p]!) } renderCustoms() }),
    el('div', { class: 'spacer' }),
    el('span', { class: 'camera-note' }, icon(ICON.camera, 13), `Camera follows the part · ${viewLabel(category().view)}`),
    randomButton,
  )
}
export function barToggle(label: string, on: boolean, set: (v: boolean) => void): HTMLButtonElement {
  const b = el('button', { type: 'button', class: 'ghost', 'aria-pressed': String(on) }, label) as HTMLButtonElement
  b.addEventListener('click', () => { set(!on); renderToolbar() })
  return b
}
export function setLod(mode: LodMode): void {
  stage.lodMode = mode
  stage.applyLod()
  renderToolbar()
  renderStatus()
}
export function setWireframe(on: boolean): void {
  stage.wireframe = on
  stage.applyWireframe()
  renderToolbar()
}
export function setCollider(on: boolean): void {
  stage.showCollider = on
  stage.applyCollider()
  renderToolbar()
}
