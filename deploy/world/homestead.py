"Shared room policy. One active home per account, independent of display names."
import re

FLAG = 60
GROUND = {1, 2, 4, 5, 16, 30}
TREES = {6, 7, 36, 58}
ORES = {13, 14, 15, 51, 52, 53}
HARVEST = TREES | ORES | {3, 11, 12, 22, 24, 31, 32, 33, 34, 35}
EXCLUDED = {0, 9, FLAG, 7, 36, 58}


def room_rules(rid):
    base = re.sub(r"(-viking)?(-[0-9]+)?$", "", rid)
    return base == "bairns", base == "bairns-free"


def initial_clock(edits, deeds, today):
    # Pre-policy saves used either client day 1..n or Unix game days. Give
    # remaining legacy work a full window once on upgrade. Keep original ids.
    for key, v in list(edits.items()):
        if not isinstance(v, dict):
            v = edits[key] = dict(id=int(v), was=0, cat="build", by="")
        v["day"] = today
    for d in deeds:
        if d.get("paidUntilDay") is not None:
            d["paidUntilDay"] = today + 7
        if d.get("lapsedDay"):
            d["lapsedDay"] = today


def change(edits, key, bid, was, today, pid, name):
    prev = edits.get(key, {})
    if prev.get("id") == FLAG and prev.get("owner") and prev["owner"] != pid:
        return False
    base = prev.get("was", was)
    if bid == base:
        edits.pop(key, None)
    else:
        cat = "build" if bid else "harvest" if base in HARVEST else "dig" if base in GROUND else "build"
        edits[key] = dict(id=bid, was=base, day=today, cat=cat, by=name, owner=pid)
    return True


def survey(edits):
    # Growth is calculated from changed columns only. Never store the radius
    # supplied by a player. Include older named flags until they are lifted.
    flags = {}
    cols = set()
    for key, e in edits.items():
        x, y, z = map(int, key.split(","))
        if e["id"] == FLAG:
            owner = e.get("owner") or ("legacy:" + e.get("by", "") if e.get("by") else key)
            flags[owner] = (x, y, z)
        elif e["id"] not in EXCLUDED:
            cols.add((x, z))
    homes = []
    for x, y, z in flags.values():
        inner = garden = 0
        for a, b in cols:
            d = (a-x)**2 + (b-z)**2
            inner += d <= 100
            garden += d <= 196
            if inner >= 24 and garden >= 64:
                break
        homes.append((x, y, z, 10 if inner < 24 else 14 if garden < 64 else 18))
    return homes


def worksites(edits,today,children):
    limit = 336 if children else 144
    active = set()
    for k,e in edits.items():
        if e["id"] not in EXCLUDED and today-e["day"] < limit:
            x, _, z = map(int,k.split(","))
            active.add((x//6,z//6))
    return active


def keep(e, today, x, y, z, homes, children, free, geo, active=None):
    if e["id"] == FLAG:
        return True
    if free and e["cat"] != "harvest":
        return True
    placed = e["id"] not in (0, 9)
    if placed and today-e["day"] < (336 if children else 144):
        return True
    if active and e["cat"] == "dig" and geo and y >= geo.height(x,z)-3:
        if any((x//6+i,z//6+j) in active for i in (-1,0,1) for j in (-1,0,1)):
            return True
    for a, b, c, r in homes:
        if (x-a)**2 + (z-c)**2 > r*r:
            continue
        if placed:
            return True
        if e["cat"] == "dig" or (e["cat"] == "harvest" and e["was"] not in ORES):
            grade = geo.height(x,z) if geo else b-1
            if y >= grade-3:
                return True
    return False
