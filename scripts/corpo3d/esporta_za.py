# Esporta da Z-Anatomy (solo lettura, il file non viene salvato) organi, muscoli, ossa e vasi
# in coordinate mondo Blender. Uso:
#   blender --background --disable-autoexec Startup.blend --python esporta_za.py -- spec.json out.json
import bpy, sys, json
from mathutils import Vector
from mathutils.geometry import interpolate_bezier

argv = sys.argv[sys.argv.index('--') + 1:]
spec = json.load(open(argv[0], encoding='utf8'))
res = {'mesh': {}, 'curve': {}, 'manca': []}
# elenchi delle collezioni presi subito: dopo aver tolto oggetti l'iterazione fa crollare Blender
NOMI_COLL = {d['coll']: [o.name for o in bpy.data.collections[d['coll']].all_objects] for d in spec.get('zone', {}).values()}


# scena vuota a parte: valutare la scena di Z-Anatomy fa crollare Blender (cicli di dipendenze)
S = bpy.data.scenes.new('esporta')
VL = S.view_layers[0]


def prendi(o, a, b, ss=0):
    """Mesh triangolata in coordinate mondo; tiene circa a + b*v vertici."""
    me0 = o.data.copy()
    tmp = bpy.data.objects.new('tmp', me0)
    if me0.shape_keys:
        tmp.shape_key_clear()
    S.collection.objects.link(tmp)
    nv = len(me0.vertices)
    if ss:
        m = tmp.modifiers.new('ss', 'SUBSURF'); m.levels = ss; m.render_levels = ss
    tieni = a + b * nv
    if tieni < nv * 0.98:
        m = tmp.modifiers.new('dec', 'DECIMATE'); m.ratio = max(0.01, tieni / nv)
    VL.update()
    dg = VL.depsgraph
    oe = tmp.evaluated_get(dg)
    me = oe.to_mesh()
    me.calc_loop_triangles()
    W = o.matrix_world
    P = []
    for v in me.vertices:
        p = W @ v.co
        P += [round(p.x, 5), round(p.y, 5), round(p.z, 5)]
    T = []
    giro = W.determinant() < 0
    for t in me.loop_triangles:
        i, j, k = t.vertices
        T += [i, k, j] if giro else [i, j, k]
    oe.to_mesh_clear()
    bpy.data.objects.remove(tmp)
    bpy.data.meshes.remove(me0)
    return {'n': o.name, 'P': P, 'T': T}


def curva(o):
    W = o.matrix_world
    linee = []
    for sp in o.data.splines:
        pts = []
        if sp.type == 'BEZIER':
            bp = sp.bezier_points
            if len(bp) == 1:
                pts = [bp[0].co.copy()]
            for i in range(len(bp) - (0 if sp.use_cyclic_u else 1)):
                a, b = bp[i], bp[(i + 1) % len(bp)]
                seg = interpolate_bezier(a.co, a.handle_right, b.handle_left, b.co, 10)
                pts += seg if i == 0 else seg[1:]
        else:
            pts = [Vector(p.co[:3]) for p in sp.points]
        linee.append([round(c, 5) for p in pts for c in (W @ p)])
    return linee


# gruppi per nome: {"gruppo": {"oggetti": [...], "a": 0, "b": 0.5, "ss": 0}}
for g, d in spec.get('mesh', {}).items():
    res['mesh'][g] = []
    for nome in d['oggetti']:
        o = bpy.data.objects.get(nome)
        if not o or o.type != 'MESH':
            res['manca'].append(nome); continue
        res['mesh'][g].append(prendi(o, d.get('a', 0), d.get('b', 1), d.get('ss', 0)))
    print('gruppo', g, len(res['mesh'][g]), flush=True)

# ossa per zona: oggetti della collezione indicata il cui centro sta in una delle scatole
for g, d in spec.get('zone', {}).items():
    res['mesh'][g] = []
    for nome in NOMI_COLL[d['coll']]:
        o = bpy.data.objects[nome]
        if o.type != 'MESH' or len(o.data.vertices) < d.get('minv', 30):
            continue
        if any(o.name.endswith(s) for s in ('.j', '.g', '.t')):
            continue
        bb = [o.matrix_world @ Vector(v) for v in o.bound_box]
        c = sum(bb, Vector()) / 8
        nome_ok = any(k.lower() in o.name.lower() for k in d.get('nomi', []))
        dentro = any(s[0] <= abs(c.x) <= s[1] and s[2] <= c.z <= s[3] for s in d.get('scatole', []))
        if nome_ok or dentro:
            res['mesh'][g].append(prendi(o, d.get('a', 0), d.get('b', 1)))
    print('zona', g, len(res['mesh'][g]), flush=True)

for nome in spec.get('curve', []):
    o = bpy.data.objects.get(nome)
    if not o or o.type != 'CURVE':
        res['manca'].append(nome); continue
    res['curve'][nome] = curva(o)

json.dump(res, open(argv[1], 'w'))
print('FATTO manca:', res['manca'], flush=True)
