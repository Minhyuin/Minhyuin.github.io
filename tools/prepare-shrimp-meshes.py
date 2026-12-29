#!/usr/bin/env python3
"""Prepare the web-sized robot mesh pack for the Shrimp Infantry page.

Reads the robot's URDF + STL export (read-only, about 500 MB), removes lettering and hidden hardware, splits each link
into a few semantic groups (body / motors / rollers ...), decimates them with the same quadric simplification as the
PinyWheellegged pack and writes one compact binary plus the outlines of the static fallback drawing:

    assets/projects/shrimp/robot-meshes.bin     pack format: tools/mesh_pack.py
    <outlines.json>                             side-view silhouettes (scene mm, x forward, y down, ground at 0)

The four wheel STLs are one wheel turned by a multiple of 90 degrees (checked below), so only one is stored and the
other three links reuse it through "inst": [[link, degrees], ...].

Requirements (temporary tooling, NOT needed by the site at run time):
    python3 -m venv venv && venv/bin/pip install numpy scipy meshoptimizer

Usage:
    venv/bin/python -I tools/prepare-shrimp-meshes.py <export dir> assets/projects/shrimp/robot-meshes.bin <outlines.json>
where <export dir> contains urdf/ and meshes/.
"""
import glob, json, math, os, sys
import xml.etree.ElementTree as ET
import numpy as np
from scipy import ndimage
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mesh_pack import Pack, component_boxes, components, decimate, joint_tree, load_stl

ROOT, OUT, OUTLINES = sys.argv[1:4]
CHASSIS, GIMBAL, M_WHEEL, M_YAW, M_LOADER, M_PITCH, M_FRIC = range(1, 8)
ALL = 10 ** 9
joints = joint_tree(ET.parse(glob.glob(ROOT + '/urdf/*.urdf')[0]).getroot())
PACK = Pack()


class Link:
    """one link mesh with the boxes of its connected components"""

    def __init__(self, name):
        self.name = name
        self.V, self.F = load_stl('%s/meshes/%s.STL' % (ROOT, name))
        self.nc, self.cl = components(self.V, self.F)
        self.cnt, self.lo, self.hi = component_boxes(self.V, self.F, self.nc, self.cl)
        self.size = self.hi - self.lo
        self.dims = np.sort(self.size, axis=1)
        self.left = np.ones(self.nc, dtype=bool)
        # lettering, labels and light stickers are separate flat bodies; screws, pins and wires are small in every direction
        self.drop((self.dims[:, 0] < .75) | (self.dims[:, 2] < 6))

    def drop(self, mask):
        self.left &= ~mask

    def inside(self, lo, hi):
        return np.all(self.lo >= np.array(lo) - .5, axis=1) & np.all(self.hi <= np.array(hi) + .5, axis=1)

    def emit(self, mid, part, mat, mask, target, **extra):
        """emit the not yet used components of mask"""
        m = mask & self.left
        assert m.any(), mid
        self.left &= ~m
        PACK.emit(mid, self.name, part, mat, self.V, self.F[m[self.cl]], target, **extra)


def looks(k):
    """material classes of the remaining bodies: carbon plates / slim tubes and shafts"""
    plate = (k.dims[:, 0] <= 3.2) & (k.dims[:, 1] >= 25)
    slim = (k.dims[:, 1] <= 26) & (k.dims[:, 2] >= 30)
    return plate, slim


# ───────────────────────── chassis ─────────────────────────
b = Link('base_link')
b.emit('yaw_motor', M_YAW, 'motor', b.inside([46.5, -33.5, 119], [113.5, 33.5, 165]), 9000)           # GM6020 body, 66.7 mm across
b.emit('loader_motor', M_LOADER, 'motor', b.inside([-38.5, 56, 83.5], [38.5, 83.5, 140]), 7000)       # M2006 body, 24 mm across, with its mount
guide = (np.abs(b.dims - [14, 35, 35]).max(1) < 1) | (np.abs(b.dims - [8, 22, 22]).max(1) < .6) & (b.hi[:, 1] < -240)
b.emit('guide_rollers', CHASSIS, 'roller', guide & (b.hi[:, 2] < 40), 2000)
armor = np.abs(b.dims - [44, 127, 141]).max(1) < 1.5
assert armor.sum() == 4
b.emit('armor', CHASSIS, 'armor', armor, 9000)
plate, slim = looks(b)
b.emit('base_metal', CHASSIS, 'metal', slim, 26000)
b.emit('base_plates', CHASSIS, 'body', plate, 36000)
b.emit('base_shell', CHASSIS, 'dark', (b.dims[:, 2] >= 70) & (b.cnt <= 15100) | (b.dims[:, 2] >= 40) & (b.cnt <= 1000), 96000)                   # perforated covers: too few triangles and the hexagons tear
b.emit('base_parts', CHASSIS, 'dark', b.left, 20000)

