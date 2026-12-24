"""Tells what a drawn home looks like: rooms, openings, stairs and lamps.

Homes are drawn by the card (src/plan). An assistant needs the same home in
words and metres. This is the format of src/plan/brief.ts: whatever is read
here can be changed and sent back to the card.

The rooms are not stored as shapes: a plan is a network of walls, and a room
is the closed space around its seed. `_faces` finds those spaces the way
src/plan/graph.ts does; checks/fixtures/home.json keeps both in step.
"""
from __future__ import annotations

import math
from typing import Any

Point = tuple[float, float]
Face = tuple[list[str], list[Point], float]

OUTSIDE = "outside"


def _area(poly: list[Point]) -> float:
    total = 0.0
    for i, (x, y) in enumerate(poly):
        px, py = poly[i - 1]
        total += px * y - x * py
    return total / 2


def _inside(p: Point, poly: list[Point]) -> bool:
    inside = False
    for i, (ax, ay) in enumerate(poly):
        bx, by = poly[i - 1]
        if (ay > p[1]) != (by > p[1]) and p[0] < (bx - ax) * (p[1] - ay) / (by - ay) + ax:
            inside = not inside
    return inside


def _cm(value: float) -> float:
    return math.floor(value * 100 + 0.5) / 100


def _faces(doc: dict[str, Any]) -> list[Face]:
    """The closed spaces of the walls: walk along each side, always turning the same way."""
    pos = {n["id"]: (float(n["x"]), float(n["y"])) for n in doc.get("nodes", [])}
    walls = [w for w in doc.get("walls", []) if w["a"] in pos and w["b"] in pos]
    around: dict[str, list[str]] = {}
    for w in walls:
        around.setdefault(w["a"], []).append(w["b"])
        around.setdefault(w["b"], []).append(w["a"])
    for start, ends in around.items():
        sx, sy = pos[start]
        ends.sort(key=lambda e: math.atan2(pos[e][1] - sy, pos[e][0] - sx))

    used: set[tuple[str, str]] = set()
    out: list[Face] = []
    for w in walls:
        for u, v in ((w["a"], w["b"]), (w["b"], w["a"])):
            cycle: list[str] = []
            while (u, v) not in used:
                used.add((u, v))
                cycle.append(u)
                ends = around[v]
                u, v = v, ends[ends.index(u) - 1]
            if len(cycle) < 3:
                continue
            poly = [pos[n] for n in cycle]
            area = _area(poly)
            if area > 1e-4:
                out.append((cycle, poly, area))
    return out


def _smallest(p: Point, faces: list[Face]) -> Face | None:
    hits = [f for f in faces if _inside(p, f[1])]
    return min(hits, key=lambda f: f[2]) if hits else None


def _seed(room: dict[str, Any]) -> Point:
    return float(room["seed"]["x"]), float(room["seed"]["y"])


def _room_at(p: Point, doc: dict[str, Any], faces: list[Face]) -> str | None:
    """The name of the room around this point."""
    face = _smallest(p, faces)
    if face is None:
        return None
    for room in doc.get("rooms", []):
        if _smallest(_seed(room), faces) is face:
            return room.get("name") or ""
    return None


def _useful(poly: list[Point]) -> list[Point]:
    """The corners of a room, without those where only a neighbour's wall ends."""
    out = []
    for i, p in enumerate(poly):
        a, b = poly[i - 1], poly[(i + 1) % len(poly)]
        if abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-3:
            out.append(p)
    return out


def _shape(poly: list[Point]) -> dict[str, Any]:
    pts = _useful(poly)
    x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
    y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
    square = len(pts) == 4 and all(
        min(abs(x - x0), abs(x - x1)) < 1e-3 and min(abs(y - y0), abs(y - y1)) < 1e-3 for x, y in pts
    )
    if square:
        return {"box": [_cm(x0), _cm(y0), _cm(x1), _cm(y1)]}
    return {"points": [[_cm(x), _cm(y)] for x, y in pts]}


