"""Step 2b: what is added to the Z-2: neck bellows, rigger's load, broken lamp mount, the head inside, shadow proxy. -> extras.npz
Every added part is painted by pointing its UVs at a plain patch of the suit's own texture set."""
from lib import *
import bpy
from scipy.spatial import cKDTree
os.chdir(WORK); g = np.load('geo.npz'); bones = json.load(open('bones.json')); names = [b[0] for b in bones]; NB = len(names)
P, F, C, Wt = g['nP'], g['nF'], g['nC'], g['nW']; rng = np.random.default_rng(3)
RUB, MET, CLO, BOX = (1197, 416, 30), (1402, 1982, 15), (606, 853, 70), (301, 116, 26)      # patches: x, y, half size in the 2048 px set
class M:
    def __init__(s): s.p, s.f, s.u, s.w = [], [], [], []; s.n = 0
    def add(s, p, f, uv, patch, w):
        """uv in 0..1 inside the patch; w: bone name or (n, bones) weights"""
        p = np.asarray(p, float); f = np.asarray(f, int); x, y, h = patch; uv = np.asarray(uv, float)
        if uv.ndim == 2: uv = uv[f]
        s.p.append(p); s.f.append(f+s.n); s.u.append(np.stack([x+(uv[..., 0]*2-1)*h, y+(uv[..., 1]*2-1)*h], -1)/2048); s.n += len(p)
        if isinstance(w, str): i = names.index(w); w = np.zeros((len(p), NB)); w[:, i] = 1
        s.w.append(w)
    def out(s, tag): return {tag+'P': np.concatenate(s.p), tag+'F': np.concatenate(s.f), tag+'U': np.concatenate(s.u), tag+'W': np.concatenate(s.w)}
def tri(uv): t = np.asarray(uv, float); return np.abs((t % 2)-1)          # mirror so that a patch can repeat
def tube(path, r, n=8, step=None, ribs=0., cap=True):
    path = np.asarray(path, float); t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    from scipy.interpolate import CubicSpline
    if step: s = np.linspace(0, t[-1], max(3, int(t[-1]/step)+1)); path = CubicSpline(t, path)(s); t = s
    d = nrm(np.gradient(path, axis=0)); a = nrm(np.cross(d[0], [.3, .2, 1])); p, f, u = [], [], []
    for i in range(len(path)):
        a = nrm(a-d[i]*(a@d[i])); b = np.cross(d[i], a); rr = r[i] if np.ndim(r) else r*(1+ribs*(i % 2))
        for k in range(n+1): th = 2*np.pi*k/n; p.append(path[i]+(a*np.cos(th)+b*np.sin(th))*rr); u.append((k/n, t[i]*8))
    for i in range(len(path)-1):
        for k in range(n): q = i*(n+1)+k; f += [(q, q+1, q+n+1), (q+1, q+n+2, q+n+1)]
    if cap:
        for i, fl in ((0, 1), (len(path)-1, 0)):
            c = len(p); p.append(path[i]); u.append((.5, .5)); b0 = i*(n+1)
            for k in range(n): f.append((c, b0+k+1, b0+k)[::1 if fl else -1])
    return p, f, tri(u)
def box(c, s, bev=.012, R=np.eye(3)):
    """bevelled box"""
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.scale = s; bpy.ops.object.transform_apply(scale=True); m = o.modifiers.new('b', 'BEVEL'); m.width = bev; m.segments = 2
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); e.calc_loop_triangles(); p = np.array([v.co[:] for v in e.vertices]); f = np.array([t.vertices[:] for t in e.loop_triangles]); q = p[f]
    n = np.abs(np.cross(q[:,1]-q[:,0], q[:,2]-q[:,0])); ax = n.argmax(1); uv = np.stack([q[np.arange(len(q)), :, (ax+1) % 3], q[np.arange(len(q)), :, (ax+2) % 3]], -1)*5
    bpy.data.objects.remove(o); return p@R.T+np.asarray(c), f, tri(uv)
def ray(o, d, parts):
    T = P[F[np.isin(C, parts)]]; e1, e2 = T[:,1]-T[:,0], T[:,2]-T[:,0]; h = np.cross(d, e2); a = (e1*h).sum(1); ok = np.abs(a) > 1e-12; f = 1/np.where(ok, a, 1); s = o-T[:,0]; u = f*(s*h).sum(1); q = np.cross(s, e1); v = f*(q@d); t = f*(e2*q).sum(1)
    ok &= (u >= -1e-6) & (v >= -1e-6) & (u+v <= 1+1e-6) & (t > 0); return t[ok].min() if ok.any() else np.nan
