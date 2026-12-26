"""Pack CC0 texture sets into layers: <n>_c.webp (albedo) and <n>_d.webp (grey stack: nx, ny, roughness, metalness)."""
import sys, glob, os
import numpy as np
from PIL import Image, ImageFilter
SRC, OUT = sys.argv[1:3]; os.makedirs(OUT, exist_ok=True); S = 1024
def load(d, k, mode='RGB', size=S):
    f = [x for x in glob.glob(f'{SRC}/acg/{d}/*_{k}.jpg')]
    if not f: return None
    return np.asarray(Image.open(f[0]).convert(mode).resize((size, size), Image.LANCZOS)).astype('f4') / 255
def save(i, c, nx, ny, r, m, q=80):
    Image.fromarray((np.clip(c, 0, 1) * 255).astype('u1')).save(f'{OUT}/{i:02d}_c.webp', quality=q, method=6)
    d = np.concatenate([nx, ny, r, m], 0); Image.fromarray((np.clip(d, 0, 1) * 255).astype('u1')).save(f'{OUT}/{i:02d}_d.webp', quality=q - 2, method=6)
def grey(c): return c @ np.array([.3, .59, .11], 'f4')
L = ['PaintedMetal004', 'PaintedMetal012', 'DiamondPlate008C', 'MetalWalkway010', 'Metal009', 'Metal046B', 'Rubber001', 'Fabric062', 'Plastic013A', 'Foil002', 'CorrugatedSteel005', 'Metal021']
for i, a in enumerate(L):
    c, n, r, m = load(a, 'Color'), load(a, 'NormalGL'), load(a, 'Roughness', 'L'), load(a, 'Metalness', 'L')
    if m is None: m = np.zeros((S, S), 'f4')
    if a == 'PaintedMetal004':  # red paint -> neutral paint, bare metal stays
        sat = c.max(2) - c.min(2); paint = np.clip((sat - .25) / .35, 0, 1); lum = c[..., 0] / max(c[..., 0].mean(), .01)
        g = 0.74 * np.clip(lum, .8, 1.15); c = (g * paint + grey(c) * .8 * (1 - paint))[..., None].repeat(3, 2); m = 1 - paint; r = np.clip(r * .7 + .28, 0, 1)
    if a == 'PaintedMetal012': c = c * .82; r = np.clip(r * .8 + .15, 0, 1)
    if a == 'MetalWalkway010': o = load(a, 'Opacity', 'L'); c = c * 1.5 * (o[..., None] ** 1.5) + .004; r = np.where(o > .5, r, 1); m = m * (o > .5)
    if a == 'Foil002': m[:] = 1; g = grey(c); c = np.stack([g * .95, g * .80, g * .52], 2); r = np.clip(r + .22, 0, 1)
    if a == 'Metal046B': c = np.clip(c * 1.75, 0, 1)
    if a == 'Fabric062': c = c * 1.05
    if a == 'DiamondPlate008C': c = grey(c)[..., None] * np.array([1, .99, .96]) * 1.05
    if a == 'Metal021': g = grey(c)[..., None]; c = c * .6 + g * .4
    save(i, c, n[..., 0], n[..., 1], r, m)
from textures_list import PROPS
DES = dict(metal_tool_chest=.55, barrel_03=.45, industrial_pastic_container=.75, portable_generator=.45, korean_fire_extinguisher_01=.3, medical_box=.55, portable_welding_cart=.5, utility_box_02=.45, utility_box_01=.3)
H = S // 2
for k, four in enumerate(PROPS):
    C = np.zeros((S, S, 3), 'f4'); D = [np.zeros((S, S), 'f4') for _ in range(4)]
    for j, p in enumerate(four):
        y, x = (j // 2) * H, (j % 2) * H; sl = (slice(y, y + H), slice(x, x + H))
        g = lambda *keys: next((f for q in keys for f in sorted(glob.glob(f'{SRC}/ph/{p}/textures/*{q}*'), key=lambda a: '_body_' not in a)), None)
        rd = lambda f, mode: np.asarray(Image.open(f).convert(mode).resize((H, H), Image.LANCZOS)).astype('f4') / 255
        c = rd(g('_diff', '_col'), 'RGB'); s = DES.get(p, .25); gr = grey(c)[..., None]; c = (c * (1 - s) + gr * s) * .92; C[sl] = c
        n = rd(g('_nor_gl'), 'RGB'); D[0][sl], D[1][sl] = n[..., 0], n[..., 1]
        arm = g('_arm')
        if arm: a = rd(arm, 'RGB'); D[2][sl], D[3][sl] = a[..., 1], a[..., 2]
        else:
            D[2][sl] = rd(g('_rough'), 'L'); mf = g('_metal'); D[3][sl] = rd(mf, 'L') if mf else 0
    save(12 + k, C, *D, q=84)
# grunge: R cloudy grime, G scratches, B streaks, tiling
g = [load('SurfaceImperfections001', 'Opacity', 'L'), load('Scratches005', 'Opacity', 'L'), load('SurfaceImperfections003', 'Opacity', 'L')]
g2 = []
for i, a in enumerate(('SurfaceImperfections001', 'Scratches005', 'SurfaceImperfections003')):
    q = g[i] if g[i] is not None else load(a, 'Color', 'L'); lo, hi = np.percentile(q, [2, 99]); g2.append(np.clip((q - lo) / (hi - lo), 0, 1))
Image.fromarray((np.stack(g2, 2) * 255).astype('u1')).save(f'{OUT}/grunge.webp', quality=80, method=6)
print(sum(os.path.getsize(f) for f in glob.glob(OUT + '/*.webp')) / 1e6, 'MB')
