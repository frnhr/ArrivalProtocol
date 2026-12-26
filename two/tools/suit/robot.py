"""Hull-crawler: a maintenance manipulator in the family of Canadarm and Dextre. Four locked legs, two arms, a camera head."""
import pickle
import hardkit
from hardkit import *
hardkit.DETAIL = .62
from rig import ik, frame, chan, smooth, FPS
np.set_printoptions(suppress=True)
CACHE = os.path.join(WORK, 'robot_bake.pkl')
HY = .56
# canonical leg: hip yaw axis at the origin, +Z outwards; canonical arm: shoulder at the origin, +Z forward
LS, LK, LA = np.array([0, .015, .085]), np.array([0, .20, .43]), np.array([0, -.455, .60])
AS, AK, AW = np.array([0, .03, .0]), np.array([0, .41, .06]), np.array([0, .22, .44])
OFFL, OFFA = np.array([3., 0, 0]), np.array([6., 0, 0])
def joint(mat, b, c, r, w, cap='grey', n=18):
    """hinge housing across X with end caps and bolt circle"""
    c = np.asarray(c); x = np.array([1., 0, 0]); cyl(mat, b, c-x*w, c+x*w, r, n, bev=.006); 
    for s in (-1, 1): cyl(cap, b, c+x*s*w, c+x*s*(w+.012), r*.78, n, bev=.003); bolts('steel', b, c+x*s*(w+.012), x*s, r*.58, 5, .0045, .003); cyl('dark', b, c+x*s*(w+.012), c+x*s*(w+.017), r*.25, 8)
def boom(b, p, q, r, col='cloth', harness=True, r0=.036, r1=.036):
    p, q = np.asarray(p), np.asarray(q); d = nrm(q-p); L = np.linalg.norm(q-p); a, e = p+d*r0, q-d*r1
    cyl(col, b, a, e, r, 16); cyl('alu', b, a, a+d*.034, r*1.28, 16, bev=.004); cyl('alu', b, e-d*.034, e, r*1.28, 16, bev=.004); m = a+(e-a)*.5; cyl('grey', b, m-d*.012, m+d*.012, r*1.18, 16, bev=.002)
    if harness:
        u = nrm(np.cross(d, [1, 0, 0]))*-1; k = r*1.16; pipe('rubber', b, [a+d*.02+u*k*1.05, a+d*.07+u*k, m+u*k*1.05, e-d*.07+u*k, e-d*.02+u*k*1.05], .0065, 5, 1); 
        o = nrm(u+np.array([.8, 0, 0])); pipe('dark', b, [a+d*.03+o*k, m+o*k*1.05, e-d*.03+o*k], .0045, 4, 1)
        for f in (.28, .74): c = a+(e-a)*f; cyl('dark', b, c-d*.006, c+d*.006, r*1.10, 16)
