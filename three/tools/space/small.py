"""Small maps: what the camera shows first, while the big ones are still on their way. small.py <assets/space> [slopes]
`slopes` also brings fresh Moon slopes from planets.py down to 4096."""
import sys; from PIL import Image
A = sys.argv[1]; get = lambda n: Image.open(f'{A}/{n}.webp').convert('RGB')
if 'slopes' in sys.argv:
    for n in ('moon_slope_x', 'moon_slope_y'): get(n).resize((4096, 2048), Image.LANCZOS).save(f'{A}/{n}.webp', quality=52, method=6)
for n in ('earth_day', 'earth_night', 'earth_cloud', 'earth_water'): get(n + '_4k').resize((1024, 512), Image.LANCZOS).save(f'{A}/{n}_1k.webp', quality=78, method=6)
for n, w, q in (('moon_color', 1536, 74), ('moon_height', 1024, 80), ('moon_slope_x', 1536, 50), ('moon_slope_y', 1536, 50)): get(n).resize((w, w // 2), Image.LANCZOS).save(f'{A}/{n}_1k.webp', quality=q, method=6)
get('moon_detail').resize((256, 256), Image.LANCZOS).save(f'{A}/moon_detail_1k.webp', quality=70, method=6)
get('cloud_detail').resize((256, 256), Image.LANCZOS).save(f'{A}/cloud_detail_1k.webp', quality=70, method=6)
