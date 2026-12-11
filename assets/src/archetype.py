"""
A body archetype's profile tables from a handful of measurements.

The sedan's tables were drawn by hand; this turns the same shapes into rules so
every style shares them: the nose rounding into a bonnet that climbs to the
cowl, a windscreen that bows slightly, a roof that peaks just behind its middle,
and a rear that is a notch (a deck behind the rear window), a hatch (the glass
runs down to a tailgate) or a cab (a flat back). Plan-view widths follow the
sedan's rounding, scaled by how blunt the nose and tail are.

All z are metres along the car (+forward, centred), all y metres above the
ground. A style script fills these in and hands the result to cagelib.main.
"""


def _ease(t):
    # A slight bow: the windscreen and rear glass curve outward a little.
    return t * (1.15 - 0.15 * t)


def _lerp(a, b, t):
    return a + (b - a) * t


def design(
    style, *, length, width, wheelbase, front_overhang, wheel_radius, track=1.6,
    # Heights of the top surface at its edge.
    nose, hood, roof, deck_height, tail,
    # Stations (z): windscreen base, roof front and rear, rear-glass base.
    cowl, roof_front, roof_rear, deck,
    rear='notch', sill=0.25, nose_sill=None, tail_sill=None,
    belt_front=None, belt_rear=None, tumblehome=0.27, crown=0.05, hood_crown=0.03,
    nose_round=0.3, tail_round=0.25, nose_blunt=0.0, tail_blunt=0.0, nose_rake=0.06, shoulder_roll=0.05,
    flare=0.022, arch_gap=0.022, doors=2, hood_end=None, trunk=None, extra=None,
    front_design=None, rear_design=None,
):
    front, back = length / 2, -length / 2
    fa = front - front_overhang
    ra = fa - wheelbase
    hw = width / 2 - flare
    peak = roof

    # --- side profile: the top surface at its edge
    top = [(front, nose), (front - 0.025, nose + 0.07), (front - 0.085, nose + 0.11)]
    hood_start = (front - 0.085, nose + 0.11)
    for t in (0.3, 0.6):
        top.append((_lerp(hood_start[0], cowl, t), _lerp(hood_start[1], hood, t)))
    top.append((cowl, hood))
    if roof_front < cowl - 0.05:
        for t in (0.26, 0.55, 0.83):
            top.append((_lerp(cowl, roof_front, t), _lerp(hood, peak - 0.055, _ease(t))))
        top.append((roof_front, peak - 0.055))
        top.append((_lerp(roof_front, roof_rear, 0.18), peak - 0.015))
        top.append((_lerp(roof_front, roof_rear, 0.5), peak))
        top.append((roof_rear, peak - 0.04))
    if rear == 'notch':
        for t in (0.33, 0.69):
            top.append((_lerp(roof_rear, deck, t), _lerp(peak - 0.04, deck_height, t)))
        top.append((deck, deck_height))
        span = deck - back
        top += [(deck - 0.3 * span, deck_height - 0.015), (back + 0.175, deck_height - 0.02),
                (back + 0.085, deck_height - 0.035), (back + 0.025, deck_height - 0.09), (back, tail)]
    elif rear == 'hatch':
        # The glass leans in to a short spoiler lip, then the tailgate drops.
        top.append((_lerp(roof_rear, deck, 0.5), _lerp(peak - 0.04, deck_height, 0.45)))
        top.append((deck, deck_height))
        top += [(back + 0.02, tail + 0.03), (back, tail)]
    else:  # 'cab': a flat back straight down from the roof
        top += [(back + 0.03, tail + 0.01), (back, tail)]

    # Plan view: how round the nose and tail are, 0 = the sedan's rounding.
    nb, tb = nose_blunt, tail_blunt
    half_width = [
        (front, hw * (0.54 + 0.4 * nb)), (front - 0.025, hw * (0.69 + 0.27 * nb)), (front - 0.085, hw * (0.81 + 0.17 * nb)),
        (front - 0.225, hw * (0.90 + 0.09 * nb)), (front - 0.475, hw * (0.962 + 0.03 * nb)), (front - 0.925, hw * 0.984),
        (_lerp(front - 0.925, back + 0.525, 0.5), hw * 0.99), (back + 0.525, hw * (0.968 + 0.02 * tb)), (back + 0.225, hw * (0.925 + 0.06 * tb)),
        (back + 0.065, hw * (0.84 + 0.13 * tb)), (back, hw * (0.67 + 0.28 * tb)),
    ]
    roof_ratio = 0.95 - tumblehome
    top_half_width = [
        (front, hw * (0.47 + 0.35 * nb)), (front - 0.125, hw * (0.62 + 0.25 * nb)), (_lerp(front, cowl, 0.5), hw * 0.73),
        (cowl, hw * 0.774),
    ]
    if roof_front < cowl - 0.05:
        top_half_width += [(_lerp(cowl, roof_front, 0.25), hw * _lerp(0.774, roof_ratio, 0.3)),
                           (roof_front, hw * roof_ratio), (roof_rear, hw * (roof_ratio - 0.01))]
    if rear == 'notch':
        top_half_width += [(_lerp(roof_rear, deck, 0.4), hw * (roof_ratio + 0.035)), (_lerp(roof_rear, deck, 0.75), hw * 0.774),
                           (deck, hw * 0.839), (back + 0.125, hw * 0.796), (back, hw * (0.602 + 0.3 * tb))]
    else:
        if roof_rear > back + 0.1:
            top_half_width.append((back + 0.06, hw * (roof_ratio + 0.02)))
        top_half_width.append((back, hw * (roof_ratio - 0.04 + 0.1 * tb)))

    belt_front = hood if belt_front is None else belt_front
    belt_rear = deck_height if belt_rear is None else belt_rear
    belt = [(cowl, belt_front), (roof_front, belt_front + 0.02), (roof_rear, _lerp(belt_front, belt_rear, 0.8)), (deck, belt_rear)]

    ns = sill + 0.09 if nose_sill is None else nose_sill
    ts = sill + 0.13 if tail_sill is None else tail_sill
    sill_table = [(front, ns), (front - 0.225, sill + 0.02), (front - 0.525, sill), (back + 0.725, sill),
                  (back + 0.325, sill + 0.04), (back, ts)]

    crown_table = [(front, 0.0), (front - 0.225, hood_crown * 0.8), (cowl, hood_crown)]
    if roof_front < cowl - 0.05:
        crown_table += [(roof_front, crown), (roof_rear, crown)]
    crown_table += [(deck, hood_crown + 0.005), (back, 0.0)]

    # Doors: the front door's leading edge just behind the cowl; two doors
    # split at the B-pillar over the roof's front third.
    if doors == 2:
        b_pillar = _lerp(roof_front, roof_rear, 0.18)
        door_edges = [cowl + 0.04, b_pillar, _lerp(b_pillar, deck, 0.62)]
    elif doors == 1:
        b_pillar = None
        door_edges = [cowl + 0.04, _lerp(roof_front, roof_rear, 0.6)]
    else:
        b_pillar = None
        door_edges = []
    side_front = _lerp(cowl, roof_front, 0.3)
    side_rear = _lerp(roof_rear, deck, 0.45) if rear == 'notch' else _lerp(roof_rear, deck, 0.3)

    d = {
        'style': style,
        'length': length, 'width': width, 'height': roof + crown, 'wheelbase': wheelbase,
        'frontOverhang': front_overhang, 'wheelRadius': wheel_radius, 'track': track,
        'axles': [{'z': fa, 'radius': wheel_radius}, {'z': ra, 'radius': wheel_radius}],
        'archGap': arch_gap, 'flare': flare, 'noseRound': nose_round, 'tailRound': tail_round,
        'noseRake': nose_rake, 'shoulderRoll': shoulder_roll, 'spacing': 0.38,
        'cowl': cowl, 'roofFront': roof_front, 'roofRear': roof_rear, 'deck': deck,
        'sideWindowFront': side_front, 'sideWindowRear': side_rear,
        'doorEdges': door_edges, 'bPillar': b_pillar,
        'hood': [cowl + 0.05, hood_end if hood_end is not None else front - 0.105] if hood_end != 0 else None,
        'trunk': trunk,
        'bumperDepth': [0.45, 0.4], 'headWrap': 0.26, 'tailWrap': 0.18,
        'top': top, 'crown': crown_table, 'belt': belt, 'sill': sill_table,
        'halfWidth': half_width, 'topHalfWidth': top_half_width,
        'anchors': {
            'spoiler': [0, deck_height, back + 0.09], 'roof': [0, roof + crown, _lerp(roof_front, roof_rear, 0.5)],
            'exhaust': [hw * 0.5, ts * 0.85, back + 0.005], 'plateFront': [0, ns + 0.12, front],
            'plateRear': [0, _lerp(ts, tail, 0.45), back], 'mirrorL': [hw, belt_front + 0.035, cowl - 0.14],
            'mirrorR': [-hw, belt_front + 0.035, cowl - 0.14],
        },
    }
    if front_design or rear_design:
        d['fascia'] = fascia(front_design, rear_design, nose=nose, nose_sill=ns, hw=hw, tail=tail, tail_sill=ts,
                             tailgate=bool(trunk and trunk['kind'] == 'tailgate'))
        # The fascia draws the lamps; the skin no longer paints them.
        d['headWrap'] = 0.0
        d['tailWrap'] = 0.0
    if extra:
        d.update(extra)
    return d