def model():
    b = 0; c = np.array([0, HY, 0])
    box('grey', b, c, (.30,.15,.54), .012); box('foil', b, c+[0,-.012,.0], (.325,.115,.40), .014); box('white', b, c+[0,.092,-.03], (.33,.022,.46), .005)
    for i in range(9): box('white', b, c+[0,.108,-.21+i*.045], (.31,.014,.007), 0)                        # radiator fins
    box('dark', b, c+[.0,-.09,0], (.22,.05,.42), .010); box('grey', b, c+[.176,.012,0], (.045,.085,.15), .006); box('alu', b, c+[-.178,.005,.01], (.05,.10,.19), .006); bolts('steel', b, c+[-.203,.005,.01], (-1,0,0), .036, 6); box('hazard', b, c+[0,.02,-.285], (.20,.09,.035), .006)
    for s in (-1, 1): pipe('steel', b, [c+[s*.135,.085,-.20], c+[s*.150,.150,-.18], c+[s*.150,.158,.0], c+[s*.150,.150,.13], c+[s*.135,.085,.15]], .0085, 6, 2)      # handrails
    pipe('rubber', b, [c+[.20,.03,.06], c+[.235,.05,.13], c+[.19,.06,.22], c+[.12,.05,.27]], .010, 6, 3); pipe('rubber', b, [c+[-.20,.02,-.07], c+[-.24,.0,-.16], c+[-.16,.03,-.25]], .009, 6, 3); pipe('dark', b, [c+[.05,.10,.20], c+[.06,.17,.24], c+[.03,.19,.27]], .006, 5, 2)
    for x in (-1, 1):
        for z in (-1, 1): cyl('grey', b, c+[x*.165,-.055,z*.205], c+[x*.165,.055,z*.205], .062, 18, bev=.006)
        cyl('grey', b, c+[x*.115,.02,.265], c+[x*.115,.10,.265], .050, 16, bev=.006)
    # head: pan post, tilt yoke, stereo pair of unequal cameras, lamp
    h = 1; k = np.array([0, HY+.215, .235]); cyl('grey', 0, (0,HY+.09,.235), (0,HY+.155,.235), .040, 16, bev=.004); cyl('alu', h, (0,HY+.155,.235), (0,HY+.185,.235), .034, 16, bev=.003)
    box('white', h, k+[0,.02,.0], (.165,.085,.105), .010); box('grey', h, k+[0,.070,-.005], (.12,.018,.085), .004); cyl('dark', h, k+[-.042,.022,.05], k+[-.042,.022,.098], .031, 18, bev=.003); cyl('glass', h, k+[-.042,.022,.094], k+[-.042,.022,.0955], .024, 16)
    cyl('dark', h, k+[.036,.034,.05], k+[.036,.034,.080], .018, 14, bev=.002); cyl('glass', h, k+[.036,.034,.078], k+[.036,.034,.0795], .013, 12); cyl('alu', h, k+[.036,-.006,.05], k+[.036,-.006,.066], .014, 12, bev=.002); cyl('glass', h, k+[.036,-.006,.065], k+[.036,-.006,.0665], .010, 10)
    pipe('rubber', h, [k+[.06,.0,-.05], k+[.07,-.04,-.075], k+[.02,-.05,-.05]], .006, 5, 2)
    # leg
    O = OFFL; b = 2
    cyl('white', b, O+[0,-.075,0], O+[0,.075,0], .050, 18, bev=.006); cyl('alu', b, O+[0,.075,0], O+[0,.088,0], .036, 16, bev=.003); box('grey', b, O+LS*.5+[0,0,.0], (.07,.066,.09), .006); joint('white', b, O+LS, .048, .040)
    b = 3; box('grey', b, O+LS+nrm(LK-LS)*.045, (.052,.052,.07), .006, r=(-np.degrees(np.arctan2(*(LK-LS)[1:])),0,0)); boom(b, O+LS, O+LK, .031); joint('white', b, O+LK, .046, .036)
    b = 4; boom(b, O+LK, O+LA, .027); joint('white', b, O+LA, .036, .030)
    b = 5; F = O+LA; cyl('grey', b, F+[0,-.014,0], F+[0,-.062,0], .024, 14, bev=.003); cyl('alu', b, F+[0,-.060,0], F+[0,-.078,0], .050, 18, r2=.066, bev=.004); cyl('dark', b, F+[0,-.078,0], F+[0,-.105,0], .070, 18, bev=.005); bolts('steel', b, F+[0,-.079,0], (0,1,0), .058, 6, .005, .006)
    # arm
    O = OFFA; b = 6; cyl('white', b, O+[0,-.06,0], O+[0,.03,0], .042, 16, bev=.005); joint('white', b, O+AS, .044, .036)
    b = 7; boom(b, O+AS, O+AK, .028); joint('white', b, O+AK, .042, .034)
    b = 8; boom(b, O+AK, O+AW, .025); joint('white', b, O+AW, .034, .028)
    d = nrm(AW-AK); b = 9; W = O+AW; cyl('grey', b, W+d*.02, W+d*.085, .027, 14, bev=.003); cyl('alu', b, W+d*.085, W+d*.120, .036, 16, bev=.004); u = nrm(np.cross(d, [1,0,0])); cyl('dark', b, W+d*.05+u*.036, W+d*.115+u*.036, .013, 10, bev=.002); cyl('glass', b, W+d*.1145+u*.036, W+d*.1155+u*.036, .009, 10)
    for b, s in ((10, 1), (11, -1)):                                  # two toothed jaws
        p0 = W+d*.118+[s*.018,0,0]; p1 = W+d*.165+[s*.050,0,0]; p2 = W+d*.255+[s*.016,0,0]
        for p, q, w in ((p0, p1, .020), (p1, p2, .017)):
            e = q-p; yaw = np.degrees(np.arctan2(e[0], np.hypot(e[1], e[2]))); L = np.linalg.norm(e); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); xf(bm, Matrix.Diagonal((.016, .030 if w == .020 else .022, L+.012, 1))); bmesh.ops.bevel(bm, geom=bm.edges[:], offset=.003, segments=1, affect='EDGES'); xf(bm, Matrix.Translation((p+q)/2)@zto(e)); PARTS.append((bm, 'steel' if w == .017 else 'grey', b))
        for i in range(3): t = p1+(p2-p1)*(.35+.25*i); box('dark', b, t-[s*.010,0,0], (.008,.016,.010), 0)
