/**
 * The vehicle specification: every number that shapes a vehicle.
 *
 * A spec is plain JSON on purpose. It can be saved, sent over a network,
 * diffed, blended and randomised, and `generateVehicle(spec)` is a pure
 * function of it: the same spec always gives the same vertices.
 *
 * Frame: +Y up, +Z forward, +X to the vehicle's left. Ground contact is y = 0
 * and the body is centred on x = 0, z = 0. This is glTF's own convention
 * (assets face +Z), so an exported GLB needs no rotation on import.
 *
 * Longitudinal stations are given as FRACTIONS of the body length, measured
 * from the rear bumper (0) to the front bumper (1). A fraction survives a
 * change of length; a metre value would put the windshield in the boot.
 */

export type BodyStyle =
  | 'sedan'
  | 'hatchback'
  | 'coupe'
  | 'wagon'
  | 'suv'
  | 'pickup'
  | 'van'
  | 'sports'
  | 'supercar'
  | 'muscle'
  | 'kei'
  | 'buggy'
  | 'truck'

export type BumperStyle = 'painted' | 'black' | 'chrome'

export interface BodySpec {
  /** Body length, bumper to bumper (m). */
  readonly length: number
  /** Body width at the widest point, mirrors excluded (m). */
  readonly width: number
  /** Height of the rocker panel above the ground (m). */
  readonly sill: number
  /** Height of the leading edge of the bonnet (m). */
  readonly noseHeight: number
  /** Height of the bonnet at the base of the windshield (m). */
  readonly hoodHeight: number
  /** Roof height (m). */
  readonly roofHeight: number
  /** Height of the boot lid / hatch at the base of the rear window (m). */
  readonly deckHeight: number
  /** Height of the top of the rear bumper panel (m). */
  readonly tailHeight: number
  /** Base of the windshield, fraction of length from the rear. */
  readonly cowl: number
  /** Top of the windshield. */
  readonly roofFront: number
  /** Rear end of the roof. */
  readonly roofRear: number
  /** Base of the rear window. */
  readonly deck: number
  /** Corner radius of the nose, in plan and profile (m). */
  readonly noseRound: number
  /** Corner radius of the tail (m). */
  readonly tailRound: number
  /** Inward lean of the greenhouse sides, fraction of the half width. */
  readonly tumblehome: number
  /** Width of the greenhouse base as a fraction of the body width. */
  readonly greenhouseWidth: number
  /** 0 = slab sides, 1 = barrel sides. */
  readonly sideBulge: number
  /** Crown of the roof and bonnet (m). */
  readonly roofCrown: number
  readonly hoodCrown: number
  /** Built-in wheel-arch flare (m). The widebody mod adds to this. */
  readonly flare: number
  /** Gap between the tyre and the arch (m). */
  readonly archGap: number
  /** Number of side doors per side (panel gaps). 0 on a buggy. */
  readonly doors: 0 | 1 | 2
  /** Open load bed (pickups). Fractions of length; depth in metres. */
  readonly bed: { readonly start: number; readonly end: number; readonly depth: number } | null
  readonly bumpers: BumperStyle
  /** Narrowing of the nose in plan, fraction of the half width. */
  readonly noseTaper: number
  readonly tailTaper: number
}

export type RimStyle = 'spoke' | 'multispoke' | 'mesh' | 'turbine' | 'steelie' | 'deepdish' | 'beadlock'
export type TreadStyle = 'road' | 'sport' | 'offroad'

export interface WheelSpec {
  /** Tyre outer radius (m). */
  readonly radius: number
  /** Tyre section width (m). */
  readonly width: number
  /** Rim radius as a fraction of the tyre radius. */
  readonly rimRatio: number
  readonly rim: RimStyle
  readonly spokes: number
  readonly tread: TreadStyle
  /** How far the wheel face sits outboard of the default track (m). */
  readonly offset: number
  /** Camber, radians. Negative tilts the tops inward. */
  readonly camber: number
  /** Concavity of the spokes (m). */
  readonly dish: number
}

export interface ChassisSpec {
  readonly wheelbase: number
  /** Distance from the front bumper to the front axle (m). */
  readonly frontOverhang: number
  /** Track width as a fraction of the body width. */
  readonly track: number
  /** Suspension offset of the body relative to the wheels (m); negative lowers. */
  readonly rideHeight: number
  /** Which axles are driven — informational for games. */
  readonly drive: 'fwd' | 'rwd' | 'awd'
}

export type CargoType = 'none' | 'box' | 'flatbed'

/** A rear module that is not part of the lofted body: a truck's load box. */
export interface CargoSpec {
  readonly type: CargoType
  readonly length: number
  readonly height: number
}

export type PaintFinish = 'solid' | 'metallic' | 'pearl' | 'matte'
export type TwoTone = 'none' | 'roof' | 'lower' | 'upper'
export type Livery = 'none' | 'stripes' | 'side-stripe' | 'rally'

export interface PaintSpec {
  readonly primary: string
  readonly secondary: string
  readonly finish: PaintFinish
  readonly twoTone: TwoTone
  readonly livery: Livery
  readonly stripe: string
  readonly rim: string
  readonly rimFinish: 'painted' | 'chrome' | 'satin'
  readonly trim: string
  readonly caliper: string
  /** Glass tint, 0 = clear, 1 = limo. */
  readonly tint: number
}

export interface VehicleSpec {
  readonly style: BodyStyle
  /** Seeds the small asymmetries and the random choices inside mods. */
  readonly seed: number
  readonly body: BodySpec
  readonly wheels: WheelSpec
  readonly chassis: ChassisSpec
  readonly cargo: CargoSpec
  readonly paint: PaintSpec
  readonly mods: readonly ModSpec[]
}

/* ------------------------------------------------------------------ mods */

export type ModKind =
  | 'spoiler'
  | 'bodyKit'
  | 'widebody'
  | 'suspension'
  | 'wheelSet'
  | 'bullBar'
  | 'roofRack'
  | 'snorkel'
  | 'exhaust'
  | 'hoodScoop'
  | 'lightBar'
  | 'rollCage'
  | 'mudFlaps'

export interface ModSpec {
  readonly kind: ModKind
  /** Mod parameters. Unknown keys are ignored; missing keys take the mod's defaults. */
  readonly params?: Readonly<Record<string, number | string>>
}

/** Levels of detail: 0 is the hero mesh, 2 the distant one. */
export type LodLevel = 0 | 1 | 2
