"""
Sports cage: a front-engined two-seater, 4.25 x 1.78 x 1.28 m on a 2.57 m
wheelbase, 215/45 R17. A long bonnet, the cabin set back, a short deck.

    python3 assets/src/sports.py -- --out src/generator/cages/sports.json
    (or `bun run cages:build sports`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 4.25
DESIGN = archetype.design(
    'sports', length=L, width=1.78, wheelbase=2.57, front_overhang=0.85, wheel_radius=0.315,
    nose=0.62, hood=0.86, roof=1.25, deck_height=0.97, tail=0.9,
    cowl=0.6, roof_front=-0.2, roof_rear=-0.9, deck=-1.45, rear='notch',
    sill=0.14, tumblehome=0.24, crown=0.03, nose_round=0.24, tail_round=0.2, doors=1, arch_gap=0.03, flare=0.02,
    trunk={'kind': 'lid', 'front': -1.49, 'rear': -L / 2 + 0.045},
    front_design='sport', rear_design='quad',
)

cagelib.main(DESIGN)
