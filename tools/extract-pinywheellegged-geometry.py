#!/usr/bin/env python3
"""Extract a simplified sagittal-plane (side view) model of the wheelleg_v3 robot.

Reads the URDF (wheelleg_v3_loop_closed.urdf) and the STL meshes of the PinyWheellegged
project (read-only), solves the planar closed kinematic chain of one leg for a sweep of
leg lengths, and writes a small JSON with the results. Only the Python standard library is used.

Usage: extract-pinywheellegged-geometry.py <assets/urdf/wheelleg_v3 dir> <out.json>
Coordinates in the output are metres in the robot's sagittal plane, SVG-style:
x forward, y DOWN (y = -z), origin at the hip axis.
"""
import json, math, struct, sys
import xml.etree.ElementTree as ET

root_dir, out_path = sys.argv[1], sys.argv[2]
tree = ET.parse(root_dir + '/urdf/wheelleg_v3_loop_closed.urdf').getroot()

def xyz(e):
    return [float(v) for v in e.get('xyz').split()]

J = {j.get('name'): j for j in tree.findall('joint')}
LOOP = {l.get('name'): l for l in tree.findall('loop_joint')}

def off(name):
    o = xyz(J[name].find('origin'))
    return (o[0], o[1])          # planar (x, v), v = -z of the base frame

def anchor(loop, side):
    return tuple(xyz(LOOP[loop].find(side))[:2])

p = 'left_'
F2 = off(p + 'front2_joint'); F3 = off(p + 'front3_joint'); F4 = off(p + 'front4_joint')
R2 = off(p + 'rear2_joint'); WH = off(p + 'wheel_joint')
S1 = off(p + 'spring1_joint')
A3_f = anchor(p + 'f3r1_joint', 'link1'); A3_r = anchor(p + 'f3r1_joint', 'link2')
A4_f = anchor(p + 'f4r2_joint', 'link1'); A4_r = anchor(p + 'f4r2_joint', 'link2')
S2_r = anchor(p + 's2r2_joint', 'link2')

def rot(t, v):
    c, s = math.cos(t), math.sin(t)
    return (c * v[0] - s * v[1], s * v[0] + c * v[1])

def add(a, b):
    return (a[0] + b[0], a[1] + b[1])

def fk(q1, qr1, q2, q3, q4, qr2):
    P = {}
    P['hip'] = (0.0, 0.0)
    t1 = q1
    P['f2'] = rot(t1, F2)
    t2 = t1 + q2
    P['f3'] = add(P['f2'], rot(t2, F3))
    t3 = t2 + q3
    P['f4'] = add(P['f3'], rot(t3, F4))
    P['a3f'] = add(P['f3'], rot(t3, A3_f))
    t4 = t3 + q4
    P['a4f'] = add(P['f4'], rot(t4, A4_f))
    tr1 = qr1
    P['r2'] = rot(tr1, R2)
    P['a3r'] = rot(tr1, A3_r)
    P['s1'] = rot(tr1, S1)
    tr2 = tr1 + qr2
    P['wheel'] = add(P['r2'], rot(tr2, WH))
    P['a4r'] = add(P['r2'], rot(tr2, A4_r))
    P['s2'] = add(P['r2'], rot(tr2, S2_r))
    return P

def resid(q1, qr1, x):
    P = fk(q1, qr1, *x)
    return [P['a3f'][0] - P['a3r'][0], P['a3f'][1] - P['a3r'][1],
            P['a4f'][0] - P['a4r'][0], P['a4f'][1] - P['a4r'][1]]

def solve(q1, qr1, x0):
    x = list(x0)
    for _ in range(60):
        r = resid(q1, qr1, x)
        if max(abs(v) for v in r) < 1e-12:
            break
        h = 1e-7
        Jm = []
        for k in range(4):
            xp = list(x); xp[k] += h
            rp = resid(q1, qr1, xp)
            Jm.append([(rp[i] - r[i]) / h for i in range(4)])
        # solve Jm^T dx = -r (Gauss elimination), Jm[k][i] = d r_i / d x_k
        A = [[Jm[k][i] for k in range(4)] + [-r[i]] for i in range(4)]
        for c in range(4):
            piv = max(range(c, 4), key=lambda i: abs(A[i][c]))
            A[c], A[piv] = A[piv], A[c]
            for i in range(4):
                if i != c:
                    f = A[i][c] / A[c][c]
                    A[i] = [A[i][k] - f * A[c][k] for k in range(5)]
        dx = [A[i][4] / A[i][i] for i in range(4)]
        x = [x[i] + dx[i] for i in range(4)]
    return x, max(abs(v) for v in resid(q1, qr1, x))

# closure check at q = 0
r0 = resid(0, 0, [0, 0, 0, 0])
print('closure residual at q=0 (m):', [round(v, 5) for v in r0])

def pose(d):
    """leg pose for q_front1 - q_rear1 = d, rotated so the wheel hangs below the hip."""
    x = [0, 0, 0, 0]
    steps = 40
    for s in range(1, steps + 1):
        t = s / steps
        x, err = solve(t * d / 2, -t * d / 2, x)
    assert err < 1e-9, err
    P = fk(d / 2, -d / 2, *x)
    w = P['wheel']
    ang = math.atan2(w[0], w[1])          # rotate so wheel x = 0, y > 0
    out = {k: rot(-ang, v) for k, v in P.items()}
    L = math.hypot(*out['wheel'])
    return out, L

