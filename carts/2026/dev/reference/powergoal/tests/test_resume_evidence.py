"""Small integrity/counting tests; no ROM, emulator or historical raw reports."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest


SPEC = importlib.util.spec_from_file_location(
    "resume_evidence", Path(__file__).resolve().parents[1] / "tools/build_resume_evidence.py")
LEDGER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(LEDGER)


class IncrementalLedgerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.previous_root = LEDGER.ROOT
        self.addCleanup(setattr, LEDGER, "ROOT", self.previous_root)
        LEDGER.ROOT = self.root = Path(self.tmp.name)
        self.out = self.root / "evidence"
        self.source = self.root / "logic/recovered_example.c"
        self.source.parent.mkdir()
        self.source.write_text("original source\n")
        binding = {"logic/recovered_example.c": LEDGER.sha(self.source)}
        self.old = {"original_report": {"path": "reports/old.json", "sha256": "a" * 64,
                                       "size_bytes": 100, "included": False},
                    "counts": {"suite": "old_suite", "count_field": "cases", "cases": 3,
                               "original_instruction_cases": 3},
                    "source_sha256": binding,
                    "current_source_binding_status": LEDGER.check_bindings(binding),
                    "status_recorded": {"passed": True}}
        documents = {
            "inputs.json": {"inputs": [], "totals": {"files": 0, "bytes": 0, "bytes_by_category": {}}},
            "contexts.json": {"kind": "compact_current_native_checkpoint_contexts", "terminal_boundaries": []},
            "functions.json": {"public_function_count": 0, "records": [], "unmapped_public_functions": []},
            "summary.json": {"instruction_suites": 1, "original_instruction_comparison_cases_recorded": 3},
        }
        for name, value in documents.items():
            LEDGER.output(self.out / name, value)
        LEDGER.output(self.out / "index.json", {
            "generation": {"tool_sha256": LEDGER.sha(Path(LEDGER.__file__))},
            "reports": [self.old], "additional_evidence": [], "policy": {},
            "program": {"sha256": "b" * 64},
            "companions": [{"path": name, "sha256": LEDGER.sha(self.out / name)} for name in documents]})

    def args(self, **overrides):
        values = dict(suite=[], report=[], milestone="test", baseline=None,
                      native_run=None, checkpoint=[], input=[], assembly_map=None,
                      assembly_validation=None)
        values.update(overrides)
        return argparse.Namespace(**values)

    def report(self, path="reports/new.json", cases=6, **overrides):
        value = {"passed": True, "cases": cases,
                 "source_hashes": {"logic/recovered_example.c": LEDGER.sha(self.source)}}
        value.update(overrides)
        LEDGER.output(self.root / path, value)
        return path

    def test_update_needs_no_original_raw_report_and_preserves_stale_binding(self):
        self.source.write_text("new source\n")
        result = LEDGER.update(self.out, self.args())
        self.assertEqual(result["selected_instruction_cases"], 3)
        self.assertFalse((self.root / "reports/old.json").exists())
        self.assertTrue(LEDGER.verify(self.out)["passed"])
        saved = json.loads((self.out / "index.json").read_text())["reports"][0]
        self.assertEqual(saved["source_sha256"], self.old["source_sha256"])
        self.assertEqual(saved["current_source_binding_status"]["changed"], 1)
        self.source.write_text("unrecorded later source\n")
        self.assertFalse(LEDGER.verify(self.out)["passed"])

    def test_new_suite_and_replacement_are_counted_once(self):
        path = self.report()
        args = self.args(suite=[f"new_suite={path}:cases"])
        self.assertEqual(LEDGER.update(self.out, args)["selected_instruction_cases"], 9)
        again = LEDGER.update(self.out, args)
        self.assertEqual(again["new_report_identities_imported"], 0)
        self.assertEqual(again["superseded_report_attestations"], 0)
        self.report(cases=7)
        replaced = LEDGER.update(self.out, args)
        self.assertEqual(replaced["selected_instruction_cases"], 10)
        self.assertEqual(replaced["superseded_report_attestations"], 1)
        self.assertTrue(LEDGER.verify(self.out)["passed"])

    def test_replacing_same_suite_at_another_path_does_not_add_old_cases(self):
        path = self.report()
        result = LEDGER.update(self.out, self.args(suite=[f"old_suite={path}:cases"]))
        self.assertEqual(result["instruction_suites"], 1)
        self.assertEqual(result["selected_instruction_cases"], 6)
        self.assertEqual(result["active_report_attestations"], 2)
        self.assertTrue(LEDGER.verify(self.out)["passed"])

    def test_replacing_report_preserves_its_different_historical_source(self):
        self.source.write_text("changed current source\n")
        path = self.report(path="reports/old.json", cases=8)
        result = LEDGER.update(self.out, self.args(report=[path]))
        self.assertEqual(result["selected_instruction_cases"], 8)
        self.assertEqual(result["superseded_report_attestations"], 1)
        index = json.loads((self.out / "index.json").read_text())
        self.assertEqual(index["superseded_reports"][0]["source_sha256"], self.old["source_sha256"])
        self.assertTrue(LEDGER.verify(self.out)["passed"])

    def test_new_stale_or_failed_report_is_not_imported(self):
        before = LEDGER.sha(self.out / "index.json")
        path = self.report(source_hashes={"logic/recovered_example.c": "c" * 64})
        with self.assertRaisesRegex(ValueError, "actual current source"):
            LEDGER.update(self.out, self.args(report=[path]))
        self.assertEqual(LEDGER.sha(self.out / "index.json"), before)
        self.report(passed=False)
        with self.assertRaisesRegex(ValueError, "passing status"):
            LEDGER.update(self.out, self.args(report=[path]))
        self.assertEqual(LEDGER.sha(self.out / "index.json"), before)

    def test_structural_mapping_ignores_only_unbound_catalogue_metadata(self):
        mapping = {"program_sha256": "a" * 64, "records": [{"id": "example", "ranges": []}],
                   "loaded_maps": ["map.json"], "evidence_index": {"sha256": "1" * 64}}
        initial = LEDGER.map_projection(mapping)
        mapping["evidence_index"]["sha256"] = "2" * 64
        self.assertEqual(LEDGER.map_projection(mapping), initial)
        mapping["records"][0]["ranges"] = [{"start": 0, "end_exclusive": 2}]
        self.assertNotEqual(LEDGER.map_projection(mapping), initial)

    def test_selected_complete_current_report_can_be_explicitly_replaced(self):
        path = self.report()
        LEDGER.update(self.out, self.args(suite=[f"new_suite={path}:cases"],
                                        input=["current_original_report=" + path]))
        self.report(cases=7)
        with self.assertRaisesRegex(ValueError, "immutable selected input"):
            LEDGER.update(self.out, self.args())
        replaced = LEDGER.update(self.out, self.args(report=[path]))
        self.assertEqual(replaced["selected_instruction_cases"], 10)
        index = json.loads((self.out / "index.json").read_text())
        current = next(r for r in index["reports"] if r["original_report"]["path"] == path)
        self.assertTrue(current["original_report"]["included"])
        self.assertFalse(index["superseded_reports"][0]["original_report"]["included"])
        self.assertTrue(LEDGER.verify(self.out)["passed"])

    def test_explicit_generated_output_omission_is_not_a_hash_match(self):
        name = "build/pwrgoal/scorer-variants/animations.json"
        artifact = self.root / name
        artifact.parent.mkdir(parents=True)
        artifact.write_text('{"generated":true}\n')
        path = self.report(source_hashes={"logic/recovered_example.c": LEDGER.sha(self.source),
                                         name: LEDGER.sha(artifact)})
        LEDGER.update(self.out, self.args(report=[path]))
        artifact.unlink()
        result = LEDGER.verify(self.out)
        self.assertTrue(result["passed"])
        omitted = result["omitted_generated_artifact_bindings"]
        self.assertEqual(len(omitted), 1)
        self.assertFalse(omitted[0]["current_hash_checked"])
        self.assertIsNone(omitted[0]["current_hash_match"])
        artifact.write_text('{"changed":true}\n')
        self.assertFalse(LEDGER.verify(self.out)["passed"])

    def test_selected_generated_input_and_code_are_still_required(self):
        name = "build/pwrgoal/scorer-variants/animations.json"
        artifact = self.root / name
        artifact.parent.mkdir(parents=True)
        artifact.write_text('{"generated":true}\n')
        path = self.report(source_hashes={"logic/recovered_example.c": LEDGER.sha(self.source),
                                         name: LEDGER.sha(artifact)})
        LEDGER.update(self.out, self.args(report=[path], input=["explicit_test_input=" + name]))
        artifact.unlink()
        result = LEDGER.verify(self.out)
        self.assertFalse(result["passed"])
        self.assertEqual(result["omitted_generated_artifact_bindings"], [])
        artifact.write_text('{"generated":true}\n')
        self.source.write_text('unrecorded code change\n')
        self.assertFalse(LEDGER.verify(self.out)["passed"])


if __name__ == "__main__":
    unittest.main()
