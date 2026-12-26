"""Step 2: split the Z-2 into its real parts, drop decals, budget triangles, skin weights by part. -> geo.npz"""
from lib import *
import bpy
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
os.chdir(WORK)
d = np.load('raw.npz'); co, T, uv = d['co'], d['T'], d['uv'].copy(); uv[..., 1] = 1-uv[..., 1]
u, inv = np.unique(np.round(co*20000).astype(int), axis=0, return_inverse=True); W = inv.ravel()[T]; P = u/20000
ok = (W[:,0] != W[:,1]) & (W[:,1] != W[:,2]) & (W[:,0] != W[:,2]); W, uv = W[ok], uv[ok]      # triangles thinner than the 0.05 mm weld
_, one = np.unique(np.sort(W, 1), axis=0, return_index=True); one.sort(); W, uv = W[one], uv[one]
def comps(F, n):
    e = np.concatenate([F[:, [0,1]], F[:, [1,2]]]); return connected_components(coo_matrix((np.ones(len(e)), (e[:,0], e[:,1])), (n, n)), directed=False)[1][F[:, 0]]
comp = comps(W, len(P))
k = np.concatenate([W.reshape(-1,1), np.round((np.stack([uv[...,0], 1-uv[...,1]], -1)).reshape(-1,2)*8192)], 1).astype('i8')
uu, ii = np.unique(k, axis=0, return_inverse=True); isl = comps(ii.ravel().reshape(-1,3), len(uu))

# ---------- skeleton (glTF space: +Y up, +Z forward, +X the wearer's left) ----------
B = [('root', None, (0,0,0)), ('pelvis', 'root', (0,.93,.02)), ('chest', 'pelvis', (0,1.06,.0)), ('head', 'chest', (0,1.70,.04)), ('lamp', 'head', (0,1.853,.262))]
for s, x in (('L', 1), ('R', -1)):
    B += [('arm'+s, 'chest', (x*.255,1.485,-.01)), ('fore'+s, 'arm'+s, (x*.315,1.33,.262)), ('hand'+s, 'fore'+s, (x*.275,1.152,.512)),
          ('thumb1'+s, 'hand'+s, (x*.205,1.125,.535)), ('thumb2'+s, 'thumb1'+s, (x*.188,1.085,.545)),
          ('elbow'+s, 'arm'+s, (x*.315,1.33,.262)), ('knee'+s, 'leg'+s, (x*.18,.505,.04)),       # half-angle helpers keep the joints round
          ('leg'+s, 'pelvis', (x*.135,.93,.03)), ('shin'+s, 'leg'+s, (x*.18,.505,.04)), ('foot'+s, 'shin'+s, (x*.204,.16,.02))]
    for f, fx in (('index',.232), ('mid',.276), ('ring',.314), ('pinky',.342)):
        dx = fx-.276
        B += [(f+'1'+s, 'hand'+s, (x*fx,1.105-abs(dx)*.05,.585-max(0,dx)*.35)), (f+'2'+s, f+'1'+s, (x*(fx+dx*.05),1.066,.604-max(0,dx)*.35))]
B.append(('weapon', 'handR', (-.275,1.152-.086,.512+.040)))      # centre of the held grip
names = [b[0] for b in B]; pos = {b[0]: np.array(b[2]) for b in B}; ix = {n: i for i, n in enumerate(names)}

