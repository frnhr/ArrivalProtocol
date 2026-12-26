"""Hard-surface kit on bpy: chamfered solids with a bone number, worn-paint materials, and an EMIT bake to colour / ORM / normal."""
from lib import *
import bpy, bmesh
from mathutils import Vector as V, Matrix
bpy.ops.wm.read_factory_settings(use_empty=True)
SC = bpy.context.scene
DETAIL = 1.0                               # scales the sides of round parts
PARTS = []                                 # (bmesh, material name, bone, smooth)
def xf(bm, m): bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
def zto(d): return V(d).to_track_quat('Z', 'Y').to_matrix().to_4x4()
def put(bm, mat, bone): PARTS.append((bm, mat, bone)); return bm
def box(mat, bone, c, s, bev=.006, r=(0,0,0), seg=1, taper=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); xf(bm, Matrix.Diagonal((*s, 1)))
    if taper:
        for v in bm.verts:
            if v.co.z > 0: v.co.x *= taper[0]; v.co.y *= taper[1]
    if bev: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bev, segments=seg, profile=.6, affect='EDGES')
    R = Matrix.Rotation(np.radians(r[1]), 4, 'Y')@Matrix.Rotation(np.radians(r[0]), 4, 'X')@Matrix.Rotation(np.radians(r[2]), 4, 'Z'); xf(bm, Matrix.Translation(c)@R); return put(bm, mat, bone)
def cyl(mat, bone, a, b, r, n=16, r2=None, bev=.0, caps=True):
    n = max(6, int(round(n*DETAIL))) if n > 8 else n; bev = 0 if r < .03*(1/DETAIL-.2) else bev
    a, b = V(a), V(b); bm = bmesh.new(); r2 = r if r2 is None else r2; L = (b-a).length
    prof = [(r, 0), (r2, L)] if not bev else [(r-bev, 0), (r, bev), (r2, L-bev), (r2-bev, L)]
    rings = [[bm.verts.new((q*np.cos(t), q*np.sin(t), z)) for t in np.arange(n)*2*np.pi/n] for q, z in prof]
    for p, q in zip(rings, rings[1:]):
        for i in range(n): bm.faces.new((p[i], p[(i+1) % n], q[(i+1) % n], q[i]))
    if caps: bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    xf(bm, Matrix.Translation(a)@zto(b-a)); return put(bm, mat, bone)
def pipe(mat, bone, pts, r, n=6, k=4, bones=None):
    """swept tube through points; bones: one number per point region (splits rigidly at joints)"""
    P = np.array(pts, float); 
    from scipy.interpolate import CubicSpline
    t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; T = np.linspace(0, t[-1], (len(P)-1)*k+1); Q = CubicSpline(t, P)(T) if len(P) > 2 else np.array([P[0]+(P[1]-P[0])*u/t[-1] for u in T]); bm = bmesh.new(); rings = []; up = V((.3, .9, .2))
    for i in range(len(Q)):
        d = V(Q[min(i+1, len(Q)-1)]-Q[max(i-1, 0)]).normalized(); s = d.cross(up).normalized(); u = s.cross(d); rings.append([bm.verts.new(V(Q[i])+(s*np.cos(a)+u*np.sin(a))*r) for a in np.arange(n)*2*np.pi/n])
    for p, q in zip(rings, rings[1:]):
        for i in range(n): bm.faces.new((p[i], q[i], q[(i+1) % n], p[(i+1) % n]))
    bm.faces.new(rings[0]); bm.faces.new(rings[-1][::-1]); return put(bm, mat, bone)
def bolts(mat, bone, c, axis, R, n=6, r=.0045, h=.004):
    M = Matrix.Translation(c)@zto(axis)
    if DETAIL < 1:                               # open hexagon caps, 7 triangles less each
        bm = bmesh.new()
        for i in range(n):
            a = i*2*np.pi/n+.3; o = [bm.verts.new(M@V((R*np.cos(a)+r*np.cos(k*np.pi*.4), R*np.sin(a)+r*np.sin(k*np.pi*.4), h))) for k in range(5)]; q = [bm.verts.new(M@V((R*np.cos(a)+r*np.cos(k*np.pi*.4), R*np.sin(a)+r*np.sin(k*np.pi*.4), 0))) for k in range(5)]; bm.faces.new(o)
            for k in range(5): bm.faces.new((q[k], q[(k+1) % 5], o[(k+1) % 5], o[k]))
        put(bm, mat, bone); return
    for i in range(n):
        a = i*2*np.pi/n+.3; p = M@V((R*np.cos(a), R*np.sin(a), 0)); q = M@V((R*np.cos(a), R*np.sin(a), h)); cyl(mat, bone, p, q, r, 6)

