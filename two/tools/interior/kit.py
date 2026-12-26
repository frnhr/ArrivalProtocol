"""Modular spacecraft interior, 1.5 m grid. Walls: face plane y=0, room at -y, ship structure at +y, x in +-0.75, z 0..2.7."""
import sys, math, os, glob
from kitlib import *
OUT = sys.argv[1]; H = 2.7; T = .75
PC = []
def ctx_wall(p):  # floor, ceiling and neighbouring walls for the AO rays
    return [[(-3, -4, 0), (3, -4, 0), (3, .6, 0), (-3, .6, 0)], [(-3, .45, 0), (3, .45, 0), (3, .45, H), (-3, .45, H)]]
def done(p, ctx=()):
    PC.append((p, bake_ao(p, ctx))); print(p.name, p.ntris(), flush=True)
def bolts(p, x0, z0, x1, z1, y, nx=2, nz=2, s=.016, mat='steel'):
    for i in range(nx):
        for j in range(nz):
            p.box(mat, (x0 + (x1 - x0) * (i / max(nx - 1, 1)), y, z0 + (z1 - z0) * (j / max(nz - 1, 1))), (s, .012, s), bev=.004, skip='Y')
def panel(p, x0, z0, x1, z1, y, mat, t=.03, bev=.008, bolt=True, tilt=0):
    p.box(mat, ((x0 + x1) / 2, y + t / 2, (z0 + z1) / 2), (x1 - x0, t, z1 - z0), bev=bev, skip='Y')
    if bolt: bolts(p, x0 + .04, z0 + .04, x1 - .04, z1 - .04, y - .003)
def louvre(p, x0, z0, x1, z1, y, n, mat, back='dark'):
    p.poly('black', [(x0, y + .07, z0), (x1, y + .07, z0), (x1, y + .07, z1), (x0, y + .07, z1)])
    h = (z1 - z0) / n
    for i in range(n): p.box(mat, ((x0 + x1) / 2, y + .03, z0 + h * (i + .5)), (x1 - x0, .008, h * 1.05), bev=.002, rot=(-42, 0, 0), skip='xX')
def frame(p, x0, z0, x1, z1, y, w, t, mat):
    p.box(mat, ((x0 + x1) / 2, y, z0 + w / 2), (x1 - x0, t, w)); p.box(mat, ((x0 + x1) / 2, y, z1 - w / 2), (x1 - x0, t, w))
    p.box(mat, (x0 + w / 2, y, (z0 + z1) / 2), (w, t, z1 - z0 - 2 * w)); p.box(mat, (x1 - w / 2, y, (z0 + z1) / 2), (w, t, z1 - z0 - 2 * w))
def handrail(p, x0, x1, z, y=-.09, mat='accent'):
    p.tube(mat, [(x0, .0, z), (x0, y, z), (x1, y, z), (x1, .0, z)], .016, seg=8, bend=.04, steps=3)
    for x in (x0, x1): p.box('steel', (x, -.004, z), (.06, .016, .09), bev=.004, skip='Y')
def cable(p, pts, r=.012, mat='rubber'): p.tube(mat, pts, r, seg=6, bend=.12, steps=3)
def leds(p, x, z, y, n, dx=.03, mats=('led_g', 'led_a')):
    for i in range(n): p.box(mats[p.r.randrange(len(mats))], (x + i * dx, y, z), (.009, .008, .009), bev=.0, skip='Y')