def _shape(x, y, w, h, channel, **k):
    s = {'x': round(x, 4), 'y': round(y, 4), 'w': round(w, 4), 'h': round(h, 4), 'channel': channel}
    s.update({key: (round(v, 4) if isinstance(v, float) else v) for key, v in k.items()})
    return s


def fascia(front, rear, *, nose, nose_sill, hw, tail, tail_sill, tailgate=False):
    """A style's lamps, grille and intakes (src/generator/fascia.ts lays them on
    the skin). `front` and `rear` name a design; positions follow the face:
    `nose` and `tail` are the top of the front and rear faces, the sills their
    bottom, `hw` the half width."""
    H = nose - nose_sill
    lamp = dict(channel='lightHead', mirror=True, bezel=0.012)
    f = []
    if front == 'slim':
        f += [_shape(hw * 0.66, nose - 0.065, hw * 0.5, 0.068, round=6, tilt=7, taper=0.82, **lamp),
              _shape(0, nose_sill + H * 0.48, hw * 0.92, H * 0.3, 'trim', round=5, taper=1.1, slats=3),
              _shape(0, nose_sill + 0.07, hw * 1.35, 0.075, 'trim', round=10)]
    elif front == 'sport':
        f += [_shape(hw * 0.64, nose - 0.05, hw * 0.48, 0.05, round=7, tilt=10, taper=0.75, **lamp),
              _shape(0, nose - 0.13, hw * 0.55, 0.045, 'trim', round=8),
              _shape(0, nose_sill + 0.1, hw * 1.05, H * 0.32, 'trim', round=6, taper=1.15, slats=2),
              _shape(hw * 0.74, nose_sill + 0.1, hw * 0.3, H * 0.3, 'trim', round=6, tilt=-8, mirror=True)]
    elif front == 'wedge':
        f += [_shape(hw * 0.6, nose - 0.032, hw * 0.52, 0.036, round=8, tilt=12, taper=0.7, **lamp),
              _shape(hw * 0.64, nose_sill + 0.12, hw * 0.55, H * 0.42, 'trim', round=6, tilt=-6, taper=0.85, mirror=True),
              _shape(0, nose_sill + 0.06, hw * 0.7, 0.05, 'trim', round=10)]
    elif front == 'block':
        f += [_shape(hw * 0.68, nose - 0.085, hw * 0.42, 0.11, round=10, **lamp),
              _shape(0, nose - 0.16, hw * 0.92, H * 0.42, 'trim', round=10, slats=4),
              _shape(hw * 0.72, nose_sill + 0.08, 0.11, 0.06, round=3, channel='lightHead', mirror=True),
              _shape(0, nose_sill + 0.06, hw * 1.0, 0.06, 'trim', round=10)]
    elif front == 'retro':
        f += [_shape(0, nose - 0.13, hw * 1.78, 0.18, 'trim', round=12, bezel=0.012),
              _shape(hw * 0.76, nose - 0.13, 0.15, 0.15, round=2, **lamp),
              _shape(hw * 0.52, nose - 0.13, 0.13, 0.13, round=2, **lamp)]
    elif front == 'round':
        f += [_shape(hw * 0.62, nose - 0.1, 0.17, 0.15, round=2, **lamp),
              _shape(0, nose_sill + H * 0.5, hw * 0.6, 0.05, 'trim', round=6),
              _shape(0, nose_sill + 0.06, hw * 0.9, 0.05, 'trim', round=10)]
    elif front == 'van':
        f += [_shape(hw * 0.7, nose - 0.075, hw * 0.4, 0.14, round=3, tilt=8, taper=0.7, **lamp),
              _shape(0, nose - 0.12, hw * 0.85, 0.1, 'trim', round=8, slats=2),
              _shape(0, nose_sill + 0.08, hw * 1.2, 0.08, 'trim', round=10)]
    elif front == 'cabover':
        f += [_shape(hw * 0.74, nose_sill + 0.16, 0.3, 0.15, round=10, **lamp),
              _shape(0, nose_sill + 0.5, hw * 1.15, 0.42, 'trim', round=10, slats=5)]
    tl = dict(channel='lightTail', mirror=True, part='trunk' if tailgate else 'body')
    r = []
    T = tail - tail_sill
    if rear == 'bar':
        r += [_shape(0, tail - 0.06, hw * 1.72, 0.045, 'lightTail', round=10, part=tl['part']),
              _shape(hw * 0.8, tail - 0.075, hw * 0.3, 0.09, round=6, **tl),
              _shape(0, tail_sill + 0.05, hw * 0.95, 0.06, 'trim', round=10)]
    elif rear == 'split':
        r += [_shape(hw * 0.78, tail - 0.13, hw * 0.32, 0.13, round=6, tilt=-4, **tl),
              _shape(0, tail - 0.1, hw * 1.0, 0.03, 'lightTail', round=10, part=tl['part']),
              _shape(0, tail_sill + 0.05, hw * 0.9, 0.05, 'trim', round=10)]
    elif rear == 'vertical':
        r += [_shape(hw * 0.84, tail - min(0.32, T * 0.32), 0.15, min(0.45, T * 0.42), round=8, **tl)]
    elif rear == 'quad':
        r += [_shape(hw * 0.74, tail - 0.1, 0.14, 0.13, round=2, **tl),
              _shape(hw * 0.5, tail - 0.1, 0.12, 0.11, round=2, **tl),
              _shape(0, tail_sill + 0.05, hw * 0.8, 0.06, 'trim', round=10)]
    elif rear == 'wedge':
        r += [_shape(0, tail - 0.045, hw * 1.82, 0.03, 'lightTail', round=12, part=tl['part']),
              _shape(0, tail_sill + 0.07, hw * 1.3, 0.13, 'trim', round=6, taper=0.85)]
    elif rear == 'muscle':
        r += [_shape(0, tail - 0.1, hw * 1.7, 0.11, 'lightTail', round=10, bezel=0.015, part=tl['part'])]
    elif rear == 'buggy':
        r += [_shape(hw * 0.6, tail - 0.12, 0.08, 0.08, round=2, **tl)]
    return {'front': f, 'rear': r}
