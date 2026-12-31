from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "worldsvc"))
from freeplay_rules import SIGN_ID, Refused, validate_command
from freeplay_signs import MAX_SIGNS, MAX_TEXT, ROWS_PER_FRAME, clean
from freeplay_store import Store
import test_service as service
import test_store as original

AT = [3, 20, -4]


class SignTests(unittest.TestCase):
    setUp = original.StoreTests.setUp
    command = original.StoreTests.command
    apply = original.StoreTests.apply
    cells = original.StoreTests.cells

    def write(self, text, pos=AT):
        return self.apply("sign", pos=pos, text=text)

    def place(self, text=None):
        self.apply(edits=[[*AT, SIGN_ID]])
        if text:
            self.write(text)

    def test_words_are_saved_changed_rubbed_out_and_undone(self):
        self.place()
        result = self.write("Hello moor")
        self.assertEqual((result["signChanges"], result["changes"]), ([[*AT, "Hello moor"]], []))
        self.assertEqual(result["history"][0]["kind"], "sign")
        self.write("Second go")
        self.assertEqual(Store(self.path).signs(), [[*AT, "Second go"]])
        self.write("")
        self.assertEqual(self.store.signs(), [])
        for expected in ([[*AT, "Second go"]], [[*AT, "Hello moor"]], []):
            self.apply("undo")
            self.assertEqual(self.store.signs(), expected)
        self.assertEqual(self.cells(), [[*AT, SIGN_ID]])

    def test_breaking_blasting_or_building_over_a_sign_takes_its_words_until_undo(self):
        self.place("Keep out")
        for kind, fields in (("edit", {"edits": [[*AT, 0]]}), ("edit", {"edits": [[*AT, 8]]}),
                             ("blast", {"bomb": "grenade", "center": AT}),
                             ("build", {"shape": "floor", "origin": AT, "rotation": 0, "block": 200, "size": 3})):
            with self.subTest(kind=kind, fields=fields):
                self.assertEqual(self.apply(kind, **fields)["signChanges"], [[*AT, None]])
                self.assertEqual(self.store.signs(), [])
                self.assertEqual(self.apply("undo")["signChanges"], [[*AT, "Keep out"]])
                self.assertEqual(self.store.signs(), [[*AT, "Keep out"]])
        self.apply(edits=[[*AT, 0]])
        self.apply(edits=[[*AT, SIGN_ID]])
        self.assertEqual(self.store.signs(), [], "a new sign starts blank")

    def test_reset_and_restore_carry_the_words(self):
        self.place("Our castle")
        self.apply("reset", confirm=True)
        self.assertEqual(self.store.signs(), [])
        self.apply("restore", confirm=True)
        self.assertEqual(self.store.signs(), [[*AT, "Our castle"]])

    def test_words_ride_on_a_vehicle_and_come_back_where_it_is_unpacked(self):
        self.apply(edits=[[0, 20, 0, 206], [1, 20, 0, SIGN_ID], [2, 20, 0, SIGN_ID]])
        self.write("TAXI", [1, 20, 0])
        made = self.apply("vehicle-convert", core=[0, 20, 0], **{"from": [0, 20, 0]}, to=[2, 20, 0], mode="car")
        (vehicle_id, vehicle), = made["vehicleChanges"].items()
        self.assertEqual(vehicle["signs"], [[1, "TAXI"]])
        self.assertEqual(self.store.signs(), [])
        self.store.move_vehicle(vehicle_id, {"x": 40, "y": 20, "z": 40, "yaw": 1.5707963})
        self.apply("vehicle-edit", vehicleId=vehicle_id)
        self.assertEqual(self.store.signs(), [[40, 20, 41, "TAXI"]])
        self.assertIn([40, 20, 41, SIGN_ID], self.cells())
        self.apply("undo")
        self.assertEqual(self.store.signs(), [])
        self.assertEqual(self.store.vehicle(vehicle_id)["signs"], [[1, "TAXI"]])
        self.apply("undo")
        self.assertEqual(self.store.signs(), [[1, 20, 0, "TAXI"]])

    def test_untrusted_words_are_cleaned_or_refused(self):
        self.assertEqual(clean("  a\x00b\u202ec\ud800 \r\n\n\n d\te "), "abc \n d e")
        self.assertEqual(clean("<b>'; DROP TABLE signs;--"), "<b>'; DROP TABLE signs;--")
        self.assertEqual(clean("Café 👩‍🚀"), "Café 👩‍🚀")
        self.assertEqual(clean("x" * MAX_TEXT), "x" * MAX_TEXT)
        self.place()
        for fields in ({"text": "x" * (MAX_TEXT + 1)}, {"text": 5}, {"text": None}, {"pos": [0, 99, 0]},
                       {"pos": "here"}, {"extra": 1}):
            with self.subTest(fields=fields), self.assertRaises(Refused):
                validate_command(self.command("sign", **({"pos": AT, "text": "ok"} | fields)))
        with self.assertRaises(Refused):
            self.write("nothing here", [9, 20, 9])
        self.write("'; DROP TABLE signs;--")
        self.assertEqual(self.store.signs(), [[*AT, "'; DROP TABLE signs;--"]])

    def test_written_signs_are_capped_but_can_still_be_changed(self):
        self.place()
        with self.store.connect() as db:
            db.executemany("INSERT INTO cells VALUES(?,?,?,?)", ((i, 30, 0, SIGN_ID) for i in range(MAX_SIGNS)))
            db.executemany("INSERT INTO signs VALUES(?,?,?,?)", ((i, 30, 0, "x") for i in range(MAX_SIGNS)))
        with self.assertRaises(Refused):
            self.write("one more")
        self.write("changed", [0, 30, 0])
        self.write("", [1, 30, 0])
        self.write("one more")

    def test_words_left_without_a_block_by_an_older_server_are_dropped(self):
        self.place("Hello")
        with self.store.connect() as db:
            db.execute("UPDATE cells SET id=0")
        self.assertEqual(Store(self.path).signs(), [])


class SignServiceTests(unittest.TestCase):
    setUp = service.ServiceTests.setUp
    login = service.ServiceTests.login
    socket = service.ServiceTests.socket
    collect = service.ServiceTests.collect
    start = service.ServiceTests.start
    command = service.ServiceTests.command

    def test_words_reach_the_other_player_now_and_a_later_visitor(self):
        store = self.app.state.freeplay_hub.store
        store.apply("ahenry", self.command(edits=[[*AT, SIGN_ID]]))
        with self.socket(self.henry) as henry, self.socket(self.james) as james:
            self.start(henry), self.start(james)
            henry.send_json(self.command("sign", pos=AT, text="Hello James"))
            for ws in (henry, james):
                words = [f for f in self.collect(ws, "commit") if f.get("signs")]
                self.assertEqual([(f["type"], f["edits"], f["signs"]) for f in words],
                                 [("delta", [], [[*AT, "Hello James"]])])
        with self.socket(self.james) as james:
            words = [f for f in self.start(james) if f.get("signs")]
            self.assertEqual([(f["type"], f["edits"], f["signs"]) for f in words],
                             [("snapshot", [], [[*AT, "Hello James"]])])

    def test_the_fullest_frame_fits_the_client_limit(self):
        from freeplay_rules import packed
        from freeplay_stream import sign_frames
        rows = [[-8192, 63, -8192, "😀" * MAX_TEXT]] * (ROWS_PER_FRAME + 1)
        frames = list(sign_frames("delta", rows, epoch=2**40, revision=2**40))
        self.assertEqual(len(frames), 2)
        self.assertLess(len(packed(frames[0])), 100_000)


if __name__ == "__main__":
    unittest.main()
