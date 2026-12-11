/** Help → About: what the studio is, its version, and what it is built with. */
import pkg from '../../package.json'
import { BODY_STYLES, MOD_KINDS } from '../generator/index.ts'
import { BRAND, brandMark } from './brand.ts'
import { stage } from './context.ts'
import { showShortcuts } from './menubar.ts'
import { el } from './ui.ts'

export function showAbout(): void {
  const close = (): void => {
    backdrop.remove()
    window.removeEventListener('keydown', onKey, true)
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    close()
  }
  const shortcuts = el('button', { type: 'button' }, 'Keyboard shortcuts')
  shortcuts.addEventListener('click', () => { close(); showShortcuts() })
  const done = el('button', { type: 'button', class: 'primary' }, 'Close')
  done.addEventListener('click', close)
  const row = (label: string, value: string): HTMLElement => el('div', { class: 'about-row' }, el('span', {}, label), el('b', {}, value))

  const box = el('section', { class: 'about', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'about-title' },
    el('div', { class: 'about-hero' },
      brandMark('about-mark'),
      el('h2', { id: 'about-title' }, 'NAIAM ', el('em', {}, 'VEHICLE STUDIO')),
      el('span', { class: 'about-version' }, `${BRAND.studio} · Studio ${pkg.version}`)),
    el('p', { class: 'about-lead' }, 'A Naiam Studio portfolio piece: tune procedural 3D cars in the browser — wheels, spoilers, body kits, paint and liveries — then drive and export them to any engine.'),
    el('div', { class: 'about-rows' },
      row('Body styles', String(BODY_STYLES.length)),
      row('Parametric mods', String(MOD_KINDS.length)),
      row('Renderer', stage.backend),
      row('Built with', 'three.js · Tauri'),
      row('Brand', BRAND.studio),
      row('Based on', `${BRAND.originalProject} by ${BRAND.originalAuthor}`),
      row('Licence', `${pkg.license} © ${BRAND.originalAuthor}`)),
    el('p', { class: 'about-credit' }, 'Based on the open-source ', el('a', { href: BRAND.originalUrl, target: '_blank', rel: 'noreferrer' }, BRAND.originalProject), ` project by ${BRAND.originalAuthor}, used under the MIT licence. See LICENSE for the full copyright notice.`),
    el('footer', {}, shortcuts, el('span', { class: 'spacer' }), done))
  const backdrop = el('div', { class: 'backdrop about-backdrop' }, box)
  backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) close() })
  window.addEventListener('keydown', onKey, true)
  document.body.append(backdrop)
  done.focus()
}
