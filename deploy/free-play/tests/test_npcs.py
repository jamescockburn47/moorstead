"""Tests for persistent player-spawned Free Play town NPCs (store + WebSocket sync)."""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "worldsvc"))

from freeplay_npcs import MAX_NPCS, NPC_ROLES  # noqa: E402
from freeplay_rules import CONTENT_VERSION, Refused  # noqa: E402
from freeplay_store import Store  # noqa: E402
from test_service import ServiceTests  # noqa: E402


class NpcStoreTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.store = Store(Path(self.directory.name) / "world.sqlite3")
        self.serial = 0

    def tearDown(self):
        self.directory.cleanup()

    def apply(self, kind, **fields):
        self.serial += 1
        state = self.store.state()
        return self.store.apply("ahenry", {
            "type": kind, "epoch": state["epoch"], "baseRevision": state["revision"],
            "requestId": f"npc-{self.serial:04}", **fields,
        }, "Henry")

    def test_spawn_undo_remove_reset_restore(self):
        res = self.apply("npc-spawn", role="blacksmith", name="Bram Hartley", pos=[10, 35, -4])
        self.assertEqual(res["npcCount"], 1)
        npc = next(iter(res["npcChanges"].values()))
        self.assertEqual(npc["role"], "blacksmith")
        self.assertEqual(npc["name"], "Bram Hartley")
        self.assertEqual(npc["home"], [10, 35, -4])
        self.assertEqual(len(self.store.npcs()), 1)

        # Undo removes the spawned NPC cleanly
        undone = self.apply("undo")
        self.assertEqual(undone["npcCount"], 0)
        self.assertEqual(self.store.npcs(), [])

        # Re-spawn two distinct roles (including mounted rider), remove one, undo removal
        r1 = self.apply("npc-spawn", role="rider", name="Jonty", pos=[20, 35, 10])
        r2 = self.apply("npc-spawn", role="innkeeper", name="Martha", pos=[24, 35, 12])
        id1 = next(iter(r1["npcChanges"]))
        id2 = next(iter(r2["npcChanges"]))
        self.assertEqual(len(self.store.npcs()), 2)

        rem = self.apply("npc-remove", npcId=id1)
        self.assertEqual(rem["npcCount"], 1)
        self.assertIsNone(rem["npcChanges"][id1])
        self.assertEqual(self.store.npcs()[0]["id"], id2)

        # Undo removal brings Jonty back intact
        self.apply("undo")
        self.assertEqual(len(self.store.npcs()), 2)

        # Reset checkpoints NPCs and clears them; restore brings both back
        self.apply("reset", confirm=True)
        self.assertEqual(self.store.npcs(), [])
        self.assertTrue(self.store.state()["checkpoint"])
        self.apply("restore", confirm=True)
        self.assertEqual({n["id"] for n in self.store.npcs()}, {id1, id2})

    def test_job_is_kept_undone_and_ended(self):
        spawned = self.apply("npc-spawn", role="baker", name="Ada Raw", pos=[4, 35, 4])
        npc = next(iter(spawned["npcChanges"].values()))
        hired = self.apply("npc-job", npcId=npc["id"], job="waiter", at=[8, 37, 9])
        expected = {**npc, "job": {"kind": "waiter", "at": [8, 37, 9]}}
        self.assertEqual(hired["npcChanges"], {npc["id"]: expected})
        self.assertEqual(hired["npcCount"], 1)
        self.assertEqual(self.store.npcs(), [expected])
        self.apply("undo")
        self.assertEqual(self.store.npcs(), [npc])
        self.apply("npc-job", npcId=npc["id"], job="waiter", at=[8, 37, 9])
        self.apply("reset", confirm=True)
        self.apply("restore", confirm=True)
        self.assertEqual(self.store.npcs(), [expected])
        history = len(self.store.state()["history"])
        self.assertEqual(self.apply("npc-job", npcId=npc["id"], job="waiter", at=[8, 37, 9])["npcChanges"], {})
        self.assertEqual(len(self.store.state()["history"]), history)
        self.apply("npc-job", npcId=npc["id"], job=None, at=None)
        self.assertEqual(self.store.npcs(), [npc])
        sheep = next(iter(self.apply("npc-spawn", role="sheep", name="", pos=[1, 35, 1])["npcChanges"]))
        for bad in ({"npcId": sheep, "job": "waiter", "at": [1, 35, 1]}, {"npcId": npc["id"], "job": "pirate", "at": [1, 35, 1]},
                    {"npcId": npc["id"], "job": ["waiter"], "at": [1, 35, 1]}, {"npcId": npc["id"], "job": "waiter", "at": None},
                    {"npcId": npc["id"], "job": None, "at": [1, 35, 1]}, {"npcId": "f" * 32, "job": "waiter", "at": [1, 35, 1]}):
            with self.assertRaises(Refused):
                self.apply("npc-job", **bad)

    def test_validation_and_cap(self):
        with self.assertRaises(Refused):
            self.apply("npc-spawn", role="dragon", name="Bad", pos=[0, 35, 0])
        with self.assertRaises(Refused):
            self.apply("npc-spawn", role="villager", name="Bad", pos=[0, 99, 0])
        with self.assertRaises(Refused):
            self.apply("npc-remove", npcId="not-a-valid-hex-id")
        self.assertIn("rider", NPC_ROLES)
        self.assertIn("guard", NPC_ROLES)
        self.assertIn("knight", NPC_ROLES)
        self.assertIn("spawner-sheep", NPC_ROLES)

        # Custom profile + pen spawner persistence and validation
        custom = self.apply(
            "npc-spawn",
            role="knight",
            name="Daisy",
            pos=[6, 35, 6],
            profile={
                "ageGroup": "child",
                "age": 9,
                "gender": "girl",
                "parents": "Martha & Bram",
                "friends": ["Alfie"],
                "family": "Martha, Bram",
                "dream": "a brave knight",
                "hobby": "painting",
                "personality": "cheeky and kind",
                "routines": {"morning": "walk", "midday": "play", "afternoon": "paint", "evening": "rest"},
                "clothesSeed": 12345,
                "hairStyle": 2,
                "spawner": False,
            },
        )
        created = next(iter(custom["npcChanges"].values()))
        self.assertEqual(created["profile"]["age"], 9)
        self.assertEqual(created["profile"]["dream"], "a brave knight")
        sp = self.apply(
            "npc-spawn",
            role="spawner-sheep",
            name="Sheep Pen",
            pos=[12, 35, 12],
            profile={"ageGroup": "adult", "age": 3, "gender": "boy", "animalPersonality": "playful", "spawner": True},
        )
        self.assertEqual(next(iter(sp["npcChanges"].values()))["role"], "spawner-sheep")
        with self.assertRaises(Refused):
            self.apply("npc-spawn", role="villager", name="BadAge", pos=[1, 35, 1], profile={"ageGroup": "alien", "age": 5, "gender": "boy"})

        for i in range(MAX_NPCS - 2):
            self.apply("npc-spawn", role="villager", name=f"Folk {i}", pos=[i, 35, 0])
        with self.assertRaises(Refused) as ctx:
            self.apply("npc-spawn", role="villager", name="Overflow", pos=[0, 35, 5])
        self.assertEqual(ctx.exception.code, "npc-limit")


