"""Night monsters. Each browser runs the ones near its own player; the relay only passes them on.

Nothing here is saved or changes the world. An older open tab closes its connection on a
message type it does not know, so monsters go only to peers that have sent some themselves.
"""
import math
import time

from freeplay_rules import LIMIT, Refused

KINDS, MOODS, MAX_ROWS = 6, 6, 8  # must match src/freeplay/monster-kinds.js
GAP = 0.12


def bounded(value, low, high):
    return type(value) in {int, float} and math.isfinite(value) and low <= value <= high


def whole(value, high):
    return type(value) is int and 0 <= value <= high


def valid_row(row):
    if not isinstance(row, list) or len(row) != 7:
        return False
    number, kind, x, y, z, yaw, mood = row
    return (whole(number, 1_000_000) and whole(kind, KINDS - 1) and whole(mood, MOODS - 1)
            and bounded(x, -LIMIT, LIMIT) and bounded(y, 0, 192) and bounded(z, -LIMIT, LIMIT)
            and bounded(yaw, -math.pi * 2, math.pi * 2))


def validate(value):
    if set(value) != {"type", "epoch", "safe", "rows"} or type(value["epoch"]) is not int:
        raise Refused("shape", "Unexpected or missing monster fields.")
    rows = value["rows"]
    if (type(value["safe"]) is not bool or not isinstance(rows, list) or len(rows) > MAX_ROWS
            or not all(valid_row(row) for row in rows)):
        raise Refused("shape", "Invalid monsters.")


async def relay(hub, peer, value, now=time.monotonic):
    validate(value)
    peer.monsters = True
    if value["epoch"] != hub.epoch or now() - peer.last_monsters < GAP:
        return
    peer.last_monsters = now()
    await hub.notice({**value, "pid": peer.pid}, skip=peer, only=lambda other: other.monsters)
