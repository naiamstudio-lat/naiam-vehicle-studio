"""
Pickup cage: a full-size crew cab, 5.4 x 2.0 x 1.88 m on a 3.3 m wheelbase,
265/70 R17. A tall blunt nose, a four-door cab and an open bed behind it.

    python3 assets/src/pickup.py -- --out src/generator/cages/pickup.json
    (or `bun run cages:build pickup`; Blender only for --render)
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

L = 5.4
DESIGN = archetype.design(
    'pickup', length=L, width=2.0, wheelbase=3.3, front_overhang=0.95, wheel_radius=0.4,
    nose=1.1, hood=1.3, roof=1.85, deck_height=1.3, tail=1.27,
    cowl=1.2, roof_front=0.62, roof_rear=-0.3, deck=-0.42, rear='notch',
    sill=0.5, nose_sill=0.58, tail_sill=0.55, belt_front=1.3, belt_rear=1.33, tumblehome=0.1, crown=0.03,
    nose_round=0.16, tail_round=0.06, nose_blunt=0.6, tail_blunt=0.7, nose_rake=0.03, arch_gap=0.07, flare=0.02,
    # The bed: rails 8 cm wide, a floor 52 cm below them.
    extra={'tub': {'front': -0.48, 'rear': -L / 2 + 0.08, 'floor': 0.78, 'inset': 0.08}, 'merge': 0.05},
    front_design='block', rear_design='vertical',
)

cagelib.main(DESIGN)
