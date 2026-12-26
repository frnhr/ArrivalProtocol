"""Step 1: NASA z2.d.glb (Draco decoded) -> raw.npz and the three source images."""
from lib import *
import bpy
os.chdir(WORK); os.makedirs('tex',exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='../nasa/z2.d.glb')
o=[o for o in bpy.data.objects if o.type=='MESH'][0]; m=o.data
bpy.context.view_layer.objects.active=o
n=len(m.vertices); co=np.zeros(n*3,'f'); m.vertices.foreach_get('co',co); co=co.reshape(-1,3)
print('local',co.min(0),co.max(0))
m.calc_loop_triangles(); T=np.zeros(len(m.loop_triangles)*3,'i'); m.loop_triangles.foreach_get('vertices',T); T=T.reshape(-1,3)
L=np.zeros(len(m.loop_triangles)*3,'i'); m.loop_triangles.foreach_get('loops',L)
uv=np.zeros(len(m.loops)*2,'f'); m.uv_layers[0].data.foreach_get('uv',uv); uv=uv.reshape(-1,2)[L].reshape(-1,3,2)
np.savez('raw.npz',co=co,T=T,uv=uv)
for i in bpy.data.images:
    i.filepath_raw=f'tex/{i.name}.png'; i.file_format='PNG'; i.save()
