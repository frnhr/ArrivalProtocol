"""Satellites, the depot, the ground dish and the cargo bay. BPYLIB=<bpy dir> sats.py <out dir> [name]...   Forward +X, up +Z here (+Y in glTF).
Moving parts are nodes of their own: track_L/R (turn to the Sun), wing_L0.. (leaves, hinged), dish_az > dish_el, door_a/b, container, up_* (things bought later)."""
import sys, math, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit as K
from kit import *
OUT = sys.argv[1]; FINE = 1.0

class Model:
    def __init__(s, fine=2.4):
        for k in BASE: K.SCALE[k] = BASE[k] / fine
        s.parts = {}; s.order = []; s.body = s.part('body', (0, 0, 0))
    def part(s, name, at, parent=None, seed=1):
        k = Kit(seed + len(s.order)); s.parts[name] = (k, V(*at), parent); s.order.append(name); return k
    def save(s, name, grime=.4, samples=40, dist=1.6):
        bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.render.threads_mode = 'FIXED'; sc.render.threads = 2; sc.cycles.use_denoising = False
        if not sc.world: sc.world = bpy.data.worlds.new('w')
        sc.world.light_settings.distance = dist; obj = {}; tris = 0
        for n in s.order:
            k, at, par = s.parts[n]; me = bpy.data.meshes.new(n); me.from_pydata(np.concatenate(k.v).tolist() if k.n else [], [], k.f); 
            if k.n:
                me.uv_layers.new(name='UVMap')
                for m in k.mats: me.materials.append(bpy.data.materials.get(m) or bpy.data.materials.new(m))
                uv = np.array([c for u in k.uv for q in u for c in q], np.float32).reshape(-1, 2); pk = np.repeat(np.array([k.mats[q] != 'sc_decal' for q in k.m]), [len(f) for f in k.f]); uv[pk] = uv[pk] / 64 + .25
                me.uv_layers[0].data.foreach_set('uv', uv.ravel()); me.polygons.foreach_set('material_index', np.array(k.m, np.int32)); me.polygons.foreach_set('use_smooth', np.array(k.sm, bool)); me.update()
            o = bpy.data.objects.new(n, me); bpy.context.collection.objects.link(o); o.location = Vector(at); obj[n] = o
            if par: o.parent = obj[par]
        bpy.context.view_layer.update()
        for n in s.order:
            k = s.parts[n][0]; o = obj[n]; me = o.data
            if not k.n: continue
            bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; o.modifiers.new('t', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t'); tris += len(me.polygons)
            ca = me.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER'); me.color_attributes.active_color = ca
            for m in me.materials:
                if not m.node_tree: m.use_nodes = True
            bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
            ca = me.color_attributes['Color']; c = np.zeros(len(ca.data) * 4, np.float32); ca.data.foreach_get('color', c); c = c.reshape(-1, 4); li = np.zeros(len(c), np.int32); me.loops.foreach_get('vertex_index', li); sm = np.zeros(len(me.vertices)); ct = sm.copy(); np.add.at(sm, li, c[:, 0]); np.add.at(ct, li, 1)
            a = np.clip((sm / np.maximum(ct, 1))[li], .05, 1); c[:, 0] = a; c[:, 1] = 1 - grime * (1 - a) ** 1.3; c[:, 2:] = 1; ca.data.foreach_set('color', c.ravel())
            for nm, q, d in [*k.empties, (f'keep_{n}', V(0, 0, 0), V(1, 0, 0))]:  # a child on every part: quantising then leaves its hinge alone
                e = bpy.data.objects.new(nm, None); X, Y, Z = frame(d); e.parent = o; e.matrix_local = Matrix(((X[0], Y[0], Z[0], q[0]), (X[1], Y[1], Z[1], q[1]), (X[2], Y[2], Z[2], q[2]), (0, 0, 0, 1))); bpy.context.collection.objects.link(e)
        for m in bpy.data.materials: m.use_backface_culling = True
        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB', use_selection=True, export_yup=True, export_image_format='NONE', export_vertex_color='ACTIVE', export_tangents=False, export_animations=False, export_extras=False)
        print('SAT', name, tris, 'tris', os.path.getsize(f'{OUT}/{name}.glb') // 1024, 'KB', flush=True)
BASE = dict(K.SCALE)
AX = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)]

