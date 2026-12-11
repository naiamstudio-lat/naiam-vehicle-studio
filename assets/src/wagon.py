"""
Wagon cage: an estate, 4.8 x 1.84 x 1.47 m on a 2.85 m wheelbase. The sedan's front
with the roof carried back to a near-vertical tailgate.

    python3 assets/src/wagon.py -- --out src/generator/cages/wagon.json
    (or `bun run cages:build wagon`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 4.8
DESIGN = archetype.design(
    'wagon', length=L, width=1.84, wheelbase=2.85, front_overhang=0.95, wheel_radius=0.334,
    nose=0.72, hood=0.96, roof=1.43, deck_height=1.13, tail=1.02,
    cowl=1.0, roof_front=0.12, roof_rear=-2.0, deck=-2.22, rear='hatch',
    sill=0.24, belt_rear=1.06, tumblehome=0.2, crown=0.04, nose_round=0.28, tail_round=0.12, tail_blunt=0.3,
    # A long body: stations a little further apart keep LOD0 inside its budget.
    extra={'spacing': 0.42, 'merge': 0.07},
    trunk={'kind': 'tailgate', 'front': -2.02, 'rear': -L / 2},
    front_design='slim', rear_design='split',
)

cagelib.main(DESIGN)
