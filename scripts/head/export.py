# The head the figure's is made from, out of its .blend file, as plain arrays.
#
#   Blender --background --factory-startup --disable-autoexec --python scripts/head/export.py -- human_base_meshes_bundle.blend <work>/female.npz
#
# The file is the bundle of the Human Base Meshes of Blender Studio, version 1.4.1
# (https://www.blender.org/download/demo-files/#assets), which are given to the public domain (CC0:
# so it says in the file itself, in its README text and in the data of the asset). What is taken is
# "Body Female - Realistic" by Dan Ulrich: its cage and the three levels of its sculpt. Metres, in
# Blender's axes. (How the head goes on from here: base.py.)
import sys

import bpy
import numpy as np

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
NAME = 'GEO-body_female_realistic'
bpy.ops.wm.open_mainfile(filepath=src, load_ui=False, use_scripts=False)
scene = bpy.data.scenes.new('export')
bpy.context.window.scene = scene
body = bpy.data.objects[NAME]
scene.collection.objects.link(body)
body.hide_viewport = body.hide_render = False


def grab(level):
    """the body as it is with so many levels of its sculpt: vertices, and its faces as loops"""
    for m in body.modifiers:
        if m.type == 'MULTIRES':
            m.levels = m.render_levels = level
            m.show_viewport = True
    bpy.context.view_layer.update()
    ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    v = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', v)
    M = np.array(body.matrix_world)
    start, total, index = (np.empty(n, np.int32) for n in (len(me.polygons), len(me.polygons), len(me.loops)))
    me.polygons.foreach_get('loop_start', start)
    me.polygons.foreach_get('loop_total', total)
    me.loops.foreach_get('vertex_index', index)
    ev.to_mesh_clear()
    return {'v': v.reshape(-1, 3) @ M[:3, :3].T.astype(np.float32) + M[:3, 3].astype(np.float32), 'ls': start, 'lt': total, 'li': index}


data = {f'{k}{level}': a for level in range(4) for k, a in grab(level).items()}
for side in 'LR':
    eye = bpy.data.objects[f'{NAME}.eye.{side}']
    M = np.array(eye.matrix_world)
    data['eye' + side] = np.array([p.co[:] for p in eye.data.vertices]) @ M[:3, :3].T + M[:3, 3]
np.savez_compressed(out, **data)
print({k: a.shape for k, a in data.items()})
