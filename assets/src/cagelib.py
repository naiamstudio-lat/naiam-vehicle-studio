"""
Shared tooling for the body cages: build a tagged control cage from authored
profile tables, preview it in Blender, export it as JSON for the runtime.

Run through an archetype script, never directly:

    blender -b --factory-startup --python assets/src/sedan.py -- --out src/generator/cages/sedan.json [--render DIR]

Coordinates are the generator's: metres, +Y up, +Z forward, the body centred
on the origin in Z with the ground at Y = 0. +X is the vehicle's left.
"""
import json
import math
import os
import sys

# ----------------------------------------------------------------- curves


def pchip(points):
    """Monotone cubic through (t, y) points: no overshoot between them."""
    pts = sorted(points)
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    n = len(xs)
    if n == 1:
        return lambda t: ys[0]
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [0.0] * n
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] <= 0:
            m[i] = 0.0
        else:
            w1 = 2 * (xs[i + 1] - xs[i]) + (xs[i] - xs[i - 1])
            w2 = (xs[i + 1] - xs[i]) + 2 * (xs[i] - xs[i - 1])
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])

    def f(t):
        if t <= xs[0]:
            return ys[0]
        if t >= xs[-1]:
            return ys[-1]
        lo, hi = 0, n - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if xs[mid] <= t:
                lo = mid
            else:
                hi = mid
        h = xs[hi] - xs[lo]
        u = (t - xs[lo]) / h
        h00 = 2 * u ** 3 - 3 * u ** 2 + 1
        h10 = u ** 3 - 2 * u ** 2 + u
        h01 = -2 * u ** 3 + 3 * u ** 2
        h11 = u ** 3 - u ** 2
        return h00 * ys[lo] + h10 * h * m[lo] + h01 * ys[hi] + h11 * h * m[hi]
    return f


def smoothstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

# ------------------------------------------------------------------- cage

# Ring points per half section, bottom centre (0) to top centre (11):
# under-pan centre, under-pan edge, sill underside / wheel-well ceiling, sill,
# lower flank, character line, lamp line, shoulder, glass middle, roof rail,
# roof (or bonnet) middle, centre line.
HALF = 12
RING = 2 * HALF - 2
CREASES = {3: 3, 5: 1, 7: 2, 9: 1.5}


