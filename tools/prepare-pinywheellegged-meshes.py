#!/usr/bin/env python3
"""Prepare the web-sized robot mesh pack for the PinyWheellegged page.

Reads the wheelleg_v3 URDF + STL meshes of the PinyWheellegged project (read-only), decimates each link
mesh with quadric edge-collapse simplification, splits the big chassis/gimbal meshes into a few semantic
groups (frame / hip motors / other parts / flat plates ...), solves the planar closed-chain legs for the
leg-length sweep and writes ONE compact binary:

    assets/projects/pinywheellegged/robot-meshes.bin

Layout:  'PWM1' | u32 jsonLen | json (padded to 4 bytes) | blob
         blob = per mesh: int16 xyz * nVerts (quantised inside the mesh bbox, padded to 4) + uint16 index * nIdx
The JSON carries the URDF joint tree (origins, rpy, axes), per-mesh metadata (link, part id, material,
bbox, offsets) and per-pose joint angles (15 leg lengths, closed chain solved incl. the gas spring).

Requirements (temporary tooling, NOT needed by the site at run time):
    python3 -m venv venv && venv/bin/pip install numpy scipy meshoptimizer

Usage:
    venv/bin/python tools/prepare-pinywheellegged-meshes.py <wheelleg_v3 dir> assets/projects/pinywheellegged/robot-meshes.bin
where <wheelleg_v3 dir> contains urdf/ and meshes/ (PinyWheellegged/main/assets/urdf/wheelleg_v3).
"""
import math, sys
import xml.etree.ElementTree as ET
import numpy as np
from mesh_pack import Pack, components, decimate, floats as fl, joint_tree, load_stl as load_stl_file

ROOT, OUT = sys.argv[1], sys.argv[2]
MESH = ROOT + '/meshes/'
tree = ET.parse(ROOT + '/urdf/wheelleg_v3_loop_closed.urdf').getroot()
PART_LEG, PART_SPRING, PART_MCU = 1, 2, 3
PART_HIP, PART_HUB, PART_YAW, PART_PITCH, PART_FRIC = 4, 5, 6, 7, 8      # motor groups (selectable separately)


def load_stl(name):
    return load_stl_file(MESH + name)


PACK = Pack()
emit = PACK.emit


# ───────────────────────── mesh groups ─────────────────────────
# base_link: split into semantic groups by connected component
V, F = load_stl('base_link.STL')
nc, cl = components(V, F)
cnt = np.bincount(cl, minlength=nc)
lo = np.zeros((nc, 3)); hi = np.zeros((nc, 3))
for c in range(nc):
    p = V[np.unique(F[cl == c])]
    lo[c], hi[c] = p.min(0), p.max(0)
size = hi - lo
ctr = (hi + lo) / 2
main = int(np.argmax(cnt))
flat = (np.sort(size, axis=1)[:, 0] <= 3.2) & (np.sort(size, axis=1)[:, 1] >= 25) & (cnt > 300)
hip = (np.abs(ctr[:, 0]) < 75) & (np.abs(ctr[:, 1]) > 155) & (cnt > 400)
big = (size.max(1) >= 25) & (cnt > 150)
grp = np.full(nc, 4)                    # 4 = small hardware
grp[big] = 3                            # 3 = other chassis parts (motors, battery ...)
grp[flat] = 2                           # 2 = flat plates (candidate boards)
grp[hip] = 1                            # 1 = hip motors / axis hardware
grp[main] = 0                           # 0 = main frame
# the four DM8009-sized blocks (98 x 51 x 98 mm; DAMIAO DM8009 is about 97 mm in diameter and 54 mm long)
ssort = np.sort(size, axis=1)
hipm = (np.abs(ssort[:, 0] - 51) < 4) & (np.abs(ssort[:, 1] - 98) < 4) & (np.abs(ssort[:, 2] - 98) < 4) & (cnt > 8000)
grp[hipm] = 5                           # 5 = hip-joint motors
fg = grp[cl]
print('base_link groups (tris):', [int((fg == g).sum()) for g in range(6)], 'hip motors:', int(hipm.sum()))
assert hipm.sum() == 4
emit('base_frame', 'base_link', PART_MCU, 'body', V, F[fg == 0], 34000)
emit('base_hipmotor', 'base_link', PART_HIP, 'motor', V, F[fg == 5], 34000)
emit('base_hip', 'base_link', PART_LEG, 'motor', V, F[fg == 1], 12000)
emit('base_parts', 'base_link', PART_MCU, 'dark', V, F[fg == 3], 22000)
emit('base_small', 'base_link', PART_MCU, 'metal', V, F[fg == 4], 8000, tiny=6.0)
emit('base_plates', 'base_link', PART_MCU, 'board', V, F[fg == 2], 8000)
BASE_PLATES = [(lo[c], hi[c], int(cnt[c])) for c in range(nc) if grp[c] == 2]

