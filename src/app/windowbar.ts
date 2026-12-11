/**
 * Window chrome for the desktop build (Tauri, frameless window).
 *
 * The studio's menubar doubles as the title bar. A drag layer sits behind
 * everything in the bar and carries Tauri's drag region (and its double-click
 * to maximise); the logo, menus and buttons are siblings above it, so they
 * stay clickable. Windows-style caption buttons sit on the right, and a
 * right-click on the bar opens a window menu of our own.
 *
 * Desktop-only behaviour lives here too: the browser engine's context menu
 * and page shortcuts (reload, print, find) are suppressed, F11 toggles
 * fullscreen and Esc leaves it. In a browser none of this runs.
 *
 * Tauri packages are only reached through dynamic `import()`, so the web build
 * never loads native bridge code it cannot use.
 */
import { el, type MenuEntry, showMenu } from './ui.ts'

export const isDesktop = (): boolean => '__TAURI_INTERNALS__' in globalThis

async function win() {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  return getCurrentWindow()
}

export async function minimizeWindow(): Promise<void> { if (isDesktop()) await (await win()).minimize() }
export async function toggleMaximizeWindow(): Promise<void> { if (isDesktop()) await (await win()).toggleMaximize() }
export async function closeWindow(): Promise<void> { if (isDesktop()) await (await win()).close() }
export async function isWindowFullscreen(): Promise<boolean> { return isDesktop() ? (await win()).isFullscreen() : false }
export async function setWindowFullscreen(on: boolean): Promise<void> { if (isDesktop()) await (await win()).setFullscreen(on) }

/** Quits the app for real (File → Quit). Falls back to closing the window. */
export async function quitApp(): Promise<void> {
  if (!isDesktop()) return
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('vehicle_generator_quit')
  } catch {
    await closeWindow()
  }
}

const svg = (body: string): SVGSVGElement => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  node.setAttribute('width', '10')
  node.setAttribute('height', '10')
  node.setAttribute('viewBox', '0 0 10 10')
  node.setAttribute('aria-hidden', 'true')
  node.setAttribute('fill', 'none')
  node.setAttribute('stroke', 'currentColor')
  node.setAttribute('stroke-width', '1')
  node.setAttribute('stroke-linecap', 'round')
  node.setAttribute('stroke-linejoin', 'round')
  node.innerHTML = body
  return node
}
const MINIMIZE = '<path d="M1 5.5h8"/>'
const MAXIMIZE = '<rect x="1" y="1" width="8" height="8" rx="1.6"/>'
const RESTORE = '<rect x="1" y="3" width="6" height="6" rx="1.3"/><path d="M3 1.9A1.3 1.3 0 0 1 4.2 1H7.8A1.2 1.2 0 0 1 9 2.2V5.8A1.3 1.3 0 0 1 8.1 7"/>'
const CLOSE = '<path d="M1.5 1.5l7 7M8.5 1.5l-7 7"/>'

const editable = (target: EventTarget | null): boolean =>
  target instanceof Element && Boolean(target.closest('input[type="text"], input[type="number"], textarea, [contenteditable="true"], [contenteditable=""]'))

async function toggleFullscreen(): Promise<void> {
  const next = !(await isWindowFullscreen())
  await setWindowFullscreen(next)
  document.documentElement.classList.toggle('window-fullscreen', next)
}

/**
 * Turns the menubar into the window's title bar. Call once after the bar is
 * built; rebuilding the bar's contents later keeps the drag layer as long as
 * `renderMenubar` puts it back (it does, through `decorateMenubar`).
 */
export async function mountWindowControls(bar: HTMLElement): Promise<void> {
  if (!isDesktop()) return
  const os = navigator.userAgent.includes('Mac') ? 'macos' : navigator.userAgent.includes('Linux') ? 'linux' : 'windows'
  document.documentElement.dataset.desktopOs = os
  document.documentElement.classList.add('desktop')
  decorateMenubar(bar)

  // The engine's own menu (Back, Refresh, Inspect) is not an app's menu. Text fields keep it.
  document.addEventListener('contextmenu', (e) => { if (!editable(e.target)) e.preventDefault() })

  // Nor are its page shortcuts: F5 / Ctrl+R would reload the studio and drop unsaved work.
  const PAGE_KEYS = new Set(['r', 'p', 'f', 'g', 'j', 'u', 'o', 'h'])
  window.addEventListener('keydown', (e) => {
    const name = e.key.length === 1 ? e.key.toLowerCase() : e.key
    const reload = name === 'F5' || name === 'BrowserRefresh'
    const page = (e.ctrlKey || e.metaKey) && !e.altKey && PAGE_KEYS.has(name) && !editable(e.target)
    if (!reload && !page) return
    e.preventDefault()
    e.stopPropagation()
  }, { capture: true })

  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return
    if (e.key === 'F11') { e.preventDefault(); void toggleFullscreen() }
    else if (e.key === 'Escape' && document.documentElement.classList.contains('window-fullscreen')) void toggleFullscreen()
  })

  const w = await win()
  const sync = async (): Promise<void> => {
    const maximised = await w.isMaximized()
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-caption="max"]')) {
      b.replaceChildren(svg(maximised ? RESTORE : MAXIMIZE))
      b.title = maximised ? 'Restore' : 'Maximise'
    }
    document.documentElement.classList.toggle('window-fullscreen', await w.isFullscreen())
  }
  await sync()
  await w.onResized(() => { void sync() })
}

/** Adds the drag layer, the caption buttons and the window menu to a (re)built menubar. */
export function decorateMenubar(bar: HTMLElement): void {
  if (!isDesktop()) return
  bar.classList.add('titlebar')
  bar.prepend(el('div', { class: 'titlebar-drag', 'data-tauri-drag-region': 'deep', 'aria-hidden': 'true' }))
  if (document.documentElement.dataset.desktopOs !== 'macos') {
    const caption = (name: string, glyph: string, title: string, run: () => void, cls = ''): HTMLButtonElement => {
      const b = el('button', { type: 'button', class: `caption ${cls}`, title, 'aria-label': title, 'data-caption': name }) as HTMLButtonElement
      b.append(svg(glyph))
      b.addEventListener('click', run)
      return b
    }
    bar.append(el('div', { class: 'window-controls' },
      caption('min', MINIMIZE, 'Minimise', () => void minimizeWindow()),
      caption('max', MAXIMIZE, 'Maximise', () => void toggleMaximizeWindow()),
      caption('close', CLOSE, 'Close', () => void closeWindow(), 'close')))
  }
  // The bar element outlives its contents, so its window menu is wired once.
  if (bar.dataset.windowMenu) return
  bar.dataset.windowMenu = 'on'
  bar.addEventListener('contextmenu', (e) => {
    if ((e.target as Element).closest('button, select, input')) return
    e.preventDefault()
    const entries: MenuEntry[] = [
      { label: 'Maximise / restore', run: () => void toggleMaximizeWindow() },
      { label: 'Minimise', run: () => void minimizeWindow() },
      { label: 'Fullscreen', kbd: 'F11', run: () => void toggleFullscreen() },
      'separator',
      { label: 'Close', kbd: 'Alt+F4', danger: true, run: () => void closeWindow() },
    ]
    showMenu(e.clientX, e.clientY, entries)
  })
}
