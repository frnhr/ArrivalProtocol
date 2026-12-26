"""Hull materials: aged Gateway maps, and our own tiling set. Usage: mats.py <scratch dir> <out dir>"""
import sys, os, io, json, struct
S, O = sys.argv[1], sys.argv[2]
sys.path.insert(0, os.path.join(S, 'pylib'))
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi
os.makedirs(O, exist_ok=True); rng = np.random.default_rng(7)
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
tot = 0
def save(n, a, q, size=None):
    global tot
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    if size: im = im.resize((size, size), Image.LANCZOS)
    p = f'{O}/{n}.webp'; im.save(p, quality=q, method=5); tot += os.path.getsize(p)
def noise(N, beta=1.6, seed=0, lo=1):  # tileable 1/f noise, unit deviation
    r = np.random.default_rng(seed); f = np.fft.fft2(r.normal(size=(N, N))); k = np.hypot(*np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N)); k[0, 0] = 1
    a = np.fft.ifft2(f * np.where(k < lo, 0, k ** -beta)).real; return (a - a.mean()) / a.std()
def nrm(h, k):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * k; l = np.sqrt(dx * dx + dy * dy + 1)
    return np.dstack([.5 - .5 * dx / l, .5 - .5 * dy / l, .5 + .5 / l])
def orm(r, m): return np.dstack([np.ones_like(r), r, np.ones_like(r) * m])

# ---- NASA Gateway maps, aged
b = open(os.path.join(S, '../nasa/gateway.glb'), 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); bo = 28 + n
def img(ti):
    t = j['textures'][ti]; src = t.get('source', (t.get('extensions') or {}).get('EXT_texture_webp', {}).get('source')); v = j['bufferViews'][j['images'][src]['bufferView']]
    return src, Image.open(io.BytesIO(b[bo + v.get('byteOffset', 0):][:v['byteLength']]))
seen = {}; mats = {}
for m in j['materials']:
    p = m['pbrMetallicRoughness']
    if 'baseColorTexture' not in p: continue
    name = 'gw_' + m['name'].replace('.', '_'); e = {}
    for key, ti in (('c', p['baseColorTexture']['index']), ('r', p['metallicRoughnessTexture']['index']), ('n', m.get('normalTexture', {}).get('index'))):
        if ti is None: continue
        src, im = img(ti)
        if src in seen: e[key] = seen[src]; continue
        f = f'{name}_{key}'; seen[src] = f; e[key] = f; a = np.array(im).astype(np.float32) / 255
        if key == 'c':
            rgb = a[..., :3]
            if src == 10:  # national wordmark on the arm: paint out
                y, x = slice(655, 850), slice(20, 78); rgb[y, x] = rgb[655:850, 85:143]
            N = rgb.shape[0]; g = noise(N, 1.3, src + 1, 2); st = ndi.gaussian_filter1d(noise(N, .6, src + 50), 22, 0, mode='wrap'); st /= st.std()
            l = rgb.mean(2, keepdims=True); rgb = l + (rgb - l) * (.30 if m['name'].startswith('PPE') else .72)
            rgb = rgb * np.array([.845, .825, .785]) * (1 - .10 * ss(-.2, 2, g) - .07 * ss(.3, 2.2, st))[..., None]
            a = np.dstack([rgb, a[..., 3]]) if a.shape[2] == 4 and a[..., 3].min() < .5 else rgb; save(f, a, 62)
        elif key == 'n': save(f, a[..., :3], 60)
        else: save(f, a[..., :3], 50, 512)
    e['mask'] = m.get('alphaMode') == 'MASK'; mats[name] = e
