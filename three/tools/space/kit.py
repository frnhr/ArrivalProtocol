"""Small modelling kit for spacecraft: real-world parts written straight to a mesh, UVs in metres, ambient occlusion baked to vertex colour."""
import sys, os, math
sys.path.insert(0, os.environ['BPYLIB'])
import bpy, numpy as np
from mathutils import Vector, Matrix
SCALE = dict(sc_panel=4, sc_mli=4, sc_foil=3.2, sc_metal=3, sc_dark=3, sc_rad=3, sc_solar=2.4, sc_nozzle=1, sc_window=1, sc_yellow=1, sc_decal=1, sc_red=1)
V = lambda *a: np.array(a, float)
unit = lambda a: a / max(np.linalg.norm(a), 1e-9)
def frame(d):
    d = unit(np.asarray(d, float)); u = V(0, 0, 1) if abs(d[2]) < .9 else V(0, 1, 0); s = unit(np.cross(u, d)); return d, s, np.cross(d, s)

class Kit:
    def __init__(s, seed=1): s.v, s.f, s.uv, s.m, s.sm, s.mats, s.empties, s.parts, s.rng = [], [], [], [], [], [], [], [], np.random.default_rng(seed); s.n = 0
    def add(s, vs, fs, uvs, mat, smooth=False):
        if mat not in s.mats: s.mats.append(mat)
        k = s.mats.index(mat); s.v.append(np.asarray(vs, float))
        for f, u in zip(fs, uvs): s.f.append([i + s.n for i in f]); s.uv.append(u); s.m.append(k); s.sm.append(smooth)
        s.n += len(vs)
    def quad(s, a, b, c, d, mat, uvs=None):
        k = SCALE[mat]; w, h = np.linalg.norm(b - a) / k, np.linalg.norm(d - a) / k; o = s.rng.random(2) if uvs is None else 0
        s.add([a, b, c, d], [[0, 1, 2, 3]], [uvs or [(o[0], o[1]), (o[0] + w, o[1]), (o[0] + w, o[1] + h), (o[0], o[1] + h)]], mat)
    def box(s, c, size, mat, d=(1, 0, 0), ch=0.0, up=None):
        X, Y, Z = frame(d); c = np.asarray(c, float); h = np.asarray(size, float) / 2; ch = min(ch, *(h * .45))
        P = lambda x, y, z: c + X * x + Y * y + Z * z
        ax = [(0, 1, 2), (1, 2, 0), (2, 0, 1)]
        for a, b, e in ax:
            for sg in (-1, 1):
                q = []
                for i, jj in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    p = [0, 0, 0]; p[a] = sg * h[a]; p[b] = i * (h[b] - ch); p[e] = jj * (h[e] - ch); q.append(P(*p))
                s.quad(*(q if sg > 0 else [q[1], q[0], q[3], q[2]]), mat)
        if ch:
            for a, b, e in ax:  # edges along a
                for i in (-1, 1):
                    for jj in (-1, 1):
                        r = []
                        for t, w in ((-1, 0), (1, 0), (1, 1), (-1, 1)):
                            p = [0, 0, 0]; p[a] = t * (h[a] - ch); p[b] = i * (h[b] - (ch if w else 0)); p[e] = jj * (h[e] - (0 if w else ch)); r.append(P(*p))
                        s.quad(*(r if i * jj < 0 else r[::-1]), mat)
            for i in (-1, 1):
                for jj in (-1, 1):
                    for k in (-1, 1):
                        t = [P(i * h[0], jj * (h[1] - ch), k * (h[2] - ch)), P(i * (h[0] - ch), jj * h[1], k * (h[2] - ch)), P(i * (h[0] - ch), jj * (h[1] - ch), k * h[2])]
                        s.add(t if i * jj * k > 0 else t[::-1], [[0, 1, 2]], [[(0, 0), (.03, 0), (0, .03)]], mat)
    def lathe(s, prof, mat, o=(0, 0, 0), d=(1, 0, 0), seg=32, sharp=28, inside=False, arc=None, uvfit=False, phase=0.0):
        """prof: [(along, radius)]; faces outward for profiles running along +d"""
        X, Y, Z = frame(d); o = np.asarray(o, float); k = SCALE[mat]; p = [np.array(q, float) for q in prof]; runs = [[p[0]]]
        for i in range(1, len(p)):
            runs[-1].append(p[i])
            if i < len(p) - 1:
                a, b = unit(p[i] - p[i - 1]), unit(p[i + 1] - p[i])
                if math.degrees(math.acos(np.clip(a @ b, -1, 1))) > sharp: runs.append([p[i]])
        R = max(q[1] for q in p); a0, a1 = arc or (0, 2 * math.pi); n = seg; rep = max(1, round((a1 - a0) * R / k)); ln = 0; L = sum(np.linalg.norm(p[i + 1] - p[i]) for i in range(len(p) - 1)); u0 = s.rng.random()
        for r in runs:
            vs, uvs, fs, fu = [], [], [], []; l = ln
            for i, q in enumerate(r):
                if i: l += np.linalg.norm(q - r[i - 1])
                for j in range(n + 1):
                    t = a0 + (a1 - a0) * j / n + phase; vs.append(o + X * q[0] + (Y * math.cos(t) + Z * math.sin(t)) * q[1]); uvs.append((j / n * rep + (0 if uvfit else u0), l / L if uvfit else l / k + u0))
            for i in range(len(r) - 1):
                for j in range(n):
                    a, b, c, e = i * (n + 1) + j, i * (n + 1) + j + 1, (i + 1) * (n + 1) + j + 1, (i + 1) * (n + 1) + j
                    f = [a, b, c, e]
                    if r[i][1] < 1e-6: f = [a, c, e]
                    elif r[i + 1][1] < 1e-6: f = [a, b, c]
                    if inside: f = f[::-1]
                    fs.append(f); fu.append([uvs[q] for q in f])
            ln = l; s.add(vs, fs, fu, mat, True)
    def tube(s, a, b, r, mat='sc_metal', seg=6, cap=False):
        a, b = np.asarray(a, float), np.asarray(b, float); L = np.linalg.norm(b - a)
        s.lathe(([(0, 0)] if cap else []) + [(0, r), (L, r)] + ([(L, 0)] if cap else []), mat, a, b - a, seg, 50)
    def pipe(s, pts, r, mat='sc_metal', seg=6):
        for a, b in zip(pts, pts[1:]): s.tube(a, b, r, mat, seg)
        for q in pts[1:-1]: s.ball(q, r * 1.25, mat, 6, 3)
    def ball(s, c, r, mat, seg=24, rings=12, d=(1, 0, 0)): s.lathe([(-r * math.cos(math.pi * i / rings), r * math.sin(math.pi * i / rings)) for i in range(rings + 1)], mat, c, d, seg, 60)
    def tank(s, a, b, r, mat, seg=36, dome=.55, bands=(), bandmat='sc_metal'):
        a, b = np.asarray(a, float), np.asarray(b, float); L = np.linalg.norm(b - a); q = [i / 6 * math.pi / 2 for i in range(7)]; h = r * dome
        n = max(2, int((L - 2 * h) / 1.6)); s.lathe([(h - h * math.cos(t), r * math.sin(t)) for t in q] + [(h + (L - 2 * h) * i / n, r) for i in range(1, n)] + [(L - h + h * math.sin(t), r * math.cos(t)) for t in q], mat, a, b - a, seg)
        for t in bands: s.ring(a + unit(b - a) * L * t, b - a, r + .05, .16, .09, bandmat, seg)
    def ring(s, c, d, r, w, h, mat='sc_metal', seg=36): s.lathe([(-w / 2, r - h), (-w / 2, r), (w / 2, r), (w / 2, r - h)], mat, c, d, seg)
    def truss(s, a, b, w, bays, r=.09, mat='sc_metal', w2=None, diag=True, seg=5):
        a, b = np.asarray(a, float), np.asarray(b, float); X, Y, Z = frame(b - a); w2 = w if w2 is None else w2
        c = lambda t, i: a + (b - a) * t + (Y * (-1, 1, 1, -1)[i] + Z * (-1, -1, 1, 1)[i]) * ((w + (w2 - w) * t) / 2)
        for i in range(4): s.tube(c(0, i), c(1, i), r, mat, 8)
        for k in range(bays + 1):
            for i in range(4):
                s.tube(c(k / bays, i), c(k / bays, (i + 1) % 4), r * .7, mat, seg); s.box(c(k / bays, i), (r * 3.4, r * 2.7, r * 2.7), mat, b - a)
                if diag and k < bays: s.tube(c(k / bays, i), c((k + 1) / bays, (i + (1 if k % 2 else 3)) % 4), r * .5, mat, seg)
    def bell(s, throat, d, rt, re, L, seg=40, mat='sc_nozzle'):
        """engine: chamber, turbopump clutter, regenerative bell with rings; throat position, d = exhaust direction"""
        o = np.asarray(throat, float); D, Y, Z = frame(d); N = 12; pr = [(L * (i / N), rt + (re - rt) * (i / N) ** .62) for i in range(N + 1)]
        s.lathe(pr, mat, o, d, seg, 60, uvfit=True); s.lathe([(x, q - .035) for x, q in pr], 'sc_dark', o, d, seg, 60, inside=True); s.lathe([(L, re - .035), (L, re)], mat, o, d, seg)
        for t in (.10, .34, .985): s.ring(o + D * L * t, d, rt + (re - rt) * t ** .62 + .035 * re, .045 * re + .03, .03 * re + .04, 'sc_metal', seg)
        s.lathe([(-rt * 3.6, 0), (-rt * 3.6, rt * 1.5), (-rt * 1.2, rt * 1.7), (0, rt)], 'sc_metal', o, d, 20); s.lathe([(-rt * 4.6, rt * .5), (-rt * 3.6, rt * .9)], 'sc_dark', o, d, 12)
        for a in (0.5, 2.6, 4.4):
            q = o + (Y * math.cos(a) + Z * math.sin(a)) * rt * 2.5; s.tank(q - D * rt * 3.2, q - D * rt * .3, rt * .55, 'sc_metal', 14); s.pipe([q - D * rt * .5, q + D * rt * .8, o + D * rt * 1.4 + (Y * math.cos(a) + Z * math.sin(a)) * rt * 1.4], rt * .16)
        for a in (1.6, 3.6, 5.6): s.tube(o - D * rt * 4 + (Y * math.cos(a) + Z * math.sin(a)) * rt * 3.2, o + D * rt * .2 + (Y * math.cos(a) + Z * math.sin(a)) * rt * 1.5, rt * .11)
    def rcs(s, c, out, fwd=(1, 0, 0), k=.35):
        c = np.asarray(c, float); O = unit(np.asarray(out, float)); F = unit(np.asarray(fwd, float)); S = np.cross(O, F)
        s.box(c + O * k * .5, (k * 1.5, k * 1.5, k), 'sc_panel', F, .04)
        for q in (F, -F, S, -S): s.lathe([(0, k * .12), (k * .8, k * .34)], 'sc_nozzle', c + O * k * .6 + q * k * .7, q + O * .25, 12, uvfit=True); s.lathe([(0, k * .1), (k * .8, k * .32)], 'sc_dark', c + O * k * .6 + q * k * .7, q + O * .25, 12, inside=True)
    def dish(s, c, d, r, mat='sc_mli'):
        c = np.asarray(c, float); D, Y, Z = frame(d); p = [(r * .42 * (i / 7) ** 2, r * i / 7) for i in range(8)]
        s.lathe(p, mat, c, d, 32, 60, inside=True); s.lathe([(x - .04, q) for x, q in p], 'sc_dark', c, d, 32, 60)
        for a in (0, 2.09, 4.19): s.tube(c + D * r * .28 + (Y * math.cos(a) + Z * math.sin(a)) * r * .8, c + D * r * .95, .025, 'sc_metal', 4)
        s.lathe([(r * .88, .05), (r * .94, .16), (r * 1.02, .16), (r * 1.02, 0)], 'sc_panel', c, d, 12)
    def panel(s, o, du, dv, n, m, gap=.12, th=.07, mat='sc_rad', back=None, rail=True):
        """deployed panels: n by m leaves with frames and hinges; o corner, du/dv full extents"""
        o, du, dv = (np.asarray(q, float) for q in (o, du, dv)); U, W = unit(du), unit(dv); N = np.cross(U, W); lu, lv = np.linalg.norm(du) / n, np.linalg.norm(dv) / m
        for i in range(n):
            for j in range(m):
                c = o + U * lu * (i + .5) + W * lv * (j + .5); a, b = (lu - gap) / 2, (lv - gap) / 2
                Q = [c - U * a - W * b, c + U * a - W * b, c + U * a + W * b, c - U * a + W * b]; k = max(1, int(lu / 4)); kk = max(1, int(lv / 4))
                for sg, mt in ((1, mat), (-1, back or mat)):
                    for x in range(k):
                        for y in range(kk):
                            q = [c + U * a * (2 * (x + e) / k - 1) + W * b * (2 * (y + f) / kk - 1) + N * sg * th / 2 for e, f in ((0, 0), (1, 0), (1, 1), (0, 1))]; sc = SCALE[mt]
                            uv = [((q0 - o) @ U / sc, (q0 - o) @ W / sc) for q0 in q]; s.add(q if sg > 0 else q[::-1], [[0, 1, 2, 3]], [uv if sg > 0 else uv[::-1]], mt)
                for x in range(4): s.box((Q[x] + Q[(x + 1) % 4]) / 2, (np.linalg.norm(Q[(x + 1) % 4] - Q[x]) + .05, .07, th * 1.9), 'sc_metal', Q[(x + 1) % 4] - Q[x])
                if j: 
                    for t in (-.6, .6): s.tube(c - W * lv / 2 + U * a * t - U * .15, c - W * lv / 2 + U * a * t + U * .15, .07, 'sc_dark', 8, True)
    def rail(s, pts, off, mat='sc_yellow'):
        off = np.asarray(off, float); s.pipe([np.asarray(p, float) + off for p in pts], .022, mat, 5)
        for p in pts: s.tube(p, np.asarray(p, float) + off, .02, mat, 4)
    def window(s, c, d, r=.24):
        s.lathe([(-.02, r * 1.75), (.08, r * 1.6), (.08, r * 1.12), (.015, r)], 'sc_metal', c, d, 20); s.lathe([(.02, r), (.02, 0)], 'sc_window', c, d, 20)
    def plate(s, o, d, r, a, w, h, mat='sc_panel', seg=8):
        s.lathe([(-w / 2, r), (-w / 2, r + .035), (w / 2, r + .035), (w / 2, r)], mat, o, d, seg, 28, arc=(a - h / r / 2, a + h / r / 2))
    def decal(s, o, d, r, a, w, h, rect, flip=False, seg=8):
        """marking wrapped on a cylinder about axis d at angle a; text runs along d"""
        X, Y, Z = frame(d); o = np.asarray(o, float); da = h / r; u0, v0, u1, v1 = rect
        for i in range(seg):
            t0, t1 = a - da / 2 + da * i / seg, a - da / 2 + da * (i + 1) / seg; P = lambda x, t: o + X * x + (Y * math.cos(t) + Z * math.sin(t)) * (r + .012); f0, f1 = i / seg, (i + 1) / seg
            q = [P(-w / 2, t0), P(-w / 2, t1), P(w / 2, t1), P(w / 2, t0)]; vv = lambda f: v1 + (v0 - v1) * f
            uv = [(u0, vv(f0)), (u0, vv(f1)), (u1, vv(f1)), (u1, vv(f0))] if flip else [(u1, v0 + (v1 - v0) * f0), (u1, v0 + (v1 - v0) * f1), (u0, v0 + (v1 - v0) * f1), (u0, v0 + (v1 - v0) * f0)]
            s.add(q, [[0, 1, 2, 3]][::1], [uv], 'sc_decal', True)
    def empty(s, name, p, d=(1, 0, 0)): s.empties.append((name, np.asarray(p, float), np.asarray(d, float)))
    def gateway(s, names, at, d=(1, 0, 0), axis='z', ratio=1.0, scale=1.0, roll=0.0): s.parts.append((names, at, d, axis, ratio, scale, roll))