def leaf(k, lx, ly, s, cells=(4, 3), back='sc_dark'):
    """one solar leaf from its hinge at the origin along s*Y; cells face +Z"""
    y0, y1 = .05, ly - .03; h = .018; X = V(lx / 2, 0, 0)
    a, b, c, d = V(-lx / 2, s * y0, h), V(lx / 2, s * y0, h), V(lx / 2, s * y1, h), V(-lx / 2, s * y1, h); dn = V(0, 0, -2 * h); sc = K.SCALE['sc_solar']; uv = [((p[0] + 9) / sc, (p[1] + 9) / sc) for p in (a, b, c, d)]
    if s > 0: k.quad(a, b, c, d, 'sc_solar', uv); k.quad(d + dn, c + dn, b + dn, a + dn, back)
    else: k.quad(b, a, d, c, 'sc_solar', [uv[1], uv[0], uv[3], uv[2]]); k.quad(a + dn, b + dn, c + dn, d + dn, back)
    for y in (y0, y1): k.box((0, s * y, 0), (lx + .03, .035, .06), 'sc_metal')
    for x in (-lx / 2, lx / 2): k.box((x, s * (y0 + y1) / 2, 0), (.03, y1 - y0, .055), 'sc_metal')
    for i in range(1, cells[0]): k.box((-lx / 2 + lx * i / cells[0], s * (y0 + y1) / 2, h + .003), (.012, y1 - y0, .006), 'sc_metal')
    for i in range(1, cells[1]): k.box((0, s * (y0 + (y1 - y0) * i / cells[1]), h + .003), (lx, .010, .006), 'sc_metal')
    for x in (-.36, .36): k.tube((x * lx - .07, s * .02, 0), (x * lx + .07, s * .02, 0), .035, 'sc_dark', 10, True); k.box((x * lx, s * (y0 + y1) / 2, -.04), (.05, y1 - y0, .035), 'sc_metal')
    k.pipe([(lx * .1, s * .02, -.05), (lx * .16, s * ly * .5, -.05), (lx * .1, s * (ly - .05), -.05)], .012, 'sc_dark', 5)
def wings(m, y, z, lx, ly, n, boom=.7, extra=0):
    for s, side in ((1, 'L'), (-1, 'R')):
        t = m.part(f'track_{side}', (0, s * y, z), 'body'); t.lathe([(0, 0), (0, .16), (.16, .16), (.2, .10), (.2, 0)], 'sc_metal', (0, 0, 0), (0, s, 0), 20)
        k = m.part(f'wing_{side}0', (0, .2 * s, 0), f'track_{side}'); a = lx * .36
        k.tube((0, 0, 0), (0, s * boom * .4, 0), .045, 'sc_metal', 10); k.tube((0, s * boom * .4, 0), (a, s * boom, 0), .03, 'sc_metal', 8); k.tube((0, s * boom * .4, 0), (-a, s * boom, 0), .03, 'sc_metal', 8); k.tube((-a, s * boom, 0), (a, s * boom, 0), .025, 'sc_metal', 8); k.ball((0, s * boom * .4, 0), .06, 'sc_dark', 12, 6)
        for i in range(1, n + extra + 1):
            q = m.part(f'wing_{side}{i}' if i <= n else f'up_panels_{side}{i}', (0, s * (boom if i == 1 else ly), 0), f'wing_{side}{i - 1}' if i <= n + 1 else f'up_panels_{side}{i - 1}'); leaf(q, lx, ly, s)
            if i == n: q.empty('tip_red' if s > 0 else 'tip_green', (0, s * (ly + .02), .05), (0, s, 0))
def face(k, c, n, u, w, h, count, seed, mats=('sc_panel', 'sc_dark', 'sc_foil', 'sc_metal', 'sc_mli'), big=1.0):
    """equipment on one side of a body: boxes, lids, connectors and the cables between them"""
    r = np.random.default_rng(seed); n, u = unit(V(*n)), unit(V(*u)); v = np.cross(n, u); c = V(*c); spots = []
    for i in range(count * 6):
        if len(spots) >= count: break
        a, b = (.16 + .3 * r.random()) * big, (.12 + .22 * r.random()) * big; x, y = (r.random() - .5) * (w - a), (r.random() - .5) * (h - b)
        if any(abs(x - q[0]) < (a + q[2]) / 2 + .04 and abs(y - q[1]) < (b + q[3]) / 2 + .04 for q in spots): continue
        t = .04 + .13 * r.random() * big; spots.append((x, y, a, b, t)); p = c + u * x + v * y; mt = mats[int(r.integers(len(mats)))]; X, Y, Z = frame(u); up = abs(Y @ n) > .5; k.box(p + n * t / 2, (a, t, b) if up else (a, b, t), mt, u, .015)
        for e in (-.42, .42): k.box(p + u * a * e + n * (t + .008), (.03, .02, b * .9) if up else (.03, b * .9, .02), 'sc_metal', u)
        if i % 2: k.tube(p + n * t, p + n * (t + .05), .025, 'sc_metal', 8, True)
    for q, z in zip(spots, spots[1:]):
        A, B = c + u * q[0] + v * (q[1] + q[3] / 2), c + u * z[0] + v * (z[1] - z[3] / 2); L = .035; k.pipe([A + n * L, (A + B) / 2 + n * L * 1.6, B + n * L], .011, 'sc_dark', 5)
