"""Logical place/rail graph for the roster sim — loaded from the SAME moors-data.json
the client uses, so place/line/station names match the client's moorsgeo exactly."""
import json, os

with open(os.path.join(os.path.dirname(__file__), "moors-data.json"), encoding="utf-8") as _f:
    _DATA = json.load(_f)

TOWNS = [t["name"] for t in _DATA["towns"]]
STATIONS = [s["name"] for s in _DATA["stations"]]
# line name -> ordered list of station names actually present as stations
LINES = {
    l["name"]: [n for n in l.get("stations", []) if n in set(STATIONS)]
    for l in _DATA.get("lines", [])
}
LINES = {name: stops for name, stops in LINES.items() if len(stops) >= 2}

WALK_SECONDS = 200   # nominal walk between adjacent towns (B.1 flat; refine later)
RAIL_SECONDS = 60    # nominal ride PER LEG (per intermediate station) on a line

def line_between(a, b):
    """A line that carries both stations (in order), else None."""
    if a == b:
        return None
    for name, stops in LINES.items():
        if a in stops and b in stops:
            return name
    return None

def leg_count(line, a, b):
    stops = LINES.get(line, [])
    if a not in stops or b not in stops:
        return 1                       # safe default — never raises on a bad name
    return abs(stops.index(a) - stops.index(b))