# gimbal yaw / pitch
V, F = load_stl('gimbal_yaw_link.STL')
nc, cl = components(V, F)
cnt = np.bincount(cl, minlength=nc)
lo_y = np.array([V[np.unique(F[cl == c])].min(0) if (cl == c).any() else np.zeros(3) for c in range(nc)])
hi_y = np.array([V[np.unique(F[cl == c])].max(0) if (cl == c).any() else np.zeros(3) for c in range(nc)])
yaw_motor = (cnt > 10000) & (lo_y[:, 0] > -40) & (hi_y[:, 0] < 35) & (np.abs(lo_y[:, 1]) < 35) & (np.abs(hi_y[:, 1]) < 35) & (hi_y[:, 2] - lo_y[:, 2] > 100)
print('yaw motor comps', np.nonzero(yaw_motor)[0], cnt[yaw_motor])
assert yaw_motor.sum() == 1
yaw_small = (cnt < 400) & ~yaw_motor
emit('yaw_motor', 'gimbal_yaw_link', PART_YAW, 'motor', V, F[yaw_motor[cl]], 20000)
emit('yaw_body', 'gimbal_yaw_link', PART_MCU, 'dark', V, F[~yaw_small[cl] & ~yaw_motor[cl]], 24000)
emit('yaw_small', 'gimbal_yaw_link', PART_MCU, 'metal', V, F[yaw_small[cl]], 3000)
V, F = load_stl('gimbal_pitch_link.STL')
nc, cl = components(V, F)
cnt = np.bincount(cl, minlength=nc)
lo_p = np.array([V[np.unique(F[cl == c])].min(0) if (cl == c).any() else np.zeros(3) for c in range(nc)])
hi_p = np.array([V[np.unique(F[cl == c])].max(0) if (cl == c).any() else np.zeros(3) for c in range(nc)])
sz_p = hi_p - lo_p
pitch_motor = (cnt > 5000) & (lo_p[:, 0] >= -112) & (hi_p[:, 0] <= -48) & (sz_p[:, 0] >= 50)        # DM4310-sized disc + body behind the pitch axis
fric_motor = (cnt > 2900) & (cnt < 3100) & (np.abs(lo_p[:, 0] - 55) < 2) & (np.abs(hi_p[:, 0] - 97) < 2)   # symmetric pair beside the barrel entrance
print('pitch motor comps', np.nonzero(pitch_motor)[0], 'friction motor comps', np.nonzero(fric_motor)[0])
assert pitch_motor.sum() == 2 and fric_motor.sum() == 2
pit_small = (cnt < 3000) & ~pitch_motor & ~fric_motor
emit('pitch_motor', 'gimbal_pitch_link', PART_PITCH, 'motor', V, F[pitch_motor[cl]], 24000)
emit('fric_motor', 'gimbal_pitch_link', PART_FRIC, 'motor', V, F[fric_motor[cl]], 6100)
emit('pitch_body', 'gimbal_pitch_link', PART_MCU, 'dark', V, F[~pit_small[cl] & ~pitch_motor[cl] & ~fric_motor[cl]], 60000)
emit('pitch_small', 'gimbal_pitch_link', PART_MCU, 'metal', V, F[pit_small[cl]], 14000, tiny=3.0)

