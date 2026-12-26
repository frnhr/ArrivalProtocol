"""Step 4: suit.glb = body (near, far), visor, lamp lenses, name tag, what is left inside, skeleton and clips."""
from lib import *
import clips
from clips import CL, solve, POS
os.chdir(WORK); g = dict(np.load('geo.npz')) | dict(np.load('extras.npz')); bones = json.load(open('bones.json')); names = [b[0] for b in bones]
cap = g['nC'] == 12; g |= dict(capP=g['nP'], capF=g['nF'][cap], capU=g['nU'][cap], capW=g['nW'])
G_ = Glb(); sk = G_.skeleton([(b[0], b[1], b[2]) for b in bones])
def emit(name, sel, tag, mat, uvf=None, deg=44, more=()):
    P, F, U, W = g[tag+'P'], g[tag+'F'][sel], g[tag+'U'][sel], g[tag+'W']
    for t in more: F = np.vstack([F, g[t+'F']+len(P)]); P = np.vstack([P, g[t+'P']]); U = np.concatenate([U, g[t+'U']]); W = np.vstack([W, g[t+'W']])
    N = corner_normals(P, F, deg); idx, first = index_corners(F, N, U); v = F.reshape(-1)[first]
    w = W[v]; o = np.argsort(-w, 1)[:, :4]; ww = np.take_along_axis(w, o, 1); o[ww <= 0] = 0
    G_.mesh(name, G_.prim(P[v], N.reshape(-1, 3)[first], U.reshape(-1, 2)[first], idx, o, ww), mat, sk); print(name, len(F), 'tris', len(v), 'verts')
lens_px = [(160,1083,173,1097), (155,1102,168,1115), (158,1008,172,1021)]
for tag in 'nf':
    C, U = g[tag+'C'], g[tag+'U']; c = U.mean(1)*1400; lens = np.zeros(len(C), bool)
    for x0, y0, x1, y1 in lens_px: lens |= (C == 18) & (c[:,0] > x0) & (c[:,0] < x1) & (c[:,1] > y0) & (c[:,1] < y1)
    vis = np.isin(C, [13, 16]); house = np.isin(C, [17, 18]) & ~lens
    # the helmet cap and the lamp housing are never decimated: that tore holes at the lamp; the housing is a mesh of its own because one look has lost it
    emit('body' if tag == 'n' else 'body_far', ~vis & ~lens & ~house & ((C != 12) | (tag == 'n')), tag, 'suit', deg=44 if tag == 'n' else 80, more=['neck'] if tag == 'n' else ['neck', 'cap'])
    if tag == 'n': emit('visor', vis, tag, 'visor'); emit('lens', lens, tag, 'lens'); emit('housing', house, tag, 'suit')
for t, m in (('gear', 'suit'), ('stub', 'suit'), ('proxy', 'proxy')): emit(t, slice(None), t, m, deg=50 if t != 'proxy' else 180)
def rigid(name, P, F, U, bone, mat, N=None):
    P, U = np.asarray(P, float), np.asarray(U, float); F = np.asarray(F); N3 = corner_normals(P, F, 80) if N is None else N[F]; idx, first = index_corners(F, N3, U[F]); v = F.reshape(-1)[first]
    J = np.zeros((len(v), 4), int); J[:, 0] = names.index(bone); W = np.zeros((len(v), 4)); W[:, 0] = 1
    G_.mesh(name, G_.prim(P[v], N3.reshape(-1, 3)[first], U[v], idx, J, W), mat, sk); print(name, len(F), 'tris')
# name tags: small grids laid on the cloth
P, F, C = g['nP'], g['nF'], g['nC']
def ray(o, d, parts):
    T = P[F[np.isin(C, parts)]]; e1, e2 = T[:,1]-T[:,0], T[:,2]-T[:,0]; h = np.cross(d, e2); a = (e1*h).sum(1); ok = np.abs(a) > 1e-12; f = 1/np.where(ok, a, 1); s = o-T[:,0]; u = f*(s*h).sum(1); q = np.cross(s, e1); v = f*(q@d); t = f*(e2*q).sum(1)
    ok &= (u >= -1e-6) & (v >= -1e-6) & (u+v <= 1+1e-6) & (t > 0); return t[ok].min() if ok.any() else np.nan