if '--anim' not in sys.argv or not os.path.exists(CACHE):
    model(); pickle.dump(finish('robot', 1024, .0035, 6), open(CACHE, 'wb'))
P, F, U, Bn = pickle.load(open(CACHE, 'rb'))
# ---------- instances and bones ----------
LEGS = [('FL', 1, 1, 48), ('BR', -1, -1, -132), ('FR', -1, 1, -48), ('BL', 1, -1, 132)]; ARMS = [('L', 1), ('R', -1)]
HIP = {n: np.array([x*.165, HY, z*.205]) for n, x, z, _ in LEGS}; YAW = {n: a for n, *_, a in LEGS}; SH = {n: np.array([x*.115, HY+.13, .265]) for n, x in ARMS}; AY = {'L': 10, 'R': -10}
bones = [('root', None, (0,0,0)), ('body', 'root', (0,HY,0)), ('head', 'body', (0,HY+.17,.235)), ('lamp', 'head', (.036,HY+.209,.305))]
for n in HIP:
    R = rot((0,1,0), YAW[n]); w = lambda v: HIP[n]+R@v; bones += [('hip'+n, 'body', HIP[n]), ('up'+n, 'hip'+n, w(LS)), ('lo'+n, 'up'+n, w(LK)), ('ft'+n, 'lo'+n, w(LA))]
for n in SH:
    R = rot((0,1,0), AY[n]); w = lambda v: SH[n]+R@v; d = nrm(AW-AK); bones += [('sh'+n, 'body', SH[n]), ('au'+n, 'sh'+n, w(AS)), ('al'+n, 'au'+n, w(AK)), ('hand'+n, 'al'+n, w(AW)), ('ja'+n, 'hand'+n, w(AW+d*.118+[.018,0,0])), ('jb'+n, 'hand'+n, w(AW+d*.118-[.018,0,0]))]
names = [b[0] for b in bones]; POS = {b[0]: np.array(b[2], float) for b in bones}; PAR = {b[0]: b[1] for b in bones}; ix = names.index
Vs, Fs, Us, Js = [], [], [], []; fb = Bn[F[:, 0]]
def inst(lo, hi, off, R, t, mp):
    f = (fb >= lo) & (fb <= hi); used, F2 = np.unique(F[f], return_inverse=True); o = sum(len(v) for v in Vs); Vs.append((P[used]-off)@R.T+t); Fs.append(F2.reshape(-1, 3)+o); Us.append(U[f]); Js.append(np.array([mp[k] for k in Bn[used]]))
