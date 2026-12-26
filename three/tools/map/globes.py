# Makes src/ui/panes/globes.ts: Earth from above the north pole, the Moon's near side, small rasters the map engraves from.
# High 4 bits: land share / brightness of the ground. Low 4 bits: brightness / relief. python3 tools/map/globes.py
import base64, numpy as np
from PIL import Image, ImageFilter
from pathlib import Path
R = Path(__file__).resolve().parents[2]; A = R / 'public/assets/space'; N = 192
def tex(n, w, blur=0):
    i = Image.open(A / n).convert('L').resize((w, w // 2), Image.LANCZOS)
    if blur: # wrap round so that no seam shows
        p = w // 8; b = Image.new('L', (w + 2 * p, w // 2)); b.paste(i, (p, 0)); b.paste(i.crop((w - p, 0, w, w // 2)), (0, 0)); b.paste(i.crop((0, 0, p, w // 2)), (w + p, 0))
        i = b.filter(ImageFilter.GaussianBlur(blur)).crop((p, 0, w + p, w // 2))
    return np.asarray(i, float) / 255
def at(t, lat, lon):
    h, w = t.shape; x = (lon / (2 * np.pi) + .5) * w - .5; y = np.clip((.5 - lat / np.pi) * h - .5, 0, h - 1.001)
    x0 = np.floor(x).astype(int); y0 = y.astype(int); fx = x - x0; fy = y - y0; g = lambda i, j: t[j, i % w]
    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy
c = (np.arange(N) + .5) / N * 2 - 1; X, Y = np.meshgrid(c * 1.02, -c * 1.02); rho = np.minimum(np.hypot(X, Y), 1)
q = lambda v: np.clip(np.round(v * 15), 0, 15).astype(np.uint8)
def stretch(v, lo, hi): a, b = np.percentile(v, [lo, hi]); return np.clip((v - a) / (b - a), 0, 1)
colat = .55 * np.arcsin(rho) + .45 * rho * np.pi / 2; lat = np.pi / 2 - colat; lon = (np.arctan2(X, -Y) + np.pi) % (2 * np.pi) - np.pi
water = tex('earth_water_1k.webp', 1024, 1.6); land = 1 - at(water, lat, lon)
earth = (q(land) << 4) | q(stretch(at(tex('earth_day_1k.webp', 1024, 1.2), lat, lon), 2, 98))
z = np.sqrt(np.maximum(0, 1 - rho ** 2)); t0 = np.radians(12); mlat = np.arcsin(np.clip(Y * np.cos(t0) + z * np.sin(t0), -1, 1)); mlon = np.arctan2(X, z * np.cos(t0) - Y * np.sin(t0))
col = at(tex('moon_color.webp', 1024, 1.6), mlat, mlon); hi = tex('moon_height.webp', 1024, 1); rel = at(hi, mlat, mlon) - at(tex('moon_height.webp', 1024, 9), mlat, mlon)
moon = (q(stretch(col, 1, 99)) << 4) | q(stretch(rel, 1, 99))
# towns: the brightest spots of the night side, x y strength, so that the dark half is not empty
nl = at(tex('earth_night_1k.webp', 1024, .8), lat, lon) * (rho < .985); towns = []
for _ in range(420):
    i = int(nl.argmax()); y, x = divmod(i, N); v = nl[y, x]
    if v < .07: break
    towns += [x, y, int(min(255, v * 330))]; nl[max(0, y - 1):y + 2, max(0, x - 1):x + 2] = 0
print(len(towns) // 3, 'towns')
o = lambda b: base64.b64encode(b.astype(np.uint8).tobytes()).decode()
(R / 'src/ui/panes/globes.ts').write_text(f"// Made by tools/map/globes.py from the textures in public/assets/space. {N} x {N}, one byte a point.\nexport const GLOBE = {N};\nexport const EARTH = '{o(earth)}';\nexport const MOON = '{o(moon)}';\nexport const TOWNS = '{o(np.array(towns))}';\n")
Image.fromarray(np.hstack([(earth >> 4) * 17, (earth & 15) * 17, (moon >> 4) * 17, (moon & 15) * 17])).save('/tmp/claude-0/s/085484103566/scratchpad/a3/map/g.png')
