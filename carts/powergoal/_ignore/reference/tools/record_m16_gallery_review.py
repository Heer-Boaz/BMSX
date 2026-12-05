#!/usr/bin/env python3
"""Bind retained exact images and the documented M16 family inspections.

This records existing visual observations; it does not invent an inspection by
running pixel checks. All current/historical image and evidence hashes are checked.
"""
from pathlib import Path
import hashlib
import json
ROOT=Path(__file__).resolve().parents[1]
OLD=ROOT/'reference/reviews/graphics-m15'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):return json.loads(p.read_text())
def main():
    previous=OLD/'m15-gallery-review.json';old=read(previous);inventory=read(OLD/'source-inventory.json')
    assert old['passed'] and sha(previous)==inventory['review_sha256']
    for name,digest in inventory['files'].items():assert sha(OLD/name)==digest,name
    rows=[]
    for item in old['images']:
        name,digest=item['file'],item['sha256']
        assert item.get('visually_inspected',item.get('inspected'))
        assert sha(ROOT/name)==sha(OLD/name)==digest,name
        rows.append({**item,'visually_inspected':True,'inspection_retained_by_sha256':True,
            'retained_from_review':previous.relative_to(ROOT).as_posix(),
            'retained_from_review_sha256':sha(previous),
            'retained_source_file':(OLD/name).relative_to(ROOT).as_posix(),
            'review_basis':'Exact complete PNG identity with the preserved M15 review and image bytes; no direct reinspection claimed.'})
    assert len(rows)==70
    field_path=OLD/'build/pwrgoal/field-action/visual-review.json';field=read(field_path)
    assert field['passed']
    for name,digest in field['inspected_contact_sheets'].items():
        relative='build/pwrgoal/field-action/'+name
        assert sha(ROOT/relative)==sha(OLD/relative)==digest
        rows.append({'file':relative,'sha256':digest,'visually_inspected':True,
            'inspection_retained_by_sha256':True,'retained_from_review':field_path.relative_to(ROOT).as_posix(),
            'retained_from_review_sha256':sha(field_path),
            'retained_source_file':(OLD/relative).relative_to(ROOT).as_posix(),
            'observation':'Original M15 field-action poses, directions and mirrored variants. The exact earlier reviewed sheet is preserved.',
            'review_basis':'Exact complete PNG identity with the archived M15 field-action visual review.'})
    assert len(rows)==76
    evidence={name:sha(ROOT/name) for name in old['evidence']}
    evidence[field_path.relative_to(ROOT).as_posix()]=sha(field_path)
    sequence_names=[
        'build/pwrgoal/ai-animations/sequence-validation.json',
        'build/pwrgoal/ai-animations/restart-sequence-validation.json',
        'build/pwrgoal/ai-animations/high-ball-sequence-validation.json',
        'build/pwrgoal/ai-animations/goal-sequence-validation.json',
        'build/pwrgoal/keeper-animations/state6-sequence-validation.json',
        'build/pwrgoal/keeper-animations/atlases/sequence-validation.json']
    for name in sequence_names:
        receipt=read(ROOT/name);assert receipt['passed']
        for path,digest in {**receipt['input_sha256'],**receipt['sources_sha256']}.items():assert sha(ROOT/path)==digest,(name,path)
        evidence[name]=sha(ROOT/name)
    for family in ('front-ball','official-contact'):
        prefix='build/pwrgoal/'+family+'/'
        review_path=ROOT/prefix/'visual-review.json';review=read(review_path)
        assert review['passed']
        assert review['export_receipt_sha256']==sha(ROOT/prefix/'animation-validation.json')
        assert review['repeatable_checks']['receipt_sha256']==sha(ROOT/review['repeatable_checks']['receipt'])
        assert review['gallery_html_sha256']==sha(ROOT/prefix/'gallery.html')
        assert review['global_manifest_sha256']==sha(ROOT/'build/pwrgoal/ai-animations/atlases/atlases.json')
        for name,digest in review['inspected_contact_sheets'].items():
            relative=prefix+name;assert sha(ROOT/relative)==digest
            rows.append({'file':relative,'sha256':digest,'visually_inspected':True,
                'inspection_retained_by_sha256':False,'review':review_path.relative_to(ROOT).as_posix(),
                'review_sha256':sha(review_path),'observation':' '.join(review['observations']),
                'review_basis':'Direct visual inspection of this final sheet documented in the current M16 family review; pixel/argument tests are separate.'})
        for name in ('animations.json','gallery.html','animation-validation.json','asset-review-validation.json','visual-review.json'):
            evidence[prefix+name]=sha(ROOT/prefix/name)
    assert len(rows)==91
    report={'passed':True,'image_count':len(rows),'new_direct_visual_inspections':15,
        'prior_visual_inspections_retained_by_sha256':76,
        'method':'Retain70 earlier gallery and6 M15 field-action inspections only after exact complete archived PNG identity; bind15 current directly inspected M16 family sheets and their separate repeatable pixel/argument proofs.',
        'evidence':evidence,'images':rows,
        'limitations':['Fixed captured palettes and static pose inventory; no claim of full F3 frame equivalence.',
            'Original timing, CPU registers, callbacks and sound behavior are established in separate instruction/capture reports.',
            'No browser-engine or audible audio-playback test is claimed. Historical packing scope is not enlarged by retaining its receipt.']}
    path=ROOT/'build/pwrgoal/ai-animations/m16-gallery-review.json';path.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n')
    print(json.dumps({'passed':True,'images':91,'direct_M16':15,'retained_M15':76,'sha256':sha(path)}))
if __name__=='__main__':main()