inst(0, 1, 0, np.eye(3), 0, {0: ix('body'), 1: ix('head')})
for n in HIP: inst(2, 5, OFFL, rot((0,1,0), YAW[n]), HIP[n], {2: ix('hip'+n), 3: ix('up'+n), 4: ix('lo'+n), 5: ix('ft'+n)})
for n in SH: inst(6, 11, OFFA, rot((0,1,0), AY[n]), SH[n], {6: ix('sh'+n), 7: ix('au'+n), 8: ix('al'+n), 9: ix('hand'+n), 10: ix('ja'+n), 11: ix('jb'+n)})
Vv, Ff, Uu, Jj = map(np.concatenate, (Vs, Fs, Us, Js))
G_ = Glb(); sk = G_.skeleton(bones); N = corner_normals(Vv, Ff, 40); idx, first = index_corners(Ff, N, Uu); v = Ff.reshape(-1)[first]; J = np.zeros((len(v), 4), int); J[:, 0] = Jj[v]; W = np.zeros((len(v), 4)); W[:, 0] = 1
G_.mesh('robot', G_.prim(Vv[v], N.reshape(-1, 3)[first], Uu.reshape(-1, 2)[first], idx, J, W), 'robot', sk); print('robot', len(Ff), 'tris', len(v), 'verts')
# ---------- motion ----------
FT0 = {n: POS['ft'+n] for n in HIP}; HD0 = {n: POS['hand'+n] for n in SH}
D = dict(b=(0,0,0), br=(0,0,0), h=(0,0,0), jL=0., jR=0., loose=0.); D.update({'f'+n: (0,0,0) for n in HIP}); D.update({'a'+n: (0,0,0) for n in SH}); D.update({'wL': (0,0,0), 'wR': (0,0,0)})
D.update({'t'+n: (0,0,0) for n in HIP})
def solve(q):
    R, at = {'root': np.eye(3)}, {}; e = lambda k: euler(*q[k]); at['body'] = POS['body']+q['b']; R['body'] = e('br'); kid = lambda b: at.__setitem__(b, at[PAR[b]]+R[PAR[b]]@(POS[b]-POS[PAR[b]])); up = R['body']@np.array([0, 1., 0]); lo = float(q['loose'][0])
    def yawto(b, tgt, rest):
        l = R['body'].T@(tgt-at[b]); a = np.degrees(np.arctan2(l[0], l[2]))-rest; return R['body']@rot((0,1,0), (a+180) % 360-180)
    def limb(a, k, w, tgt, pole):
        la, lb = np.linalg.norm(POS[k]-POS[a]), np.linalg.norm(POS[w]-POS[k]); m, end = ik(at[a], tgt, la, lb, pole); r = np.array([0, 1., 0]); R[a] = frame(m-at[a], pole)@frame(POS[k]-POS[a], r).T; R[k] = frame(end-m, pole)@frame(POS[w]-POS[k], r).T; at[k], at[w] = m, end
    kid('head'); R['head'] = R['body']@e('h')
    for n in HIP:
        kid('hip'+n); g = FT0[n]+q['f'+n]; fl = at['body']+R['body']@(g-POS['body']); g = g*(1-lo)+fl*lo; R['hip'+n] = yawto('hip'+n, g, YAW[n]); kid('up'+n); limb('up'+n, 'lo'+n, 'ft'+n, g, up); R['ft'+n] = rot((0,1,0), 0)@e('t'+n) if lo < .01 else R['body']@e('t'+n)
    for n in SH:
        kid('sh'+n); g = at['body']+R['body']@(HD0[n]+q['a'+n]-POS['body']); R['sh'+n] = yawto('sh'+n, g, AY[n]); kid('au'+n); limb('au'+n, 'al'+n, 'hand'+n, g, up); R['hand'+n] = R['al'+n]@e('w'+n); j = float(q['j'+n][0]); a = nrm(np.cross(R['hand'+n]@nrm(rot((0,1,0), AY[n])@(AW-AK)), R['hand'+n]@rot((0,1,0), AY[n])@np.array([1., 0, 0])))
        R['ja'+n] = rot(a, j)@R['hand'+n]; R['jb'+n] = rot(a, -j)@R['hand'+n]
    return {b: m2q((R[PAR[b]].T if PAR[b] else np.eye(3))@R[b]) for b in R}, at['body']