MATS = dict(                    # colour (linear), roughness, metal, wear, grime
    white=((.40,.395,.37), .58, 0, .7, 1.), grey=((.075,.080,.084), .60, 0, .7, .7), dark=((.030,.031,.034), .5, 0, .8, .5), steel=((.46,.45,.43), .34, 1, .1, .7), alu=((.55,.55,.55), .42, 1, .2, .6),
    rubber=((.022,.022,.022), .82, 0, 0, .3), carbon=((.026,.027,.030), .38, 0, .25, .4), foil=((.42,.36,.26), .36, 1, .1, .5), glass=((.004,.005,.007), .06, 0, 0, 0), hazard=((.27,.175,.045), .55, 0, .8, .7), burnt=((.10,.085,.075), .5, 1, .3, .5), cloth=((.36,.35,.315), .92, 0, 0, 1.1))
def material(name, bevel):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N, L = nt.nodes, nt.links; col, ro, me, wear, grime = MATS[name]
    def node(t, **k):
        n = N.new('ShaderNode'+t)
        for a, v in k.items(): setattr(n, a, v)
        return n
    def math(op, a, b=0.):
        n = node('Math', operation=op, use_clamp=False)
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L.new(v, n.inputs[i])
        return n.outputs[0]
    def ramp(v, a, b): n = node('MapRange'); n.inputs['From Min'].default_value = a; n.inputs['From Max'].default_value = b; L.new(v, n.inputs['Value']); return n.outputs['Result']
    tc = node('TexCoord').outputs['Object']
    def noise_(sc, d=5): n = node('TexNoise'); n.inputs['Scale'].default_value = sc; n.inputs['Detail'].default_value = d; L.new(tc, n.inputs['Vector']); return n.outputs[0]
    bv = node('Bevel', samples=6); bv.inputs['Radius'].default_value = bevel; g = node('NewGeometry'); dt = node('VectorMath', operation='DOT_PRODUCT'); L.new(bv.outputs[0], dt.inputs[0]); L.new(g.outputs['Normal'], dt.inputs[1]); edge = ramp(dt.outputs['Value'], .995, .90)
    n1, n2, n3 = noise_(18), noise_(90), noise_(5)
    w = math('MULTIPLY', ramp(math('ADD', math('MULTIPLY', edge, .75), math('ADD', math('MULTIPLY', n1, .55), math('MULTIPLY', n2, .45))), .82, .95), wear)
    chips = math('MULTIPLY', ramp(math('ADD', math('MULTIPLY', n1, .5), math('MULTIPLY', n2, .5)), .665, .69), wear); w = math('MAXIMUM', w, chips)
    ao = node('AmbientOcclusion', samples=8); ao.inputs['Distance'].default_value = bevel*14; aov = ao.outputs['AO']
    dirt = math('MULTIPLY', ramp(math('ADD', math('MULTIPLY', math('SUBTRACT', 1., aov), 1.2), math('MULTIPLY', n3, .7)), .24, .78), grime)
    def mix(f, a, b):
        n = node('Mix', data_type='RGBA'); L.new(f, n.inputs[0]) if not isinstance(f, float) else None
        for s, v in ((6, a), (7, b)):
            if isinstance(v, tuple): n.inputs[s].default_value = (*v, 1)
            else: L.new(v, n.inputs[s])
        return n.outputs[2]
    base = mix(ramp(n1, .3, .7), tuple(c*.86 for c in col), tuple(min(1, c*1.1) for c in col))
    if name == 'hazard':
        wv = node('TexWave', bands_direction='DIAGONAL'); wv.inputs['Scale'].default_value = 9; L.new(tc, wv.inputs['Vector']); base = mix(ramp(wv.outputs[1], .48, .52), base, (.02,.02,.02))
    c = mix(w, base, (.40,.39,.38)); c = mix(math('MULTIPLY', dirt, .85), c, (.030,.025,.020))
    r = math('ADD', math('ADD', ro-.08, math('MULTIPLY', n1, .16)), math('MULTIPLY', dirt, .25)); r = math('SUBTRACT', r, math('MULTIPLY', w, .15)); me_ = math('MULTIPLY', math('MAXIMUM', w, float(me)), math('SUBTRACT', 1., math('MULTIPLY', dirt, .6)))
    orm = node('CombineColor'); L.new(aov, orm.inputs[0]); L.new(r, orm.inputs[1]); L.new(me_, orm.inputs[2])
    e = node('Emission'); o = node('OutputMaterial'); p = node('BsdfPrincipled'); bp = node('Bump'); bp.inputs['Strength'].default_value = .25 if name not in ('foil', 'cloth') else .9; bp.inputs['Distance'].default_value = .002 if name not in ('foil', 'cloth') else .010
    L.new(noise_(34 if name in ('foil', 'cloth') else 130, 4 if name in ('foil', 'cloth') else 2), bp.inputs['Height']); L.new(bv.outputs[0], bp.inputs['Normal']); L.new(bp.outputs[0], p.inputs['Normal'])
    tx = node('TexImage'); nt.nodes.active = tx
    m['k'] = 1; return m, dict(c=c, orm=orm.outputs[0], e=e, o=o, p=p, tx=tx, nt=nt)