def onto(th, y, off):
    """a point on the torso at angle th (0 = front, + = wearer's left) and height y, lifted by off"""
    d = np.array([np.sin(np.radians(th)), 0, np.cos(np.radians(th))]); c = np.array([0, y, 0.]); t = ray(c+d*.9, -d, [2]); return c+d*(.9-t+off)
def loop(c, lo):
    from collections import Counter, defaultdict
    e = Counter(tuple(sorted((f[a], f[b]))) for f in F[C == c] for a, b in ((0,1),(1,2),(2,0))); adj = defaultdict(list)
    for (a, b), k in e.items():
        if k == 1: adj[a].append(b); adj[b].append(a)
    seen = set()
    for s in adj:
        if s in seen: continue
        o = [s]; seen.add(s)
        while True:
            nx = [x for x in adj[o[-1]] if x not in seen]
            if not nx: break
            o.append(nx[0]); seen.add(nx[0])
        q = P[o]
        if np.allclose(q.min(0), lo, atol=.004): return q
bpy.ops.wm.read_factory_settings(use_empty=True); out = {}

# ---- neck bellows: tucked into the hood on one side and into the helmet ring on the other, so no turn of the head opens a gap
rim = loop(2, (-.174, 1.565, -.033)); cen = rim.mean(0); nor = nrm(np.linalg.svd(rim-cen)[2][2]); nor = nor*np.sign(nor[2])
ang = lambda q: np.arctan2((q-cen)@np.array([1., 0, 0]), (q-cen)@np.cross(nor, [1., 0, 0])); o = np.argsort(ang(rim)); rim = rim[o]; th = ang(rim); T = np.linspace(-np.pi, np.pi, 41)
rad = np.interp(T, np.r_[th-2*np.pi, th, th+2*np.pi], np.tile(np.linalg.norm(rim-cen, axis=1), 3)); ex = np.array([1., 0, 0]); ey = np.cross(nor, ex)
m = M(); prof = [(-.050, 1.05, 0), (-.030, .985, .05), (-.022, .93, .2), (-.012, .97, .35), (-.004, .91, .5), (.006, .955, .7), (.014, .92, .9), (.026, .97, 1), (.045, .99, 1)]
p, f, u, w = [], [], [], np.zeros((len(prof)*41, NB))
for j, (z, k, h) in enumerate(prof):
    for i, t in enumerate(T): p.append(cen+nor*z+(ex*np.sin(t)+ey*np.cos(t))*rad[i]*k); u.append((i/5, j*.22)); w[j*41+i, names.index('head')] = h; w[j*41+i, names.index('chest')] = 1-h
for j in range(len(prof)-1):
    for i in range(40): a = j*41+i; f += [(a, a+1, a+41), (a+1, a+42, a+41)]
f = np.array(f); q = np.array(p)[f]; fn = np.cross(q[:,1]-q[:,0], q[:,2]-q[:,0]); 
if ((q.mean(1)-cen)*fn).sum() < 0: f = f[:, ::-1]
m.add(p, f, tri(u), CLO, w); out |= m.out('neck')

# ---- the rigger's load: locker under the pack, two bottles, straps, two corrugated hoses across the chest
m = M()
for a in (box((0, 1.075, -.315), (.43, .27, .20), .022), box((0, 1.12, -.425), (.30, .13, .03), .008)): m.add(*a, BOX, 'chest')
m.add(*box((0, 1.075, -.318), (.445, .035, .212), .006), RUB, 'chest')
for x in (1, -1):
    r0 = .066; ys = np.array([1.12, 1.125, 1.145, 1.18, 1.56, 1.60, 1.625, 1.635]); rs = np.array([.02, .042, .058, r0, r0, .056, .036, .022])
    m.add(*tube(np.stack([np.full(8, x*.312), ys, np.full(8, -.315)], 1), rs, 14), BOX, 'chest')
    m.add(*tube([(x*.312, 1.63, -.315), (x*.312, 1.665, -.315)], .016, 8), MET, 'chest'); m.add(*box((x*.312, 1.672, -.300), (.03, .022, .055), .004), MET, 'chest')
    for y in (1.23, 1.47): m.add(*tube([(x*.312, y-.011, -.315), (x*.312, y+.011, -.315)], r0+.004, 14), RUB, 'chest'); m.add(*box((x*.262, y, -.29), (.06, .03, .03), .004), MET, 'chest')
