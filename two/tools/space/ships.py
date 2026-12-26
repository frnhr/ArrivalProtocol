"""Builds spacecraft glbs. BPYLIB=<bpy dir> ships.py <gateway.glb> <out dir> <name>...   Forward +X, up +Z here (+Y in glTF)."""
import sys, math, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
GW, OUT = sys.argv[1], sys.argv[2]

def module(name, at, d=(1, 0, 0), roll=0.0, ratio=1.0, axis='x', centre=True):
    src = bpy.data.objects[name]; o = src.copy(); o.data = src.data.copy(); o.parent = None; bpy.context.collection.objects.link(o); o.matrix_world = Matrix(); sc = src.matrix_world.to_scale()
    if ratio < 1:
        bpy.context.view_layer.objects.active = o; m = o.modifiers.new('d', 'DECIMATE'); m.ratio = ratio; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.modifier_apply(modifier='d')
    v = np.array([w.co for w in o.data.vertices]) * sc.x; lo, hi = v.min(0), v.max(0); c = (lo + hi) / 2 if centre else V(lo[0], (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2)
    X, Y, Z = frame(d); R = Matrix(((X[0], Y[0], Z[0]), (X[1], Y[1], Z[1]), (X[2], Y[2], Z[2]))).to_4x4() @ Matrix.Rotation(roll, 4, 'X')
    if axis == 'y': R = R @ Matrix.Rotation(-math.pi / 2, 4, 'Z')
    T = Matrix.Translation(Vector(np.asarray(at, float))) @ R @ Matrix.Translation(Vector(-c)); o.data.transform(T @ Matrix.Scale(sc.x, 4))
    for pn in PORTS.get(name, ()):  # radial berthing ports: without them the hull has open holes
        ps = bpy.data.objects[pn]; q = ps.copy(); q.data = ps.data.copy(); q.parent = None; bpy.context.collection.objects.link(q); rel = src.matrix_world.inverted() @ ps.matrix_world; q.matrix_world = Matrix()
        if len(q.data.polygons) > 800: bpy.context.view_layer.objects.active = q; m = q.modifiers.new('d', 'DECIMATE'); m.ratio = .6; bpy.ops.object.modifier_apply(modifier='d')
        q.data.transform(T @ rel); EXTRA.append(q)
    return o
PORTS = {'I-Hab': ('NDS port active.004', 'NDS port active.005', 'NDS port active hatch.004', 'NDS port active hatch.005'), 'NG_HALO.001': ('NDS port active', 'NDS port active.002', 'NDS port active hatch', 'NDS port active hatch.002')}
EXTRA = []
def port(k, at, d, roll=0.0):
    return module('NDS port active', np.asarray(at, float) + unit(np.asarray(d, float)) * .32, d, roll, .8)
def plume_soot(x_exit, x_clean, amount=.55):
    return lambda p: 1 - amount * np.clip((x_clean - p[:, 0]) / (x_clean - x_exit), 0, 1) ** 1.6

def common_lights(k, x0, x1, y, z=0, top=3):
    k.empty('nav_red', (x1 * .5, y, z), (0, 1, 0)); k.empty('nav_green', (x1 * .5, -y, z), (0, -1, 0)); k.empty('strobe_top', ((x0 + x1) / 2, 0, top), (0, 0, 1)); k.empty('strobe_bottom', ((x0 + x1) / 2, 0, -top), (0, 0, -1)); k.empty('nav_white', (x0, 0, top * .6), (-1, 0, .3))

def hauler():
    k = Kit(5); ex = []
    # crew end: two modules, node, airlock, cupola
    ex.append(module('I-Hab', (47, 0, 0), (1, 0, 0), .3, .7)); ex.append(module('NG_HALO.001', (39.6, 0, 0), (-1, 0, 0), 0, .5, 'y')); ex.append(port(k, (50.4, 0, 0), (1, 0, 0))); k.empty('dock_main', (51.05, 0, 0), (1, 0, 0))
    k.lathe([(0, 1.5), (1.4, 2.0), (1.4, 0)], 'sc_mli', (34.4, 0, 0), (1, 0, 0), 32); k.lathe([(0, 1.6), (0, 2.1), (.5, 2.1), (.5, 1.6)], 'sc_dark', (34.2, 0, 0))
    for a in (.9, 2.2): c = V(47.6, math.cos(a) * 2.2, math.sin(a) * 2.2); k.window(c, (0, math.cos(a), math.sin(a)), .2)
    k.lathe([(-1.3, 1.0), (-.25, 1.0), (-.25, 1.38), (0, 1.38), (0, 1.3)], 'sc_mli', (39.4, 0, 2.55), (0, 0, 1), 24)
    k.lathe([(0, 1.35), (.35, 1.35), (1.15, .8), (1.3, .8), (1.3, 0)], 'sc_panel', (39.4, 0, 2.55), (0, 0, 1), 8, 10)  # cupola
    for i in range(8):
        a = (i + .5) * math.pi / 4; q = V(39.4, 0, 2.55 + .74); n = V(math.sin(a), -math.cos(a), .0); X, Y, Z = frame((0, 0, 1)); n = Y * math.cos(a) + Z * math.sin(a); c = q + n * 1.0; t = unit(np.cross(V(0, 0, 1), n)); s = unit(V(0, 0, 1) * .8 - n * .55); nn = unit(np.cross(t, s)); c = c + nn * .02; h, w = .30, .27
        k.quad(c - t * w * 1.25 - s * h, c + t * w * 1.25 - s * h, c + t * w * .85 + s * h, c - t * w * .85 + s * h, 'sc_window')
    # spine
    k.truss((34.2, 0, 0), (-30, 0, 0), 3.0, 20, .10)
    for y, z in ((.9, 1.56), (-.6, 1.56), (1.1, -1.55)): k.tube((34, y, z), (-30, y, z), .075, 'sc_metal', 8)
    k.tube((34, -.2, 1.6), (-30, -.2, 1.6), .13, 'sc_mli', 8); k.tube((33, 0, 0), (-29, 0, 0), .42, 'sc_mli', 14)
    for i in range(20):
        x = 32.5 - i * 3.21
        if i % 2 == 0: k.box((x, .3, 1.75), (1.1, 1.0, .5), ['sc_mli', 'sc_panel', 'sc_dark'][i // 2 % 3], ch=.05)
        if i % 3 == 1: k.box((x, -.7, -1.8), (1.5, .8, .6), 'sc_dark', ch=.05); k.box((x + 1, .7, -1.72), (.6, .6, .4), 'sc_foil', ch=.05)
    # cargo: 5 rows of 4 berths, some empty, all different
    kinds = [[1, 1, 2, 0], [1, 3, 0, 1], [2, 1, 1, 3], [0, 2, 1, 1], [3, 1, 0, 2]]
    dirs = [V(0, 1, 0), V(0, 0, 1), V(0, -1, 0), V(0, 0, -1)]
    for r in range(5):
        x = 26.0 - r * 10.7
        for ring in (x - 3.4, x + 3.4):
            for q in range(4): u, w = dirs[q], dirs[(q + 1) % 4]; k.tube((ring, *(u * 1.5 + w * 1.4)[1:]), (ring, *(u * 2.6 + w * .9)[1:]), .09, 'sc_dark'); k.tube((ring, *(u * 1.5 - w * 1.4)[1:]), (ring, *(u * 2.6 - w * .9)[1:]), .09, 'sc_dark'); k.box((ring, *(u * 2.45)[1:]), (.45, 2.2, .35) if u[1] == 0 else (.45, .35, 2.2), 'sc_dark')
        for q in range(4):
            t = kinds[r][q]; c = V(x, 0, 0) + dirs[q] * 4.15
            if t == 1:
                m = ['sc_panel', 'sc_mli', 'sc_metal', 'sc_mli', 'sc_foil', 'sc_panel', 'sc_mli'][(r * 4 + q) % 7]; k.tank(c - V(4.7, 0, 0), c + V(4.7, 0, 0), 1.6, m, 28, .38, (.1, .36, .64, .9)); k.lathe([(0, .55), (.35, .55), (.35, .42), (.2, .42), (.2, 0)], 'sc_metal', c + V(4.6, 0, 0), (1, 0, 0), 18); k.rail([c + V(-3, 0, 0) + dirs[q] * 1.63, c + dirs[q] * 1.63, c + V(3, 0, 0) + dirs[q] * 1.63], dirs[q] * .12)
                
            elif t == 2:
                for e in (-2.45, 2.45):
                    k.box(c + V(e, 0, 0), (4.6, 2.7, 2.7), 'sc_dark' if (r + q) % 2 else 'sc_metal', ch=.08)
                    for a in np.linspace(-2, 2, 9): k.box(c + V(e + a, 0, 0), (.09, 2.82, 2.82), 'sc_metal')
            elif t == 3:
                for e in (-2.5, 2.5): k.ball(c + V(e, 0, 0), 1.95, 'sc_metal' if e > 0 else 'sc_mli', 28, 14); k.ring(c + V(e, 0, 0), (1, 0, 0), 2.05, .22, .15)
                for a in range(4): u = dirs[a] * 1.75; k.tube(c + V(-4.2, 0, 0) + u, c + V(4.2, 0, 0) + u, .07)
    # tank farm and thrust frame
    k.lathe([(0, 1.7), (1.0, 4.3), (1.5, 4.3)], 'sc_dark', (-29.5, 0, 0), (-1, 0, 0), 8, 10); k.truss((-31, 0, 0), (-45, 0, 0), 2.2, 4, .12, 'sc_dark')
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2; c = V(0, math.cos(a), math.sin(a)) * 4.1; k.tank(c + V(-31, 0, 0), c + V(-45, 0, 0), 2.75, 'sc_foil' if i == 2 else 'sc_mli', 40, .6, (.17, .5, .83)); k.pipe([c + V(-45, 0, 0), c * .8 + V(-46.2, 0, 0), c * .3 + V(-46.8, 0, 0)], .2, 'sc_mli', 10)
        k.tube(c * 1.0 + V(-31.2, 0, 0) + V(0, math.cos(a), math.sin(a)) * 2.2, c + V(-44.6, 0, 0) + V(0, math.cos(a), math.sin(a)) * 2.85, .1)
    for i in range(4): c = V(0, math.cos(i * math.pi / 2), math.sin(i * math.pi / 2)) * 5.2; k.tank(c + V(-34, 0, 0), c + V(-39, 0, 0), .8, 'sc_metal', 20, .7, (.3, .7))
    k.lathe([(0, 5.6), (.5, 5.8), (.9, 5.8), (.9, 0)], 'sc_dark', (-45.6, 0, 0), (-1, 0, 0), 40); k.lathe([(0, 0), (0, 5.6)], 'sc_dark', (-45.6, 0, 0), (-1, 0, 0), 40)
    for i in range(3): a = math.pi / 2 + i * 2 * math.pi / 3; c = V(0, math.cos(a), math.sin(a)) * 2.9; k.bell(c + V(-48.6, 0, 0), (-1, 0, 0), .46, 1.75, 4.6)
    for i in range(9): a = i * 2 * math.pi / 9 + .2; R = 4.7 if i % 2 else 1.1; k.box((-46.7, math.cos(a) * R, math.sin(a) * R), (.55, .9 + (i % 3) * .3, .7), ('sc_mli', 'sc_dark', 'sc_metal')[i % 3], ch=.05)
    for i in range(3): a = -math.pi / 6 + i * 2 * math.pi / 3; k.pipe([V(-46.6, math.cos(a) * 1.2, math.sin(a) * 1.2), V(-47.0, math.cos(a) * 2.5, math.sin(a) * 2.5), V(-46.5, math.cos(a) * 4.9, math.sin(a) * 4.9)], .13, 'sc_mli', 8)
    for sg in (1, -1):
        c = V(-35.7, 0, 0) + V(0, sg * 4.1, 4.1) * math.sqrt(.5) * 1.0; aa = 0 if sg > 0 else math.pi
        k.plate(c, (1, 0, 0), 2.76, aa, 4.2, 1.2); k.decal(c, (1, 0, 0), 2.80, aa, 3.8, .59, RECT(8, 12, 640, 108), sg < 0)
    # radiators fold out sideways from the tank adapter; dish; RCS
    for s in (1, -1):
        k.tube((-24, 0, 0), (-24, s * 7, 0), .22, 'sc_dark', 10, True); k.panel((-27.6, s * 6.4, 0), (7.2, 0, 0), (0, s * 19.5, 0), 2, 6); k.pipe([(-24, s * 1.5, .3), (-24, s * 6.4, .3)], .09); k.empty('tip_red' if s > 0 else 'tip_green', (-24, s * 26.1, 0), (0, s, 0))
    k.tube((31, 0, 1.5), (31, 0, 7.5), .09); k.box((31, 0, 7.6), (.5, .5, .5), 'sc_dark'); k.dish((31.2, 0, 7.9), (.8, .3, .6), 1.9)
    k.tube((29, 0, -1.5), (29, 0, -5.5), .06); k.box((29, 0, -5.6), (.35, .35, 1.1), 'sc_panel', ch=.04)
    for x in (33.0, -30.6):
        for a in range(4): t = math.pi / 4 + a * math.pi / 2; u = V(0, math.cos(t), math.sin(t)); k.tube(V(x, 0, 0) + u * 2.0, V(x, 0, 0) + u * (3.2 if x > 0 else 4.4), .09); k.rcs(V(x, 0, 0) + u * (3.2 if x > 0 else 4.4), u, k=.42)
    common_lights(k, -50, 90, 2.35, 0, 2.6); k.empty('flood_1', (36, 1.9, 1.9), (-1, .35, .35)); k.empty('engine_1', (-53.3, 0, 2.9), (-1, 0, 0))
    finish(k, 'hauler', f'{OUT}/ship_hauler.glb', plume_soot(-54, -40), extra=ex + EXTRA)

def tunnel(k, x0, x1, z, r):  # pressurised docking vestibule with ring frames, blankets, rails and boxes
    c = V(x0, 0, z); L = x1 - x0; k.lathe([(0, r * .9), (.25, r), (L * .62, r)], 'sc_panel', c, (1, 0, 0), 36); k.lathe([(L * .62, r), (L * .9, 1.0), (L, 1.0), (L, .7)], 'sc_mli', c, (1, 0, 0), 36)
    for t in (.06, .32, .6): k.ring(c + V(L * t, 0, 0), (1, 0, 0), r + .07, .14, .12, 'sc_metal', 36)
    for i in range(7):
        a = i * 2 * math.pi / 7 + .3; u = V(0, math.cos(a), math.sin(a)); k.box(c + V(L * (.19 if i % 2 else .46), 0, 0) + u * (r + .12), (L * .16, .55 + .1 * (i % 3), .55 + .1 * (i % 3)), ('sc_panel', 'sc_mli', 'sc_dark')[i % 3], ch=.05)
        v = V(0, math.cos(a + .45), math.sin(a + .45)); k.rail([c + V(L * q, 0, 0) + v * r for q in (.1, .3, .55)], v * .11)
    for a in (.35, 2.8): k.window(c + V(L * .46, math.cos(a) * r, math.sin(a) * r), (0, math.cos(a), math.sin(a)), .2)
def tanker():
    k = Kit(9); ex = []
    k.tank((11, 0, 0), (-13, 0, 0), 5.2, 'sc_foil', 56, .55, (.13, .3, .5, .7, .87)); 
    for i in range(12):
        a = i * math.pi / 6; u = V(0, math.cos(a), math.sin(a)); k.box(V(-1, 0, 0) + u * 5.28, (17.5, .12, .16), 'sc_metal', (1, 0, 0)) if i % 3 == 0 else None
    k.lathe([(0, 5.26), (6.4, 5.30), (6.4, 5.24)], 'sc_mli', (-11.0, 0, 0), (1, 0, 0), 56)  # lower blanket
    k.lathe([(0, 2.0), (2.8, 2.0)], 'sc_dark', (10, 0, 0), (1, 0, 0), 32)
    # flank tanks of a different fluid, unevenly fitted
    for i, a in enumerate((25, 65, 115, 155, 205, 245, 295, 335)):
        t = math.radians(a); u = V(0, math.cos(t), math.sin(t)); q = u * 6.35; L = 8.5 if i % 3 else 11; mt = ('sc_metal', 'sc_panel', 'sc_mli')[i % 3]
        k.tank(q + V(-14.2 + L, 0, 0), q + V(-14.2, 0, 0), 1.12, mt, 24, .8, (.2, .8)); 
        for x in (-12.4, -14.2 + L - 1.8): k.box(u * 5.4 + V(x, 0, 0), (.3, .5, .5), 'sc_dark')
        k.pipe([q + V(-14.1, 0, 0), q + V(-14.9, 0, 0), u * 3.6 + V(-15.4, 0, 0)], .11, 'sc_metal', 8)
    # thrust section
    k.lathe([(0, 5.0), (1.2, 4.6), (1.2, 0)], 'sc_dark', (-13.6, 0, 0), (-1, 0, 0), 40); k.truss((-14.6, 0, 0), (-17.4, 0, 0), 5.2, 1, .16, 'sc_dark', 2.4)
    k.bell((-18.2, 0, 0), (-1, 0, 0), .75, 3.1, 7.2, 56)
    for i in range(4): a = math.pi / 4 + i * math.pi / 2; k.bell(V(-16.2, math.cos(a) * 4, math.sin(a) * 4), (-1, 0, 0), .16, .55, 1.4, 20)
    # crew cab: HALO on top of the forward dome, offset; docking tower ahead
    ex.append(module('NG_HALO.001', (13.6, 0, 3.4), (1, 0, 0), 0, .55, 'y')); tunnel(k, 12.0, 18.45, -1.6, 1.75); ex.append(port(k, (18.5, 0, -1.6), (1, 0, 0))); k.empty('dock_main', (19.15, 0, -1.6), (1, 0, 0))
    k.box((11.4, 0, 1.2), (2.2, 4.6, 4.2), 'sc_panel', ch=.25); k.box((10.6, 0, 5.4), (3.2, 2.6, 1.6), 'sc_dark', ch=.2); k.box((11.2, 2.8, 2.2), (1.4, 1.4, 1.8), 'sc_mli', ch=.1); k.box((11.3, -2.7, .4), (1.6, 1.2, 1.4), 'sc_metal', ch=.1)
    for i in range(5): k.box((17.36, -1.15 + i * .575, 4.15), (.12, .5, .42), 'sc_metal'); k.quad(*[V(17.43, -1.15 + i * .575 + y, 4.15 + z) for y, z in ((-.2, -.15), (.2, -.15), (.2, .15), (-.2, .15))], 'sc_window')
    k.box((17.0, 0, 4.5), (.9, 3.2, .16), 'sc_dark'); k.box((16.9, 0, 3.72), (1.0, 3.2, .3), 'sc_panel', ch=.05)
    # refuelling boom along the side
    k.truss((9, -5.9, 1.0), (24, -7.4, 1.0), .9, 10, .05, 'sc_yellow'); k.box((24.4, -7.45, 1), (1.0, 1.1, 1.1), 'sc_dark', ch=.1); k.lathe([(0, .5), (.7, .32), (.7, .2), (.3, .2), (.3, 0)], 'sc_metal', (24.9, -7.5, 1), (1, 0, 0), 20); k.box((8.6, -5.7, 1.0), (1.3, 1.6, 1.6), 'sc_panel', ch=.1); k.pipe([(5, -5.4, 1.6), (9, -6.0, 1.7), (24, -7.5, 1.7)], .12, 'sc_mli', 8); k.empty('dock_fuel', (25.6, -7.5, 1), (1, 0, 0))
    # body radiators standing off the tank, dish
    for s in (1, -1):
        for x in (-7.0, 1.2): k.panel((x, s * 3.2, 5.0 - .6), (7.6, 0, 0), (0, s * 2.4, -2.6), 3, 1, .1, .08) if x < 0 else None
        k.panel((-9.5, s * 7.6, -.02), (8, 0, 0), (0, s * 6.6, 0), 3, 2); k.tube((-5.5, s * 5, 0), (-5.5, s * 7.6, 0), .16, 'sc_dark', 8)
    k.tube((9.6, 0, 6.2), (9.6, 0, 8.4), .08); k.dish((9.7, 0, 8.7), (.5, -.5, .7), 1.4); k.tube((10.4, .8, 6.2), (10.4, .8, 9.6), .03, 'sc_metal', 5); k.tube((10.0, -.9, 6.2), (10.0, -.9, 8.9), .03, 'sc_metal', 5)
    for x in (9.4, -12.6):
        for a in (0, 90, 180, 270):
            u = V(0, math.cos(math.radians(a)), math.sin(math.radians(a)))
            if x > 0 and a in (90, 270): u = V(0, 0, u[2])
            k.rcs(V(x if x < 0 else 7.2, 0, 0) + u * 5.3, u, k=.5)
    
    for aa, fl in ((.46, False), (math.pi - .46, True)): k.plate((5.85, 0, 0), (1, 0, 0), 5.21, aa, 3.8, 1.7); k.decal((5.85, 0, 0), (1, 0, 0), 5.25, aa, 3.3, 1.02, RECT(8, 252, 330, 350), fl)
    common_lights(k, -14, 14, 6.0, 0, 5.8); k.empty('tip_red', (-5.5, 14.3, 0), (0, 1, 0)); k.empty('tip_green', (-5.5, -14.3, 0), (0, -1, 0)); k.empty('flood_1', (12.8, 0, 6.3), (.9, 0, -.3)); k.empty('engine_1', (-25.5, 0, 0), (-1, 0, 0))
    finish(k, 'tanker', f'{OUT}/ship_tanker.glb', plume_soot(-26, -9, .6), extra=ex + EXTRA)

def longhaul():
    k = Kit(13); ex = []
    # stand-off dust shield: three thin sheets
    for i, (x, r, m) in enumerate(((60, 5.0, 'sc_mli'), (59.2, 4.9, 'sc_metal'), (58.2, 4.7, 'sc_dark'))):
        k.lathe([(0, 1.45), (0, r), (.07, r), (.07, 1.45)], m, (x, 0, 0), (1, 0, 0), 48)
        for a in range(12): t = a * math.pi / 6; u = V(0, math.cos(t), math.sin(t)); k.box(V(x - .1, 0, 0) + u * (r + 1.45) / 2, (.1, .1, r - 1.45), 'sc_metal', (1, 0, 0)) if a % 3 == 0 and i else None
    for a in range(8): t = a * math.pi / 4; u = V(0, math.cos(t), math.sin(t)); k.tube(V(60, 0, 0) + u * 4.2, V(53.6, 0, 0) + u * 2.2, .07)
    ex.append(port(k, (60.2, 0, 0), (1, 0, 0))); k.lathe([(0, 1.3), (5, 1.3)], 'sc_mli', (55.6, 0, 0), (1, 0, 0), 28); k.empty('dock_main', (60.85, 0, 0), (1, 0, 0))
    ex.append(module('I-Hab', (52, 0, 0), (1, 0, 0), 1.2, .7)); ex.append(module('NG_HALO.001', (44.6, 0, 0), (1, 0, 0), 0, .5, 'y')); ex.append(module('Airlock', (44.4, 0, -4.8), (0, 0, -1), 0, .5))
    for a in (.6, 1.0, 2.1, 2.5): k.window(V(52.6, math.cos(a) * 2.18, math.sin(a) * 2.18), (0, math.cos(a), math.sin(a)), .19)
    for a in (-.4, .4, 3.5): k.window(V(50.2, math.cos(a) * 2.18, math.sin(a) * 2.18), (0, math.cos(a), math.sin(a)), .19)
    k.lathe([(0, 2.2), (1.4, 1.2)], 'sc_mli', (40.9, 0, 0), (-1, 0, 0), 32)
    # long boom with drop tanks strung along
    k.truss((39.5, 0, 0), (-34, 0, 0), 1.7, 34, .065); k.tube((39.5, 0, 0), (-34, 0, 0), .2, 'sc_mli', 10)
    for y in (.55, -.55): k.tube((39, y, .92), (-34, y, .92), .05, 'sc_metal', 6)
    for i, x in enumerate((29.5, 21.5, 13.5)):
        for s in ((1, -1) if i != 1 else (1,)):
            c = V(x, 0, s * 4.3); k.ball(c, 3.35, 'sc_foil' if (i, s) == (0, -1) else 'sc_metal' if i == 2 and s > 0 else 'sc_mli', 44, 22); k.ring(c, (0, 0, 1), 3.45, .35, .16, 'sc_metal', 44); k.ring(c, (1, 0, 0), 3.45, .18, .12, 'sc_metal', 44)
            for a in range(4): t = math.pi / 4 + a * math.pi / 2; k.tube((x + math.cos(t) * 1.2, math.sin(t) * .85, s * .85), (x + math.cos(t) * 3.2, math.sin(t) * 3.2, s * 3.9), .08)
        k.box((x - 4, 0, 1.15), (1.5, 1.2, .55), 'sc_panel', ch=.05); k.box((x - 4, 0, -1.15), (1.1, 1.0, .5), 'sc_foil', ch=.05)
    k.tank((23.9, 0, -3.2), (19.1, 0, -3.2), 1.5, 'sc_metal', 28, .8, (.25, .75)); 
    for x in (20.3, 22.7): k.tube((x, .8, -.85), (x, 1.2, -2.3), .07); k.tube((x, -.8, -.85), (x, -1.2, -2.3), .07)
    for i in range(9): x = 7 - i * 4.4; s = 1 if i % 2 else -1; k.box((x, 0, s * 1.12), (1.2 + (i % 3) * .5, 1.1, .5), ('sc_dark', 'sc_mli', 'sc_metal')[i % 3], ch=.05)
    # heat rejection: four great dark wings, tapering forward away from the reactor's shadow edge
    for a in range(4):
        t = a * math.pi / 2 + math.pi / 4; u = V(0, math.cos(t), math.sin(t))
        for i in range(7):
            x = -33 + i * 4.3; w = 11.5 - i * 1.05; k.panel(V(x, 0, 0) + u * 1.7, (4.2, 0, 0), u * w, 1, 3, .1, .07, 'sc_rad' if (i, a) == (3, 1) else 'sc_dark'); k.tube(V(x + 2.1, 0, 0) + u * 1.0, V(x + 2.1, 0, 0) + u * 1.8, .1, 'sc_metal')
        k.tube(V(-33, 0, 0) + u * 1.65, V(-3, 0, 0) + u * 1.65, .11, 'sc_metal', 8)
    # shadow shield, reactor, nozzle
    k.lathe([(0, .9), (.6, 1.5), (3.4, 2.3), (3.9, 2.3), (3.9, 0)], 'sc_panel', (-34, 0, 0), (-1, 0, 0), 40); k.lathe([(0, 2.34), (.35, 2.34)], 'sc_dark', (-37.4, 0, 0), (-1, 0, 0), 40)
    k.tank((-6, 0, 2.1), (-12.5, 0, 2.1), 1.05, 'sc_panel', 28, .5, (.15, .85)); k.decal((-9.25, 0, 2.1), (1, 0, 0), 1.06, .15, 3.6, .56, RECT(8, 372, 640, 468)); k.decal((-9.25, 0, 2.1), (1, 0, 0), 1.06, math.pi - .15, 3.6, .56, RECT(8, 372, 640, 468), True)
    k.truss((-37.9, 0, 0), (-42, 0, 0), 2.0, 2, .1, 'sc_dark'); k.lathe([(0, 0), (0, 1.3), (.3, 1.55), (4.6, 1.55), (5.0, 1.2), (5, 0)], 'sc_metal', (-42, 0, 0), (-1, 0, 0), 36)
    for i in range(12): t = i * math.pi / 6; u = V(0, math.cos(t), math.sin(t)); k.tank(V(-42.5, 0, 0) + u * 1.78, V(-46.6, 0, 0) + u * 1.78, .22, 'sc_dark', 10)
    for i in range(6): t = i * math.pi / 3 + .3; u = V(0, math.cos(t), math.sin(t)); k.pipe([V(-41.8, 0, 0) + u * 1.0, V(-40.6, 0, 0) + u * 1.5, V(-38, 0, 0) + u * 1.6], .09)
    k.bell((-48.2, 0, 0), (-1, 0, 0), .5, 2.3, 6.2, 48)
    k.tube((41.5, 2.0, 0), (41.5, 6.2, 0), .08); k.dish((41.7, 6.7, 0), (.95, .3, .1), 2.3); k.tube((41.5, -2, .5), (41.5, -5.2, .5), .06); k.dish((41.6, -5.5, .5), (.3, -.9, .2), 1.0)
    for x in (39.0, -33.6):
        for a in range(4): u = V(0, math.cos(a * math.pi / 2), math.sin(a * math.pi / 2)); k.tube(V(x, 0, 0) + u * .85, V(x, 0, 0) + u * 2.2, .07); k.rcs(V(x, 0, 0) + u * 2.2, u, k=.36)
    common_lights(k, -34, 95, 2.4, 0, 2.6); k.empty('strobe_far', (-48, 0, 2.2), (0, 0, 1)); k.empty('flood_1', (40.8, 1.5, 1.8), (-1, .2, .25)); k.empty('engine_1', (-54.5, 0, 0), (-1, 0, 0))
    finish(k, 'longhaul', f'{OUT}/ship_longhaul.glb', plume_soot(-55, -40, .5), extra=ex + EXTRA)

def tug():
    k = Kit(21); ex = []
    ex.append(module('Maxar_PPE.001', (0, 0, 0), (1, 0, 0), 0, 1)); tunnel(k, 2.9, 9.05, -.3, 1.7); ex.append(port(k, (9.1, 0, -.3), (1, 0, 0))); k.empty('dock_main', (9.75, 0, -.3), (1, 0, 0))
    k.truss((-3, 0, 0), (-9, 0, 0), 2.6, 3, .1, 'sc_dark')
    for i in range(4): a = i * math.pi / 2 + math.pi / 4; u = V(0, math.cos(a), math.sin(a)); k.ball(V(-6, 0, 0) + u * 3.0, 1.55, 'sc_foil' if i == 1 else 'sc_mli' if i % 2 else 'sc_metal', 30, 15); k.ring(V(-6, 0, 0) + u * 3.0, (1, 0, 0), 1.62, .2, .1)
    k.box((-9.3, 0, 0), (.7, 4.2, 4.2), 'sc_dark', ch=.15)
    for y in (-1.25, 1.25):
        for z in (-1.25, 1.25): k.bell((-10.6, y, z), (-1, 0, 0), .22, .82, 2.1, 28)
    for s in (1, -1):
        k.tube((-1, s * 2, .3), (-1, s * 4.4, .3), .14, 'sc_metal', 8); k.panel((-2.9, s * 4.4, .3), (3.8, 0, 0), (0, s * 13, 0), 1, 5, .1, .05, *(('sc_solar', 'sc_mli') if s > 0 else ('sc_mli', 'sc_solar'))); k.empty('tip_red' if s > 0 else 'tip_green', (-1, s * 17.5, .3), (0, s, 0))
        # grapple arms
        k.pipe([(2.5, s * 1.8, 1.8), (4.0, s * 3.4, 3.0), (9.0, s * 3.6, 2.6), (12.2, s * 1.6, 1.6)], .19, 'sc_mli', 10); 
        for q in ((2.5, s * 1.8, 1.8), (4.0, s * 3.4, 3.0), (9.0, s * 3.6, 2.6)): k.ball(q, .34, 'sc_metal', 14, 7)
        k.box((12.4, s * 1.5, 1.5), (.7, .5, .6), 'sc_dark', (.8, -s * .4, -.2), .05); k.box((13.0, s * 1.2, 1.4), (.7, .12, .4), 'sc_metal', (.8, -s * .5, -.2))
        k.rcs((-2.2, s * 2.2, -1.2), (0, s, 0), k=.4); k.rcs((3.6, s * 1.9, -1.2), (0, s, -.4), k=.34)
    k.tube((1, 0, 2.2), (1, 0, 4.0), .06); k.dish((1.05, 0, 4.2), (.5, .3, .8), 1.0)
    common_lights(k, -9, 8, 2.4, 0, 2.6); k.empty('flood_1', (4, 0, 2.4), (1, 0, -.1)); k.empty('engine_1', (-12.8, 0, 0), (-1, 0, 0))
    finish(k, 'tug', f'{OUT}/ship_tug.glb', plume_soot(-13, -5, .5), extra=ex + EXTRA)

def station():
    inv = bpy.data.objects['iHAB'].matrix_world.to_3x3().to_4x4().inverted(); k = Kit(31); ex = []
    for o in [o for o in bpy.data.objects if o.type == 'MESH' and o.name in SRC]:
        c = o.copy(); c.data = o.data.copy(); c.parent = None; bpy.context.collection.objects.link(c); c.matrix_world = inv @ o.matrix_world; ex.append(c)
        if len(c.data.polygons) > 1500: bpy.context.view_layer.objects.active = c; md = c.modifiers.new('d', 'DECIMATE'); md.ratio = .66; bpy.ops.object.modifier_apply(modifier='d')
    bpy.context.view_layer.update(); pts = np.array([c.matrix_world @ Vector(b) for c in ex for b in c.bound_box]); print('bounds', pts.min(0), pts.max(0))
    for n, q, d in (('dock_main', (15.45, 0, .1), (1, 0, 0)), ('dock_2', (12, 9.25, .1), (0, 1, 0)), ('dock_3', (4.5, 8.95, .1), (0, 1, 0)), ('dock_4', (12, -2.2, .1), (0, -1, 0)), ('dock_5', (4.4, -2.0, .1), (0, -1, 0))): k.empty(n, q, d)
    lo, hi = pts.min(0), pts.max(0)
    k.empty('strobe_top', (0, 0, hi[2] - .2), (0, 0, 1)); k.empty('strobe_bottom', (0, 0, lo[2] + .2), (0, 0, -1)); k.empty('nav_white', (lo[0], 0, 1), (-1, 0, 0))
    for y, z, nx in ((2.0, 1.1, 3.0), (2.05, 1.0, 4.4), (-2.05, .9, 3.6)): pass
    finish(k, 'station', f'{OUT}/station.glb', None, extra=ex, grime=.3)

def shuttle():
    """The desk's own boat: cabin, equipment bay, two engines. Nine metres."""
    k = Kit(47); ex = [port(k, (3.6, 0, 0), (1, 0, 0))]; k.empty('dock_main', (4.25, 0, 0), (1, 0, 0))
    k.lathe([(0, 1.0), (.35, 1.0), (.35, .7)], 'sc_mli', (3.25, 0, 0), (1, 0, 0), 32); k.lathe([(0, 1.62), (.25, 1.6), (1.35, 1.02)], 'sc_panel', (1.9, 0, 0), (1, 0, 0), 32); k.lathe([(0, 1.62), (2.7, 1.62)], 'sc_panel', (-.8, 0, 0), (1, 0, 0), 36)
    k.lathe([(0, 1.66), (.9, 1.68), (.9, 1.6)], 'sc_mli', (-1.6, 0, 0), (1, 0, 0), 36)
    for x in (-.74, .55, 1.92): k.ring((x, 0, 0), (1, 0, 0), 1.69, .11, .1, 'sc_metal', 36)
    for a in (-.62, -.2, .2, .62): t = math.pi / 2 + a; q = V(2.62, math.cos(t) * 1.3, math.sin(t) * 1.3); k.window(q, (.46, math.cos(t), math.sin(t)), .17)
    for a in (.35, math.pi - .35): k.window(V(1.2, math.cos(a) * 1.62, math.sin(a) * 1.62), (0, math.cos(a), math.sin(a)), .2)
    # hatch, rails, boxes
    k.lathe([(0, .62), (.09, .6), (.09, .45), (.05, .44), (.05, 0)], 'sc_metal', (.0, 1.6, .0), (0, 1, 0), 24)
    for a in (.8, 2.34, 3.9, 5.5): u = V(0, math.cos(a), math.sin(a)); k.rail([V(x, 0, 0) + u * 1.62 for x in (-.5, .5, 1.6)], u * .11)
    for i, a in enumerate((1.25, 1.9, 3.5, 4.3, 5.0, 5.9)): u = V(0, math.cos(a), math.sin(a)); k.box(V(-.1 + (i % 3) * .55, 0, 0) + u * 1.74, (.7, .5, .42), ('sc_panel', 'sc_mli', 'sc_dark')[i % 3], u, .04)
    # equipment bay: open frame, four tanks, pressure bottles
    k.lathe([(0, 1.6), (.12, 1.6), (.12, 0)], 'sc_dark', (-1.62, 0, 0), (-1, 0, 0), 36); k.truss((-1.7, 0, 0), (-3.9, 0, 0), 2.1, 2, .06, 'sc_dark'); k.tube((-1.7, 0, 0), (-3.9, 0, 0), .4, 'sc_mli', 12)
    for i in range(4): a = i * math.pi / 2 + math.pi / 4; u = V(0, math.cos(a), math.sin(a)); k.ball(V(-2.75, 0, 0) + u * 1.12, .78, ('sc_mli', 'sc_foil', 'sc_mli', 'sc_metal')[i], 28, 14); k.ring(V(-2.75, 0, 0) + u * 1.12, (1, 0, 0), .81, .1, .05)
    for i in range(4): a = i * math.pi / 2; u = V(0, math.cos(a), math.sin(a)); k.ball(V(-2.2, 0, 0) + u * 1.35, .3, 'sc_metal', 16, 8); k.ball(V(-3.3, 0, 0) + u * 1.35, .3, 'sc_dark', 16, 8)
    k.lathe([(0, 1.5), (.14, 1.55), (.14, 0)], 'sc_dark', (-3.95, 0, 0), (-1, 0, 0), 36); k.lathe([(0, 0), (0, 1.5)], 'sc_mli', (-3.95, 0, 0), (-1, 0, 0), 36)
    for y in (.72, -.72): k.bell((-4.65, y, 0), (-1, 0, 0), .13, .56, 1.35, 32)
    for s in (1, -1):
        k.tube((-2.7, s * 1.0, 0), (-2.7, s * 2.2, 0), .07, 'sc_metal', 8); k.panel((-3.7, s * 2.2, 0), (2.0, 0, 0), (0, s * 3.4, 0), 1, 3, .06, .05); k.empty('tip_red' if s > 0 else 'tip_green', (-2.7, s * 5.7, 0), (0, s, 0))
        k.rcs((-1.75, s * 1.2, 1.2), (0, s, 1), k=.2); k.rcs((-1.75, s * 1.2, -1.2), (0, s, -1), k=.2)
        k.decal((.55, 0, 0), (1, 0, 0), 1.625, -.42 if s > 0 else math.pi + .42, 2.2, .33, RECT(8, 132, 640, 228), s < 0)
    k.tube((-1.2, 0, 1.6), (-1.2, 0, 2.5), .04); k.dish((-1.18, 0, 2.6), (.2, -.5, .8), .5); k.tube((-.4, .6, 1.5), (-.4, .75, 2.9), .015, 'sc_metal', 5)
    k.empty('flood_1', (2.7, 1.1, -1.1), (1, .1, -.1)); k.empty('flood_2', (2.7, -1.1, -1.1), (1, -.1, -.1)); k.empty('strobe_top', (-1.5, 0, 1.75), (0, 0, 1)); k.empty('nav_white', (-4.0, 0, 1.5), (-1, 0, .3)); k.empty('engine_1', (-6.0, .72, 0), (-1, 0, 0)); k.empty('cam_aft', (-3.2, 0, 2.6), (-1, 0, 0))
    finish(k, 'shuttle', f'{OUT}/ship_shuttle.glb', plume_soot(-6, -2.5, .4), extra=ex + EXTRA)

for n in sys.argv[3:]:
    bpy.ops.wm.read_factory_settings(use_empty=True); load_gateway(GW); SRC = {o.name for o in bpy.data.objects}; EXTRA.clear(); globals()[n]()
