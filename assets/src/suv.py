"""
SUV cage: a compact crossover, 4.6 x 1.86 x 1.67 m on a 2.69 m wheelbase,
225/60 R18. High bonnet and sills, an upright glasshouse, a squared tail
with a full tailgate.

    python3 assets/src/suv.py -- --out src/generator/cages/suv.json
    (or `bun run cages:build suv`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 4.6
DESIGN = archetype.design(
    'suv', length=L, width=1.86, wheelbase=2.69, front_overhang=0.92, wheel_radius=0.365,
    nose=0.92, hood=1.12, roof=1.63, deck_height=1.3, tail=1.2,
    cowl=0.95, roof_front=0.08, roof_rear=-1.86, deck=-2.12, rear='hatch',
    sill=0.34, belt_front=1.12, belt_rear=1.22, tumblehome=0.15, crown=0.035,
    nose_round=0.2, tail_round=0.12, nose_blunt=0.3, tail_blunt=0.3, arch_gap=0.06, flare=0.02,
    trunk={'kind': 'tailgate', 'front': -1.88, 'rear': -L / 2},
    front_design='block', rear_design='vertical',
)

cagelib.main(DESIGN)
