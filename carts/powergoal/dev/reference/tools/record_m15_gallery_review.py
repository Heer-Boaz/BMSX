#!/usr/bin/env python3
"""Retain the 70 prior asset inspections only after exact archived PNG equality.

New field-action imagery has its own six-sheet visual review. This receipt does
not invent additional direct inspections or extend the old packing proof.
"""
from pathlib import Path
import hashlib
import json

ROOT = Path(__file__).resolve().parents[1]
OLD = ROOT / 'reference/reviews/graphics-m14'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    old_path = OLD / 'm14-gallery-review.json'
    old = json.loads(old_path.read_text())
    inventory = json.loads((OLD / 'source-inventory.json').read_text())
    assert old['passed'] and sha(old_path) == inventory['review_sha256']
    for name, digest in inventory['files'].items():
        assert sha(OLD / name) == digest, name
    rows = []
    for previous in old['images']:
        name, digest = previous['file'], previous['sha256']
        assert previous.get('visually_inspected', previous.get('inspected'))
        assert sha(ROOT / name) == sha(OLD / name) == digest, name
        rows.append({**previous,
            'inspection_retained_by_sha256': True,
            'retained_from_review': old_path.relative_to(ROOT).as_posix(),
            'retained_from_review_sha256': sha(old_path),
            'retained_source_file': (OLD / name).relative_to(ROOT).as_posix(),
            'retained_source_file_sha256': digest,
            'review_basis': 'Unchanged image: complete PNG SHA256 equals the original reviewed M14 PNG, its archived review and its preserved evidence inventory. No new direct visual inspection claimed.'})
    assert len(rows) == old['image_count'] == 70
    sequences = [
        'build/pwrgoal/ai-animations/sequence-validation.json',
        'build/pwrgoal/ai-animations/restart-sequence-validation.json',
        'build/pwrgoal/ai-animations/high-ball-sequence-validation.json',
        'build/pwrgoal/ai-animations/goal-sequence-validation.json',
        'build/pwrgoal/keeper-animations/state6-sequence-validation.json',
        'build/pwrgoal/keeper-animations/atlases/sequence-validation.json']
    for name in sequences:
        current = json.loads((ROOT / name).read_text())
        assert current['passed']
        for path, digest in {**current['input_sha256'], **current['sources_sha256']}.items():
            assert sha(ROOT / path) == digest, (name, path)
    report = {
        'passed': True,
        'method': 'Retain the exact70 prior M14 gallery inspections after full PNG and archived provenance equality; bind current targeted sequence proofs separately. New M15 field-action images have their own visual review.',
        'image_count': len(rows), 'new_direct_visual_inspections': 0,
        'prior_visual_inspections_retained_by_sha256': len(rows),
        'evidence': {name: sha(ROOT / name) for name in old['evidence']},
        'images': rows,
        'new_M15_field_action_visual_review': 'build/pwrgoal/field-action/visual-review.json',
        'limitations': [
            'All70 image inspections are retained by exact complete PNG identity; no direct reinspection is claimed.',
            'The original packing proof covers22750 old atlas crops. The separate field-action proof covers324 additions; it does not change the historical packing claim.',
            'Current sequence proofs recheck the recorded pose/capture relationships against the expanded manifest and longer team scenarios. Native host execution is distinct from original MAME capture evidence.',
            'These exported sprites use a fixed captured palette and do not establish complete F3 screen, camera, priority or audio equivalence.'
        ]}
    path = ROOT / 'build/pwrgoal/ai-animations/m15-gallery-review.json'
    path.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'passed': True, 'retained_images': len(rows), 'current_sequence_reports': len(sequences), 'sha256': sha(path)}))


if __name__ == '__main__':
    main()
