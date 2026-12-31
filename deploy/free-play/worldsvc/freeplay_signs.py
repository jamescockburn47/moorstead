"""Words on sign blocks. A sign's words live and die with its block, and undo brings both back.

Rows are [x, y, z, text]; a null text means the sign is blank. Words are typed by players and
shown to others, so they are cleaned here and only ever drawn as plain text by the client.
"""
import re
import unicodedata

from freeplay_rules import SIGN_ID, Refused, coordinate

MAX_SIGNS = 500  # signs with words; blank sign blocks are ordinary blocks and do not count
MAX_TEXT = 120
ROWS_PER_FRAME = 50  # keeps a frame below the client's 100,000 character limit
# Controls, half characters, and marks that reverse the direction of the writing around them.
UNSAFE = re.compile("[\x00-\x09\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069\ud800-\udfff\ufeff]")


def clean(value):
    if not isinstance(value, str) or len(value) > MAX_TEXT * 4:
        raise Refused("sign", f"A sign holds up to {MAX_TEXT} letters.")
    text = UNSAFE.sub("", unicodedata.normalize("NFC", value.replace("\r\n", "\n").replace("\t", " "))).strip()
    text = re.sub(r"\n{2,}", "\n", text)
    if len(text) > MAX_TEXT:
        raise Refused("sign", f"A sign holds up to {MAX_TEXT} letters.")
    return text


def validate(command):
    if not coordinate(command["pos"]):
        raise Refused("coordinate", "That sign is outside the playable world.")
    clean(command["text"])


def all_signs(db):
    return [list(row) for row in db.execute("SELECT x,y,z,text FROM signs ORDER BY x,y,z")]


def get(db, position):
    row = db.execute("SELECT text FROM signs WHERE x=? AND y=? AND z=?", position).fetchone()
    return row[0] if row else None


def put(db, rows):
    for x, y, z, text in rows:
        if text is None:
            db.execute("DELETE FROM signs WHERE x=? AND y=? AND z=?", (x, y, z))
        else:
            db.execute("INSERT OR REPLACE INTO signs VALUES(?,?,?,?)", (x, y, z, text))


def write(db, command):
    """Returns what undo needs, and what changed."""
    position = command["pos"]
    row = db.execute("SELECT id FROM cells WHERE x=? AND y=? AND z=?", position).fetchone()
    if not row or row[0] != SIGN_ID:
        raise Refused("sign", "That sign is no longer there.")
    before, after = get(db, position), clean(command["text"]) or None
    if before == after:
        return [], []
    if before is None and db.execute("SELECT COUNT(*) FROM signs").fetchone()[0] >= MAX_SIGNS:
        raise Refused("sign-limit", f"This world already has {MAX_SIGNS} signs with words. Rub one out first.")
    put(db, [[*position, after]])
    return [[*position, before]], [[*position, after]]


def remove_with_blocks(db, inverse):
    """The words of every sign block that an edit has just replaced."""
    lost = [[x, y, z, get(db, (x, y, z))] for x, y, z, previous in inverse if previous == SIGN_ID]
    lost = [row for row in lost if row[3] is not None]
    put(db, [[*row[:3], None] for row in lost])
    return lost


def undo(db, rows, cells):
    """Put words back, and drop any whose block the undo took away."""
    put(db, rows)
    written = {tuple(row[:3]) for row in all_signs(db)}
    gone = [[x, y, z, None] for x, y, z, block in cells if block != SIGN_ID and (x, y, z) in written]
    put(db, gone)
    changes = {tuple(row[:3]): row for row in [*rows, *gone]}
    return list(changes.values())


def prune(db):
    """An older server knows nothing of words, so it can leave some behind without a block."""
    db.execute("DELETE FROM signs WHERE NOT EXISTS (SELECT 1 FROM cells WHERE cells.x=signs.x "
               "AND cells.y=signs.y AND cells.z=signs.z AND cells.id=?)", (SIGN_ID,))