# sweep (training limits give front1-rear1 in [-0.115, 1.175] rad)
ds = [-0.115 + i * (1.175 + 0.115) / 14 for i in range(15)]
poses = []
for d in ds:
    P, L = pose(d)
    poses.append({'d': round(d, 4), 'L': round(L, 4),
                  'pts': {k: [round(v[0], 5), round(v[1], 5)] for k, v in P.items()}})
    print('d=%.3f  L0=%.4f' % (d, L))

# ---------------- mesh silhouettes (x-monotone, per-row extents) ----------------
def stl_triangles(path):
    data = open(path, 'rb').read()
    n = struct.unpack('<I', data[80:84])[0]
    for rec in struct.iter_unpack('<12fH', data[84:84 + 50 * n]):
        yield rec[3:12]

def silhouette(path, row=0.002, off=(0.0, 0.0, 0.0)):
    """projection onto the sagittal plane: per z-row [xmin, xmax] of all triangles."""
    rows = {}
    def upd(r, x0, x1):
        e = rows.get(r)
        if e is None:
            rows[r] = [x0, x1]
        else:
            if x0 < e[0]: e[0] = x0
            if x1 > e[1]: e[1] = x1
    for t in stl_triangles(path):
        xs = (t[0] + off[0], t[3] + off[0], t[6] + off[0])
        zs = (t[2] + off[2], t[5] + off[2], t[8] + off[2])
        r0, r1 = int(math.floor(min(zs) / row)), int(math.floor(max(zs) / row))
        if r0 == r1:
            upd(r0, min(xs), max(xs))
        else:
            for r in range(r0, r1 + 1):
                zc = (r + 0.5) * row
                hits = []
                for a, b in ((0, 1), (1, 2), (2, 0)):
                    za, zb = zs[a], zs[b]
                    if (za - zc) * (zb - zc) < 0:
                        hits.append(xs[a] + (xs[b] - xs[a]) * (zc - za) / (zb - za))
                if hits:
                    upd(r, min(hits), max(hits))
    return rows, row

def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    n = math.hypot(dx, dy) or 1e-12
    best, idx = 0, 0
    for i in range(1, len(pts) - 1):
        d = abs(dy * (pts[i][0] - x1) - dx * (pts[i][1] - y1)) / n
        if d > best:
            best, idx = d, i
    if best > eps:
        return rdp(pts[:idx + 1], eps)[:-1] + rdp(pts[idx:], eps)
    return [pts[0], pts[-1]]

def outline(path, off=(0, 0, 0), eps=0.0025, min_rows=0):
    rows, row = silhouette(path, off=off)
    rs = sorted(rows)
    left = [((rows[r][0]), -(r + 0.5) * row) for r in rs]
    right = [((rows[r][1]), -(r + 0.5) * row) for r in rs]
    top_first = list(reversed(left))                  # go down the right side, up the left side
    poly = rdp(right[::-1], eps) + rdp(left, eps)
    return [[round(x, 4), round(y, 4)] for x, y in poly]

mesh_dir = root_dir + '/meshes/'
body = outline(mesh_dir + 'base_link.STL')
yaw_off = (0.0, 0.0, 0.066489)
pitch_off = (0.0, 0.0, 0.066489 + 0.10701)
gimbal = outline(mesh_dir + 'gimbal_yaw_link.STL', off=yaw_off)
gimbal_p = outline(mesh_dir + 'gimbal_pitch_link.STL', off=pitch_off)
wheel_r = 0.0587

masses = {}
for l in tree.findall('link'):
    i = l.find('inertial')
    if i is not None:
        masses[l.get('name')] = float(i.find('mass').get('value'))

# hip origin check: front1 / rear1 joints sit at x = 0, z = 0 of base_link
hips = {k: xyz(J[k].find('origin')) for k in ('left_front1_joint', 'left_rear1_joint')}

doc = {
    'source': 'wheelleg_v3_loop_closed.urdf + STL meshes (PinyWheellegged/main/assets/urdf/wheelleg_v3)',
    'closureAtZero': [round(v, 5) for v in r0],
    'hips': hips,
    'wheelRadius': wheel_r,
    'masses': masses,
    'poses': poses,
    'body': body,
    'gimbal': gimbal,
    'gimbalPitch': gimbal_p,
    'urdfOffsets': {'F2': F2, 'F3': F3, 'F4': F4, 'R2': R2, 'WH': WH, 'S1': S1,
                    'A3f': A3_f, 'A3r': A3_r, 'A4f': A4_f, 'A4r': A4_r, 'S2r': S2_r},
}
json.dump(doc, open(out_path, 'w'), separators=(',', ':'))
print('body pts', len(body), 'gimbal pts', len(gimbal), len(gimbal_p))
xs = [p[0] for p in body]; ys = [p[1] for p in body]
print('body extent x', min(xs), max(xs), 'y', min(ys), max(ys))
