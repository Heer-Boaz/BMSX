"""Append original 16142 / FE08 composites; retain every older atlas record.

This bounded ROM interpreter enumerates actual FE08 draw-table accesses.
It is asset reachability evidence, not an instruction equivalence validator.
"""
from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
import struct

from powergoal.keeper_animations import _pack
from tools.verify_sprite_captures import read_png_rgba

ROOT = Path(__file__).resolve().parents[1]
PREFIX = 'm18-assets/'
PROGRAM_SHA = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def canonical_sha(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def words(rom, address, count):
    return list(struct.unpack_from('>' + str(count) + 'H', rom, address))


def signed_word(value):
    return value - 65536 if value & 0x8000 else value


def fe08_program(rom, pointer):
    """Follow FE4E/FE50, relative-word reads and FEB6/FCD4 until F5F0.

    SUBQ.W/BGT is compared as signed *old* operand > 1, preserving the
    overflow case 0x8000 - 1. In particular FD7E is not a pose pair.
    D7's upper half is immaterial to graphic IDs and is not simulated here.
    """
    word = lambda address: words(rom, address, 1)[0]
    cursor = pointer + 2
    remaining = word(pointer)
    callback = 0xfe9c
    phase = 'fe08'
    relative_reads, callbacks, draws = [], [], []

    def relative(role):
        nonlocal cursor
        address = cursor
        value = word(address)
        cursor += 2
        target = address + signed_word(value)
        relative_reads.append({'address': address, 'word': value, 'target': target, 'role': role})
        return target

    def load_subsequence():
        address = relative('subsequence')
        return address + 2, word(address)

    pose_cursor, d7 = load_subsequence()
    for _ in range(4096):
        # Original BGT observes N/V/Z from SUBQ.W, not the signed result alone.
        original = d7
        d7 = (d7 - 1) & 65535
        if signed_word(original) <= 1:
            pose_cursor += 2
            d7 = word(pose_cursor)
            pose_cursor += 2
            if not d7:
                if phase == 'fallback':
                    break
                pose_cursor, d7 = load_subsequence()
                continue
            if d7 & 0x8000:
                called = callback
                callbacks.append({'callback': called, 'marker_address': pose_cursor - 2,
                                  'marker_word': d7, 'program_cursor': cursor})
                if called == 0xfeb6:
                    phase = 'fallback'
                    callback = 0xfd40
                    pose_cursor = 0xfc88
                    d7 = word(0xfc86)
                    continue
                # FE68 or FD40 sign-extends byte into WORD, retaining upper LONG.
                d7 = (d7 & 255) | (0xff00 if d7 & 128 else 0)
                if called == 0xfe9c:
                    remaining = (remaining - 1) & 65535
                    if signed_word(remaining) <= 0:
                        callback = relative('callback')
                        assert callback == 0xfeb6
                else:
                    assert called == 0xfd40
        pose = word(pose_cursor)
        assert 0 <= pose <= (2 if phase == 'fe08' else 3), (hex(pose_cursor), pose, phase)
        key = (phase, pose_cursor, pose)
        if draws and tuple(draws[-1][k] for k in ('phase', 'pose_address', 'pose')) == key:
            draws[-1]['draw_count'] += 1
        else:
            draws.append({'phase': phase, 'pose_address': pose_cursor, 'pose': pose,
                          'first_d7_word': d7, 'draw_count': 1})
    else:
        raise AssertionError('FE08 asset interpreter exceeded its explicit bound')
    assert phase == 'fallback' and remaining == 0
    assert {item['callback'] for item in callbacks} == {0xfe9c, 0xfeb6, 0xfd40}
    return {'pointer': pointer, 'initial_counter': word(pointer), 'relative_reads': relative_reads,
            'callbacks': callbacks, 'draw_runs': draws, 'draw_count': sum(item['draw_count'] for item in draws),
            'exit': 0xf5f0,
            'scope': 'Bounded source-table reachability interpretation; counts exclude approach/deceleration and have no independent CPU execution-proof claim.'}


def metadata(rom):
    near_bases = words(rom, 0x1613a, 4)
    near_count = words(rom, 0x1619e, 5)
    near_pose = words(rom, 0x161a8, 5)
    assert near_bases == [0x09d6, 0x1271, 0x1271, 0x18ea]
    assert near_count == [2, 3, 10, 2, 0xffff]
    assert near_pose == [0, 1, 2, 1, 0xffff]
    pointers = list(struct.unpack_from('>4I', rom, 0xfdf8))
    programs = [fe08_program(rom, pointer) for pointer in pointers]
    main_poses = sorted({run['pose'] for p in programs for run in p['draw_runs'] if run['phase'] == 'fe08'})
    fallback_poses = sorted({run['pose'] for p in programs for run in p['draw_runs'] if run['phase'] == 'fallback'})
    main_bases, fallback_bases = words(rom, 0xfd4e, 3), words(rom, 0xfc56, 3)
    groups = [
        {'key': 'near16142', 'title': '0x16142 — nabijheidsactie', 'entry': 0x16142,
         'bases': near_bases, 'poses': sorted({p + f for p in near_pose[:-1] for f in (0, 3)}),
         'role': 'body', 'shadow': False, 'rows': 2, 'cols': 3,
         'detail_labels': ['LOD 0', 'LOD 1', 'LOD 2', 'Kleine projectieschaal'],
         'pose_rule': 'WORD(actor+5c) == 0 gives offset0; every nonzero fullWORD gives offset3. This is not an eight-direction index.'},
        {'key': 'fe08main', 'title': '0xfe08 — eerste beeldfamilie', 'entry': 0xfe08,
         'bases': main_bases, 'poses': sorted({p + f for p in main_poses for f in (0, 3)}),
         'role': 'body', 'shadow': False, 'rows': 2, 'cols': 3, 'detail_labels': ['LOD 0', 'LOD 1', 'LOD 2'],
         'pose_rule': 'WORD(A3) + D5.low, for the two established body orientations0/3.'},
        {'key': 'fe08fallback', 'title': '0xfeb6 — gedeelde afsluitreeks', 'entry': 0xfeb6,
         'bases': fallback_bases, 'poses': sorted({p + f for p in fallback_poses for f in (0, 4)}),
         'role': 'body', 'shadow': False, 'rows': 2, 'cols': 4, 'detail_labels': ['LOD 0', 'LOD 1', 'LOD 2'],
         'pose_rule': 'WORD(A3) + D5.low, after FEB6 changes a nonzero orientation to4.'},
    ]
    ids = sorted({base + pose for group in groups for base in group['bases'] for pose in group['poses']})
    assert len(ids) == 32
    table_ranges = [(0x1613a, 0x16142), (0x1619e, 0x161b2), (0xfd4e, 0xfe08), (0xfc56, 0xfc5c), (0xfc86, 0xfc98)]
    return {'family': 'm18-assets', 'program_sha256': PROGRAM_SHA, 'entries': [0x16142, 0xfe08],
            'graphic_ids': ids, 'groups': groups, 'render_words': [0, 3, 6, 32768, 32771, 32774],
            'near_tables': {'bases_address': 0x1613a, 'bases': near_bases,
                            'dbra_address': 0x1619e, 'dbra_words': near_count,
                            'poses_address': 0x161a8, 'pose_words': near_pose,
                            'timing': 'Raw original DBRA counters. Helper17830 and caller16142 determine actual yields/contact effects.'},
            'fe08_tables': {'pointer_address': 0xfdf8, 'program_pointers': pointers, 'programs': programs,
                            'body_bases_address': 0xfd4e, 'body_bases': main_bases,
                            'fallback_bases_address': 0xfc56, 'fallback_bases': fallback_bases,
                            'fallback_sequence': 0xfc86,
                            'relative_contract': 'Signed WORD is added to its own address. Typed reads come from the original FE08 cursor/callback control flow; callback words and FD7E control marker are never exported as poses.'},
            'table_bytes': [{'start': a, 'end_exclusive': b, 'bytes_hex': rom[a:b].hex(),
                             'sha256': hashlib.sha256(rom[a:b]).hexdigest()} for a, b in table_ranges],
            'runtime_layers': {
                '0x16142': {'helper': 0x17188, 'queue_entry': 0x31a0, 'layers': ['body'],
                            'render_word': 'actor.word[0x20]', 'pose': 'base + poseword + (full facingWORD != 0 ? 3 : 0)',
                            'projection': '4580 ground XY; actor.height=1 is not passed as drawheight. 4730 then queues/caches projectedD2/D3/D4 and sortA0.',
                            'lod': 'LOD0 selects base0. For nonzeroLOD and unsigned projected scaleD0 < 0x00020000, doubleD0 and select base3. Otherwise use base[LOD].',
                            'clipping': 'Unsigned ((projectedX+0xe0)&0xffff)<0x1c0 and ((projectedY+0x80)&0xffff)<0x180 before choosing the graphic.',
                            'shadow': 'No additional shadow in17188. Later15510 uses already exported idle families.'},
                '0xfe08': {'helper': 0xfe6a, 'shared_helper': 0xfce4, 'queue_entry': 0x31a0,
                           'layers': ['body'], 'render_word': 'D5.high',
                           'graphic': '(WORD(*(410782) + 2*LOD40fc48) + WORD(A3) + D5.low) & 0xffff',
                           'projection': '4580 ground XY, then4730. No extra bodyheight, overlay, contact offset or shadow.',
                           'program_cursor': 'D6 is fully initialized atFE3E and exchanged withA0 byEXG; A3 is posecursor, A4 callback.',
                           'callback_sounds': {'0xfe9c': 0x86, '0xfd40': 0x89}}},
            'gallery_layer_contract': 'Static original-anchor body inventory only. All displayed images are single body composites. No synthetic shadow, screen/world projection, runtime queue order, timed movement or full audio engine is represented.',
            'scope': '32 original composite IDs and6 palette/flip renderwords. Includes all four typed FE08 programs and all three distinct16142 LOD/scale families. Crop/anchor/mirror review is independent of CPU execution equivalence.'}


def main():
    program_path = ROOT / 'build/pwrgoal/regions/maincpu.bin'
    rom = program_path.read_bytes()
    assert sha(program_path) == PROGRAM_SHA
    indices_path = ROOT / 'build/pwrgoal/assets/sprites/tiles.indices.bin'
    palette_path = ROOT / 'captures/walk-controlled-001/frame-002580-palette.bin'
    indices, palette = indices_path.read_bytes(), palette_path.read_bytes()
    atlas = ROOT / 'build/pwrgoal/ai-animations/atlases'
    manifest_path = atlas / 'atlases.json'
    manifest = json.loads(manifest_path.read_text())
    before_hash = sha(manifest_path)
    previous_added = len(manifest.get('m18_program', {}).get('added_graphic_ids', []))
    old_pages = [page for page in manifest['atlases'] if not page['file'].startswith(PREFIX)]
    old_page_sha = {page['file']: sha(atlas / page['file']) for page in old_pages}
    for variant in manifest['render_variants'].values():
        variant['graphics'] = {gid: record for gid, record in variant['graphics'].items()
                               if not record['atlas'].startswith(PREFIX)}
    old_records = {word: copy.deepcopy(v['graphics']) for word, v in manifest['render_variants'].items()}
    old_hash = canonical_sha(old_records)
    old_count = sum(map(len, old_records.values()))
    assert old_count >= 23816, 'M18 must run after the M17 asset export'
    old_ids = {int(gid) for variant in old_records.values() for gid in variant}
    meta = metadata(rom)
    ids = set(meta['graphic_ids'])
    assert sorted(map(int, manifest['render_variants'])) == meta['render_words']
    folder = atlas / PREFIX
    folder.mkdir(parents=True, exist_ok=True)
    pages, gallery_variants = [], {}
    checked = added_records = 0
    for word in meta['render_words']:
        graphics, page = _pack(rom, indices, palette, ids, word, folder, atlas_width=1536)
        width, _, rgba = read_png_rgba(folder / page['file'])
        for record in graphics.values():
            x, y, w, h = record['rect']
            crop = b''.join(rgba[((y + row) * width + x) * 4:((y + row) * width + x + w) * 4] for row in range(h))
            assert hashlib.sha256(crop).hexdigest() == record['native_rgba_sha256']
            checked += 1
            record['atlas'] = PREFIX + record['atlas']
        canonical = manifest['render_variants'][str(word)]['graphics']
        for gid, record in graphics.items():
            if gid in canonical:
                for key in ('anchor', 'native_rgba_sha256', 'tile_ids', 'record_address'):
                    assert canonical[gid][key] == record[key]
            else:
                canonical[gid] = record
                added_records += 1
        gallery_variants[str(word)] = {**manifest['render_variants'][str(word)], 'graphics': copy.deepcopy(graphics)}
        page['file'] = PREFIX + page['file']
        pages.append(page)
    meta['added_graphic_ids'] = sorted(ids - old_ids)
    manifest['m18_program'] = meta
    manifest['atlases'] = old_pages + pages
    manifest['distinct_graphic_ids'] = len({gid for v in manifest['render_variants'].values() for gid in v['graphics']})
    manifest['rendered_images'] = sum(len(v['graphics']) for v in manifest['render_variants'].values())
    manifest['ai_family_graphic_ids'] += len(ids - old_ids) - previous_added
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
    assert old_page_sha == {name: sha(atlas / name) for name in old_page_sha}
    preserved = {word: {gid: manifest['render_variants'][word]['graphics'][gid] for gid in records}
                 for word, records in old_records.items()}
    assert canonical_sha(preserved) == old_hash
    out = ROOT / 'build/pwrgoal/m18-assets'
    out.mkdir(parents=True, exist_ok=True)
    (out / 'animations.json').write_text(json.dumps(meta, indent=2) + '\n')
    gallery = {'atlases': pages, 'render_variants': gallery_variants}
    (out / 'gallery.html').write_text(GALLERY.replace('MANIFEST', json.dumps(gallery, separators=(',', ':')))
                                     .replace('META', json.dumps(meta, separators=(',', ':'))))
    sources = ['powergoal/m18_animations.py', 'powergoal/keeper_animations.py', 'powergoal/animations.py',
               'powergoal/frame_assets.py', 'tools/verify_sprite_captures.py']
    inputs = [program_path, indices_path, palette_path, manifest_path, out / 'animations.json', out / 'gallery.html']
    report = {'passed': True, 'new_graphic_ids': len(ids - old_ids), 'new_canonical_variants': added_records,
              'render_variants_checked': checked, 'preserved_old_record_count': old_count,
              'preserved_old_records_sha256': old_hash, 'existing_page_sha256': old_page_sha,
              'new_page_sha256': {page['file']: sha(atlas / page['file']) for page in pages},
              'manifest_before_export_sha256': before_hash,
              'source_sha256': {name: sha(ROOT / name) for name in sources},
              'input_sha256': {path.relative_to(ROOT).as_posix(): sha(path) for path in inputs},
              'gallery_atlas_pages': len(pages),
              'gallery_decoded_rgba_bytes': sum(p['width'] * p['height'] * 4 for p in pages),
              'method': 'Typed ROM control/data reads; independently decoded PNG crop hashes; exact preservation of all older canonical records and pages.',
              'original_instruction_cases_added': 0, 'scope': meta['scope']}
    (out / 'animation-validation.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({key: report[key] for key in ('new_graphic_ids', 'new_canonical_variants', 'render_variants_checked',
                                                 'preserved_old_record_count', 'gallery_decoded_rgba_bytes')}))