RECT = lambda x0, y0, x1, y1: (x0 / 1024, 1 - y1 / 1024, x1 / 1024, 1 - y0 / 1024)

def load_gateway(path):
    bpy.ops.import_scene.gltf(filepath=path)
    for m in bpy.data.materials: m.name = 'gw_' + m.name.replace('.', '_')

def finish(kit, name, out, soot=None, samples=48, extra=(), grime=.35):
    me = bpy.data.meshes.new(name); objs = list(extra)
    if kit.n:
        vs = np.concatenate(kit.v); me.from_pydata(vs.tolist(), [], kit.f); me.uv_layers.new(name='UVMap'); me.uv_layers[0].data.foreach_set('uv', np.array([c for u in kit.uv for q in u for c in q], np.float32))
        for m in kit.mats: me.materials.append(bpy.data.materials.get(m) or bpy.data.materials.new(m))
        uv = np.zeros(len(me.loops) * 2, np.float32); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
        pk = np.repeat(np.array([kit.mats[q] != 'sc_decal' for q in kit.m]), [len(f) for f in kit.f]); uv[pk] = uv[pk] / 64 + .25  # packed for 16-bit storage; the loader sets repeat = 64
        me.uv_layers[0].data.foreach_set('uv', uv.ravel()); me.polygons.foreach_set('material_index', np.array(kit.m, np.int32)); me.polygons.foreach_set('use_smooth', np.array(kit.sm, bool)); me.validate(); me.update()
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); objs.append(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    for o in objs:
        if o.data.uv_layers: o.data.uv_layers[0].name = 'UVMap'
        for l in list(o.data.uv_layers)[1:]: o.data.uv_layers.remove(l)
        for c in list(o.data.color_attributes): o.data.color_attributes.remove(c)
    bpy.context.view_layer.objects.active = objs[-1]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; me = o.data; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mod = o.modifiers.new('t', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t')
    ca = me.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER'); me.color_attributes.active_color = ca
    for m in me.materials:
        if not m.node_tree: m.use_nodes = True
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.render.threads_mode = 'FIXED'; sc.render.threads = 2; sc.cycles.use_denoising = False
    if not sc.world: sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = 6.0
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    ca = me.color_attributes['Color']; n = len(ca.data); c = np.zeros(n * 4, np.float32); ca.data.foreach_get('color', c); c = c.reshape(-1, 4); ao = c[:, 0].copy()
    # average corners that share a position and direction: kills bake noise
    li = np.zeros(n, np.int32); me.loops.foreach_get('vertex_index', li); co = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); sm = np.zeros(len(me.vertices)); ct = np.zeros(len(me.vertices)); np.add.at(sm, li, ao); np.add.at(ct, li, 1); av = sm / np.maximum(ct, 1)
    p = co[li]; a = np.clip(av[li], 0.04, 1); g = np.ones(n)
    if soot is not None: g *= soot(p)
    r2 = np.random.default_rng(3); k = r2.normal(size=(14, 3)) * .5; ph = r2.random(14) * 6.28; w = np.sin(p @ k.T + ph).sum(1) / 3.7; g *= 1 - .09 * np.clip(w, 0, 1.5)
    g *= 1 - grime * (1 - a) ** 1.3
    c[:, 0] = a; c[:, 1] = np.clip(g, 0, 1); c[:, 2] = 1; c[:, 3] = 1; ca.data.foreach_set('color', c.ravel())
    for nm, q, d in kit.empties:
        e = bpy.data.objects.new(nm, None); X, Y, Z = frame(d); e.matrix_world = Matrix(((X[0], Y[0], Z[0], q[0]), (X[1], Y[1], Z[1], q[1]), (X[2], Y[2], Z[2], q[2]), (0, 0, 0, 1))); bpy.context.collection.objects.link(e); e.select_set(True)
    o.select_set(True); tr = len(me.polygons)
    for m in me.materials: m.use_backface_culling = True
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_image_format='NONE', export_vertex_color='ACTIVE', export_tangents=False, export_animations=False, export_extras=False)
    print('SHIP', name, 'tris', tr, 'verts', len(me.vertices), 'mats', len(me.materials), 'size', [round(float(q), 1) for q in co.max(0) - co.min(0)], flush=True)
