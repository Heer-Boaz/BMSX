#!/usr/bin/env python3
"""Build the resumable project snapshot from the current, passing evidence.

Run after reports, documentation and assembly export are final, before packaging.
The output deliberately contains neither its own hash nor FILES.sha256, avoiding
a cycle with the package manifest. This does not rerun or relabel old tests.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from package_pilot import REQUIRED
from installation_evidence import verified_installation_sources

ROOT = Path(__file__).resolve().parents[1]
PROGRAM_SHA256 = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
DOCUMENTS = (
    'CONTINUE-HERE.md', 'AGENTS.md', 'README.md', 'RECONSTRUCTION.md',
    'docs/handoff.md', 'docs/next-steps.md', 'docs/assembly-map.md',
    'docs/team-host.md', 'docs/native-preview.md', 'docs/runtime-dispatch.md',
    'docs/ground-action.md', 'docs/keeper-deflect.md',
    'docs/player-reaction.md', 'docs/keeper-reaction.md',
    'docs/contact-action.md', 'docs/keeper-jump.md',
    'docs/keeper-approach.md',
    'docs/restart.md', 'docs/high-ball.md', 'docs/high-ball-captures.md',
    'docs/high-ball-animation.md',
    'docs/goal-actor.md', 'docs/keeper-state6.md', 'docs/goal-task-order.md', 'docs/goal-host.md',
    'docs/keeper-route.md', 'docs/field-action.md',
    'docs/front-ball.md', 'docs/official-contact.md', 'docs/next-scorer-context.md',
    'scripts/validate_front_ball.py', 'scripts/capture_front_ball.py',
    'scripts/validate_official_contact.py', 'scripts/capture_official_contact.py',
    'scripts/validate_m16_host.py', 'scripts/capture_native_m16_boundaries.py',
    'powergoal/m16_reaction_animations.py',
    'scripts/review_m16_reaction_assets.cjs',
    'tools/record_m16_canvas_review.py', 'tools/record_m16_gallery_review.py',
    'reference/native-m15-boundaries/README.md', 'reference/transfer-m15/README.md',
    'scripts/validate_keeper_route.py', 'scripts/capture_keeper_route.py',
    'scripts/validate_field_action.py', 'scripts/capture_field_action.py',
    'scripts/validate_m15_host.py', 'scripts/capture_native_m15_boundaries.py',
    'powergoal/field_action_animations.py', 'scripts/review_field_action_assets.cjs',
    'tools/record_m15_canvas_review.py', 'tools/record_m15_gallery_review.py',
    'reference/installation-m14/README.md', 'reference/native-m14-boundaries/README.md',
    'reference/transfer-m14/README.md', 'reference/reviews/graphics-m14/README.md',
    'docs/goal-animation.md',
    'docs/camera.md', 'docs/goal-result.md', 'docs/compact-transfer.md',
    'docs/installation.md', 'scripts/install_requirements.sh', 'scripts/install_requirements.py',
    'scripts/validate_install_requirements.py',
    'requirements-analysis.lock.txt', 'reference/tools/requirements-tools.json',
    'reference/tools/requirements-mame.json',
    'docs/ai-animation.md', 'docs/keeper-animation.md',
    'requirements-analysis.txt', 'reference/tools/ENVIRONMENT.json',
    'reference/tools/ghidra-12.2-application.properties',
    'reference/tools/java25-release.txt', 'reference/mame/SOURCES.json',
    'reference/audio-mame/SOURCES.json', 'ghidra/PowerGoalImport.java',
    'scripts/check_handoff.py', 'tools/build_handoff.py', 'tools/package_pilot.py',
    'tools/build_overview.py', 'tools/update_validation_summary.py',
    'tools/installation_evidence.py',
    'tools/package_compact.py', 'tools/restore_compact.py', 'tools/compact_deflate.py',
    'scripts/validate_compact_transfer.py', 'scripts/capture_native_m14_boundaries.py',
    'reference/native-m11-caller/README.md',
    'reference/native-m11-caller/reproduce.py',
    'reference/native-m11-caller/source-inventory.json',
    'reference/native-m12-boundaries/README.md',
    'reference/native-m12-boundaries/reproduce.py',
    'reference/native-m12-boundaries/probe.c',
    'reference/native-m12-boundaries/source-inventory.json',
)
REPORTS = (
    'build/validation-summary.json', 'build/unit-test-validation.json',
    'build/installation-validation.json',
    'build/installation/first-installation.json', 'build/installation/offline-repeat.json',
    'reference/tools/tool-download-validation.json',
    'reference/tools/mame-source-verification.json',
    'build/pwrgoal/rom-audit.json', 'build/pwrgoal/regions/regions.json',
    'build/pwrgoal/assembly/validation.json',
    'build/pwrgoal/assembly/catalog-audit.json',
    'build/pwrgoal/assembly/disassembler-receipt.json',
    'build/pwrgoal/assembly/viewer-validation.json',
    'build/pwrgoal/assembly/source-hash-audit.json',
    'build/pwrgoal/native-preview/validation.json',
    'build/pwrgoal/native-preview/client-validation.json',
    'build/pwrgoal/native-preview/canvas-review.json',
    'build/pwrgoal/team-host/validation.json',
    'build/pwrgoal/m16-host/validation.json',
    'build/pwrgoal/front-ball/validation.json',
    'build/pwrgoal/official-contact/validation.json',
    'build/pwrgoal/front-ball/animation-validation.json',
    'build/pwrgoal/front-ball/asset-review-validation.json',
    'build/pwrgoal/front-ball/visual-review.json',
    'build/pwrgoal/official-contact/animation-validation.json',
    'build/pwrgoal/official-contact/asset-review-validation.json',
    'build/pwrgoal/official-contact/visual-review.json',
    'reference/transfer-m15/workspace-restoration.json',
    'reference/transfer-m15/package-validation.json',
    'reference/tools/m16-tool-recovery.json',
    'build/pwrgoal/keeper-route/validation.json',
    'build/pwrgoal/field-action/validation.json',
    'build/pwrgoal/field-action/animation-validation.json',
    'build/pwrgoal/field-action/asset-review-validation.json',
    'build/pwrgoal/field-action/visual-review.json',
    'build/pwrgoal/ground-action/validation.json',
    'build/pwrgoal/keeper-deflect/validation.json',
    'build/pwrgoal/player-reaction/validation.json',
    'build/pwrgoal/keeper-reaction/validation.json',
    'build/pwrgoal/contact-action/validation.json',
    'build/pwrgoal/keeper-jump/validation.json',
    'build/pwrgoal/keeper-approach/validation.json',
    'build/pwrgoal/restart/validation.json',
    'build/pwrgoal/high-ball/validation.json',
    'build/pwrgoal/goal-actor/validation.json',
    'build/pwrgoal/camera/validation.json',
    'build/pwrgoal/goal-result/validation.json',
    'build/pwrgoal/keeper-state6/validation.json',
    'build/pwrgoal/goal-order/validation.json',
    'build/pwrgoal/ai-animations/goal-sequence-validation.json',
    'build/pwrgoal/ai-animations/goal-gallery-validation.json',
    'build/pwrgoal/keeper-animations/state6-sequence-validation.json',
    'build/pwrgoal/ai-animations/sequence-validation.json',
    'build/pwrgoal/ai-animations/restart-sequence-validation.json',
    'build/pwrgoal/ai-animations/high-ball-sequence-validation.json',
    'build/pwrgoal/keeper-animations/atlases/sequence-validation.json',
    'reference/native-m11-caller/reproduction-validation.json',
    'reference/native-m12-boundaries/reproduction-validation.json',
)


def sha(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def read(name: str):
    return json.loads((ROOT / name).read_text())


def require(condition, message):
    if not condition:
        raise ValueError(message)


def recording_inventory():
    """Keep original capture hashes separate from labelled native fixtures."""
    captures, fixtures, inputs = [], [], set()

    def checked_files(path, files):
        require(isinstance(files, dict) and files, 'Empty recording hash inventory: ' + str(path))
        for name, digest in files.items():
            target = path.parent / name
            require(target.resolve().is_relative_to(path.parent.resolve()), 'Recording path escapes directory: ' + name)
            require(target.is_file() and sha(target) == digest, 'Recording input changed: ' + str(target.relative_to(ROOT)))
            inputs.add(target.relative_to(ROOT).as_posix())

    paths = sorted([*(ROOT / 'captures').glob('*/run.json'),
                    *(ROOT / 'captures').glob('*/provenance.json')])
    for path in paths:
        recording = json.loads(path.read_text())
        if str(recording.get('kind', '')).startswith('native_'):
            checked_files(path, recording.get('sha256'))
            fixtures.append({'record': path.relative_to(ROOT).as_posix(), 'record_sha256': sha(path),
                             'files_hash_field': 'sha256', 'files_checked': len(recording['sha256']),
                             'label': recording['kind'],
                             'scope': recording.get('scope', recording.get('description')),
                             'original_MAME_evidence': False})
            continue
        if path.name == 'provenance.json':
            if not isinstance(recording.get('files'), dict):
                continue
            label = recording.get('provenance', '')
            require('native' in label.lower() and 'not original MAME capture' in label,
                    'Unclassified provenance inventory: ' + str(path.relative_to(ROOT)))
            checked_files(path, recording['files'])
            fixtures.append({'record': path.relative_to(ROOT).as_posix(), 'record_sha256': sha(path),
                             'files_hash_field': 'files', 'files_checked': len(recording['files']),
                             'label': label, 'scope': 'Saved native host state and source metadata; no independent original-game capture claim.',
                             'original_MAME_evidence': False})
            continue
        files = recording.get('sha256')
        if not isinstance(files, dict):
            continue
        checked_files(path, files)
        captures.append({'run': path.relative_to(ROOT).as_posix(), 'run_sha256': sha(path),
                         'files_checked': len(files),
                         'kind': recording.get('kind'),
                         'intervals': len(recording['intervals']) if isinstance(recording.get('intervals'), list) else None,
                         'complete': recording.get('complete')})
    return captures, fixtures, inputs


def build():
    summary = read(REPORTS[0])
    assembly = read('build/pwrgoal/assembly/validation.json')
    source_audit = read('build/pwrgoal/assembly/source-hash-audit.json')
    viewer = read('build/pwrgoal/assembly/viewer-validation.json')
    catalog = read('build/pwrgoal/assembly/catalog-audit.json')
    native = read('build/pwrgoal/native-preview/validation.json')
    client = read('build/pwrgoal/native-preview/client-validation.json')
    team = read('build/pwrgoal/team-host/validation.json')
    unit = read('build/unit-test-validation.json')
    rom = read('build/pwrgoal/rom-audit.json')
    installation = read('build/installation-validation.json')
    for label, good in (
        ('assembly export', assembly.get('passed')),
        ('assembly catalog', catalog.get('passed') and catalog.get('current_mame_byte_receipt')),
        ('viewer', viewer.get('passed')),
        ('source audit', source_audit.get('all_recorded_source_hashes_current') and source_audit.get('all_reports_have_source_hashes')),
        ('native host', native.get('passed')),
        ('client', client.get('passed')),
        ('team host', team.get('status') == 'passed' or team.get('passed')),
        ('unit tests', unit.get('successful')),
        ('ROM audit', rom.get('valid')),
        ('offline links', summary.get('offline_html_links', {}).get('passed')),
        ('dependency installation', installation.get('passed')),
    ):
        require(good, label + ' has no current passing receipt')
    require(not assembly['unmapped_public_functions'] and not assembly['pending_maps'], 'Assembly mapping is incomplete')
    require(sha(ROOT / viewer['generated_html']) == viewer['generated_html_sha256'], 'Viewer bytes changed after validation')
    require(sha(ROOT / 'tools/assembly_viewer.html') == viewer['viewer_template_sha256'], 'Viewer template changed after validation')
    require(sha(ROOT / 'build/pwrgoal/regions/maincpu.bin') == PROGRAM_SHA256, 'Unexpected main-CPU image')
    installation_sources = verified_installation_sources(ROOT, installation)

    # Capture-specific hashes predate this package. Checking them prevents a
    # changed old snapshot from becoming accepted just because a new archive
    # manifest was generated around it. The recorded file sets are dynamic.
    captures, fixtures, capture_inputs = recording_inventory()

    historical_prefix = 'reference/native-m11-caller/'
    historical = read(historical_prefix + 'reproduction-validation.json')
    inventory = read(historical_prefix + 'source-inventory.json')
    require(historical.get('passed') and historical['original_MC68020_cases_added'] == 0,
            'Historical native caller reproduction is not passing')
    require(sha(ROOT / historical_prefix / 'source-inventory.json') == historical['source_inventory_sha256'] and
            sha(ROOT / historical_prefix / 'reproduce.py') == historical['validator_sha256'],
            'Historical caller reproduction belongs to different sources')
    historical_inputs = set()
    for name, digest in inventory['files'].items():
        relative = historical_prefix + name
        require(sha(ROOT / relative) == digest, 'Historical source changed: ' + relative)
        historical_inputs.add(relative)
    for name, digest in historical['inputs_sha256'].items():
        require(sha(ROOT / name) == digest, 'Historical native replay input changed: ' + name)
        historical_inputs.add(name)

    m12_prefix = 'reference/native-m12-boundaries/'
    m12 = read(m12_prefix + 'reproduction-validation.json')
    m12_inventory = read(m12_prefix + 'source-inventory.json')
    require(m12.get('passed') and m12['original_MC68020_cases_added'] == 0,
            'Historical M12 native boundary reproduction is not passing')
    for name, key in (('source-inventory.json', 'source_inventory_sha256'),
                      ('reproduce.py', 'validator_sha256'), ('probe.c', 'probe_sha256')):
        require(sha(ROOT / m12_prefix / name) == m12[key], 'Historical M12 source changed: ' + name)
    for name, digest in m12_inventory['files'].items():
        relative = m12_prefix + name
        require(sha(ROOT / relative) == digest, 'Historical M12 source changed: ' + relative)
        historical_inputs.add(relative)
    for name, digest in m12['inputs_sha256'].items():
        require(sha(ROOT / name) == digest, 'Historical M12 replay input changed: ' + name)
        historical_inputs.add(name)

    # These are unchanged M13 reviews and their reviewed bytes, not passing
    # receipts for current M14 source. Keep the original review context and
    # check every archived image against its original recorded digest.
    m13_native_prefix = 'reference/reviews/native-m13/'
    m13_canvas = read(m13_native_prefix + 'canvas-review.json')
    require(m13_canvas.get('reviewed'), 'Preserved M13 canvas review is incomplete')
    require(sha(ROOT / m13_native_prefix / 'client-validation.json') == m13_canvas['client_validation_sha256'],
            'Preserved M13 client receipt differs from its original review')
    for key, hash_key in (('contact_sheet_file', 'contact_sheet_sha256'),
                          ('contact_sheet_png_file', 'contact_sheet_png_sha256')):
        name = m13_native_prefix + Path(m13_canvas[key]).name
        require(sha(ROOT / name) == m13_canvas[hash_key], 'Preserved M13 contact sheet changed: ' + name)
    require(m13_canvas['image_count'] == len(m13_canvas['images']), 'Preserved M13 canvas inventory is incomplete')
    for item in m13_canvas['images']:
        name = m13_native_prefix + 'client-images/' + Path(item['file']).name
        require(sha(ROOT / name) == item['sha256'], 'Preserved M13 canvas changed: ' + name)
    m13_gallery_prefix = 'reference/reviews/graphics-m13/'
    m13_gallery = read(m13_gallery_prefix + 'm13-gallery-review.json')
    require(m13_gallery.get('passed') and m13_gallery['image_count'] == len(m13_gallery['images']),
            'Preserved M13 gallery inventory is incomplete')
    for item in m13_gallery['images']:
        name = m13_gallery_prefix + item['file']
        require((ROOT / name).resolve().is_relative_to((ROOT / m13_gallery_prefix).resolve()),
                'Preserved M13 gallery path escapes directory')
        require(sha(ROOT / name) == item['sha256'], 'Preserved M13 gallery image changed: ' + name)
    preserved_m13_inputs = {
        p.relative_to(ROOT).as_posix()
        for prefix in ('reference/plans/m13', m13_native_prefix, m13_gallery_prefix)
        for p in (ROOT / prefix).rglob('*') if p.is_file() and not p.is_symlink()
    }
    historical_inputs.update(preserved_m13_inputs)

    # M14 tested the installation/restore machinery and stopped at two game
    # continuations now implemented by M15. Preserve the exact old sources and
    # review inputs, without relabelling that experiment as a new environment run.
    m14_native_prefix = 'reference/reviews/native-m14/'
    m14_canvas = read(m14_native_prefix + 'canvas-review.json')
    require(m14_canvas.get('reviewed'), 'Preserved M14 canvas review is incomplete')
    require(sha(ROOT / m14_native_prefix / 'client-validation.json') == m14_canvas['client_validation_sha256'],
            'Preserved M14 client receipt changed')
    for key, hash_key in (('contact_sheet_file', 'contact_sheet_sha256'),
                          ('contact_sheet_png_file', 'contact_sheet_png_sha256')):
        require(sha(ROOT / m14_native_prefix / Path(m14_canvas[key]).name) == m14_canvas[hash_key],
                'Preserved M14 contact sheet changed')
    for item in m14_canvas['images']:
        require(sha(ROOT / m14_native_prefix / 'client-images' / Path(item['file']).name) == item['sha256'],
                'Preserved M14 canvas changed: ' + item['file'])
    m14_boundary_prefix = 'reference/native-m14-boundaries/'
    m14_boundary = read(m14_boundary_prefix + 'source-inventory.json')
    require(sha(ROOT / m14_boundary['record']) == m14_boundary['record_sha256'], 'Preserved M14 native receipt changed')
    for name, digest in m14_boundary['files'].items():
        require(sha(ROOT / m14_boundary_prefix / 'original-source' / name) == digest,
                'Preserved M14 native source changed: ' + name)
    m14_gallery_prefix = 'reference/reviews/graphics-m14/'
    m14_gallery = read(m14_gallery_prefix + 'source-inventory.json')
    require(sha(ROOT / m14_gallery_prefix / 'm14-gallery-review.json') == m14_gallery['review_sha256'],
            'Preserved M14 gallery review changed')
    for name, digest in m14_gallery['files'].items():
        require(sha(ROOT / m14_gallery_prefix / name) == digest, 'Preserved M14 gallery input changed: ' + name)
    preserved_m14_inputs = {
        p.relative_to(ROOT).as_posix()
        for prefix in ('reference/plans/m14', m14_native_prefix, m14_boundary_prefix,
                       m14_gallery_prefix, 'reference/installation-m14', 'reference/transfer-m14')
        for p in (ROOT / prefix).rglob('*') if p.is_file() and not p.is_symlink()
    }
    historical_inputs.update(preserved_m14_inputs)

    # M15 exact tested source/input/report bytes remain historical. The
    # current executable and atlas manifest have deliberately moved on.
    m15_native_prefix = 'reference/reviews/native-m15/'
    m15_canvas = read(m15_native_prefix + 'canvas-review.json')
    require(m15_canvas.get('reviewed'), 'Preserved M15 canvas review is incomplete')
    require(sha(ROOT / m15_native_prefix / 'client-validation.json') == m15_canvas['client_validation_sha256'],
            'Preserved M15 client receipt changed')
    for key, hash_key in (('contact_sheet_file', 'contact_sheet_sha256'),
                          ('contact_sheet_png_file', 'contact_sheet_png_sha256')):
        require(sha(ROOT / m15_native_prefix / Path(m15_canvas[key]).name) == m15_canvas[hash_key],
                'Preserved M15 contact sheet changed')
    for item in m15_canvas['images']:
        require(sha(ROOT / m15_native_prefix / 'client-images' / Path(item['file']).name) == item['sha256'],
                'Preserved M15 canvas changed: ' + item['file'])
    m15_boundary_prefix = 'reference/native-m15-boundaries/'
    m15_boundary = read(m15_boundary_prefix + 'source-inventory.json')
    require(sha(ROOT / m15_boundary['record']) == m15_boundary['record_sha256'], 'Preserved M15 native receipt changed')
    for category, folder in (('sources','original-source'),('inputs','original-inputs'),('reports','original-reports')):
        for name, digest in m15_boundary[category].items():
            require(sha(ROOT / m15_boundary_prefix / folder / name) == digest,
                    'Preserved M15 tested ' + category + ' changed: ' + name)
    m15_gallery_prefix = 'reference/reviews/graphics-m15/'
    m15_gallery = read(m15_gallery_prefix + 'source-inventory.json')
    require(sha(ROOT / m15_gallery_prefix / 'm15-gallery-review.json') == m15_gallery['review_sha256'],
            'Preserved M15 gallery review changed')
    for name, digest in m15_gallery['files'].items():
        require(sha(ROOT / m15_gallery_prefix / name) == digest, 'Preserved M15 gallery input changed: ' + name)
    preserved_m15_inputs = {
        p.relative_to(ROOT).as_posix()
        for prefix in ('reference/plans/m15',m15_native_prefix,m15_boundary_prefix,m15_gallery_prefix,'reference/transfer-m15')
        for p in (ROOT / prefix).rglob('*') if p.is_file() and not p.is_symlink()
    }
    historical_inputs.update(preserved_m15_inputs)

    # The current public-API fixture has a live source binding, unlike the
    # intentionally immutable source inventories of old native milestones.
    current_fixture_path = 'captures/native-m16-boundaries/run.json'
    current_fixture = read(current_fixture_path)
    require(current_fixture.get('complete') and current_fixture.get('original_MAME_evidence') is False and
            current_fixture.get('kind') == 'native_M16_public_API_boundary_fixtures',
            'Current native boundary fixture has no complete, explicit provenance')
    current_fixture_sources = current_fixture.get('source_sha256')
    require(isinstance(current_fixture_sources, dict) and current_fixture_sources,
            'Current native boundary fixture has no source inventory')
    for name, digest in current_fixture_sources.items():
        require((ROOT / name).resolve().is_relative_to(ROOT.resolve()), 'Native fixture source escapes project')
        require(sha(ROOT / name) == digest, 'Native boundary fixture belongs to older code: ' + name)

    visual_inputs = set()
    gallery_review_path = summary['ai_animation_assets']['gallery_visual_review_report']
    require((ROOT / gallery_review_path).resolve().is_relative_to(ROOT.resolve()), 'Gallery review path escapes project')
    gallery_review = read(gallery_review_path)
    require(gallery_review.get('passed'), 'Gallery visual review is not passing')
    canvas_review = read('build/pwrgoal/native-preview/canvas-review.json')
    require(canvas_review.get('reviewed') and canvas_review.get('all_current_image_hashes_verified'), 'Canvas visual review is incomplete')
    require(canvas_review['client_validation_file'] == 'build/pwrgoal/native-preview/client-validation.json' and
            canvas_review['client_validation_sha256'] == sha(ROOT / canvas_review['client_validation_file']),
            'Canvas review belongs to an older client run')
    require(canvas_review['image_count'] == len(client['images']) == len(canvas_review['images']), 'Canvas review image count differs from current client')
    contact_sheet = canvas_review['contact_sheet_file']
    require((ROOT / contact_sheet).resolve().is_relative_to(ROOT.resolve()), 'Canvas contact sheet escapes project')
    require(sha(ROOT / contact_sheet) == canvas_review['contact_sheet_sha256'], 'Canvas contact sheet changed after review')
    visual_inputs.add(contact_sheet)
    # A retained visual inspection depends on its original review, not only
    # on the currently rendered PNG. Preserve and check that provenance too.
    for path_key, hash_key in (
            ('previous_visual_review_file', 'previous_visual_review_sha256'),
            ('previous_client_validation_file', 'previous_client_validation_sha256'),
            ('contact_sheet_png_file', 'contact_sheet_png_sha256')):
        name = canvas_review[path_key]
        require((ROOT / name).resolve().is_relative_to(ROOT.resolve()), 'Visual provenance escapes project')
        require(sha(ROOT / name) == canvas_review[hash_key], 'Visual provenance changed: ' + name)
        visual_inputs.add(name)
    for entry in gallery_review['images']:
        if entry.get('inspection_retained_by_sha256'):
            name = entry['retained_from_review']
            require((ROOT / name).resolve().is_relative_to(ROOT.resolve()), 'Prior gallery review escapes project')
            require(sha(ROOT / name) == entry['retained_from_review_sha256'], 'Prior gallery review changed: ' + name)
            visual_inputs.add(name)
    reviewed = {item['file']: item for item in canvas_review['images']}
    require(len(reviewed) == len(client['images']), 'Duplicate reviewed canvas path')
    for item in client['images'].values():
        require(item['file'] in reviewed and reviewed[item['file']].get('visually_inspected') and
                reviewed[item['file']]['sha256'] == item['sha256'], 'Current canvas has no matching inspection: ' + item['file'])
    for entry in [*client['images'].values(), *gallery_review['images']]:
        require(sha(ROOT / entry['file']) == entry['sha256'], 'Reviewed image changed: ' + entry['file'])
        visual_inputs.add(entry['file'])
    for name, digest in gallery_review['evidence'].items():
        require(sha(ROOT / name) == digest, 'Gallery proof changed after visual review: ' + name)
    field_prefix = 'build/pwrgoal/field-action/'
    field_assets = read(field_prefix + 'animation-validation.json')
    field_asset_review = read(field_prefix + 'asset-review-validation.json')
    field_visual = read(field_prefix + 'visual-review.json')
    require(field_assets.get('passed') and field_asset_review.get('passed') and field_visual.get('passed'),
            'M15 field asset evidence is not passing')
    require(field_visual['export_receipt_sha256'] == sha(ROOT / field_prefix / 'animation-validation.json') and
            field_visual['repeatable_checks']['receipt_sha256'] == sha(ROOT / field_prefix / 'asset-review-validation.json') and
            field_visual['gallery_html_sha256'] == sha(ROOT / field_prefix / 'gallery.html'),
            'M15 field visual review belongs to different export bytes')
    require(field_assets['metadata_sha256'] == sha(ROOT / field_prefix / 'animations.json'), 'Field metadata changed')
    atlas_prefix = 'build/pwrgoal/ai-animations/atlases/'
    historical_manifest = m15_boundary_prefix + 'original-inputs/' + atlas_prefix + 'atlases.json'
    require(field_assets['manifest_sha256'] == field_visual['global_manifest_sha256'] == sha(ROOT / historical_manifest),
            'Field M15 tested atlas manifest changed')
    old_atlas = read(historical_manifest);new_atlas = read(atlas_prefix+'atlases.json')
    old_records_hash = hashlib.sha256(json.dumps(
        {word:variant['graphics'] for word,variant in old_atlas['render_variants'].items()},
        sort_keys=True,separators=(',',':')).encode()).hexdigest()
    for word,variant in old_atlas['render_variants'].items():
        for graphic,record in variant['graphics'].items():
            require(new_atlas['render_variants'][word]['graphics'][graphic] == record,
                    'An inherited M15 atlas crop/anchor/record changed: '+word+'/'+graphic)
    for receipt in (field_assets, field_asset_review):
        for name, digest in receipt['source_sha256'].items():
            tested = historical_manifest if name==atlas_prefix+'atlases.json' else name
            require(sha(ROOT / tested) == digest, 'Field asset tested source changed: ' + name)
            visual_inputs.add(tested)
    for name, digest in {**field_assets['existing_page_sha256'], **field_assets['new_page_sha256']}.items():
        require(sha(ROOT / atlas_prefix / name) == digest, 'Field/native atlas page changed: ' + name)
        visual_inputs.add(atlas_prefix + name)
    shadow = field_assets['gallery_shadow']
    require(sha(ROOT / atlas_prefix / shadow['file']) == shadow['sha256'], 'Gallery shadow crop changed')
    visual_inputs.add(atlas_prefix + shadow['file'])
    for name, digest in field_visual['inspected_contact_sheets'].items():
        require(field_asset_review['contact_sheets'][name] == digest and sha(ROOT / field_prefix / name) == digest,
                'Inspected field contact sheet changed: ' + name)
        visual_inputs.add(field_prefix + name)
    for family in ('front-ball','official-contact'):
        prefix='build/pwrgoal/'+family+'/'
        assets=read(prefix+'animation-validation.json')
        review=read(prefix+'asset-review-validation.json')
        visual=read(prefix+'visual-review.json')
        require(assets.get('passed') and review.get('passed') and visual.get('passed'),
                'M16 family asset evidence is not passing: '+family)
        require(visual['export_receipt_sha256']==sha(ROOT/prefix/'animation-validation.json') and
                visual['repeatable_checks']['receipt_sha256']==sha(ROOT/prefix/'asset-review-validation.json') and
                visual['gallery_html_sha256']==sha(ROOT/prefix/'gallery.html'),
                'M16 visual review belongs to different export bytes: '+family)
        require(assets['metadata_sha256']==sha(ROOT/prefix/'animations.json'), 'M16 metadata changed: '+family)
        require(assets['manifest_sha256']==visual['global_manifest_sha256']==sha(ROOT/atlas_prefix/'atlases.json'),
                'M16 atlas manifest changed: '+family)
        require(assets['preserved_old_record_count']==visual['preserved_old_record_count']==
                sum(len(v['graphics']) for v in old_atlas['render_variants'].values()),
                'M16 retained record count disagrees with exact historical manifest')
        require(assets['preserved_old_records_sha256']==visual['preserved_old_records_sha256']==old_records_hash,
                'M16 retained record hash disagrees with exact historical manifest')
        for receipt in (assets,review):
            for name,digest in receipt['source_sha256'].items():
                require(sha(ROOT/name)==digest,'M16 asset source changed: '+name);visual_inputs.add(name)
        for name,digest in {**assets['existing_page_sha256'],**assets['new_page_sha256']}.items():
            require(sha(ROOT/atlas_prefix/name)==digest,'M16 atlas page changed: '+name)
            visual_inputs.add(atlas_prefix+name)
        shadow=assets['gallery_shadow'];require(sha(ROOT/atlas_prefix/shadow['file'])==shadow['sha256'],
                                               'M16 gallery shadow changed')
        visual_inputs.add(atlas_prefix+shadow['file'])
        for name,digest in visual['inspected_contact_sheets'].items():
            require(review['contact_sheets'][name]==digest and sha(ROOT/prefix/name)==digest,
                    'M16 inspected contact sheet changed: '+name)
            visual_inputs.add(prefix+name)
    for name,digest in canvas_review.get('inspected_current_sheets',{}).items():
        require(sha(ROOT/name)==digest,'Inspected M16 native sheet changed: '+name)
        visual_inputs.add(name)
    m16_host = read('build/pwrgoal/m16-host/validation.json')
    require(m16_host.get('passed') and m16_host['original_instruction_cases_added'] == 0, 'M16 host proof is not passing')
    for name, digest in {**m16_host['source_hashes'], **m16_host['input_sha256']}.items():
        require(sha(ROOT / name) == digest, 'M16 host input changed: ' + name)
        visual_inputs.add(name)
    visual_inputs.add('build/pwrgoal/m16-host/integration-review.md')
    sequence_inputs = set()
    for path in ('build/pwrgoal/ai-animations/sequence-validation.json',
                 'build/pwrgoal/ai-animations/restart-sequence-validation.json',
                 'build/pwrgoal/ai-animations/high-ball-sequence-validation.json',
                 'build/pwrgoal/ai-animations/goal-sequence-validation.json',
                 'build/pwrgoal/keeper-animations/state6-sequence-validation.json',
                 'build/pwrgoal/keeper-animations/atlases/sequence-validation.json'):
        sequence = read(path)
        require(sequence.get('passed'), 'Sequence/capture data proof is not passing: ' + path)
        for name, digest in {**sequence['input_sha256'], **sequence['sources_sha256']}.items():
            require(sha(ROOT / name) == digest, 'Sequence/capture input changed: ' + name)
            sequence_inputs.add(name)

    evidence = (set(REPORTS) | {capture['run'] for capture in captures} | {fixture['record'] for fixture in fixtures} |
                {gallery_review_path} | set(gallery_review['evidence']))
    for record in source_audit['reports']:
        require(record['status'] == 'current', 'Uncurrent source report: ' + record['report'])
        evidence.add(record['report'])
        require(sha(ROOT / record['report']) == record['report_sha256'], 'Report changed after source audit: ' + record['report'])
        for source in record['checked_sources']:
            require(sha(ROOT / source['source']) == source['expected'], 'Source changed after test: ' + source['source'])

    suites = []
    for key, value in summary.items():
        if not isinstance(value, dict) or not value.get('report'):
            continue
        count_keys = ('total_cases_passed', 'cases_passed', 'original_instruction_cases', 'total_original_routine_calls', 'total_cases', 'cases')
        count_key = next((name for name in count_keys if type(value.get(name)) is int), None)
        if count_key is None:
            continue
        filename = value['report']
        current = read(filename)
        require(current.get(count_key) == value[count_key], 'Summary count differs from ' + filename)
        # A summary embeds the original receipt. Check all original fields so
        # the handoff cannot silently preserve a stale milestone aggregation.
        require(all(value.get(k) == v for k, v in current.items()), 'Summary embeds stale data for ' + filename)
        evidence.add(filename)
        suites.append({'name': key, 'report': filename, 'count_field': count_key, 'cases': value[count_key]})
    require(len(suites) == summary['original_instruction_suite_count'], 'Instruction-suite count mismatch')
    require(sum(s['cases'] for s in suites) == summary['total_original_instruction_comparison_cases'], 'Instruction-case total mismatch')

    source_files = sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / 'logic').glob('recovered_*.c'))
    require([Path(p).stem for p in source_files] == summary['native_integration']['compiled_core'], 'Module inventory differs from current summary')
    scenarios = []
    for row in team['integration_timelines']:
        require(type(row.get('input_held_mask')) is int, 'Scenario must record its actual input mask: ' + row['name'])
        end = row.get('last_external', 0)
        actor = row.get('external_actor', 0)
        if row['boundary_kind'] == 'external_entry':
            require(row.get('terminal_frozen_after_eight_updates') is True,
                    'External scenario has no measured terminal freeze: ' + row['name'])
            require(end and actor and row['outcome_id'] == 4 and row['outcome'] == 'external',
                    'External scenario boundary is inconsistent: ' + row['name'])
        elif row['boundary_kind'] == 'out_of_play_restart':
            require(not end and not actor and row['outcome_id'] == 3 and row['outcome'] == 'out' and row['match_state'] == 4,
                    'Out-of-play boundary must preserve outcome3/state4 without an external address: ' + row['name'])
        elif row['boundary_kind'] == 'camera_and_result_wait':
            require(not end and not actor and row['outcome_id'] == 1 and row['outcome'] == 'goal' and
                    row['match_state'] == 2 and row.get('original_wait_preserved') is True and
                    row.get('terminal_frozen_after_eight_updates') is False,
                    'Original goal wait must keep advancing without invented result readiness: ' + row['name'])
        else:
            raise ValueError('Unclassified measured team boundary: ' + row['name'])
        scenarios.append({
            **{key: row[key] for key in ('name', 'input_held_mask', 'updates', 'kickoffs_completed', 'contacts', 'shots', 'selection_changes',
                                       'outcome_id', 'outcome', 'match_state', 'boundary_kind', 'terminal_frozen_after_eight_updates')},
            'external_entry': f'0x{end:06x}' if end else None,
            'external_actor': f'0x{actor:06x}' if actor else None,
            'report': 'build/pwrgoal/team-host/validation.json',
        })

    required = sorted(set(REQUIRED) | set(DOCUMENTS) | evidence | capture_inputs | visual_inputs | sequence_inputs | historical_inputs |
                      set(current_fixture_sources) | set(installation_sources) | set(source_files) |
                      {p.relative_to(ROOT).as_posix() for p in (ROOT / 'logic').glob('recovered_*.h')})
    for name in required:
        if name != 'HANDOFF.json':
            require((ROOT / name).is_file(), 'Required resume input missing: ' + name)
    # Hash only actual inputs. The package later adds HANDOFF.json to its own
    # whole-project manifest, with no mutually dependent hash fields.
    proof_paths = sorted(set(DOCUMENTS) | evidence | visual_inputs | sequence_inputs | historical_inputs | set(current_fixture_sources) | set(installation_sources) |
                         {'build/pwrgoal/assembly/routine-map.json',
                          'build/pwrgoal/assembly/index.html',
                          'build/pwrgoal/assembly/powergoal-recovered.asm'})
    return {
        'project': rom['title'],
        'goal': 'Zelfstandige reconstructie van het volledige oorspronkelijke spel, inclusief logica, alle animaties, graphics, muziek en geluid; privépilot zonder commercieel doel.',
        'read_first': ['CONTINUE-HERE.md', 'AGENTS.md', 'RECONSTRUCTION.md', 'docs/next-steps.md', 'docs/handoff.md', 'docs/installation.md'],
        'dependency_installation': {
            'command': 'bash scripts/install_requirements.sh --prefix ../powergoal-tools',
            'activate': '. ../powergoal-tools/env.sh',
            'documentation': 'docs/installation.md',
            'validation': 'build/installation-validation.json',
            'validation_scope': 'Retained M14 full installation/offline repeat with exact tested sources. M16 necessarily restored the lost workspace from the saved M15 ZIP and recovered only the needed pinned tools. No fresh full installation or final-M16-archive restore is claimed.',
            'validated_source_and_smoke_inputs': len(installation_sources),
            'full_profile_platform': 'Debian 13 x86_64, including Debian 13 under WSL',
            'downloads_and_installed_tools_outside_project': True,
            'github_cli_or_account_required': False,
        },
        'milestone': summary['milestone'],
        'status': summary['status'],
        'evidence_date': summary.get('date'),
        'counts': {
            'core_C_modules': len(source_files),
            'original_instruction_suites': len(suites),
            'original_instruction_comparison_cases': sum(s['cases'] for s in suites),
            'unit_tests_passed': unit['passed'],
            'native_host_scenarios_passed': native['passed_host_scenarios'],
            'client_checks_passed': len(client['checks']),
            'assembly_records': assembly['mapped_records'],
            'unique_original_instructions': assembly['unique_instructions'],
            'opcode_bytes_checked': assembly['unique_opcode_bytes'],
            'public_C_functions_mapped': assembly['mapped_public_functions'],
            'ROM_table_references': assembly['table_references'],
            'reviewed_ASM_C_block_links': assembly['reviewed_block_to_c_links'],
        },
        'original_program': {'file': 'build/pwrgoal/regions/maincpu.bin', 'size_bytes': 0x100000, 'sha256': PROGRAM_SHA256,
                             'original_archive': 'roms/pwrgoal.zip', 'ROM_audit': 'build/pwrgoal/rom-audit.json',
                             'CPU': 'MC68020, big endian', 'base_address': '0x00000000', 'work_RAM': '0x400000..0x41ffff'},
        'team_scenarios': scenarios,
        'next_work': {
            'instructions': 'docs/next-steps.md',
            'actual_reached_boundaries': [
                {key: row[key] for key in ('name', 'input_held_mask', 'updates', 'boundary_kind',
                                          'outcome_id', 'outcome', 'match_state', 'external_entry', 'external_actor')}
                for row in scenarios],
            'method': 'Volg de relevante oorspronkelijke ingang door beslissing, state/contact, poses/events en echte einddispatch; vergelijk de samenhangende C-implementatie met originele uitvoering en integreer daarna.',
            'required_evidence': 'Werk de oorspronkelijke ASM/C/ROM-data-koppeling en bronhashes bij; onbekende continuations blijven expliciet. De gevalaantallen zijn geen voltooiingspercentage.',
        },
        'core_sources': source_files,
        'capture_recordings': captures,
        'native_host_fixtures': fixtures,
        'current_native_boundary_fixtures': {
            'record': current_fixture_path,
            'reproduce': current_fixture['reproduce'],
            'source_files_checked': len(current_fixture_sources),
            'checkpoints': current_fixture['checkpoints'],
            'original_MAME_evidence': False,
        },
        'historical_native_caller_reproduction': {
            'instructions': historical_prefix + 'README.md',
            'report': historical_prefix + 'reproduction-validation.json',
            'source_inventory': historical_prefix + 'source-inventory.json',
            'historical_sources_included': len(inventory['files']),
            'scenarios_reproduced': len(historical['results']),
            'original_MC68020_cases_added': 0,
            'previous_archive_or_binary_required': False,
        },
        'historical_native_M12_boundaries': {
            'instructions': m12_prefix + 'README.md',
            'report': m12_prefix + 'reproduction-validation.json',
            'source_inventory': m12_prefix + 'source-inventory.json',
            'historical_sources_included': len(m12_inventory['files']),
            'scenarios_reproduced': len(m12['results']),
            'original_MC68020_cases_added': 0,
            'previous_archive_or_binary_required': False,
        },
        'historical_M13_reviews_and_plans': {
            'plans': 'reference/plans/m13/README.md',
            'canvas_review': m13_native_prefix + 'canvas-review.json',
            'canvas_images_checked': len(m13_canvas['images']),
            'gallery_review': m13_gallery_prefix + 'm13-gallery-review.json',
            'gallery_images_checked': len(m13_gallery['images']),
            'preserved_files': len(preserved_m13_inputs),
            'current_source_validation_claim': False,
        },
        'historical_M14_inputs_reviews_and_transfer': {
            'plans': 'reference/plans/m14/README.md',
            'native_fixture_sources': m14_boundary_prefix + 'source-inventory.json',
            'native_source_files_checked': len(m14_boundary['files']),
            'canvas_review': m14_native_prefix + 'canvas-review.json',
            'canvas_images_checked': len(m14_canvas['images']),
            'gallery_inventory': m14_gallery_prefix + 'source-inventory.json',
            'installation_tested_sources': 'reference/installation-m14/source-inventory.json',
            'full_restore_receipt': 'reference/transfer-m14/restore-validation.json',
            'preserved_files': len(preserved_m14_inputs),
            'current_source_validation_claim': False,
        },
        'historical_M15_inputs_reviews_and_transfer': {
            'plans': 'reference/plans/m15/README.md',
            'native_fixture_sources': m15_boundary_prefix + 'source-inventory.json',
            'native_source_files_checked': len(m15_boundary['sources']),
            'native_input_files_checked': len(m15_boundary['inputs']),
            'native_reports_checked': len(m15_boundary['reports']),
            'canvas_review': m15_native_prefix + 'canvas-review.json',
            'canvas_images_checked': len(m15_canvas['images']),
            'gallery_inventory': m15_gallery_prefix + 'source-inventory.json',
            'delivered_package_receipt': 'reference/transfer-m15/package-validation.json',
            'necessary_workspace_recovery': 'reference/transfer-m15/workspace-restoration.json',
            'preserved_files': len(preserved_m15_inputs),
            'current_source_validation_claim': False,
        },
        'visual_reviews': {'canvas': 'build/pwrgoal/native-preview/canvas-review.json',
                           'asset_gallery': gallery_review_path,
                           'field_action': field_prefix + 'visual-review.json',
                           'front_ball':'build/pwrgoal/front-ball/visual-review.json',
                           'official_contact':'build/pwrgoal/official-contact/visual-review.json'},
        'milestone_validation_scope': {
            'targeted_routine_integration_asset_and_hash_checks': True,
            'fresh_full_tool_installation_performed': False,
            'fresh_final_archive_restore_performed': False,
            'necessary_startup_M15_recovery':'reference/transfer-m15/workspace-restoration.json',
            'minimal_analysis_tool_recovery':'reference/tools/m16-tool-recovery.json',
            'reason': 'Explicit user direction: continue analysis and use targeted checks, retaining the already tested installation/restore foundation.',
            'separate_final_archive_receipt': 'powergoal-pakketcontrole.json',
        },
        'instruction_suites': suites,
        'assembly': {'viewer': 'build/pwrgoal/assembly/index.html', 'map': 'build/pwrgoal/assembly/routine-map.json',
                     'listing': 'build/pwrgoal/assembly/powergoal-recovered.asm', 'method': 'docs/assembly-map.md',
                     'source_audit': 'build/pwrgoal/assembly/source-hash-audit.json'},
        'environment': {'reference': 'reference/tools/ENVIRONMENT.json', 'instructions': 'docs/handoff.md',
                        'compact_restore_requires': ['Python 3.10+', 'standard-library lzma module'],
                        'preview_requires': ['Python 3.10+', 'make', 'C11 compiler', 'browser'],
                        'analysis_requirements': 'requirements-analysis.txt',
                        'external_programs_bundled': False},
        'required_files': required,
        'proof_files_sha256': {name: sha(ROOT / name) for name in proof_paths},
        'archive_integrity': {'manifest': 'FILES.sha256', 'check': 'python3 scripts/check_handoff.py',
                              'full_zip_fresh_check': 'python3 scripts/check_handoff.py --archive /pad/naar/powergoal-full.zip --smoke',
                              'compact_instructions': 'docs/compact-transfer.md',
                              'compact_restore_from_extracted_transfer': 'python3 restore.py --output powergoal-pilot --receipt herstel.json',
                              'compact_fresh_check': 'python3 scripts/validate_compact_transfer.py --archive /pad/naar/powergoal-pilot.zip --smoke --out /pad/buiten/project/herstelcontrole.json',
                              'all_original_recording_files_preserved': True,
                              'manifest_excludes_itself': True},
        'source_history': 'Dit ZIP-bestand is een gecontroleerde projectsnapshot. Er is geen externe Git-repository nodig om de reconstructie voort te zetten.',
        'previous_chat_required': False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Compare existing HANDOFF.json with current evidence without writing')
    args = parser.parse_args()
    result = build()
    output = ROOT / 'HANDOFF.json'
    if args.check:
        require(output.is_file() and json.loads(output.read_text()) == result, 'HANDOFF.json is absent or out of date; regenerate after final evidence')
    else:
        output.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps({'passed': True, 'written': not args.check, 'file': 'HANDOFF.json',
                      'required_files': len(result['required_files']), 'proof_files': len(result['proof_files_sha256']),
                      'counts': result['counts'], 'next_boundaries': result['next_work']['actual_reached_boundaries']}, indent=2))


if __name__ == '__main__':
    main()
