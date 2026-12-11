import type {
  BodySpec,
  BodyStyle,
  CargoSpec,
  ChassisSpec,
  ModSpec,
  PaintSpec,
  VehicleSpec,
  WheelSpec,
} from './spec.ts'

/**
 * Body-style presets.
 *
 * Every style is the same generator with different numbers, and every set of
 * numbers is measured off a real vehicle of its segment: length × width ×
 * height, wheelbase, front overhang, tyre size, and the cabin stations — where
 * the windshield starts and ends, where the roof ends, where the rear glass
 * meets the boot. A car whose wheelbase is off by 10 % or whose glass is a
 * hand too tall reads as a toy before anyone can say why.
 *
 * Roof height is given at the edge of the roof; the crown adds the rest.
 */

/** Mid-size saloon: 4.75 × 1.84 × 1.45 m, 2.83 m wheelbase, 235/45 R18. */
const BODY: BodySpec = {
  length: 4.75,
  width: 1.84,
  sill: 0.2,
  noseHeight: 0.8,
  hoodHeight: 0.99,
  roofHeight: 1.41,
  deckHeight: 1.07,
  tailHeight: 1.02,
  cowl: 0.64,
  roofFront: 0.47,
  roofRear: 0.24,
  deck: 0.12,
  noseRound: 0.2,
  tailRound: 0.16,
  tumblehome: 0.2,
  greenhouseWidth: 0.88,
  sideBulge: 0.45,
  roofCrown: 0.04,
  hoodCrown: 0.025,
  flare: 0.012,
  archGap: 0.045,
  doors: 2,
  bed: null,
  bumpers: 'painted',
  noseTaper: 0.05,
  tailTaper: 0.03,
}

const WHEELS: WheelSpec = {
  radius: 0.334,
  width: 0.235,
  rimRatio: 0.68,
  rim: 'spoke',
  spokes: 5,
  tread: 'road',
  offset: 0,
  camber: 0,
  dish: 0.012,
}

const CHASSIS: ChassisSpec = {
  wheelbase: 2.83,
  frontOverhang: 0.95,
  track: 0.86,
  rideHeight: 0,
  drive: 'fwd',
}

const NO_CARGO: CargoSpec = { type: 'none', length: 0, height: 0 }

export const DEFAULT_PAINT: PaintSpec = {
  primary: '#8c1c24',
  secondary: '#e8e6e1',
  finish: 'metallic',
  twoTone: 'none',
  livery: 'none',
  stripe: '#f2f2f2',
  rim: '#b9bec4',
  rimFinish: 'satin',
  trim: '#16181b',
  caliper: '#9aa0a6',
  tint: 0.35,
}

interface Preset {
  readonly label: string
  readonly body: Partial<BodySpec>
  readonly wheels?: Partial<WheelSpec>
  readonly chassis?: Partial<ChassisSpec>
  readonly cargo?: CargoSpec
  readonly paint?: Partial<PaintSpec>
  readonly mods?: readonly ModSpec[]
}