meta = {}
def add(name, dur, keys, loop=True, post=None, **m):
    n = int(round(dur*FPS))+1; ts = np.arange(n)/FPS; f = chan(keys, dur, loop); q = {k: np.repeat(np.atleast_1d(np.asarray(v, float))[None], n, 0) for k, v in D.items()}
    for k, g in f.items(): q[k] = np.array([np.atleast_1d(g(t)) for t in ts])
    if post: post(q, ts/dur, ts)
    R, T = {}, []
    for i in range(n):
        r, p = solve({k: v[i] for k, v in q.items()}); T.append(p)
        for k, v in r.items(): R.setdefault(k, []).append(v)
    G_.anim(name, ts, {k: np.array(v) for k, v in R.items()}, {'body': np.array(T)}); meta[name] = dict(loop=loop, duration=dur, **m)
step = lambda t, d: (t, d)
def hold(k, seq):                                    # servo motion: move, stop dead, wait
    out = []
    for t0, t1, a, b in seq: out += [(t0, {k: a}), (t1, {k: b})]
    last = {}
    for t, d in out: last[t] = d
    return [(t, d) for t, d in last.items() if not (t == 7.0)]
FOLD = dict(aL=(-.02,-.10,-.10), aR=(.02,-.13,-.06), jL=4, jR=2, wL=(0,30,0), wR=(0,36,0))
add('idle', 7.0, [(0, FOLD)]+hold('h', [(0, .9, (-6,6,0), (-6,6,0)), (.9, 1.12, (-6,6,0), (31,6,0)), (1.12, 2.5, (31,6,0), (31,6,0)), (2.5, 2.62, (31,6,0), (31,14,0)), (2.62, 3.9, (31,14,0), (31,14,0)), (3.9, 4.25, (31,14,0), (-34,2,0)), (4.25, 5.9, (-34,2,0), (-34,2,0)), (5.9, 6.1, (-34,2,0), (-6,6,0))])+hold('jR', [(3.0, 3.1, 2, 13), (3.18, 3.28, 13, 2), (3.36, 3.46, 2, 13), (3.54, 3.64, 13, 2)])+[(1.0, dict(b=(0,0,0))), (4.4, dict(b=(.006,-.008,.004), br=(1,.6,.8)))])
ST, TW = .44, 1.7
def walk(q, ph, ts):
    for i, n in enumerate(('BL', 'FL', 'BR', 'FR')):   # one leg at a time, the other three stay locked
        a = .03+.25*i; b = a+.19; mid = ((b+1+a)/2)
        for k, p in enumerate(ph):
            if a <= p <= b: u = (p-a)/(b-a); s = smooth(.12, .92, u); z = (mid-1-p)*ST*(1-s)+(mid-p)*ST*s; h = np.sin(np.pi*np.clip(u*1.05, 0, 1))**.7*.10; q['f'+n][k] = (0, h, z); q['t'+n][k] = (0, 22*np.sin(np.pi*u)*(1-u), 0)
            else: q['f'+n][k] = (0, 0, (mid-(p if p > b else p+1))*ST)
        d = ((ph-b) % 1)*TW; j = np.exp(-d*13)*np.sin(d*2*np.pi*8); sx = 1 if 'L' in n else -1; sz = 1 if n[0] == 'F' else -1
        lift = np.exp(-(((ph-(a+b)/2+.5) % 1-.5)/.09)**2); q['b'][:, 0] -= sx*.022*lift; q['b'][:, 2] -= sz*.012*lift; q['br'][:, 2] += sx*1.4*lift; q['br'][:, 1] += sz*1.2*lift; q['b'][:, 1] -= .007*j; q['h'][:, 1] += 1.3*j; q['aL'][:, 1] += .012*j; q['aR'][:, 1] -= .010*j