tp, tf, tu = [], [], []
def tag(cx, cy, w, h, d, parts, v0, v1, nx=8, ny=3):
    b = len(tp); sx = -np.sign(d[2])
    for j in range(ny+1):
        for i in range(nx+1):
            x = cx+sx*(i/nx-.5)*w; y = cy+(.5-j/ny)*h; o = np.array([x, y, -d[2]*2.]); t = ray(o, d, parts); tp.append(o+d*(t-.0022)); tu.append((i/nx, v0+(v1-v0)*j/ny))
    for j in range(ny):
        for i in range(nx): a = b+j*(nx+1)+i; tf.extend([(a, a+nx+1, a+1), (a+1, a+nx+1, a+nx+2)])
tag(.092, 1.482, .100, .029, np.array([0, 0, -1.]), [2], 0, .285)
tag(0, 1.70, .20, .105, np.array([0, 0, 1.]), [9], .30, 1)
rigid('tag', tp, tf, tu, 'chest', 'tag')
# inside: dark liner bowl and an empty communications cap, canted; uv.x>.5 = cap
def ell(c, r, th0, th1, nu=20, nv=12, R=np.eye(3), u0=0, hole=None, flip=False, uw=.45):
    p, f, u = [], [], []
    for j in range(nv+1):
        for i in range(nu+1):
            th = th0+(th1-th0)*j/nv; ph = 2*np.pi*i/nu; d = np.array([np.sin(th)*np.cos(ph), np.cos(th), np.sin(th)*np.sin(ph)]); p.append(R@(d*r)+c); u.append((u0+uw*i/nu, j/nv))
    for j in range(nv):
        for i in range(nu):
            a = j*(nu+1)+i; m = np.mean([p[a], p[a+nu+2]], 0)-c; m = R.T@m
            if hole and hole(m): continue
            q = [(a, a+1, a+nu+1), (a+1, a+nu+2, a+nu+1)]; f += [t[::-1] for t in q] if flip else q
    return p, f, u
ip, if_, iu = [], [], []
def app(t): b = len(ip); ip.extend(t[0]); iu.extend(t[2]); if_.extend([tuple(b+k for k in q) for q in t[1]])
Rc = euler(0, 6, 2); c = np.array([.004, 1.712, .078])
app(ell(np.array([0, 1.735, .085]), np.array([.163, .150, .15]), 0, np.pi, hole=lambda m: m[2] > .055, flip=True, uw=.2, u0=.02))
app(ell(c, np.array([.083, .108, .100]), 0, np.pi*.86, 24, 14, Rc, .52, hole=lambda m: m[2] > .052 and -.085 < m[1] < .052))
app(ell(c, np.array([.079, .104, .096]), 0, np.pi*.86, 24, 14, Rc, .03, hole=lambda m: m[2] > .05 and -.085 < m[1] < .05, flip=True, uw=.18))
for sx in (1, -1): app(ell(c+Rc@np.array([sx*.083, -.012, .004]), np.array([.018, .034, .032]), 0, np.pi, 12, 8, Rc, .52))
app((g['faceP'].tolist(), g['faceF'].tolist(), np.stack([.25+.25*np.clip(g['faceU'][:, 0], .01, .99), np.clip(g['faceU'][:, 1], .01, .99)], 1).tolist()))
rigid('inside', ip, if_, iu, 'head', 'inside')
meta = {}
def foot_check(n, q, ts):
    """how far the solved ankle misses its target, for boots that should be on the floor"""
    from rig import ik, euler
    w = 0
    for i in range(len(ts)):
        Rp = euler(*q['pr'][i]); pp = POS['pelvis']+q['p'][i]
        for s in 'LR':
            if q['fl'][i, 0] > .01: continue
            h = pp+Rp@(POS['leg'+s]-POS['pelvis']); L = np.linalg.norm(POS['foot'+s]+q['f'+s][i]-h); m = (np.linalg.norm(POS['shin'+s]-POS['leg'+s])+np.linalg.norm(POS['foot'+s]-POS['shin'+s]))*.995; w = max(w, L-m)
    if w > .004: print('   leg too short by %.3f in %s' % (w, n))
for n, (ts, q, m) in CL.items():
    R, T = {}, []
    for i in range(len(ts)):
        rr, pp = solve({k: (v[i] if v.shape[1] > 1 else v[i, 0]) for k, v in q.items()})
        for k, v in rr.items(): R.setdefault(k, []).append(v)
        T.append(pp)
    bad = foot_check(n, q, ts); G_.anim(n, ts, {k: np.array(v) for k, v in R.items()}, {'pelvis': np.array(T)}); meta[n] = m
G_.j['scenes'][0]['extras'] = dict(clips=meta)
json.dump(meta, open('meta.json', 'w')); G_.save(os.path.join(OUT, 'suit.glb'))
