"""
Kei cage: at the legal maximum, 3.4 x 1.48 x 1.75 m on a 2.52 m wheelbase,
155/65 R14. A stubby nose, a tall box cabin and a vertical tailgate.

    python3 assets/src/kei.py -- --out src/generator/cages/kei.json
    (or `bun run cages:build kei`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 3.395
DESIGN = archetype.design(
    'kei', length=L, width=1.475, wheelbase=2.52, front_overhang=0.46, wheel_radius=0.279,
    nose=0.78, hood=0.93, roof=1.72, deck_height=1.3, tail=1.12,
    cowl=1.0, roof_front=0.66, roof_rear=-1.5, deck=-1.6, rear='hatch',
    sill=0.19, belt_front=0.95, belt_rear=0.98, tumblehome=0.06, crown=0.03,
    nose_round=0.16, tail_round=0.08, nose_blunt=0.5, tail_blunt=0.8,
    trunk={'kind': 'tailgate', 'front': -1.52, 'rear': -L / 2},
    front_design='round', rear_design='vertical',
)

cagelib.main(DESIGN)