class Design:
    """An archetype's authored profile: everything the cage is built from."""

    def __init__(self, d):
        self.d = d
        self.front = d['length'] / 2
        self.rear = -d['length'] / 2
        self.top = pchip(d['top'])
        self.belt_in = pchip(d['belt'])
        self.sill_base = pchip(d['sill'])
        self.hw = pchip(d['halfWidth'])
        self.thw = pchip(d['topHalfWidth'])
        self.crown = pchip(d['crown'])
        self.cowl = d['cowl']
        self.deck = d['deck']
        self.roof_front = d['roofFront']
        self.roof_rear = d['roofRear']

    def in_cabin(self, z):
        return self.deck < z < self.cowl

    def cabin(self, z):
        # 0 on bonnet and boot, 1 under the roof; a short ramp at each end.
        # An open body (a buggy) has no roof or glass anywhere.
        if self.d.get('open'):
            return 0.0
        return smoothstep(self.deck - 0.02, self.deck + 0.08, z) * (1 - smoothstep(self.cowl - 0.08, self.cowl + 0.02, z))

    def belt(self, z):
        c = self.cabin(z)
        return c * self.belt_in(z) + (1 - c) * self.top(z)

    def arch_y(self, z):
        """Sill height with the wheel arches cut out of it."""
        y = self.sill_base(z)
        for ax in self.d['axles']:
            r = ax['radius'] + self.d['archGap']
            dz = abs(z - ax['z'])
            if dz <= r:
                y = max(y, ax['radius'] + math.sqrt(r * r - dz * dz))
        return y

    def flare(self, z):
        f = 0.0
        for ax in self.d['axles']:
            r = (ax['radius'] + self.d['archGap']) * 1.4
            dz = abs(z - ax['z']) / r
            if dz < 1:
                f = max(f, math.cos(dz * math.pi / 2) ** 2)
        return f * self.d['flare']

    def tub(self, z):
        """1 inside an open tub (a pickup bed, a buggy's cockpit), 0 outside,
        with walls a few centimetres thick at each end."""
        t = self.d.get('tub')
        if not t:
            return 0.0
        return smoothstep(t['rear'] - 0.02, t['rear'] + 0.03, z) * (1 - smoothstep(t['front'] - 0.03, t['front'] + 0.02, z))

    def surface(self, z, x):
        """Height of the top surface at lateral offset x."""
        w = max(1e-6, self.thw(z))
        xx = min(abs(x), w)
        return self.top(z) + self.crown(z) * (1 - (xx / w) ** 2)

    def half_ring(self, z):
        hw = self.hw(z) + self.flare(z)
        thw = min(self.thw(z), hw * 0.97)
        sb = self.sill_base(z)
        sl = self.arch_y(z)
        bt = self.belt(z)
        tp = max(self.top(z), bt)
        cab = self.cabin(z)
        in_arch = sl > sb + 0.015
        floor = sb - 0.05
        low = max(sl + 0.05, sb + (bt - sb) * 0.3)
        char = max(low + 0.04, sb + (bt - sb) * 0.7)
        lamp = max(char + 0.02, bt - 0.06)
        # The shoulder steps in from the widest line so the flank reads as two
        # planes, not one slab.
        sx = hw * 0.965
        k8x = sx + (thw - sx) * 0.45
        k8y = cab * (bt + (tp - bt) * 0.45) + (1 - cab) * self.surface(z, k8x)
        # Off the cabin the fender top rolls over into the flank, so the
        # shoulder sits below the bonnet line instead of on a flat edge.
        roll = self.d.get('shoulderRoll', 0.0) * (1 - cab)
        return [
            (0.0, floor),
            (hw * 0.55, floor),
            (hw * 0.62, sl) if in_arch else (hw * 0.88, sb - 0.02),
            (hw * 0.9, sl),
            (hw * 0.955, min(low, char - 0.02)),
            (hw, min(char, lamp - 0.02 - roll)),
            (hw * 0.995, min(lamp, bt - 0.012) - roll),
            (sx, bt - roll),
            (k8x, max(k8y - roll * 0.3, bt - roll + 0.005)),
        ] + self.top_points(z, hw, thw, tp, bt)

    def top_points(self, z, hw, thw, tp, bt):
        """The roof or bonnet middle and centre line; inside a tub they drop to
        its floor behind a rail `inset` wide."""
        w = self.tub(z)
        edge = (thw, max(tp, bt + 0.01))
        mid = (thw * 0.5, self.surface(z, thw * 0.5))
        centre = (0.0, self.surface(z, 0.0))
        if w <= 0:
            return [edge, mid, centre]
        t = self.d['tub']
        rail = hw - t['inset']
        lerp = lambda a, b: a + (b - a) * w
        return [
            (lerp(edge[0], rail), edge[1]),
            (lerp(mid[0], rail - 0.02), lerp(mid[1], t['floor'])),
            (0.0, lerp(centre[1], t['floor'])),
        ]

    def rake(self, z, y):
        """Z with the nose leaned back by height: `noseRake` metres at the
        bonnet's leading edge, fading out over the nose rounding."""
        r = self.d.get('noseRake', 0.0)
        span = self.d['noseRound']
        if r <= 0 or z <= self.front - span:
            return z
        w = ((z - (self.front - span)) / span) ** 2
        y0 = self.sill_base(self.front)
        h = min(1.0, max(0.0, (y - y0) / (self.top(self.front) - y0)))
        return z - r * w * h

    def stations(self):
        d = self.d
        must = list(d.get('stations', []))
        for ax in d['axles']:
            r = ax['radius'] + d['archGap']
            for f in (-1.06, -0.86, -0.5, 0.0, 0.5, 0.86, 1.06):
                must.append(ax['z'] + f * r)
        for k in ('cowl', 'deck', 'roofFront', 'roofRear', 'sideWindowRear', 'sideWindowFront'):
            must.append(d[k])
        must += d['doorEdges']
        if d.get('hood'):
            must += list(d['hood'])
        if d.get('trunk'):
            must += [d['trunk']['front'], d['trunk']['rear']]
        if d.get('tub'):
            for e in (d['tub']['front'], d['tub']['rear']):
                must += [e - 0.035, e, e + 0.035]
        if d.get('bPillar') is not None:
            must += [d['bPillar'] - 0.05, d['bPillar'] + 0.05]
        must += [self.front - 0.18, self.rear + 0.15]
        for f in (0.04, 0.16, 0.38, 0.65):
            must.append(self.front - f * d['noseRound'])
            must.append(self.rear + f * d['tailRound'])
        pts = sorted(set(round(z, 4) for z in must if self.rear + 0.005 < z < self.front - 0.005))
        pts = [self.rear] + pts + [self.front]
        merged = []
        for z in pts:
            if merged and z - merged[-1] < d.get('merge', 0.025) and z not in (self.front,):
                continue
            merged.append(z)
        if merged[-1] != self.front:
            merged[-1] = self.front
        out = []
        for i, z in enumerate(merged):
            out.append(z)
            if i + 1 < len(merged):
                nxt = merged[i + 1]
                n = int((nxt - z) / d.get('spacing', 0.3))
                for j in range(1, n + 1):
                    out.append(z + (nxt - z) * j / (n + 1))
        return out