def bus(k, size, mats, ring=True):
    """a body with a different skin on every side: tapes along the edges, standing off a hair"""
    x, y, z = (q / 2 for q in size); k.box((0, 0, 0), (size[0] - .02, size[1] - .02, size[2] - .02), 'sc_dark', ch=.03)
    for (n, u, w, h), m in zip((((1, 0, 0), (0, 1, 0), size[1], size[2]), ((-1, 0, 0), (0, 1, 0), size[1], size[2]), ((0, 1, 0), (1, 0, 0), size[0], size[2]), ((0, -1, 0), (1, 0, 0), size[0], size[2]), ((0, 0, 1), (1, 0, 0), size[0], size[1]), ((0, 0, -1), (1, 0, 0), size[0], size[1])), mats):
        n, u = V(*n), V(*u); v = np.cross(n, u); c = n * V(x, y, z) + n * .004; a, b = w / 2 - .045, h / 2 - .045; k.quad(c - u * a - v * b, c + u * a - v * b, c + u * a + v * b, c - u * a + v * b, m)
    for i in range(3):
        for sa in (-1, 1):
            for sb in (-1, 1):
                p, j, l = V(0, 0, 0), (i + 1) % 3, (i + 2) % 3; p[j] = sa * size[j] / 2; p[l] = sb * size[l] / 2; e = [.05] * 3; e[i] = size[i] + .05; k.box(p, e, 'sc_metal')
    if ring: k.lathe([(0, .62), (.05, .66), (.2, .66), (.22, .7), (.27, .7), (.27, .6), (.05, .56)], 'sc_metal', (-x, 0, 0), (-1, 0, 0), 40)
def barrel(k, c, d, r, L, m='sc_mli'):
    k.lathe([(0, r), (L, r), (L, r * .84)], m, c, d, 24); k.lathe([(L, r * .84), (L * .25, r * .8), (L * .25, 0)], 'sc_dark', c, d, 24); D = unit(V(*d)); k.ring(V(*c) + D * L * .97, d, r * 1.06, .03, .03, 'sc_metal', 24); k.lathe([(0, r * .78), (.012, 0)], 'sc_window' if r < 0 else 'sc_metal', V(*c) + D * L * .27, d, 20)
def gimbal(m, name, at, r, parent='body', mast=.35, mat='sc_mli'):
    """dish on a two-axis mount; looks along +X"""
    a = m.part(f'{name}_az', at, parent); a.lathe([(0, .13), (.1, .13), (.14, .09), (mast, .07), (mast, 0)], 'sc_metal', (0, 0, 0), (0, 0, 1), 18); a.box((0, 0, mast), (.16, .3, .13), 'sc_dark', ch=.02)
    for s in (1, -1): a.box((.02, s * .16, mast + .1), (.12, .05, .26), 'sc_metal', ch=.01)
    e = m.part(f'{name}_el', (0, 0, mast + .16), f'{name}_az'); e.tube((0, -.2, 0), (0, .2, 0), .05, 'sc_metal', 12, True); e.lathe([(0, .16), (.14, .2), (.16, .1)], 'sc_dark', (.03, 0, 0), (1, 0, 0), 16)
    c = V(.18, 0, 0); p = [(r * .42 * (i / 10) ** 2, r * i / 10) for i in range(11)]; e.lathe(p, mat, c, (1, 0, 0), 48, 60, inside=True); e.lathe([(x - .025, q) for x, q in p], 'sc_dark', c, (1, 0, 0), 48, 60); e.ring(c + V(r * .42 - .012, 0, 0), (1, 0, 0), r + .015, .05, .03, 'sc_metal', 48)
    for t in range(8): u = V(0, math.cos(t * math.pi / 4), math.sin(t * math.pi / 4)); e.pipe([c + V(-.03 + r * .42 * q * q, 0, 0) + u * r * q for q in (.18, .45, .72, .97)], .016, 'sc_metal', 5)
    for t in (.5, 2.6, 4.7): u = V(0, math.cos(t), math.sin(t)); e.tube(c + V(r * .30, 0, 0) + u * r * .84, c + V(r * .86, 0, 0) + u * .07, .014, 'sc_metal', 5)
    e.lathe([(r * .80, .0), (r * .80, .05), (r * .84, .13 * min(1, r)), (r * .92, .13 * min(1, r)), (r * .94, 0)], 'sc_panel', c, (1, 0, 0), 20); e.tube(c, c + V(r * .3, 0, 0), .035, 'sc_metal', 10, True); return e
