"""Atomic Free Play overrides, bounded inverse history and reset recovery."""
import hashlib
import json
import sqlite3
import zlib
from contextlib import contextmanager
from pathlib import Path

from freeplay_builds import build_cells
import freeplay_chunks as chunks
import freeplay_npcs as npcs
import freeplay_signs as signs
import freeplay_vehicles as vehicles
from freeplay_rules import (MAX_CELLS, MAX_CHUNKS, MAX_HISTORY, MAX_INVERSE_CELLS, MAX_RECEIPTS,
                            ROOM, SEED, Refused, blast_cells, packed, validate_command, weapon_cells)


class Store:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            if db.execute("PRAGMA user_version").fetchone()[0] not in {0, 1, 2, 3, 4, 5}:
                raise ValueError("Free Play database uses a newer unsupported schema")
            db.executescript("""
              PRAGMA journal_mode=WAL;
              CREATE TABLE IF NOT EXISTS meta (
                singleton INTEGER PRIMARY KEY CHECK(singleton=1),
                room TEXT NOT NULL, seed TEXT NOT NULL,
                epoch INTEGER NOT NULL, revision INTEGER NOT NULL,
                has_checkpoint INTEGER NOT NULL DEFAULT 0);
              CREATE TABLE IF NOT EXISTS cells (
                x INTEGER, y INTEGER, z INTEGER, id INTEGER NOT NULL,
                PRIMARY KEY(x,y,z)) WITHOUT ROWID;
              CREATE TABLE IF NOT EXISTS checkpoint (
                x INTEGER, y INTEGER, z INTEGER, id INTEGER NOT NULL,
                PRIMARY KEY(x,y,z)) WITHOUT ROWID;
              CREATE TABLE IF NOT EXISTS chunk_counts (
                x INTEGER, z INTEGER, count INTEGER NOT NULL, PRIMARY KEY(x,z)) WITHOUT ROWID;
              CREATE TABLE IF NOT EXISTS vehicles (id TEXT PRIMARY KEY, body TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS checkpoint_vehicles (id TEXT PRIMARY KEY, body TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS npcs (id TEXT PRIMARY KEY, body TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS checkpoint_npcs (id TEXT PRIMARY KEY, body TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS signs (
                x INTEGER, y INTEGER, z INTEGER, text TEXT NOT NULL,
                PRIMARY KEY(x,y,z)) WITHOUT ROWID;
              CREATE TABLE IF NOT EXISTS checkpoint_signs (
                x INTEGER, y INTEGER, z INTEGER, text TEXT NOT NULL,
                PRIMARY KEY(x,y,z)) WITHOUT ROWID;
              CREATE TABLE IF NOT EXISTS history (
                revision INTEGER PRIMARY KEY, actor TEXT NOT NULL,
                kind TEXT NOT NULL, bomb TEXT, count INTEGER NOT NULL,
                inverse BLOB NOT NULL);
              CREATE TABLE IF NOT EXISTS receipts (
                serial INTEGER PRIMARY KEY AUTOINCREMENT,
                actor TEXT NOT NULL, request_id TEXT NOT NULL,
                digest TEXT NOT NULL, epoch INTEGER NOT NULL,
                revision INTEGER NOT NULL, UNIQUE(actor,request_id));
            """)
            db.execute("INSERT OR IGNORE INTO meta VALUES (1,?,?,1,0,0)", (ROOM, SEED))
            meta = db.execute("SELECT room,seed FROM meta").fetchone()
            if tuple(meta) != (ROOM, str(SEED)):
                raise ValueError("Free Play database belongs to another room or seed")
            chunks.rebuild(db)
            signs.prune(db)
            # Content 5 adds persistent player-spawned town NPCs; older adapters must refuse it.
            db.execute("PRAGMA user_version=5")

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA synchronous=FULL")
        db.execute("PRAGMA busy_timeout=10000")
        try:
            with db:
                yield db
        finally:
            db.close()

    def state(self, db=None):
        if db is None:
            with self.connect() as connection:
                return self.state(connection)
        meta = db.execute("SELECT epoch,revision,has_checkpoint FROM meta").fetchone()
        history = [dict(row) for row in db.execute(
            "SELECT revision,actor,kind,bomb FROM history ORDER BY revision DESC")]
        return {"epoch": meta["epoch"], "revision": meta["revision"],
                "checkpoint": bool(meta["has_checkpoint"]), "history": history,
                "count": chunks.count(db),
                "vehicleCount": db.execute("SELECT COUNT(*) FROM vehicles").fetchone()[0],
                "npcCount": db.execute("SELECT COUNT(*) FROM npcs").fetchone()[0]}

    def vehicles(self):
        with self.connect() as db:
            return vehicles.all_vehicles(db)

    def npcs(self):
        with self.connect() as db:
            return npcs.all_npcs(db)

    def signs(self):
        with self.connect() as db:
            return signs.all_signs(db)

    def vehicle(self, vehicle_id):
        with self.connect() as db:
            return vehicles.get(db, vehicle_id)

    def move_vehicle(self, vehicle_id, pose):
        with self.connect() as db:
            vehicle = vehicles.get(db, vehicle_id)
            vehicle["pose"] = pose
            vehicles.save(db, vehicle)
            return vehicle

    def snapshot(self, batch=512):
        with self.connect() as db:
            cursor = db.execute("SELECT x,y,z,id FROM cells ORDER BY x,y,z")
            while rows := cursor.fetchmany(batch):
                yield [list(row) for row in rows]

    def apply(self, actor, value, display=None):
        command = validate_command(value)
        digest = hashlib.sha256(packed(command).encode()).hexdigest()
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            state = self.state(db)
            receipt = db.execute("SELECT * FROM receipts WHERE actor=? AND request_id=?",
                                 (actor, command["requestId"])).fetchone()
            if receipt:
                if receipt["digest"] != digest:
                    raise Refused("request-reuse", "That request identifier has already been used.")
                return {"type": "ack", "duplicate": True, "requestId": command["requestId"],
                        "epoch": state["epoch"], "revision": state["revision"],
                        "appliedEpoch": receipt["epoch"], "appliedRevision": receipt["revision"]}
            if command["epoch"] != state["epoch"] or command["baseRevision"] != state["revision"]:
                raise Refused("stale", "The world changed. Reconnect before trying again.")
            revision, epoch = state["revision"] + 1, state["epoch"]
            kind = command["type"]
            vehicle_changes = {}
            npc_changes = {}
            sign_changes = []
            replace = kind in {"reset", "restore"}
            if replace:
                self.replace(db, kind, state)
                epoch += 1
                changes = None  # Stream the replacement from disk, never load all cells.
            elif kind == "undo":
                changes, vehicle_changes, npc_changes, sign_changes = self.undo(db)
            else:
                vehicle_inverse = {}
                npc_inverse = {}
                sign_inverse = []
                if kind == "edit":
                    edits = command["edits"]
                elif kind == "vehicle-convert":
                    edits, vehicle_inverse, vehicle_changes = vehicles.convert(db, command)
                elif kind == "vehicle-edit":
                    edits, vehicle_inverse, vehicle_changes = vehicles.materialise(db, command["vehicleId"])
                elif kind == "sign":
                    edits = []
                    sign_inverse, sign_changes = signs.write(db, command)
                elif kind == "npc-spawn":
                    edits = []
                    npc_inverse, npc_changes = npcs.spawn(db, command)
                elif kind == "npc-remove":
                    edits = []
                    npc_inverse, npc_changes = npcs.remove(db, command["npcId"])
                elif kind == "npc-job":
                    edits = []
                    npc_inverse, npc_changes = npcs.employ(db, command)
                elif kind == "build":
                    edits = build_cells(command)
                elif kind == "weapon":
                    edits = weapon_cells(command["weapon"], command["center"])
                else:
                    edits = blast_cells(command["bomb"], command["center"])
                changes, inverse = self.edit(db, edits, state["count"])
                lost = signs.remove_with_blocks(db, inverse)
                sign_inverse += lost
                sign_changes += [[*row[:3], None] for row in lost]
                if kind == "vehicle-edit":
                    words = vehicle_inverse[command["vehicleId"]].get("signs", [])
                    sign_changes += [[*edits[index][:3], text] for index, text in words]
                    signs.put(db, sign_changes)
                if inverse or vehicle_inverse or npc_inverse or sign_inverse:
                    if vehicle_inverse or npc_inverse or sign_inverse:
                        payload = {"cells": inverse, "vehicles": vehicle_inverse, "npcs": npc_inverse,
                                   "signs": sign_inverse}
                    else:
                        payload = inverse
                    cost = (len(inverse)
                            + sum(len(body["cells"]) for body in vehicle_inverse.values() if body)
                            + len(npc_inverse) + len(sign_inverse))
                    db.execute("INSERT INTO history VALUES (?,?,?,?,?,?)", (
                        revision, display or actor, kind, command.get("bomb"), cost,
                        zlib.compress(packed(payload).encode(), 1)))
                    self.trim_history(db)
            db.execute("UPDATE meta SET epoch=?,revision=?", (epoch, revision))
            db.execute("INSERT INTO receipts(actor,request_id,digest,epoch,revision) VALUES(?,?,?,?,?)",
                       (actor, command["requestId"], digest, epoch, revision))
            db.execute("DELETE FROM receipts WHERE serial NOT IN "
                       "(SELECT serial FROM receipts ORDER BY serial DESC LIMIT ?)", (MAX_RECEIPTS,))
            result = {"type": "operation", "kind": kind, "actor": display or actor,
                      "requestId": command["requestId"], "replace": replace,
                      "changes": changes, "vehicleChanges": vehicle_changes,
                      "npcChanges": npc_changes, "signChanges": sign_changes, **self.state(db)}
            if kind == "blast":
                result.update(bomb=command["bomb"], center=command["center"])
            elif kind == "weapon":
                result.update(weapon=command["weapon"], center=command["center"])
                if "origin" in command:
                    result["origin"] = command["origin"]
            elif kind == "build":
                result.update({key: command[key] for key in ("shape", "origin", "rotation", "block", "size")
                               if key in command})
            return result

    @staticmethod
    def edit(db, edits, count):
        changes, inverse = [], []
        occupied_chunks = {tuple(row) for row in db.execute("SELECT x,z FROM chunk_counts")}
        added = {}
        for x, y, z, block in edits:
            row = db.execute("SELECT id FROM cells WHERE x=? AND y=? AND z=?", (x, y, z)).fetchone()
            previous = row[0] if row else None
            if previous == block:
                continue
            if previous is None:
                count += 1
                if count > MAX_CELLS:
                    raise Refused("world-limit", "This world is full. Undo or reset to keep building.")
                key = (x >> 4, z >> 4)
                occupied_chunks.add(key)
                added[key] = added.get(key, 0) + 1
                if len(occupied_chunks) > MAX_CHUNKS:
                    raise Refused("world-limit", "This world covers its limit. Undo or reset to explore farther.")
            inverse.append([x, y, z, previous])
            changes.append([x, y, z, block])
        db.executemany("INSERT OR REPLACE INTO cells VALUES(?,?,?,?)", changes)
        chunks.adjust(db, added)
        return changes, inverse

    @staticmethod
    def trim_history(db):
        total = 0
        for index, row in enumerate(db.execute("SELECT revision,count FROM history ORDER BY revision DESC")):
            total += row["count"]
            if index >= MAX_HISTORY or total > MAX_INVERSE_CELLS:
                db.execute("DELETE FROM history WHERE revision<=?", (row["revision"],))
                break

    @staticmethod
    def undo(db):
        row = db.execute("SELECT revision,inverse FROM history ORDER BY revision DESC LIMIT 1").fetchone()
        if not row:
            raise Refused("empty-history", "There is no earlier shared action to undo.")
        payload = json.loads(zlib.decompress(row["inverse"]))
        changes = payload if isinstance(payload, list) else payload.get("cells", [])
        vehicle_changes = {} if isinstance(payload, list) else payload.get("vehicles", {})
        npc_changes = {} if isinstance(payload, list) else payload.get("npcs", {})
        sign_rows = [] if isinstance(payload, list) else payload.get("signs", [])
        chunks.restore_cells(db, changes)
        sign_changes = signs.undo(db, sign_rows, changes)
        vehicles.restore(db, vehicle_changes)
        npcs.restore(db, npc_changes)
        db.execute("DELETE FROM history WHERE revision=?", (row["revision"],))
        return changes, vehicle_changes, npc_changes, sign_changes

    @staticmethod
    def replace(db, kind, state):
        if kind == "restore":
            if not state["checkpoint"]:
                raise Refused("no-checkpoint", "There is no pre-reset world to restore.")
            db.execute("CREATE TEMP TABLE swap AS SELECT * FROM cells")
            db.execute("DELETE FROM cells")
            db.execute("INSERT INTO cells SELECT * FROM checkpoint")
            db.execute("DELETE FROM checkpoint")
            db.execute("INSERT INTO checkpoint SELECT * FROM swap")
            db.execute("CREATE TEMP TABLE swap_vehicles AS SELECT * FROM vehicles")
            db.execute("DELETE FROM vehicles")
            db.execute("INSERT INTO vehicles SELECT * FROM checkpoint_vehicles")
            db.execute("DELETE FROM checkpoint_vehicles")
            db.execute("INSERT INTO checkpoint_vehicles SELECT * FROM swap_vehicles")
            db.execute("CREATE TEMP TABLE swap_npcs AS SELECT * FROM npcs")
            db.execute("DELETE FROM npcs")
            db.execute("INSERT INTO npcs SELECT * FROM checkpoint_npcs")
            db.execute("DELETE FROM checkpoint_npcs")
            db.execute("INSERT INTO checkpoint_npcs SELECT * FROM swap_npcs")
            db.execute("CREATE TEMP TABLE swap_signs AS SELECT * FROM signs")
            db.execute("DELETE FROM signs")
            db.execute("INSERT INTO signs SELECT * FROM checkpoint_signs")
            db.execute("DELETE FROM checkpoint_signs")
            db.execute("INSERT INTO checkpoint_signs SELECT * FROM swap_signs")
        else:
            # A second reset of pristine terrain must not erase the useful checkpoint.
            if state["count"] or state["vehicleCount"] or state["npcCount"]:
                db.execute("DELETE FROM checkpoint")
                db.execute("INSERT INTO checkpoint SELECT * FROM cells")
                db.execute("DELETE FROM checkpoint_vehicles")
                db.execute("INSERT INTO checkpoint_vehicles SELECT * FROM vehicles")
                db.execute("DELETE FROM checkpoint_npcs")
                db.execute("INSERT INTO checkpoint_npcs SELECT * FROM npcs")
                db.execute("DELETE FROM checkpoint_signs")
                db.execute("INSERT INTO checkpoint_signs SELECT * FROM signs")
                db.execute("UPDATE meta SET has_checkpoint=1")
            db.execute("DELETE FROM cells")
            db.execute("DELETE FROM vehicles")
            db.execute("DELETE FROM npcs")
            db.execute("DELETE FROM signs")
        db.execute("DELETE FROM history")
        chunks.rebuild(db)