add('walk', TW, [(0, dict(FOLD, h=(0,8,0), b=(0,-.03,0)))], post=walk, stride=ST, travel=[round(i/32, 4) for i in range(33)])
add('attack', 1.7, [(0, FOLD), (.14, dict(h=(0,2,0))), (.40, dict(b=(0,.02,-.12), br=(0,-13,0), h=(0,14,0), aL=(-.01,.16,-.22), aR=(.0,.20,-.24), jL=26, jR=26, wL=(0,-30,0), wR=(0,-30,0))), (.52, dict(b=(0,.02,-.125), br=(0,-14,0), aL=(-.01,.17,-.23), aR=(0,.21,-.25))), (.64, dict(b=(0,.0,.17), br=(0,7,0), h=(0,-12,0), aL=(-.06,.30,.26), aR=(.05,.36,.28), jL=30, jR=30, wL=(0,22,0), wR=(0,20,0))), (.71, dict(jL=-3, jR=-3, b=(0,-.004,.155), aL=(-.06,.29,.245))), (.80, dict(aR=(.05,.33,.265), aL=(-.055,.31,.235))), (1.12, dict(b=(0,.0,.05), br=(0,2,0), h=(0,0,0), aL=(-.04,.08,.02), aR=(.04,.10,.03), jL=-3, jR=-3)), (1.7, FOLD | dict(b=(0,0,0), br=(0,0,0), h=(0,0,0)))], loop=False, strike=.68)
add('hit', .8, [(0, FOLD), (.06, dict(b=(.04,-.05,-.06), br=(9,-8,-7), h=(-24,-10,8), aL=(-.02,.0,-.12), jL=20)), (.22, dict(b=(.015,-.035,-.02), br=(3,2,-2), h=(10,6,-3))), (.42, dict(b=(-.004,.004,.004), br=(-1,-1,1), h=(-3,3,0))), (.8, FOLD | dict(b=(0,0,0), br=(0,0,0), h=(0,0,0)))], loop=False)
CURL = dict(fFL=(-.16,.13,-.10), fFR=(.13,.17,-.13), fBL=(-.12,.20,.10), fBR=(.17,.09,.12), tFL=(10,34,0), tFR=(-6,40,0), tBL=(4,-30,0), tBR=(0,-36,8), aL=(.05,.02,.02), aR=(-.04,-.04,.05), jL=18, jR=11, wL=(0,38,0), wR=(0,44,0), h=(18,26,10))
DEAD = dict(CURL, loose=1, b=(.05,.34,-.10), br=(14,-22,17))
add('die', 3.6, [(0, dict(FOLD, loose=0, tFL=(0,0,0))), (.06, dict(br=(-6,5,6), h=(-30,12,0), jL=24, b=(0,-.03,0))), (.16, dict(br=(5,-4,-5), h=(24,-8,0), jL=0, b=(0,.01,-.02))), (.28, dict(br=(-3,3,3), h=(-12,16,4), jL=20)), (.60, dict(FOLD, loose=0, b=(0,-.10,0), br=(1,4,2), h=(4,24,6), **{'f'+n: (0,0,0) for n in HIP}, **{'t'+n: (0,0,0) for n in HIP})), (1.0, dict(loose=.0, b=(0,-.09,-.005), br=(2,2,3))), (1.7, dict(loose=1, b=(.015,.04,-.03), br=(6,-7,8), **{'f'+n: tuple(np.array(CURL['f'+n])*.25) for n in HIP})), (3.6, DEAD)], loop=False)
add('dead', 9.0, [(0, DEAD), (3.0, dict(b=(.07,.36,-.09), br=(20,-19,21), h=(20,23,11))), (6.0, dict(b=(.04,.33,-.12), br=(9,-26,14), h=(16,28,9), aL=(.05,.05,.0)))])
G_.j['scenes'][0]['extras'] = dict(clips=meta); G_.save(os.path.join(OUT, 'robot.glb'))
