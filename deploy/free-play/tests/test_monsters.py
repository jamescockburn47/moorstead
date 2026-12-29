import unittest

import test_service as service_tests

ROW = [1, 2, 10.5, 30, -4.5, 1.2, 1]


class MonsterTests(unittest.TestCase):
    setUp = service_tests.ServiceTests.setUp
    login = service_tests.ServiceTests.login
    socket = service_tests.ServiceTests.socket
    start = service_tests.ServiceTests.start
    collect = service_tests.ServiceTests.collect

    def send(self, ws, rows=(), safe=False, **extra):
        epoch = self.app.state.freeplay_hub.epoch
        ws.send_json({"type": "monsters", "epoch": epoch, "safe": safe, "rows": list(rows), **extra})

    def fence(self, ws):
        """Everything the server had already sent, up to the answer to a ping."""
        ws.send_json({"type": "ping"})
        return [frame["type"] for frame in self.collect(ws, "pong")]

    def test_only_reach_browsers_that_know_them(self):
        with self.socket(self.henry) as henry, self.socket(self.james) as james:
            self.assertIs(self.start(henry)[0]["monsters"], True)
            self.start(james)
            self.send(henry, [ROW])
            self.fence(henry)
            self.assertNotIn("monsters", self.fence(james), "an older tab must never see them")
            self.send(james, safe=True)
            news = self.collect(henry, "monsters")[-1]
            self.assertEqual((news["pid"], news["safe"], news["rows"]), ("a" + self.james["acct"], True, []))
            self.app.state.freeplay_hub.peers["a" + self.henry["acct"]].last_monsters = 0
            self.send(henry, [ROW])
            self.assertEqual(self.collect(james, "monsters")[-1]["rows"], [ROW])
            self.send(henry, [ROW])
            self.fence(henry)
            self.assertNotIn("monsters", self.fence(james), "a flood is thinned out")

    def test_refuses_bad_shapes(self):
        with self.socket(self.henry) as henry:
            self.start(henry)
            bad = [[ROW[:6]], [ROW] * 9, [[*ROW[:1], 6, *ROW[2:]]], [[*ROW[:6], 6]], [[-1, *ROW[1:]]],
                   [[1, 2, 9999, *ROW[3:]]], [[True, *ROW[1:]]], ["x"], [[1, 2, "3", *ROW[3:]]]]
            for rows in bad:
                self.send(henry, rows)
                self.assertEqual(self.collect(henry, "error")[-1]["code"], "shape", rows)
            self.send(henry, [], extra=1)
            self.assertEqual(self.collect(henry, "error")[-1]["code"], "shape")
            self.send(henry, [], safe=1)
            self.assertEqual(self.collect(henry, "error")[-1]["code"], "shape")


if __name__ == "__main__":
    unittest.main()
