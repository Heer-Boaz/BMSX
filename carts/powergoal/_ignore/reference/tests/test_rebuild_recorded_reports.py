"""Tiny temporary-file checks for retained proof; no ROM/export/install runs."""
import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

SPEC = importlib.util.spec_from_file_location(
    'rebuild_recorded_report_tests',
    Path(__file__).resolve().parents[1] / 'scripts/rebuild_from_rom.py')
RUNNER = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = RUNNER  # dataclass type lookup during module load
SPEC.loader.exec_module(RUNNER)


def digest(data):
    return hashlib.sha256(data).hexdigest()


class RetainedReportTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.ledger = self.root / 'evidence/inputs.json'
        self.ledger.parent.mkdir()
        self.items = []

    def record(self, name='build/pwrgoal/example/validation.json', data=b'{"original": true}\n'):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        self.items.append({'category': 'current_original_report', 'path': name,
                           'bytes': len(data), 'sha256': digest(data)})
        self.write_ledger()
        return name, path, data

    def write_ledger(self):
        self.ledger.write_text(json.dumps({'inputs': self.items}) + '\n')

    def test_reads_only_explicit_selected_reports_and_checks_original_identity(self):
        name, path, original = self.record()
        self.items.append({'category': 'unrelated_asset', 'path': 'missing-large-tree.bin'})
        self.write_ledger()
        self.assertEqual(RUNNER.retained_report_bytes(self.root), {name: original})
        path.write_bytes(b'changed original')
        with self.assertRaisesRegex(ValueError, 'already differs'):
            RUNNER.retained_report_bytes(self.root)

    def test_unchanged_report_has_no_writes_or_rebuilt_tree(self):
        _, path, _ = self.record()
        records = RUNNER.retained_report_bytes(self.root)
        timestamp = path.stat().st_mtime_ns
        self.assertEqual(RUNNER.restore_recorded_reports(records, 'example', self.root), [])
        self.assertEqual(path.stat().st_mtime_ns, timestamp)
        self.assertFalse((self.root / 'build/rebuilt-evidence').exists())

    def test_replacements_are_archived_exactly_and_ledger_stays_unchanged(self):
        name, path, original = self.record()
        records = RUNNER.retained_report_bytes(self.root)
        ledger_bytes = self.ledger.read_bytes()
        outputs = []
        for generated in (b'{"new": 1}\n', b'{"new": 2}\n'):
            path.write_bytes(generated)
            result = RUNNER.restore_recorded_reports(records, 'example', self.root)
            self.assertEqual(path.read_bytes(), original)
            self.assertEqual(self.ledger.read_bytes(), ledger_bytes)
            self.assertEqual(len(result), 1)
            row = result[0]
            self.assertEqual(row['original'], name)
            self.assertTrue(row['recorded_bytes_restored'])
            self.assertTrue(row['new_result_not_imported_into_evidence_ledger'])
            self.assertFalse(row['new_output_was_missing'])
            self.assertEqual(row['new_sha256'], digest(generated))
            self.assertEqual((self.root / row['new_report']).read_bytes(), generated)
            outputs.append(row['new_report'])
        self.assertNotEqual(*outputs)

    def test_deleted_report_is_restored_and_missing_output_is_explicit(self):
        _, path, original = self.record()
        records = RUNNER.retained_report_bytes(self.root)
        path.unlink()
        result = RUNNER.restore_recorded_reports(records, 'example', self.root)
        self.assertEqual(path.read_bytes(), original)
        self.assertTrue(result[0]['new_output_was_missing'])
        self.assertTrue(result[0]['recorded_bytes_restored'])
        self.assertNotIn('new_report', result[0])

    def test_archive_path_failure_still_restores_every_original(self):
        first = self.record()
        second = self.record('build/pwrgoal/second/validation.json', b'second recorded proof\n')
        records = RUNNER.retained_report_bytes(self.root)
        for _, path, _ in (first, second):
            path.write_bytes(b'new incomplete result\n')
        # Portable deterministic archive failure, even when tests run as root.
        (self.root / 'build/rebuilt-evidence').write_bytes(b'not a directory\n')
        with self.assertRaisesRegex(RuntimeError, 'archive'):
            RUNNER.restore_recorded_reports(records, 'example', self.root)
        for _, path, original in (first, second):
            self.assertEqual(path.read_bytes(), original)

    def test_restore_failure_is_reported_but_does_not_skip_other_originals(self):
        first = self.record()
        second = self.record('build/pwrgoal/second/validation.json', b'second recorded proof\n')
        records = RUNNER.retained_report_bytes(self.root)
        for _, path, _ in (first, second):
            path.write_bytes(b'new result\n')
        real_write = Path.write_bytes

        def fail_first_restore(path, value):
            if path == first[1] and value == first[2]:
                raise OSError('simulated original restore failure')
            return real_write(path, value)

        with mock.patch.object(Path, 'write_bytes', fail_first_restore):
            with self.assertRaisesRegex(RuntimeError, 'restore.*simulated original restore failure'):
                RUNNER.restore_recorded_reports(records, 'example', self.root)
        self.assertEqual(second[1].read_bytes(), second[2])
        self.assertEqual(first[1].read_bytes(), b'new result\n')

    def test_main_finally_restores_after_exporter_failure_without_running_exporter(self):
        _, path, original = self.record()
        records = RUNNER.retained_report_bytes(self.root)
        real_restore = RUNNER.restore_recorded_reports
        step = RUNNER.Step('tiny-failing-export', 'Temporary test only', ['never-executed'], (), ())

        def fail_export(*args, **kwargs):
            path.write_bytes(b'partial exporter result\n')
            raise subprocess.CalledProcessError(9, ['never-executed'])

        with mock.patch.object(RUNNER, 'ROOT', self.root), \
             mock.patch.object(RUNNER, 'steps_for', return_value=[step]), \
             mock.patch.object(RUNNER, 'required_inputs', return_value=[]), \
             mock.patch.object(RUNNER, 'retained_report_bytes', return_value=records), \
             mock.patch.object(RUNNER, 'restore_recorded_reports',
                               side_effect=lambda values, name: real_restore(values, name, self.root)), \
             mock.patch.object(RUNNER.subprocess, 'run', side_effect=fail_export) as execute, \
             contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(subprocess.CalledProcessError):
                RUNNER.main(['--target', 'regions'])
        execute.assert_called_once()
        self.assertEqual(path.read_bytes(), original)
        receipt = json.loads((self.root / 'build/rebuild-from-rom.json').read_text())
        self.assertFalse(receipt['completed'])
        self.assertFalse(receipt['steps'][0]['completed'])
        archive = receipt['steps'][0]['separate_new_reports'][0]['new_report']
        self.assertEqual((self.root / archive).read_bytes(), b'partial exporter result\n')

    def test_plan_exposes_m18_steps_and_captures_without_creating_files(self):
        output = io.StringIO()
        before = set(self.root.rglob('*'))
        with mock.patch.object(RUNNER, 'ROOT', self.root), \
             mock.patch.object(RUNNER.subprocess, 'run', side_effect=AssertionError('Plan launched a process')), \
             contextlib.redirect_stdout(output):
            self.assertEqual(RUNNER.main(['--plan', '--target', 'all', '--install']), 0)
        self.assertEqual(set(self.root.rglob('*')), before)
        plan = json.loads(output.getvalue())
        self.assertTrue(plan['read_only'])
        names = [step['name'] for step in plan['steps']]
        self.assertLess(names.index('scorer-variants'), names.index('m18-assets'))
        self.assertLess(names.index('m18-assets'), names.index('native'))
        recipes = {item['name']: item for item in plan['later_capture_recipes_not_run']}
        self.assertIn('native-m18', recipes)
        self.assertIn('--timeout 240', ' '.join(recipes['scorer-fe08']['command']))


if __name__ == '__main__':
    unittest.main()
