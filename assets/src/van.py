"""
Van cage: a mid-size panel van, 5.0 x 1.99 x 1.94 m on a 2.93 m wheelbase,
215/65 R16. A short sloping nose, a tall box and a full-height tailgate.

    python3 assets/src/van.py -- --out src/generator/cages/van.json
    (or `bun run cages:build van`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 5.0
DESIGN = archetype.design(
    'van', length=L, width=1.99, wheelbase=2.93, front_overhang=0.93, wheel_radius=0.345,
    nose=0.84, hood=1.1, roof=1.9, deck_height=1.86, tail=1.84,
    cowl=1.75, roof_front=1.3, roof_rear=-2.4, deck=-2.45, rear='cab',
    sill=0.32, belt_front=1.1, belt_rear=1.12, tumblehome=0.06, crown=0.04,
    nose_round=0.2, tail_round=0.08, nose_blunt=0.4, tail_blunt=0.9,
    # A long body: stations a little further apart keep LOD0 inside its budget.
    extra={'spacing': 0.4},
    trunk={'kind': 'tailgate', 'front': -2.42, 'rear': -L / 2},
    front_design='van', rear_design='vertical',
)

cagelib.main(DESIGN)
