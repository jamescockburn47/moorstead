"""Bounded, deterministic private-edition brushes and sci-fi prefabs."""
from freeplay_rules import Refused, block_id, coordinate, integer

MAX_BUILD = 1024
BRUSHES = {"line", "wall", "floor", "box", "cylinder", "dome", "pyramid", "stairs", "arch"}
PREFABS = {
    "longhouse": (7, 6, 11), "castle": (7, 9, 7), "volcano": (9, 7, 9),
    "trampoline": (7, 4, 7), "runering": (7, 4, 7),
    "base": (5, 5, 5), "tower": (5, 9, 5), "bridge": (3, 3, 13),
    "trench": (5, 5, 9), "bunker": (7, 5, 7),
    "barricade": (7, 3, 2), "watchpost": (5, 7, 5),
}
STAIRS = [(2, 1), (3, 1), (3, 2), (3, 3), (2, 3), (1, 3), (1, 2), (1, 1)]


def validate_build(command):
    shape = command.get("shape")
    if not isinstance(shape, str) or shape not in BRUSHES | PREFABS.keys():
        raise Refused("build", "Unknown building shape.")
    if not coordinate(command.get("origin")) or not integer(command.get("rotation"), 0, 3):
        raise Refused("coordinate", "Invalid building origin or rotation.")
    if not block_id(command.get("block"), air=False):
        raise Refused("block", "Choose a building material.")
    if shape in BRUSHES:
        if not integer(command.get("size"), 3, 7) or command["size"] not in {3, 5, 7}:
            raise Refused("build", "Brush size must be 3, 5 or 7.")
    elif "size" in command:
        raise Refused("build", "Prefabs have a fixed size.")


def brush_block(shape, x, y, z, w, h, length, block):
    if shape == "box":
        inside = 0 < x < w - 1 and 0 < y < h - 1 and 0 < z < length - 1
        return 0 if inside else block
    if shape == "cylinder":
        c = (w - 1) / 2
        return block if (x - c) ** 2 + (z - c) ** 2 <= (c + 0.35) ** 2 else 0
    if shape == "dome":
        c = (w - 1) / 2
        r2 = (c + 0.35) ** 2
        ri = max(0, c - 0.85)
        xz2 = (x - c) ** 2 + (z - c) ** 2
        if y == 0:
            return block if xz2 <= r2 else 0
        if z == 0 and x == c and y in {1, 2}:
            return 0
        d2 = xz2 + y * y
        return block if ri * ri < d2 <= r2 else 0
    if shape == "pyramid":
        return block if y <= x <= w - 1 - y and y <= z <= length - 1 - y else 0
    if shape == "stairs":
        return block if y <= z else 0
    if shape == "arch":
        if x in {0, w - 1} or y == h - 1 or (y == h - 2 and x in {1, w - 2}):
            return block
        return 0
    return block


