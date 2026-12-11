import { pick, type Random } from './random.ts'
import type { BodyStyle, PaintFinish } from './spec.ts'

/**
 * Curated paint palettes.
 *
 * Uniformly random RGB makes a car park look like a bag of sweets. Real paint
 * comes from a small set of colours per era and segment, and most cars are
 * grey, white, black or silver — so the palettes are weighted that way and a
 * style picks from the palettes that suit it.
 */
export interface Palette {
  readonly name: string
  readonly label: string
  readonly colors: readonly string[]
  readonly finishes: readonly PaintFinish[]
}

export const PALETTES: readonly Palette[] = [
  {
    name: 'factory',
    label: 'Factory',
    colors: ['#c9ccd0', '#1b1c1e', '#f1f1ef', '#5d6167', '#8c1c24', '#1f3a5f', '#3b4a3e', '#9aa2aa'],
    finishes: ['metallic', 'metallic', 'solid', 'pearl'],
  },
  {
    name: 'sport',
    label: 'Sport',
    colors: ['#c3261f', '#e8b81a', '#ef6c1a', '#2f7de1', '#86c232', '#101114', '#f4f4f2'],
    finishes: ['solid', 'metallic', 'pearl'],
  },
  {
    name: 'retro',
    label: 'Retro',
    colors: ['#a8d5c2', '#efe3c4', '#2f7f7a', '#d9a13b', '#c75b2a', '#7d9bb3', '#6b2f2a'],
    finishes: ['solid', 'solid', 'metallic'],
  },
  {
    name: 'utility',
    label: 'Utility',
    colors: ['#f2f2ef', '#d8d0bd', '#5a6048', '#747a80', '#233246', '#b8a27a'],
    finishes: ['solid', 'solid', 'matte'],
  },
  {
    name: 'midnight',
    label: 'Midnight',
    colors: ['#101216', '#1d2a44', '#2a1538', '#123a37', '#3b0f14', '#2b2e33'],
    finishes: ['metallic', 'pearl', 'matte'],
  },
  {
    name: 'pastel',
    label: 'Pastel',
    colors: ['#f4c7c3', '#c6dfea', '#dbe8c1', '#f3e5a8', '#d7c9ec', '#f7f3ea'],
    finishes: ['solid', 'pearl'],
  },
]

const BY_STYLE: Readonly<Record<BodyStyle, readonly string[]>> = {
  sedan: ['factory', 'factory', 'midnight'],
  hatchback: ['factory', 'pastel', 'sport'],
  coupe: ['factory', 'sport', 'midnight'],
  wagon: ['factory', 'retro'],
  suv: ['factory', 'midnight', 'utility'],
  pickup: ['utility', 'factory', 'retro'],
  van: ['utility', 'utility', 'factory'],
  sports: ['sport', 'sport', 'midnight'],
  supercar: ['sport', 'midnight'],
  muscle: ['sport', 'retro', 'midnight'],
  kei: ['pastel', 'retro', 'factory'],
  buggy: ['sport', 'utility'],
  truck: ['utility', 'factory'],
}

export function palettesFor(style: BodyStyle): Palette[] {
  return BY_STYLE[style].map((name) => PALETTES.find((p) => p.name === name)!)
}

export function randomColor(random: Random, style: BodyStyle): { color: string; finish: PaintFinish; palette: string } {
  const palette = pick(random, palettesFor(style))
  return { color: pick(random, palette.colors), finish: pick(random, palette.finishes), palette: palette.name }
}

/** Parses '#rrggbb' to 0..1 channels. */
export function hexToRgb(hex: string): [number, number, number] {
  const v = Number.parseInt(hex.replace('#', ''), 16)
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}

export function rgbToHex([r, g, b]: readonly [number, number, number]): string {
  const c = (x: number): string => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}

export function mixHex(a: string, b: string, t: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  return rgbToHex([ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t])
}
