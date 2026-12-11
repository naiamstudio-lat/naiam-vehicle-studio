/** Play mode: driving the vehicle on the circuit or in traffic. */
import { effectiveSpec, notify, stage } from './context.ts'
import { Drive, type DriveWorld } from './drive.ts'
import { canvas, monitor, studio } from './layout.ts'
import { closePopover } from './popovers.ts'
import { button, dialog, el, segmented } from './ui.ts'

export let drive: Drive | null = null
export const driveHud = el('div', { class: 'drive-hud', hidden: true })
monitor.append(driveHud)
export const speedo = el('div', { class: 'speedo' })
monitor.append(speedo)
speedo.hidden = true

export function renderDriveHud(world: DriveWorld): void {
  driveHud.replaceChildren(
    segmented<DriveWorld>([{ value: 'circuit', label: 'Circuit' }, { value: 'traffic', label: 'Traffic' }], world, (w) => void enterDrive(w)),
    el('span', { class: 'drive-note' }, 'drag to orbit · release to follow'),
    button('Exit  Esc', () => exitDrive()),
  )
}

// Frame-time readout for Play, toggled with H. Off by default.
export const perfHud = el('div', { class: 'perf-hud' })
perfHud.hidden = true
monitor.append(perfHud)
export let perfOn = false
export let loading: AbortController | null = null

export async function enterDrive(world: DriveWorld): Promise<void> {
  loading?.abort()
  closePopover()
  const abort = new AbortController()
  loading = abort
  drive ??= new Drive(stage.renderer, canvas, stage.scene.environment)
  // A loading screen with real progress: the world, the cars, the shaders.
  const bar = el('progress', { max: '1', value: '0', style: 'width:100%' }) as HTMLProgressElement
  const label = el('div', { class: 'drive-note' }, 'Starting')
  const close = dialog(world === 'circuit' ? 'Loading the circuit' : 'Loading traffic', el('div', { style: 'display:grid;gap:8px;min-width:280px' }, bar, label), [
    { label: 'Cancel', run: () => abort.abort() },
  ])
  // Switch to the driving layout first and size the canvas for it, so the
  // warm-up frame renders at the final size; resizing after it rebuilds the
  // post-processing targets and stalls the first second of driving.
  stage.controls.enabled = false
  studio.classList.add('driving')
  resize()
  const ok = await drive.prepare(effectiveSpec(), world, (p) => { bar.value = p.done; label.textContent = p.label }, abort.signal)
  close()
  if (loading === abort) loading = null
  if (!ok || abort.signal.aborted) {
    if (!loading) exitDrive()
    return
  }
  driveHud.hidden = false
  speedo.hidden = false
  renderDriveHud(world)
  notify(`${world === 'circuit' ? 'Circuit' : 'Traffic'} ready in ${(drive.readyMs / 1000).toFixed(1)} s · H shows frame times`)
}

export function exitDrive(): void {
  loading?.abort()
  drive?.stop()
  perfHud.hidden = true
  stage.controls.enabled = true
  studio.classList.remove('driving')
  driveHud.hidden = true
  speedo.hidden = true
  requestAnimationFrame(() => resize())
}

export const resize = (): void => {
  stage.resize()
  drive?.resize(canvas.clientWidth, canvas.clientHeight)
}
export function togglePerf(): void {
  perfOn = !perfOn
  perfHud.hidden = !perfOn
}
