"""
Buggy cage: an off-road buggy, 3.6 x 1.8 m on a 2.45 m wheelbase, 33-inch tyres.
An open body: no roof or glass, a cockpit tub, a sloping nose and an engine
deck; the roll cage is a mod.

    python3 assets/src/buggy.py -- --out src/generator/cages/buggy.json
    (or `bun run cages:build buggy`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 3.6
DESIGN = archetype.design(
    'buggy', length=L, width=1.8, wheelbase=2.45, front_overhang=0.62, wheel_radius=0.42,
    nose=0.72, hood=0.92, roof=0.92, deck_height=0.96, tail=0.9,
    cowl=0.55, roof_front=0.53, roof_rear=-0.6, deck=-0.65, rear='notch',
    sill=0.46, nose_sill=0.55, tail_sill=0.55, belt_front=0.92, belt_rear=0.96, tumblehome=0.0, crown=0.0,
    hood_crown=0.02, nose_round=0.3, tail_round=0.2, nose_blunt=0.2, nose_rake=0.08, shoulder_roll=0.03,
    flare=0.0, arch_gap=0.09, doors=0,
    extra={'open': True, 'tub': {'front': 0.5, 'rear': -0.62, 'floor': 0.55, 'inset': 0.12}},
    front_design='round', rear_design='buggy',
)

cagelib.main(DESIGN)