def whips(k, x, y, z, L=1.1): k.tube((x, y, z), (x + .1, y * 1.15, z + L), .012, 'sc_metal', 5); k.box((x, y, z), (.07, .07, .08), 'sc_dark', ch=.01)
def lights(k, x, y, z): k.empty('nav_white', (-x - .3, 0, z * .7), (-1, 0, .2)); k.empty('nav_red', (x * .6, y + .03, z * .75), (0, 1, 0)); k.empty('nav_green', (x * .6, -y - .03, z * .75), (0, -1, 0)); k.empty('strobe_top', (-x * .6, 0, z + .12), (0, 0, 1)); k.empty('flood_1', (x + .35, .4, z + .35), (-.8, -.1, -.75)); k.tube((x - .05, .4, z), (x + .32, .4, z + .33), .018); k.box((x + .35, .4, z + .37), (.12, .16, .08), 'sc_dark', (-.8, -.1, -.75), .01)

def gateway_sat():
    m = Model(2.6); k = m.body; S = (2.3, 1.7, 1.9); bus(k, S, ('sc_foil', 'sc_foil', 'sc_foil', 'sc_mli', 'sc_foil', 'sc_foil'))
    face(k, (0, .86, 0), (0, 1, 0), (1, 0, 0), 2.0, 1.6, 9, 3); face(k, (0, -.86, 0), (0, -1, 0), (1, 0, 0), 2.0, 1.6, 8, 8); face(k, (0, 0, -.96), (0, 0, -1), (1, 0, 0), 2.0, 1.4, 7, 5); face(k, (-.3, 0, .96), (0, 0, 1), (1, 0, 0), 1.3, 1.3, 5, 9)
    # a second owner's repairs: a white plate, a patch of another blanket
    k.box((.2, -.87, -.35), (.9, .03, .55), 'sc_panel', ch=.01); k.box((1.17, .3, -.2), (.04, .8, .9), 'sc_mli', ch=.01); k.box((1.2, -.45, .35), (.1, .5, .5), 'sc_panel', ch=.02)
    barrel(k, (1.15, -.42, -.45), (1, 0, 0), .2, .5, 'sc_dark'); barrel(k, (.7, .45, .95), (.5, .3, .8), .1, .34); barrel(k, (.45, .45, .95), (-.1, .5, .8), .1, .34)
    for y in (-.6, .6): k.rcs((-1.0, y * 1.35, -.8), (-.3, y, -.5), k=.13); k.rcs((-1.0, y * 1.35, .8), (-.3, y, .5), k=.13)
    k.bell((-1.42, 0, 0), (-1, 0, 0), .05, .21, .5, 28); k.ball((-1.25, .42, -.1), .2, 'sc_metal', 20, 10); k.ball((-1.25, -.42, .1), .2, 'sc_foil', 20, 10); k.empty('engine_1', (-1.95, 0, 0), (-1, 0, 0))
    whips(k, -.95, .7, .95, 1.3); whips(k, -.95, -.7, .95, .9); k.tube((.9, -.75, -.95), (1.3, -1.0, -1.9), .015); k.lathe([(0, .02), (.06, .1), (.5, .07), (.52, 0)], 'sc_panel', (1.25, -.98, -1.8), (.3, -.2, -.9), 12)
    lights(k, 1.15, .85, .95); k.empty('dock_main', (1.3, 0, -.1), (1, 0, 0)); k.empty('cam_hull', (.9, .6, 1.2), (1, 0, 0))
    wings(m, .87, .15, 1.75, 1.5, 3, .75, 2); gimbal(m, 'dish', (.25, 0, .97), .82); e = gimbal(m, 'up_dish', (.25, 0, .97), 1.5, mast=.55)
    q = m.part('up_tank', (0, 0, 0), 'body')
    for s in (1, -1): q.tank((-.75, s * .5, -1.32), (.75, s * .5, -1.32), .33, 'sc_mli' if s > 0 else 'sc_foil', 28, .8, (.25, .75)); q.pipe([(-.78, s * .5, -1.32), (-1.0, s * .4, -1.2), (-1.1, s * .3, -.95)], .025)
    for x in (-.4, .4): q.box((x, 0, -1.05), (.08, 1.3, .2), 'sc_metal', ch=.01)
    q = m.part('up_bank', (0, -.86, -.1), 'body'); q.box((-.45, -.24, .1), (1.0, .46, 1.2), 'sc_panel', ch=.03)
    for i in range(9): q.box((-.45 - .4 + i * .1, -.52, .1), (.018, .14, 1.05), 'sc_metal')
    q = m.part('up_radar', (1.0, .3, -.95), 'body'); q.pipe([(0, 0, 0), (.3, .1, -.45), (.55, .1, -.6)], .035); q.box((.62, .1, -.62), (.07, 1.5, .62), 'sc_panel', (.92, 0, -.35), .01)
    for i in range(12): q.box((.665, .1 - .68 + i * .124, -.635), (.02, .1, .54), 'sc_dark', (.92, 0, -.35))
    q = m.part('up_cpu', (-.2, .86, .45), 'body'); q.box((0, .12, 0), (.9, .22, .5), 'sc_dark', ch=.02); 
    for i in range(7): q.box((-.36 + i * .12, .27, 0), (.02, .1, .46), 'sc_metal')
    m.save('sat_gateway')
