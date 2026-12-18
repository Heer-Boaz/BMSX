"""Append scorer10296/10118 original composites without moving old atlas records.

Literal base/pose tables define20 IDs. Six original render words add120 crops.
The gallery is an image inventory, not a reconstruction of world projection.
"""
import copy
import hashlib
import json
from pathlib import Path
import struct
from powergoal.keeper_animations import _pack
from powergoal.animations import render_graphic
from powergoal.frame_assets import _write_rgba_png
from tools.verify_sprite_captures import read_png_rgba
ROOT=Path(__file__).resolve().parents[1]
PREFIX='scorer-variants/'
PROGRAM_SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def records_sha(records):return hashlib.sha256(json.dumps(records,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def words(rom,address,count):return list(struct.unpack_from('>'+str(count)+'H',rom,address))
def main():
    program_path=ROOT/'build/pwrgoal/regions/maincpu.bin';rom=program_path.read_bytes();assert hashlib.sha256(rom).hexdigest()==PROGRAM_SHA
    indices_path=ROOT/'build/pwrgoal/assets/sprites/tiles.indices.bin';indices=indices_path.read_bytes()
    palette_path=ROOT/'captures/walk-controlled-001/frame-002580-palette.bin';palette=palette_path.read_bytes()
    atlas=ROOT/'build/pwrgoal/ai-animations/atlases';manifest_path=atlas/'atlases.json';manifest=json.loads(manifest_path.read_text())
    manifest_before=sha(manifest_path);prior_added=len(manifest.get('scorer_variants_program',{}).get('added_graphic_ids',[]))
    old_pages=[p for p in manifest['atlases'] if not p['file'].startswith(PREFIX)]
    old_page_sha={p['file']:sha(atlas/p['file']) for p in old_pages}
    for variant in manifest['render_variants'].values():variant['graphics']={gid:record for gid,record in variant['graphics'].items() if not record['atlas'].startswith(PREFIX)}
    old_records={word:copy.deepcopy(v['graphics']) for word,v in manifest['render_variants'].items()};old_hash=records_sha(old_records)
    old_ids={int(gid) for v in old_records.values() for gid in v}
    overlay_bases=words(rom,0x1025c,3);body_bases=words(rom,0x100ae,3)
    word_table=words(rom,0x10262,21);assert word_table[-1]==0xffd6
    long_table=list(struct.unpack_from('>25I',rom,0x100b4));assert long_table[-1]==0
    overlay_poses=sorted(set(word_table[1:-1:2]));body_poses=sorted({value&65535 for value in long_table if value and not value&0x80000000})
    assert overlay_poses==body_poses==list(range(10))
    groups=[{'key':'scorer10296','title':'0x10296: overlay boven het bestaande loopbeeld','entry':0x10296,'bases':overlay_bases,'poses':overlay_poses,'rows':2,'cols':5,'role':'overlay','shadow':False},
            {'key':'scorer10118','title':'0x10118: lichaam en afzonderlijke grondschaduw','entry':0x10118,'bases':body_bases,'poses':body_poses,'rows':2,'cols':5,'role':'body','shadow':True}]
    ids={base+pose for g in groups for base in g['bases'] for pose in g['poses']};assert len(ids)==20
    render_words=sorted(map(int,manifest['render_variants']));assert render_words==[0,3,6,32768,32771,32774]
    folder=atlas/PREFIX;folder.mkdir(parents=True,exist_ok=True)
    pages=[];gallery_variants={};checked=added_variants=0
    for word in render_words:
        graphics,page=_pack(rom,indices,palette,ids,word,folder,atlas_width=1536)
        width,height,rgba=read_png_rgba(folder/page['file'])
        for record in graphics.values():
            x,y,w,h=record['rect'];crop=b''.join(rgba[((y+row)*width+x)*4:((y+row)*width+x+w)*4] for row in range(h))
            assert hashlib.sha256(crop).hexdigest()==record['native_rgba_sha256'];checked+=1
            record['atlas']=PREFIX+record['atlas']
        canonical=manifest['render_variants'][str(word)]['graphics']
        for gid,record in graphics.items():
            if gid in canonical:
                assert canonical[gid]['anchor']==record['anchor'];assert canonical[gid]['native_rgba_sha256']==record['native_rgba_sha256']
            else:canonical[gid]=record;added_variants+=1
        gallery_variants[str(word)]={**manifest['render_variants'][str(word)],'graphics':copy.deepcopy(graphics)}
        page['file']=PREFIX+page['file'];pages.append(page)
    shadow=manifest['render_variants']['0']['graphics'][str(0x3d5)]
    shadow_meta,shadow_rgba=render_graphic(rom,indices,palette,0x3d5,render_word=0)
    assert hashlib.sha256(shadow_rgba).hexdigest()==shadow['native_rgba_sha256']
    shadow_file=PREFIX+'gallery-shadow.png';_write_rgba_png(atlas/shadow_file,shadow_meta['width'],shadow_meta['height'],shadow_rgba)
    gallery_variants['0']['graphics'][str(0x3d5)]={**shadow,'atlas':shadow_file,'rect':[0,0,shadow_meta['width'],shadow_meta['height']]}
    metadata={'family':'scorer-variants','program_sha256':PROGRAM_SHA,'entries':[0x10296,0x10118],'graphic_ids':sorted(ids),'render_words':render_words,'added_graphic_ids':sorted(ids-old_ids),'groups':groups,
              'tables':{'overlay_bases':{'address':0x1025c,'words':overlay_bases},'duration_pose_word':{'address':0x10262,'end':0x1028c,'words':word_table,'negative_word':'0xffd6 is signed rewind from advanced A3, not a pose; original repeat counter is3'},
                        'body_bases':{'address':0x100ae,'words':body_bases},'duration_pose_tagged_long':{'address':0x100b4,'end':0x10118,'longs':long_table,'encoding':'Positive LONG = highword duration, lowword pose. Negative LONG = callbackaddress with bit31 set; clear bit31 and call. Zero branches to f5f0.'}},
              'callbacks':{'0x101f4':'speed16','0x101fc':'speed0','0x1023a':'clear height/phase; D6=4','0xfd40':'sound0x89','0x10246':'sound0x74; clear height/phase; D6=0'},
              'runtime_layers':{'0x10296':{'queue_order':['existing walk image through10d52 and its own projection/clipping','new overlay1277+pose throughdad4 offset and31a0'],'overlay_contact_offset':1,'height':'Overlay uses originaldad4 projection; inventory does not merge it into the walk graphic.'},
                                '0x10118':{'queue_order':['body1002+pose via45fa/4730/31a0','ground shadow03d5 word0 via4580/4730/3220'],'height':'Body projection receives per-update D4. Phase byte0 gives D4=0 without necessarily overwriting actor+0a. Shadow uses independent ground projection.'}},
              'shadow':{'graphic_id':0x3d5,'render_word':0,'canonical_record_unchanged':True},
              'gallery_layer_contract':'Static original-anchor inventory. 10296 displays its overlay alone. 10118 draws shadow before body for legibility at a shared demonstration anchor; this canvas painter order is not original F3 queue/sort order or a timed height trajectory.',
              'scope':'20 original ROM composite IDs and6 render words. Captured fixedpalette, exact compositeanchors and mirrored pixels. Timing, movement, actual projection, originalcall order and audio belong to C/oracle/naturalcapture evidence; no fullF3screen or soundengine claim.'}
    out=ROOT/'build/pwrgoal/scorer-variants';out.mkdir(exist_ok=True,parents=True)
    manifest['scorer_variants_program']=metadata;manifest['atlases']=old_pages+pages
    manifest['distinct_graphic_ids']=len({gid for v in manifest['render_variants'].values() for gid in v['graphics']})
    manifest['rendered_images']=sum(len(v['graphics']) for v in manifest['render_variants'].values())
    manifest['ai_family_graphic_ids']+=len(ids-old_ids)-prior_added
    manifest_path.write_text(json.dumps(manifest,indent=2)+'\n')
    assert old_page_sha=={name:sha(atlas/name) for name in old_page_sha}
    preserved={word:{gid:manifest['render_variants'][word]['graphics'][gid] for gid in records} for word,records in old_records.items()}
    assert records_sha(preserved)==old_hash
    (out/'animations.json').write_text(json.dumps(metadata,indent=2)+'\n')
    gallery_pages=pages+[{'file':shadow_file,'width':shadow_meta['width'],'height':shadow_meta['height'],'render_word':0,'graphic_count':1}]
    gallery_manifest={'atlases':gallery_pages,'render_variants':gallery_variants}
    (out/'gallery.html').write_text(GALLERY.replace('MANIFEST',json.dumps(gallery_manifest,separators=(',',':'))).replace('META',json.dumps(metadata,separators=(',',':'))))
    sources=['powergoal/scorer_variant_animations.py','powergoal/keeper_animations.py','powergoal/animations.py','powergoal/frame_assets.py','tools/verify_sprite_captures.py']
    report={'passed':True,'program_sha256':PROGRAM_SHA,'palette_sha256':sha(palette_path),'sprite_indices_sha256':sha(indices_path),
            'new_graphic_ids':len(ids-old_ids),'new_canonical_variants':added_variants,'render_variants_checked':checked,
            'preserved_old_record_count':sum(len(v) for v in old_records.values()),'preserved_old_records_sha256':old_hash,'existing_page_sha256':old_page_sha,
            'new_page_sha256':{p['file']:sha(atlas/p['file']) for p in pages},'gallery_shadow':{'file':shadow_file,'sha256':sha(atlas/shadow_file),'native_rgba_sha256':shadow['native_rgba_sha256'],'original_atlas_record_unchanged':True},
            'manifest_before_export_sha256':manifest_before,'manifest_sha256':sha(manifest_path),'metadata_sha256':sha(out/'animations.json'),
            'source_sha256':{name:sha(ROOT/name) for name in sources},'gallery_atlas_pages':len(gallery_pages),'gallery_decoded_rgba_bytes':sum(p['width']*p['height']*4 for p in gallery_pages),
            'method':'Literal ROM tables; independently decoded PNG crop hashes; exact preservation of every older canonical record and PNG page.',
            'original_instruction_cases_added':0,'scope':metadata['scope']}
    (out/'animation-validation.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:report[k] for k in ('new_graphic_ids','new_canonical_variants','render_variants_checked','preserved_old_record_count','gallery_decoded_rgba_bytes')}))

GALLERY='''<!doctype html><meta charset="utf-8"><title>Power Goal — scoreranimaties 0x10296 / 0x10118</title>
<style>body{background:#10241d;color:#eef6f2;font:17px/1.6 system-ui;margin:32px}main{max-width:1200px;margin:auto}a{color:#a7d7ff}select{font:inherit;margin:8px;padding:6px}canvas{width:100%;image-rendering:pixelated;background:#204f35;border:1px solid #76968a}p{max-width:95ch}</style>
<main><p><a href="../../../START-HIER.html">Projectoverzicht</a> · <a href="../../../docs/scorer-variant-assets.md">Assembly en beeldlagen</a></p><h1>Twee oorspronkelijke scorervarianten</h1>
<p>Alle tien poses per variant, met hun originele composietankers. Bij 0x10296 is alleen de nieuwe overlay getoond; de spelcode tekent daaronder het bestaande loopbeeld. Bij 0x10118 staat de grondschaduw op een vast voorbeeldanker. De werkelijke hoogte, projectie, wachttijd en tekenvolgorde volgen de oorspronkelijke spelcode.</p>
<label>Reeks <select id="group"></select></label><label>Detail <select id="detail"></select></label><label>Renderwoord <select id="word"></select></label><canvas id="stage" width="1920" height="700"></canvas><p id="status"></p></main>
<script>const manifest=MANIFEST,meta=META,canvas=document.querySelector('#stage'),ctx=canvas.getContext('2d'),group=document.querySelector('#group'),detail=document.querySelector('#detail'),word=document.querySelector('#word');ctx.imageSmoothingEnabled=false;
for(const g of meta.groups)group.add(new Option(g.title,g.key));for(let i=0;i<3;i++)detail.add(new Option('Tabelslot '+i,i));detail.value='2';for(const w of meta.render_words)word.add(new Option('0x'+w.toString(16),w));word.value='3';const images={};
function layer(id,w,x,y,scale){const g=manifest.render_variants[w].graphics[id],r=g.rect,a=g.anchor;ctx.drawImage(images[g.atlas],...r,x-a[0]*scale,y-a[1]*scale,r[2]*scale,r[3]*scale)}
function draw(){const g=meta.groups.find(g=>g.key===group.value),base=g.bases[+detail.value];canvas.height=g.rows*350;ctx.imageSmoothingEnabled=false;ctx.fillStyle='#204f35';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='16px monospace';for(let i=0;i<g.poses.length;i++){const row=Math.floor(i/g.cols),col=i%g.cols,id=base+g.poses[i],x=(col+.5)*canvas.width/g.cols,y=160+row*350,scale=1.5;if(g.shadow)layer(0x3d5,'0',x,y,scale);layer(id,word.value,x,y,scale);ctx.fillStyle='#eef6f2';ctx.fillText('0x'+id.toString(16)+' · pose '+g.poses[i],x-80,y+125);ctx.fillText(g.role==='overlay'?'overlay zonder loopbeeld':'lichaam + ankervoorbeeld',x-115,y+146)}document.querySelector('#status').textContent=meta.graphic_ids.length+' oorspronkelijke beelden · '+meta.render_words.length+' renderwoorden · vaste oorspronkelijke ankers; de code bepaalt de animatietiming.'}
Promise.all(manifest.atlases.map(p=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{images[p.file]=image;resolve()};image.onerror=reject;image.src='../ai-animations/atlases/'+p.file}))).then(draw);group.onchange=detail.onchange=word.onchange=draw;</script>'''
if __name__=='__main__':main()