# ───────────────────────── gimbal ─────────────────────────
y = Link('yaw')
y.emit('pitch_motor', M_PITCH, 'motor', y.inside([-80, -27.7, -5.5], [-22, 38, 51.5]) & (y.cnt > 5000) & (y.dims[:, 2] > 50), 14000)   # DM4310 body, 57 mm across
plate, slim = looks(y)
y.emit('yaw_plates', GIMBAL, 'body', plate, 12000)
y.emit('yaw_body', GIMBAL, 'dark', y.left, 26000)

p = Link('pitch')                                     # link frame: x forward, y up, z to the robot's right
drum = np.abs(p.size - [49.1, 13.5, 41.9]).max(1) < .3
assert drum.sum() == 2
side = [p.inside([41.8, -10.3, s], [84.0, 26.4, s + 42.2]) for s in (16.6, -58.8)]
p.emit('fric_wheels', GIMBAL, 'tyre', drum, 8000)
p.emit('fric_motors', M_FRIC, 'motor', side[0] | side[1], 8000)                                       # 42 mm bodies inside the drums
plate, slim = looks(p)
p.emit('pitch_metal', GIMBAL, 'metal', slim, 12000)
p.emit('pitch_plates', GIMBAL, 'body', plate, 14000)
p.emit('pitch_body', GIMBAL, 'dark', p.left, 41000)

# ───────────────────────── one wheel for all four ─────────────────────────
w = Link('wheel1')
key = lambda V: np.unique(np.round(V / .02).astype(np.int64), axis=0)
INST = []
for other in ('wheel2', 'wheel3', 'wheel4'):
    V2, _ = load_stl('%s/meshes/%s.STL' % (ROOT, other))
    for deg in (0, 90, 180, 270):
        c, s = round(math.cos(math.radians(deg))), round(math.sin(math.radians(deg)))
        T = np.stack([c * w.V[:, 0] - s * w.V[:, 1], s * w.V[:, 0] + c * w.V[:, 1], w.V[:, 2]], 1)
        if T.shape == V2.shape and np.abs(np.sort(T, 0) - np.sort(V2, 0)).max() < 1e-3:
            INST.append([other, deg])
            break
print('wheel instances', INST)
assert len(INST) == 3
frame = int(np.argmax(w.cnt))                         # plates + hub motor are one welded body
is_frame = np.arange(w.nc) == frame
roller = (w.dims[:, 0] > 15) & (np.abs(w.cnt - 1852) < 5)
assert roller.sum() == 28
# decimate the whole frame first, then split the hub motor off the result (splitting first leaves open borders that
# the simplifier eats, which makes the rims ragged)
Vf, Ff = decimate(w.V, w.F[is_frame[w.cl]], 30000)
hub = np.hypot(*Vf[Ff][:, :, :2].mean(1).T) < 31.0    # M3508 with its gearbox in the middle of the wheel
PACK.emit('wheel_motor', 'wheel1', M_WHEEL, 'motor', Vf, Ff[hub], ALL, inst=INST)
PACK.emit('wheel_frame', 'wheel1', CHASSIS, 'body', Vf, Ff[~hub], ALL, inst=INST)
w.drop(is_frame)
w.emit('wheel_rollers', CHASSIS, 'roller', roller, 28 * 330, inst=INST)
w.drop(w.dims[:, 2] < 6.5)                            # what is left: roller bearings and screws
w.emit('wheel_small', CHASSIS, 'metal', w.left, 5000, inst=INST)

PACK.write(OUT, {
    'source': 'URDF + STL export of the Shrimp Infantry assembly (SolidWorks-to-URDF), simplified',
    'unit': 'mm', 'wheelRadius': 76.5,
}, {'joints': joints})


# ───────────────────────── static side view (fallback without WebGL) ─────────────────────────
def rpy(r, p_, y_):
    cr, sr, cp, sp, cy, sy = math.cos(r), math.sin(r), math.cos(p_), math.sin(p_), math.cos(y_), math.sin(y_)
    return np.array([[cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr], [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr], [-sp, cp * sr, cp * cr]])


