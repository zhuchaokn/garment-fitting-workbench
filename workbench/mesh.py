from collections import Counter
from hashlib import sha256
from math import dist
import json

from shapely.geometry import MultiPoint, Point, Polygon, box
from shapely.ops import triangulate

from .pattern import InputError, coordinates, number


ORDER = {
    "front_left": ("front", 1, ("neck", "shoulder", "arm", "side", "hem", "zip")),
    "sleeve_left": ("sleeve", 1, ("frontCap", "frontEdge", "cuff", "backEdge", "backCap")),
    "front_right": ("front", -1, ("neck", "shoulder", "arm", "side", "hem", "zip")),
    "sleeve_right": ("sleeve", -1, ("frontCap", "frontEdge", "cuff", "backEdge", "backCap")),
    "back": ("back", 1, ("neckL", "shoulderL", "armL", "sideL", "hemL", "hemR", "sideR", "armR", "shoulderR", "neckR")),
    "collar_left": ("collar", 1, ("base", "point", "outer", "middle")),
    "collar_right": ("collar", -1, ("base", "point", "outer", "middle")),
}
KINDS = {"front": 0, "back": 1, "sleeve": 2, "collar": 3}


def perimeter(points):
    return sum(dist(a, b) for a, b in zip(points, points[1:]))


def panel_path(panel):
    return [point for edge in panel["edges"].values() for point in edge["points"][:-1]]


def adapter_data(pattern):
    panels = pattern["panels"]
    if pattern.get("adapter") != "zip-jacket-v1" or set(panels) != set(ORDER):
        raise InputError("the viewer needs the seven zip-jacket-v1 panels listed in the data contract")
    for key, (role, side, edges) in ORDER.items():
        panel = panels[key]
        if panel.get("role") != role or panel.get("side") != side or tuple(panel["edges"]) != edges:
            raise InputError(f"{key}: expected role {role}, side {side}, and ordered edges {edges}")
        if not isinstance(panel.get("label"), str) or not panel["label"]:
            raise InputError(f"{key}.label must be a name")
    for role in ("front", "sleeve", "collar"):
        left, right = (panels[f"{role}_{side}"]["edges"] for side in ("left", "right"))
        if any(left[key]["points"] != right[key]["points"] for key in left):
            raise InputError(f"{role}: zip-jacket-v1 uses the same paper coordinates for mirrored pieces")
    hem_net = sum(perimeter(panels[part]["edges"][edge]["points"]) for part, edge in
                  (("front_left", "hem"), ("back", "hemL"), ("back", "hemR"), ("front_right", "hem")))
    cuff_net = perimeter(panels["sleeve_left"]["edges"]["cuff"]["points"])
    bands = {}
    for key, net in (("hem", hem_net), ("cuff", cuff_net)):
        band = pattern["bands"][key]
        cut = number(band.get("cutMm"), f"bands.{key}.cutMm")
        width = number(band.get("widthMm"), f"bands.{key}.widthMm")
        if not 0 < cut <= net or width <= 0:
            raise InputError(f"{key}: casing cut length must fit the opening ({net:.2f} mm) and width must be positive")
        bands[key] = {"cutMm": cut, "widthMm": width, "openingMm": round(net, 4)}
    return bands


