from collections import Counter
from dataclasses import dataclass
from math import dist, isfinite

from shapely.geometry import LineString, Polygon


class InputError(ValueError):
    """An input cannot be read as the documented pattern format."""


@dataclass
class Rail:
    knots: list
    marks: dict
    length: float
    keys: list


def number(value, field):
    if type(value) not in (int, float) or not isfinite(value):
        raise InputError(f"{field} must be a finite number")
    return float(value)


def coordinates(value, field):
    if not isinstance(value, list) or len(value) < 2:
        raise InputError(f"{field} requires at least two points")
    result = []
    for i, point in enumerate(value):
        if not isinstance(point, list) or len(point) != 2:
            raise InputError(f"{field}[{i}] must contain x and y")
        result.append(tuple(number(v, field) for v in point))
    return result


def required(data, key, kind, field):
    if not isinstance(data, dict) or not isinstance(data.get(key), kind):
        raise InputError(f"{field}.{key} must be a {kind.__name__}")
    return data[key]


def edge_ref(ref, edges, field):
    key = (required(ref, "panel", str, field), required(ref, "edge", str, field))
    if key not in edges:
        raise InputError(f"{field} references missing edge {'.'.join(key)}")
    if type(ref.get("reverse", False)) is not bool:
        raise InputError(f"{field}.reverse must be a boolean")
    return key


def read_edges(pattern, issues):
    panels = required(pattern, "panels", dict, "pattern")
    if not panels:
        raise InputError("pattern.panels is empty")
    edges = {}
    for pid, panel in panels.items():
        outline = []
        paths = required(panel, "edges", dict, pid)
        if len(paths) < 3:
            raise InputError(f"{pid} needs at least three named edges")
        for name, entry in paths.items():
            field = f"{pid}.{name}"
            points = coordinates(required(entry, "points", list, field), field)
            lengths = [0.]
            for a, b in zip(points, points[1:]):
                amount = dist(a, b)
                if amount < 1e-5:
                    issues.append((field, "has a zero-length segment"))
                lengths.append(lengths[-1] + amount)
            if not LineString(points).is_simple:
                issues.append((field, "edge crosses itself"))
            labels = {}
            for notch in required(entry, "notches", list, field):
                tag = required(notch, "id", str, field + ".notches")
                index = notch.get("index")
                if not tag or tag in labels or type(index) is not int or not 0 <= index < len(points):
                    raise InputError(f"{field} has an invalid or duplicate notch: {notch}")
                labels[tag] = index
            edges[pid, name] = (points, lengths, labels)
            if outline and dist(outline[-1], points[0]) > .001:
                issues.append((field, "outline has a gap before this edge"))
            outline.extend(points if not outline else points[1:])
        if dist(outline[-1], outline[0]) > .001:
            issues.append((pid, "outline is not closed"))
        polygon = Polygon(outline)
        if not polygon.is_valid or polygon.area < 1:
            issues.append((pid, "outline self-intersects or has negligible area"))
    return edges


def follow(refs, edges, label, issues):
    if not isinstance(refs, list) or not refs:
        raise InputError(f"{label} must list one or more edge references")
    knots, marks, keys = [], {}, []
    total = 0.
    end_tag = set()
    for ref in refs:
        key = edge_ref(ref, edges, label)
        points, distances, labels = edges[key]
        count = len(points)
        reverse = ref.get("reverse", False)
        indices = list(range(count - 1, -1, -1) if reverse else range(count))
        begin = {tag for tag, index in labels.items() if index == indices[0]}
        if keys and not begin.intersection(end_tag):
            issues.append((label, "compound edge lacks a matching junction notch"))
        skip = bool(keys)
        offset = len(knots) - int(skip)
        for tag, index in labels.items():
            relative = distances[-1] - distances[index] if reverse else distances[index]
            sample = offset + (count - 1 - index if reverse else index)
            position = total + relative, sample
            if tag in marks and marks[tag] != position:
                issues.append((label, f"notch {tag!r} occurs more than once"))
            marks[tag] = position
        knots.extend(points[index] for index in indices[int(skip):])
        total += distances[-1]
        keys.append(key)
        end_tag = {tag for tag, index in labels.items() if index == indices[-1]}
    return Rail(knots, marks, total, keys)