DROP = {23, 42, 3}                                   # NASA patch, US flag, programme patch: separate decal geometry
DROPI = {25, 32}                                     # inner shells of visor and bubble
VIS = {13, 16}
HEAD = {13, 16, 12, 17, 18, 11, 39, 15}
def weights(c, p, side_isl):
    """rows of {bone: w} for the points p of part c."""
    n = len(p); w = np.zeros((n, len(B))); s = 'L' if p[:, 0].mean() > 0 else 'R'; b = lambda k: ix[k+s]
    x = 1 if s == 'L' else -1
    if c in HEAD: w[:, ix['head']] = 1
    elif c == 2:
        for s2, sg in (('L', 1), ('R', -1)):
            m = side_isl[:, 0 if sg > 0 else 1]
            a = pos['arm'+s2]; ax = nrm(pos['fore'+s2]-a); t = (p-a)@ax
            # the dome of the sleeve rolls at the bearing, its lower half follows the arm
            r = smooth(-.10, .10, t)*m; w[:, ix['arm'+s2]] = np.maximum(w[:, ix['arm'+s2]], r)
        w[:, ix['chest']] = 1-w.sum(1)
        low = 1-smooth(.98, 1.10, p[:, 1]); w *= (1-.35*low)[:, None]; w[:, ix['pelvis']] += .35*low
    elif c == 10:
        side = smooth(.07, .16, np.abs(p[:, 0]))*(1-smooth(.86, .97, p[:, 1]))*.75
        for s2, sg in (('L', 1), ('R', -1)): w[:, ix['leg'+s2]] = side*(p[:, 0]*sg > 0)
        up = smooth(1.02, 1.12, p[:, 1])*.6; w[:, ix['chest']] = up; w[:, ix['pelvis']] = 1-w.sum(1)
    elif c in (28, 4): r = 1-smooth(.80, 1.0, p[:, 1]); w[:, b('leg')] = r; w[:, ix['pelvis']] = 1-r
    elif c in (32, 8): w[:, b('leg')] = 1
    elif c in (31, 6): r = 1-np.clip((p[:, 1]-.385)/.24, 0, 1); w[:, b('shin')] = r*r; w[:, b('knee')] = 2*r*(1-r); w[:, b('leg')] = (1-r)**2
    elif c in (37, 5): w[:, b('shin')] = 1
    elif c in (38, 7): r = smooth(.12, .225, p[:, 1]); w[:, b('shin')] = r; w[:, b('foot')] = 1-r
    elif c in (41, 0, 40, 1):
        e = pos['fore'+s]; a = pos['arm'+s]; h = pos['hand'+s]; ax = nrm(h-a); t = (p-e)@ax
        r = smooth(-.085, .085, t) if c in (41, 0) else smooth(-.12, .05, t)
        if c in (41, 0): r = np.clip((t+.105)/.21, 0, 1)
        w[:, b('fore')] = r*r; w[:, b('elbow')] = 2*r*(1-r); w[:, b('arm')] = (1-r)**2
        if c in (40, 1):
            g = side_isl[:, 2] > 0; q = p.copy(); q[:, 0] *= x; H = pos['handL']; hd = nrm(np.array([0, -.62, .78])); th = (q-H)@hd
            wh = np.where(g, smooth(-.03, .02, th), smooth(.03, .06, th)*0); hand = np.zeros((n, len(B)))
            fx = np.array([.232, .276, .314, .342]); edge = [(fx[i]+fx[i+1])/2 for i in range(3)]
            fi = np.digitize(q[:, 0], edge); thumb = (q[:, 0] < .222) & (q[:, 2] < .575) & (q[:, 1] < 1.135) & ((q[:, 0] < .208) | (q[:, 1] < 1.085))
            for i, f in enumerate(('index', 'mid', 'ring', 'pinky')):
                k1, k2 = pos[f+'1L'], pos[f+'2L']; m = g & ~thumb & (fi == i)
                r1 = 1-smooth(k1[1]-.012, k1[1]+.012, q[:, 1]); r2 = 1-smooth(k2[1]-.010, k2[1]+.010, q[:, 1])
                back = smooth(.545, .565, q[:, 2]); r1 = r1*back; r2 = r2*back
                hand[m, ix[f+'2'+s]] = r2[m]; hand[m, ix[f+'1'+s]] = (r1*(1-r2))[m]
            r1 = 1-smooth(1.105, 1.13, q[:, 1]); r2 = 1-smooth(1.075, 1.095, q[:, 1]); m = g & thumb
            hand[m, ix['thumb2'+s]] = r2[m]; hand[m, ix['thumb1'+s]] = (r1*(1-r2))[m]; hand[:, b('hand')] = 1-hand.sum(1)
            w = w*(1-wh)[:, None]+hand*wh[:, None]
    else: w[:, ix['chest']] = 1
    return w