def triangulated(polygon, boundary, spacing, margin):
    lo, top, hi, bottom = polygon.bounds
    sample = list(boundary)
    for j, y in enumerate(range(int(top) + spacing // 2, int(bottom), spacing)):
        for x in range(int(lo) + spacing // 2 + spacing // 2 * (j % 2), int(hi), spacing):
            point = Point(x, y)
            if polygon.contains(point) and polygon.boundary.distance(point) > margin:
                sample.append((x, y))
    area = polygon
    return [tri for tri in triangulate(MultiPoint(sample)) if tri.area>1e-5 and area.covers(tri)]


def compile_pattern(pattern):
    """Compile an already validated paper pattern into the zip jacket viewer format."""
    bands = adapter_data(pattern)
    points, triangles, borders, stretch, bends = [], [], [], [], []
    rails = {}
    for pid, (role, side, _) in ORDER.items():
        panel = pattern["panels"][pid]
        boundary = panel_path(panel)
        polygon = Polygon(boundary)
        ids = {}
        edge_links = {}
        face_ids = []

        def vertex(point):
            key = tuple(round(v, 5) for v in point)
            if key not in ids:
                ids[key] = len(points)
                points.append([*key, KINDS[role], side])
            return ids[key]

        marks = {edge: [vertex(p) for p in entry["points"]] for edge, entry in panel["edges"].items()}
        rails[pid] = marks
        border = [tuple(sorted((a, b))) for rail in marks.values() for a, b in zip(rail, rail[1:])]
        borders.extend(border)
        mesh = triangulated(polygon, boundary, 8 if role == "collar" else 14, 2.7 if role == "collar" else 3.8)
        if sum(tri.area for tri in mesh) < .998 * polygon.area:
            raise InputError(f"{pid}: triangulation did not cover the whole outline")
        edge_count = Counter()
        for tri in mesh:
            face = [vertex(p) for p in list(tri.exterior.coords)[:3]]
            face_ids.extend(face)
            for i in range(3):
                a, b, c = face[i-1], face[i], face[(i+1) % 3]
                key = tuple(sorted((a, b)))
                edge_count[key] += 1
                if key in edge_links:
                    bends.append([c, edge_links[key], round(dist(points[c][:2], points[edge_links[key]][:2]), 3)])
                else:
                    edge_links[key] = c
                    stretch.append([a, b, round(dist(points[a][:2], points[b][:2]), 3)])
        if set(border) != {edge for edge, count in edge_count.items() if count == 1} or any(n > 2 for n in edge_count.values()):
            raise InputError(f"{pid}: mesh boundary does not match the sewing edges")
        triangles.append({"id": pid, "role": role, "side": side, "name": panel["label"], "tri": face_ids})

    def walk(refs):
        result = []
        for ref in refs:
            rail = rails[ref["panel"]][ref["edge"]]
            if ref.get("reverse"):
                rail = rail[::-1]
            result.extend(rail[int(bool(result)):])
        return result

    seams = [pair for seam in pattern["seams"] for pair in zip(walk(seam["a"]), walk(seam["b"]), strict=True)]
    expected = set(("pocket", "flap", "chest"))
    accessories = []
    for accessory in pattern["accessories"]:
        role = accessory["role"]
        if role not in expected:
            raise InputError(f"unknown or repeated accessory role: {role}")
        expected.remove(role)
        outline = coordinates(accessory["outline"], f"{role}.outline")
        polygon = Polygon(outline)
        front = Polygon(panel_path(pattern["panels"]["front_left"]))
        if not polygon.is_valid or polygon.area < 1 or not front.covers(polygon):
            raise InputError(f"{role}: accessory must be a valid outline inside the front panel")
        if role != "pocket" and ("snap" not in accessory or not polygon.covers(Point(accessory["snap"]))):
            raise InputError(f"{role}: snap must be inside its piece")
        boundary = list(polygon.exterior.coords)[:-1]
        ids = {pt: i for i, pt in enumerate(boundary)}
        tri_ids = []
        for triangle in triangulated(polygon, boundary, 10, 2.5):
            for pt in list(triangle.exterior.coords)[:3]:
                ids.setdefault(pt, len(ids))
                tri_ids.append(ids[pt])
        accessories.append({
            "name": accessory["label"], "role": role, "tri": tri_ids,
            "outline": [ids[pt] for pt in boundary] + [ids[boundary[0]]],
            "points": [[*pt, round(polygon.boundary.distance(Point(pt)), 3)] for pt in ids],
            **({"snap": accessory["snap"]} if "snap" in accessory else {})
        })
    if expected:
        raise InputError("missing accessories: " + ", ".join(sorted(expected)))
    accessories.sort(key=lambda part: ("pocket", "flap", "chest").index(part["role"]))

    facings = {}
    for key in ("front", "back"):
        path = coordinates(pattern["facings"][key], "facings." + key)
        piece = Polygon(path)
        if not piece.is_valid or piece.area < 1:
            raise InputError(f"{key} facing has an invalid outline")
        if key == "front":
            back_height = Polygon(pattern["facings"]["back"]).bounds[3]
            lo, top, hi, bottom = piece.bounds
            piece = piece.intersection(box(lo-1, top-1, hi+1, min(bottom+1, back_height*1.78)))
        if piece.geom_type != "Polygon":
            raise InputError(f"{key} facing must have a single continuous outline")
        facings[key] = list(piece.exterior.coords)
    pairs = lambda key: {side: rails[key + "_" + name] for side, name in ((1, "left"), (-1, "right"))}
    xy = lambda rail: [points[vertex][:2] for vertex in rail]
    sleeve = rails["sleeve_left"]
    front = rails["front_left"]
    return {
        "version": sha256(json.dumps(pattern, ensure_ascii=False).encode()).hexdigest()[:12],
        "accessories": accessories, "facings": facings,
        "bands": bands, "bandCut": {key: item["cutMm"] for key, item in bands.items()},
        "vertices": points, "panels": triangles, "edges": stretch, "bend": bends,
        "seams": seams, "outline": borders,
        "marks": {
            "collarBase": xy(rails["collar_left"]["base"]), "collars": pairs("collar"),
            "fronts": pairs("front"), "back": rails["back"], "sleeves": pairs("sleeve"),
            "frontArm": xy(front["arm"]), "backArm": xy(rails["back"]["armL"]),
            "frontCap": xy(sleeve["frontCap"]), "backCap": xy(sleeve["backCap"])[::-1]
        }
    }