def door_of(d, z):
    e = d['doorEdges']
    if len(e) >= 2 and e[1] < z < e[0]:
        return 'F'
    if len(e) >= 3 and e[2] < z < e[1]:
        return 'R'
    return None


def tag_side(des, z, seg, side, z0, z1):
    d = des.d
    door = door_of(d, z)
    door_part = ('door%s%s' % (door, 'L' if side > 0 else 'R')) if door else None
    cab = min(des.cabin(z0), des.cabin(z1))
    near_front = z > des.front - d['bumperDepth'][0]
    near_rear = z < des.rear + d['bumperDepth'][1]
    hood = d.get('hood')
    in_hood = hood is not None and hood[0] < z < hood[1]
    tr = d.get('trunk')
    in_lid = tr is not None and tr['kind'] == 'lid' and tr['rear'] < z < tr['front']
    in_gate = tr is not None and tr['kind'] == 'tailgate' and z < tr['front']
    if seg <= 2:
        return 'body|underbody'
    if seg <= 6:
        part = door_part or 'body'
        if (near_front or near_rear) and seg == 3:
            return 'body|bumper'
        if seg == 6 and z > des.front - d['headWrap']:
            return 'body|lightHead'
        if seg == 6 and z < des.rear + d['tailWrap']:
            return ('trunk' if in_lid else 'body') + '|lightTail'
        return part + '|paint'
    if seg <= 8:
        if cab > 0.5:
            on_pillar = d.get('bPillar') is not None and abs(z - d['bPillar']) < 0.05
            in_window = d['sideWindowRear'] < z < d['sideWindowFront'] and not on_pillar
            part = door_part or 'body'
            return (part + '|glass') if in_window else 'body|roof'
        if seg == 8 and in_hood:
            return 'hood|paint'
        if seg == 8 and in_lid:
            return 'trunk|paint'
        return 'body|paint'
    tub = d.get('tub')
    if tub and seg >= 9 and tub['rear'] + 0.01 < z < tub['front'] - 0.01:
        return 'body|trim'
    if in_hood:
        return 'hood|paint'
    if in_lid:
        return 'trunk|paint'
    windshield = d['roofFront'] < z < d['cowl'] and cab > 0.3
    rear_window = d['deck'] < z < d['roofRear'] and cab > 0.3
    if in_gate:
        return 'trunk|glass' if rear_window else 'trunk|roof'
    if windshield or rear_window:
        return 'body|glass'
    return 'body|roof' if cab > 0.5 else 'body|paint'