print('gateway maps', tot // 1024, 'KB')

# ---- tiling set
N = 1024
def rects(x0, y0, x1, y1, out, mn=.16):
    w, h = x1 - x0, y1 - y0
    if max(w, h) < mn * 1.7 or (max(w, h) < .5 and rng.random() < .3): out.append((x0, y0, x1, y1)); return
    t = rng.choice([.5, .5, 1 / 3, 2 / 3, .25])
    if w * rng.uniform(.7, 1.4) > h: rects(x0, y0, x0 + w * t, y1, out, mn); rects(x0 + w * t, y0, x1, y1, out, mn)
    else: rects(x0, y0, x1, y0 + h * t, out, mn); rects(x0, y0 + h * t, x1, y1, out, mn)
def panels(seed, mn, tint):
    global rng; rng = np.random.default_rng(seed); R = []; rects(0, 0, 1, 1, R, mn)
    h = np.zeros((N, N)); t = np.ones((N, N)); seam = np.zeros((N, N))
    for x0, y0, x1, y1 in R:
        a, c, d, e = int(x0 * N), int(y0 * N), int(x1 * N), int(y1 * N); v = rng.normal(0, 1); t[c:e, a:d] = 1 + v * tint; h[c:e, a:d] = rng.uniform(0, .5)
        seam[c:c + 2, a:d] = 1; seam[c:e, a:a + 2] = 1; seam[e - 1:e, a:d] = 1; seam[c:e, d - 1:d] = 1
        sp = 26; q = 8
        for x in np.arange(a + q, d - q + 1, sp):
            for y in (c + q, e - q - 1): h[y - 1:y + 2, int(x) - 1:int(x) + 2] += .55; t[y - 1:y + 2, int(x) - 1:int(x) + 2] *= .86
        for y in np.arange(c + q, e - q + 1, sp):
            for x in (a + q, d - q - 1): h[int(y) - 1:int(y) + 2, x - 1:x + 2] += .55; t[int(y) - 1:int(y) + 2, x - 1:x + 2] *= .86
    return h, t, seam
h, t, seam = panels(3, .13, .035); dirt = noise(N, 1.25, 3, 2); streak = ndi.gaussian_filter1d(noise(N, .5, 4), 34, 1, mode='wrap'); streak /= streak.std(); fine = noise(N, .4, 5)
nearseam = ndi.gaussian_filter(seam, 5, mode='wrap'); nearseam /= nearseam.max()
c = t * (1 - .10 * ss(-.5, 2.8, dirt) - .10 * ss(.4, 2.4, streak) - .22 * nearseam * ss(-.6, 1.5, dirt)) * (1 + .012 * fine) * (1 - .62 * seam)
save('sc_panel_c', c[..., None] * np.array([.80, .785, .75]) * .93 + (ss(.5, 2.4, dirt) * .03)[..., None] * np.array([1, .6, .2]), 72)
save('sc_panel_n', nrm(h - 1.6 * seam + .05 * dirt, .55), 70); save('sc_panel_r', orm(.50 + .12 * ss(-1, 2, dirt) + .03 * fine, 0.0), 45, 512)
foil = lambda k, i: np.array(Image.open(f'{S}/dl/foil{i}/Foil00{i}_1K-JPG_{k}.jpg').convert('RGB')).astype(np.float32) / 255
# multi-layer insulation: quilted blankets 1.25 m wide, taped seams, creases from the scanned foil
def comb(a, b2, k): x = a * 2 - 1; y = b2 * 2 - 1; z = np.dstack([x[..., 0] + y[..., 0] * k, x[..., 1] + y[..., 1] * k, x[..., 2]]); return z / np.linalg.norm(z, axis=2, keepdims=True) * .5 + .5
def blankets(seed, mn):
    h, t, seam = panels(seed, mn, .04); big = np.tile(seam < .5, (3, 3)); dist = ndi.distance_transform_edt(big)[N:2 * N, N:2 * N]; return t, 1 - np.exp(-dist / 26), 1 - ss(5, 9, dist)
nf = foil('NormalGL', 3); t, bul, tape = blankets(8, .3); nb = nrm(bul * 11 + noise(N, 2.2, 8, 3) * 2.2, .55); d2 = noise(N, 1.3, 9, 2)
save('sc_mli_n', comb(nb, nf, .9), 62); mc = (.68 * t * (1 - .10 * ss(-.8, 2.6, d2)) * (1 - .07 * tape))[..., None] * np.array([1, .98, .935]); save('sc_mli_c', mc, 66, 512); save('sc_mli_r', orm(.62 + .08 * d2 * .4, 0.0), 40, 256)
nf2 = foil('NormalGL', 2); t, bul, tape = blankets(18, .24); fold = nrm(noise(N, 1.9, 12, 3) * 4 + bul * 9, .5)
save('sc_foil_n', comb(fold, nf, 1.1), 60); d3 = noise(N, 1.2, 13, 2); l = (t * (1 - .25 * ss(-1.5, 2.6, d3)))[..., None]
save('sc_foil_c', l * (np.array([.45, .355, .235]) * (1 - .55 * tape[..., None]) + np.array([.36, .33, .29]) * .55 * tape[..., None]), 66, 512); save('sc_foil_r', orm(.34 + .12 * ss(-1, 2, d3) + .14 * tape, .9), 45, 256)
# bare aluminium with milled pockets
h, t, seam = panels(11, .2, .05); d4 = noise(N, 1.1, 15, 2); br = ndi.gaussian_filter1d(noise(N, .2, 16), 30, 1, mode='wrap'); br /= br.std()
save('sc_metal_c', (t * (1 - .5 * seam) * (1 - .18 * ss(-1.2, 2.6, d4) + .03 * br))[..., None] * np.array([.50, .495, .48]), 66, 512); save('sc_metal_n', nrm(h * .8 - seam * 1.2, .5), 60, 512); save('sc_metal_r', orm(.42 + .13 * ss(-1, 2, d4) + .03 * br, .85), 45, 512)
# graphite composite, machinery
h, t, seam = panels(21, .09, .12); d5 = noise(N, 1.2, 25, 2)
save('sc_dark_c', (t * (1 - .4 * seam) * (1 + .22 * ss(0, 2, d5)))[..., None] * np.array([.115, .115, .12]), 66, 512); save('sc_dark_n', nrm(h * 1.6 - seam * 1.4, .6), 62, 512); save('sc_dark_r', orm(.55 + .12 * ss(-1, 2, d5), .15), 45, 256)
# radiator: white coating over tubes, 3 m tile
u8 = (np.arange(N) / N * 12) % 1; tube = np.exp(-((u8 - .5) / .10) ** 2)[None] * np.ones((N, 1)); jn = (np.minimum((np.arange(N) / N * 2) % 1, 1 - (np.arange(N) / N * 2) % 1) < .004)[:, None] * np.ones((1, N)); d6 = noise(N, 1.25, 31, 2); st = ndi.gaussian_filter1d(noise(N, .5, 32), 60, 0, mode='wrap'); st /= st.std()
save('sc_rad_c', ((1 - .10 * tube) * (1 - .6 * jn) * (1 - .08 * ss(-.8, 2.6, d6) - .10 * ss(0, 2.2, st)))[..., None] * np.array([.80, .80, .775]), 66, 512); save('sc_rad_n', nrm(tube * 1.3 - jn * 2, .6), 60, 512); save('sc_rad_r', orm(.42 + .1 * ss(-1, 2, d6), 0), 45, 256)
# solar cells
g = 16; ux = (np.arange(N) / N * g) % 1; gx = np.minimum(ux, 1 - ux) < .035; ln = gx[None] | gx[:, None]; bus = ((np.arange(N) % 8) == 0)[None] * np.ones((N, 1)); cell = rng.normal(0, 1, (g, g)).repeat(N // g, 0).repeat(N // g, 1)
base = np.array([.020, .026, .058]) * (1 + .22 * cell[..., None]) + bus[..., None] * .012
save('sc_solar_c', np.where(ln[..., None], np.array([.42, .40, .36]), np.sqrt(np.clip(base, 0, 1)) * .8), 70, 512); save('sc_solar_r', orm(np.where(ln, .5, .16), 0.0), 50, 256)
# engine bell: tube wall, heat tint along the length (v = 0 throat .. 1 lip)
u8 = (np.arange(N) / N * 64) % 1; tb = np.sqrt(np.clip(1 - (u8 * 2 - 1) ** 2, 0, 1))[None] * np.ones((N, 1)); v = np.linspace(1, 0, N)[:, None]; d7 = noise(N, 1.2, 41, 2)
hue = np.array([.27, .26, .25]) * (1 - ss(.0, .45, v))[..., None] + np.array([.24, .215, .19]) * (ss(0, .4, v) * (1 - ss(.45, .7, v)))[..., None] + np.array([.165, .165, .18]) * ss(.5, .85, v)[..., None]
save('sc_nozzle_c', hue * (1.2 - .4 * ss(-1, 2, d7))[..., None] * (.8 + .2 * tb)[..., None] * 1.25, 66, 512); save('sc_nozzle_n', nrm(tb * 2.2, .5), 60, 512); save('sc_nozzle_r', orm(.38 + .15 * ss(-1, 2, d7), .9), 45, 256)
# markings
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'marks.py')).read())
json.dump(mats, open(f'{O}/gateway.json', 'w')); print('all maps', tot // 1024, 'KB', mats)