A = [(.21, 1.10, -.30), onto(118, 1.10, .028), onto(82, 1.09, .024), onto(50, 1.12, .022), onto(26, 1.18, .022), onto(12, 1.26, .024), (.045, 1.315, .222)]
Bh = [(-.21, 1.03, -.30), onto(-118, 1.055, .030), onto(-80, 1.07, .026), onto(-45, 1.12, .024), onto(-18, 1.20, .024), onto(8, 1.275, .030), onto(26, 1.36, .026), onto(33, 1.46, .024), (.150, 1.565, .105), (.175, 1.665, -.01), (.20, 1.70, -.12)]
for h, r in ((A, .0135), (Bh, .0165)): m.add(*tube(h, r, 7, .0125, .17), RUB, 'chest')
for q in (onto(26, 1.18, .012), onto(-45, 1.12, .012), onto(33, 1.46, .012)): m.add(*box(q, (.034, .030, .034), .006), MET, 'chest')
m.add(*box((.045, 1.315, .215), (.034, .034, .034), .006), MET, 'chest'); out |= m.out('gear')

# ---- the lamp housing has been knocked off: a bent base plate, torn sheet, two cut wires
m = M(); top = lambda x, z: 3.-ray(np.array([x, 3., z]), np.array([0, -1., 0]), [12])
nx, nz = 9, 7; X = np.linspace(-.066, .062, nx); Z = np.linspace(.085, .205, nz); p, f, u = [], [], []
for j in range(nz):
    for i in range(nx):
        e = max(abs(i-(nx-1)/2)/((nx-1)/2), abs(j-(nz-1)/2)/((nz-1)/2)); jag = rng.normal()*.006*(e > .9); x, z = X[i]+jag, Z[j]+rng.normal()*.006*(e > .9); p.append((x, top(x, z)+.004+.010*(e > .9)*rng.random()+.002*rng.random(), z)); u.append((i*.2, j*.2))
for j in range(nz-1):
    for i in range(nx-1): a = j*nx+i; f += [(a, a+nx, a+1), (a+1, a+nx, a+nx+1)]
m.add(p, f, tri(u), MET, 'head')
def shard(a, b, h, lean, n=9):
    """what is left of a side wall: a strip with a torn upper edge"""
    p, f, u = [], [], []
    for i in range(n):
        t = i/(n-1); q = np.array(a)*(1-t)+np.array(b)*t; q[1] = top(q[0], q[2])+.002; hh = h*(.25+.75*rng.random())*(1-.5*t); p += [q, q+np.array([0, hh, 0])+np.array(lean)*hh/h]; u += [(t*3, 0), (t*3, hh*20)]
    for i in range(n-1): a = i*2; f += [(a, a+2, a+1), (a+1, a+2, a+3)]
    m.add(p, f, tri(u), MET, 'head')
shard((-.068, 0, .09), (-.064, 0, .20), .030, (-.012, 0, .004)); shard((.066, 0, .085), (.062, 0, .17), .020, (.016, -.004, 0)); shard((-.06, 0, .083), (.05, 0, .083), .016, (0, 0, -.008), 11)
for x, z in ((-.045, .11), (.044, .112), (.040, .185)): m.add(*tube([(x, top(x, z)+.002, z), (x, top(x, z)+.014, z)], .005, 6), MET, 'head')
for x, e in ((-.018, (-.034, .004, .050)), (.012, (.026, .002, .046)), (-.004, (-.006, .010, .034))):
    b = np.array([x, top(x, .14)+.002, .14]); e = np.array(e); m.add(*tube([b, b+e*[.12, 1.6, .2], b+e*[.55, 1.9, .6], b+e*[1, .8, 1]], .0021, 5, .008), RUB, 'head')
out |= m.out('stub')

