"""
Hatchback cage: a C-segment five-door, 4.28 x 1.79 x 1.45 m on a 2.63 m wheelbase,
225/45 R17. Short bonnet, a long roof and a steep glass hatch over a full
tailgate.

    python3 assets/src/hatchback.py -- --out src/generator/cages/hatchback.json
    (or `bun run cages:build hatchback`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 4.28
DESIGN = archetype.design(
    'hatchback', length=L, width=1.79, wheelbase=2.63, front_overhang=0.88, wheel_radius=0.317,
    nose=0.72, hood=0.95, roof=1.41, deck_height=1.13, tail=1.02,
    cowl=0.85, roof_front=0.05, roof_rear=-1.62, deck=-1.99, rear='hatch',
    sill=0.24, belt_rear=1.05, tumblehome=0.18, crown=0.04, nose_round=0.24, tail_round=0.12, tail_blunt=0.35,
    trunk={'kind': 'tailgate', 'front': -1.64, 'rear': -L / 2},
    front_design='slim', rear_design='split',
)

cagelib.main(DESIGN)