GALLERY = '''<!doctype html><meta charset="utf-8"><title>Power Goal — M18 beeldfamilies</title>
<style>body{background:#10241d;color:#eef6f2;font:17px/1.6 system-ui;margin:32px}main{max-width:1200px;margin:auto}a{color:#a7d7ff}select{font:inherit;margin:8px;padding:6px}canvas{width:100%;image-rendering:pixelated;background:#204f35;border:1px solid #76968a}p{max-width:95ch}</style>
<main><p><a href="../../../START-HIER.html">Projectoverzicht</a> · <a href="../../../docs/m18-assets.md">Assembly en beeldlagen</a></p><h1>Nabijheidsactie en FE08-scorer</h1>
<p>De oorspronkelijke lichaamsbeelden voor 0x16142 en alle vier FE08-programma's. Elke cel behoudt het eigen composietanker. De twee richtingen zijn aparte ROM-poses; het renderwoord kan die beelden vervolgens spiegelen. De werkelijke projectie, beweging en animatietiming volgen de spelcode.</p>
<label>Reeks <select id="group"></select></label><label>Detail <select id="detail"></select></label><label>Renderwoord <select id="word"></select></label><canvas id="stage" width="1920" height="700"></canvas><p id="status"></p></main>
<script>const manifest=MANIFEST,meta=META,canvas=document.querySelector('#stage'),ctx=canvas.getContext('2d'),group=document.querySelector('#group'),detail=document.querySelector('#detail'),word=document.querySelector('#word');ctx.imageSmoothingEnabled=false;
for(const g of meta.groups)group.add(new Option(g.title,g.key));for(const w of meta.render_words)word.add(new Option('0x'+w.toString(16),w));word.value='3';const images={};
function details(){const g=meta.groups.find(g=>g.key===group.value);detail.innerHTML='';for(let i=0;i<g.bases.length;i++)detail.add(new Option(g.detail_labels[i],i));detail.value='2'}details();
function layer(id,w,x,y,scale){const g=manifest.render_variants[w].graphics[id],r=g.rect,a=g.anchor;ctx.drawImage(images[g.atlas],...r,x-a[0]*scale,y-a[1]*scale,r[2]*scale,r[3]*scale)}
function draw(){const g=meta.groups.find(g=>g.key===group.value),base=g.bases[+detail.value];canvas.height=g.rows*350;ctx.imageSmoothingEnabled=false;ctx.fillStyle='#204f35';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='16px monospace';for(let i=0;i<g.poses.length;i++){const row=Math.floor(i/g.cols),col=i%g.cols,id=base+g.poses[i],x=(col+.5)*canvas.width/g.cols,y=180+row*350,scale=1.5;ctx.strokeStyle='#5e816a';ctx.beginPath();ctx.moveTo(x-7,y);ctx.lineTo(x+7,y);ctx.moveTo(x,y-7);ctx.lineTo(x,y+7);ctx.stroke();layer(id,word.value,x,y,scale);ctx.fillStyle='#eef6f2';ctx.fillText('0x'+id.toString(16)+' · pose '+g.poses[i],x-80,y+125);ctx.fillText('lichaam · eigen ROM-anker',x-115,y+146)}document.querySelector('#status').textContent=meta.graphic_ids.length+' oorspronkelijke beelden · '+meta.render_words.length+' renderwoorden · één lichaamslaag per cel.'}
Promise.all(manifest.atlases.map(p=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{images[p.file]=image;resolve()};image.onerror=reject;image.src='../ai-animations/atlases/'+p.file}))).then(draw);group.onchange=()=>{details();draw()};detail.onchange=word.onchange=draw;</script>'''

if __name__ == '__main__':
    main()
