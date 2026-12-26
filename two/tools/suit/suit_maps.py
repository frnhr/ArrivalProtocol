"""Step 3: texture set. Clean cloth colour with the grime lifted into its own mask, sewn folds and seams as normals, baked AO."""
from lib import *
from PIL import Image; Image.MAX_IMAGE_PIXELS = None
from scipy.ndimage import gaussian_filter as G, sobel
os.chdir(WORK); S = 2048
g = np.load('geo.npz'); P, F, U, C = g['nP'], g['nF'], g['nU'], g['nC']
if not os.path.exists('ras.npz'):
    fid, (pm,) = raster(U, S, P[F]); np.savez('ras.npz', fid=fid, pm=pm)
r = np.load('ras.npz'); fid, pm = r['fid'], r['pm']; M = fid >= 0; cm = np.where(M, C[fid], -1)
A3 = np.linalg.norm(np.cross(P[F[:,1]]-P[F[:,0]], P[F[:,2]]-P[F[:,0]]), axis=1); e = U*S; A2_ = np.abs((e[:,1,0]-e[:,0,0])*(e[:,2,1]-e[:,0,1])-(e[:,2,0]-e[:,0,0])*(e[:,1,1]-e[:,0,1]))
mpt = {c: np.sqrt(A3[C == c].sum()/A2_[C == c].sum()) for c in np.unique(C)}; lut = np.zeros(64); 
for c, v in mpt.items(): lut[c] = v
scale = np.where(M, lut[np.maximum(cm, 0)], 1)          # metres per texel
def load(n): return np.asarray(Image.open(f'tex/z2_{n}_s.png').convert('RGB').resize((S, S), Image.LANCZOS), 'f4')/255
col, spec = load('Color'), load('spec_color')
px = lambda x0, y0, x1, y1: (slice(int(y0*S/1400), int(y1*S/1400)+1), slice(int(x0*S/1400), int(x1*S/1400)+1))
# paint out the lab's swoosh on the chest box with its neighbour
s = px(203, 56, 232, 92); col[s] = np.median(col[px(180, 60, 200, 90)].reshape(-1, 3), 0)*(1+np.random.default_rng(1).normal(size=col[s].shape[:2]+(1,))*.01)
from scipy.ndimage import binary_erosion
Mi = binary_erosion(M, iterations=2); col = dilate(col, Mi); spec = dilate(spec, Mi)      # keep the white page out of the island edges
mx, mn = col.max(2), col.min(2); sat = (mx-mn)/(mx+1e-3)
red = (col[...,0] > .22) & (sat > .8) & np.isin(cm, [2,32,8,41,0,28,4]); blue = (col[...,2] > .10) & (sat > .6) & (col[...,2] > 2*col[...,0]) & ~np.isin(cm, [19])
red = G(np.where(M, red, 0).astype('f4'), 1.2) > .4; blue = G(np.where(M, blue, 0).astype('f4'), 1.2) > .4
boxes = lambda bs: np.any([(lambda m: (m.__setitem__(px(*b), True), m)[1])(np.zeros((S, S), bool)) for b in bs], 0)
# broad identity bands: upper sleeve and thigh, sewn on above the original piping
ax_ = nrm([0, -.155, .272]); at_ = (pm-np.array([0, 1.485, -.01]))@ax_; band = ((cm == 2) & boxes([(536,5,820,167), (514,1063,800,1226)]) & (at_ > .108) & (at_ < .158)) | (np.isin(cm, [28, 4]) & (pm[..., 1] > .742) & (pm[..., 1] < .790))
soft = np.isin(cm, [2,10,31,6,28,4,41,0,40,1,12,9,17])
glove = np.isin(cm, [40, 1]) & boxes([(75,18,164,102), (945,1017,1053,1103), (908,1192,1016,1278), (316,278,406,362)])
hem = (cm == 2) & (mx < .02); hem = G(hem.astype('f4'), 2) > .5
strap = np.isin(cm, [9]) & ~boxes([(4,578,376,890)])
cloth = soft & ~glove & ~hem & ~strap & ~red & ~blue
hard = np.isin(cm, [11,39,14,15,18]) | strap; box = np.isin(cm, [19,36,33,20,24,27,34,21,29,25,22,30,26,35]); boot = np.isin(cm, [38, 7]); visor = np.isin(cm, [13, 16])

