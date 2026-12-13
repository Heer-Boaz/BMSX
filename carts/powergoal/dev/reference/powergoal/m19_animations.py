"""M19 presentation inventory, exact existing sprite checks and focused gallery.

No canonical atlas record or PNG is written. The ROM determines the selected
IDs, durations, height words, announcement strings and sound-command records.
The gallery is an anchor inventory, not a reconstruction of world projection.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import struct

from powergoal.animations import read_sequence, render_graphic
from tools.verify_sprite_captures import read_png_rgba

ROOT = Path(__file__).resolve().parents[1]
PROGRAM_SHA = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
BODY_WORDS = (2, 5, 0x31, 0x32)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def words(rom, address, count):
    return list(struct.unpack_from('>' + 'H' * count, rom, address))


def announcement(rom, identifier):
    pointer = 0x820a + identifier * 2
    record = pointer + struct.unpack_from('>h', rom, pointer)[0]
    sound, rows_minus_one = words(rom, record, 2)
    cursor, lines, glyphs = record + 4, [], {}
    for row in range(rows_minus_one + 1):
        last = cursor + struct.unpack_from('>h', rom, cursor)[0]
        text = rom[cursor + 3:last + 1]
        assert rom[cursor + 2] == 0 and rom[last + 1] == 0
        lines.append({'record': cursor, 'first': cursor + 3, 'last': last,
                      'ascii': text.decode('ascii'), 'bytes_hex': text.hex()})
        for character in text:
            mapped = rom[0x5d1e + character - 32]
            glyphs[str(character)] = {'map_address': 0x5d1e + character - 32,
                                     'mapped': mapped,
                                     'record': struct.unpack_from('>I', rom, 0x5c7e + mapped * 4)[0] if mapped < 128 else None}
        cursor = (last + 3) & ~1
    return {'id': identifier, 'pointer_word_address': pointer, 'record': record,
            'record_hex': rom[record:cursor].hex(), 'sound_word': sound,
            'lines': lines, 'glyphs': glyphs,
            'renderer': 'Existing announcement task829a and glyph helper5d5e; original tilemap writes are separate from the preview HUD.'}


def metadata(rom, audio, commands):
    variants = []
    for lod, pointer in enumerate((0x21f34, 0x21f44, 0x21f44)):
        sequence = read_sequence(rom, pointer)
        variants.append({'lod': lod, 'sequence_address': pointer,
                         'entries': sequence['entries'], 'termination': sequence['termination'],
                         'cycle_ticks': sequence['cycle_ticks'], 'overlay_table': 0x226f2,
                         'overlay_entries': words(rom, 0x226f2, len(sequence['entries']))})
    body = sorted({entry['graphic_id'] + direction for variant in variants
                   for entry in variant['entries'] for direction in range(8)})
    overlay = sorted({base + direction for variant in variants
                      for base in variant['overlay_entries'] for direction in range(8)})
    assert len(body) == 48 and len(overlay) == 24
    sounds = []
    command_records = {item['sound_id']: item for item in commands['records']}
    for identifier, role in ((3, 'CDF0 entry'), (0x87, 'CDF0 entry'),
                             (0x6e, 'keeper catch'), (0x6f, 'keeper deflection'),
                             (5, 'YELLOW CARD record'), (6, 'RED CARD record'),
                             (0xb4, 'CDF0 conditional sequence'), (0xa8, 'CDF0 conditional tail'),
                             (0xbb, 'external D458 sequence'), (0x1b, 'external D458 direct note')):
        command = command_records[identifier]
        raw = bytes.fromhex(command['record_hex'])
        assert rom[command['record_address']:command['record_address'] + len(raw)] == raw
        clips = [{key: waveform[key] for key in ('id', 'preview', 'preview_sha256', 'pcm', 'pcm_sha256')}
                 for waveform in audio['waveforms'] if identifier in waveform.get('controlled_sound_ids', [])]
        sounds.append({'sound_id': identifier, 'role': role, 'command': command, 'auditions': clips,
                       'preview_status': 'controlled direct-note audition available' if clips else 'sequence command; no single controlled audition mapping'})
    return {'schema': 'powergoal.m19-presentation-inventory.v1', 'program_sha256': PROGRAM_SHA,
            'keeper': {'entry': 0x1c7e6, 'setup': 0x1c714, 'body_helper': 0x228e2,
                       'overlay_helper': 0x22a2e, 'shadow_helper': 0x3220,
                       'body_render_words': list(BODY_WORDS), 'directions': 8, 'variants': variants,
                       'body_graphic_ids': body, 'overlay_graphic_ids': overlay,
                       'shadow': {'graphic_id': 0x3d5, 'render_word': 0, 'height': 0},
                       'height_table': 0x227e6, 'height_words': words(rom, 0x227e6, 24),
                       'counter24_read': {'address': 0x22816, 'word': words(rom, 0x22816, 1)[0]},
                       'lod_rule': 'LOD0 selects21f34; LOD1 and every other selector use original alias21f44.',
                       'body_rule': 'table[old animation index].graphic + actor.wordEC; four existing keeper renderwords.',
                       'overlay_rule': 'WORD(226f2 + max_signed(actor.word58,0)*2) + actor.wordEC, renderword0, only when carrying bit6 is set; called before body advances its index.',
                       'submission_order': ['ground shadow', 'optional held-ball overlay', 'cached body'],
                       'projection_contract': '1c7f8 projects current actorXY at ground height for shadow. Overlay/body use the separate cached front-door projection, established before this interval writes actor.height. The height table is not applied retroactively to the cached body.',
                       'timing_contract': 'Table countdowns1/1/40 yield2/2/41 table-cycle draws. Caller state, old index, initial countdown and contact/24-counter branches govern actual draws; the table cycle alone is not a full ready-jump timing proof.'},
            'announcements': [announcement(rom, identifier) for identifier in (13, 14, 15)],
            'sounds': sounds,
            'cdf0_presentation_scope': 'CDF0 has no direct ordinary body draw. Actor requests and announcement task25 have their own programs. D458 remains an explicit external screen/palette boundary; DWORD8b0f0018 passed to3ac0 is not a composite sprite ID.',
            'gallery_scope': 'ROM sprite pivots share a review anchor. Shadow, optional overlay and body retain their own original offsets. No world projection, height trajectory, timed native update, full F3 composition or complete audio-mixer claim.',
            'canonical_asset_mutations': 0, 'original_instruction_cases_added': 0}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    args = parser.parse_args()
    root = args.root.resolve()
    output = root / 'build/pwrgoal/m19-assets'
    atlas = root / 'build/pwrgoal/keeper-animations/atlases'
    rom_path = root / 'build/pwrgoal/regions/maincpu.bin'
    rom = rom_path.read_bytes()
    assert sha(rom_path) == PROGRAM_SHA
    manifest_path = atlas / 'atlases.json'
    manifest = json.loads(manifest_path.read_text())
    audio_path = root / 'build/pwrgoal/audio/audio-assets.json'
    commands_path = root / 'build/pwrgoal/audio/sound-commands.json'
    meta = metadata(rom, json.loads(audio_path.read_text()), json.loads(commands_path.read_text()))
    protected = {str(path.relative_to(root)): sha(path) for name in ('keeper', 'walk', 'match', 'ai')
                 for path in (root / f'build/pwrgoal/{name}-animations/atlases').rglob('*')
                 if path.is_file() and path.suffix in ('.json', '.png')}
    required = [(word, identifier) for word in BODY_WORDS for identifier in meta['keeper']['body_graphic_ids']]
    required += [(0, identifier) for identifier in meta['keeper']['overlay_graphic_ids'] + [0x3d5]]
    assert len(required) == 217
    selected = {'render_variants': {}, 'atlases': []}
    pages = set()
    for word, identifier in required:
        record = manifest['render_variants'][str(word)]['graphics'][str(identifier)]
        selected['render_variants'].setdefault(str(word), {'graphics': {}})['graphics'][str(identifier)] = record
        pages.add(record['atlas'])
    selected['atlases'] = [page for page in manifest['atlases'] if page['file'] in pages]
    indices_path = root / 'build/pwrgoal/assets/sprites/tiles.indices.bin'
    palette_path = root / manifest['palette_source']
    palette, indices = palette_path.read_bytes(), indices_path.read_bytes()
    assert sha(palette_path) == manifest['palette_sha256']
    checked = []
    for page in selected['atlases']:
        width, _, pixels = read_png_rgba(atlas / page['file'])
        for word, identifier in required:
            record = selected['render_variants'][str(word)]['graphics'][str(identifier)]
            if record['atlas'] != page['file']:
                continue
            native, raw = render_graphic(rom, indices, palette, identifier, render_word=word,
                                         screen_flip=manifest['screen_flip'], pen_mask=manifest['pen_mask'])
            x, y, w, h = record['rect']
            crop = b''.join(pixels[((y + row) * width + x) * 4:((y + row) * width + x + w) * 4] for row in range(h))
            assert crop == raw
            assert record['anchor'] == [-native['anchor_left'], -native['anchor_top']]
            assert hashlib.sha256(crop).hexdigest() == record['native_rgba_sha256']
            for key in ('record_address', 'tile_list_address', 'tile_ids', 'palette_bank'):
                assert record[key] == native[key]
            checked.append({'render_word': word, 'graphic_id': identifier, 'rgba_sha256': record['native_rgba_sha256']})
        del pixels
    for sound in meta['sounds']:
        for clip in sound['auditions']:
            for kind in ('pcm', 'preview'):
                assert sha(root / 'build/pwrgoal/audio' / clip[kind]) == clip[kind + '_sha256']
    output.mkdir(parents=True, exist_ok=True)
    (output / 'inventory.json').write_text(json.dumps(meta, indent=2) + '\n')
    (output / 'gallery.html').write_text(GALLERY.replace('MANIFEST', json.dumps(selected, separators=(',', ':')))
                                                   .replace('METADATA', json.dumps(meta, separators=(',', ':'))))
    assert all(sha(root / path) == digest for path, digest in protected.items())
    source_paths = ['powergoal/m19_animations.py', 'powergoal/animations.py', 'tools/verify_sprite_captures.py']
    input_paths = [rom_path, manifest_path, indices_path, palette_path, audio_path, commands_path]
    report = {'passed': True, 'method': 'ROM-selected inventory with freshly decoded composite RGBA equal to existing atlas crops and native anchors; no atlas mutation.',
              'checked_records': len(checked), 'body_records': 192, 'overlay_records': 24, 'shadow_records': 1,
              'atlas_pages_used': len(pages), 'canonical_assets_unchanged': protected, 'checked_record_hashes': checked,
              'new_graphic_ids': 0, 'new_canonical_pages': 0, 'original_instruction_cases_added': 0,
              'source_sha256': {path: sha(root / path) for path in source_paths},
              'input_sha256': {str(path.relative_to(root)): sha(path) for path in input_paths}}
    (output / 'export-validation.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({key: report[key] for key in ('passed', 'checked_records', 'atlas_pages_used', 'new_graphic_ids', 'new_canonical_pages')}))


GALLERY = '''<!doctype html><meta charset="utf-8"><title>M19 · keepersprong</title>
<style>body{background:#142c22;color:#e8f3eb;font:16px system-ui;margin:28px}main{max-width:1280px;margin:auto}canvas{width:100%;image-rendering:pixelated;background:#204f35}select{font:inherit;margin:12px;padding:5px}p{line-height:1.55}</style>
<main><h1>Keepersprong · oorspronkelijke beeldselectie</h1><p>Assembly 0x1c7e6 · tabellen 0x21f34 / 0x21f44 · acht richtingen · schaduw 0x3d5 · baloverlay 0x226f2.</p>
<p>Iedere cel deelt één controleanker. Dit is een beeldinventaris: de afzonderlijke grondprojectie en eerdere bodyprojectie van een wedstrijdframe worden hier niet gesimuleerd.</p>
<label>LOD <select id="lod"></select></label><label>Renderwoord <select id="word"></select></label><label>Baloverlay <select id="overlay"></select></label><canvas id="stage" width="1920" height="960"></canvas><p id="status"></p></main>
<script>const manifest=MANIFEST,meta=METADATA,canvas=document.querySelector('#stage'),ctx=canvas.getContext('2d'),lod=document.querySelector('#lod'),word=document.querySelector('#word'),overlay=document.querySelector('#overlay');
for(const v of meta.keeper.variants)lod.add(new Option('LOD '+v.lod+' / 0x'+v.sequence_address.toString(16),v.lod));for(const w of meta.keeper.body_render_words)word.add(new Option('0x'+w.toString(16),w));word.value='5';for(const v of[0,1])overlay.add(new Option(v?'Met bal':'Zonder bal',v));overlay.value='1';const images={};
function layer(id,w,x,y,scale){const g=manifest.render_variants[w].graphics[id],r=g.rect,a=g.anchor;ctx.drawImage(images[g.atlas],...r,x-a[0]*scale,y-a[1]*scale,r[2]*scale,r[3]*scale)}
function draw(){const v=meta.keeper.variants[+lod.value];ctx.imageSmoothingEnabled=false;ctx.fillStyle='#204f35';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='16px monospace';for(let pose=0;pose<3;pose++)for(let direction=0;direction<8;direction++){const x=120+direction*240,y=185+pose*320,scale=1.3,body=v.entries[pose].graphic_id+direction;ctx.strokeStyle='#73987e';ctx.beginPath();ctx.moveTo(x-8,y);ctx.lineTo(x+8,y);ctx.moveTo(x,y-8);ctx.lineTo(x,y+8);ctx.stroke();layer(meta.keeper.shadow.graphic_id,0,x,y,scale);if(+overlay.value)layer(v.overlay_entries[pose]+direction,0,x,y,scale);layer(body,word.value,x,y,scale);ctx.fillStyle='#eef6f2';ctx.fillText('0x'+body.toString(16)+' · richting '+direction,x-92,y+103);ctx.fillText('pose '+pose+' · '+v.entries[pose].ticks+' tabelticks',x-100,y+124)}document.querySelector('#status').textContent='24 cellen · schaduw → '+(+overlay.value?'baloverlay → ':'')+'body. LOD1 en2 delen de oorspronkelijke tabel; callerduur en projectie zijn apart.'}
Promise.all(manifest.atlases.map(p=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{images[p.file]=image;resolve()};image.onerror=reject;image.src='../keeper-animations/atlases/'+p.file}))).then(draw);lod.onchange=word.onchange=overlay.onchange=draw;</script>'''


if __name__ == '__main__':
    main()
