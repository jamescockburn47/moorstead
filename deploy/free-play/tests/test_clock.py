import json
import logging
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest

import test_service as service_tests
from freeplay_clock import DAY_SECONDS, MORNING, DayClock


class ClockTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "clock.json"
        self.seconds = 100 * DAY_SECONDS
        self.clock = self.make()

    def make(self):
        return DayClock(SimpleNamespace(peers={}), self.path, lambda: self.seconds)

    def test_day_is_twenty_minutes_and_sleep_survives_restart(self):
        self.assertEqual(DAY_SECONDS, 20 * 60)
        self.assertTrue(self.clock.is_night())
        self.seconds += DAY_SECONDS / 2
        self.assertFalse(self.clock.is_night())
        self.seconds += DAY_SECONDS * 0.4
        before = self.clock.total()
        self.clock.skip_to(MORNING)
        self.assertAlmostEqual(self.clock.total() % 1, MORNING)
        self.assertTrue(0 < self.clock.total() - before < 1, "sleep only moves forward")
        self.assertAlmostEqual(self.make().total(), self.clock.total())

    def test_damaged_file_falls_back_to_the_plain_clock(self):
        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, logging.NOTSET)
        for text in ("", "[]", '{"offset":"x"}', '{"offset":NaN}', '{"offset":-4}', "null"):
            self.path.write_text(text)
            self.assertEqual(self.make().offset, 0, text)


class SleepTests(unittest.TestCase):
    setUp = service_tests.ServiceTests.setUp
    login = service_tests.ServiceTests.login
    socket = service_tests.ServiceTests.socket
    start = service_tests.ServiceTests.start
    collect = service_tests.ServiceTests.collect

    def vote(self, ws, sleeping=True):
        ws.send_json({"type": "sleep", "sleeping": sleeping})

    def test_votes(self):
        clock = self.app.state.freeplay_hub.clock
        with self.socket(self.henry) as henry:
            clock.skip_to(0.5)
            self.assertAlmostEqual(self.start(henry)[0]["clock"] % 1, 0.5, places=2)
            self.vote(henry)
            self.assertEqual(self.collect(henry, "error")[-1]["code"], "sleep")
            for bad in ({"sleeping": 1}, {}, {"sleeping": True, "x": 1}):
                henry.send_json({"type": "sleep", **bad})
                self.assertEqual(self.collect(henry, "error")[-1]["code"], "shape")
            clock.skip_to(0.9)
            self.vote(henry)
            self.assertTrue(self.collect(henry, "pong")[-1]["woke"], "alone, one vote is enough")
            self.assertAlmostEqual(clock.total() % 1, MORNING, places=2)
            with self.socket(self.james) as james:
                self.start(james)
                clock.skip_to(0.9)
                self.vote(henry)
                news = self.collect(james, "pong")[-1]
                self.assertEqual((news["sleepers"], news["players"]), (["a" + self.henry["acct"]], 2))
                self.assertNotIn("woke", news)
                self.vote(henry, False)
                self.assertEqual(self.collect(james, "pong")[-1]["sleepers"], [])
                self.vote(james)
                self.assertNotIn("woke", self.collect(james, "pong")[-1], "a withdrawn vote is gone")
                self.vote(henry)
                self.assertTrue(self.collect(james, "pong")[-1]["woke"])
                clock.skip_to(0.9)
                self.collect(henry, "pong"), self.collect(henry, "pong"), self.collect(henry, "pong")
                self.collect(henry, "pong")
                self.vote(henry)
                self.assertNotIn("woke", self.collect(henry, "pong")[-1])
            # The test client cancels a closing socket's last sends, so check the clock itself.
            self.collect(henry, "leave")
            self.assertEqual(clock.sleeping, {}, "the last player awake left")
            self.assertAlmostEqual(clock.total() % 1, MORNING, places=2)
        saved = json.loads(clock.path.read_text())["offset"]
        self.assertAlmostEqual(saved, clock.offset)


if __name__ == "__main__":
    unittest.main()
