"""
Supercar cage: mid-engined, 4.5 x 1.93 x 1.15 m on a 2.62 m wheelbase, 305/30 R20.
A low wedge nose over a front boot, the cabin forward, the engine under a
rear lid.

    python3 assets/src/supercar.py -- --out src/generator/cages/supercar.json
    (or `bun run cages:build supercar`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 4.5
DESIGN = archetype.design(
    'supercar', length=L, width=1.93, wheelbase=2.62, front_overhang=1.02, wheel_radius=0.345,
    nose=0.55, hood=0.78, roof=1.12, deck_height=0.99, tail=0.93,
    cowl=0.9, roof_front=0.36, roof_rear=-0.54, deck=-0.99, rear='notch',
    sill=0.12, tumblehome=0.28, crown=0.03, hood_crown=0.02, nose_round=0.3, tail_round=0.16,
    nose_rake=0.03, shoulder_roll=0.04, doors=1, arch_gap=0.03, flare=0.03,
    trunk={'kind': 'lid', 'front': -1.03, 'rear': -L / 2 + 0.045},
    front_design='wedge', rear_design='wedge',
)

cagelib.main(DESIGN)
