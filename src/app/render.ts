/** Redraws every area. */
import { renderCustoms } from './customs.ts'
import { renderGarage } from './garage.ts'
import { renderInspector } from './inspector.ts'
import { renderMenubar } from './menubar.ts'
import { renderStatus } from './status.ts'

export function renderAll(): void {
  renderMenubar()
  renderGarage()
  renderCustoms()
  renderInspector()
  renderStatus()
}
