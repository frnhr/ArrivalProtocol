"""Shared helpers: paths, 3D noise, quaternions, UV rasteriser, a small GLB writer (axis-aligned joints)."""
import json, os, struct, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
A2 = os.environ.get('A2', '/tmp/claude-0/s/085484103566/scratchpad/a2')
WORK = os.path.join(A2, 'suit')
OUT = os.path.normpath(os.path.join(HERE, '../../public/assets/suit'))
sys.path.insert(0, os.path.join(WORK, 'py'))
sys.path.insert(0, os.path.join(A2, 'bpylib'))
os.makedirs(OUT, exist_ok=True)

# ---------- maths ----------
def nrm(v):
    v = np.asarray(v, float); return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)

def rot(axis, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    x, y, z = nrm(axis); C = 1 - c
    return np.array([[c+x*x*C, x*y*C-z*s, x*z*C+y*s], [y*x*C+z*s, c+y*y*C, y*z*C-x*s], [z*x*C-y*s, z*y*C+x*s, c+z*z*C]])

def euler(yaw=0, pitch=0, roll=0):
    """yaw about +Y (left positive), pitch about +X (nose down positive), roll about +Z."""
    return rot((0, 1, 0), yaw) @ rot((1, 0, 0), pitch) @ rot((0, 0, 1), roll)

def m2q(m):
    t = np.trace(m)
    if t > 0:
        s = np.sqrt(t+1)*2; q = [(m[2,1]-m[1,2])/s, (m[0,2]-m[2,0])/s, (m[1,0]-m[0,1])/s, s/4]
    else:
        i = int(np.argmax(np.diag(m))); j, k = (i+1) % 3, (i+2) % 3
        s = np.sqrt(max(1e-12, 1+m[i,i]-m[j,j]-m[k,k]))*2; q = [0]*4
        q[i] = s/4; q[j] = (m[j,i]+m[i,j])/s; q[k] = (m[k,i]+m[i,k])/s; q[3] = (m[k,j]-m[j,k])/s
    q = np.array(q); return q/np.linalg.norm(q)

def smooth(a, b, x):
    t = np.clip((np.asarray(x, float)-a)/(b-a), 0, 1); return t*t*(3-2*t)

# ---------- noise ----------
_rng = np.random.default_rng(7)
_perm = _rng.permutation(256); _perm = np.concatenate([_perm]*3)
_grad = nrm(_rng.normal(size=(256, 3))).astype('f4')
def noise(p):
    """Perlin gradient noise, p (n,3) -> about [-1,1]."""
    p = np.asarray(p, 'f4'); i = np.floor(p).astype('i4'); f = p-i; i &= 255
    u = f*f*f*(f*(f*6-15)+10); r = np.zeros(len(p), 'f4')
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = _perm[_perm[_perm[i[:,0]+dx]+i[:,1]+dy]+i[:,2]+dz]
                g = _grad[h]; w = (u[:,0] if dx else 1-u[:,0])*(u[:,1] if dy else 1-u[:,1])*(u[:,2] if dz else 1-u[:,2])
                r += w*(g[:,0]*(f[:,0]-dx)+g[:,1]*(f[:,1]-dy)+g[:,2]*(f[:,2]-dz))
    return r*1.6
def fbm(p, o=4):
    r = 0; a = .5
    for _ in range(o): r = r+a*noise(p); p = p*2.03+11.3; a *= .5
    return r

# ---------- raster of triangles in UV space ----------
def raster(uv, size, *attrs):
    """uv (T,3,2) with v pointing DOWN (glTF). attrs: (T,3,k). Returns face index image and interpolated attributes."""
    fid = np.full((size, size), -1, 'i4'); outs = [np.zeros((size, size, a.shape[2]), 'f4') for a in attrs]
    q = uv*size-.5
    for t in range(len(q)):
        a, b, c = q[t]; lo = np.maximum(np.floor(q[t].min(0)-.6).astype(int), 0); hi = np.minimum(np.ceil(q[t].max(0)+.6).astype(int), size-1)
        if (hi < lo).any(): continue
        X, Y = np.meshgrid(np.arange(lo[0], hi[0]+1), np.arange(lo[1], hi[1]+1))
        d = (b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
        if abs(d) < 1e-9: continue
        w1 = ((X-a[0])*(c[1]-a[1])-(c[0]-a[0])*(Y-a[1]))/d; w2 = ((b[0]-a[0])*(Y-a[1])-(X-a[0])*(b[1]-a[1]))/d; w0 = 1-w1-w2
        e = .75/np.sqrt(abs(d)) if abs(d) > 1 else .5; m = (w0 >= -e) & (w1 >= -e) & (w2 >= -e)
        if not m.any(): continue
        ys, xs = Y[m], X[m]; fid[ys, xs] = t
        W = np.stack([w0[m], w1[m], w2[m]], 1).astype('f4')
        for o, at in zip(outs, attrs): o[ys, xs] = W@at[t]
    return fid, outs

def dilate(img, mask, n=8):
    from scipy.ndimage import distance_transform_edt
    ind = distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return img[ind[0], ind[1]]

def corner_normals(P, F, deg=42, group=None):
    fn = np.cross(P[F[:,1]]-P[F[:,0]], P[F[:,2]]-P[F[:,0]]); ar = np.linalg.norm(fn, axis=1, keepdims=True); fu = fn/(ar+1e-14)
    adj = [[] for _ in range(len(P))]
    for i, f in enumerate(F):
        for v in f: adj[v].append(i)
    c = np.cos(np.radians(deg)); N = np.zeros((len(F), 3, 3), 'f4')
    for i, f in enumerate(F):
        for k, v in enumerate(f):
            a = adj[v]; s = fu[a]@fu[i] > c; N[i, k] = fn[a][s].sum(0)
    return nrm(N)

def index_corners(F, N, uv, *per_vertex):
    """Unshare corners, then merge identical ones. Returns idx, first-corner list (into flat corners)."""
    key = np.concatenate([F.reshape(-1, 1), np.round(N.reshape(-1, 3)*200), np.round(uv.reshape(-1, 2)*8192)], 1).astype('i8')
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return inv.ravel().reshape(-1, 3), first

# ---------- GLB ----------
class Glb:
    def __init__(s):
        s.bin = bytearray(); s.j = dict(asset=dict(version='2.0', generator='two/tools/suit'), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], accessors=[], bufferViews=[])
    def acc(s, a, typ, ct, norm=False, target=None, mm=False):
        a = np.ascontiguousarray(a); 
        while len(s.bin) % 4: s.bin.append(0)
        bv = dict(buffer=0, byteOffset=len(s.bin), byteLength=a.nbytes)
        if target: bv['target'] = target
        s.bin += a.tobytes(); s.j['bufferViews'].append(bv)
        d = dict(bufferView=len(s.j['bufferViews'])-1, componentType=ct, count=len(a), type=typ)
        if norm: d['normalized'] = True
        if mm: d['min'] = np.atleast_1d(a.min(0)).tolist(); d['max'] = np.atleast_1d(a.max(0)).tolist()
        s.j['accessors'].append(d); return len(s.j['accessors'])-1
    def prim(s, P, N, uv, idx, J=None, W=None, col=None):
        at = dict(POSITION=s.acc(P.astype('f4'), 'VEC3', 5126, target=34962, mm=True), NORMAL=s.acc(np.pad(np.round(N*127), ((0,0),(0,1))).astype('i1')[:, :4], 'VEC3', 5120, True, 34962), TEXCOORD_0=s.acc(np.clip(np.round(uv*65535), 0, 65535).astype('u2'), 'VEC2', 5123, True, 34962))
        s.j['bufferViews'][s.j['accessors'][at['NORMAL']]['bufferView']]['byteStride'] = 4
        if J is not None:
            at['JOINTS_0'] = s.acc(J.astype('u1'), 'VEC4', 5121, target=34962)
            w = np.round(W/W.sum(1, keepdims=True)*255).astype(int); w[np.arange(len(w)), w.argmax(1)] += 255-w.sum(1)
            at['WEIGHTS_0'] = s.acc(w.astype('u1'), 'VEC4', 5121, True, 34962)
        if col is not None: at['COLOR_0'] = s.acc(np.round(np.clip(col, 0, 1)*255).astype('u1'), 'VEC4', 5121, True, 34962)
        return dict(attributes=at, indices=s.acc(idx.astype('u2' if len(P) < 65535 else 'u4').ravel(), 'SCALAR', 5123 if len(P) < 65535 else 5125, target=34963), material=0)
    def mesh(s, name, prim, mat='m', skin=None, parent=None):
        ms = s.j.setdefault('materials', [])
        names = [m['name'] for m in ms]
        if mat not in names: ms.append(dict(name=mat, pbrMetallicRoughness=dict())); names.append(mat)
        prim['material'] = names.index(mat)
        s.j['meshes'].append(dict(name=name, primitives=[prim])); n = dict(name=name, mesh=len(s.j['meshes'])-1)
        if skin is not None: n['skin'] = skin
        s.j['nodes'].append(n); i = len(s.j['nodes'])-1
        if parent is None: s.j['scenes'][0]['nodes'].append(i)
        else: s.j['nodes'][parent].setdefault('children', []).append(i)
        return i
    def skeleton(s, bones):
        """bones: list of (name, parent name or None, world pos). All joints axis aligned in the bind pose."""
        base = len(s.j['nodes']); names = [b[0] for b in bones]; pos = {b[0]: np.array(b[2], float) for b in bones}
        for n, p, x in bones:
            s.j['nodes'].append(dict(name=n, translation=(pos[n]-(pos[p] if p else 0)).round(5).tolist()))
        for n, p, x in bones:
            if p: s.j['nodes'][base+names.index(p)].setdefault('children', []).append(base+names.index(n))
            else: s.j['scenes'][0]['nodes'].append(base+names.index(n))
        ib = np.tile(np.eye(4, dtype='f4'), (len(bones), 1, 1)); ib[:, 3, :3] = [-pos[n] for n in names]
        s.j.setdefault('skins', []).append(dict(joints=list(range(base, base+len(bones))), inverseBindMatrices=s.acc(ib.reshape(-1, 16), 'MAT4', 5126)))
        s.names = names; s.base = base; return len(s.j['skins'])-1
    def anim(s, name, times, quats, trans=None):
        """quats: {bone: (n,4)}, trans: {bone: (n,3)} local translations."""
        ch, sm = [], []; cache = {}
        def add(node, path, v, tol):
            keep = simplify(v, tol, times)
            if len(keep) == 1 and ((path == 'rotation' and abs(abs(v[0, 3])-1) < 1e-6)): pass
            k = tuple(keep); t = times[keep].astype('f4')
            if k not in cache: cache[k] = s.acc(t, 'SCALAR', 5126, mm=True)
            o = s.acc(np.round(v[keep]*32767).astype('i2'), 'VEC4', 5122, True) if path == 'rotation' else s.acc(v[keep].astype('f4'), 'VEC3', 5126)
            sm.append(dict(input=cache[k], output=o, interpolation='LINEAR')); ch.append(dict(sampler=len(sm)-1, target=dict(node=node, path=path)))
        for b, q in quats.items():
            q = q.copy()
            for i in range(1, len(q)):
                if q[i]@q[i-1] < 0: q[i] *= -1
            add(s.base+s.names.index(b), 'rotation', q, .00025 if b[:-1] in ('leg', 'shin', 'foot') or b == 'pelvis' or b[:2] in ('up', 'lo', 'ft') or b[:3] == 'hip' else .0009)
        for b, v in (trans or {}).items(): add(s.base+s.names.index(b), 'translation', v, .00015)
        s.j.setdefault('animations', []).append(dict(name=name, channels=ch, samplers=sm))
    def save(s, path):
        while len(s.bin) % 4: s.bin.append(0)
        s.j['buffers'] = [dict(byteLength=len(s.bin))]
        js = json.dumps(s.j, separators=(',', ':')).encode(); js += b' '*(-len(js) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sIIII', b'glTF', 2, 28+len(js)+len(s.bin), len(js), 0x4E4F534A)+js+struct.pack('<II', len(s.bin), 0x004E4942)+bytes(s.bin))
        print(path, os.path.getsize(path)//1024, 'KB')

def simplify(v, tol, times):
    """Drop keys that linear interpolation reproduces within tol (Douglas-Peucker on time)."""
    n = len(v)
    if np.abs(v-v[0]).max() < tol: return [0]
    keep = {0, n-1}; st = [(0, n-1)]
    while st:
        a, b = st.pop()
        if b-a < 2: continue
        i = np.arange(a+1, b); w = ((times[i]-times[a])/(times[b]-times[a]))[:, None]
        e = np.abs(v[a]*(1-w)+v[b]*w-v[i]).max(1); k = int(e.argmax())
        if e[k] > tol: m = int(i[k]); keep.add(m); st += [(a, m), (m, b)]
    return sorted(keep)

def save_img(a, name, q=86, size=None, alpha=False):
    from PIL import Image
    im = Image.fromarray(np.clip(a*255+.5, 0, 255).astype('u1'))
    if size: im = im.resize((size, size), Image.LANCZOS)
    p = os.path.join(OUT, name); im.save(p, quality=q, method=5); print(p, os.path.getsize(p)//1024, 'KB')
