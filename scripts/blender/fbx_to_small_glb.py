# SPDX-License-Identifier: Apache-2.0
# Converts a Mixamo-style FBX into a small GLB for the figure-look test:
# fewer triangles, smaller textures, no animation, no Draco (the game has no
# Draco decoder). Weights survive the decimate because Collapse interpolates
# vertex groups, and the armature modifier stays in place for export.
#
#   Blender -b --python fbx_to_small_glb.py -- in.fbx out.glb [triangles] [texture]
#
# triangles: target count across all meshes (default 10000)
# texture:   longest side in pixels for every image (default 1024)

import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:]
input_fbx, output_glb = argv[0], argv[1]
target_triangles = int(argv[2]) if len(argv) > 2 else 10000
texture_side = int(argv[3]) if len(argv) > 3 else 1024

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=input_fbx)

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']


def triangle_count(objects):
    total = 0
    for o in objects:
        o.data.calc_loop_triangles()
        total += len(o.data.loop_triangles)
    return total


before = triangle_count(meshes)
ratio = min(1.0, target_triangles / max(1, before))

if ratio < 1.0:
    for o in meshes:
        # applying a modifier fails on a mesh with shape keys, and a Mixamo
        # body rarely needs them in this game, so they go
        if o.data.shape_keys:
            o.shape_key_clear()
        mod = o.modifiers.new("Shrink", 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = ratio
        # the decimate must run on the rest mesh, before the armature bends it
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)

after = triangle_count(meshes)

for img in bpy.data.images:
    w, h = img.size
    if w == 0 or h == 0 or max(w, h) <= texture_side:
        continue
    k = texture_side / max(w, h)
    img.scale(max(1, round(w * k)), max(1, round(h * k)))

bpy.ops.export_scene.gltf(
    filepath=output_glb,
    export_format='GLB',
    export_image_format='JPEG',
    export_jpeg_quality=85,
    export_animations=False,
    export_draco_mesh_compression_enable=False,
)

size_mb = os.path.getsize(output_glb) / 1e6
print(f"triangles {before} -> {after}, textures <= {texture_side}px, {output_glb} {size_mb:.1f} MB")
