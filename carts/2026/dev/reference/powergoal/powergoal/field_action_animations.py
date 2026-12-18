"""Export the original 32924 body records without repacking existing atlases.

The six literal bases and eight direction words select three action poses.
This gallery is a pose inventory; actual movement/contact/timing remains in
recovered_field_action.c and its original-instruction/capture evidence.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import struct

from powergoal.keeper_animations import _pack
from powergoal.animations import render_graphic
from powergoal.frame_assets import _write_rgba_png
from tools.verify_sprite_captures import read_png_rgba

ROOT = Path(__file__).resolve().parents[1]
PREFIX = 'field-action/'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def export():
    rom = (ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
    assert hashlib.sha256(rom).hexdigest() == '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
    indices = (ROOT/'build/pwrgoal/assets/sprites/tiles.indices.bin').read_bytes()
    palette_path = ROOT/'captures/walk-controlled-001/frame-002580-palette.bin'
    palette = palette_path.read_bytes()
    atlas_dir = ROOT/'build/pwrgoal/ai-animations/atlases'
    out = ROOT/'build/pwrgoal/field-action'
    directory = atlas_dir/PREFIX
    directory.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    manifest_path = atlas_dir/'atlases.json'
    manifest = json.loads(manifest_path.read_text())
    directions = list(struct.unpack_from('>8H', rom, 0x32996))
    bases = list(struct.unpack_from('>6H', rom, 0x329a6))
    ids = {base+offset+pose for base in bases for offset in directions for pose in range(3)}
    old_meta = manifest.get('field_action_program', {})
    prior_added = set(old_meta.get('added_graphic_ids', []))
    original_pages = [p for p in manifest['atlases'] if not p['file'].startswith(PREFIX)]
    original_page_hashes = {p['file']: sha(atlas_dir/p['file']) for p in original_pages}
    for variant in manifest['render_variants'].values():
        variant['graphics'] = {key: value for key, value in variant['graphics'].items()
                               if not value['atlas'].startswith(PREFIX)}
    existing_ids = {int(key) for value in manifest['render_variants'].values() for key in value['graphics']}
    added_ids = ids-existing_ids
    pages = []
    checked = 0
    for word, variant in manifest['render_variants'].items():
        missing = ids-set(map(int, variant['graphics']))
        if not missing:
            continue
        graphics, page = _pack(rom, indices, palette, missing, int(word), directory, atlas_width=1536)
        width, height, rgba = read_png_rgba(directory/page['file'])
        for key, record in graphics.items():
            x, y, w, h = record['rect']
            crop = b''.join(rgba[((y+row)*width+x)*4:((y+row)*width+x+w)*4] for row in range(h))
            assert hashlib.sha256(crop).hexdigest() == record['native_rgba_sha256']
            record['atlas'] = PREFIX+record['atlas']
            variant['graphics'][key] = record
            checked += 1
        page['file'] = PREFIX+page['file']
        pages.append(page)
    metadata = {
        'entries': [0x3271a, 0x32722], 'body_renderer': 0x32924,
        'base_table': 0x329a6, 'base_table_bytes': rom[0x329a6:0x329b2].hex(), 'bases': bases,
        'direction_table': 0x32996, 'direction_table_bytes': rom[0x32996:0x329a6].hex(),
        'direction_offsets': directions, 'pose_words': [0, 1, 2],
        'details': list(range(6)), 'enlarged_scale_threshold': 0x20000,
        'render_words': list(map(int, manifest['render_variants'])),
        'graphic_ids': sorted(ids), 'added_graphic_ids': sorted(added_ids),
        'shadow': {'graphic_id': 0x3d5, 'render_word': 0, 'entry': 0x177fa},
        'recovery': {'entry': 0x32ee8, 'true_return': 0x32f2e,
                     'scope': 'Shared recovery uses the already exported high-ball/get-up records; exact sequence and live registers are in the C routine and validation.'},
        'scope': 'All six original body slots, all eight direction words and all three poses. Gallery is a static pose inventory, not an invented complete action timeline. Native action, ROM comparison and natural MAME capture supply timing/contact/release evidence. Fixed captured palette; no whole-screen F3 equivalence claim.',
    }
    manifest['field_action_program'] = metadata
    manifest['atlases'] = original_pages+pages
    manifest['distinct_graphic_ids'] = len({key for v in manifest['render_variants'].values() for key in v['graphics']})
    manifest['rendered_images'] = sum(len(v['graphics']) for v in manifest['render_variants'].values())
    manifest['ai_family_graphic_ids'] += len(added_ids)-len(prior_added)
    manifest_path.write_text(json.dumps(manifest, indent=2)+'\n')
    (out/'animations.json').write_text(json.dumps(metadata, indent=2)+'\n')
    gallery = '''<!doctype html><meta charset="utf-8"><title>Power Goal — bewegende balactie</title>
<style>body{background:#10241d;color:#eef6f2;font:17px/1.6 system-ui;margin:32px}main{max-width:1100px;margin:auto}a{color:#a7d7ff}select{font:inherit;margin:8px;padding:6px}canvas{width:100%;image-rendering:pixelated;background:#204f35;border:1px solid #76968a}p{max-width:90ch}</style>
<main><p><a href="../../../START-HIER.html">Projectoverzicht</a> · <a href="../../../docs/field-action.md">Assembly, logica en timing</a></p>
<h1>Bewegende balactie: oorspronkelijke poses</h1><p>De routes 0x3271a en 0x32722 gebruiken dezelfde drie lichaamsposes. Iedere rij toont één pose; de acht kolommen volgen de oorspronkelijke richtingstabel. De afzonderlijke grondschaduw hoort bij de actie. De spelcode bepaalt beweging, contact, vrijgave en herstel; dit overzicht toont de beeldinventaris.</p>
<label>Detail <select id="detail"></select></label><label>Renderwoord <select id="word"></select></label><canvas id="stage" width="1920" height="750"></canvas><p id="status"></p></main>
<script>const manifest=MANIFEST,meta=META,canvas=document.querySelector('#stage'),ctx=canvas.getContext('2d'),detail=document.querySelector('#detail'),word=document.querySelector('#word');ctx.imageSmoothingEnabled=false;
for(let i=0;i<6;i++)detail.add(new Option(i<3?'LOD '+i:'Vergrote tabel '+(i-3),i));detail.value='2';for(const w of meta.render_words)word.add(new Option('0x'+w.toString(16),w));word.value='3';const images={};
function layer(id,w,x,y,scale){const g=manifest.render_variants[w].graphics[id],r=g.rect,a=g.anchor;ctx.drawImage(images[g.atlas],...r,x-a[0]*scale,y-a[1]*scale,r[2]*scale,r[3]*scale)}
function draw(){ctx.fillStyle='#204f35';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='14px monospace';for(let pose=0;pose<3;pose++)for(let d=0;d<8;d++){const x=120+d*240,y=120+pose*250,id=meta.bases[+detail.value]+meta.direction_offsets[d]+pose;layer(0x3d5,'0',x,y,1.5);layer(id,word.value,x,y,1.5);ctx.fillStyle='#eef6f2';ctx.fillText('0x'+id.toString(16),x-30,y+97);ctx.fillText('p'+pose+' / r'+d,x-30,y+114)}document.querySelector('#status').textContent='Renderer 0x32924 · tabellen 0x32996 en 0x329a6 · alle poses gebruiken de oorspronkelijke composietankers.'}
Promise.all(manifest.atlases.map(p=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{images[p.file]=image;resolve()};image.onerror=reject;image.src='../ai-animations/atlases/'+p.file}))).then(draw);detail.onchange=word.onchange=draw;</script>'''
    selected = {str(value) for value in ids}
    gallery_variants = {word: {**variant, 'graphics': {key: value for key, value in variant['graphics'].items()
                         if key in selected or (word == '0' and int(key) == 0x3d5)}}
                        for word, variant in manifest['render_variants'].items()}
    # Do not decode a whole global atlas for the single ground shadow. Keep
    # its original RGBA bytes and anchor, but store a tiny gallery-only page.
    # The canonical atlas record and all previous PNG files remain unchanged.
    shadow = manifest['render_variants']['0']['graphics'][str(0x3d5)]
    shadow_meta, shadow_rgba = render_graphic(rom, indices, palette, 0x3d5, render_word=0)
    assert hashlib.sha256(shadow_rgba).hexdigest() == shadow['native_rgba_sha256']
    assert shadow['anchor'] == [-shadow_meta['anchor_left'], -shadow_meta['anchor_top']]
    shadow_width, shadow_height = shadow_meta['width'], shadow_meta['height']
    assert shadow['rect'][2:] == [shadow_width, shadow_height]
    shadow_name = PREFIX+'gallery-shadow.png'
    shadow_path = atlas_dir/shadow_name
    _write_rgba_png(shadow_path, shadow_width, shadow_height, shadow_rgba)
    gallery_variants['0']['graphics'][str(0x3d5)] = {
        **shadow, 'atlas': shadow_name, 'rect': [0, 0, shadow_width, shadow_height]}
    used_pages = {record['atlas'] for variant in gallery_variants.values() for record in variant['graphics'].values()}
    gallery_pages = [page for page in manifest['atlases'] if page['file'] in used_pages]
    gallery_pages.append({'file': shadow_name, 'render_word': 0, 'width': shadow_width,
                          'height': shadow_height, 'graphic_count': 1})
    assert used_pages == {page['file'] for page in gallery_pages}
    gallery_manifest = {'render_variants': gallery_variants, 'atlases': gallery_pages}
    gallery = gallery.replace('MANIFEST', json.dumps(gallery_manifest, separators=(',', ':'))).replace('META', json.dumps(metadata, separators=(',', ':')))
    (out/'gallery.html').write_text(gallery)
    assert original_page_hashes == {name: sha(atlas_dir/name) for name in original_page_hashes}
    sources = ['powergoal/field_action_animations.py', 'powergoal/keeper_animations.py',
               'powergoal/animations.py', 'powergoal/frame_assets.py', 'tools/verify_sprite_captures.py',
               'logic/recovered_field_action.c', 'logic/recovered_field_action.h']
    report = {'passed': True, 'method': 'Exact ROM tables and independent decoded PNG crop hashes; existing atlas page bytes preserved.',
              'program_sha256': hashlib.sha256(rom).hexdigest(), 'palette_sha256': sha(palette_path),
              'source_sha256': {name: sha(ROOT/name) for name in sources},
              'new_graphic_ids': len(added_ids), 'render_variants_checked': checked,
              'existing_page_sha256': original_page_hashes,
              'new_page_sha256': {p['file']: sha(atlas_dir/p['file']) for p in pages},
              'gallery_shadow': {'file': shadow_name, 'sha256': sha(shadow_path),
                                 'native_rgba_sha256': shadow['native_rgba_sha256'],
                                 'anchor': shadow['anchor'], 'original_atlas_record_unchanged': True},
              'gallery_decoded_rgba_bytes': sum(p['width']*p['height']*4 for p in gallery_pages),
              'gallery_atlas_pages': len(gallery_pages),
              'metadata_sha256': sha(out/'animations.json'), 'manifest_sha256': sha(manifest_path),
              'original_instruction_cases_added': 0, 'scope': metadata['scope']}
    (out/'animation-validation.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps({key: report[key] for key in ['passed', 'new_graphic_ids', 'render_variants_checked', 'original_instruction_cases_added']}))


if __name__ == '__main__':
    export()
