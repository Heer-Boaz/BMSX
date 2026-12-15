#!/usr/bin/env python3
"""Verify an extracted Power Goal handoff using the Python standard library.

Default: check the whole-file manifest, required inputs and current evidence.
--smoke additionally builds and runs the actual native HTTP preview.
--archive extracts into a fresh temporary directory, clears analysis-library
search paths and performs the same checks there. No old workspace is needed.
No source or existing evidence report is rewritten by this program.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
IGNORED_PARTS = {'__pycache__', '.git', '.pytest_cache', '.venv', 'node_modules'}
IGNORED_SUFFIXES = {'.pyc', '.o', '.so'}


def sha(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def local(root, name):
    require(isinstance(name, str) and name and '\\' not in name, 'Invalid project-relative path')
    rel = PurePosixPath(name)
    require(not rel.is_absolute() and '..' not in rel.parts, 'Path escapes project: ' + name)
    target = root.joinpath(*rel.parts)
    require(target.resolve().is_relative_to(root.resolve()), 'Resolved path escapes project: ' + name)
    return target


def read(root, name):
    return json.loads(local(root, name).read_text())


def included(root, path):
    rel = path.relative_to(root)
    return (path.is_file() and not path.is_symlink() and
            not IGNORED_PARTS.intersection(rel.parts) and
            path.suffix not in IGNORED_SUFFIXES and not path.name.endswith(('.lock', '.lock~')) and
            rel.parts[:2] != ('build', 'native'))


def manifest_check(root):
    manifest = root / 'FILES.sha256'
    require(manifest.is_file(), 'FILES.sha256 is missing; use the complete packaged ZIP')
    expected = {}
    for line in manifest.read_text().splitlines():
        match = re.fullmatch(r'([a-f0-9]{64})  (.+)', line)
        require(match is not None, 'Malformed manifest line')
        digest, name = match.groups()
        require(name not in expected and name != 'FILES.sha256', 'Duplicate/self manifest entry: ' + name)
        local(root, name)
        expected[name] = digest
    require(expected, 'Empty manifest')
    bad, total_bytes = [], 0
    for name, digest in expected.items():
        path = local(root, name)
        if not path.is_file() or path.is_symlink():
            bad.append({'file': name, 'reason': 'missing or symlink'})
        else:
            total_bytes += path.stat().st_size
            if sha(path) != digest:
                bad.append({'file': name, 'reason': 'SHA256 differs'})
    actual = {p.relative_to(root).as_posix() for p in root.rglob('*')
              if included(root, p) and p.name != 'FILES.sha256'}
    extra = sorted(actual - expected.keys())
    require(not bad, 'Manifest failures: ' + json.dumps(bad[:30]))
    require(not extra, 'Unlisted project files: ' + json.dumps(extra[:30]))
    return {'files_checked': len(expected), 'bytes_checked': total_bytes,
            'manifest_sha256': sha(manifest), 'missing_or_changed': 0, 'unlisted_files': 0}


def handoff_check(root, handoff):
    for name in handoff['required_files']:
        require(local(root, name).is_file(), 'Required resume input missing: ' + name)
    for name, digest in handoff['proof_files_sha256'].items():
        require(sha(local(root, name)) == digest, 'Evidence/document changed after handoff: ' + name)
    database = root / 'build/ghidra-project/PowerGoal.rep'
    require(database.is_dir() and any(p.is_file() for p in database.rglob('*')), 'Ghidra .rep database is missing')
    source_files = sorted(p.relative_to(root).as_posix() for p in (root / 'logic').glob('recovered_*.c'))
    require(source_files == handoff['core_sources'], 'Core-source inventory changed after handoff')
    recorded = read(root, 'build/pwrgoal/team-host/validation.json')['integration_timelines']
    require(len(recorded) == len(handoff['team_scenarios']), 'Team scenario inventory differs from its receipt')
    for row, scenario in zip(recorded, handoff['team_scenarios']):
        for key in ('name', 'input_held_mask', 'updates', 'kickoffs_completed', 'contacts', 'shots',
                    'selection_changes', 'outcome_id', 'outcome', 'match_state', 'boundary_kind',
                    'terminal_frozen_after_eight_updates'):
            require(scenario[key] == row[key], 'Team handoff field differs from its receipt: ' + row['name'] + '/' + key)
        require(scenario['terminal_frozen_after_eight_updates'] is True or
                (scenario['boundary_kind'] == 'camera_and_result_wait' and row.get('original_wait_preserved') is True),
                'No measured terminal freeze or original wait: ' + row['name'])
        for target, source in (('external_entry', 'last_external'), ('external_actor', 'external_actor')):
            expected = f'0x{row[source]:06x}' if row[source] else None
            require(scenario[target] == expected, 'Team boundary address differs: ' + row['name'] + '/' + target)
        if scenario['boundary_kind'] == 'out_of_play_restart':
            require(scenario['outcome_id'] == 3 and scenario['outcome'] == 'out' and scenario['match_state'] == 4 and
                    scenario['external_entry'] is None and scenario['external_actor'] is None,
                    'Out-of-play boundary must not invent an external routine or actor')
        elif scenario['boundary_kind'] == 'camera_and_result_wait':
            require(scenario['outcome_id'] == 1 and scenario['outcome'] == 'goal' and scenario['match_state'] == 2 and
                    scenario['external_entry'] is None and scenario['external_actor'] is None and
                    scenario['terminal_frozen_after_eight_updates'] is False,
                    'Original goal wait must not be classified as a terminal stop')
        else:
            require(scenario['boundary_kind'] == 'external_entry' and scenario['outcome_id'] == 4 and
                    scenario['outcome'] == 'external' and scenario['external_entry'] and scenario['external_actor'],
                    'Unclassified team boundary')
    boundaries = [{key: row[key] for key in ('name', 'input_held_mask', 'updates', 'boundary_kind',
                                           'outcome_id', 'outcome', 'match_state', 'external_entry', 'external_actor')}
                  for row in handoff['team_scenarios']]
    require(handoff['next_work']['actual_reached_boundaries'] == boundaries,
            'Next-work inventory lost a measured routine or match-outcome boundary')
    return {'required_files': len(handoff['required_files']),
            'proof_files': len(handoff['proof_files_sha256']), 'core_modules': len(source_files),
            'team_boundary_records_checked': len(boundaries),
            'previous_chat_required': handoff['previous_chat_required']}


def rom_check(root, handoff):
    program = handoff['original_program']
    path = local(root, program['file'])
    require(path.stat().st_size == program['size_bytes'], 'Main-CPU image length differs')
    require(sha(path) == program['sha256'], 'Main-CPU image hash differs')
    audit = read(root, program['ROM_audit'])
    require(audit['valid'] and audit['verified'] == audit['required'], 'ROM audit is incomplete')
    with zipfile.ZipFile(local(root, program['original_archive'])) as archive:
        for entry in audit['files']:
            raw = archive.read(entry['file'])
            require(len(raw) == entry['actual']['size'], 'ROM chip length differs: ' + entry['file'])
            require(hashlib.sha256(raw).hexdigest() == entry['actual']['sha256'], 'ROM chip hash differs: ' + entry['file'])
    regions = read(root, 'build/pwrgoal/regions/regions.json')
    for region in regions:
        file = local(root, 'build/pwrgoal/regions/' + region['file'])
        require(file.stat().st_size == region['file_size'], 'Decoded region length differs: ' + region['region'])
        require(sha(file) == region['sha256'], 'Decoded region hash differs: ' + region['region'])
    return {'ROM_chips_checked': len(audit['files']), 'decoded_regions_checked': len(regions),
            'program_sha256': program['sha256']}


def capture_check(root, handoff):
    recordings = handoff['capture_recordings']
    require(recordings, 'Capture provenance inventory is missing')
    files = 0
    for item in recordings:
        path = local(root, item['run'])
        require(sha(path) == item['run_sha256'], 'Capture record changed: ' + item['run'])
        recording = json.loads(path.read_text())
        require(not str(recording.get('kind', '')).startswith('native_'),
                'Native host fixture incorrectly classified as original capture: ' + item['run'])
        hashes = recording['sha256']
        require(len(hashes) == item['files_checked'], 'Capture file count changed: ' + item['run'])
        intervals = len(recording['intervals']) if isinstance(recording.get('intervals'), list) else None
        require(intervals == item['intervals'], 'Capture interval count changed: ' + item['run'])
        for name, digest in hashes.items():
            relative = (PurePosixPath(item['run']).parent / name).as_posix()
            require(sha(local(root, relative)) == digest, 'Capture input differs from its original receipt: ' + relative)
            files += 1
    return {'capture_sets_checked': len(recordings), 'original_capture_file_hashes_checked': files,
            'recordings': [{'run': item['run'], 'intervals': item['intervals'], 'files_checked': item['files_checked']}
                           for item in recordings]}


def native_fixture_check(root, handoff):
    fixtures = handoff['native_host_fixtures']
    files = 0
    for item in fixtures:
        require(item['original_MAME_evidence'] is False, 'Native fixture must not claim original MAME evidence')
        path = local(root, item['record'])
        require(sha(path) == item['record_sha256'], 'Native fixture record changed: ' + item['record'])
        recording = json.loads(path.read_text())
        require(item['files_hash_field'] in ('sha256', 'files'), 'Unknown fixture hash field')
        hashes = recording[item['files_hash_field']]
        label = recording['kind'] if item['files_hash_field'] == 'sha256' else recording['provenance']
        require(label == item['label'] and 'native' in label.lower(), 'Native fixture provenance label changed')
        require(len(hashes) == item['files_checked'], 'Native fixture file count changed')
        for name, digest in hashes.items():
            target = path.parent / name
            require(target.resolve().is_relative_to(path.parent.resolve()), 'Native fixture path escapes directory')
            relative = target.relative_to(root).as_posix()
            require(sha(local(root, relative)) == digest, 'Native fixture input changed: ' + relative)
            files += 1
    return {'native_fixture_sets_checked': len(fixtures), 'native_fixture_file_hashes_checked': files,
            'original_MAME_evidence': False,
            'records': [{'record': item['record'], 'files_checked': item['files_checked'], 'label': item['label']}
                        for item in fixtures]}


def evidence_check(root, handoff):
    audit = read(root, handoff['assembly']['source_audit'])
    require(audit['all_recorded_source_hashes_current'] and audit['all_reports_have_source_hashes'], 'Source audit is not current')
    sources = 0
    for report in audit['reports']:
        require(report['status'] == 'current', 'Uncurrent source report: ' + report['report'])
        require(sha(local(root, report['report'])) == report['report_sha256'], 'Report changed after audit: ' + report['report'])
        for item in report['checked_sources']:
            require(sha(local(root, item['source'])) == item['expected'], 'Stale source evidence: ' + item['source'])
            sources += 1
    summary = read(root, 'build/validation-summary.json')
    require(summary['milestone'] == handoff['milestone'], 'Handoff milestone differs from summary')
    require(summary['total_original_instruction_comparison_cases'] == handoff['counts']['original_instruction_comparison_cases'], 'Case total differs from handoff')
    assembly = read(root, 'build/pwrgoal/assembly/validation.json')
    require(assembly['passed'] and not assembly['unmapped_public_functions'] and not assembly['pending_maps'], 'Assembly export is incomplete')
    require(assembly['mapped_records'] == handoff['counts']['assembly_records'], 'Assembly count differs from handoff')
    viewer = read(root, 'build/pwrgoal/assembly/viewer-validation.json')
    require(viewer['passed'], 'Assembly viewer has no passing receipt')
    require(sha(local(root, viewer['generated_html'])) == viewer['generated_html_sha256'], 'Viewer changed after its check')
    require(sha(root / 'tools/assembly_viewer.html') == viewer['viewer_template_sha256'], 'Viewer template changed after its check')
    rows = read(root, handoff['assembly']['map'])['records']
    program = local(root, handoff['original_program']['file']).read_bytes()
    intervals = 0
    for row in rows:
        require(sha(local(root, row['c_source'])) == row['c_source_sha256'], 'Stale ASM/C mapping: ' + row['id'])
        for span in row['ranges'] + row['tables']:
            raw = program[span['start']:span['end_exclusive']]
            require(len(raw) == span['byte_count'] and hashlib.sha256(raw).hexdigest() == span['sha256'], 'ROM interval differs: ' + row['id'])
            intervals += 1
    disassembler = read(root, 'build/pwrgoal/assembly/disassembler-receipt.json')
    require(disassembler['passed'], 'Original disassembly receipt failed')
    for name, digest in disassembler['files'].items():
        require(sha(local(root, 'build/pwrgoal/assembly/mame/' + name)) == digest, 'Original MAME listing changed: ' + name)
    return {'source_reports_checked': len(audit['reports']), 'source_references_rehashed': sources,
            'ASM_C_records_checked': len(rows), 'ROM_code_and_table_intervals_checked': intervals,
            'MAME_listings_checked': len(disassembler['files'])}


def environment(root):
    tools = {}
    for name, args in (('make', ['--version']), ('cc', ['--version']), ('node', ['--version'])):
        exe = shutil.which(name)
        version = None
        if exe:
            try:
                result = subprocess.run([exe, *args], cwd=root, capture_output=True, text=True, timeout=10)
                version = (result.stdout or result.stderr).splitlines()[0]
            except (OSError, subprocess.SubprocessError, IndexError):
                pass
        tools[name] = {'available': bool(exe), 'version': version}
    packages = {}
    for name in ('capstone', 'unicorn'):
        try:
            packages[name] = importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            packages[name] = None
    canvas = None
    if tools['node']['available']:
        result = subprocess.run(['node', '-p', "require('@napi-rs/canvas/package.json').version"], cwd=root,
                                capture_output=True, text=True, timeout=10)
        if result.returncode == 0:
            canvas = result.stdout.strip()
    return {'python': sys.version.split()[0], 'tools': tools, 'analysis_python_packages': packages,
            'canvas_package_version': canvas, 'mame_on_PATH': bool(shutil.which('mame')),
            'installation_reference': 'docs/handoff.md',
            'missing_analysis_tools_do_not_invalidate_saved_evidence': True}


def smoke(root):
    require(shutil.which('make') and shutil.which('cc'), '--smoke needs make and a C11 compiler on PATH')
    child_env = os.environ.copy()
    # This run checks native recovery without the old analysis dependency dirs.
    for name in ('PYTHONPATH', 'NODE_PATH', 'LD_LIBRARY_PATH'):
        child_env.pop(name, None)
    compiled = subprocess.run(['make', '-s', 'all', 'preview'], cwd=root, env=child_env,
                              capture_output=True, text=True, timeout=120)
    require(compiled.returncode == 0, 'Native build failed: ' + (compiled.stdout + compiled.stderr)[-6000:])
    requests = 0
    with tempfile.TemporaryDirectory(prefix='powergoal-http-check-') as tmp:
        log_path = Path(tmp) / 'server.log'
        with log_path.open('w') as log:
            server = subprocess.Popen([sys.executable, 'scripts/play_pilot.py', '--mode', 'team', '--port', '0'],
                                      cwd=root, env=child_env, stdout=log, stderr=subprocess.STDOUT)
            try:
                url = None
                for _ in range(300):
                    text = log_path.read_text(errors='replace')
                    match = re.search(r'http://127\.0\.0\.1:(\d+)', text)
                    if match:
                        url = match.group(0)
                        break
                    require(server.poll() is None, 'Native HTTP server exited: ' + text[-6000:])
                    time.sleep(0.1)
                require(url, 'Native HTTP server did not start in 30 seconds')

                def request(path, payload=None):
                    nonlocal requests
                    data = None if payload is None else json.dumps(payload).encode()
                    req = urllib.request.Request(url + path, data=data,
                                                 headers={'Content-Type': 'application/json'} if data else {})
                    try:
                        with urllib.request.urlopen(req, timeout=10) as response:
                            raw = response.read()
                    except urllib.error.HTTPError as error:
                        raise RuntimeError('HTTP delivery failed for ' + path + ': ' + str(error)) from error
                    requests += 1
                    return raw

                def json_request(path, payload=None):
                    return json.loads(request(path, payload))

                config = json_request('/api/config')
                state = config['state']
                require(state['mode'] == 'team' and state['tick'] == 0, 'Unexpected initial team state')
                require(len(state['roster']) == 22 and len({r['address'] for r in state['roster']}) == 22, 'Incomplete team roster')
                for page in ('/', '/START-HIER.html', '/build/pwrgoal/assembly/index.html'):
                    require(b'<html' in request(page).lower(), 'HTML page missing: ' + page)

                # Enumerate the runtime image contract used by the actual client.
                # Atlas manifests also contain module-relative gallery/source
                # metadata; those are not runtime URLs under the atlas base.
                # Their real packaged files remain covered by FILES.sha256.
                assets = {config['asset_base'] + row['atlas']
                          for row in config['atlas']['graphics'].values()}
                assets.add(config['asset_base'] + config['atlas']['ball']['file'])
                for key in ('keeper_atlas', 'match_atlas', 'ai_atlas'):
                    base = config[key.replace('_atlas', '_asset_base')]
                    for variant in config[key]['render_variants'].values():
                        assets.update(base + row['atlas'] for row in variant['graphics'].values())
                for path in sorted(assets):
                    require(request(path).startswith(b'\x89PNG\r\n\x1a\n'), 'Invalid PNG delivery: ' + path)
                audio = next(iter(config['audio'].values()), None)
                require(audio is not None and request(audio).startswith(b'RIFF'), 'Audio preview source is unavailable')
                for _ in range(5):
                    state = json_request('/api/step', {'frames': 8, 'controls': {}})
                require(state['tick'] == 40 and state['team']['kickoffs_completed'] == 1, 'Recovered kickoff did not complete at update40')
                require(not state['external_entry'] and not state['notice'], 'Unexpected kickoff boundary or missing asset')
                kickoff = {'tick': state['tick'], 'actor_count': len(state['roster']),
                           'kickoffs_completed': state['team']['kickoffs_completed'],
                           'contacts': state['contacts'], 'external_entry': state['external_entry']}
                checkpoints = []
                team_receipt = read(root, 'build/pwrgoal/team-host/validation.json')

                def terminal(value):
                    return bool(value['external_entry']) or value['outcome'] in ('out', 'external')

                for expected in team_receipt['integration_timelines']:
                    held = expected.get('input_held_mask')
                    require(type(held) is int and 0 <= held < 32, 'Scenario lacks a usable recorded input mask: ' + expected['name'])
                    controls = {key: bool(held & bit) for key, bit in
                                (('up', 1), ('down', 2), ('left', 4), ('right', 8), ('kick', 16))}
                    state = json_request('/api/reset', {'mode': 'team'})
                    waiting = expected['boundary_kind'] == 'camera_and_result_wait'
                    target_updates = expected['updates'] + (0 if waiting else 1)
                    # A routine boundary can occur in an attempted update;
                    # a completed ball/outcome update can instead stop play
                    # without any external routine or actor address.
                    for _ in range((expected['updates'] + 7) // 8 + 3):
                        if terminal(state) or (waiting and state['tick'] == target_updates):
                            break
                        remaining = target_updates - state['tick']
                        require(remaining > 0, 'Scenario ran beyond its recorded checkpoint: ' + expected['name'])
                        before = state['tick']
                        state = json_request('/api/step', {'frames': min(8, remaining), 'controls': controls})
                        require(state['tick'] > before or terminal(state), 'Scenario made no progress: ' + expected['name'])
                    actual = {'updates': state['tick'], 'last_external': state['external_entry'],
                              'external_actor': state['team']['external_actor'],
                              'shots': state['shots'], 'contacts': state['contacts'],
                              'selection_changes': state['team']['selection_changes'],
                              'kickoffs_completed': state['team']['kickoffs_completed'],
                              'outcome_id': ('playing', 'goal', 'saved', 'out', 'external').index(state['outcome']),
                              'outcome': state['outcome'], 'match_state': state['match_state'],
                              'boundary_kind': 'external_entry' if state['external_entry'] else
                                               'out_of_play_restart' if state['outcome'] == 'out' else
                                               'camera_and_result_wait' if state['goal']['camera_wait'] and state['goal']['result_word'] else 'none'}
                    require(all(actual[key] == expected[key] for key in actual),
                            'Packaged team checkpoint differs: ' + expected['name'] + ' ' + json.dumps(actual))
                    require(waiting or (terminal(state) and expected.get('terminal_frozen_after_eight_updates') is True),
                            'Recorded team checkpoint is not a measured boundary or original wait')
                    # The API clears the transient sound-event batch on every
                    # advance. All persistent gameplay and rendered snapshot
                    # fields must remain unchanged after eight more updates.
                    frozen = {key: value for key, value in state.items() if key != 'sound_events'}
                    state = json_request('/api/step', {'frames': 8, 'controls': controls})
                    if waiting:
                        require(state['tick'] == actual['updates'] + 8 and state['goal']['camera_wait'] and
                                state['goal']['result_word'] == 0x304 and state['goal']['arrivals'] == 0 and
                                state['score'] == [0, 1] and state['flow']['can_continue'] and not state['external_entry'],
                                'Original goal wait was replaced by fabricated readiness')
                        skip_tick = state['tick']
                        state = json_request('/api/continue', {})
                        for _ in range(32):
                            if state['team']['kickoffs_completed'] == 2:
                                break
                            remaining = skip_tick + 220 - state['tick']
                            require(remaining > 0, 'Full team kickoff did not complete')
                            state = json_request('/api/step', {'frames': min(8, remaining), 'controls': {}})
                        require(state['tick'] == skip_tick + 220 and state['team']['kickoffs_completed'] == 2 and
                                not state['external_entry'] and not state['notice'] and state['score'] == [0, 1] and
                                state['outcome'] == 'playing' and state['goal']['result_word'] == 0x304,
                                'Registered skip did not reproduce the full second kickoff')
                        actual['original_wait_preserved_after_eight_updates'] = True
                        actual['registered_skip_second_kickoff'] = {'skip_tick': skip_tick, 'completed_tick': state['tick']}
                    else:
                        require({key: value for key, value in state.items() if key != 'sound_events'} == frozen,
                                'Terminal state advanced after eight extra updates: ' + expected['name'])
                    actual['terminal_frozen_after_eight_updates'] = not waiting
                    if held == 0 and expected['boundary_kind'] == 'external_entry':
                        require(not state['flow']['skipped'] and state['goal']['arrivals'] == 21 and
                                state['goal']['result_word'] == 0 and state['goal']['result_tasks']['active_mask'] == 0 and
                                state['goal']['result_tasks']['accepted_callbacks'] == 2 and
                                state['goal']['result_tasks']['completed_queue_jobs'] == 111 and
                                state['camera']['settle_completions'] == 1 and
                                state['team']['kickoffs_completed'] == 2 and state['score'] == [0, 1],
                                'Automatic goal/result/camera/kickoff path did not complete in the restored project')
                        actual['automatic_goal_and_second_kickoff_without_skip'] = True
                    checkpoints.append({'name': expected['name'], 'input_held_mask': held,
                                        **actual, 'matches_packaged_receipt': True})
                # The automatic route and the real registered skip are distinct
                # contracts. Exercise skip separately, without changing RAM.
                state = json_request('/api/reset', {'mode': 'team'})
                while state['tick'] < 3000:
                    state = json_request('/api/step', {'frames': min(8, 3000-state['tick']), 'controls': {}})
                    require(not state['external_entry'] and not state['notice'], 'Skip setup stopped or lacks an asset')
                require(state['flow']['can_continue'] and state['goal']['result_word'] == 0x304,
                        'Real result/skip registration unavailable at3000')
                state = json_request('/api/continue', {})
                require(state['tick'] == 3000 and state['flow']['skipped'], 'Skip changed the current tick')
                while state['tick'] < 3220:
                    state = json_request('/api/step', {'frames': min(8, 3220-state['tick']), 'controls': {}})
                    require(not state['external_entry'] and not state['notice'], 'Skipped goal reached an unknown entry')
                require(state['team']['kickoffs_completed'] == 2 and state['outcome'] == 'playing' and
                        state['score'] == [0, 1] and state['goal']['result_word'] == 0x304 and
                        state['goal']['result_tasks']['active_mask'] == 0,
                        'Registered skip did not kill the result tasks and finish its genuine second kickoff')
                skip = {'requested_after_update': 3000, 'full_kickoff_return_update': 3220,
                        'result_tasks_killed_without_fabricated_clear': True, 'score': state['score']}
                modes = ['practice', 'keeper', 'keeper_kick', 'open_goal', 'team']
                for mode in modes:
                    state = json_request('/api/reset', {'mode': mode})
                    require(state['mode'] == mode and state['tick'] == 0 and not state['external_entry'], 'Reset failed: ' + mode)
                return {'native_build': 'passed', 'HTTP_preview': 'passed', 'HTTP_requests': requests,
                        'PNG_assets_delivered': len(assets), 'audio_source_delivered': True,
                        'kickoff': kickoff, 'team_checkpoints': checkpoints, 'registered_goal_skip': skip, 'reset_modes': modes,
                        'old_analysis_search_paths_removed': ['PYTHONPATH', 'NODE_PATH', 'LD_LIBRARY_PATH'],
                        'scope': 'Archive recovery/build/HTTP/assets/40-update kickoff, complete recorded team checkpoints including automatic goal/camera/result/second kickoff, separate real registered skip through its complete second kickoff, eight-update external-boundary freeze and reset smoke. This does not replace original-instruction, browser-engine, audio-playback or full-match tests.'}
            finally:
                server.terminate()
                try:
                    server.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait()


def checker_check(root):
    actual = sha(root / 'scripts/check_handoff.py')
    require(actual == sha(Path(__file__)), 'Use the checker bundled with this archive')
    return {'sha256': actual}


def verify(root, *, check_manifest=True, run_smoke=False):
    root = root.resolve()
    checks = []

    def check(name, operation):
        try:
            details = operation()
            checks.append({'name': name, 'passed': True, **details})
            return True
        except Exception as error:
            checks.append({'name': name, 'passed': False, 'error': str(error)})
            return False

    if check_manifest:
        check('whole_archive_file_manifest', lambda: manifest_check(root))
    check('checker_matches_delivered_source', lambda: checker_check(root))
    handoff = None
    try:
        handoff = read(root, 'HANDOFF.json')
    except Exception as error:
        checks.append({'name': 'handoff_present', 'passed': False, 'error': str(error)})
    if handoff:
        check('required_resume_material_and_proof_versions', lambda: handoff_check(root, handoff))
        check('original_ROM_and_decoded_regions', lambda: rom_check(root, handoff))
        check('original_capture_provenance', lambda: capture_check(root, handoff))
        check('native_host_fixture_provenance', lambda: native_fixture_check(root, handoff))
        check('source_report_and_assembly_integrity', lambda: evidence_check(root, handoff))
    if run_smoke and all(row['passed'] for row in checks):
        check('native_recovery_smoke', lambda: smoke(root))
    elif run_smoke:
        checks.append({'name': 'native_recovery_smoke', 'passed': False, 'error': 'Not run because integrity checks failed'})
    return {'passed': bool(checks) and all(row['passed'] for row in checks),
            'method': 'Standard-library integrity checks over delivered bytes and recorded evidence; optional actual native build and HTTP server.',
            'manifest_checked': check_manifest, 'checks': checks,
            'environment': environment(root),
            'does_not_rerun_original_instruction_suites': True}


def archive_check(archive_path, run_smoke):
    require(archive_path.is_file(), 'Archive does not exist')
    archive_hash = sha(archive_path)
    with tempfile.TemporaryDirectory(prefix='powergoal-fresh-archive-') as tmp:
        target = Path(tmp)
        with zipfile.ZipFile(archive_path) as archive:
            names = set()
            for entry in archive.infolist():
                require(entry.filename not in names, 'Duplicate ZIP member: ' + entry.filename)
                names.add(entry.filename)
                local(target, entry.filename)
                require(not stat.S_ISLNK(entry.external_attr >> 16), 'ZIP symlink is not accepted: ' + entry.filename)
            require(archive.testzip() is None, 'ZIP CRC check failed')
            archive.extractall(target)
        roots = [p.parent for p in target.glob('*/HANDOFF.json')]
        if (target / 'HANDOFF.json').is_file():
            roots.append(target)
        require(len(roots) == 1, 'Expected one project root with HANDOFF.json')
        result = verify(roots[0], run_smoke=run_smoke)
        result['fresh_extraction'] = {'performed': True, 'archive': archive_path.name,
                                      'archive_sha256': archive_hash, 'archive_bytes': archive_path.stat().st_size,
                                      'ZIP_members': len(names), 'temporary_directory_removed_after_check': True,
                                      'original_workspace_files_used_by_smoke': False}
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT, help='Extracted project root')
    parser.add_argument('--archive', type=Path, help='Extract and check this ZIP in a fresh temporary directory')
    parser.add_argument('--smoke', action='store_true', help='Build and run the actual native HTTP preview after integrity checks')
    parser.add_argument('--content-only', action='store_true', help='Check a prepared working tree before FILES.sha256 is regenerated')
    parser.add_argument('--out', type=Path, help='Write a JSON receipt outside the project, in addition to stdout')
    args = parser.parse_args()
    output = None
    try:
        require(not (args.archive and args.content_only), '--archive always checks its manifest')
        if args.out:
            require(not args.out.resolve().is_relative_to(args.root.resolve()), 'Write the receipt outside the project to preserve its manifest')
            require(not args.archive or args.out.resolve() != args.archive.resolve(), 'Receipt cannot replace its input archive')
            output = args.out
        result = (archive_check(args.archive.resolve(), args.smoke) if args.archive else
                  verify(args.root, check_manifest=not args.content_only, run_smoke=args.smoke))
    except Exception as error:
        result = {'passed': False, 'error': str(error)}
    if output:
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps(result, indent=2, ensure_ascii=False))
    raise SystemExit(0 if result['passed'] else 1)


if __name__ == '__main__':
    main()
