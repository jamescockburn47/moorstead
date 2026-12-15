import unittest
from types import SimpleNamespace
import homestead as h


class Homestead(unittest.TestCase):
    def test_rooms(self):
        for rid in ("bairns", "bairns-viking", "bairns-viking-2"):
            self.assertEqual(h.room_rules(rid),(True,False))
        self.assertEqual(h.room_rules("moor-viking"),(False,False))
        self.assertEqual(h.room_rules("bairns-free-2"),(False,True))

    def test_clock_upgrade_and_undo(self):
        edits = {"1,32,3":8, "2,32,3":dict(id=8,day=1,was=0)}
        d = [dict(paidUntilDay=8)]
        h.initial_clock(edits,d,999999)
        self.assertEqual(d[0]["paidUntilDay"],1000006)
        for e in edits.values():
            self.assertEqual(e["day"],999999)
        h.change(edits,"1,32,3",0,8,1000001,"pid","Ada")
        self.assertNotIn("1,32,3",edits)

    def test_flag_and_boundaries(self):
        edits = {}
        def add(k,b):
            h.change(edits,k,b,0,900000,"a1","Ada")
        add("0,32,0",60)
        self.assertFalse(h.change(edits,"0,32,0",0,60,900001,"a2","Ada"))
        self.assertEqual(h.survey(edits)[0][3],10)
        for i in range(64):
            add(f"{i%8},33,{i//8}",8)
            if i==23:
                self.assertEqual(h.survey(edits)[0][3],14)
        plots = h.survey(edits)
        self.assertEqual(plots[0][3],18)
        wall = edits["2,33,2"]
        def keep(e,x,y,t,child=False,free=False):
            return h.keep(e,900000+t,x,y,0,plots,child,free,SimpleNamespace(height=lambda x,z:32))
        self.assertTrue(keep(wall,18,32,5000))
        self.assertFalse(keep(wall,19,32,5000))
        self.assertTrue(keep(wall,19,32,335,True))
        self.assertFalse(keep(wall,19,32,336,True))
        self.assertTrue(keep(wall,19,32,143))
        self.assertFalse(keep(wall,19,32,144))
        self.assertTrue(keep(wall,19,32,5000,free=True))
        dig = dict(id=0,cat="dig",was=2,day=900000)
        self.assertTrue(keep(dig,1,29,999))
        self.assertFalse(keep(dig,1,28,999))
        self.assertFalse(keep(dig,21,31,999))


if __name__ == "__main__":
    unittest.main()
