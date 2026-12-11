/**
 * Naiam Studio branding for this portfolio edition.
 *
 * The mark is a temporary typographic placeholder: replace `brandMark`
 * with the final Naiam Studio logo asset when it is available, keeping the
 * same class names so the menubar and About layouts do not change.
 */
export const BRAND = {
  studio: 'Naiam Studio',
  product: 'Naiam Vehicle Studio',
  originalProject: 'vehicle-generator',
  originalAuthor: 'CRTkafa',
  originalUrl: 'https://git.crt.fyi/CRT/vehicle-generator',
} as const

/** Inline SVG placeholder logo: an amber "N" road mark on graphite. */
export function brandMark(className = 'brand-mark'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', className)
  svg.setAttribute('viewBox', '0 0 64 64')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', BRAND.studio)
  svg.innerHTML = [
    '<rect x="2" y="2" width="60" height="60" rx="14" fill="#1f2023" stroke="#34363b"/>',
    '<path d="M18 46V18l28 28V18" fill="none" stroke="#ffb224" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
    '<path d="M14 52h36" stroke="#e6e7e9" stroke-width="3" stroke-linecap="round" opacity="0.55"/>',
  ].join('')
  return svg
}