# ---- grime / clean ----
lum = col@np.array([.3,.59,.11], 'f4'); cw = cloth.astype('f4')
def mblur(a, sg): return G(a*cw, sg)/(G(cw, sg)+1e-4)
low = mblur(lum, 14); top = .80
dirt = np.clip(1-low/top, 0, 1)*cloth
hp = np.clip(lum/(low+.02), .55, 1.25)                     # weave and stitching survive, stains do not
target = np.array([.79,.775,.735], 'f4'); base = target*(hp**.9)[..., None]
seam = np.clip((1-lum/(mblur(lum, 6)+.02))*7, 0, 1)*cloth*(1-smooth(.55, .8, dirt)); seam = G(seam, .8)
yel = np.clip((col[...,0]-col[...,2])/(mx+.02)*4-.55, 0, 1)*cloth*(1-smooth(.35, .6, dirt))
base = base*(1-.18*yel[..., None]*np.array([.7,.8,1.2], 'f4'))
out = col.copy(); out[cloth] = base[cloth]
p3 = pm.reshape(-1, 3)[M.ravel()]
def nz(sx, sy, sz, o=0, oct=1):
    q = p3*np.array([sx, sy, sz])+o; v = np.zeros(S*S, 'f4'); v[M.ravel()] = fbm(q, oct)*2 if oct > 1 else noise(q); return v.reshape(S, S)
mott = nz(9, 9, 9, 3, 5); fine = nz(60, 60, 60, 9, 3)
out[cloth] *= (1+.05*mott+.03*fine)[cloth][:, None]
out[band] = (.60*np.clip(lum/(low+.02), .6, 1.2)*(1+.12*mott))[band][:, None]; red_v = np.clip(lum/ (np.median(lum[red])+1e-3), .6, 1.3)
out[red] = (.62*red_v[..., None])[red]*np.array([1, 1, 1], 'f4')           # neutral: tinted by the identity colour at run time
out[blue] = np.array([.15,.16,.175], 'f4')*(1+.25*mott[..., None])[blue]
gl = np.clip(lum/.12, .35, 1.6); out[glove] = (np.array([.105,.10,.095], 'f4')*(gl[..., None]*.55+.45)*(1+.35*mott[..., None]))[glove]
out[hem] = np.array([.06,.06,.063], 'f4')
wear = smooth(.25, .75, mott*.7+fine*.5)
out[boot] = (np.array([.062,.06,.058], 'f4')*(1+.5*mott[..., None])+wear[..., None]*.07)[boot]
out[strap] = (np.array([.42,.43,.43], 'f4')*(1+.12*mott[..., None]))[strap]
out[hard & ~strap] = (np.array([.52,.52,.51], 'f4')*(1+.12*mott[..., None]))[hard & ~strap]
dirt = np.clip(dirt*1.05+(.10+.25*np.clip(mott, 0, 1))*(cloth | red | box | strap), 0, 1); dirt = np.where(cloth | red | box | strap, dirt, .25+.3*np.clip(mott, 0, 1))

# ---- relief in metres ----
arm_t = np.zeros((S, S), 'f4'); y = pm[..., 1]; h = np.zeros((S, S), 'f4')
d = nrm([0, -.58, .81]); t = (pm-np.array([0, 1.33, .262]))@d; q = pm-(t[..., None]*d)
def folds(ax, perp_scale, ax_freq, o, warp=.35):
    """rings of soft cloth squeezed along an axis: ax metres along, noise stretched around the limb"""
    w = nz(6, 6, 6, o+5)*warp; Q = pm*perp_scale; Q = np.concatenate([Q[..., :1]+o, (ax[..., None]*ax_freq+w[..., None]*2.2), Q[..., 2:]+o], 2)
    v = np.zeros(S*S, 'f4'); n = noise(Q.reshape(-1, 3)[M.ravel()]); v[M.ravel()] = (1-np.abs(n)*1.35)**2; return v.reshape(S, S)
