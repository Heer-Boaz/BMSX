"""Original kickoff poses and the receiving team's ordinary preview sprites.

This exporter preserves the full render word, including its flip bits. It does
not supply the original match camera, changing palettes or teammate AI.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import struct
from powergoal.keeper_animations import _pack
from powergoal.animations import FRAME_RATE


def export(rom: bytes, indices: bytes, palette: bytes, walk: dict, keeper: dict, output: Path) -> dict:
    output.mkdir(parents=True, exist_ok=True)
    bases=[list(struct.unpack_from('>3H',rom,address)) for address in (0x1072a,0x10730)]
    entries=[]
    pointer=0x10736
    while True:
        raw=struct.unpack_from('>H',rom,pointer)[0]
        if not raw:break
        offset=struct.unpack_from('>H',rom,pointer+2)[0]
        ticks=(raw&255) if raw&0x8000 else raw
        entries.append({'rom_address':pointer,'countdown_word':raw,'pose_offset':offset,
                        'draw_updates':ticks-(1 if not entries else 0),'release_ball':bool(raw&0x8000)})
        pointer+=4
        if len(entries)>16:raise ValueError('Unbounded kickoff sequence')
    kickoff_ids={base+entry['pose_offset'] for row in bases for base in row for entry in entries}
    support_ids=set(map(int,walk['graphics']))|set(map(int,keeper['render_variants']['6']['graphics']))
    variants={};pages=[]
    for word,ids in ((3,support_ids|kickoff_ids),(6,kickoff_ids),(0x8003,kickoff_ids),(0x8006,kickoff_ids)):
        graphics,page=_pack(rom,indices,palette,ids,word,output)
        variants[str(word)]={'render_word':word,'graphics':graphics};pages.append(page)
    result={'program_sha256':hashlib.sha256(rom[:0x100000]).hexdigest(),
            'palette_sha256':hashlib.sha256(palette).hexdigest(),
            'render_variants':variants,'atlases':pages,'screen_flip':True,'pen_mask':63,
            'clock_hz':{'numerator':FRAME_RATE.numerator,'denominator':FRAME_RATE.denominator},
            'kickoff':{'routine':0x10748,'sequence_address':0x10736,'bases':bases,'entries':entries,
                       'base_table_addresses':[0x1072a,0x10730],
                       'base_choice':'Direction high bit selects row; original LOD word selects column',
                       'render_word':'actor+20, with bit15 added for team flag1',
                       'draw_updates':sum(entry['draw_updates'] for entry in entries),
                       'timing':'Decrement before draw; first countdown loses one initial update. Signed count marker releases the ball.'},
            'kickoff_distinct_graphic_ids':len(kickoff_ids),
            'ordinary_support_graphic_ids':len(support_ids),
            'rendered_images':sum(len(v['graphics']) for v in variants.values()),
            'scope':'Kickoff poses plus existing ordinary/receive IDs in render word3 for the two stationary receiving actors. Fixed captured palette; no new teammate AI or original camera.'}
    (output/'atlases.json').write_text(json.dumps(result,indent=2)+'\n')
    return result


def validate(directory: Path,manifest: dict) -> dict:
    from tools.verify_sprite_captures import read_png_rgba
    pages={page['file']:read_png_rgba(directory/page['file']) for page in manifest['atlases']}
    count=0
    for word,variant in manifest['render_variants'].items():
        for item in variant['graphics'].values():
            width,height,rgba=pages[item['atlas']];x,y,w,h=item['rect']
            assert min(x,y)>=0 and x+w<=width and y+h<=height
            crop=b''.join(rgba[((y+row)*width+x)*4:((y+row)*width+x+w)*4] for row in range(h))
            assert hashlib.sha256(crop).hexdigest()==item['native_rgba_sha256']
            assert item['render_word']==int(word);count+=1
    lookups=0
    for row in manifest['kickoff']['bases']:
        for base in row:
            for entry in manifest['kickoff']['entries']:
                for word in (3,6,0x8003,0x8006):
                    assert str(base+entry['pose_offset']) in manifest['render_variants'][str(word)]['graphics'];lookups+=1
    report={'passed':True,'atlas_crops_checked':count,'kickoff_pose_lookups_checked':lookups,
            'atlas_files_checked':len(pages),'scope':'Packed RGBA and complete kickoff LOD/base/pose/render-word lookup; original sequence timing is separately compared in match validation.'}
    (directory/'packing-validation.json').write_text(json.dumps(report,indent=2)+'\n')
    return report


def gallery(manifest: dict,directory: Path) -> None:
    template='''<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Power Goal · aftrap</title><style>
body{margin:0;background:#111b23;color:#eef6fa;font:17px/1.6 system-ui}main{max-width:1000px;margin:auto;padding:32px 24px}h1{font-size:38px;line-height:1.2}p{color:#bbccd7}a{color:#a7d7ff}select,button{padding:9px 14px;background:#263a49;color:white;border:1px solid #587282;border-radius:7px;font:inherit;margin:5px}canvas{width:100%;max-width:720px;background:#183c2b;border-radius:12px;image-rendering:pixelated}.meta{font:14px/1.8 monospace}</style></head><body><main><p><a href="../../../START-HIER.html">Projectoverzicht</a> · <a href="../../../docs/match.md">Aftraplogica en bewijs</a></p><h1>De oorspronkelijke aftrap</h1><p>Vier segmenten, drie verschillende poses en 39 tekenupdates. De bal wordt op update16 vrijgegeven. De keeper-/wedstrijdcode kiest de echte richting en ontvanger; deze viewer toont alleen de teruggewonnen animatiereeks.</p>
<div><label>Richting <select id="row"><option value="0">Eerste basistabel</option><option value="1">Tweede basistabel</option></select></label><label>Detail <select id="lod"><option value="0">0</option><option value="1">1</option><option value="2">2</option></select></label><label>Renderwoord <select id="word"><option>32771</option><option>3</option><option>6</option><option>32774</option></select></label><button id="play">Pauzeren</button></div><canvas id="stage" width="720" height="420"></canvas><p class="meta" id="meta"></p><p>Volledig renderwoord, oorspronkelijke spiegeling, samengestelde sprite en anker behouden. De achtergrond en schaal in deze viewer zijn presentatiewerk; het palet komt uit één vastgelegde wedstrijdframe.</p></main><script>
const m=@@MANIFEST@@,canvas=document.querySelector('#stage'),ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
const images={};let tick=0,last=0,playing=true;
document.querySelector('#play').onclick=()=>{playing=!playing;document.querySelector('#play').textContent=playing?'Pauzeren':'Afspelen'};
function draw(){const row=+document.querySelector('#row').value,lod=+document.querySelector('#lod').value,word=document.querySelector('#word').value;let n=tick,part=m.kickoff.entries[0];for(const e of m.kickoff.entries){part=e;if(n<e.draw_updates)break;n-=e.draw_updates}const id=m.kickoff.bases[row][lod]+part.pose_offset,g=m.render_variants[word].graphics[id],r=g.rect,a=g.anchor;ctx.fillStyle='#183c2b';ctx.fillRect(0,0,720,420);ctx.strokeStyle='#8ba996';ctx.beginPath();ctx.moveTo(20,350);ctx.lineTo(700,350);ctx.stroke();ctx.drawImage(images[g.atlas],...r,360-a[0]*2,350-a[1]*2,r[2]*2,r[3]*2);document.querySelector('#meta').textContent=`Update ${tick+1}/39 · graphic 0x${id.toString(16)} · renderwoord ${word}${tick===15?' · BAL VRIJ':''}`;}
function frame(now){if(!last)last=now;if(playing&&now-last>=1000*m.clock_hz.denominator/m.clock_hz.numerator){tick=(tick+Math.floor((now-last)/(1000*m.clock_hz.denominator/m.clock_hz.numerator)))%39;last=now}if(!playing)last=now;draw();requestAnimationFrame(frame)}
Promise.all(m.atlases.map(p=>new Promise((resolve,reject)=>{const i=new Image();i.onload=resolve;i.onerror=reject;i.src='atlases/'+p.file;images[p.file]=i}))).then(()=>requestAnimationFrame(frame));
</script></body></html>'''
    (directory/'index.html').write_text(template.replace('@@MANIFEST@@',json.dumps(manifest,separators=(',',':'))))


def main():
    root=Path(__file__).resolve().parents[1]
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path,default=root/'build/pwrgoal/match-animations');args=p.parse_args()
    rom=(root/'build/pwrgoal/regions/maincpu.bin').read_bytes()
    indices=(root/'build/pwrgoal/assets/sprites/tiles.indices.bin').read_bytes()
    palette=(root/'captures/walk-controlled-001/frame-002580-palette.bin').read_bytes()
    walk=json.loads((root/'build/pwrgoal/walk-animations/atlases/atlases.json').read_text())
    keeper=json.loads((root/'build/pwrgoal/keeper-animations/atlases/atlases.json').read_text())
    manifest=export(rom,indices,palette,walk,keeper,args.out/'atlases')
    manifest['palette_source']='captures/walk-controlled-001/frame-002580-palette.bin'
    (args.out/'atlases/atlases.json').write_text(json.dumps(manifest,indent=2)+'\n')
    report=validate(args.out/'atlases',manifest);gallery(manifest,args.out)
    print(json.dumps({'rendered_images':manifest['rendered_images'],'kickoff_ids':manifest['kickoff_distinct_graphic_ids'],'packing':report},indent=2))
if __name__=='__main__':main()
