"""Run inside Blender. Read a posed sewn shell and return positions in workbench mm."""
import json
from math import dist, isfinite
from pathlib import Path
import sys

import bpy


def points(values):
    return [(values[i]/1000, -values[i+2]/1000, values[i+1]/1000)
            for i in range(0, len(values), 3)]


def faces(values, start=0):
    return [tuple(index+start for index in values[i:i+3]) for i in range(0, len(values), 3)]


def mesh_object(name, vertices, edges, triangles):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, edges, triangles)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def weld_seams(vertices, triangles, seams):
    parents = list(range(len(vertices)))

    def find(i):
        while parents[i] != i:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    for left, right in seams:
        parents[find(left)] = find(right)
    index, members, remap = {}, [], []
    for old in range(len(vertices)):
        group = find(old)
        if group not in index:
            index[group] = len(members)
            members.append([])
        i = index[group]
        members[i].append(old)
        remap.append(i)
    points = [tuple(sum(vertices[i][axis] for i in indices)/len(indices) for axis in range(3))
              for indices in members]
    welded = []
    seen = set()
    for face in triangles:
        face = tuple(remap[i] for i in face)
        identity = tuple(sorted(face))
        if len(set(face))==3 and identity not in seen:
            welded.append(face)
            seen.add(identity)
    return points, welded, remap


def run(source, settings, frames):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.frame_end = frames
    scene.render.fps = 24

    collider = source["collider"]
    body = mesh_object("Fitting form", points(collider["positions"]), [], faces(collider["index"]))
    body.modifiers.new("Body collision","COLLISION")
    body.collision.thickness_outer = settings["clearanceMm"]/1000
    body.collision.cloth_friction = settings["bodyFriction"]

    vertices, triangles, spans, guides = [], [], {}, {}
    area_mm2 = 0
    for name, panel in source["panels"].items():
        start = len(vertices)
        vertices.extend(points(panel["positions"]))
        triangles.extend(faces(panel["index"], start))
        spans[name] = (start, len(vertices))
        local = panel["paper"]
        for a, b, c in faces(panel["index"]):
            ax, ay = local[2*a:2*a+2]
            bx, by = local[2*b:2*b+2]
            cx, cy = local[2*c:2*c+2]
            area_mm2 += abs((bx-ax)*(cy-ay)-(cx-ax)*(by-ay))/2
        for i in range(len(local)//2):
            x, y = local[2*i:2*i+2]
            if name.endswith(":sleeve"):
                continue
            neck = max(0, 1-y/64) * min(1, max(0, (x+6)/58))
            # The open facing is interlined and keeps its registered edge.
            opening = max(0,1-(x+14)/27) if name.endswith(":front") else 0
            weight = max(neck, opening)
            if weight > 0:
                guides[start+i] = weight
    sewn, triangles, remap = weld_seams(vertices, triangles, source["seams"])
    shell = mesh_object("Quilted shell", sewn, [], triangles)
    registration = shell.vertex_groups.new(name="Shoulder and collar registration")
    merged_guides = {}
    for node, weight in guides.items():
        i = remap[node]
        merged_guides[i] = max(weight, merged_guides.get(i, 0))
    for i, weight in merged_guides.items():
        registration.add([i],weight,"REPLACE")

    mod = shell.modifiers.new("Cloth settle","CLOTH")
    cloth = mod.settings
    cloth.quality = settings["quality"]
    cloth.mass = settings["arealDensityGsm"] * area_mm2 / 1e9 / len(sewn)
    cloth.tension_stiffness = settings["tension"]
    cloth.compression_stiffness = settings["compression"]
    cloth.shear_stiffness = settings["shear"]
    cloth.bending_stiffness = settings["bending"]
    cloth.vertex_group_mass = registration.name
    cloth.pin_stiffness = 1.0
    cloth.time_scale = .6
    cloth.air_damping = 4.0
    collision = mod.collision_settings
    collision.distance_min = settings["clearanceMm"]/1000
    collision.use_self_collision = settings["selfCollision"]
    collision.self_distance_min = settings["selfClearanceMm"]/1000
    collision.collision_quality = 3
    mod.point_cache.frame_end = frames

    for frame in range(1,frames+1):
        scene.frame_set(frame)
        depsgraph = bpy.context.evaluated_depsgraph_get()
        settled = [tuple(vertex.co) for vertex in shell.evaluated_get(depsgraph).data.vertices]
    if len(settled)!=len(sewn) or not all(isfinite(value) for point in settled for value in point):
        raise RuntimeError("Cloth sim returned invalid geometry")
    settled = [settled[i] for i in remap]
    return {
        "panels": {name: [round(value*1000,3) for x,y,z in settled[start:end] for value in (x,z,-y)]
                   for name,(start,end) in spans.items()},
        "metrics": {
            "vertices": len(vertices),
            "solverVertices": len(sewn),
            "maxTravelMm": round(max(dist(a,b) for a,b in zip(vertices,settled))*1000,2),
            "maxAssemblyShiftMm": round(max(dist(value,sewn[i]) for value,i in zip(vertices,remap))*1000,2),
        },
        "blender": bpy.app.version_string,
        "frames": frames,
    }


if __name__ == "__main__":
    source, config, frames, output = sys.argv[sys.argv.index("--")+1:]
    result = run(json.loads(Path(source).read_text()),json.loads(Path(config).read_text()),int(frames))
    Path(output).write_text(json.dumps(result, separators=(",",":")),encoding="utf-8")