# ---- the head inside: what the lamp finds behind the ice
nu, nv = 36, 30; p, f, u = [], [], []; Rc = euler(0, 6, 2); c = np.array([.004, 1.708, .083]); bump = lambda x, y, sx, sy: np.exp(-(x/sx)**2-(y/sy)**2)
for j in range(nv+1):
    for i in range(nu+1):
        a = (i/nu-.5)*np.radians(170); b = (.5-j/nv)*np.radians(168); d = np.array([np.sin(a)*np.cos(b), np.sin(b), np.cos(a)*np.cos(b)]); q = d*np.array([.069, .102, .086]); x, y = q[0], q[1]
        z = .019*bump(x, y+.012, .010, .020)+.008*bump(x, y-.012, .008, .022)+.007*bump(x, y-.034, .055, .012)-.014*(bump(x-.030, y-.012, .017, .013)+bump(x+.030, y-.012, .017, .013))-.007*(bump(x-.045, y+.034, .016, .028)+bump(x+.045, y+.034, .016, .028))+.007*bump(x, y+.050, .024, .006)-.006*bump(x, y+.056, .021, .0035)+.006*bump(x, y+.064, .02, .006)+.010*bump(x, y+.088, .024, .014)
        p.append(Rc@(q+np.array([0, 0, z]))+c); u.append((x/.15+.5, .5-y/.22))
for j in range(nv):
    for i in range(nu): a = j*(nu+1)+i; f += [(a, a+nu+1, a+1), (a+1, a+nu+1, a+nu+2)]
out |= dict(faceP=np.array(p), faceF=np.array(f), faceU=np.array(u))

# ---- shadow proxy: one closed skin a little inside the real one
# solid by flood: every voxel the outside cannot reach is inside
from scipy.ndimage import binary_dilation, binary_erosion, label
h = .012; T = P[F]; lo = P.min(0)-4*h; dim = ((P.max(0)-lo)/h).astype(int)+5; V = np.zeros(dim, bool); rs = np.random.default_rng(1)
for a_, b_ in ((0, 0), (1, 0), (0, 1), (.5, 0), (0, .5), (.5, .5), (.33, .33)): q = T[:, 0]*(1-a_-b_)+T[:, 1]*a_+T[:, 2]*b_; V[tuple(((q-lo)/h).astype(int).T)] = True
ar = np.linalg.norm(np.cross(T[:,1]-T[:,0], T[:,2]-T[:,0]), axis=1); t = rs.choice(len(T), 400000, p=ar/ar.sum()); a_, b_ = rs.random((2, 400000)); s_ = a_+b_ > 1; a_[s_] = 1-a_[s_]; b_[s_] = 1-b_[s_]; q = T[t, 0]*(1-a_-b_)[:, None]+T[t, 1]*a_[:, None]+T[t, 2]*b_[:, None]; V[tuple(((q-lo)/h).astype(int).T)] = True
shell = binary_dilation(V); lab, _ = label(~shell); solid = binary_erosion(lab != lab[0, 0, 0]); lab, k = label(solid); solid = lab == np.bincount(lab.ravel())[1:].argmax()+1
qs, vid = [], {}; pv = lambda *c: vid.setdefault(c, len(vid)); S3 = np.pad(solid, 1)
for ax in range(3):
    for sg in (1, -1):
        out_ = solid & ~np.roll(S3, -sg, ax)[1:-1, 1:-1, 1:-1]
        for c in np.argwhere(out_):
            c0 = c.copy(); c0[ax] += sg > 0; u_, v_ = np.eye(3, dtype=int)[(ax+1) % 3], np.eye(3, dtype=int)[(ax+2) % 3]; r4 = [c0, c0+u_, c0+u_+v_, c0+v_]; qs.append([pv(*x) for x in (r4 if sg > 0 else r4[::-1])])
me = bpy.data.meshes.new('q'); me.from_pydata((np.array(list(vid))*h+lo).tolist(), [], qs); ob = bpy.data.objects.new('q', me); bpy.context.scene.collection.objects.link(ob)
sm = ob.modifiers.new('s', 'SMOOTH'); sm.factor = .5; sm.iterations = 6; n = len(qs)*2; d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = 1500/n; d.use_collapse_triangulate = True
e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); e.calc_loop_triangles(); p = np.array([v.co[:] for v in e.vertices]); f = np.array([t.vertices[:] for t in e.loop_triangles]); vn = np.array([v.normal[:] for v in e.vertices])
dd, ii = cKDTree(P).query(p, 6); w = (Wt[ii]*(1/(dd+.004))[..., None]).sum(1); w /= w.sum(1, keepdims=True); out |= dict(proxyP=p-vn*.010, proxyF=f, proxyW=w, proxyU=np.zeros((len(f), 3, 2)))
q = out['proxyP'][out['proxyF']]; print('proxy volume %.3f m3' % ((np.cross(q[:,0], q[:,1])*q[:,2]).sum()/6))
for k in ('neck', 'gear', 'stub', 'face', 'proxy'): print(k, len(out[k+'F']), 'tris')
np.savez('extras.npz', **out)
