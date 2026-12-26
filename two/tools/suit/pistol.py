"""Sidearm: Poly Haven 'service_pistol' (CC0), closed set only, halved, turned so that the origin is the grip centre, +Z the bore, +Y up."""
from lib import *
import bpy
from PIL import Image
src = os.path.join(WORK, 'dl_pistol'); bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.join(src, 'p.gltf'))
Ps, Fs, Us, n = [], [], [], 0
for k, r in (('pistol_a', .45), ('slide_a', .6), ('hammer_a', .4), ('trigger_a', .8)):
    o = bpy.data.objects['service_pistol_'+k]; m = o.modifiers.new('d', 'DECIMATE'); m.ratio = r; m.use_collapse_triangulate = True; me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); me.calc_loop_triangles()
    p = np.array([list(o.matrix_world@v.co) for v in me.vertices]); F = np.array([list(t.vertices) for t in me.loop_triangles]); L = np.array([list(t.loops) for t in me.loop_triangles]).ravel(); U = np.zeros(len(me.loops)*2, 'f4'); me.uv_layers[0].data.foreach_get('uv', U); U = U.reshape(-1, 2)[L].reshape(-1, 3, 2); U[..., 1] = 1-U[..., 1]
    Ps.append(p); Fs.append(F+n); Us.append(U); n += len(p)
P = (np.concatenate(Ps)[:, [1, 2, 0]]-[0, -.006, -.022])*1.12; F = np.concatenate(Fs); U = np.concatenate(Us)
g = Glb(); N = corner_normals(P, F, 38); idx, first = index_corners(F, N, U % 1 if U.max() > 1.001 else U); v = F.reshape(-1)[first]
g.mesh('pistol', g.prim(P[v], N.reshape(-1, 3)[first], U.reshape(-1, 2)[first], idx), 'pistol'); g.save(os.path.join(OUT, 'pistol.glb')); print(len(F), 'tris', P.min(0).round(3), P.max(0).round(3))
im = lambda k: np.asarray(Image.open(f'{src}/textures/service_pistol_{k}_1k.jpg').convert('RGB'), 'f4')/255
nm = im('nor_gl'); nm[..., 1] = 1-nm[..., 1]; save_img(im('diff'), 'pistol_color.webp', 84); save_img(nm, 'pistol_normal.webp', 88); save_img(im('arm'), 'pistol_orm.webp', 82)