leg = np.isin(cm, [31, 6, 28, 4]); arm = np.isin(cm, [41, 0, 40, 1]) & ~glove; sleeve = (cm == 2) & (np.abs(pm[..., 0]) > .2) & (pm[..., 1] > 1.2); tor = np.isin(cm, [2, 10]) & ~sleeve
kn = np.exp(-((y-.50)/.09)**2)+.45*np.exp(-((y-.30)/.07)**2)+.5*np.exp(-((y-.80)/.07)**2)+.22
h += np.where(leg, (.0050*folds(y, 5, 21, 3)+.0028*folds(y, 9, 40, 17))*kn, 0)
el = np.exp(-(t/.09)**2)+.3; h += np.where(arm, (.0046*folds(t, 6, 23, 31)+.0025*folds(t, 11, 44, 7))*el, 0)
h += np.where(sleeve, .0056*folds(t, 6, 18, 41)*.8+.0016*folds(t, 10, 38, 77), 0)
wa = np.exp(-((y-1.02)/.07)**2)+.25; h += np.where(tor, (.0056*folds(y, 4, 17, 51)+.0030*folds(y, 9, 34, 61))*(wa+.12), 0)
h += np.where(cm == 9, .0022*folds(y, 5, 8, 71)+.0016*folds(pm[..., 0], 5, 8, 81), 0)*~strap
h += np.where(cloth, .0011*nz(16, 16, 16, 4, 3), 0)
h -= .0016*G(seam, 1.0)
h += np.where(glove, .0011*nz(55, 95, 55, 6, 2)+.0006*nz(150, 150, 150, 6, 2), 0)+np.where(boot, .0006*nz(40, 60, 40, 8, 3), 0)+np.where(hard | box, .00015*nz(90, 90, 90, 8, 2), 0)
h += dilate(np.asarray(Image.open('tex/z2_Bump_s.png').convert('L').resize((S, S), Image.LANCZOS), 'f4')/255, M)*cloth*.0004
h -= .0011*(np.abs(G(band.astype('f4'), 1.6)-.5) < .22); hd = dilate(h, M & True); hd = np.where(M, h, hd)
gx = sobel(hd, 1)/8/scale; gy = sobel(hd, 0)/8/scale
edge = G((~M).astype('f4'), 1.5) > .02; gx[edge] *= .3; gy[edge] *= .3
gx = np.clip(gx*1.25, -1.4, 1.4); gy = np.clip(gy*1.25, -1.4, 1.4)
N = nrm(np.stack([-gx, -gy, np.ones_like(gx)], 2)); N = np.where(M[..., None], N, [0, 0, 1])
cav = np.clip(1+(h-mblur(h, 9)*cloth)*cloth*120, .45, 1.12)      # shadow held in the folds
# ---- AO baked in the bind pose ----
if not os.path.exists('ao.npy'):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 40; sc.render.threads_mode = 'FIXED'; sc.render.threads = 2
    me = bpy.data.meshes.new('b'); keep = ~np.isin(C, [40, 1, 13, 16]); keep2 = np.isin(C, [40, 1, 13, 16])
    def ob(sel, off):
        me = bpy.data.meshes.new('b'); me.from_pydata((P+off).tolist(), [], F[sel].tolist()); l = me.uv_layers.new(name='u'); l.data.foreach_set('uv', np.stack([U[sel][..., 0], 1-U[sel][..., 1]], 2).reshape(-1)); me.polygons.foreach_set('use_smooth', np.ones(sel.sum(), bool))
        o = bpy.data.objects.new('b', me); sc.collection.objects.link(o); o.data.materials.append(mat); return o
    im = bpy.data.images.new('ao', 1024, 1024, float_buffer=True); mat = bpy.data.materials.new('m'); mat.use_nodes = True; nt = mat.node_tree; tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = im; nt.nodes.active = tx
    w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = .22
    sc.render.bake.margin = 4; res = np.ones((1024, 1024), 'f4')
    for i, (sel, off) in enumerate(((keep, 0), (keep2, np.array([0, 0, 3.])))):    # arms baked apart: they move
        o = ob(sel, off); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; sc.render.bake.use_clear = i == 0
        bpy.ops.object.bake(type='AO')
    a = np.zeros(1024*1024*4, 'f4'); im.pixels.foreach_get(a); np.save('ao.npy', a.reshape(1024, 1024, 4)[::-1, :, 0])
