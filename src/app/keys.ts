/** Keyboard shortcuts. */
import { vehicle } from './build.ts'
import { notify, stage, state } from './context.ts'
import { CATEGORIES, category, fitVariant, pickCategory } from './customs.ts'
import { nextSeed, randomise, redo, save, undo } from './editing.ts'
import { exportTarget, openExport, runExport } from './exporting.ts'
import { deleteEntry, duplicate, renderGarage } from './garage.ts'
import { renderInspector } from './inspector.ts'
import { showShortcuts } from './menubar.ts'
import { openPalette } from './palette.ts'
import { drive, enterDrive, exitDrive, togglePerf } from './play.ts'
import { closePopover, openNew, popover } from './popovers.ts'
import { setCollider, setLod, setWireframe } from './toolbar.ts'
import { closeMenu } from './ui.ts'

window.addEventListener('keydown', (e) => {
  if (drive?.active) {
    if (e.key === 'Escape') { e.preventDefault(); exitDrive() }
    if (e.key === 'c' || e.key === 'C') void enterDrive('circuit')
    if (e.key === 't' || e.key === 'T') void enterDrive('traffic')
    if (e.key === 'h' || e.key === 'H') togglePerf()
    return
  }
  const target = e.target instanceof HTMLElement ? e.target : document.body
  if (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'checkbox') return
  if (target.tagName === 'SELECT' || target.closest('.backdrop')) return
  const ctrl = e.ctrlKey || e.metaKey
  const key = e.key
  if (key === 'F3') { e.preventDefault(); openPalette(); return }
  if (key === 'Escape' && popover) { closePopover(); return }
  if (ctrl && key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
  if (ctrl && key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
  if (ctrl && key.toLowerCase() === 's') { e.preventDefault(); void save().then(() => notify('Saved')); return }
  if (ctrl && key.toLowerCase() === 'e') { e.preventDefault(); if (e.shiftKey) openExport(); else void runExport(exportTarget); return }
  if (ctrl && key.toLowerCase() === 'd') { e.preventDefault(); void duplicate(state.entryId); return }
  if (ctrl) return
  // Arrow keys belong to a focused control (a number field, a list) when there is one.
  const ownsArrows = target.closest('[role="slider"], .pills, select')
  switch (key) {
    case 'r': randomise(state.randomStyle ? undefined : state.spec.style); break
    case 'R': randomise(); break
    case '.': nextSeed(); break
    case 'n': openNew(); break
    case 'w': setWireframe(!stage.wireframe); break
    case 'c': setCollider(!stage.showCollider); break
    case 'g': stage.grid = !stage.grid; break
    case 'o': stage.controls.autoRotate = !stage.controls.autoRotate; break
    case 'f': stage.frame(); break
    case '`': setLod('auto'); break
    case '1': setLod(0); break
    case '2': setLod(1); break
    case '3': setLod(2); break
    case 'l': state.head = !state.head; vehicle?.rig.setHeadlights(state.head); if (state.tab === 'rig') renderInspector(); break
    case 'b': state.brake = !state.brake; vehicle?.rig.setBrake(state.brake); if (state.tab === 'rig') renderInspector(); break
    case 'ArrowUp': case 'ArrowDown': {
      if (ownsArrows) return
      e.preventDefault()
      const i = CATEGORIES.indexOf(category()) + (key === 'ArrowDown' ? 1 : -1)
      pickCategory(CATEGORIES[(i + CATEGORIES.length) % CATEGORIES.length]!.id)
      break
    }
    case 'ArrowLeft': case 'ArrowRight':
      if (ownsArrows) return
      e.preventDefault()
      fitVariant(category().current() + (key === 'ArrowRight' ? 1 : -1))
      break
    case ' ': e.preventDefault(); state.drive = !state.drive; if (state.tab === 'rig') renderInspector(); break
    case 'F2': if (state.entryId) { e.preventDefault(); state.renaming = state.entryId; renderGarage() } break
    case 'Delete': if (state.entryId) void deleteEntry(state.entryId); break
    case '?': showShortcuts(); break
    case 'p': void enterDrive('circuit'); break
    default: return
  }
  closeMenu()
})