def compare_rails(label, first, second, ease, tolerance, issues):
    if abs(second.length - first.length - ease) > tolerance:
        issues.append((label, f"seam length mismatch: A {first.length:.2f} mm, B {second.length:.2f} mm,"
                              f" planned B−A {ease:.2f} mm, tolerance {tolerance:.2f} mm"))
    if len(first.knots) != len(second.knots):
        issues.append((label, f"stitch sample counts differ: {len(first.knots)} vs {len(second.knots)}"))
    markers_a = sorted(first.marks, key=lambda key: first.marks[key])
    markers_b = sorted(second.marks, key=lambda key: second.marks[key])
    if len(markers_a) < 2 or not markers_a == markers_b:
        issues.append((label, f"notch order mismatch: {markers_a} vs {markers_b}"))
        return
    for rail, markers, side in ((first, markers_a, "A"), (second, markers_b, "B")):
        if rail.marks[markers[0]][1] != 0 or rail.marks[markers[-1]][1] != len(rail.knots)-1:
            issues.append((label, f"{side} needs matching notches at both ends"))
    for tag in markers_a:
        if first.marks[tag][1] != second.marks[tag][1]:
            issues.append((label, f"notch {tag!r} pairs with a different stitch sample"))
    for start, end in zip(markers_a, markers_a[1:]):
        a_mm = first.marks[end][0] - first.marks[start][0]
        b_mm = second.marks[end][0] - second.marks[start][0]
        target = ease * a_mm / first.length if first.length else 0
        if abs(b_mm - a_mm - target) > tolerance:
            issues.append((label, f"notch interval {start} → {end} mismatch: {a_mm:.2f} vs {b_mm:.2f} mm"))


def validate(pattern):
    if pattern.get("units") != "mm":
        raise InputError("pattern.units must be mm")
    allowance = number(pattern.get("seamAllowanceMm"), "seamAllowanceMm")
    if allowance < 0:
        raise InputError("seamAllowanceMm cannot be negative")
    issues = []
    edges = read_edges(pattern, issues)
    known = {panel for panel, _ in edges}
    graph = {panel: set() for panel in known}
    used, identifiers = Counter(), set()
    results = []
    for entry in required(pattern, "seams", list, "pattern"):
        label = required(entry, "id", str, "seam")
        if not label or label in identifiers:
            raise InputError(f"duplicate or empty seam ID: {label}")
        identifiers.add(label)
        first = follow(entry.get("a"), edges, label + ".a", issues)
        second = follow(entry.get("b"), edges, label + ".b", issues)
        tolerance = number(entry.get("toleranceMm"), label + ".toleranceMm")
        ease = number(entry.get("easeMm", 0), label + ".easeMm")
        if tolerance <= 0:
            raise InputError(f"{label}.toleranceMm must be positive")
        compare_rails(label, first, second, ease, tolerance, issues)
        used.update(first.keys + second.keys)
        part_ids = {panel for panel, _ in first.keys + second.keys}
        for panel in part_ids:
            graph[panel].update(part_ids - {panel})
        results.append({
            "id": label, "aLengthMm": round(first.length, 3), "bLengthMm": round(second.length, 3),
            "deltaMm": round(second.length - first.length, 3), "easeMm": ease,
            "toleranceMm": tolerance, "samples": [len(first.knots), len(second.knots)]
        })
    for ref in required(pattern, "openEdges", list, "pattern"):
        key = edge_ref(ref, edges, "openEdges")
        if not required(ref, "purpose", str, "openEdges").strip():
            raise InputError(f"open edge {key} needs a purpose")
        used[key] += 1
    for edge in edges:
        if used[edge] != 1:
            issues.append((".".join(edge), "is unassigned" if used[edge] == 0 else "is assigned more than once"))
    walked, pending = set(), [next(iter(sorted(graph)))]
    while pending:
        key = pending.pop()
        if key not in walked:
            walked.add(key)
            pending.extend(graph[key] - walked)
    if walked != known:
        issues.append(("panels", "disconnected pieces: " + ", ".join(sorted(known - walked))))
    return {
        "ok": not issues, "panels": len(known), "seams": results,
        "issues": [{"location": key, "message": value} for key, value in issues]
    }