def tag_end(des, row, column, direction):
    d = des.d
    if row <= 1:
        return 'body|underbody'
    if d.get('fascia'):
        # Lamps, grille and intakes are the fascia's; the end cap is plain
        # bumper below and paint above, split where the panels open.
        tr = d.get('trunk')
        if row <= 4:
            return 'body|bumper'
        if direction > 0:
            return 'hood|paint' if d.get('hood') and row >= 8 else 'body|paint'
        if tr is not None and ((tr['kind'] == 'tailgate' and row >= 5) or row >= 7):
            return 'trunk|paint'
        return 'body|paint'
    if row == 2:
        return 'body|trim'
    tr = d.get('trunk')
    if direction > 0:
        if row == 3:
            # A full-width lower intake under the grille.
            return 'body|trim'
        if row == 4:
            return 'body|trim' if column == 'mid' else 'body|bumper'
        if row == 5:
            return 'body|paint'
        if row == 6:
            return 'body|lightHead' if column == 'outer' else 'body|trim'
        return 'hood|paint' if d.get('hood') and row >= 8 else 'body|paint'
    lid = tr is not None
    gate = tr is not None and tr['kind'] == 'tailgate'
    if row == 3:
        return 'body|trim' if column == 'mid' else 'body|bumper'
    if row == 4:
        return 'body|bumper'
    if row == 6:
        return ('trunk' if lid else 'body') + '|lightTail'
    if (lid and row >= 7) or (gate and row == 5):
        return 'trunk|paint'
    return 'body|paint'


def build_cage(des):
    """Vertices, faces (quads and the odd triangle), tags and creases."""
    zs = des.stations()
    pos = []
    ring_start = []
    for z in zs:
        ring_start.append(len(pos))
        half = des.half_ring(z)
        for (x, y) in half:
            pos.append((x, y, des.rake(z, y)))
        for k in range(HALF - 2, 0, -1):
            x, y = half[k]
            pos.append((-x, y, des.rake(z, y)))

    def ring_index(k, left):
        return 2 * HALF - 2 - k if (left and 0 < k < HALF - 1) else k

    def v(i, r):
        return ring_start[i] + (r % RING)

    faces, tags, creases = [], [], {}
    for i in range(len(zs) - 1):
        mid = (zs[i] + zs[i + 1]) / 2
        for r in range(RING):
            faces.append([v(i, r), v(i, r + 1), v(i + 1, r + 1), v(i + 1, r)])
            left = r >= HALF - 1
            seg = RING - 1 - r if left else r
            tags.append(tag_side(des, mid, seg, -1 if left else 1, zs[i], zs[i + 1]))

    def crease(a, b, s):
        key = (min(a, b), max(a, b))
        creases[key] = max(creases.get(key, 0), s)

    for i in range(len(zs) - 1):
        for k, s in CREASES.items():
            for left in (False, True):
                r = ring_index(k, left)
                crease(v(i, r), v(i + 1, r), s)
        mid = (zs[i] + zs[i + 1]) / 2
        hood = des.d.get('hood')
        if hood and hood[0] < mid < hood[1]:
            for left in (False, True):
                r = ring_index(10, left)
                crease(v(i, r), v(i + 1, r), 1)
    for f, face in enumerate(faces):
        if tags[f].endswith('|glass'):
            for k in range(4):
                crease(face[k], face[(k + 1) % 4], 1)

    # End caps: four columns per row, middle points pushed out to round the end.
    for i, direction in ((len(zs) - 1, 1), (0, -1)):
        base = ring_start[i]
        z = zs[i]
        rnd = des.d['noseRound'] if direction > 0 else des.d['tailRound']
        bulge = direction * min(0.12, rnd * 0.35 + 0.015)
        mid_r, mid_l = [], []
        for k in range(HALF):
            if k in (0, HALF - 1):
                mid_r.append(base + k)
                mid_l.append(base + k)
                continue
            x, y, zk = pos[base + k]
            mid_r.append(len(pos))
            pos.append((x * 0.6, y, zk + bulge * 0.6))
            mid_l.append(len(pos))
            pos.append((-x * 0.6, y, zk + bulge * 0.6))
        for k in range(HALF - 1):
            r0, r1 = base + ring_index(k, False), base + ring_index(k + 1, False)
            l0, l1 = base + ring_index(k, True), base + ring_index(k + 1, True)
            cells = [
                ([r0, r1, mid_r[k + 1], mid_r[k]], 'outer'),
                ([mid_r[k], mid_r[k + 1], mid_l[k + 1], mid_l[k]], 'mid'),
                ([mid_l[k], mid_l[k + 1], l1, l0], 'outer'),
            ]
            for quad, column in cells:
                uniq = []
                for q in quad:
                    if q not in uniq:
                        uniq.append(q)
                if len(uniq) < 3:
                    continue
                faces.append(uniq if direction > 0 else list(reversed(uniq)))
                tags.append(tag_end(des, k, column, direction))

    # Outward winding: positive signed volume.
    vol = 0.0
    for face in faces:
        a = pos[face[0]]
        for k in range(1, len(face) - 1):
            b, c = pos[face[k]], pos[face[k + 1]]
            vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]))
    if vol < 0:
        faces = [list(reversed(f)) for f in faces]
    return pos, faces, tags, creases, zs


