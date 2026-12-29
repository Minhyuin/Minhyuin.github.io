"""Shared helpers of the robot mesh-pack builders (prepare-pinywheellegged-meshes.py, prepare-shrimp-meshes.py):
STL loading and welding, connected components, quadric decimation and the 'PWM1' pack read by assets/model3d.js.

Layout:  'PWM1' | u32 jsonLen | json (padded to 4 bytes) | blob
         blob = per mesh: int16 xyz * nVerts (quantised inside the mesh bbox, padded to 4) + uint16 index * nIdx
"""
import json, struct
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
import meshoptimizer as meshopt


def load_stl(path):
    """binary STL -> welded vertices (mm) and faces"""
    d = np.fromfile(path, dtype=np.uint8)
    nt = int(np.frombuffer(d[80:84].tobytes(), dtype='<u4')[0])
    rec = np.dtype([('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')])
    a = np.frombuffer(d[84:84 + nt * 50].tobytes(), dtype=rec)
    v = a['v'].reshape(-1, 3).astype(np.float64)
    k = np.round(v / 1e-6).astype(np.int64)
    u, inv = np.unique(k, axis=0, return_inverse=True)
    V = np.zeros((len(u), 3))
    V[inv.reshape(-1)] = v
    return V * 1000.0, inv.reshape(-1, 3)            # millimetres


def components(V, F):
    """number of connected components, component id of every face"""
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]]])
    g = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(V), len(V)))
    nc, lab = connected_components(g, directed=False)
    return nc, lab[F[:, 0]]


def component_boxes(V, F, nc, cl):
    """face count and bbox (lo, hi) of every component"""
    lo, hi = np.full((nc, 3), np.inf), np.full((nc, 3), -np.inf)
    for c in range(3):
        np.minimum.at(lo, cl, V[F[:, c]])
        np.maximum.at(hi, cl, V[F[:, c]])
    return np.bincount(cl, minlength=nc), lo, hi


def compact(V, T):
    T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
    use = np.unique(T)
    remap = -np.ones(len(V), dtype=np.int64)
    remap[use] = np.arange(len(use))
    return V[use], remap[T]


def decimate(V, F, target):
    """meshoptimizer quadric edge-collapse simplification (border-aware, sparse mode for sub-meshes), compacted.
    The error limit is deliberately loose so the triangle budget decides; meshopt still collapses the cheapest
    edges first, which keeps thin plates, rims and open borders much cleaner than the earlier clustering."""
    if len(F) <= target:
        return compact(V, F)
    P = np.ascontiguousarray(V, dtype=np.float32)
    I = np.ascontiguousarray(F, dtype=np.uint32).reshape(-1)
    dest = np.zeros_like(I)
    err = np.zeros(1, dtype=np.float32)
    n = meshopt.simplify(dest, I, P, target_index_count=int(target) * 3, target_error=1.0,
                         options=meshopt.SIMPLIFY_SPARSE if hasattr(meshopt, 'SIMPLIFY_SPARSE') else 2, result_error=err)
    return compact(V, dest[:n].reshape(-1, 3).astype(np.int64))


def drop_tiny(V, F, mindim=5.0):
    """remove connected components whose bbox is smaller than mindim mm in every direction (bolts, nuts, wires)."""
    nc, cl = components(V, F)
    cnt, lo, hi = component_boxes(V, F, nc, cl)
    return F[((hi - lo).max(1) >= mindim)[cl]]


class Pack:
    """collects decimated meshes and writes them as one binary"""

    def __init__(self):
        self.meshes = []

    def emit(self, mid, link, part, mat, V, F, target, tiny=0.0, **extra):
        """decimate and add one mesh; extra keys go into its metadata (e.g. inst = other links that reuse it)"""
        if tiny:
            F = drop_tiny(V, F, tiny)
        if len(F) == 0:
            return
        P, T = decimate(V, F, target)
        self.meshes.append({'id': mid, 'link': link, 'part': part, 'mat': mat, 'V': P, 'F': T, 'extra': extra})
        print('%-18s %-20s src %7d -> %6d tris, %6d verts' % (mid, link, len(F), len(T), len(P)))

    def write(self, path, head, tail):
        """json = head keys, then "meshes", then tail keys"""
        blob = bytearray()
        metas = []
        tris = 0
        for m in self.meshes:
            Vm, Fm = m['V'], m['F']
            lo, hi = Vm.min(0), Vm.max(0)
            span = np.maximum(hi - lo, 1e-6)
            q = np.round((Vm - lo) / span * 65535 - 32768).astype('<i2')
            off_v = len(blob)
            blob += q.tobytes()
            while len(blob) % 4:
                blob += b'\0'
            off_i = len(blob)
            assert Vm.shape[0] <= 65535, m['id']
            blob += Fm.astype('<u2').reshape(-1).tobytes()
            while len(blob) % 4:
                blob += b'\0'
            metas.append({'id': m['id'], 'link': m['link'], 'part': m['part'], 'mat': m['mat'], 'nv': int(len(Vm)), 'nt': int(len(Fm)),
                          'ov': off_v, 'oi': off_i, 'lo': [round(float(v), 3) for v in lo], 'hi': [round(float(v), 3) for v in hi],
                          **m['extra']})
            tris += len(Fm)
        js = json.dumps({**head, 'meshes': metas, **tail}, separators=(',', ':')).encode()
        while len(js) % 4:
            js += b' '
        with open(path, 'wb') as f:
            f.write(b'PWM1' + struct.pack('<I', len(js)) + js + bytes(blob))
        print('meshes', len(metas), 'triangles', tris, 'json %d B' % len(js), 'blob %d B' % len(blob), 'total %d B' % (8 + len(js) + len(blob)))


def floats(s):
    return [float(v) for v in s.split()]


def joint_tree(root):
    """URDF joints as plain dicts (origin in metres, rpy in radians)"""
    joints = []
    for j in root.findall('joint'):
        o = j.find('origin'); a = j.find('axis')
        joints.append({'name': j.get('name'), 'type': j.get('type'), 'parent': j.find('parent').get('link'),
                       'child': j.find('child').get('link'), 'xyz': floats(o.get('xyz')), 'rpy': floats(o.get('rpy')),
                       'axis': floats(a.get('xyz')) if a is not None else [0, 0, 1]})
    return joints
