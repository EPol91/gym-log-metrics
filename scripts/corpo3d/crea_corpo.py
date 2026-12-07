# Blender (headless): crea un corpo maschile con MPFB/MakeHuman ed esporta
# posizioni, facce, gruppi e spostamenti dei target di misura in JSON.
import bpy, json, sys, os

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0]
MACRO = json.loads(argv[1]) if len(argv) > 1 else {}
DETT = json.loads(argv[2]) if len(argv) > 2 else {}

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)

macro = {
    'gender': 1.0, 'age': 0.5, 'muscle': 0.7, 'weight': 0.55, 'proportions': 0.85,
    'height': 0.6, 'cupsize': 0.5, 'firmness': 0.5,
    'race': {'asian': 0.0, 'caucasian': 1.0, 'african': 0.0},
}
for k, v in MACRO.items():
    if k == 'race': macro['race'].update(v)
    else: macro[k] = v

bm = HumanService.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True,
                               feet_on_ground=True, scale=0.1, macro_detail_dict=macro)

def percorso(nome):
    p = TargetService.target_full_path(nome)
    if not p: raise RuntimeError('target mancante: ' + nome)
    return p

# dettagli fissi (forma atletica)
for nome, w in DETT.items():
    TargetService.load_target(bm, percorso(nome), weight=w, name='dett_' + nome)

# scheletro e posa: braccia lungo il corpo (come nelle foto del check)
from mathutils import Vector, Matrix
POSA = json.loads(argv[3]) if len(argv) > 3 else {}
rig = HumanService.add_builtin_rig(bm, 'game_engine', import_weights=True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='POSE')
def punta(nome, d):
    bpy.context.view_layer.update()
    pb = rig.pose.bones[nome]
    lato = 1 if pb.head.x > 0 else -1
    t = Vector((d[0] * lato, d[1], d[2])).normalized()
    cur = (pb.tail - pb.head).normalized()
    q = cur.rotation_difference(t)
    T = Matrix.Translation(pb.head)
    pb.matrix = T @ q.to_matrix().to_4x4() @ T.inverted() @ pb.matrix
    bpy.context.view_layer.update()
for nome, d in POSA.get('ossa', []):
    punta(nome, d)
bpy.ops.object.mode_set(mode='OBJECT')
ossa = {}
for pb in rig.pose.bones:
    if pb.name in ('upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'spine_01', 'spine_02', 'spine_03', 'pelvis', 'neck_01', 'clavicle_l', 'clavicle_r', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'head'):
        ossa[pb.name] = [list(rig.matrix_world @ pb.head), list(rig.matrix_world @ pb.tail)]

def posizioni():
    dg = bpy.context.evaluated_depsgraph_get()
    ev = bm.evaluated_get(dg)
    me = ev.to_mesh()
    out = [0.0] * (len(me.vertices) * 3)
    me.vertices.foreach_get('co', out)
    ev.to_mesh_clear()
    return out

base = posizioni()
MIS = {
    'torace': 'measure-bust-circ-incr',
    'vita': 'measure-waist-circ-incr',
    'braccio': 'measure-upperarm-circ-incr',
    'coscia': 'measure-thigh-circ-incr',
    'polp': 'measure-calf-circ-incr',
}
delta = {}
for k, nome in MIS.items():
    sk = TargetService.load_target(bm, percorso(nome), weight=0.0, name='mis_' + k)
    sk.value = 1.0
    p = posizioni()
    sk.value = 0.0
    delta[k] = [round(p[i] - base[i], 6) for i in range(len(p))]

me = bm.data
facce = [list(pl.vertices) for pl in me.polygons]
gruppi = {}
nomi = {g.index: g.name for g in bm.vertex_groups}
NOMI_OSSA = sorted(set(b.name for b in rig.data.bones))
osso = [-1] * len(me.vertices)
for v in me.vertices:
    best, bw = -1, 0.0
    for g in v.groups:
        n = nomi[g.group]
        if n.startswith('joint-') or n.startswith('helper-') or n in ('body', 'Left', 'Right', 'Mid'):
            gruppi.setdefault(n, []).append(v.index)
        elif n in NOMI_OSSA and g.weight > bw:
            best, bw = NOMI_OSSA.index(n), g.weight
    osso[v.index] = best

json.dump({'macro': macro, 'dett': DETT, 'posa': POSA, 'n': len(me.vertices), 'base': [round(x, 6) for x in base],
           'facce': facce, 'gruppi': gruppi, 'delta': delta, 'ossa': ossa, 'nomiOssa': NOMI_OSSA, 'osso': osso}, open(OUT, 'w'))
print('FATTO', len(me.vertices), len(facce))