def frame_tables(des, zs):
    """Profile samples the runtime uses for interior, bays, details and the rig."""
    rows = []
    for z in zs:
        rows.append([round(z, 4), round(des.top(z), 4), round(des.belt(z), 4), round(des.arch_y(z), 4),
                     round(des.sill_base(z), 4), round(des.hw(z) + des.flare(z), 4), round(min(des.thw(z), des.hw(z) * 0.97), 4),
                     round(des.crown(z), 4), round(des.cabin(z), 4)])
    return {'columns': ['z', 'top', 'belt', 'sill', 'sillBase', 'halfWidth', 'topHalfWidth', 'crown', 'cabin'], 'rows': rows}


def export(des, path):
    pos, faces, tags, creases, zs = build_cage(des)
    names = sorted(set(tags))
    d = des.d
    data = {
        'format': 'vehicle-generator/cage@1',
        'style': d['style'],
        'base': {k: d[k] for k in ('length', 'width', 'height', 'wheelbase', 'frontOverhang', 'wheelRadius')},
        'positions': [round(c, 5) for p in pos for c in p],
        'faces': faces,
        'tagNames': names,
        'faceTags': [names.index(t) for t in tags],
        'creases': [[a, b, s] for (a, b), s in sorted(creases.items())],
        'stations': {k: d[k] for k in ('cowl', 'deck', 'roofFront', 'roofRear', 'sideWindowRear', 'sideWindowFront', 'doorEdges', 'bPillar')},
        'hood': d.get('hood'),
        'trunk': d.get('trunk'),
        'noseRake': d.get('noseRake', 0.0),
        'fascia': d.get('fascia'),
        'axles': d['axles'],
        'archGap': d['archGap'],
        'anchors': d.get('anchors', {}),
        'frame': frame_tables(des, zs),
    }
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(data, fh, separators=(',', ':'))
        fh.write('\n')
    print('cage: %s  %d verts  %d faces  %d creases' % (path, len(pos), len(faces), len(creases)))
    return pos, faces, tags, creases

# ------------------------------------------------------------------ blender


COLOURS = {
    'paint': (0.42, 0.03, 0.05, 1), 'roof': (0.42, 0.03, 0.05, 1), 'bumper': (0.42, 0.03, 0.05, 1),
    'glass': (0.02, 0.025, 0.03, 1), 'trim': (0.03, 0.03, 0.035, 1), 'underbody': (0.02, 0.02, 0.02, 1),
    'lightHead': (0.9, 0.92, 0.95, 1), 'lightTail': (0.7, 0.02, 0.02, 1),
}