RATIO = {5:.3, 37:.3, 8:.3, 32:.3, 11:.3, 39:.3, 15:.35, 14:.5, 7:.8, 38:.8, 9:.5, 18:.6}
SMALL = {36, 33, 20, 24, 27, 34, 21, 29, 25, 22, 30, 26, 35}
def part(c, far):
    f = (comp == c) & ~np.isin(isl, list(DROPI)); F = W[f]; used, F2 = np.unique(F, return_inverse=True); F2 = F2.reshape(-1, 3)
    me = bpy.data.meshes.new('p'); me.from_pydata((P[used]+np.random.default_rng(c).normal(size=(len(used), 3))*2e-5).tolist(), [], F2.tolist()); lay = me.uv_layers.new(name='UVMap'); lay.data.foreach_set('uv', uv[f].reshape(-1)); 
    for pl in me.polygons: pl.use_smooth = True
    me.update(); o = bpy.data.objects.new('p', me); bpy.context.scene.collection.objects.link(o)
    r = RATIO.get(c, .3 if c in SMALL else 1)
    if c in (1, 40) and not far:
        m = o.modifiers.new('s', 'SUBSURF'); m.levels = 1; m.boundary_smooth = 'PRESERVE_CORNERS'; m.uv_smooth = 'PRESERVE_BOUNDARIES'; r = .32
    if far: r *= .30 if c not in (13, 16, 2) else .42
    if r < 1:
        m = o.modifiers.new('d', 'DECIMATE')
        m.ratio = r; m.use_collapse_triangulate = True
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m2 = ev.to_mesh(); m2.calc_loop_triangles()
    p = np.zeros(len(m2.vertices)*3, 'f4'); m2.vertices.foreach_get('co', p); p = p.reshape(-1, 3).astype(float); lt = m2.loop_triangles
    Fo = np.zeros(len(lt)*3, 'i4'); lt.foreach_get('vertices', Fo); Fo = Fo.reshape(-1, 3); L = np.zeros(len(lt)*3, 'i4'); lt.foreach_get('loops', L)
    U = np.zeros(len(m2.loops)*2, 'f4'); m2.uv_layers[0].data.foreach_get('uv', U); U = U.reshape(-1, 2)[L].reshape(-1, 3, 2)
    o.to_mesh_clear(); bpy.data.objects.remove(o); return p, Fo, U

# island ids by uv position, for sleeves and gloves
def isl_mask(U, boxes):
    px = U.mean(1)*1400; m = np.zeros(len(U), bool)
    for x0, y0, x1, y1 in boxes: m |= (px[:,0] > x0) & (px[:,0] < x1) & (px[:,1] > y0) & (px[:,1] < y1)
    return m
SL = {'R': [(536,5,820,167)], 'L': [(514,1063,800,1226)]}
GL = [(75,18,164,102), (945,1017,1053,1103), (908,1192,1016,1278), (316,278,406,362)]
def folds_soft(c): return c in (2, 10, 28, 4, 31, 6, 41, 0, 40, 1)
def build(far):
    Ps, Fs, Us, Ws, Cs, n = [], [], [], [], [], 0
    for c in np.unique(comp):
        if c in DROP or (far and c in SMALL): continue
        p, F, U = part(c, far); vis = np.zeros((len(p), 3))
        if c == 2:
            for i, s in enumerate('LR'):
                m = isl_mask(U, SL[s]); torso = np.zeros(len(p), bool); torso[F[~isl_mask(U, SL['L']+SL['R'])].ravel()] = True
                vis[F[m].ravel(), i] = 1; vis[torso, i] = 0
        if c in (1, 40): vis[F[isl_mask(U, GL)].ravel(), 2] = 1
        w = weights(c, p, vis); print(c, len(F), flush=True)
        Ps.append(p); Fs.append(F+n); Us.append(U); Ws.append(w); Cs.append(np.full(len(F), c)); n += len(p)
    return map(np.concatenate, (Ps, Fs, Us, Ws, Cs))
out = {}
for tag, far in (('n', False), ('f', True)):
    p, F, U, w, c = build(far); print(tag, 'tris', len(F), 'verts', len(p), 'visor', np.isin(c, list(VIS)).sum())
    out.update({tag+'P': p, tag+'F': F, tag+'U': U, tag+'W': w, tag+'C': c})
json.dump([[a, b, list(map(float, c))] for a, b, c in B], open('bones.json', 'w'))
np.savez('geo.npz', **out)