def finish(name, size, bevel, samples=12):
    """join, unwrap, bake; returns P, F, U (v down), bone per vertex"""
    ms = {}; bm = bmesh.new(); me = bpy.data.meshes.new(name); used = []
    lay = None; Vs, Fs, Mi, Bo = [], [], [], []
    for b, mat, bone in PARTS:
        bmesh.ops.triangulate(b, faces=b.faces[:]); bmesh.ops.recalc_face_normals(b, faces=b.faces[:]) if False else None
        b.verts.index_update(); o = len(Vs); Vs += [v.co[:] for v in b.verts]; Bo += [bone]*len(b.verts)
        if mat not in used: used.append(mat)
        for f in b.faces: Fs.append([o+v.index for v in f.verts]); Mi.append(used.index(mat))
        b.free()
    me.from_pydata(Vs, [], Fs); ob = bpy.data.objects.new(name, me); SC.collection.objects.link(ob); PARTS.clear()
    for u in used: ms[u] = material(u, bevel); me.materials.append(ms[u][0])
    me.polygons.foreach_set('material_index', Mi); me.polygons.foreach_set('use_smooth', [True]*len(Fs)); me.update(); me.normals_split_custom_set(corner_normals(np.array(Vs), np.array(Fs), 40).reshape(-1, 3).tolist())
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=np.radians(50), island_margin=.0025, area_weight=.2); bpy.ops.uv.pack_islands(margin=.003); bpy.ops.object.mode_set(mode='OBJECT')
    SC.render.engine = 'CYCLES'; SC.cycles.samples = samples; SC.render.threads_mode = 'FIXED'; SC.render.threads = 2; SC.render.bake.margin = 6; SC.render.bake.normal_g = 'NEG_Y'
    out = {}
    for pas in ('c', 'orm', 'n'):
        im = bpy.data.images.new(name+pas, size, size, float_buffer=True, is_data=True)
        for m, k in ms.values():
            L = k['nt'].links; k['tx'].image = im; k['nt'].nodes.active = k['tx']
            if pas == 'n': L.new(k['p'].outputs[0], k['o'].inputs[0])
            else: L.new(k[pas], k['e'].inputs[0]); L.new(k['e'].outputs[0], k['o'].inputs[0])
        bpy.ops.object.bake(type='NORMAL' if pas == 'n' else 'EMIT'); a = np.zeros(size*size*4, 'f4'); im.pixels.foreach_get(a); out[pas] = a.reshape(size, size, 4)[::-1, :, :3]
    c = np.clip(out['c'], 0, 1); srgb = np.where(c < .0031308, c*12.92, 1.055*c**(1/2.4)-.055)
    save_img(srgb, name+'_color.webp', 86); save_img(out['orm'], name+'_orm.webp', 82); save_img(out['n'], name+'_normal.webp', 88)
    U = np.zeros(len(me.loops)*2, 'f4'); me.uv_layers[0].data.foreach_get('uv', U); U = U.reshape(-1, 3, 2).copy(); U[..., 1] = 1-U[..., 1]
    print(name, len(Fs), 'tris'); return np.array(Vs), np.array(Fs), U, np.array(Bo)