def relay_sat():
    m = Model(2.6); k = m.body; bus(k, (1.7, 1.6, 2.4), ('sc_foil', 'sc_dark', 'sc_mli', 'sc_mli', 'sc_foil', 'sc_panel')); face(k, (.86, 0, -.35), (1, 0, 0), (0, 1, 0), 1.4, 1.2, 6, 2); face(k, (0, .81, -.5), (0, 1, 0), (1, 0, 0), 1.4, 1.2, 6, 4); face(k, (0, -.81, -.5), (0, -1, 0), (1, 0, 0), 1.4, 1.2, 6, 14); face(k, (-.86, 0, 0), (-1, 0, 0), (0, 0, 1), 2, .5, 3, 6)
    for i, (x, y) in enumerate(((.45, .4), (.45, -.4), (-.4, .42), (-.4, -.42))): k.lathe([(0, .06), (.35, .17), (.35, .15)], 'sc_metal', (x, y, -1.2), (0, 0, -1), 20); k.lathe([(0, .05), (.35, .15)], 'sc_dark', (x, y, -1.2), (0, 0, -1), 20, inside=True)
    for y in (-.6, .6): k.rcs((-.8, y * 1.25, 1.1), (-.3, y, .5), k=.12); k.rcs((-.8, y * 1.25, -1.1), (-.3, y, -.5), k=.12)
    whips(k, -.6, .5, 1.2, .9); barrel(k, (.55, -.5, 1.2), (.4, -.3, .8), .1, .36); lights(k, .85, .8, 1.2); k.empty('dock_main', (.95, 0, -.6), (1, 0, 0))
    wings(m, .82, .1, 1.7, 1.75, 4, .9); gimbal(m, 'dish', (.1, 0, 1.2), 1.15, mast=.6)
    for s in (1, -1):  # fixed side reflectors on arms
        k.pipe([(.6, s * .7, -1.1), (1.0, s * 1.2, -1.5), (1.15, s * 1.5, -1.45)], .04); k.dish((1.2, s * 1.55, -1.4), (.9, s * .25, .35), .62, 'sc_panel' if s > 0 else 'sc_mli')
    m.save('sat_relay')
def weather_sat():
    m = Model(2.6); k = m.body; bus(k, (3.0, 1.5, 1.5), ('sc_mli', 'sc_mli', 'sc_foil', 'sc_mli', 'sc_mli', 'sc_foil')); face(k, (-.5, .76, 0), (0, 1, 0), (1, 0, 0), 1.7, 1.2, 7, 21); face(k, (-.4, 0, .76), (0, 0, 1), (1, 0, 0), 1.9, 1.2, 6, 22); face(k, (0, -.76, .3), (0, -1, 0), (1, 0, 0), 2.6, .7, 6, 23); face(k, (0, 0, -.76), (0, 0, -1), (1, 0, 0), 2.4, 1.1, 4, 24)
    barrel(k, (.9, -.2, -.75), (0, 0, -1), .42, .9, 'sc_foil'); barrel(k, (.05, .35, -.75), (0, 0, -1), .2, .5); barrel(k, (.05, -.4, -.75), (0, 0, -1), .16, .4, 'sc_dark'); k.box((-.8, 0, -.95), (.8, .9, .4), 'sc_panel', ch=.03)
    k.box((1.55, 0, .1), (.1, 1.2, .9), 'sc_rad'); k.truss((1.5, .3, .6), (4.4, .3, 1.9), .16, 9, .012, 'sc_metal'); k.box((4.45, .3, 1.92), (.16, .16, .3), 'sc_foil', ch=.02)
    r = m.part('spin', (-.7, 0, .76), 'body'); r.lathe([(0, .3), (.2, .3), (.24, .2), (.5, .16), (.5, 0)], 'sc_metal', (0, 0, 0), (0, 0, 1), 24); r.dish((0, 0, .75), (.75, 0, .6), .62, 'sc_panel'); r.box((-.2, 0, .6), (.35, .4, .4), 'sc_mli', ch=.02)  # radiometer
    for y in (-.5, .5): k.rcs((-1.45, y * 1.4, -.6), (-.4, y, -.5), k=.13); k.rcs((1.4, y * 1.4, .6), (.4, y, .5), k=.13)
    whips(k, 1.2, -.5, .75, 1.0); lights(k, 1.5, .75, .75); k.empty('dock_main', (1.7, 0, 0), (1, 0, 0)); wings(m, .77, 0, 1.9, 1.35, 4, .8); gimbal(m, 'dish', (.75, 0, .76), .55, mast=.3); m.save('sat_weather')