class NpcServiceTests(ServiceTests):
    def test_two_players_sync_spawned_npcs_and_reconnect_snapshot(self):
        with self.socket(self.henry) as henry, self.socket(self.james) as james:
            init = self.start(henry)[0]
            self.assertEqual(init["limits"]["maxNpcs"], MAX_NPCS)
            self.assertEqual(init["contentVersion"], CONTENT_VERSION)
            self.start(james)
            henry.send_json(self.command("npc-spawn", role="constable", name="PC Byass", pos=[12, 36, 8]))
            h_frames = [f for f in self.collect(henry, "commit") if f["type"] != "join"]
            j_frames = [f for f in self.collect(james, "commit") if f["type"] != "join"]
            self.assertEqual(h_frames, j_frames)
            deltas = [f for f in h_frames if f["type"] == "npc-delta"]
            self.assertEqual(len(deltas), 1)
            self.assertEqual(deltas[0]["npc"]["role"], "constable")
            self.assertEqual(deltas[0]["npc"]["name"], "PC Byass")
        # Reconnecting peer receives npc-snapshot before ready
        with self.socket(self.james) as james2:
            frames = self.start(james2)
            snaps = [f for f in frames if f["type"] == "npc-snapshot"]
            self.assertEqual(len(snaps), 1)
            self.assertEqual(snaps[0]["npc"]["name"], "PC Byass")


if __name__ == "__main__":
    unittest.main()