def decal(p, x0, z0, x1, z1, y, cell):  # cell in an 4x8 atlas, wide labels
    u, v = (cell % 4) / 4, 1 - (cell // 4 + 1) / 8
    p.uvquad('decal', (x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), (u, v, u + .25, v + .125))
def screen(p, a, b, c, d, cell):
    u, v = (cell % 4) / 4, 1 - (cell // 4 + 1) / 4; p.uvquad('screen', a, b, c, d, (u + .002, v + .002, u + .248, v + .248))

def wall(name, back=True, ribs=True, cornice=True, skirt=True):
    p = Piece(name)
    if skirt:
        p.box('dark', (0, .06, .11), (1.5, .16, .22), bev=.02, skip='xXzY'); p.box('steel', (0, -.028, .215), (1.5, .02, .03), bev=.004, skip='xX')
    if ribs:
        for x in (-T, T):
            sg = 1 if x > 0 else -1
            p.box('paintB', (x - sg * .035, .02, 1.36), (.07, .20, 2.28), bev=.012, skip='zZY' + ('X' if sg > 0 else 'x'), sub=.45)
            for z in (.5, 1.1, 1.7, 2.2): p.box('steel', (x - sg * .035, -.083, z), (.02, .012, .02), bev=.004, skip='Y')
    if cornice:  # cable tray with bundles, over a sloped housing
        p.poly('paintB', [(-T, .02, 2.28), (T, .02, 2.28), (T, -.2, 2.46), (-T, -.2, 2.46)][::1], wear=0)
        p.box('paintB', (0, -.205, 2.475), (1.5, .03, .05), bev=.006, skip='xX')
        p.poly('dark', [(-T, -.2, 2.47), (T, -.2, 2.47), (T, .2, 2.47), (-T, .2, 2.47)])
        for i, (y, r, m) in enumerate(((-.15, .022, 'rubber'), (-.105, .017, 'cable'), (-.065, .020, 'rubber'), (-.02, .03, 'galv'), (.05, .035, 'paintA'))):
            p.tube(m, [(-T, y, 2.475 + r), (-.2, y + (p.r.random() - .5) * .02, 2.475 + r), (.3, y + (p.r.random() - .5) * .02, 2.478 + r), (T, y, 2.475 + r)], r, seg=7, bend=.05, steps=1)
        for x in (-.4, .4): p.box('steel', (x, -.07, 2.54), (.03, .30, .012), bev=.003)
    if back: p.grid('dark', (-T, .28, .2), (1.5, 0, 0), (0, 0, 2.3), 3, 4)
    return p
R = dict(ctx=None)

def w_panel():
    p = wall('wall_panel', back=False)
    p.grid('dark', (-T, .05, .2), (1.5, 0, 0), (0, 0, 2.2), 3, 4)
    panel(p, -.67, .25, .67, .92, -.0, 'paintA'); panel(p, -.67, .945, -.01, 2.02, -.0, 'paintA'); panel(p, .01, .945, .67, 2.02, 0, 'paintA')
    panel(p, -.67, 2.045, .67, 2.27, .005, 'paintB', bolt=False)
    for x in (-.45, .45): bolts(p, x, .98, x, 1.98, -.003, 1, 4)
    p.box('paintB', (.33, -.02, 1.5), (.30, .05, .42), bev=.012, skip='Y'); bolts(p, .21, 1.32, .45, 1.68, -.047)
    decal(p, .22, 1.52, .44, 1.62, -.0465, 0); decal(p, -.58, .72, -.28, .84, -.0015, 1)
    handrail(p, -.55, .0, 1.12)
    done(p, ctx_wall(p))
def w_panel2():
    p = wall('wall_panel2', back=False); p.grid('dark', (-T, .06, .2), (1.5, 0, 0), (0, 0, 2.2), 3, 4)
    for i, x in enumerate((-.67, -.22, .23)):
        panel(p, x, .25, x + .43, 1.28, .0, 'paintA', bolt=True); panel(p, x, 1.305, x + .43, 2.27, .0, 'paintA' if i != 1 else 'paintB')
        for z in (.45, .6, .75) if i == 1 else (): p.box('black', (x + .215, -.001, z), (.28, .006, .05), bev=.002, skip='Y')
    p.tube('galv', [(-T, -.05, 1.292), (T, -.05, 1.292)], .024, seg=8)
    for x in (-.45, 0, .45): p.box('steel', (x, -.035, 1.292), (.03, .07, .065), bev=.005, skip='Y')
    p.box('accent', (.44, -.035, 1.72), (.2, .07, .28), bev=.012, skip='Y'); p.box('steel', (.44, -.075, 1.70), (.05, .02, .11), bev=.004); decal(p, .35, 1.78, .53, 1.85, -.0715, 2)
    cable(p, [(.44, -.03, 1.86), (.44, -.03, 2.3)], .014); decal(p, -.62, 2.12, -.32, 2.22, -.0015, 3)
    done(p, ctx_wall(p))
def w_pipes():
    p = wall('wall_pipes')
    for x, r, m in ((-.56, .07, 'galv'), (-.38, .045, 'paintA'), (-.26, .045, 'accent'), (.56, .055, 'rust')): 
        p.tube(m, [(x, .12, .15), (x, .12, 2.5)], r, seg=12)
        for z in (.42, 1.3, 2.15): p.cyl('steel', (x, .12, z), (x, .12, z + .035), r * 1.35, seg=12)
    p.tube('galv', [(-.10, .10, .15), (-.10, .10, .95), (.36, .10, .95), (.36, .10, 2.5)], .06, seg=12, bend=.14, steps=5)
    p.cyl('steel', (-.10, .10, .7), (-.10, .10, .74), .1); p.cyl('steel', (.36, .10, 1.5), (.36, .10, 1.54), .1); p.cyl('steel', (.10, .10, .95), (.14, .10, .95), .1)
    # valve
    p.cyl('dark', (.36, .10, 1.25), (.36, -.06, 1.25), .035); wh = [(.36 + .1 * math.cos(a), -.07, 1.25 + .1 * math.sin(a)) for a in [i * math.pi / 6 for i in range(13)]]
    p.tube('accent', wh, .012, seg=6, bend=.01, steps=1)
    for a in (0, 2.1, 4.2): p.tube('accent', [(.36, -.07, 1.25), (.36 + .1 * math.cos(a), -.07, 1.25 + .1 * math.sin(a))], .008, seg=5)
    for z in (.55, 1.1, 1.75, 2.2): p.box('paintB', (0, .20, z), (1.36, .04, .07), bev=.006, skip='xX')
    p.cyl('paintA', (.1, .10, 1.62), (.1, -.02, 1.62), .075, seg=16); p.cyl('plastic', (.1, -.021, 1.62), (.1, -.024, 1.62), .062, seg=16)
    p.tube('steel', [(.1, .1, 1.62), (.1, .15, 1.2), (.1, .15, .95)], .012, seg=6)
    cable(p, [(-.7, .05, 2.4), (-.65, .02, 1.6), (-.15, .0, 1.35), (.05, .04, 1.9), (.65, .03, 2.05), (.7, .05, 2.4)], .014, 'cable')
    decal(p, .20, 1.72, .5, 1.82, .03, 4); done(p, ctx_wall(p))
def w_lockers():
    p = wall('wall_lockers', back=False)
    for i in range(3):
        x = -.67 + i * .449; m = 'paintB'
        p.poly('black', [(x, .03, .23), (x + .449, .03, .23), (x + .449, .03, 2.28), (x, .03, 2.28)])
        p.box(m, (x + .222, -.02, 1.25), (.43, .07, 2.0), bev=.012, skip='Y')
        for z in (1.95, 1.99, 2.03, 2.07): p.box('black', (x + .222, -.0555, z), (.22, .004, .014), bev=0, skip='Y')
        for z in (.38, .42, .46): p.box('black', (x + .222, -.0555, z), (.22, .004, .014), bev=0, skip='Y')
        p.box('steel', (x + .37, -.07, 1.2), (.035, .035, .16), bev=.006, skip='Y'); p.box('dark', (x + .37, -.09, 1.22), (.02, .02, .09), bev=.004)
        p.box('plastic', (x + .2, -.057, 1.72), (.16, .006, .07), bev=.002, skip='Y'); decal(p, x + .125, 1.69, x + .275, 1.75, -.0615, 5 + i)
        for z in (.6, 1.9): p.cyl('steel', (x + .012, -.06, z), (x + .012, -.06, z + .1), .009, seg=6)
    done(p, ctx_wall(p))
def w_rack():
    p = wall('wall_rack', back=True)
    for cx in (-.345, .345):
        frame(p, cx - .32, .24, cx + .32, 2.26, .0, .035, .12, 'dark'); z = .29
        while z < 2.15:
            h = p.r.choice((.09, .09, .135, .18, .225)); h = min(h, 2.225 - z); y = -.015 - p.r.random() * .015
            m = p.r.choice(('dark', 'dark', 'steel', 'paintA', 'paintB'))
            p.box(m, (cx, y + .1, z + h / 2), (.565, .2, h - .008), bev=.005, skip='Y')
            for sx in (-.25, .25): p.tube('steel', [(cx + sx, y, z + h * .2), (cx + sx, y - .03, z + h * .2), (cx + sx, y - .03, z + h * .8), (cx + sx, y, z + h * .8)], .006, seg=5, bend=.01, steps=1)
            k = p.r.random()
            if k < .4: leds(p, cx - .2, z + h * .6, y - .003, p.r.randrange(3, 9))
            elif k < .6:
                for q in range(int(h / .02) - 1): p.box('black', (cx + .03, y - .001, z + .018 + q * .02), (.3, .004, .009), bev=0, skip='Y')
            elif k < .8 and h > .12: screen(p, (cx - .17, y - .002, z + .02), (cx + .03, y - .002, z + .02), (cx + .03, y - .002, z + h - .02), (cx - .17, y - .002, z + h - .02), p.r.randrange(16)); leds(p, cx + .08, z + h * .5, y - .003, 4)
            else:
                for q in range(6): p.cyl('steel', (cx - .18 + q * .07, y, z + h / 2), (cx - .18 + q * .07, y - .02, z + h / 2), .012, seg=8)
            z += h
    for i in range(6):
        x = -.62 + i * .24; a = p.r.uniform(1.2, 2.2); b = p.r.uniform(.5, 1.1); x2 = x + p.r.uniform(-.1, .25)
        cable(p, [(x, -.01, a), (x, -.09, a - .04), (x2, -.10, (a + b) / 2), (x2, -.08, b), (x2, -.01, b)], p.r.choice((.007, .010, .012)), p.r.choice(('rubber', 'cable', 'rubber')))
    done(p, ctx_wall(p))
def w_vent():
    p = wall('wall_vent', back=False); p.grid('dark', (-T, .09, .2), (1.5, 0, 0), (0, 0, 2.2), 3, 4)
    panel(p, -.67, 1.25, .67, 2.27, .0, 'paintA'); frame(p, -.6, .28, .6, 1.2, -.005, .06, .07, 'paintB'); louvre(p, -.54, .34, .54, 1.14, -.01, 13, 'galv')
    bolts(p, -.57, .31, .57, 1.17, -.043, 4, 2)
    p.box('galv', (0, -.08, 1.80), (1.5, .16, .34), bev=.015, skip='xXY')
    for x in (-.5, 0, .5): p.box('galv', (x, -.085, 1.80), (.035, .19, .38), bev=.004, skip='Y')
    for x in (-.25, .25): louvre(p, x - .14, 1.72, x + .14, 1.88, -.165, 5, 'dark')
    decal(p, -.62, 1.35, -.32, 1.45, -.0015, 8); done(p, ctx_wall(p))
def w_pad():
    p = wall('wall_pad', back=False, ribs=False); p.grid('dark', (-T, .10, .2), (1.5, 0, 0), (0, 0, 2.2), 3, 4)
    def cushion(x0, z0, x1, z1, d=.07, n=6):
        def P(i, j):
            u, v = i / n, j / n; b = (1 - abs(2 * u - 1) ** 4) ** .5 * (1 - abs(2 * v - 1) ** 4) ** .5
            w = .006 * math.sin(u * 13 + x0 * 7) * math.sin(v * 9 + z0 * 5); return V((x0 + (x1 - x0) * u, .06 - (d + w) * b, z0 + (z1 - z0) * v))
        for i in range(n):
            for j in range(n):
                q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]; ns = []
                for a, bq in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                    A, B = P(min(a + .5, n), bq) - P(max(a - .5, 0), bq), P(a, min(bq + .5, n)) - P(a, max(bq - .5, 0)); ns.append(A.cross(B))
                p.poly('cloth', q, ns=ns)
    for i in range(3):
        for j, (z0, z1) in enumerate(((.24, .76), (.77, 1.29), (1.30, 1.80), (1.81, 2.27))): cushion(-.75 + i * .5, z0, -.255 + i * .5, z1)
    for x in (-.5, 0): 
        for z in (.765, 1.295, 1.805): p.cyl('steel', (x - .25 + .0, .02, z), (x - .25, -.0, z), .02, seg=8)
    p.tube('cloth2', [(-T, -.03, 1.295), (T, -.03, 1.295)], .013, seg=5); handrail(p, -.4, .4, 1.05, -.12); done(p, ctx_wall(p))
def w_console():
    p = wall('wall_console', back=False); p.grid('dark', (-T, .1, .2), (1.5, 0, 0), (0, 0, 2.2), 3, 4)
    panel(p, -.67, .25, .67, .82, 0, 'paintB'); panel(p, -.67, 1.92, .67, 2.27, 0, 'paintA')
    p.box('paintA', (0, -.10, .86), (1.34, .32, .07), bev=.012, skip='Y')  # shelf desk
    p.poly('dark', [(-.62, -.24, .897), (.62, -.24, .897), (.62, -.02, .94), (-.62, -.02, .94)])
    for r in range(4):
        for c in range(14): p.box('plastic' if (r * 7 + c * 3) % 11 else 'accent', (-.52 + c * .037, -.215 + r * .045, .912 + r * .0085), (.028, .03, .014), bev=.003, skip='z')
    for c in range(8): p.cyl('steel', (.1 + c * .06, -.14, .92), (.1 + c * .06, -.14, .95), .012, seg=8)
    for c in range(6): p.box('led_a' if c % 3 == 0 else 'led_g', (.12 + c * .06, -.07, .935), (.012, .012, .008), bev=0)
    frame(p, -.67, .95, .67, 1.90, .0, .05, .12, 'paintB')
    for i, (x0, x1) in enumerate(((-.6, -.02), (.02, .6))):
        p.box('dark', ((x0 + x1) / 2, .03, 1.53), (x1 - x0, .08, .62), bev=.02, skip='Y'); screen(p, (x0 + .04, -.012, 1.27), (x1 - .04, -.012, 1.27), (x1 - .04, -.012, 1.79), (x0 + .04, -.012, 1.79), i * 3 + 1)
        for q in range(8): p.box('steel', (x0 + .06 + q * .065, .015, 1.10), (.03, .05, .02), bev=.004)
    p.poly('dark', [(-.62, .04, 1.0), (.62, .04, 1.0), (.62, .04, 1.22), (-.62, .04, 1.22)]); decal(p, -.6, 2.0, -.2, 2.13, -.0015, 9); done(p, ctx_wall(p))
def w_breaker():
    p = wall('wall_breaker', back=False); p.grid('dark', (-T, .06, .2), (1.5, 0, 0), (0, 0, 2.2), 3, 4); panel(p, -.67, .25, .67, 2.27, 0, 'paintA', bolt=True)
    p.box('paintB', (-.33, -.07, 1.32), (.52, .14, .9), bev=.012, skip='Y'); p.box('black', (-.33, -.1405, 1.32), (.42, .004, .74), bev=0, skip='Y')
    for r in range(5):
        for c in range(7): p.box('dark', (-.5 + c * .057, -.15, 1.04 + r * .14), (.046, .024, .10), bev=.004, skip='Y'); p.box('plastic' if (r + c) % 5 else 'accent', (-.5 + c * .057, -.17, 1.055 + r * .14 - (.03 if (r * c) % 7 == 3 else 0)), (.014, .024, .03), bev=.003)
    p.box('paintB', (-.02, -.18, 1.32), (.02, .42, .84), bev=.004, rot=(0, 0, 0)); decal(p, -.55, 1.80, -.12, 1.90, -.0015, 10)
    p.box('accent', (.36, -.05, 1.5), (.30, .10, .34), bev=.012, skip='Y'); p.cyl('dark', (.36, -.1, 1.5), (.36, -.14, 1.5), .06); p.box('steel', (.36, -.15, 1.5), (.03, .03, .16), bev=.005); decal(p, .22, 1.73, .5, 1.83, -.0015, 11)
    for x in (-.5, -.4, -.3, -.2): p.tube('galv', [(x, -.05, 1.77), (x, -.05, 2.35)], .018, seg=8)
    for x in (.3, .42): p.tube('galv', [(x, -.04, 1.67), (x, -.04, 2.35)], .014, seg=8)
    p.tube('galv', [(.36, -.04, 1.33), (.36, -.04, .8), (-.33, -.04, .6), (-.33, -.04, .87)], .02, seg=8, bend=.08); done(p, ctx_wall(p))
def w_window():
    p = wall('wall_window', back=False); zc = 1.42; w, h = .56, .46; o = []
    # octagonal opening through a deep splayed frame
    def octo(w, h, c, y): return [V((-w, y, zc - h + c)), V((-w + c, y, zc - h)), V((w - c, y, zc - h)), V((w, y, zc - h + c)), V((w, y, zc + h - c)), V((w - c, y, zc + h)), V((-w + c, y, zc + h)), V((-w, y, zc + h - c))]
    A = octo(w, h, .14, 0); B = octo(w - .05, h - .05, .12, .10); C = octo(w - .05, h - .05, .12, .34); O = [V((-.67, 0, .25)), V((-.67, 0, .25)), V((.67, 0, .25)), V((.67, 0, .25)), V((.67, 0, 2.27)), V((.67, 0, 2.27)), V((-.67, 0, 2.27)), V((-.67, 0, 2.27))]
    O[0] = V((-.67, 0, zc - h + .14)); O[7] = V((-.67, 0, zc + h - .14)); O[3] = V((.67, 0, zc - h + .14)); O[4] = V((.67, 0, zc + h - .14)); O[1] = V((-w + .14, 0, .25)); O[2] = V((w - .14, 0, .25)); O[5] = V((w - .14, 0, 2.27)); O[6] = V((-w + .14, 0, 2.27))
    cor = {0: V((-.67, 0, .25)), 2: V((.67, 0, .25)), 4: V((.67, 0, 2.27)), 6: V((-.67, 0, 2.27))}
    for i in range(8):
        j = (i + 1) % 8; q = [O[i]] + ([cor[i]] if i in cor else []) + [O[j], A[j], A[i]]; p.poly('paintA', q)
        p.poly('steel', [A[i], A[j], B[j], B[i]], wear=.6); p.poly('dark', [B[i], B[j], C[j], C[i]])
        m = (A[i] + A[j]) / 2; m = m + (V((0, 0, zc)) - m) * -.06; p.box('steel', (m.x, -.004, m.z), (.022, .014, .022), bev=.005, skip='Y')
    p.poly('glass', [q + V((0, -.12, 0)) for q in C]); p.box('steel', (0, .30, zc), (.03, .05, .86), bev=.006, skip='zZ')
    handrail(p, -.4, .4, .72, -.1); decal(p, -.62, 2.12, -.32, 2.22, -.0015, 12)
    # hull reveal outside
    p.poly('dark', [(-T, .36, 0), (-T, .36, H), (T, .36, H), (T, .36, 0)]) if False else None
    done(p, ctx_wall(p)[:1])
def post():
    p = Piece('wall_post')  # convex corner: post at origin corner, faces -x and -y
    p.box('paintB', (.05, .05, 1.35), (.22, .22, 2.7), bev=.03, skip='zZ'); 
    for z in (.4, 1.35, 2.2): p.box('steel', (.05, .05, z), (.24, .24, .05), bev=.02, skip='')
    p.box('dark', (.05, .05, .11), (.26, .26, .22), bev=.02, skip='z'); done(p, [[(-2, -2, 0), (2, -2, 0), (2, 2, 0), (-2, 2, 0)]])

FC = lambda z=1.4: [[(-3, -3, z), (-3, 3, z), (3, 3, z), (3, -3, z)]] if False else []
def f_plate(name, mat, m2='dark'):
    p = Piece(name); p.poly('black', [(-T, -T, -.05), (T, -T, -.05), (T, T, -.05), (-T, T, -.05)])
    if mat == 'walk':
        for x in (-.375, .375): p.box('walk', (x, 0, -.012), (.738, 1.488, .024), bev=.003, skip='z', off=(0, 0))
        for x in (-.72, -.03, .03, .72): 
            for y in (-.7, .7): p.box('steel', (x, y, .001), (.03, .03, .006), bev=.002, skip='z')
    elif mat == 'plate':
        p.box('plate', (0, 0, -.015), (1.49, 1.49, .03), bev=.004, skip='z', off=(0, 0))
        for x in (-.7, 0, .7):
            for y in (-.7, .7): p.cyl('steel', (x, y, 0), (x, y, .003), .014, seg=8)
    elif mat == 'deck':
        for x in (-.375, .375):
            for y in (-.375, .375): p.box('deck', (x, y, -.015), (.742, .742, .03), bev=.004, skip='z')
        for x in (-.7, -.05, .05, .7):
            for y in (-.7, -.05, .05, .7): p.cyl('steel', (x, y, 0), (x, y, .003), .010, seg=6)
    done(p)
def f_trench():
    p = Piece('floor_trench'); z = -.32
    p.grid('dark', (-T, -T, z), (1.5, 0, 0), (0, 1.5, 0), 4, 4)
    for sg in (-1, 1): p.box('dark', (sg * .70, 0, z / 2), (.1, 1.5, -z), bev=.004, skip='zyY'); p.box('dark', (0, sg * .70, z / 2), (1.3, .1, -z), bev=.004, skip='zxX')
    for x, r, m, h in ((-.5, .06, 'galv', .1), (-.33, .035, 'accent', .08), (-.2, .05, 'rust', .09), (.05, .09, 'paintA', .13), (.3, .03, 'rubber', .06), (.38, .025, 'cable', .06), (.5, .045, 'galv', .16)):
        p.tube(m, [(x, -.66, z + h), (x, .66, z + h)], r, seg=10)
        for y in (-.3, .35): p.cyl('steel', (x, y, z + h), (x, y + .03, z + h), r * 1.3, seg=10)
    n = 15
    for i in range(n): p.box('steel', (-.65 + 1.3 * i / (n - 1), 0, -.018), (.010, 1.4, .036), bev=.0, skip='yYz')
    for y in (-.66, -.33, 0, .33, .66): p.box('steel', (0, y, -.012), (1.32, .014, .024), bev=0, skip='xXz')
    done(p)
CC = [[(-3, -3, -2.7), (3, -3, -2.7), (3, 3, -2.7), (-3, 3, -2.7)]]
def ceil(name, kind):  # z=0 is ceiling plane, room below
    p = Piece(name)
    p.grid('paintB', (-T, T, .12), (1.5, 0, 0), (0, -1.5, 0), 3, 3)
    for y in (-.72, .72): p.box('paintB', (0, y, .04), (1.5, .06, .16), bev=.01, skip='xXZ')
    if kind == 'light':
        p.box('paintA', (0, 0, .03), (1.36, .42, .14), bev=.02, skip='Z')
        p.box('dark', (0, 0, -.045), (1.26, .30, .02), bev=.004, skip='Z')
        for y in (-.075, .075): p.cyl('tube', (-.58, y, -.062), (.58, y, -.062), .019, seg=8); p.box('plastic', (-.6, y, -.06), (.05, .05, .05)); p.box('plastic', (.6, y, -.06), (.05, .05, .05))
        for i in range(9): p.box('steel', (-.56 + i * .14, 0, -.095), (.006, .28, .02), bev=0, skip='Z')
        for y in (-.14, .14): p.box('steel', (0, y, -.09), (1.24, .008, .03), bev=0)
        p.tube('galv', [(-T, .5, .02), (T, .5, .02)], .04, seg=8); p.tube('rubber', [(-T, -.45, .03), (0, -.43, .0), (T, -.45, .03)], .022, seg=6); p.tube('cable', [(-T, -.5, .03), (T, -.5, .03)], .018, seg=6)
    if kind == 'pipes':
        for y, r, m in ((-.52, .08, 'galv'), (-.32, .05, 'paintA'), (-.18, .035, 'accent'), (.1, .10, 'cloth2'), (.38, .03, 'rubber'), (.45, .025, 'cable'), (.55, .05, 'rust')):
            p.tube(m, [(-T, y, -.02), (T, y, -.02)], r, seg=10)
            p.cyl('steel', (-.1 + y * .3, y, -.02), (-.06 + y * .3, y, -.02), r * 1.3, seg=10)
        for x in (-.4, .4): p.box('steel', (x, 0, .06), (.04, 1.4, .03), bev=.004)
    if kind == 'duct':
        p.box('galv', (0, .1, -.08), (1.5, .62, .32), bev=.02, skip='xXZ')
        for x in (-.7, -.2, .3): p.box('galv', (x, .1, -.08), (.03, .67, .37), bev=.004, skip='Z')
        louvre_y = -.245; p.box('black', (.05, .1, louvre_y), (.3, .34, .008), bev=0, skip='Z')
        for i in range(8): p.box('dark', (.05, -.05 + i * .043, louvre_y - .01), (.3, .03, .004), rot=(35, 0, 0), bev=0)
        p.tube('rubber', [(-T, -.48, .02), (T, -.48, .02)], .03, seg=6); p.tube('cable', [(-T, -.56, .03), (.1, -.58, -.02), (T, -.56, .03)], .02, seg=6)
    done(p, CC)

def door():  # tile-sized bulkhead passage along y; opening 1.1 x 2.1
    p = Piece('door_frame'); w = .54; h = 2.08; c = .16
    def ring(w, h, c, y, z0=0.0): return [V((-w, y, z0)), V((-w, y, h - c)), V((-w + c, y, h)), V((w - c, y, h)), V((w, y, h - c)), V((w, y, z0))]
    prof = [(.76, 2.45, .05, -.80), (.70, 2.36, .18, -.86), (.62, 2.22, .18, -.86), (.58, 2.12, .16, -.80), (.58, 2.12, .16, -.14), (.54, 2.07, .16, -.10), (.54, 2.07, .16, -.06)]
    mats = ['paintB', 'hazard', 'paintB', 'paintA', 'steel', 'dark']
    for sg in (1, -1):
        for k in range(len(prof) - 1):
            A, B = ring(*prof[k][:3], prof[k][3] * sg), ring(*prof[k + 1][:3], prof[k + 1][3] * sg)
            for i in range(5):
                q = [A[i], A[i + 1], B[i + 1], B[i]]; q = q if sg < 0 else q[::-1]; p.poly(mats[k], q, wear=.8 if k in (0, 2, 4) else .0)
        # recess where leaves slide, rib details in the passage
        for sx in (-1, 1):
            for z in (.45, 1.2): p.box('paintB', (sx * .57, sg * .47, z + .2), (.05, .4, .5), bev=.012, skip='X' if sx > 0 else 'x')
            p.tube('galv', [(sx * .555, sg * .2, 0), (sx * .555, sg * .2, 1.98)], .02, seg=6)
        y = -.865 * sg; p.box('dark', (.68, y, 1.25), (.10, .05, .20), bev=.01); p.box('plastic', (.68, y - .027 * sg, 1.22), (.06, .01, .08), bev=.002)
        p.box('steel', (0, sg * .5, .012), (1.12, .5, .024), bev=.006, skip='z'); p.box('plate', (0, sg * .5, .02), (1.0, .44, .022), bev=.004, skip='z')
        p.box('paintB', (0, sg * .84, 2.58), (1.5, .1, .24), bev=.015, skip='xXZ')
        p.poly('decal', [(-.3 * -sg, -.8 * -sg - .056 * -sg, 2.50), (.3 * -sg, -.856 * -sg, 2.50), (.3 * -sg, -.856 * -sg, 2.64), (-.3 * -sg, -.856 * -sg, 2.64)][::1], uvs=[(0, .375), (.25, .375), (.25, .5), (0, .5)]) if False else None
    p.box('steel', (0, 0, .012), (1.16, .5, .03), bev=.004, skip='z'); p.box('black', (0, 0, .03), (1.1, .05, .004), bev=0)
    done(p, [[(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)]])
    p = Piece('door_leaf')  # leaf covers x -0.56..0
    p.box('paintA', (-.29, 0, 1.06), (.58, .09, 2.1), bev=.014)
    for sg in (-1, 1):
        p.box('paintB', (-.30, sg * .05, 1.5), (.40, .03, .62), bev=.014); p.box('paintB', (-.30, sg * .05, .62), (.40, .03, .74), bev=.014)
        for z in (.4, .55, .7, .85): p.box('dark', (-.30, sg * .066, z), (.3, .012, .035), bev=.004)
        p.box('hazard', (-.03, sg * .0475, 1.06), (.05, .008, 2.06), bev=.002); p.box('steel', (-.12, sg * .075, 1.12), (.05, .05, .2), bev=.008)
        for z in (1.28, 1.72): p.box('steel', (-.45, sg * .067, z), (.03, .012, .03), bev=.004); p.box('steel', (-.15, sg * .067, z), (.03, .012, .03), bev=.004)
    p.box('rubber', (0, 0, 1.06), (.02, .06, 2.08), bev=.006); done(p, [[(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)]])

FL = [[(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)]]
def crate(p, c, d, mat, rotz=0, lid=True):
    old = p.m; p.m = old @ Matrix.Translation(V(c)) @ Matrix.Rotation(math.radians(rotz), 4, 'Z'); x, y, z = d
    p.box(mat, (0, 0, z / 2), (x - .03, y - .03, z - .02), bev=.01, sub=.24)
    for sx in (-1, 1):
        for sy in (-1, 1): p.box('dark', (sx * (x / 2 - .03), sy * (y / 2 - .03), z / 2), (.06, .06, z), bev=.012)
    for zz in (.03, z * .72, z - .03):
        for sy in (-1, 1): p.box(mat if zz != z * .72 else 'steel', (0, sy * (y / 2 - .012), zz), (x - .1, .024, .045), bev=.006)
        for sx in (-1, 1): p.box(mat, (sx * (x / 2 - .012), 0, zz), (.024, y - .1, .045), bev=.006)
    for sy in (-1, 1):
        for sx in (-.28, .28): p.box('steel', (sx * x, sy * (y / 2 + .006), z * .74), (.05, .03, .1), bev=.006)
        p.tube('steel', [(-.07, sy * y / 2, z * .5), (-.07, sy * (y / 2 + .035), z * .47), (.07, sy * (y / 2 + .035), z * .47), (.07, sy * y / 2, z * .5)], .008, seg=5, bend=.02, steps=1)
    p.m = p.m @ Matrix.Translation(V((0, -y / 2 - .002 + .0145, 0))); decal(p, -.3 * x, z * .18, .05 * x, z * .18 + .1, -.001, p.r.randrange(13, 20)); p.m = old
def props():
    p = Piece('crates'); crate(p, (-.02, .05, 0), (1.2, .8, .62), 'crateA', 3); crate(p, (-.2, .02, .62), (.62, .5, .38), 'crateB', -9); p.box('cloth2', (.36, .08, .70), (.4, .5, .15), bev=.05, rot=(0, 0, 14)); done(p, FL)
    p = Piece('crates_tall'); crate(p, (0, 0, 0), (1.3, .95, .75), 'crateB', 0); crate(p, (.03, .02, .75), (1.2, .85, .62), 'crateA', 2.5); crate(p, (-.22, 0, 1.37), (.7, .6, .42), 'crateB', -7)
    for x in (-.4, .42): p.tube('accent', [(x, -.5, .0), (x, -.5, 1.40), (x, .5, 1.40), (x, .5, 0)], .012, seg=5, bend=.05, steps=2)
    done(p, FL)
    p = Piece('pallet'); 
    for y in (-.45, 0, .45): p.box('dark', (0, y, .05), (1.3, .1, .1), bev=.006)
    for i in range(7): p.box('galv', (-.57 + i * .19, 0, .11), (.14, 1.1, .022), bev=.004)
    crate(p, (-.3, .1, .121), (.62, .8, .5), 'crateA', 1); p.cyl('paintA', (.32, .25, .121), (.32, .25, .75), .2, seg=18); p.cyl('steel', (.32, .25, .75), (.32, .25, .80), .06); p.cyl('accent', (.32, -.22, .121), (.32, -.22, .7), .17, seg=18); p.dome('accent', (.32, -.22, .7), (0, 0, 1), .17, .1); done(p, FL)
    # consoles
    p = Piece('console'); 
    def desk(p, w=1.36):
        p.box('paintB', (0, .12, .34), (w, .56, .60), bev=.02, skip='z'); p.box('dark', (0, .10, .03), (w - .06, .5, .06), bev=.004, skip='z')
        for i in range(3): panel(p, -w / 2 + .03 + i * (w - .04) / 3, .12, -w / 2 + (i + 1) * (w - .04) / 3, .58, -.17, 'paintA', t=.02)
        a, b, c, d = (-w / 2, -.36, .66), (w / 2, -.36, .66), (w / 2, .1, .80), (-w / 2, .1, .80)
        p.poly('paintA', [a, b, c, d], wear=.1); p.box('paintB', (0, -.36, .64), (w, .035, .05), bev=.012); p.poly('paintB', [(-w / 2, .1, .62), (-w / 2, -.36, .62), a, d][::1]); p.poly('paintB', [(w / 2, -.36, .62), (w / 2, .1, .62), c, b])
        p.poly('paintB', [(-w / 2, -.36, .62), (-w / 2, -.16, .62), (w / 2, -.16, .62), (w / 2, -.36, .62)])
        S = lambda x, t, e=.0: (x, -.36 + .46 * t, .66 + .14 * t + e)
        for r in range(4):
            for q in range(15): p.box('plastic' if (r * 5 + q) % 9 else 'accent', (*S(-w / 2 + .1 + q * .042, .15 + r * .13)[:2], S(0, .15 + r * .13)[2] + .006), (.032, .042, .02), bev=.004, rot=(17, 0, 0), skip='z')
        for q in range(9): p.cyl('steel', S(.12 + q * .055, .25), S(.12 + q * .055, .25, .03), .013, seg=8)
        for q in range(9): p.box('led_a' if q % 4 == 0 else 'led_g', S(.12 + q * .055, .45, .005), (.014, .014, .01), bev=0, skip='z')
        for q in range(3): p.cyl('dark', S(.18 + q * .15, .72), S(.18 + q * .15, .72, .012), .05, seg=14)
        # hood with monitors
        p.box('paintB', (0, .27, 1.02), (w, .24, .46), bev=.03)
        for i in range(3):
            x = -w / 2 + .23 + i * .45; p.box('dark', (x, .14, 1.04), (.40, .05, .34), bev=.015, rot=(-8, 0, 0))
            c8, s8 = math.cos(math.radians(8)), math.sin(math.radians(8)); f = lambda u, v: (x + u, .1125 + v * s8 * 1.0, 1.04 + v * c8)
            screen(p, f(-.17, -.135), f(.17, -.135), f(.17, .135), f(-.17, .135), (i * 5 + 2) % 16)
        for i in range(7): p.box('black', (-.45 + i * .15, .392, 1.0), (.1, .006, .3), bev=0, skip='y')
        cable(p, [(-.3, .4, .5), (-.3, .5, .3), (-.1, .55, .02), (.3, .6, .015)], .018); cable(p, [(.3, .4, .6), (.32, .47, .3), (.45, .5, .02), (.7, .5, .015)], .014, 'cable')
    desk(p); done(p, FL)
    p = Piece('seat'); p.cyl('steel', (0, 0, 0), (0, 0, .04), .24, seg=16); p.cyl('dark', (0, 0, .04), (0, 0, .42), .05, seg=10); p.box('cloth2', (0, 0, .48), (.5, .5, .12), bev=.04); p.box('cloth2', (0, .26, .88), (.48, .12, .76), bev=.04, rot=(-10, 0, 0)); p.box('dark', (0, .33, .86), (.42, .06, .7), bev=.02, rot=(-10, 0, 0)); p.box('cloth2', (0, .35, 1.32), (.3, .1, .18), bev=.035, rot=(-10, 0, 0))
    for s in (-1, 1): p.tube('steel', [(s * .27, .2, .46), (s * .31, .2, .7), (s * .31, -.2, .7)], .016, seg=6); p.box('rubber', (s * .31, -.04, .72), (.06, .34, .035), bev=.012)
    p.tube('rubber', [(-.15, .18, 1.2), (-.12, .1, .8), (.1, -.05, .56)], .013, seg=5); done(p, FL)
    # machinery (half cover) pump set
    p = Piece('machine'); p.box('dark', (0, 0, .06), (1.35, .95, .12), bev=.012, skip='z'); 
    for x in (-.45, .1): p.box('steel', (x, 0, .22), (.08, .5, .2), bev=.008)
    p.cyl('paintA', (-.6, 0, .52), (.12, 0, .52), .27, seg=20); p.cyl('steel', (.12, 0, .52), (.17, 0, .52), .32, seg=20); p.cyl('accent', (.17, 0, .52), (.42, 0, .52), .19, seg=16); p.cyl('steel', (.42, 0, .52), (.47, 0, .52), .24, seg=16); p.cyl('steel', (-.64, 0, .52), (-.6, 0, .52), .24, seg=16)
    for i in range(16): a = 2 * math.pi * i / 16; p.box('paintA', (-.24, .285 * math.cos(a), .52 + .285 * math.sin(a)), (.6, .03, .008), bev=0, rot=(math.degrees(a), 0, 0), skip='xX')
    for i in range(10): a = 2 * math.pi * i / 10; p.cyl('steel', (.165, .28 * math.cos(a), .52 + .28 * math.sin(a)), (.19, .28 * math.cos(a), .52 + .28 * math.sin(a)), .016, seg=6)
    p.tube('galv', [(.47, 0, .52), (.6, 0, .52), (.6, 0, 1.05), (.2, .3, 1.05), (.2, .3, .0)], .07, seg=12, bend=.14, steps=5); p.box('paintB', (-.25, 0, .86), (.36, .26, .14), bev=.014); p.box('dark', (-.25, -.3, .82), (.2, .12, .24), bev=.01); leds(p, -.32, .86, -.363, 4)
    cable(p, [(-.25, -.3, .7), (-.25, -.42, .4), (-.5, -.44, .14), (-.67, -.3, .02)], .016); p.cyl('steel', (.6, 0, .72), (.6, 0, .76), .11, seg=12); p.cyl('plastic', (.4, .3, 1.05), (.4, .16, 1.05), .055, seg=14); done(p, FL)
    # tanks
    p = Piece('tank'); p.cyl('paintA', (0, 0, .4), (0, 0, 1.75), .48, seg=28); p.dome('paintA', (0, 0, 1.75), (0, 0, 1), .48, .26, seg=28); p.dome('paintA', (0, 0, .4), (0, 0, -1), .48, .2, seg=28)
    for z in (.45, 1.1, 1.7): p.cyl('steel', (0, 0, z), (0, 0, z + .05), .495, seg=28)
    for a in range(4): t = math.pi / 4 + a * math.pi / 2; p.box('paintB', (.46 * math.cos(t), .46 * math.sin(t), .25), (.09, .09, .5), bev=.01, rot=(0, 0, math.degrees(t))); p.box('steel', (.5 * math.cos(t), .5 * math.sin(t), .012), (.18, .18, .024), bev=.004, rot=(0, 0, math.degrees(t)))
    p.cyl('steel', (0, 0, 1.98), (0, 0, 2.1), .09, seg=12); p.tube('galv', [(0, 0, 2.05), (0, 0, 2.2), (.55, 0, 2.2), (.55, 0, 0)], .045, seg=10, bend=.12); p.cyl('steel', (.55, 0, 1.2), (.55, 0, 1.25), .08); p.tube('accent', [(.55, -.12, 1.225 + .09 * math.sin(t)) if False else (.55 + .09 * math.cos(t), -.12, 1.4 + .09 * math.sin(t)) for t in [i * math.pi / 6 for i in range(13)]], .011, seg=5, bend=.01, steps=1); p.cyl('dark', (.55, 0, 1.4), (.55, -.12, 1.4), .02)
    for i in range(6): p.tube('steel', [(-.12, -.47, .6 + i * .22), (-.12, -.56, .6 + i * .22), (.12, -.56, .6 + i * .22), (.12, -.47, .6 + i * .22)], .011, seg=5, bend=.02, steps=1)
    decal(p, -.34, 1.35, -.14, 1.42, -.40, 14); done(p, FL)
    p = Piece('tank_h')
    for y in (-.3, .3): p.cyl('galv', (-.5, y, .42), (.5, y, .42), .27, seg=20); p.dome('galv', (.5, y, .42), (1, 0, 0), .27, .16, seg=20); p.dome('galv', (-.5, y, .42), (-1, 0, 0), .27, .16, seg=20)
    p.cyl('foil', (-.5, 0, .86), (.5, 0, .86), .24, seg=20); p.dome('foil', (.5, 0, .86), (1, 0, 0), .24, .14, seg=20); p.dome('foil', (-.5, 0, .86), (-1, 0, 0), .24, .14, seg=20)
    for x in (-.35, .35):
        p.box('paintB', (x, 0, .1), (.08, 1.2, .2), bev=.01); p.box('paintB', (x, -.6, .4), (.07, .05, .75), bev=.01); p.box('paintB', (x, .6, .4), (.07, .05, .75), bev=.01); p.box('steel', (x, 0, .64), (.06, 1.2, .05), bev=.008)
        for y in (-.3, .3): p.cyl('steel', (x - .02, y, .42), (x + .02, y, .42), .28, seg=20)
        p.cyl('steel', (x - .02, 0, .86), (x + .02, 0, .86), .25, seg=20)
    for y in (-.3, .3): p.tube('steel', [(.66, y, .42), (.72, y, .42), (.72, y * .3, .7), (.72, 0, .86), (.6, 0, .86)], .018, seg=6)
    done(p, FL)
    # the ship's computer
    p = Piece('server'); 
    for sx in (-.36, .36):
        p.box('dark', (sx, .0, 1.04), (.70, .92, 2.08), bev=.016, skip='z')
        for sg in (-1, 1):
            y = sg * .465; frame(p, sx - .33, .1, sx + .33, 2.02, y, .035, .03, 'paintB'); z = .14
            while z < 1.92:
                h = min(p.r.choice((.09, .13, .18)), 1.98 - z); p.box(p.r.choice(('dark', 'steel', 'dark', 'paintB')), (sx, y, z + h / 2), (.58, .025, h - .01), bev=.004)
                k = p.r.random(); yy = y + sg * .0135
                if k < .6:
                    for q in range(p.r.randrange(4, 12)): p.box(p.r.choice(('led_g', 'led_a', 'led_g', 'led_b')), (sx - .22 + q * .036, yy, z + h * .6), (.010, .006, .010), bev=0)
                elif k < .85:
                    for q in range(7): p.box('black', (sx - .24 + q * .08, yy, z + h / 2), (.055, .004, h * .55), bev=0)
                else: p.tube('steel', [(sx - .2, y, z + h / 2), (sx - .2, y + sg * .045, z + h / 2), (sx + .2, y + sg * .045, z + h / 2), (sx + .2, y, z + h / 2)], .008, seg=5, bend=.015, steps=1)
                z += h
    p.box('galv', (0, 0, 2.14), (1.2, .5, .12), bev=.012)
    for i in range(5): p.tube(p.r.choice(('rubber', 'cable')), [(-.5 + i * .2, .1, 2.1), (-.5 + i * .2, .15, 2.32), (-.45 + i * .2, .5, 2.28), (-.42 + i * .2, .56, 1.5 - i * .1), (-.4 + i * .2, .48, .9)], .018, seg=6, bend=.12)
    done(p, FL)
    # medbay bed
    p = Piece('bed'); p.box('plastic', (0, 0, .32), (.7, 1.5 - .5, .42), bev=.03); p.box('dark', (0, 0, .06), (.8, 1.1, .12), bev=.01, skip='z'); p.box('plastic', (0, 0, .57), (.86, 1.44, .07), bev=.02); p.box('cloth', (0, .02, .645), (.74, 1.32, .09), bev=.035); p.box('cloth2', (0, .52, .71), (.5, .26, .09), bev=.035)
    for s in (-1, 1): p.tube('steel', [(s * .44, -.5, .58), (s * .44, -.5, .84), (s * .44, .3, .84), (s * .44, .3, .58)], .014, seg=6, bend=.06)
    for y in (-.3, .12): p.box('accent', (0, y, .694), (.80, .05, .006), bev=.002)
    p.tube('steel', [(.5, .62, 0), (.5, .62, 1.75), (.1, .55, 1.95), (.1, .3, 1.95)], .02, seg=8, bend=.1); p.box('plastic', (.1, .25, 1.93), (.42, .32, .08), bev=.03); p.box('lampcold', (.1, .25, 1.887), (.3, .2, .008), bev=0)
    p.box('dark', (.5, .54, 1.25), (.34, .08, .26), bev=.015); screen(p, (.35, .497, 1.14), (.65, .497, 1.14), (.65, .497, 1.36), (.35, .497, 1.36), 7); done(p, FL)
    # cryo berth
    p = Piece('cryo'); p.box('paintB', (0, 0, .18), (.98, 1.48, .36), bev=.03, skip='z'); p.box('plastic', (0, 0, .43), (.92, 1.44, .16), bev=.05); p.box('cloth', (0, 0, .50), (.6, 1.25, .06), bev=.028)
    arc = [(-.42 + .84 * i / 8, .5 + .34 * math.sin(math.pi * i / 8) ** .7) for i in range(9)]
    for i in range(8): p.poly('ice', [(arc[i][0], -.62, arc[i][1]), (arc[i + 1][0], -.62, arc[i + 1][1]), (arc[i + 1][0], .45, arc[i + 1][1]), (arc[i][0], .45, arc[i][1])], ns=[(arc[i][0], 0, arc[i][1] - .45), (arc[i + 1][0], 0, arc[i + 1][1] - .45), (arc[i + 1][0], 0, arc[i + 1][1] - .45), (arc[i][0], 0, arc[i][1] - .45)])
    for y in (-.63, -.1, .46): p.tube('plastic', [(a, y, z + .01) for a, z in arc], .022, seg=6, bend=.05, steps=1)
    p.box('plastic', (0, .6, .64), (.8, .24, .34), bev=.05); p.box('dark', (0, .49, .72), (.4, .03, .16), bev=.01, rot=(-25, 0, 0)); screen(p, (-.17, .468, .655), (.17, .468, .655), (.17, .405, .785), (-.17, .405, .785), 11)
    for s in (-1, 1): p.tube('galv', [(s * .5, .7, .1), (s * .5, -.6, .1)], .03, seg=8); p.tube('rubber', [(s * .3, .72, .5), (s * .3, .78, .25), (s * .45, .74, .05)], .03, seg=8)
    done(p, FL)
    # table / workbench
    p = Piece('table'); p.box('steel', (0, 0, .88), (1.38, .74, .05), bev=.008); p.box('paintB', (.4, 0, .52), (.46, .62, .62), bev=.012); 
    for z in (.32, .52, .72): p.box('paintA', (.4, -.315, z), (.42, .02, .17), bev=.006); p.box('steel', (.4, -.335, z + .04), (.16, .02, .02), bev=.004)
    for x in (-.62, .62):
        for y in (-.31, .31): p.box('dark', (x, y, .43), (.05, .05, .86), bev=.006, skip='zZ')
    p.box('dark', (-.2, .1, .925), (.34, .24, .04), bev=.01, rot=(0, 0, 12)); p.box('plastic', (.3, .12, .96), (.24, .18, .11), bev=.02, rot=(0, 0, -20)); p.cyl('steel', (.02, -.2, .905), (.02, -.2, 1.02), .035, seg=12); p.tube('cable', [(-.5, -.2, .915), (-.3, -.1, .915), (-.4, .15, .915), (-.1, .22, .915)], .01, seg=5); done(p, FL)
    # cargo under a net
    p = Piece('net'); crate(p, (-.25, 0, 0), (.8, 1.0, .8), 'crateB', 0); crate(p, (.42, .1, 0), (.5, .8, .6), 'crateA', 4); crate(p, (-.2, .05, .8), (.7, .7, .55), 'crateA', -6); p.box('cloth2', (.4, .05, .85), (.5, .7, .48), bev=.1)
    def drape(u, v):  # over the pile
        x, y = -.78 + 1.56 * u, -.68 + 1.36 * v; ex = max(0, min(1, 1.35 - 1.35 * (abs(2 * u - 1) ** 5))); ey = max(0, min(1, 1.3 - 1.3 * (abs(2 * v - 1) ** 5)))
        return V((x * (.94 + .06 * (1 - ex)), y * (.92 + .08 * (1 - ey)), min(1.44 if u < .56 else 1.16, 3) * min(ex, 1) * min(ey, 1) + .02))
    N = 13
    for i in range(N + 1):
        p.tube('strap', [drape(i / N, j / 14) for j in range(15)], .008, seg=4, bend=.03, steps=1); p.tube('strap', [drape(j / 14, i / N) for j in range(15)], .008, seg=4, bend=.03, steps=1)
    done(p, FL)
    # reactor vessel, 3x3 tiles
    p = Piece('reactor'); p.cyl('dark', (0, 0, 0), (0, 0, .18), 1.95, seg=40); p.cyl('steel', (0, 0, .18), (0, 0, .24), 1.75, seg=40); p.cyl('paintA', (0, 0, .24), (0, 0, .95), 1.12, seg=36, r2=1.02); p.cyl('steel', (0, 0, .95), (0, 0, 1.07), 1.25, seg=36)
    for i in range(24): t = 2 * math.pi * i / 24; p.cyl('steel', (1.17 * math.cos(t), 1.17 * math.sin(t), 1.07), (1.17 * math.cos(t), 1.17 * math.sin(t), 1.14), .035, seg=6)
    p.cyl('steel', (0, 0, 1.07), (0, 0, 1.75), .92, seg=36); p.dome('steel', (0, 0, 1.75), (0, 0, 1), .92, .42, seg=36, rings=5); p.cyl('dark', (0, 0, 2.1), (0, 0, 2.6), .22, seg=18)
    for i in range(12): t = 2 * math.pi * (i + .5) / 12; c, s_ = math.cos(t), math.sin(t); p.box('paintB', (.97 * c, .97 * s_, 1.4), (.14, .05, .62), bev=.01, rot=(0, 0, math.degrees(t))); p.box('reactor', (.935 * math.cos(t + .26), .935 * math.sin(t + .26), 1.4), (.02, .16, .4), bev=0, rot=(0, 0, math.degrees(t + .26)))
    for i in range(6):
        t = 2 * math.pi * i / 6; c, s_ = math.cos(t), math.sin(t); P_ = lambda r, z, dt=0: (r * math.cos(t + dt), r * math.sin(t + dt), z)
        p.tube('galv', [P_(1.05, .6), P_(1.55, .6), P_(1.55, 1.95), P_(.6, 2.05)], .10, seg=12, bend=.22, steps=5); p.cyl('steel', P_(1.55, 1.2), P_(1.55, 1.25), .15, seg=12); p.box('accent', P_(1.55, .3), (.3, .3, .14), bev=.02, rot=(0, 0, math.degrees(t)))
        p.box('paintB', P_(1.62, .52, .5), (.34, .5, .62), bev=.02, rot=(0, 0, math.degrees(t + .5))); cable(p, [P_(1.5, .8, .5), P_(1.3, .95, .5), P_(1.0, 1.0, .45)], .03)
    done(p, FL)
    # engine turbopump / combustion block 2x2-ish
    p = Piece('engine'); p.box('dark', (0, 0, .08), (2.7, 1.3, .16), bev=.02, skip='z'); p.cyl('foil', (-1.15, 0, .95), (-.2, 0, .95), .55, seg=26); p.cyl('steel', (-.2, 0, .95), (-.12, 0, .95), .66, seg=26); p.cyl('steel', (-.12, 0, .95), (.5, 0, .95), .5, seg=26, r2=.3); p.cyl('steel', (.5, 0, .95), (1.3, 0, .95), .3, seg=26, r2=.6, caps=False); p.dome('foil', (-1.15, 0, .95), (-1, 0, 0), .55, .2, seg=26)
    for x in (-.95, -.4, .45): p.box('paintB', (x, 0, .35), (.12, .9, .5), bev=.014)
    for i in range(16): t = 2 * math.pi * i / 16; p.cyl('steel', (-.22, .6 * math.cos(t), .95 + .6 * math.sin(t)), (-.08, .6 * math.cos(t), .95 + .6 * math.sin(t)), .025, seg=6)
    for i in range(8): t = 2 * math.pi * i / 8 + .2; f = lambda x, r: (x, r * math.cos(t), .95 + r * math.sin(t)); p.tube('steel', [f(-.12, .52), f(.1, .56), f(.45, .36), f(.6, .37), f(1.25, .6)], .022, seg=6, bend=.1, steps=2)
    p.tube('galv', [(-.7, -.5, 1.1), (-.7, -.62, 1.3), (-.1, -.66, 1.6), (.3, -.3, 1.5), (.3, 0, 1.3)], .09, seg=12, bend=.15); p.tube('accent', [(-.9, .5, 1.1), (-.9, .62, 1.5), (0, .6, 1.6), (.2, .3, 1.45), (.2, 0, 1.3)], .055, seg=10, bend=.15); done(p, FL)
    # low barrier / railing
    p = Piece('barrier'); p.box('paintB', (0, 0, .5), (1.42, .16, .92), bev=.03, skip='z'); p.box('dark', (0, 0, .05), (1.46, .3, .1), bev=.015, skip='z'); p.box('hazard', (0, 0, .97), (1.44, .19, .07), bev=.02)
    for sg in (-1, 1):
        for i in range(3): p.box('paintA', (-.46 + i * .46, sg * .085, .5), (.42, .03, .66), bev=.012)
    done(p, FL)
    # wreckage on the deck
    p = Piece('debris_a'); p.box('paintA', (-.2, .1, .05), (.8, .55, .025), bev=.006, rot=(5, 3, 24)); p.box('galv', (.32, -.25, .1), (.5, .3, .2), bev=.01, rot=(0, 14, -30)); p.tube('galv', [(-.6, -.45, .04), (.1, -.4, .04), (.35, .3, .06)], .03, seg=8, bend=.15); p.tube('rubber', [(-.5, .5, .015), (-.1, .2, .06), (.2, .45, .015), (.6, .35, .015), (.62, -.1, .015)], .014, seg=5)
    for i in range(14): a, r = p.r.random() * 6.28, .15 + p.r.random() * .5; p.box(p.r.choice(('steel', 'plastic', 'dark', 'paintA')), (r * math.cos(a), r * math.sin(a), .015), (.03 + .08 * p.r.random(), .02 + .05 * p.r.random(), .02), bev=.004, rot=(0, 0, p.r.random() * 180))
    done(p, FL)
    p = Piece('debris_b')
    for i in range(22): a, r = p.r.random() * 6.28, p.r.random() * .65; p.box(p.r.choice(('steel', 'plastic', 'dark', 'rust')), (r * math.cos(a), r * math.sin(a), .012), (.02 + .12 * p.r.random() ** 2, .015 + .06 * p.r.random(), .016), bev=.003, rot=(0, 0, p.r.random() * 180))
    p.tube('cable', [(-.5, -.3, .012), (0, -.1, .012), (-.1, .3, .012), (.3, .2, .012), (.5, .5, .012)], .009, seg=5); p.tube('rubber', [(.6, -.5, .015), (.2, -.2, .015), (.3, .1, .015), (-.4, .1, .015)], .013, seg=5); done(p, FL)
    # free-floating bits (origin at centre)
    p = Piece('float_a'); p.box('paintA', (0, 0, 0), (.32, .22, .02), bev=.004); p.box('steel', (.1, .05, .02), (.05, .05, .02), bev=.004); p.tube('rubber', [(-.16, 0, 0), (-.25, .05, .1), (-.32, -.05, .05)], .008, seg=5); done(p)
    p = Piece('float_b'); p.cyl('plastic', (0, 0, -.06), (0, 0, .06), .035, seg=10); p.cyl('steel', (0, 0, .06), (0, 0, .08), .02, seg=8); done(p)
    p = Piece('float_c'); p.tube('cable', [(-.2, 0, 0), (-.05, .1, .08), (.1, -.05, .02), (.2, .08, -.1)], .008, seg=5, bend=.1); p.box('dark', (.21, .08, -.11), (.04, .03, .03), bev=.004); done(p)
    # hanging cables and a fallen duct
    p = Piece('hang'); 
    for i in range(6): x, y = p.r.uniform(-.5, .5), p.r.uniform(-.4, .4); z = p.r.uniform(1.1, 2.0); cable(p, [(x, y, 2.7), (x + .03, y, 2.4), (x + p.r.uniform(-.2, .2), y + p.r.uniform(-.15, .15), (z + 2.4) / 2), (x + p.r.uniform(-.1, .1), y, z)], p.r.choice((.009, .014)), p.r.choice(('rubber', 'cable')))
    done(p)
    # emergency beacon (wall, y=0 plane)
    p = Piece('beacon'); p.box('dark', (0, -.02, 0), (.2, .05, .12), bev=.01, skip='Y'); p.cyl('beacon', (-.06, -.06, 0), (.06, -.06, 0), .028, seg=10)
    for x in (-.045, 0, .045): p.tube('steel', [(x, -.02, -.045), (x, -.1, -.045), (x, -.1, .045), (x, -.02, .045)], .004, seg=4, bend=.02, steps=1)
    done(p)

def ph():
    """Poly Haven props: join, decimate, move UVs into the quadrant of their packed layer."""
    src = sys.argv[2]; from textures_list import PROPS, TRIS
    for k, four in enumerate(PROPS):
        for j, n in enumerate(four):
            bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f'{src}/ph/{n}/{n}.gltf')
            obs = [o for o in bpy.data.objects if o.type == 'MESH']
            if n in ('ammo_box', 'medical_box'): pass
            tot = sum(len(o.data.polygons) for o in obs); p = Piece('ph_' + n); dg = bpy.context.evaluated_depsgraph_get(); pts = []
            for o in obs:
                m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, TRIS.get(n, 2600) / tot)
            dg = bpy.context.evaluated_depsgraph_get()
            for o in obs:
                e = o.evaluated_get(dg); me = e.to_mesh(); me.calc_loop_triangles(); uv = me.uv_layers.active.data; mw = o.matrix_world; r = mw.to_3x3().inverted().transposed(); cn = me.corner_normals
                for t in me.loop_triangles:
                    if 'glass' in me.materials[t.material_index].name or 'paper' in me.materials[t.material_index].name: continue
                    ps = [mw @ me.vertices[v].co for v in t.vertices]; ns = [(r @ cn[l].vector).normalized() for l in t.loops]; us = [tuple(uv[l].uv) for l in t.loops]
                    q = []
                    cu, cv = math.floor(sum(u[0] for u in us) / 3), math.floor(sum(u[1] for u in us) / 3)
                    for u, v in us: u = min(max(u - cu, .002), .998); v = min(max(v - cv, .002), .998); q.append(((j % 2) * .5 + u * .5, 1 - ((j // 2) * .5 + (1 - v) * .5)))
                    p.tri(f'L{12 + k}', ps, ns, q, (0, 0, 0)); pts += ps
                e.to_mesh_clear()
            lo = V([min(a[i] for a in pts) for i in range(3)]); hi = V([max(a[i] for a in pts) for i in range(3)]); c = V(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
            for L in p.t.values():
                for i, (ps, ns, u, w) in enumerate(L): L[i] = ([a - c for a in ps], ns, u, w)
            print(n, [round(x, 2) for x in hi - lo], end=' '); done(p, FL)

for f in (w_panel, w_panel2, w_pipes, w_lockers, w_rack, w_vent, w_pad, w_console, w_breaker, w_window, post): f()
f_plate('floor_plate', 'plate'); f_plate('floor_walk', 'walk'); f_plate('floor_deck', 'deck'); f_trench()
for k in ('light', 'pipes', 'duct'): ceil('ceil_' + k, k)
door(); props(); ph()
write_glb(OUT, PC); print('total tris', sum(p.ntris() for p, _ in PC), os.path.getsize(OUT) / 1e6, 'MB')
