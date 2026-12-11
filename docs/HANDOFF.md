# Handoff: state, decisions and know-how

Where the project stands, what was decided and why, and what comes next.
Keep it current as items close. Last updated 2026-10-21 (version 0.1.0, alpha).

## Getting started

```bash
git clone https://git.crt.fyi/CRT/vehicle-generator.git
cd vehicle-generator
bun install
bun run dev                 # studio at http://localhost:5173
bun run desktop:dev         # Tauri window (needs Rust + Xcode command line tools)
bun run cages:watch         # rebuild cages on save; the studio reloads in place
bun run gate                # typecheck, verify, verify:glb, check:docs, build
```

- Day to day: `desktop:dev` and `cages:watch` side by side. Building a cage is
  plain Python (~0.15 s on python3); a cage JSON is only rewritten when it
  changed. In development a reload keeps the selected entry, tab, part, unsaved
  edits and camera, and the studio reopens on the vehicle that was open last.
- Blender is only needed for cage renders
  (`bun run cages:build <style> --render <dir>`). `scripts/cages.ts` looks for
  `$BLENDER`, then `/Applications/Blender.app`, then a Steam install. Blender
  5.x was used. The checked-in JSON in `src/generator/cages/` means the app
  itself never needs Blender.
- Development helpers, all dev-only: page errors (the Tauri window has no
  devtools) print in the dev server's terminal; `curl
  localhost:5173/__vehicle-generator/showcase?interval=300` steps the open
  vehicle through every style without saving; `/__vehicle-generator/bench`
  and `/step` time slider scrubbing inside the real window.

## Contribution rules

- Commit identity `CRT <hi@crt.fyi>` for author and committer; no AI
  attribution in commits or releases.
- No absolute local paths, machine names or server details in committed files.
- Screenshots for the README come from the app window or canvas only.
- Run `bun run gate` unpiped and push only when it exits 0. Never force-push
  `main`.

## Where things stand

- **Generator**: 13 body styles, blending, `randomSpec`, 3 LODs, convex hull
  plus boxes, deterministic output, GLB export with rig animation clips.
- **Bodies**: every style is an authored control cage
  (`assets/src/<style>.py`). `assets/src/archetype.py` turns a handful of
  measurements into the profile tables (nose, bonnet, windscreen, roof peak,
  and a notch, hatch or cab rear); `cagelib.py` builds the cage, including open
  bodies (buggy), tubs (pickup bed, buggy cockpit) and full-height tailgates.
  At run time the cage is morphed to the spec, subdivided with creases and
  split into panels with real gaps; hinges come from panel edges.
- **Fascias**: each style's lamps, grille, intakes and tail lights are shapes
  laid onto a height field of the skin's front and rear faces
  (`src/generator/fascia.ts`); the designs live in `archetype.py`.
- **Livery** is cut into the cage skin along stripe edges, so twin stripes,
  side stripes and rally bands work on every style (verify checks all of them).
- **Rig**: wheels spin and steer (Ackermann), doors / bonnet / boot / tailgate
  on hinges, `setBodyPose`, lights, `createRig()` for re-imported GLBs.
- **Mods**: 13 parametric mods, each fitted to every style.
- **Studio** (one window like a 3D editor): garage and customs on the left, a
  viewport with a numbered variant shelf, properties with vertical tabs, a
  split Export button that repeats the last format, F3 command search,
  autosave and undo, Blender-style number fields. Picking a part swings the
  camera to it. `src/app/` is small modules; `main.ts` only boots. Rebuilds
  share one material set so scrubbing a field never recompiles shaders.
- **Play mode**: circuit and traffic behind a loading screen with real
  progress.
- **Desktop**: Tauri v2 shell with a custom title bar; app icon is the
  wireframe-wheel mark (`tools/brand.py` paints it with an image model and
  costs API credit; `tools/brand_mask.py` cuts it out; `bun run icons`).

## Known issues

- Glass material can look detached from the body from some angles; shading on
  the new bodies needs work.
- Mirrors are placeholders, and their cap fights the housing for depth.
- Opened bonnet and boot liners flicker slightly against the inner body.
- Scrub smoothness in the desktop app (WebKit) is unmeasured: a hidden window
  draws nothing, so measure with the window in front.
- Blending two styles morphs the first style's cage; blending cages comes later.
- The van has no sliding side door yet (the rig only knows hinges).

## Decisions

- Geometry: hybrid. Blender only for one base cage per style, as reproducible
  bpy scripts on a shared topology; part variants, interior, mods, paint,
  wheels, rig, physics and two-wheelers stay parametric in TypeScript. A style
  moved to a new pipeline must pass every paint, livery, mod and rig feature.
- Character: modern (2015–2025), unbranded vehicles. The sedan sets the tone:
  slim swept headlamps, full-width tail, high beltline, short overhangs, deep
  flared arches, fastback roof into a short deck.
- Handling: raycast vehicle physics in Play (springs and dampers per wheel,
  Ackermann, slip-based grip, weight transfer, FWD / RWD / AWD per style). An AI
  driver steers along the track spline through the physics. Export mass, centre
  of mass, inertia, spring and damper rates, travel, steering lock, drivetrain
  and a torque curve in spec JSON and glTF extras.
- Mod UI: a customs-style category menu with numbered variants; picking a
  category moves the camera to that part; exact values in the properties.
- Performance upgrades are visual plus metadata only (no physics effect).
- Name `vehicle-generator`; licence MIT. Published as alpha / WIP.

## Queue, in order

1. Glass material and shading on the cage bodies; real mirrors.
2. Van: a sliding side door (a slide motion in the rig) and twin barn doors or a
   full-height tailgate.
3. Verify additions: manifold panels, no overlap at gaps, creases present,
   hinge axes on panel edges, no detail faces coplanar with the skin.
4. Raycast physics and the AI driver; export physical values.
5. CONTRIBUTING, CHANGELOG (0.1.0), `docs/` for the API, the GLB contract and
   engine guides.
6. Interior: bolstered seats with headrests, dashboard with cluster, console and
   vents, a spoked wheel, gear lever, door cards, pedals, headliner, rear bench;
   per-style variants.
7. Reset to defaults per section and per vehicle (per field is done).
8. Presets: whole vehicle, paint scheme, mod loadout; "my colours" swatches;
   IndexedDB plus JSON import / export.
9. Paint slots (primary, secondary, pearl, wheel, interior, dashboard, trim) and
   types (classic, metallic, pearl, matte, metals, chrome, chameleon).
10. Part variants per style (bumpers, skirts, grille, bonnet, fenders, roof;
    3–8 each).
11. Wheels by type (sport, muscle, lowrider, SUV, off-road, tuner, high-end),
    tyre options, decals (no real brands), window tint, plate style and text,
    neon, headlight tint, performance levels.
12. Photo mode and turntable: lighting presets, GIF / video and hi-res export.
13. One-click import into Godot, Unity and Unreal (the studio shows them as
    planned): Godot `.tscn` with VehicleBody3D and a controller; Unity GLB plus
    an editor script that builds a prefab with WheelColliders (ask before adding
    glTFast); Unreal GLB plus a Python import script and documented Chaos Vehicle
    steps; axes and units converted per engine.
14. Two-wheelers as their own family (`family: 'car' | 'motorcycle' |
    'bicycle'`); bikes lean in Play.

Also unchecked: glass on WebGL2 (`?webgl`) and from inside the cabin; library
entries have no thumbnails; release binaries may embed build paths.

## Codebase map

- `src/generator/` — the library. `vehicle.ts` (entry, LODs), `presets.ts`
  (style specs; roof heights match each cage), `spec.ts`, `cage.ts` /
  `cageAsset.ts` / `subdiv.ts` (cage pipeline, livery), `fascia.ts`,
  `body.ts` / `curve.ts` (details, and the old lofted body), `bays.ts`,
  `interior.ts`, `wheel.ts`, `mods.ts`, `rig.ts`, `collider.ts`, `export.ts`,
  `materials.ts`, `palette.ts`, `blend.ts`, `random.ts`, `mesh.ts`.
- `src/generator/cages/*.json` — built cages, checked in.
- `assets/src/` — cage sources: `cagelib.py`, `archetype.py`, one script per
  style.
- `src/app/` — the studio in small modules (`layout`, `context`, `build`,
  `editing`, `customs`, `inspector`, `garage`, `exporting`, `popovers`,
  `palette`, `toolbar`, `menubar`, `status`, `keys`, `play`, `resume`,
  `about`, dev-only `devlog`, `showcase`, `devbench`), `scene.ts` (viewport),
  `drive.ts` (Play), `ui.ts`, `studio.css`, `windowbar.ts`.
- `src/library/` — library format, IndexedDB store, zip.
- `scripts/` — gates (`verify.ts`, `verify-glb.ts`, `check-docs.ts`), offline
  renderer (`render.ts`, `raster.ts`), `cages.ts`, `export-glb.ts`.
- `tools/` — brand art. `src-tauri/` — desktop shell (Rust).

## Gotchas learned

- A material marked `needsUpdate` recompiles its shader; repaints only flag it
  when the finish changes, and the studio reuses one material set.
- Synthetic pointer events: WebKit throws on `setPointerCapture` for them.
- WebKit pauses frames and GPU work in a hidden window; measure in front.
- Vite must not watch `src-tauri/` (cargo locks binaries while building).
- The offline renderer draws glass light grey; judge glass in the live studio.
- Details within ~2 mm of the skin fight for depth: keep them at least 5 mm proud.
- Full LOD0 generation is the expensive part; editor drags build LOD2 only.

## Reference renders

Regenerate rather than store them: `bun run cages:build <style> --render
renders/cages` for Blender views of a cage, and `bun run render` for the
generator's offline renders (both land in the gitignored `renders/`).
