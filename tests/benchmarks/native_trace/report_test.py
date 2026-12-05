import contextlib
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from arm_cost import METRICS, arm_owners, envelope
from focus import reference_guards
from host_peak import read_peak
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
            f"S\t0\t{e}\ttries-spent\t2\t{2+cycle}\nU\t0\t{e}\t20\tcold-receiver\t1\t{2+cycle}\nD\t0\t{e}\t2\tNativeBlock\t2\nO\t0\t{e}\t20\tTBC:nil\t1\nM\t6\t{marker}\nD\t0\t{e}\t1\tguest-op\t{cycle}\n"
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
        self.assertIn("cold-receiver\t1\t15", (run/"continuations.tsv").read_text())
        self.assertIn("Funded missing entrances: 15 (100.00%)", (run/"report.md").read_text())

    def test_issue_context_must_close_at_its_own_exit(self):
        path = self.capture("x")/"raw.tsv"
        path.write_text(path.read_text().replace("D\t0\t10\t20", "D\t0\t14\t20", 1))
        with self.assertRaisesRegex(ValueError, "per-issue dispatch context"):
            Census(path)

    def test_public_decision_must_account_for_the_actual_receiver(self):
        path = self.capture("x")/"raw.tsv"
        path.write_text(path.read_text().replace("20\tcold-receiver", "24\tcold-receiver"))
        with self.assertRaisesRegex(ValueError, "at the receiving PC"):
            Census(path)

    def test_selects_exact_peak_even_below_outlier_cutoff_and_not_an_adjacent_tick(self):
        path = self.root/"host.log"
        header = ("[libretro-host][timing] retro_run count=101 p99_ms=7 max_ms=9.131\n"
                  "[libretro-host][timing] over_period=0 paced_runs=101 missed_deadlines=1\n")
        long = "[libretro-host][slow-frame] host_frame=13 host_run_duration_ns=9130999"
        other = "[libretro-host][slow-frame] host_frame=11 host_run_duration_ns=7000000 tick_before=10 tick_after=11 cycle_before=12 cycle_after=16\n"
        pos = " tick_before=12 tick_after=13 cycle_before=17 cycle_after=23\n"
        path.write_text(header + long + pos + other)
        p = read_peak(path)
        self.assertEqual((p["host_frame"],p["tick_before"],p["tick_after"],p["run_ns"]), (13,12,13,9130999))
        self.assertEqual((p["p99_ms"],p["over_period"],p["missed_deadlines"]), (7,0,1))
        path.write_text(header + long + pos.replace("tick_after=13","tick_after=12") + other)
        with self.assertRaisesRegex(ValueError, "completed no guest tick"):
            read_peak(path)
        path.write_text(header + long + "\n" + other)
        with self.assertRaisesRegex(ValueError, "no guest positions"):
            read_peak(path)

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

    def test_instruction_owner_does_not_use_stale_executable_bytes(self):
        p = self.root
        (p/"result.json").write_text(json.dumps({"measurementPublishedRegions":0, "measurementEvictedRegions":0}))
        (p/"native.json").write_text(json.dumps({"regions":[{"start":32,"symbol":"region","file":"m.bin"}],"gate":[]}))
        (p/"m.bin").write_bytes(b"\x34\x12")
        (p/"elf-modules.json").write_text(json.dumps({"modules":[{"path":"unused","segments":[],"loadBias":0}]}))
        counts = p/"counts.tsv"
        values = [5, 1, 0, 4, 0, 0]
        counts.write_text("\t".join(["address","bytes",*METRICS])+"\n20\t3412\t"+"\t".join(map(str,values))+"\n")
        Path(str(counts)+".summary.json").write_text(json.dumps({"valid_single_envelope":True,"instruction_executions":5,**dict(zip(METRICS[1:],values[1:]))}))
        self.assertEqual(arm_owners(p,counts,"true",stable_native=True)[1], [["regions",1,2,2,5]])
        (p/"m.bin").write_bytes(b"\x35\x12")
        with self.assertRaisesRegex(ValueError, "captured bytes differ"):
            arm_owners(p,counts,"true",stable_native=True)
        (p/"result.json").write_text(json.dumps({"measurementPublishedRegions":1,"measurementEvictedRegions":0}))
        with self.assertRaisesRegex(ValueError,"lifetime"):
            arm_owners(p,counts,"true",stable_native=True)
        # During cold compilation even matching final bytes are not proof of ownership.
        rows, native = arm_owners(p,counts,"true",stable_native=False)
        self.assertFalse(native)
        self.assertEqual(rows[0][0][0], "outside ELF")
        Path(str(counts)+".summary.json").write_text('{"valid_single_envelope":false}')
        with self.assertRaisesRegex(ValueError,"complete measurement interval"):
            envelope(counts)


if __name__ == "__main__":
    unittest.main()
