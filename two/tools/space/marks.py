"""Painted names and signs. Run by mats.py, or alone: marks.py <scratch dir> <out dir>"""
if 'ndi' not in globals():
    import sys, os
    S, O = sys.argv[1], sys.argv[2]; sys.path.insert(0, os.path.join(S, 'pylib'))
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
    ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
    def save(n, a, q): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{O}/{n}.webp', quality=q, method=5)
    def noise(N, beta=1.6, seed=0, lo=1):
        r = np.random.default_rng(seed); f = np.fft.fft2(r.normal(size=(N, N))); k = np.hypot(*np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N)); k[0, 0] = 1
        a = np.fft.ifft2(f * np.where(k < lo, 0, k ** -beta)).real; return (a - a.mean()) / a.std()
W = 1024; im = Image.new('RGBA', (W, W), (70, 72, 74, 0)); d = ImageDraw.Draw(im)
import glob
ft = lambda s: ImageFont.truetype(next(p for p in glob.glob('/usr/share/fonts/**/*.ttf', recursive=True) if p.endswith('LiberationSans-Bold.ttf')), s)
def fit(t, w, m):
    while ft(m).getlength(t) > w: m -= 1
    return ft(m)
ink = (38, 40, 44, 235)
for i, s in enumerate(['ANNA MERRILL', 'THRESHOLD', 'KESTREL', 'TALLOW']): d.text((14, 60 + i * 120), s, font=fit(s, (300 if i == 2 else 600), 92), fill=ink, anchor='lm')  # the rectangles in ships.py: 632 x 96, KESTREL 322 x 98
for i, s in enumerate(['AM-114', 'KE-06', 'TW-31', 'TH-2']): d.text((16 + i * 250, 500), s, font=ft(68), fill=ink)
for i, (s, col) in enumerate([('NO STEP', (150, 40, 30, 235)), ('GRAPPLE FIXTURE 2', ink), ('LOX FILL / VENT', (40, 70, 110, 235)), ('CAUTION  HOT SURFACE', (150, 40, 30, 235))]): d.text((16 + (i % 2) * 500, 600 + (i // 2) * 60), s, font=ft(40), fill=col)
for i in range(-2, 40): d.polygon([(i * 52, 800), (i * 52 + 26, 800), (i * 52 - 34, 740), (i * 52 - 60, 740)], fill=(38, 38, 38, 235))
al = np.array(im).astype(np.float32); al[740:800, :, :3] = np.where(al[740:800, :, 3:] > 10, al[740:800, :, :3], [168, 132, 38]); al[740:800, :, 3] = 235
im2 = Image.fromarray(al.astype(np.uint8)); d = ImageDraw.Draw(im2)
cx, cy, r = 130, 912, 100; d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=ink, width=8); d.line((cx - r, cy, cx + r, cy), fill=ink, width=8); d.line((cx, cy - r, cx, cy + r), fill=ink, width=8)
for i in range(4): d.polygon([(280 + i * 90, 880), (330 + i * 90, 912), (280 + i * 90, 944)], fill=ink)
al = np.array(im2).astype(np.float32) / 255; wear = ss(-1.7, -.9, noise(W, .9, 61, 3)); al[..., 3] *= wear; save('sc_decal_c', al, 70)