def depot():
    m = Model(1.3); k = m.body; k.truss((-16, 0, 0), (16, 0, 0), 2.2, 14, .07); k.tube((-16, 0, .2), (16, 0, .2), .22, 'sc_mli', 12)
    for i, (x, m1, m2) in enumerate(((-9.5, 'sc_mli', 'sc_foil'), (-1.5, 'sc_foil', 'sc_mli'), (6.5, 'sc_mli', 'sc_mli'))):
        for s, mt in ((1, m1), (-1, m2)):
            if (i, s) == (2, -1): continue
            k.tank((x - 3.4, 0, s * 3.6), (x + 3.4, 0, s * 3.6), 2.15, mt, 44, .7, (.14, .38, .62, .86))
            for e in (-2, 2): k.tube((x + e, .9, s * 1.1), (x + e, 1.3, s * 2.0), .07); k.tube((x + e, -.9, s * 1.1), (x + e, -1.3, s * 2.0), .07)
            k.pipe([(x + 3.4, 0, s * 3.6), (x + 3.9, 0, s * 3.2), (x + 3.9, 0, s * 1.1)], .09, 'sc_metal', 8); k.rail([(x - 2.5, .9 * 1, s * 5.58), (x, .9, s * 5.58), (x + 2.5, .9, s * 5.58)], (0, 0, s * .14))
    k.lathe([(0, 1.2), (.5, 1.9), (5.2, 1.9), (5.8, 1.1), (6.2, 1.1), (6.2, .8), (5.7, .75)], 'sc_panel', (15.5, 0, 0), (1, 0, 0), 40); k.lathe([(1.6, 1.93), (3.0, 1.93)], 'sc_mli', (15.5, 0, 0), (1, 0, 0), 40)
    for t in (.7, 1.6, 3.0, 5.0): k.ring((15.5 + t, 0, 0), (1, 0, 0), 1.98, .12, .1, 'sc_metal', 40)
    for a in (.5, 1.1, 2.1, 2.7): k.window((19.6, math.cos(a) * 1.9, math.sin(a) * 1.9), (0, math.cos(a), math.sin(a)), .17)
    for a in (1.0, 2.2, -.9): k.window((17.9, math.cos(a) * 1.93, math.sin(a) * 1.93), (0, math.cos(a), math.sin(a)), .15)
    k.empty('dock_main', (21.75, 0, 0), (1, 0, 0)); k.empty('dock_2', (6.5, 0, -2.4), (0, 0, -1)); k.lathe([(0, .7), (.9, .9), (1.2, .9), (1.2, .6)], 'sc_metal', (6.5, 0, -1.2), (0, 0, -1), 28)
    face(k, (12.6, 0, 1.1), (0, 0, 1), (1, 0, 0), 5, 2, 7, 31, big=2.4); face(k, (12.6, 0, -1.1), (0, 0, -1), (1, 0, 0), 5, 2, 7, 32, big=2.4); face(k, (-14.2, 0, 1.1), (0, 0, 1), (1, 0, 0), 3, 2, 5, 33, big=2.4)
    for s in (1, -1): k.panel((-15.5, s * 1.6, 0), (3.6, 0, 0), (0, s * 7, 0), 2, 3, .08, .05)
    k.pipe([(10, 1.2, 1.2), (10.5, 3.2, 3.2), (14, 5.6, 3.0), (17, 6.2, 1.8)], .16, 'sc_yellow', 10); k.lathe([(0, .3), (.6, .2)], 'sc_metal', (17, 6.2, 1.8), (.9, .1, -.4), 16)
    for p in ((10.5, 3.2, 3.2), (14, 5.6, 3.0)): k.ball(p, .27, 'sc_dark', 14, 7)
    k.empty('nav_red', (15, 1.5, 1.2), (0, 1, 0)); k.empty('nav_green', (15, -1.5, 1.2), (0, -1, 0)); k.empty('nav_white', (-16.3, 0, .4), (-1, 0, 0)); k.empty('strobe_top', (-1.5, 0, 6.0), (0, 0, 1)); k.empty('strobe_bottom', (-1.5, 0, -6.0), (0, 0, -1)); k.empty('flood_1', (11.2, 1.4, 1.6), (-1, .1, .5)); k.empty('flood_2', (14.8, -1.6, 1.8), (.8, .1, -.5))
    wings(m, 1.25, 0, 5.4, 4.2, 4, 2.6); gimbal(m, 'dish', (13.8, 0, 1.5), 1.7, mast=1.2); m.save('depot', dist=4)