def _openings(doc: dict[str, Any], faces: list[Face]) -> list[dict[str, Any]]:
    pos = {n["id"]: (float(n["x"]), float(n["y"])) for n in doc.get("nodes", [])}
    walls = {w["id"]: w for w in doc.get("walls", []) if w["a"] in pos and w["b"] in pos}

    def between(w: dict[str, Any]) -> tuple[str | None, str | None]:
        (ax, ay), (bx, by) = pos[w["a"]], pos[w["b"]]
        length = math.hypot(bx - ax, by - ay) or 1.0
        nx, ny = -(by - ay) / length * 0.06, (bx - ax) / length * 0.06
        mx, my = (ax + bx) / 2, (ay + by) / 2
        return _room_at((mx + nx, my + ny), doc, faces), _room_at((mx - nx, my - ny), doc, faces)

    def named(sides: tuple[str | None, str | None]) -> list[str]:
        return [OUTSIDE if s is None else s for s in sides]

    out = []
    for o in doc.get("openings", []):
        w = walls.get(o["wall"])
        if w is None:
            continue
        (ax, ay), (bx, by) = pos[w["a"]], pos[w["b"]]
        length = math.hypot(bx - ax, by - ay) or 1.0
        t = float(o["offset"]) / length
        out.append({
            "type": o["kind"],
            "at": [_cm(ax + (bx - ax) * t), _cm(ay + (by - ay) * t)],
            "width_m": _cm(float(o["width"])),
            "between": named(between(w)),
        })
    seen: set[tuple[str, ...]] = set()
    for w in walls.values():
        height = w.get("height")
        if (doc.get("wallHeight", 2.5) if height is None else height) >= 0.01:
            continue
        sides = between(w)
        key = tuple(sorted(s or "" for s in sides))
        if None in sides or sides[0] == sides[1] or key in seen:
            continue
        seen.add(key)
        out.append({"type": "open", "between": named(sides)})
    return out


def has_walls(plan: Any) -> bool:
    """Is there anything drawn, on any level?"""
    if not isinstance(plan, dict):
        return False
    return bool(plan.get("walls")) or any(f.get("doc", {}).get("walls") for f in plan.get("floors") or [])


def levels(plan: dict[str, Any]) -> list[tuple[str, float, dict[str, Any]]]:
    """Every level from the lowest to the highest: name, height above the street, drawing."""
    out = [(plan.get("groundName") or "Ground floor", 0.0, plan)]
    out += [(f.get("name") or "", float(f.get("elevation") or 0), f.get("doc") or {}) for f in plan.get("floors") or []]
    return sorted(out, key=lambda v: v[1])


def describe(plan: dict[str, Any]) -> dict[str, Any]:
    """The whole home, in the format the card reads back."""
    views = levels(plan)
    below = sum(1 for _name, elevation, _doc in views if elevation < 0)
    floors = []
    for i, (name, _elevation, doc) in enumerate(views):
        faces = _faces(doc)
        rooms = []
        for room in doc.get("rooms", []):
            face = _smallest(_seed(room), faces)
            if face is not None:
                rooms.append({"name": room.get("name") or "", **_shape(face[1])})
        floor: dict[str, Any] = {"name": name, "level": i - below, "rooms": rooms, "openings": _openings(doc, faces)}
        stairs = [
            {
                "at": [_cm(s["x"]), _cm(s["y"])],
                "rotation": s.get("rotation", 0),
                **({"shape": s["shape"]} if s.get("shape") else {}),
            }
            for s in doc.get("stairs") or []
        ]
        if stairs:
            floor["stairs"] = stairs
        lights = [
            {
                "room": _room_at((float(it["x"]), float(it["y"])), doc, faces),
                "entity": it["entity"],
                "item": it.get("model"),
                "at": [_cm(it["x"]), _cm(it["y"])],
            }
            for it in doc.get("items") or []
            if it.get("entity")
        ]
        if lights:
            floor["lights"] = lights
        floors.append(floor)
    return {"units": "m", "floors": floors}


def room_sizes(plan: dict[str, Any]) -> list[dict[str, Any]]:
    """The surface of each room, in square metres."""
    out = []
    for name, _elevation, doc in levels(plan):
        faces = _faces(doc)
        for room in doc.get("rooms", []):
            face = _smallest(_seed(room), faces)
            if face is not None:
                out.append({"floor": name, "room": room.get("name") or "", "m2": math.floor(face[2] * 10 + 0.5) / 10})
    return out
