"""Step 3b: one tiling sheet: fbm, cracks, speckle, and in alpha the order in which hoar frost covers the ground."""
from lib import *
from PIL import Image
n = 512; yy, xx = np.mgrid[0:n, 0:n]/n
def tile(f, o, seed):
    r = 0; a = 1
    for i in range(o):
        k = f*2**i; an = np.stack([np.cos(xx*2*np.pi), np.sin(xx*2*np.pi), np.cos(yy*2*np.pi), np.sin(yy*2*np.pi)], -1)*k/6.283
        q = np.stack([an[..., 0]+an[..., 3]*.37, an[..., 1]+seed, an[..., 2]+an[..., 3]*.93], -1); r = r+a*noise(q.reshape(-1, 3)).reshape(n, n); a *= .55
    return r
fb = tile(4, 6, 1); cr = 1-np.abs(tile(3, 5, 9)); sp = tile(60, 2, 3)
nn = lambda v: (v-v.min())/(v.max()-v.min())
def eq(v): return np.argsort(np.argsort(v.ravel())).reshape(v.shape)/v.size
# hoar frost: needles with side branches around scattered nuclei; the value says how early a spot freezes
wx, wy = tile(6, 3, 21)*9, tile(6, 3, 33)*9; V = np.zeros((n, n)); rg = np.random.default_rng(12)
for R0, cnt in ((120, 9), (76, 26), (42, 80), (24, 160)):
    for _ in range(cnt):
        cx, cy, R1, t0 = rg.random()*n, rg.random()*n, R0*rg.uniform(.7, 1.2), rg.random()*7; x = (xx*n+wx-cx+n/2) % n-n/2; y = (yy*n+wy-cy+n/2) % n-n/2
        r = np.hypot(x, y); a = np.mod(np.arctan2(y, x)-t0, np.pi/3)-np.pi/6; k6 = np.floor(np.mod(np.arctan2(y, x)-t0, 2*np.pi)/(np.pi/3)); reach = np.array([.5, 1, .7, .95, .6, .85, .8])[k6.astype(int)]
        u, v = r*np.cos(a), np.abs(r*np.sin(a)); gap = R1*.11; d2 = np.abs((u-v*.577)/gap % 1-.5)*gap*.87; d2 = np.where(v < (R1*reach-u)*.42, d2, 99); d = np.minimum(v, d2+.6)
        V = np.maximum(V, np.clip(1-r/(R1*reach), 0, 1)**.7*(.30+.70*np.exp(-(d/1.7)**2)))
V = V+.10*nn(tile(90, 2, 13))
a = np.stack([eq(fb), eq(cr), eq(sp), .1+.9*eq(V)], 2); p = os.path.join(OUT, 'noise.webp')      # alpha never reaches 0: encoders and browsers may drop the colour there
Image.fromarray(np.clip(a*255+.5, 0, 255).astype('u1'), 'RGBA').save(p, quality=84, method=5, exact=True, alpha_quality=80); print(p, os.path.getsize(p)//1024, 'KB')