POSE = {'base_link': (np.eye(3), np.zeros(3))}
for j in joints:
    R, t = POSE[j['parent']]
    POSE[j['child']] = (R @ rpy(*j['rpy']), t + R @ (np.array(j['xyz']) * 1000))
GROUND = POSE['wheel1'][1][2] - 76.5


def outline(ids, step=1.0, eps=1.6, min_area=350):
    """silhouette of the given meshes seen from the robot's right: polygons (outer rings and holes)"""
    mask = np.zeros((560, 760), dtype=bool)
    for m in PACK.meshes:
        for link in [m['link']] + [i[0] for i in m['extra'].get('inst', [])]:
            if (m['id'], link) not in ids and m['id'] not in ids:
                continue
            R, t = POSE[link]
            T = (m['V'] @ R.T + t)[m['F']][:, :, [0, 2]]
            a, b_, c = T[:, 0], T[:, 1], T[:, 2]
            n = int(np.ceil(np.linalg.norm(T - np.roll(T, 1, 1), axis=2).max() / .6)) + 1
            n = min(n, 60)
            u, v = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, n)); u, v = u.ravel(), v.ravel()
            u, v = np.where(u + v > 1, 1 - u, u), np.where(u + v > 1, 1 - v, v)
            for s0 in range(0, len(T), 4000):
                q = a[s0:s0 + 4000, None] + (b_ - a)[s0:s0 + 4000, None] * u[None, :, None] + (c - a)[s0:s0 + 4000, None] * v[None, :, None]
                ix = np.round((q[..., 0] + 380) / step).astype(int).ravel(); iy = np.round((GROUND + 500 - q[..., 1]) / step).astype(int).ravel()
                ok = (ix >= 0) & (ix < 760) & (iy >= 0) & (iy < 560)
                mask[iy[ok], ix[ok]] = True
    mask = ndimage.binary_closing(np.pad(mask, 4), iterations=2)
    lab, k = ndimage.label(mask); area = np.bincount(lab.ravel())
    for i in range(1, k + 1):
        if area[i] < min_area:
            mask[lab == i] = False
    lab, k = ndimage.label(~mask); area = np.bincount(lab.ravel())
    for i in range(1, k + 1):
        if area[i] < min_area:
            mask[lab == i] = True
    nxt = {}                                          # directed pixel edges with the inside on the right
    for dy, dx, e0, e1 in ((-1, 0, (0, 0), (0, 1)), (0, 1, (0, 1), (1, 1)), (1, 0, (1, 1), (1, 0)), (0, -1, (1, 0), (0, 0))):
        for iy, ix in zip(*np.nonzero(mask & ~np.roll(mask, (-dy, -dx), (0, 1)))):
            nxt.setdefault((iy + e0[0], ix + e0[1]), []).append((iy + e1[0], ix + e1[1]))
    polys = []
    while nxt:
        s0 = next(iter(nxt)); cur, ring = s0, []
        while cur in nxt:
            ring.append(cur); q = nxt[cur].pop()
            if not nxt[cur]:
                del nxt[cur]
            cur = q
        P = np.array(ring, float)
        far = int(np.argmax(np.linalg.norm(P - P[0], axis=1)))
        polys.append(simplify(P[:far + 1], eps)[:-1] + simplify(np.concatenate([P[far:], P[:1]]), eps)[:-1])
    return [[[round(float(x_ - 4 - 380), 1), round(float(y_ - 4 - 500), 1)] for y_, x_ in q] for q in polys if len(q) > 3]


def simplify(P, eps):
    d = P[-1] - P[0]; L = np.hypot(*d)
    r = np.abs(d[0] * (P[:, 1] - P[0, 1]) - d[1] * (P[:, 0] - P[0, 0])) / L if L else np.linalg.norm(P - P[0], axis=1)
    i = int(np.argmax(r))
    if r[i] <= eps:
        return [P[0], P[-1]]
    return simplify(P[:i + 1], eps)[:-1] + simplify(P[i:], eps)


json.dump({
    'chassis': outline({'yaw_motor', 'loader_motor', 'guide_rollers', 'armor', 'base_metal', 'base_plates', 'base_shell', 'base_parts'}),
    'yaw': outline({'pitch_motor', 'yaw_plates', 'yaw_body'}),
    'pitch': outline({'fric_wheels', 'fric_motors', 'pitch_metal', 'pitch_plates', 'pitch_body'}),
    'wheels': [[round(float(POSE[l][1][0]), 1), round(float(GROUND - POSE[l][1][2]), 1)] for l in ('wheel4', 'wheel3')],
}, open(OUTLINES, 'w'))