# legs / wheels / springs (left + right)
LEG_TARGET = {'front1': 900, 'front2': 900, 'front3': 900, 'front4': 900, 'rear1': 6000, 'rear2': 14000}
for side in ('left', 'right'):
    for k, t in LEG_TARGET.items():
        V, F = load_stl('%s_%s_link.STL' % (side, k))
        emit('%s_%s' % (side, k), '%s_%s_link' % (side, k), PART_LEG, 'link', V, F, t)
    V, F = load_stl('%s_wheel_link.STL' % side)
    # decimate the WHOLE wheel first, then split tyre / hub on the result (splitting first leaves open borders that
    # the simplifier eats, which is what made the old rims ragged and holey)
    Vw, Fw = decimate(V, F, 22000)
    r = np.hypot(Vw[Fw][:, :, 0].mean(1), Vw[Fw][:, :, 1].mean(1))
    tyre = r > 46.0
    motor = r < 31.0                        # dome + coupling ring in the middle of the wheel: the hub motor (DJI M3508)
    emit('%s_tyre' % side, '%s_wheel_link' % side, PART_LEG, 'tyre', Vw, Fw[tyre], 10 ** 9)
    emit('%s_hubmotor' % side, '%s_wheel_link' % side, PART_HUB, 'motor', Vw, Fw[motor & ~tyre], 10 ** 9)
    emit('%s_hub' % side, '%s_wheel_link' % side, PART_LEG, 'hub', Vw, Fw[~tyre & ~motor], 10 ** 9)
    for k in ('spring1', 'spring2'):
        V, F = load_stl('%s_%s_link.STL' % (side, k))
        emit('%s_%s' % (side, k), '%s_%s_link' % (side, k), PART_SPRING, 'spring' if k == 'spring1' else 'rod', V, F, 1500)

# ───────────────────────── URDF joint tree ─────────────────────────
J = {j.get('name'): j for j in tree.findall('joint')}
joints = joint_tree(tree)
LOOP = {l.get('name'): l for l in tree.findall('loop_joint')}


def lj(name, side):
    return fl(LOOP[name].find(side).get('xyz'))


# ───────────────────────── planar closed chain (see extract-pinywheellegged-geometry.py) ─────────────────────────
def off(name):
    o = fl(J[name].find('origin').get('xyz'))
    return (o[0], o[1])


p = 'left_'
F2, F3, F4 = off(p + 'front2_joint'), off(p + 'front3_joint'), off(p + 'front4_joint')
R2, WH, S1, O2 = off(p + 'rear2_joint'), off(p + 'wheel_joint'), off(p + 'spring1_joint'), off(p + 'spring2_joint')
A3f, A3r = lj(p + 'f3r1_joint', 'link1')[:2], lj(p + 'f3r1_joint', 'link2')[:2]
A4f, A4r = lj(p + 'f4r2_joint', 'link1')[:2], lj(p + 'f4r2_joint', 'link2')[:2]
S2r = lj(p + 's2r2_joint', 'link2')[:2]
AX = fl(J[p + 'spring2_joint'].find('axis').get('xyz'))[:2]
LIM_S1 = [float(v) for v in (J[p + 'spring1_joint'].find('limit').get('lower'), J[p + 'spring1_joint'].find('limit').get('upper'))]
LIM_S2 = [float(v) for v in (J[p + 'spring2_joint'].find('limit').get('lower'), J[p + 'spring2_joint'].find('limit').get('upper'))]


def rot(t, v):
    c, s = math.cos(t), math.sin(t)
    return (c * v[0] - s * v[1], s * v[0] + c * v[1])


def add(a, b):
    return (a[0] + b[0], a[1] + b[1])


def fk(q1, qr1, q2, q3, q4, qr2):
    P = {}
    t1 = q1; P['f2'] = rot(t1, F2)
    t2 = t1 + q2; P['f3'] = add(P['f2'], rot(t2, F3))
    t3 = t2 + q3; P['f4'] = add(P['f3'], rot(t3, F4)); P['a3f'] = add(P['f3'], rot(t3, A3f))
    t4 = t3 + q4; P['a4f'] = add(P['f4'], rot(t4, A4f))
    tr1 = qr1; P['r2'] = rot(tr1, R2); P['a3r'] = rot(tr1, A3r); P['s1'] = rot(tr1, S1)
    tr2 = tr1 + qr2
    P['wheel'] = add(P['r2'], rot(tr2, WH)); P['a4r'] = add(P['r2'], rot(tr2, A4r)); P['s2'] = add(P['r2'], rot(tr2, S2r))
    return P


