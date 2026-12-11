"""
Truck cab cage: a light cab-over, the cab 2.0 x 2.0 x 2.27 m, 215/75 R17.5. A flat
face, an upright windscreen, one door a side; the load box is built apart.

    python3 assets/src/truck.py -- --out src/generator/cages/truck.json
    (or `bun run cages:build truck`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 2.0
DESIGN = archetype.design(
    'truck', length=L, width=2.0, wheelbase=3.4, front_overhang=1.05, wheel_radius=0.385,
    nose=1.2, hood=1.38, roof=2.24, deck_height=2.2, tail=2.18,
    cowl=0.8, roof_front=0.64, roof_rear=-0.94, deck=-0.97, rear='cab',
    sill=0.56, nose_sill=0.7, tail_sill=0.6, belt_front=1.38, belt_rear=1.45, tumblehome=0.05, crown=0.03,
    nose_round=0.14, tail_round=0.06, nose_blunt=0.7, tail_blunt=1.0, nose_rake=0.02, doors=1, hood_end=0,
    arch_gap=0.08,
    front_design='cabover', rear_design=None,
)

cagelib.main(DESIGN)
