"""
Coupe cage: a two-door, 4.6 x 1.85 x 1.35 m on a 2.75 m wheelbase. Long doors,
a low fastback roof and a short deck with a boot lid.

    python3 assets/src/coupe.py -- --out src/generator/cages/coupe.json
    (or `bun run cages:build coupe`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 4.6
DESIGN = archetype.design(
    'coupe', length=L, width=1.85, wheelbase=2.75, front_overhang=0.95, wheel_radius=0.335,
    nose=0.68, hood=0.93, roof=1.31, deck_height=1.03, tail=0.95,
    cowl=0.88, roof_front=-0.05, roof_rear=-0.95, deck=-1.62, rear='notch',
    sill=0.18, tumblehome=0.24, crown=0.04, nose_round=0.26, tail_round=0.22, doors=1, arch_gap=0.03,
    trunk={'kind': 'lid', 'front': -1.66, 'rear': -L / 2 + 0.045},
    front_design='sport', rear_design='bar',
)

cagelib.main(DESIGN)