def prefab_block(shape, x, y, z):
    if shape == "longhouse":
        if y == 0:
            return (225 if z == 5 else 223) if x == 3 and 3 <= z <= 7 else 219
        if y <= 2:
            if x == 3 and z == 0:
                return 0
            if z == 0 and x in {2, 4}:
                return 218
            if y == 2 and x in {0, 6} and 1 <= z <= 9:
                return 220
            return 219 if x in {0, 6} or z in {0, 10} else 0
        if y == 3:
            if x in {0, 6}:
                return 221
            return 219 if z in {0, 10} and 1 <= x <= 5 else 0
        if y == 4:
            if x in {1, 5}:
                return 221
            return 219 if z in {0, 10} and 2 <= x <= 4 else 0
        if x == 3:
            return 0 if z == 5 else 219
        return 221 if x in {2, 4} else 0
    if shape == "castle":
        wall = x in {0, 6} or z in {0, 6}
        corner = x in {0, 6} and z in {0, 6}
        if y == 0:
            return 222 if (x, z) == (3, 3) else 19
        if y == 8:
            return 19 if wall and (corner or (x + z) % 2 == 0) else 0
        if y == 7:
            return 19 if wall else (225 if (x, z) == (3, 3) else 19)
        if x == 3 and z == 0 and y <= 2:
            return 0
        if y == 4 and ((x in {0, 6} and z == 3) or (z == 6 and x == 3)):
            return 0
        if y == 1 and corner:
            return 218
        return 19 if wall else (222 if y == 1 and (x, z) == (3, 5) else 0)
    if shape == "volcano":
        d2 = (x - 4) ** 2 + (z - 4) ** 2
        outer = 4.35 - y * 0.42
        inner = 1.15 + y * 0.14
        if y == 0:
            return (223 if d2 <= 2.5 else 224) if d2 <= outer * outer else 0
        if d2 <= inner * inner:
            return 210 if y <= 5 else 0
        if d2 <= outer * outer:
            return 223 if y >= 4 and (x + z + y) % 3 == 0 else 224
        return 0
    if shape == "trampoline":
        corner = x in {0, 6} and z in {0, 6}
        edge = x in {0, 6} or z in {0, 6}
        if y == 0:
            return 214 if corner else (200 if edge else 211)
        if y == 1:
            if corner:
                return 201
            return 217 if (x == 3 and z in {0, 6}) or (z == 3 and x in {0, 6}) else 0
        if y == 2:
            return 202 if corner else 0
        return 225 if corner else 0
    if shape == "runering":
        cardinal = (x == 3 and z in {0, 6}) or (z == 3 and x in {0, 6})
        pillar = cardinal or (x in {1, 5} and z in {1, 5})
        if y == 0:
            if (x, z) == (3, 3):
                return 222
            return 5 if pillar or (x - 3) ** 2 + (z - 3) ** 2 <= 9 else 0
        if y == 1:
            return 225 if (x, z) == (3, 3) else (218 if pillar else 0)
        if y == 2:
            return 218 if pillar else 0
        return 225 if cardinal else 0
    if shape == "trench":
        if y == 0:
            return 208
        if x in {0, 4}:
            return 207
        return 207 if z >= 6 and y <= z - 5 else 0
    if shape == "bunker":
        if y in {0, 4}:
            return 201 if y == 4 and (x, z) == (3, 3) else 208
        if x == 3 and z == 0 and y <= 2:
            return 0
        wall = x in {0, 6} or z in {0, 6}
        port = (x in {0, 6} and z in {2, 4}
                or z == 6 and x in {2, 4} or z == 0 and x in {1, 5})
        return 208 if wall and not (y == 2 and port) else 0
    if shape == "barricade":
        return 207 if y == 0 or z == 0 and (y == 1 or x % 3 == 0) else 0
    if shape == "watchpost":
        if y == 0:
            return 208
        if y <= 4 and (x, z) == STAIRS[y - 1]:
            return 208
        if y == 4:
            return 0 if x == 3 and z in {1, 2} else 208
        if y == 5:
            return 207 if x in {0, 4} or z in {0, 4} else 0
        return 208 if y < 4 and x in {0, 4} and z in {0, 4} else 0
    if shape == "bridge":
        if y == 0:
            return 205 if z in {0, 6, 12} else 200
        if y == 1 and x in {0, 2}:
            return 201 if z % 3 == 0 else 200
        if y == 2 and x in {0, 2} and z % 3 == 0:
            return 202 if z in {0, 12} else 203
        return 0
    edge = x in {0, 4} or z in {0, 4}
    flat_wall = edge and not (x in {0, 4} and z in {0, 4})
    roof = 4 if shape == "base" else 8
    if y == 0:
        return 205
    if y == roof:
        block = 201 if edge else 202 if (x, z) == (2, 2) else 204
        if shape == "tower" and (x, z) in {(1, 3), (1, 2)}:
            block = 0
    else:
        block = 200 if edge else 0
        if shape == "tower" and y == 4:
            block = 201 if edge else 0 if (x, z) in {(3, 1), (3, 2)} else 204
        if flat_wall and y in ({2} if shape == "base" else {2, 3, 6, 7}):
            block = 203
        if (x, z) == (2, 0):
            if y in {1, 2}:
                block = 0
            elif shape == "base" and y == 3:
                block = 201
    if shape == "tower" and (x, z) == STAIRS[y - 1]:
        block = 205
    return block


def build_cells(command):
    """Validate every resulting coordinate before returning a single atomic action."""
    validate_build(command)
    shape, origin = command["shape"], command["origin"]
    if shape in BRUSHES:
        size = command["size"]
        width, height, length = {
            "line": (size, 1, 1), "wall": (size, size, 1),
            "floor": (size, 1, size), "box": (size, size, size),
            "cylinder": (size, size, size), "dome": (size, (size + 1) // 2 + 1, size),
            "pyramid": (size, (size + 1) // 2, size), "stairs": (size, size, size),
            "arch": (size, size, 1),
        }[shape]
    else:
        width, height, length = PREFABS[shape]
    if width * height * length > MAX_BUILD:
        raise Refused("build", "That shape exceeds the building limit.")
    rows = []
    for y in range(height):
        for z in range(length):
            for x in range(width):
                if shape in PREFABS:
                    block = prefab_block(shape, x, y, z)
                else:
                    block = brush_block(shape, x, y, z, width, height, length, command["block"])
                rx, rz = ((x, z), (-z, x), (-x, -z), (z, -x))[command["rotation"]]
                position = [origin[0] + rx, origin[1] + y - (4 if shape == "trench" else 0), origin[2] + rz]
                if not coordinate(position):
                    raise Refused("coordinate", "The whole building must fit inside the playable world.")
                rows.append([*position, block])
    return rows