const PRESETS: Readonly<Record<BodyStyle, Preset>> = {
  // Mid-size saloon, 4.75 × 1.84 × 1.45 m.
  // Modern mid-size saloon: short overhangs, high belt, fastback roof into a
  // short deck, 235/40 R19 filling deep, flared arches.
  sedan: {
    label: 'Sedan',
    body: {
      length: 4.85, width: 1.86, noseHeight: 0.8, hoodHeight: 0.97, roofHeight: 1.4, deckHeight: 1.08, tailHeight: 1.0,
      cowl: 0.72, roofFront: 0.54, roofRear: 0.32, deck: 0.15, noseRound: 0.28, tailRound: 0.24,
      tumblehome: 0.27, greenhouseWidth: 0.86, roofCrown: 0.05, hoodCrown: 0.03,
      flare: 0.022, archGap: 0.022, noseTaper: 0.1, tailTaper: 0.07,
    },
    wheels: { radius: 0.345, width: 0.235, rimRatio: 0.72 },
    chassis: { wheelbase: 2.84, frontOverhang: 0.93 },
  },
  // C-segment hatch, 4.28 × 1.79 × 1.46 m, 225/45 R17.
  hatchback: {
    label: 'Hatchback',
    body: {
      length: 4.28, width: 1.79, noseHeight: 0.79, hoodHeight: 0.98, roofHeight: 1.41, deckHeight: 1.13,
      tailHeight: 1.02, cowl: 0.66, roofFront: 0.49, roofRear: 0.1, deck: 0.035, noseRound: 0.2, tailRound: 0.12,
      tumblehome: 0.18,
    },
    wheels: { radius: 0.317, width: 0.225 },
    chassis: { wheelbase: 2.63, frontOverhang: 0.88 },
    paint: { primary: '#2a5d8f' },
  },
  // Two-door coupe, 4.6 × 1.85 × 1.37 m.
  coupe: {
    label: 'Coupe',
    body: {
      length: 4.6, width: 1.85, sill: 0.18, noseHeight: 0.76, hoodHeight: 0.95, roofHeight: 1.31, deckHeight: 1.03,
      tailHeight: 0.99, cowl: 0.63, roofFront: 0.47, roofRear: 0.29, deck: 0.15, doors: 1, tumblehome: 0.24, sideBulge: 0.55,
    },
    wheels: { radius: 0.335, width: 0.245, rim: 'multispoke', spokes: 10, rimRatio: 0.7 },
    chassis: { wheelbase: 2.75, frontOverhang: 0.95, drive: 'rwd' },
    paint: { primary: '#d9d7d2', finish: 'pearl' },
  },
  // Estate, 4.8 × 1.84 × 1.5 m.
  wagon: {
    label: 'Wagon',
    body: {
      length: 4.8, roofHeight: 1.43, roofRear: 0.06, deck: 0.03, deckHeight: 1.13, tailHeight: 1.03, tailRound: 0.12,
      roofFront: 0.49, cowl: 0.65,
    },
    wheels: { rim: 'mesh', spokes: 8 },
    chassis: { wheelbase: 2.85 },
    paint: { primary: '#3d4a3f', finish: 'metallic' },
  },
  // Compact SUV, 4.6 × 1.86 × 1.7 m, 225/60 R18.
  suv: {
    label: 'SUV',
    body: {
      length: 4.6, width: 1.86, sill: 0.34, noseHeight: 0.96, hoodHeight: 1.13, roofHeight: 1.63, deckHeight: 1.3,
      tailHeight: 1.17, cowl: 0.64, roofFront: 0.5, roofRear: 0.08, deck: 0.03, noseRound: 0.2, tailRound: 0.12,
      tumblehome: 0.15, bumpers: 'black', flare: 0.02, archGap: 0.06, noseTaper: 0.04,
    },
    wheels: { radius: 0.365, width: 0.225, rimRatio: 0.63, spokes: 6 },
    chassis: { wheelbase: 2.69, frontOverhang: 0.92, track: 0.86, drive: 'awd' },
    paint: { primary: '#1d1f22', finish: 'metallic' },
  },
  // Full-size crew-cab pickup, 5.4 × 2.0 × 1.92 m, 265/70 R17.
  pickup: {
    label: 'Pickup',
    body: {
      length: 5.4, width: 2.0, sill: 0.5, noseHeight: 1.16, hoodHeight: 1.3, roofHeight: 1.85, deckHeight: 1.3,
      tailHeight: 1.3, cowl: 0.73, roofFront: 0.63, roofRear: 0.46, deck: 0.44, noseRound: 0.16, tailRound: 0.06,
      tumblehome: 0.1, bed: { start: 0.02, end: 0.42, depth: 0.52 }, bumpers: 'chrome', flare: 0.02, archGap: 0.07,
      noseTaper: 0.02, tailTaper: 0, hoodCrown: 0.02,
    },
    wheels: { radius: 0.4, width: 0.265, rimRatio: 0.54, rim: 'spoke', spokes: 6, tread: 'offroad' },
    chassis: { wheelbase: 3.3, frontOverhang: 0.95, drive: 'rwd' },
    paint: { primary: '#7a1f1f', finish: 'solid' },
  },
  // Mid-size panel van, 5.0 × 1.99 × 1.97 m, 215/65 R16.
  van: {
    label: 'Van',
    body: {
      length: 5.0, width: 1.99, sill: 0.32, noseHeight: 0.88, hoodHeight: 1.1, roofHeight: 1.9, deckHeight: 1.88,
      tailHeight: 1.84, cowl: 0.85, roofFront: 0.76, roofRear: 0.02, deck: 0.01, noseRound: 0.2, tailRound: 0.08,
      tumblehome: 0.06, greenhouseWidth: 0.95, bumpers: 'black', roofCrown: 0.04, sideBulge: 0.2,
    },
    wheels: { radius: 0.345, width: 0.215, rim: 'steelie', spokes: 8, rimRatio: 0.58 },
    chassis: { wheelbase: 2.93, frontOverhang: 0.93 },
    paint: { primary: '#e9e9e6', finish: 'solid' },
  },
  // Front-engined sports coupe, 4.25 × 1.78 × 1.3 m, 215/45 R17.
  sports: {
    label: 'Sports',
    body: {
      length: 4.25, width: 1.78, sill: 0.14, noseHeight: 0.66, hoodHeight: 0.87, roofHeight: 1.25, deckHeight: 0.97,
      tailHeight: 0.93, cowl: 0.62, roofFront: 0.47, roofRear: 0.3, deck: 0.18, doors: 1, tumblehome: 0.24, sideBulge: 0.65,
      flare: 0.02, noseRound: 0.24, roofCrown: 0.03,
    },
    wheels: { radius: 0.315, width: 0.225, rim: 'multispoke', spokes: 7, rimRatio: 0.7, tread: 'sport', dish: 0.02 },
    chassis: { wheelbase: 2.57, frontOverhang: 0.85, drive: 'rwd' },
    paint: { primary: '#c3261f', finish: 'metallic', caliper: '#d9a21b' },
  },
  // Mid-engined supercar, 4.5 × 1.93 × 1.17 m, 305/30 R20.
  supercar: {
    label: 'Supercar',
    body: {
      length: 4.5, width: 1.93, sill: 0.12, noseHeight: 0.56, hoodHeight: 0.8, roofHeight: 1.12, deckHeight: 0.99,
      tailHeight: 0.97, cowl: 0.7, roofFront: 0.58, roofRear: 0.38, deck: 0.28, noseRound: 0.3, tailRound: 0.16,
      doors: 1, tumblehome: 0.28, sideBulge: 0.8, flare: 0.03, hoodCrown: 0.02, roofCrown: 0.03, noseTaper: 0.08,
    },
    wheels: { radius: 0.345, width: 0.29, rim: 'turbine', spokes: 5, rimRatio: 0.74, tread: 'sport', dish: 0.025 },
    chassis: { wheelbase: 2.62, frontOverhang: 1.02, track: 0.86, drive: 'awd' },
    paint: { primary: '#e8b81a', finish: 'pearl', caliper: '#1a1a1a' },
  },
  // Classic fastback muscle car, 4.8 × 1.9 × 1.33 m.
  muscle: {
    label: 'Muscle',
    body: {
      length: 4.8, width: 1.9, sill: 0.18, noseHeight: 0.84, hoodHeight: 0.97, roofHeight: 1.28, deckHeight: 1.02,
      tailHeight: 1.0, cowl: 0.58, roofFront: 0.45, roofRear: 0.3, deck: 0.13, noseRound: 0.1, tailRound: 0.1,
      doors: 1, bumpers: 'chrome', noseTaper: 0.02, tailTaper: 0.01, sideBulge: 0.35, hoodCrown: 0.02,
    },
    wheels: { radius: 0.345, width: 0.255, rim: 'deepdish', spokes: 5, rimRatio: 0.6, tread: 'sport', dish: 0.03 },
    chassis: { wheelbase: 2.78, frontOverhang: 0.98, drive: 'rwd' },
    paint: { primary: '#1f3f73', finish: 'solid', livery: 'stripes', stripe: '#f4f1ea', rimFinish: 'chrome' },
  },
  // Kei car at the legal maximum: 3.4 × 1.48 × 1.8 m, 155/65 R14.
  kei: {
    label: 'Kei car',
    body: {
      length: 3.395, width: 1.475, sill: 0.19, noseHeight: 0.8, hoodHeight: 0.94, roofHeight: 1.72, deckHeight: 1.3,
      tailHeight: 1.12, cowl: 0.8, roofFront: 0.7, roofRear: 0.06, deck: 0.03, noseRound: 0.16, tailRound: 0.08,
      tumblehome: 0.06, greenhouseWidth: 0.94, bumpers: 'black', sideBulge: 0.2, noseTaper: 0.03, tailTaper: 0.01,
    },
    wheels: { radius: 0.279, width: 0.155, rim: 'steelie', spokes: 6, rimRatio: 0.64 },
    chassis: { wheelbase: 2.52, frontOverhang: 0.46, track: 0.88 },
    paint: { primary: '#a8d5c2', finish: 'solid', twoTone: 'roof', secondary: '#f3f1ea' },
  },
  // Off-road buggy with a tube cage.
  buggy: {
    label: 'Buggy',
    body: {
      length: 3.6, width: 1.8, sill: 0.46, noseHeight: 0.72, hoodHeight: 0.92, roofHeight: 0.96, deckHeight: 0.96,
      tailHeight: 0.9, cowl: 0.62, roofFront: 0.56, roofRear: 0.36, deck: 0.3, noseRound: 0.3, tailRound: 0.2,
      doors: 0, bumpers: 'black', flare: 0, archGap: 0.09, tumblehome: 0, greenhouseWidth: 0.92, noseTaper: 0.2,
    },
    wheels: { radius: 0.42, width: 0.3, rim: 'beadlock', spokes: 8, rimRatio: 0.52, tread: 'offroad' },
    chassis: { wheelbase: 2.45, frontOverhang: 0.62, track: 0.9, drive: 'awd' },
    paint: { primary: '#ef6c1a', finish: 'matte', rimFinish: 'painted', rim: '#232427' },
    mods: [{ kind: 'rollCage' }],
  },
  // Light cab-over truck with a box body: cab 2.0 × 2.0 × 2.3 m, 215/75 R17.5.
  truck: {
    label: 'Truck cab',
    body: {
      length: 2.0, width: 2.0, sill: 0.56, noseHeight: 1.2, hoodHeight: 1.38, roofHeight: 2.24, deckHeight: 2.22,
      tailHeight: 2.18, cowl: 0.9, roofFront: 0.82, roofRear: 0.03, deck: 0.015, noseRound: 0.14, tailRound: 0.06,
      tumblehome: 0.05, greenhouseWidth: 0.97, bumpers: 'black', sideBulge: 0.1, doors: 1, noseTaper: 0.02, tailTaper: 0,
      archGap: 0.08, roofCrown: 0.04,
    },
    wheels: { radius: 0.385, width: 0.215, rim: 'steelie', spokes: 10, rimRatio: 0.58, tread: 'offroad' },
    chassis: { wheelbase: 3.4, frontOverhang: 1.05, track: 0.84, drive: 'rwd' },
    cargo: { type: 'box', length: 4.3, height: 2.1 },
    paint: { primary: '#f2f2ef', finish: 'solid' },
  },
}

export const BODY_STYLES = Object.keys(PRESETS) as BodyStyle[]

export function styleLabel(style: BodyStyle): string {
  return PRESETS[style].label
}

/** The full spec of a body style, ready to generate. */
export function preset(style: BodyStyle, seed = 1): VehicleSpec {
  const p = PRESETS[style]
  return {
    style,
    seed,
    body: { ...BODY, ...p.body },
    wheels: { ...WHEELS, ...p.wheels },
    chassis: { ...CHASSIS, ...p.chassis },
    cargo: p.cargo ?? NO_CARGO,
    paint: { ...DEFAULT_PAINT, ...p.paint },
    mods: p.mods ?? [],
  }
}
