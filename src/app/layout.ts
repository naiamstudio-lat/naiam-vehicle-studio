/** The window skeleton: one element per area, created once. */
import { el } from './ui.ts'

export const app = document.querySelector<HTMLDivElement>('#app')!
export const menubar = el('header', { class: 'menubar' })
export const left = el('aside', { class: 'left' })
export const toolbar = el('div', { class: 'viewbar', role: 'toolbar', 'aria-label': 'Viewport' })
export const monitor = el('div', { class: 'monitor' })
export const shelf = el('section', { class: 'shelf' })
export const centre = el('main', { class: 'centre' }, toolbar, monitor, shelf)
export const inspector = el('aside', { class: 'inspector' })
export const statusbar = el('footer', { class: 'statusbar' })
export const studio = el('div', { class: 'studio' }, menubar, left, centre, inspector, statusbar)
app.append(studio)

export const canvas = el('canvas', {})
monitor.append(canvas)

export const popHost = el('div', { class: 'popover-host' })
studio.append(popHost)
export const customsList = el('ul', { class: 'customs', 'aria-label': 'Parts' })
export const garageHost = el('div', { class: 'garage' })
left.append(garageHost,
  el('header', { class: 'area-head' }, el('b', {}, 'Customs'), el('span', { class: 'meta' }, '↑ ↓ to move')),
  customsList)
