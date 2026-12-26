"""Small maps: a 1K Earth for a dot in the sky, a 2K Moon for the deck windows. small.py <pylib dir> <assets/space>"""
import sys; sys.path.insert(0, sys.argv[1]); from PIL import Image
A = sys.argv[2]
for n in ('earth_day', 'earth_night', 'earth_cloud', 'earth_water'): Image.open(f'{A}/{n}.webp').convert('RGB').resize((1024, 512), Image.LANCZOS).save(f'{A}/{n}_1k.webp', quality=78, method=6)
L = lambda n: Image.open(f'{A}/{n}.webp').convert('RGB').resize((2048, 1024), Image.LANCZOS)
c = L('moon_color'); c = Image.blend(c.convert('L').convert('RGB'), c, .6); c.save(f'{A}/moon_window_c.webp', quality=88, method=6)
x, y = L('moon_slope_x').split()[0], L('moon_slope_y').split()[0]; Image.merge('RGB', (x, y, Image.new('L', x.size, 128))).save(f'{A}/moon_window_s.webp', quality=84, method=6)