def preview(des, pos, faces, tags, creases, out_dir):
    """Six Eevee renders of the subdivided cage, with wheels as plain tyres."""
    import bpy
    import bmesh

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mesh = bpy.data.meshes.new('cage')
    # Blender is Z-up: (x, y, z) here = (x, -z, y) there.
    mesh.from_pydata([(p[0], -p[2], p[1]) for p in pos], [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.edges.ensure_lookup_table()
    layer = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
    for e in bm.edges:
        a, b = e.verts[0].index, e.verts[1].index
        s = creases.get((min(a, b), max(a, b)), 0)
        e[layer] = min(1.0, s / 3.0)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new('cage', mesh)
    scene.collection.objects.link(obj)
    mats = {}
    for name, col in COLOURS.items():
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        bsdf.inputs['Base Color'].default_value = col
        bsdf.inputs['Roughness'].default_value = 0.08 if name in ('glass', 'paint', 'roof', 'bumper') else 0.5
        if name == 'paint' or name == 'roof' or name == 'bumper':
            bsdf.inputs['Coat Weight'].default_value = 1.0
        if name.startswith('light'):
            bsdf.inputs['Emission Color'].default_value = col
            bsdf.inputs['Emission Strength'].default_value = 1.5
        obj.data.materials.append(m)
        mats[name] = len(obj.data.materials) - 1
    for f, poly in enumerate(mesh.polygons):
        poly.material_index = mats.get(tags[f].split('|')[1], 0)
        poly.use_smooth = True
    mod = obj.modifiers.new('subd', 'SUBSURF')
    mod.levels = 2
    mod.render_levels = 3
    # Wheels.
    for ax in des.d['axles']:
        for side in (1, -1):
            bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=ax['radius'], depth=0.235,
                                                location=(side * (des.d['track'] / 2), -ax['z'], ax['radius']), rotation=(0, math.pi / 2, 0))
            t = bpy.context.active_object
            m = bpy.data.materials.new('tyre')
            m.use_nodes = True
            m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.02, 0.02, 0.02, 1)
            t.data.materials.append(m)
            bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=ax['radius'] * 0.72, depth=0.24,
                                                location=(side * (des.d['track'] / 2), -ax['z'], ax['radius']), rotation=(0, math.pi / 2, 0))
            rim = bpy.context.active_object
            m2 = bpy.data.materials.new('rim')
            m2.use_nodes = True
            m2.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.5, 0.52, 0.55, 1)
            m2.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 1.0
            rim.data.materials.append(m2)
    bpy.ops.mesh.primitive_plane_add(size=40)
    floor = bpy.context.active_object
    fm = bpy.data.materials.new('floor')
    fm.use_nodes = True
    fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.6, 0.6, 0.6, 1)
    floor.data.materials.append(fm)
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.75, 0.78, 0.82, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
    scene.world = world
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.5
    sun.rotation_euler = (0.7, 0.2, 0.6)
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 70
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 900
    scene.render.resolution_y = 560
    scene.render.film_transparent = False
    views = {
        'front34': (1, 1.25, 0.32), 'rear34': (-1, -1.15, 0.32), 'side': (1, 0.0, 0.06),
        'front': (0.0, 1, 0.1), 'rear': (0.0, -1, 0.12), 'top': (0.0, 0.001, 1),
    }
    import mathutils
    target = mathutils.Vector((0, 0, 0.7))
    out_dir = os.path.abspath(out_dir)
    os.makedirs(out_dir, exist_ok=True)
    for name, (x, z, y) in views.items():
        direction = mathutils.Vector((x, -z, y)).normalized()
        dist = 15.0
        cam.location = target + direction * dist
        cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(out_dir, '%s-%s.png' % (des.d['style'], name))
        bpy.ops.render.render(write_still=True)
    print('renders in', out_dir)


def main(design):
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    out = argv[argv.index('--out') + 1] if '--out' in argv else 'src/generator/cages/%s.json' % design['style']
    des = Design(design)
    pos, faces, tags, creases = export(des, out)
    if '--render' in argv:
        preview(des, pos, faces, tags, creases, argv[argv.index('--render') + 1])