def ground_dish():
    m = Model(1.0); k = m.body; k.lathe([(0, 5.4), (1.0, 5.2), (1.0, 0)], 'sc_rad', (0, 0, 0), (0, 0, 1), 48); k.lathe([(0, 4.1), (5.5, 3.2), (6.2, 3.2), (6.2, 0)], 'sc_panel', (0, 0, 1), (0, 0, 1), 8, 10); k.box((4.1, 0, 2.2), (.5, 1.4, 2.4), 'sc_dark', ch=.05); k.rail([(math.cos(a) * 5, math.sin(a) * 5, 1) for a in np.linspace(.5, 5.8, 14)], (0, 0, 1.1)); k.box((-1, 7.5, 1.3), (6, 3, 2.6), 'sc_panel', ch=.1); k.box((3.5, 8.2, .8), (2.4, 2, 1.6), 'sc_dark', ch=.1); k.window((2.03, 7.2, 1.6), (1, 0, 0), .3); k.window((2.03, 8.0, 1.6), (1, 0, 0), .3)
    k.empty('nav_white', (4.4, 0, 3.7), (1, 0, 0)); k.empty('nav_red', (2.1, 8.9, 2.8), (0, 1, .2)); k.empty('flood_1', (4.6, 5.8, 3.5), (-.7, -.7, .3))
    a = m.part('dish_az', (0, 0, 7.2), 'body'); a.lathe([(0, 3.3), (.8, 3.3), (.8, 0)], 'sc_metal', (0, 0, 0), (0, 0, 1), 40)
    for s in (1, -1): a.truss((-1.6, s * 3.2, .8), (0, s * 3.2, 6.8), 1.5, 4, .1, 'sc_panel', .9); a.box((0, s * 3.2, 7), (1.6, 1.0, 1.4), 'sc_dark', ch=.1)
    e = m.part('dish_el', (0, 0, 7.0), 'dish_az'); R = 13; c = V(2.2, 0, 0); p = [(R * .36 * (i / 14) ** 2, R * i / 14) for i in range(15)]; e.lathe(p, 'sc_panel', c, (1, 0, 0), 72, 60, inside=True); e.lathe([(x - .12, q) for x, q in p], 'sc_rad', c, (1, 0, 0), 72, 60); e.tube((0, -3.4, 0), (0, 3.4, 0), .5, 'sc_metal', 16, True); e.lathe([(0, 2.6), (2.2, 3.2)], 'sc_mli', (-.4, 0, 0), (1, 0, 0), 24)
    for i in range(16):
        u = V(0, math.cos(i * math.pi / 8), math.sin(i * math.pi / 8)); w = V(0, math.cos((i + 1) * math.pi / 8), math.sin((i + 1) * math.pi / 8)); at = lambda q, d, uu=u: c + V(R * .36 * q * q - .15 - d, 0, 0) + uu * R * q
        e.tube(at(.2, 1.7), at(.62, 1.2), .07); e.tube(at(.62, 1.2), at(.98, 0), .07); e.tube(at(.62, 1.2), at(.62, 0), .05); e.tube(at(.62, 1.2), at(.62, 1.2, w), .05); e.tube(at(.62, 1.2), at(.8, 0, w), .04); e.tube(at(.98, 0), at(.98, 0, w), .08); e.tube(at(.2, 1.7), at(.4, 0), .05)
    for t in (.785, 2.356, 3.927, 5.498): u = V(0, math.cos(t), math.sin(t)); e.tube(c + V(R * .36 * .49, 0, 0) + u * R * .7, c + V(R * .68, 0, 0) + u * .9, .11)
    e.lathe([(R * .66, 0), (R * .66, .9), (R * .74, 1.1), (R * .76, 0)], 'sc_mli', c, (1, 0, 0), 24); e.lathe([(0, 1.4), (2.6, .6), (2.6, 0)], 'sc_metal', c + V(.1, 0, 0), (1, 0, 0), 24); e.box((-3.2, 0, 0), (2.6, 3.8, 2.6), 'sc_dark', ch=.2); e.empty('strobe_top', c + V(R * .8, 0, 0), (1, 0, 0)); m.save('ground_dish', dist=6)
