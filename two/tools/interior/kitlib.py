"""Small hard-surface modelling library: bevelled boxes, pipes, louvres with UVs, edge-wear flags and ray-traced AO."""
import sys, json, struct, math, random
sys.path.insert(0, '/tmp/claude-0/s/085484103566/scratchpad/a2/bpylib')
import bpy  # noqa: F401  (needed before mathutils)
import numpy as np
from mathutils import Vector as V, Matrix, Euler
from mathutils.bvhtree import BVHTree

class Piece:
    def __init__(s, name, seed=1):
        s.name = name; s.t = {}; s.r = random.Random(seed + sum(map(ord, name)))
        s.m = Matrix.Identity(4)
    # -- raw triangle: 3x(pos, normal, uv), wear
    def tri(s, mat, ps, ns, uvs, wear):
        s.t.setdefault(mat, []).append((ps, ns, uvs, wear))
    def poly(s, mat, ps, uvs=None, ns=None, wear=0.0, off=(0, 0)):
        ps = [s.m @ V(p) for p in ps]
        n = (ps[1] - ps[0]).cross(ps[2] - ps[0])
        if n.length < 1e-12 and len(ps) > 3: n = (ps[2] - ps[0]).cross(ps[3] - ps[0])
        n = n.normalized()
        if uvs is None:
            a = [abs(c) for c in n]; k = a.index(max(a))
            uvs = [((p.y, p.z) if k == 0 else (p.x, p.z) if k == 1 else (p.x, p.y)) for p in ps]
            uvs = [(u + off[0], w + off[1]) for u, w in uvs]
        if ns is None: N = [n] * len(ps)
        else: r = s.m.to_3x3(); N = [(r @ V(q)).normalized() for q in ns]
        w = wear if isinstance(wear, (list, tuple)) else [wear] * len(ps)
        for i in range(1, len(ps) - 1):
            s.tri(mat, (ps[0], ps[i], ps[i + 1]), (N[0], N[i], N[i + 1]), (uvs[0], uvs[i], uvs[i + 1]), (w[0], w[i], w[i + 1]))
    def grid(s, mat, o, du, dv, nu, nv, off=None):
        off = off or (s.r.random() * 3, s.r.random() * 3)
        o, du, dv = V(o), V(du), V(dv)
        for i in range(nu):
            for j in range(nv):
                q = [o + du * (a / nu) + dv * (b / nv) for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
                s.poly(mat, q, off=off)
    def box(s, mat, c, d, bev=0.006, rot=None, skip='', sub=0.55, off=None):
        """chamfered box; c centre, d full size; skip: any of x X y Y z Z (lower = minus side)"""
        old = s.m
        s.m = old @ Matrix.Translation(V(c)) @ (Euler([math.radians(a) for a in rot]).to_matrix().to_4x4() if rot else Matrix.Identity(4))
        h = [q / 2 for q in d]; b = min(bev, min(h) * 0.8); off = off or (s.r.random() * 3, s.r.random() * 3)
        def corner(sx, sy, sz, ax):
            p = [sx * h[0], sy * h[1], sz * h[2]]
            for k in range(3):
                if k != ax: p[k] -= (sx, sy, sz)[k] * b
            return p
        for ax in range(3):
            for sg in (-1, 1):
                key = 'xyz'[ax] if sg < 0 else 'XYZ'[ax]
                if key in skip: continue
                u, v = (ax + 1) % 3, (ax + 2) % 3
                if sg < 0: u, v = v, u
                def P(a, bb):
                    q = [0, 0, 0]; q[ax] = sg; q[u] = a; q[v] = bb
                    return corner(*q, ax)
                a, bq, c_, dq = map(V, (P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)))
                nu = max(1, round((bq - a).length / sub)); nv = max(1, round((dq - a).length / sub))
                s.grid(mat, a, bq - a, dq - a, nu, nv, off)
        if b > 0.0005:
            for ax in range(3):
                u, v = (ax + 1) % 3, (ax + 2) % 3
                for su in (-1, 1):
                    for sv in (-1, 1):
                        if ('xyz' if su < 0 else 'XYZ')[u] in skip or ('xyz' if sv < 0 else 'XYZ')[v] in skip: continue
                        def Q(sa, face):
                            q = [0, 0, 0]; q[ax] = sa; q[u] = su; q[v] = sv
                            return corner(*q, face)
                        ps = [Q(-1, u), Q(1, u), Q(1, v), Q(-1, v)]
                        if su * sv < 0: ps.reverse()
                        s.poly(mat, ps, wear=1.0, off=off)
        s.m = old
    def cyl(s, mat, a, b, r, seg=12, r2=None, caps=True, wear=0.0):
        a, b = V(a), V(b); r2 = r if r2 is None else r2; d = b - a; L = d.length; d.normalize()
        x = d.orthogonal().normalized(); y = d.cross(x); o = s.r.random() * 3
        ring = lambda p, rr: [(p + (x * math.cos(t) + y * math.sin(t)) * rr) for t in (2 * math.pi * i / seg for i in range(seg + 1))]
        A, B = ring(a, r), ring(b, r2); per = 2 * math.pi * max(r, r2)
        for i in range(seg):
            n = [(q - a).normalized() if r > 1e-6 else (B[i] - b).normalized() for q in (A[i], A[i + 1])]
            u0, u1 = o + per * i / seg, o + per * (i + 1) / seg
            s.poly(mat, [A[i], A[i + 1], B[i + 1], B[i]], uvs=[(u0, o), (u1, o), (u1, o + L), (u0, o + L)], ns=[n[0], n[1], n[1], n[0]], wear=wear)
        if caps:
            if r > 1e-4: s.poly(mat, A[:-1][::-1])
            if r2 > 1e-4: s.poly(mat, B[:-1])
    def dome(s, mat, c, d, r, h, seg=16, rings=4):
        c, d = V(c), V(d).normalized(); x = d.orthogonal().normalized(); y = d.cross(x)
        P = lambda i, j: (c + (x * math.cos(2 * math.pi * i / seg) + y * math.sin(2 * math.pi * i / seg)) * r * math.cos(j / rings * math.pi / 2) + d * h * math.sin(j / rings * math.pi / 2))
        for j in range(rings):
            for i in range(seg):
                q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]
                N = [((p - c) + d * 0.02) for p in q]
                if j == rings - 1: q, N = q[:3], N[:3]
                s.poly(mat, q, ns=N)
    def tube(s, mat, pts, r, seg=8, bend=0.08, steps=4, flange=None):
        """pipe through points with rounded elbows"""
        P = [V(p) for p in pts]; path = [P[0]]
        for i in range(1, len(P) - 1):
            a, b = (P[i - 1] - P[i]), (P[i + 1] - P[i]); k = min(bend, a.length * .49, b.length * .49)
            p0, p2 = P[i] + a.normalized() * k, P[i] + b.normalized() * k
            for t in range(steps + 1):
                t /= steps; path.append(p0 * (1 - t) ** 2 + P[i] * 2 * t * (1 - t) + p2 * t * t)
        path.append(P[-1]); x = None; rings = []; L = [0.0]
        for i, p in enumerate(path):
            d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            x = d.orthogonal().normalized() if x is None else (x - d * x.dot(d)).normalized(); y = d.cross(x)
            rings.append([(p + (x * math.cos(2 * math.pi * k / seg) + y * math.sin(2 * math.pi * k / seg)) * r, x * math.cos(2 * math.pi * k / seg) + y * math.sin(2 * math.pi * k / seg)) for k in range(seg + 1)])
            if i: L.append(L[-1] + (p - path[i - 1]).length)
        per = 2 * math.pi * r; o = s.r.random() * 3
        for i in range(len(rings) - 1):
            for k in range(seg):
                a, b, c, d = rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]
                s.poly(mat, [a[0], b[0], c[0], d[0]], ns=[a[1], b[1], c[1], d[1]],
                       uvs=[(o + per * k / seg, o + L[i]), (o + per * (k + 1) / seg, o + L[i]), (o + per * (k + 1) / seg, o + L[i + 1]), (o + per * k / seg, o + L[i + 1])])
        if flange:
            for e, q in ((P[0], P[1]), (P[-1], P[-2])):
                d = (q - e).normalized(); s.cyl(flange, e, e + d * 0.03, r * 1.55, seg=10)
    def uvquad(s, mat, a, b, c, d, uv=(0, 0, 1, 1)):
        u0, v0, u1, v1 = uv; s.poly(mat, [a, b, c, d], uvs=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    def ntris(s): return sum(len(v) for v in s.t.values())

def bake_ao(p, context=(), rays=40, dist=0.9, seed=3):
    """per-corner ambient occlusion against the piece and context quads"""
    pts, tris = [], []
    for m, L in p.t.items():
        if m in ('decal', 'glass'): continue
        for ps, *_ in L:
            k = len(pts); pts += list(ps); tris.append((k, k + 1, k + 2))
    for q in context:
        k = len(pts); pts += [V(a) for a in q]; tris += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
    bvh = BVHTree.FromPolygons(pts, tris)
    rnd = random.Random(seed); dirs = []
    for i in range(rays):
        r = math.sqrt((i + .5) / rays); t = i * 2.399963; dirs.append((r * math.cos(t), r * math.sin(t), math.sqrt(1 - r * r)))
    cache = {}
    def ao(q, n):
        key = (round(q.x, 3), round(q.y, 3), round(q.z, 3), round(n.x, 1), round(n.y, 1), round(n.z, 1))
        if key in cache: return cache[key]
        x = n.orthogonal().normalized(); y = n.cross(x); o = q + n * 0.004; s = 0; k = 0
        for a, b, c in dirs:
            h = bvh.ray_cast(o, x * a + y * b + n * c, dist)
            if h[0] is not None and h[1].dot(x * a + y * b + n * c) > 0.05: k += 1; continue  # started inside another part
            s += 1 if h[0] is None else (h[3] / dist) ** 0.7 * 0.75
        cache[key] = v = (s / (rays - k) if k < rays * .35 else -1)
        return v
    out = {}
    for m, L in p.t.items():
        A = []
        for ps, ns, uv, w in L:
            ce = (ps[0] + ps[1] + ps[2]) / 3
            a3 = []
            for q, n in zip(ps, ns):
                a = -1
                for t in (0.25, 0.5, 0.75, 1.0):
                    a = ao(q.lerp(ce, t), n)
                    if a >= 0: break
                a3.append(max(a, 0.12))
            A.append(tuple(a3))
        acc = {}  # smooth over neighbouring faces that share the corner
        K = lambda q, n: (round(q.x, 3), round(q.y, 3), round(q.z, 3), round(n.x, 1), round(n.y, 1), round(n.z, 1))
        for (ps, ns, *_), a3 in zip(L, A):
            for q, n, a in zip(ps, ns, a3): e = acc.setdefault(K(q, n), [0, 0]); e[0] += a; e[1] += 1
        out[m] = [tuple(acc[K(q, n)][0] / acc[K(q, n)][1] for q, n in zip(ps, ns)) for (ps, ns, *_) in L]
    return out

def write_glb(path, pieces):
    """pieces: list of (Piece, ao dict). Z-up metres -> glTF Y-up."""
    mats, bufs, views, accs, meshes, nodes = {}, [], [], [], [], []; pos = 0
    def add(arr, comp, typ, norm=False, target=34962, mm=False):
        nonlocal pos
        b = arr.tobytes(); b += b'\0' * (-len(b) % 4)
        views.append(dict(buffer=0, byteOffset=pos, byteLength=len(b), target=target)); bufs.append(b); pos += len(b)
        a = dict(bufferView=len(views) - 1, componentType=comp, count=len(arr), type=typ)
        if norm: a['normalized'] = True
        if mm: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accs.append(a); return len(accs) - 1
    for p, ao in pieces:
        prims = []
        for m, L in p.t.items():
            mi = mats.setdefault(m, len(mats)); vmap = {}; P, N, U, C, I = [], [], [], [], []
            for (ps, ns, uv, w), A in zip(L, ao[m]):
                for k in range(3):
                    q, n = ps[k], ns[k]
                    key = (round(q.x, 4), round(q.y, 4), round(q.z, 4), round(n.x, 2), round(n.y, 2), round(n.z, 2), round(uv[k][0], 4), round(uv[k][1], 4), round(w[k], 1), round(A[k] * 8))
                    if key not in vmap:
                        vmap[key] = len(P); P.append((q.x, q.z, -q.y)); N.append((n.x, n.z, -n.y)); U.append((uv[k][0], uv[k][1])); C.append((int(A[k] * 255), int(w[k] * 255), 0, 255))
                    I.append(vmap[key])
            at = dict(POSITION=add(np.array(P, 'f4'), 5126, 'VEC3', mm=True), NORMAL=add(np.array(N, 'f4'), 5126, 'VEC3'),
                      TEXCOORD_0=add(np.array(U, 'f4'), 5126, 'VEC2'), COLOR_0=add(np.array(C, 'u1'), 5121, 'VEC4', norm=True))
            prims.append(dict(attributes=at, indices=add(np.array(I, 'u4'), 5125, 'SCALAR', target=34963), material=mi))
        meshes.append(dict(name=p.name, primitives=prims)); nodes.append(dict(name=p.name, mesh=len(meshes) - 1))
    js = dict(asset=dict(version='2.0', generator='two/tools/interior'), scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes,
              materials=[dict(name=m) for m in mats], accessors=accs, bufferViews=views, buffers=[dict(byteLength=pos)])
    j = json.dumps(js, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); b = b''.join(bufs)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(b))); f.write(struct.pack('<II', len(j), 0x4E4F534A) + j); f.write(struct.pack('<II', len(b), 0x004E4942) + b)