ao = np.asarray(Image.fromarray(np.load('ao.npy')).resize((S, S), Image.BICUBIC)); ao = np.clip(ao, 0, 1)**.9
ao = np.where(ao > .02, ao, .5) if False else ao
AO = np.clip(np.maximum(ao, .12)*cav, 0, 1)
rough = np.full((S, S), .9, 'f4'); rough[cloth] = (.88+.06*mott)[cloth]; rough[glove] = (.62+.15*mott)[glove]; rough[hem] = .55; rough[boot] = (.56+.10*wear+.12*mott)[boot]; rough[strap] = (.55+.12*mott)[strap]; rough[hard & ~strap] = (.38+.15*mott)[hard & ~strap]; rough[box] = (.5+.1*mott)[box]; rough[blue] = .45
metal = np.zeros((S, S), 'f4'); metal[hard & ~strap] = .7; metal[blue] = .6
ident = np.where(red | band, 1., 0.)+np.where(strap, .85, 0)
fill = lambda a: dilate(np.where(M[..., None] if a.ndim == 3 else M, a, 0), M)
M = Mi
save_img(fill(np.clip(out, 0, 1)), 'suit_color.webp', 88)
save_img(fill(N)*.5+.5, 'suit_normal.webp', 90)
save_img(fill(np.stack([AO, np.clip(rough, .05, 1), metal], 2)), 'suit_orm.webp', 84)
save_img(fill(np.stack([ident, dirt, cloth.astype('f4')*1.], 2)), 'suit_mask.webp', 84, 1024)
np.save('h.npy', h)
# ---- tiling details: woven cloth normal + fbm, and a noise sheet (fbm, cracks, speckle) ----
n = 512; yy, xx = np.mgrid[0:n, 0:n]/n
def tile(f, o, seed):
    r = 0; a = 1
    for i in range(o):
        k = f*2**i; an = np.stack([np.cos(xx*2*np.pi), np.sin(xx*2*np.pi), np.cos(yy*2*np.pi), np.sin(yy*2*np.pi)], -1)*k/6.283
        q = np.stack([an[..., 0]+an[..., 3]*.37, an[..., 1]+seed, an[..., 2]+an[..., 3]*.93], -1); r = r+a*noise(q.reshape(-1, 3)).reshape(n, n); a *= .55
    return r
wv = 32; a = np.sin(xx*2*np.pi*wv); b = np.sin(yy*2*np.pi*wv); ch = (np.floor(xx*wv*2)+np.floor(yy*wv*2)) % 2
hh = np.where(ch > 0, np.abs(a)*.9+.1*np.abs(b), np.abs(b)*.9+.1*np.abs(a))*(1+.35*tile(40, 2, 5)); hh = G(hh, 1, mode='wrap')
dx = (np.roll(hh, -1, 1)-np.roll(hh, 1, 1))*1.5; dy = (np.roll(hh, -1, 0)-np.roll(hh, 1, 0))*1.5; DN = nrm(np.stack([-dx, -dy, np.ones_like(dx)], 2))*.5+.5
fb = tile(4, 6, 1); cr = 1-np.abs(tile(3, 5, 9)); sp = tile(60, 2, 3)
nn = lambda v: (v-v.min())/(v.max()-v.min())
def eq(v): return np.argsort(np.argsort(v.ravel())).reshape(v.shape)/v.size
DN[..., 2] = eq(fb); save_img(DN, 'weave.webp', 82); save_img(np.stack([eq(fb), eq(cr), eq(sp)], 2), 'noise.webp', 82)