def bay():
    """a covered cargo bay for an empty berth: +Z is out. 10.4 long, 3.6 wide, 3.4 deep; two doors on the long edges, one container"""
    m = Model(1.4); k = m.body; L, W, D, t = 10.4, 3.6, 3.4, .14
    k.box((0, 0, -D), (L, W, t), 'sc_dark'); 
    for s in (1, -1): k.box((0, s * W / 2, -D / 2), (L, t, D), 'sc_panel', ch=.02); k.box((s * L / 2, 0, -D / 2), (t, W, D), 'sc_mli', ch=.02)
    for x in np.linspace(-L / 2, L / 2, 8):
        for s in (1, -1): k.box((x, s * (W / 2 + .1), -D / 2), (.14, .12, D + .1), 'sc_metal', ch=.01); k.box((x * .97, s * (W / 2 - .13), -D / 2), (.12, .12, D - .2), 'sc_metal')
        k.box((x * .97, 0, -D + .15), (.12, W - .3, .15), 'sc_metal')
    for s in (1, -1): k.box((0, s * .8, -D + .3), (L - 1, .12, .16), 'sc_yellow'); k.box((0, s * W / 2, .02), (L + .1, .2, .12), 'sc_metal')
    for x in (-3.9, 0, 3.9): k.lathe([(0, .16), (.05, .16), (.05, 0)], 'sc_window', (x, W / 2 - .2, -.5), (0, -1, -.3), 16); k.lathe([(0, .16), (.05, .16), (.05, 0)], 'sc_window', (x, -W / 2 + .2, -.5), (0, 1, -.3), 16)
    k.empty('flood_bay', (-L / 2 + .5, .9, -.4), (.85, -.3, -.5)); k.empty('flood_bay2', (L / 2 - .5, -.9, -.4), (-.85, .3, -.5))
    for s, n in ((1, 'door_a'), (-1, 'door_b')):
        d = m.part(n, (0, s * (W / 2 + .02), .12), 'body'); d.box((0, -s * W / 4, .04), (L, W / 2 - .02, .07), 'sc_panel', ch=.02)
        for x in np.linspace(-L / 2 + .3, L / 2 - .3, 7): d.box((x, -s * W / 4, .1), (.1, W / 2 - .08, .08), 'sc_metal'); d.box((x, -s * W / 4, -.02), (.08, W / 2 - .2, .06), 'sc_dark'); d.tube((x - .16, 0, .03), (x + .16, 0, .03), .07, 'sc_dark', 10, True)
        d.box((0, -s * (W / 2 - .06), .1), (L, .09, .1), 'sc_yellow')
    c = m.part('container', (0, 0, -D / 2 - .05), 'body'); a, b = 7.6, 2.4; c.box((0, 0, 0), (a, b, b), 'sc_panel', ch=.05)
    for x in np.linspace(-a / 2 + .06, a / 2 - .06, 2):
        for y in (-1, 1): c.box((x, y * b / 2, 0), (.16, .16, b + .1), 'sc_metal'); c.box((x, 0, y * b / 2), (.16, b + .1, .16), 'sc_metal')
    for y in (-1, 1):
        for z in (-1, 1): c.box((0, y * b / 2, z * b / 2), (a, .13, .13), 'sc_metal')
        for x in np.linspace(-a / 2 + .4, a / 2 - .4, 18): c.box((x, y * (b / 2 + .015), 0), (.13, .06, b - .2), 'sc_panel'); c.box((x, 0, y * (b / 2 + .015)), (.13, b - .2, .06), 'sc_panel')
        c.box((y * (a / 2 + .02), .55, 0), (.05, 1.05, b - .24), 'sc_mli'); c.box((y * (a / 2 + .02), -.55, 0), (.05, 1.05, b - .24), 'sc_mli')
        for q in (-.75, -.35, .35, .75): c.tube((y * (a / 2 + .08), q, -b / 2 + .1), (y * (a / 2 + .08), q, b / 2 - .1), .025, 'sc_metal', 6)
    c.box((1.6, b / 2 + .06, .4), (1.5, .03, .7), 'sc_yellow'); m.save('bay', dist=3)
ALL = dict(gateway=gateway_sat, relay=relay_sat, weather=weather_sat, depot=depot, dish=ground_dish, bay=bay)
for n in sys.argv[2:] or ALL: ALL[n]()
