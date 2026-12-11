"""
Sedan cage: a modern (2015-2025) mid-size saloon, unbranded.

4.85 x 1.86 x 1.44 m, 2.84 m wheelbase, 0.93 m front and 1.08 m rear
overhang, 235/40 R19. Short bonnet, windscreen base 0.4 m behind the front
axle, roof peaking over the B-pillar, a long fastback C-pillar into a short
deck with a small ducktail.

    blender -b --factory-startup --python assets/src/sedan.py -- --out src/generator/cages/sedan.json [--render DIR]
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import archetype  # noqa: E402
import cagelib  # noqa: E402

R = 0.345
FRONT_AXLE = 2.425 - 0.93
REAR_AXLE = FRONT_AXLE - 2.84

DESIGN = {
    'style': 'sedan',
    'length': 4.85, 'width': 1.86, 'height': 1.44, 'wheelbase': 2.84, 'frontOverhang': 0.93, 'wheelRadius': R,
    'track': 1.6,
    'axles': [{'z': FRONT_AXLE, 'radius': R}, {'z': REAR_AXLE, 'radius': R}],
    'archGap': 0.022,
    'flare': 0.022,
    'noseRound': 0.3,
    'tailRound': 0.25,
    # The nose leans back 9 cm from bumper to bonnet edge, and the fender tops
    # roll 6 cm down into the flank.
    'noseRake': 0.09,
    'shoulderRoll': 0.06,
    'spacing': 0.38,
    # Stations (z, metres, +forward). The cabin sits over the middle of the
    # wheelbase: windscreen base 0.4 m behind the front axle, roof peak over
    # the B-pillar, a fastback C-pillar into a short deck.
    'cowl': 1.08, 'roofFront': 0.2, 'roofRear': -0.88, 'deck': -1.70,
    'sideWindowFront': 0.80, 'sideWindowRear': -1.22,
    'doorEdges': [1.12, 0.02, -0.9], 'bPillar': 0.02,
    'hood': [1.13, 2.32],
    'trunk': {'kind': 'lid', 'front': -1.74, 'rear': -2.38},
    'bumperDepth': [0.45, 0.4], 'headWrap': 0.26, 'tailWrap': 0.18,
    # Side profile: height of the top surface at its edge. A tall nose (the
    # bonnet's leading edge near 0.8 m, as pedestrian rules set it) and a
    # bonnet that climbs gently to the cowl; the roof edge stays near 1.4 m from the
    # B-pillar back and drops in one long arc to the deck.
    'top': [
        (2.425, 0.70), (2.40, 0.77), (2.34, 0.81), (2.15, 0.845), (1.8, 0.885), (1.45, 0.925), (1.08, 0.965),
        (0.85, 1.07), (0.6, 1.19), (0.35, 1.30), (0.2, 1.345),
        (0.0, 1.385), (-0.35, 1.40), (-0.88, 1.36),
        (-1.15, 1.28), (-1.45, 1.17), (-1.70, 1.09),
        (-1.95, 1.075), (-2.25, 1.07), (-2.34, 1.055), (-2.40, 1.0), (-2.425, 0.93),
    ],
    # Extra height on the centre line.
    'crown': [(2.425, 0.0), (2.2, 0.025), (1.08, 0.04), (0.2, 0.05), (-0.88, 0.05), (-1.7, 0.035), (-2.425, 0.0)],
    # Beltline (window sill) through the cabin, rising to the rear.
    'belt': [(1.08, 0.965), (0.2, 0.985), (-0.9, 1.03), (-1.70, 1.085)],
    # Sill (rocker) height, lifting into the bumpers.
    'sill': [(2.425, 0.34), (2.2, 0.27), (1.9, 0.25), (-1.7, 0.25), (-2.1, 0.29), (-2.425, 0.38)],
    # Plan view: half width at the flank. A rounded nose and tail.
    'halfWidth': [
        (2.425, 0.50), (2.40, 0.64), (2.34, 0.75), (2.2, 0.84), (1.95, 0.895), (1.5, 0.915), (0.5, 0.915),
        (-0.6, 0.92), (-1.35, 0.92), (-1.9, 0.90), (-2.2, 0.86), (-2.36, 0.78), (-2.425, 0.62),
    ],
    # Half width of the top surface: bonnet between the fender tops, greenhouse
    # (tumblehome) and deck.
    'topHalfWidth': [
        (2.425, 0.44), (2.3, 0.58), (1.8, 0.68), (1.08, 0.72), (0.85, 0.70), (0.2, 0.63), (-0.88, 0.62),
        (-1.2, 0.66), (-1.5, 0.72), (-1.7, 0.78), (-2.3, 0.74), (-2.425, 0.56),
    ],
    'anchors': {
        'spoiler': [0, 1.08, -2.34], 'roof': [0, 1.45, -0.35], 'exhaust': [0.45, 0.3, -2.42],
        'plateFront': [0, 0.45, 2.43], 'plateRear': [0, 0.62, -2.43],
        'mirrorL': [0.93, 1.0, 0.93], 'mirrorR': [-0.93, 1.0, 0.93],
    },
}

# The fascia: slim swept headlamps over a trapezoid grille and a full-width
# intake; a full-width light bar across the boot lid's edge.
DESIGN['fascia'] = archetype.fascia('slim', 'bar', nose=0.70, nose_sill=0.34, hw=0.93 - 0.022, tail=0.93, tail_sill=0.38)
DESIGN['headWrap'] = 0.0
DESIGN['tailWrap'] = 0.0

cagelib.main(DESIGN)
