"""Builds the planet textures from NASA downloads (see CREDITS/space.md). Usage: planets.py <downloads dir> <out dir> [step...]"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(sys.argv[1])), 'pylib'))
import numpy as np, cv2, tifffile
from PIL import Image
from scipy import ndimage as ndi
Image.MAX_IMAGE_PIXELS = None
D, O = sys.argv[1], sys.argv[2]
steps = sys.argv[3:] or ['earth', 'moon', 'sky', 'detail']
os.makedirs(O, exist_ok=True)
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def save(name, a, q=80):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)); p = f'{O}/{name}.webp'
    im.save(p, quality=q, method=5); print(name, im.size, os.path.getsize(p) // 1024, 'KB', flush=True)
def globe(n, e):
    g = np.zeros((4096, 8192, 3), np.uint8)
    for i in range(4):
        for j in range(2):
            g[2048 * (1 - j):2048 * (2 - j), 2048 * i:2048 * (i + 1)] = np.array(Image.open(f'{D}/{n}_{i}_{j}.{e}').convert('RGB'))
    return g.astype(np.float32) / 255
wblur = lambda a, s: ndi.gaussian_filter(a, s, mode=('nearest', 'wrap'))

if 'earth' in steps:
    day = np.array(Image.open(f'{D}/day.jpg').resize((8192, 4096), Image.LANCZOS)).astype(np.float32) / 255
    water = (globe('wm', 'png')[..., 2] > 0.5).astype(np.float32)
    v = globe('vi', 'jpeg'); mn = v.min(2); lat = np.linspace(90, -90, 4096)[:, None]
    # sun glint of the satellite's own passes: smooth grey floor over tropical sea
    small = cv2.resize(mn, (1024, 512), interpolation=cv2.INTER_AREA)
    fl = wblur(ndi.minimum_filter(small, 11, mode=('nearest', 'wrap')), 5)
    fl = np.clip(cv2.resize(fl, (8192, 4096), interpolation=cv2.INTER_CUBIC), 0, .55) * ss(38, 28, np.abs(lat + 4))
    land = day.min(2) * 0.9 + 0.05
    base = np.where(water > .5, np.maximum(0.10, fl), np.maximum(land + .10, 0.14))
    base = wblur(base, 1.5)
    c = np.clip((mn - base) / np.maximum(0.93 - base, .15), 0, 1)
    white = ss(.55, .8, wblur(day.min(2), 6)) * (np.abs(lat) > 58)
    c = c * (1 - .75 * white)
    # polar gaps: mirror the neighbouring latitudes
    for r in range(4096):
        bad = v[r].max(1) < .02
        if (lat[r, 0] > 78 or lat[r, 0] < -78) and bad.any():
            k = 2 * (300 if r < 2048 else 3700) - r
            k = int(np.clip(k, 0, 4095)); c[r, bad] = c[k, bad] * .8
    c = np.clip(c, 0, 1) ** .9
    save('earth_cloud', cv2.resize(c, (6144, 3072), interpolation=cv2.INTER_AREA), 32)
    # deep water gets its colour in the shader: keep only the shallow tint here, with a neutral dark sea for the filter to blend to
    lin = np.where(day <= .04045, day / 12.92, ((day + .055) / 1.055) ** 2.4)
    deep = np.array([.0035, .010, .024], np.float32)
    shallow = ss(.05, .30, lin[..., 1] + lin[..., 2] * .4)[..., None]
    sea = deep * (1 - shallow) + lin * np.array([.45, .75, .8]) * shallow
    wm = wblur(water, .7)[..., None]
    lum = lin.mean(2, keepdims=True); g = (lin * .88 + lum * .12) * (1 - wm) + sea * wm
    srgb = np.where(g <= .0031308, g * 12.92, 1.055 * np.clip(g, 1e-6, 1) ** (1 / 2.4) - .055)
    save('earth_day', srgb, 74)
    save('earth_water', cv2.resize(wm[..., 0], (4096, 2048), interpolation=cv2.INTER_AREA), 36)
    n = globe('bm', 'jpeg'); L = n[..., 0] * .5 + n[..., 1] * .5
    # remove the moonlit ground NASA painted under the lights: it is blue, lights are not
    L = np.clip(L - n[..., 2] * .42 - .03, 0, 1) * ss(.02, .14, n[..., 0] - .72 * n[..., 2])
    L = np.clip(L * 1.9, 0, 1) ** .75
    save('earth_night', L, 62)

def normals(h, R, name, q, strength=1.0):
    H, W = h.shape; lat = np.linspace(np.pi / 2 - np.pi / H / 2, -np.pi / 2 + np.pi / H / 2, H)[:, None]
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * 2 * np.pi * R / W * np.maximum(np.cos(lat), .03))
    dy = -(np.vstack([h[1:], h[-1:]]) - np.vstack([h[:1], h[:-1]])) / (2 * np.pi * R / H)
    # slope stored so that 0.5 = flat; +-1.0 slope full range with a 0.75 power for precision near flat
    enc = lambda s: .5 + .5 * np.sign(s) * np.clip(np.abs(s * strength), 0, 1) ** .75
    save(name + '_x', enc(dx), q); save(name + '_y', enc(dy), q)

if 'moon' in steps:
    col = tifffile.imread(f'{D}/moon_color8k.tif')[..., :3].astype(np.float32) / 65535
    col = cv2.resize(col, (4096, 2048), interpolation=cv2.INTER_AREA); save('moon_color', col, 80)
    h = tifffile.imread(f'{D}/ldem_64.tif', key=0)
    print(h.shape, h.dtype)
    h = cv2.resize(h.astype(np.float32), (8192, 4096), interpolation=cv2.INTER_AREA) * .5 - 10000  # half-metres, offset 20000
    print('height m', h.min(), h.max())
    normals(cv2.resize(h, (5760, 2880), interpolation=cv2.INTER_AREA), 1737400, 'moon_slope', 24)
    save('moon_height', cv2.resize((h + 9500) / 20500, (4096, 2048), interpolation=cv2.INTER_AREA), 62)

if 'detail' in steps:
    def tile(a, m):  # make tileable by cross-fading the borders
        n = a.shape[0] - m; w = ss(0, 1, np.linspace(0, 1, m))[:, None]
        sh = (1,) * (a.ndim - 2); wy = w.reshape((m, 1) + sh); wx = w.reshape((1, m) + sh)
        b = a[:n].copy(); b[:m] = a[:m] * wy + a[n:] * (1 - wy)
        d = b[:, :n].copy(); d[:, :m] = b[:, :m] * wx + b[:, n:] * (1 - wx); return d
    # cloud structure below the global map's resolution, measured from 250 m MODIS pictures: broken cumulus / closed deck
    out = []
    for f, box in (('cu1', (0, 200, 1240, 1440)), ('cu3', (250, 700, 1490, 1940))):
        a = np.array(Image.open(f'{D}/{f}.jpg').convert('RGB').crop(box)).astype(np.float32).min(2) / 255
        a = a - ndi.gaussian_filter(a, 60); a = tile(a, 216); a = a / (a.std() * 5) + .5; out.append(a)
    save('cloud_detail', np.dstack([out[0], out[1], out[0] * 0 + .5]), 80)
    # lunar ground below 1.3 km: real highland and mare relief, reused at smaller scale (craters are self-similar)
    h = tifffile.imread(f'{D}/ldem_64.tif', key=0); px = 1895.0 / 4 
    def rel(lon, lat):
        x = int((lon + 180) * 64); y = int((90 - lat) * 64); a = h[y:y + 1240, x:x + 1240].astype(np.float32) * .5
        a = a - ndi.gaussian_filter(a, 50); return tile(a, 216)
    a = rel(140, 6) if h.shape[1] > 20000 else None
    dx = (np.roll(a, -1, 1) - np.roll(a, 1, 1)) / (2 * px); dy = (np.roll(a, 1, 0) - np.roll(a, -1, 0)) / (2 * px)
    print('slope std', dx.std()); k = .16 / dx.std()
    enc = lambda s: .5 + .5 * np.sign(s) * np.sqrt(np.clip(np.abs(s * k), 0, 1))
    save('moon_detail', np.dstack([enc(dx), enc(dy), np.clip(.5 + a / a.std() * .12, 0, 1)]), 82)

if 'sky' in steps:
    import OpenEXR
    def exr(p):
        with OpenEXR.File(p) as f:
            ch = f.channels(); return (ch['RGB'].pixels if 'RGB' in ch else np.dstack([ch[c].pixels for c in 'RGB'])).astype(np.float32)
    m = exr(f'{D}/milky4k.exr'); print('milky', m.shape, m.max(), np.percentile(m, 99))
    m = cv2.resize(m, (2048, 1024), interpolation=cv2.INTER_AREA); s = np.percentile(m, 99.9); save('milkyway', np.clip(m / s, 0, 1) ** (1 / 2.2), 68); print('milky scale', s)
    s = exr(f'{D}/hiptyc8k.exr'); L = s.sum(2); print('stars', s.shape, L.max())
    W, H = L.shape[1], L.shape[0]
    # bright stars are drawn as clipped discs: take each connected blob as one star
    lab, n = ndi.label(L > 1.2); idx = np.arange(1, n + 1)
    lum = np.where(L > .02, L, 0); grow = ndi.grey_dilation(lab, size=(7, 7)); sm = lambda a: ndi.sum(a, grow, idx)
    T = sm(lum); by = sm(lum * np.arange(H)[:, None]) / T; bx = sm(lum * np.arange(W)[None]) / T; bf = np.stack([sm(s[..., i] * (L > .02)) for i in range(3)], 1)
    L2 = np.where(grow > 0, 0, L)
    pk = (L2 == ndi.maximum_filter(L2, 3, mode=('nearest', 'wrap'))) & (L2 > .05)
    k = np.ones((3, 3)); box = lambda a: ndi.convolve(a, k, mode='wrap')
    B = np.dstack([box(s[..., i]) for i in range(3)]); y, x = np.nonzero(pk); T = box(L2)
    cx = box(L2 * np.arange(W)[None]); cy = box(L2 * np.arange(H)[:, None])
    fx = np.r_[bx, np.where((x > 1) & (x < W - 2), cx[y, x] / T[y, x], x)]; fy = np.r_[by, cy[y, x] / T[y, x]]
    y = fy; lat = np.pi / 2 - (fy + .5) / H * np.pi; f = np.r_[bf, B[pk]] * np.maximum(np.cos(lat), .02)[:, None]
    o = np.argsort(-f.sum(1))[:20000]; f = f[o]; print('n', len(y), 'flux', f.sum(1)[[0, 1, 10, 100, 1000, 9000, len(o) - 1]])
    # the map is centred on RA 0h with RA growing to the left
    ra = np.pi - (fx[o] + .5) / W * 2 * np.pi; de = lat[o]; F = f.sum(1); c = f / f.max(1, keepdims=True)
    rec = np.zeros(len(o), dtype=[('d', '<i2', 3), ('m', '<u2'), ('c', 'u1', 4)])
    rec['d'] = np.round(np.stack([np.cos(de) * np.cos(ra), np.sin(de), -np.cos(de) * np.sin(ra)], 1) * 32767)
    mag = -2.5 * np.log10(F / F[0]); rec['m'] = np.clip(mag * 4000, 0, 65535); rec['c'][:, :3] = np.round(c * 255)
    open(f'{O}/stars.bin', 'wb').write(rec.tobytes()); print('mag range', mag[[1, 10, 100, 1000, -1]], 'top ra/dec', [(round(np.degrees(ra[i]) % 360 / 15, 2), round(np.degrees(de[i]), 1)) for i in range(8)], os.path.getsize(f'{O}/stars.bin'))
