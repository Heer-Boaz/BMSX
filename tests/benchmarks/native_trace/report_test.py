import contextlib
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from focus import reference_guards
from report import Census, compare, report


class ExitCensusTest(unittest.TestCase):
    def setUp(self):
        tree = TemporaryDirectory()
        self.addCleanup(tree.cleanup)
        self.root = Path(tree.name)
        self.edge = "10\t20\tf0\tReturn\tgate\tno-entry\timage\t1"

    def capture(self, name, cycle=13, marker="ready"):
        out = self.root/name
        out.mkdir()
        (out/"capture.json").write_text(json.dumps({"rom_sha256":["bios","cart"], "workload":{"press":60}}))
        (out/"symbols.json").write_text(json.dumps({"sha256":["bios","cart"], "images":[{"functions":[[16,4,"ret"],[32,12,"consumer"]],
            "lines":[[16,"base",4],[32,"scene",2]]}]}))
        e = self.edge
        (out/"raw.tsv").write_text(f"P\t0\tf0\t20\t1\tprivate\nR\t0\tabort\tf0\t20\t0\t3\tcross-image\n"
            f"E\t{e}\t2\nW\t0\t{e}\t20\t20\tTBC\t0\t2\t1\nT\t0\t{e}\t20\t2\t1\t1\tTBC\tTBC\t0\t1\t0\n"
            f"S\t0\t{e}\ttries-spent\t2\t{2+cycle}\nD\t0\t{e}\t2\tNativeBlock\t2\nO\t0\t{e}\t20\tTBC:nil\t1\nM\t6\t{marker}\nD\t0\t{e}\t1\tguest-op\t{cycle}\n"
            f"W\t0\t{e}\t20\t24\tCALL\t1\t{cycle}\t1\nT\t0\t{e}\t20\t{cycle}\t1\t0\tTBC\tTBC\t0\t1\t0\nG\t{2+cycle}\t{24-cycle}\t0\n")
        return out

    def test_complete_ledgers_across_markers_and_stops_without_scalar_cost(self):
        run = self.capture("a")
        c = Census(run/"raw.tsv")
        self.assertEqual(c.phases, {"start":2, "ready":13})
        self.assertEqual(c.stops.total(), 2)
        self.assertEqual(sum(v["episodes"] for v in c.tails.values()), 1)
        with contextlib.redirect_stdout(io.StringIO()):
            report(run, 10)
        attr = (run/"attribution.tsv").read_text()
        self.assertIn("consumer\tReturn\tgate\tno-entry\tbase:4 @ 00000010\tscene:2 @ 00000020\t15", attr)
        self.assertIn("TBC:nil", (run/"paths.tsv").read_text())
        self.assertIn("GC-atomic\tNativeBlock\t2", (run/"dispatch.tsv").read_text())
        self.assertIn("recording\tguest-op\t13", (run/"dispatch.tsv").read_text())
        self.assertIn("tries-spent\t2\t15", (run/"sides.tsv").read_text())
        self.assertIn("Funded missing entrances: 15 (100.00%)", (run/"report.md").read_text())

    def test_issue_context_must_close_at_its_own_exit(self):
        path = self.capture("x")/"raw.tsv"
        path.write_text(path.read_text().replace("D\t0\t10\t20", "D\t0\t14\t20", 1))
        with self.assertRaisesRegex(ValueError, "per-issue dispatch context"):
            Census(path)

    def test_compare_rejects_marker_or_input_mismatch(self):
        a,b = self.capture("a"),self.capture("b",cycle=10)
        with contextlib.redirect_stdout(io.StringIO()):
            compare(a,b,10)
        self.assertIn("(-3)", (b/"comparison.md").read_text())
        with self.assertRaisesRegex(ValueError, "unmatched"):
            compare(a,self.capture("c", marker="other"),10)
        meta = json.loads((b/"capture.json").read_text())
        meta["workload"]["press"] = 61
        (b/"capture.json").write_text(json.dumps(meta))
        with self.assertRaisesRegex(ValueError,"unmatched"):
            compare(a,b,10)

    def test_rejects_redistributed_work_even_when_global_sum_matches(self):
        path = self.capture("a")/"raw.tsv"
        path.write_text(path.read_text().replace("W\t0\t"+self.edge,"W\t1\t"+self.edge))
        with self.assertRaisesRegex(ValueError, "attribution"):
            Census(path)

    def test_taken_snapshot_does_not_identify_one_guard_when_two_share_it(self):
        guards = reference_guards("---- TRACE 4 IR\n.... SNAP   #13  []\n0002 >  int LE 0001 +128\n"
            "0003 >  fun EQ 0007 0008\n.... SNAP   #14  []\n0004 >  int EQ 0001 +1\n---- TRACE 4 stop -> loop\n")
        self.assertEqual(guards[4,13], ["0002 >  int LE 0001 +128", "0003 >  fun EQ 0007 0008"])
        self.assertEqual(len(guards[4,14]),1)


if __name__ == "__main__":
    unittest.main()