def resid(q1, qr1, x):
    P = fk(q1, qr1, *x)
    return [P['a3f'][0] - P['a3r'][0], P['a3f'][1] - P['a3r'][1], P['a4f'][0] - P['a4r'][0], P['a4f'][1] - P['a4r'][1]]


def solve(q1, qr1, x0):
    x = np.array(x0, dtype=float)
    for _ in range(80):
        r = np.array(resid(q1, qr1, x))
        if np.abs(r).max() < 1e-13:
            break
        Jm = np.zeros((4, 4))
        for k in range(4):
            xp = x.copy(); xp[k] += 1e-7
            Jm[:, k] = (np.array(resid(q1, qr1, xp)) - r) / 1e-7
        x = x + np.linalg.solve(Jm, -r)
    return x, float(np.abs(resid(q1, qr1, x)).max())


def pose(d):
    x = np.zeros(4)
    for s in range(1, 41):
        t = s / 40.0
        x, err = solve(t * d / 2, -t * d / 2, x)
    assert err < 1e-9, err
    q1, qr1 = d / 2, -d / 2
    P = fk(q1, qr1, *x)
    w = P['wheel']
    delta = math.atan2(w[0], w[1])             # rotate the whole leg so the wheel hangs below the hip
    q1d, qr1d = q1 + delta, qr1 + delta
    P = fk(q1d, qr1d, *x)
    assert abs(P['wheel'][0]) < 1e-9
    # gas spring: spring1 on rear1 (revolute qs), spring2 prismatic along AX; spring2 origin must hit the rear2 anchor
    A = rot(-qr1d, (P['s2'][0] - P['s1'][0], P['s2'][1] - P['s1'][1]))
    ax = AX
    b = O2[0] * ax[0] + O2[1] * ax[1]
    c = O2[0] ** 2 + O2[1] ** 2 - (A[0] ** 2 + A[1] ** 2)
    disc = b * b - c
    assert disc >= 0, disc
    roots = [-b + math.sqrt(disc), -b - math.sqrt(disc)]
    dd = min(roots, key=lambda r: abs(r - 0.025))
    O = (O2[0] + ax[0] * dd, O2[1] + ax[1] * dd)
    qs = math.atan2(A[1], A[0]) - math.atan2(O[1], O[0])
    qs = (qs + math.pi) % (2 * math.pi) - math.pi
    return {'d': d, 'L': math.hypot(*P['wheel']),
            'q': [q1d, x[0], x[1], x[2], qr1d, x[3], qs, dd], 'wheel': P['wheel']}, x


ds = [-0.115 + i * (1.175 + 0.115) / 14 for i in range(15)]
POSES = []
for d in ds:
    ps, x = pose(d)
    POSES.append(ps)
    print('d=%+.3f  L=%.4f  spring qs=%+.3f (lim %s) disp=%+.4f (lim %s)' % (d, ps['L'], ps['q'][6], LIM_S1, ps['q'][7], LIM_S2))
    assert LIM_S1[0] - 1e-3 <= ps['q'][6] <= LIM_S1[1] + 1e-3 and LIM_S2[0] - 1e-3 <= ps['q'][7] <= LIM_S2[1] + 1e-3

# ───────────────────────── pack ─────────────────────────
# marker positions (link frame, mm): flat plates of base_link / gimbal_yaw_link that could carry the boards
plates = sorted(BASE_PLATES, key=lambda t: -t[2])
PACK.write(OUT, {
    'source': 'wheelleg_v3_loop_closed.urdf + STL meshes (SolidWorks-to-URDF export of 11.12-V3 chassis assembly), simplified',
    'unit': 'mm', 'wheelRadius': 58.7,
}, {
    'joints': joints,
    'limits': {'spring1': LIM_S1, 'spring2': LIM_S2},
    'poseFields': ['front1', 'front2', 'front3', 'front4', 'rear1', 'rear2', 'spring1', 'spring2'],
    'poses': [{'d': round(p_['d'], 5), 'L': round(p_['L'], 5), 'q': [round(v, 6) for v in p_['q']]} for p_ in POSES],
    'basePlates': [{'lo': [round(float(v), 1) for v in a], 'hi': [round(float(v), 1) for v in b], 'tris': n} for a, b, n in plates[:12]],
})
