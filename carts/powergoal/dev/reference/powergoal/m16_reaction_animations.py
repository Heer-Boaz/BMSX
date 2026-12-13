"""Incremental official-contact/front-ball atlases from literal original tables.

Existing PNG pages and every existing crop record are preserved. Gallery-only
duplicates keep these small inventories independent of large global pages.
Run with: python3 -m powergoal.m16_reaction_animations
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
PREFIX='m16-reactions/'
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def record_hash(records):return hashlib.sha256(json.dumps(records,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def wordlist(rom,address,count):return list(struct.unpack_from('>'+str(count)+'H',rom,address))
def main():
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes();assert hashlib.sha256(rom).hexdigest()==SHA
    indices=(ROOT/'build/pwrgoal/assets/sprites/tiles.indices.bin').read_bytes()
    palette_path=ROOT/'captures/walk-controlled-001/frame-002580-palette.bin';palette=palette_path.read_bytes()
    atlas=ROOT/'build/pwrgoal/ai-animations/atlases';manifest_path=atlas/'atlases.json';manifest=json.loads(manifest_path.read_text())
    previous_manifest_hash=sha(manifest_path)
    prior_added=sum(len(manifest.get(k,{}).get('added_graphic_ids',[])) for k in ('official_contact_program','front_ball_program'))
    previous_pages=[p for p in manifest['atlases'] if not p['file'].startswith(PREFIX)]
    old_page_hashes={p['file']:sha(atlas/p['file']) for p in previous_pages}
    for variant in manifest['render_variants'].values():variant['graphics']={k:v for k,v in variant['graphics'].items() if not v['atlas'].startswith(PREFIX)}
    old_records={word:copy.deepcopy(v['graphics']) for word,v in manifest['render_variants'].items()}
    old_record_hash=record_hash(old_records);old_ids={int(k) for v in old_records.values() for k in v}
    air=wordlist(rom,0x717a,6);getup=wordlist(rom,0x7186,6);spin=wordlist(rom,0x7384,3);alternate=wordlist(rom,0x7438,3)
    groups=[]
    def group(key,title,bases,rows,cols,pose_stride,direction_stride,shadow=False,overlay=0):
        return dict(key=key,title=title,bases=bases,rows=rows,cols=cols,pose_stride=pose_stride,direction_stride=direction_stride,shadow=shadow,overlay=overlay)
    groups.append(group('spin','Draaifase',spin,1,8,0,1))
    for label,bases in (('air',air),('getup',getup)):
        for variant in range(2):groups.append(group(label+str(variant),'Val- en grondposes' if label=='air' else 'Opstaan',bases[variant*3:variant*3+3],6,4,1,6,label=='air'))
    groups.append(group('alternate','Gepaarde reactie',alternate,3,5,5,1,False,15))
    official_ids={base+row*g['pose_stride']+col*g['direction_stride']+extra for g in groups for base in g['bases'] for row in range(g['rows']) for col in range(g['cols']) for extra in ((0,g['overlay']) if g['overlay'] else (0,))}
    front_bases=wordlist(rom,0x31c4a,4)
    front_groups=[group('front','Vier poses × acht richtingen',front_bases,4,8,8,1,True)]
    front_ids={base+pose*8+direction for base in front_bases for pose in range(4) for direction in range(8)}
    families=[('official-contact','official_contact_program',official_ids,[0],groups,
               {'entries':[0x71ea,0x738a],'tables':{'air':{'address':0x717a,'bases':air},'getup':{'address':0x7186,'bases':getup},'spin':{'address':0x7384,'bases':spin},'alternate':{'address':0x7438,'bases':alternate}},
                'count_pose_tables':{hex(a):wordlist(rom,a,(b-a)//2) for a,b in ((0x7192,0x71aa),(0x71aa,0x71c4),(0x743e,0x74c4))},
                'projection_note':'Airborne body uses originalheight; shadow has independentgroundprojection. Static inventory aligns originalanchors without fabricating a worldheighttrajectory. Groundpose rows do not imply an additionalshadow runtimecall. Alternate body andoverlay share oneanchor; originalword0 only.'}),
              ('front-ball','front_ball_program',front_ids,list(map(int,manifest['render_variants'])),front_groups,
               {'entries':[0x31810,0x31818,0x319ce,0x319d6],'table':0x31c4a,'bases':front_bases,'pose_words':[0,1,2,3],
                'projection_note':'Actualposeindex=(actor+5a)<<3 plusfacingdirection. LOD0 retainsbase0; otherLOD maychoosefourthbase when projectedscale<0x20000. Independentgroundshadow; bodyheight follows standing/jumpingC. Inventory doesnot replace timedlogic.'})]
    shadow=manifest['render_variants']['0']['graphics'][str(0x3d5)]
    sm,srgba=render_graphic(rom,indices,palette,0x3d5,render_word=0)
    assert hashlib.sha256(srgba).hexdigest()==shadow['native_rgba_sha256']
    shadow_name=PREFIX+'gallery-shadow.png';(atlas/PREFIX).mkdir(exist_ok=True,parents=True)
    _write_rgba_png(atlas/shadow_name,sm['width'],sm['height'],srgba)
    gallery_shadow={**shadow,'atlas':shadow_name,'rect':[0,0,sm['width'],sm['height']]}
    pages=[];reports=[];total_added=0
    for family,key,ids,words,family_groups,extra in families:
        out=ROOT/'build/pwrgoal'/family;out.mkdir(exist_ok=True,parents=True)
        folder=atlas/PREFIX/family;folder.mkdir(exist_ok=True,parents=True)
        family_pages=[];gallery_variants={};checked=0;added_variant=0
        added=ids-old_ids;total_added+=len(added)
        for word in words:
            graphics,page=_pack(rom,indices,palette,ids,word,folder,atlas_width=1536)
            width,height,rgba=read_png_rgba(folder/page['file'])
            for record in graphics.values():
                x,y,w,h=record['rect'];crop=b''.join(rgba[((y+row)*width+x)*4:((y+row)*width+x+w)*4] for row in range(h))
                assert hashlib.sha256(crop).hexdigest()==record['native_rgba_sha256']
                record['atlas']=PREFIX+family+'/'+record['atlas'];checked+=1
            canonical=manifest['render_variants'][str(word)]['graphics']
            for gid,record in graphics.items():
                if gid not in canonical:canonical[gid]=record;added_variant+=1
                else:
                    # Previously present originalcrops stay at their oldplace.
                    assert canonical[gid]['native_rgba_sha256']==record['native_rgba_sha256']
                    assert canonical[gid]['anchor']==record['anchor']
            page['file']=PREFIX+family+'/'+page['file'];family_pages.append(page);pages.append(page)
            gallery_variants[str(word)]={**manifest['render_variants'][str(word)],'graphics':copy.deepcopy(graphics)}
        if '0' not in gallery_variants:gallery_variants['0']={'graphics':{}}
        gallery_variants['0']['graphics'][str(0x3d5)]=gallery_shadow
        gallery_pages=family_pages+[{'file':shadow_name,'render_word':0,'width':sm['width'],'height':sm['height'],'graphic_count':1}]
        metadata={'family':family,'program_sha256':SHA,'graphic_ids':sorted(ids),'render_words':words,'groups':family_groups,
                  'added_graphic_ids':sorted(added),'shadow':{'graphic_id':0x3d5,'render_word':0},
                  'scope':'Literal originalROM composites, originalanchors and fixed capturedpalette. Poseinventory; originalC/oracle/naturalcaptures supplyactiontiming andsound. No fullF3screen or musicengineclaim.',**extra}
        manifest[key]=metadata;(out/'animations.json').write_text(json.dumps(metadata,indent=2)+'\n')
        gallery_manifest={'render_variants':gallery_variants,'atlases':gallery_pages}
        html=GALLERY.replace('TITLE','Scheidsrechterreacties' if family=='official-contact' else 'Staande en springende balactie')
        html=html.replace('FAMILY',family).replace('MANIFEST',json.dumps(gallery_manifest,separators=(',',':'))).replace('META',json.dumps(metadata,separators=(',',':')))
        (out/'gallery.html').write_text(html)
        reports.append((out,dict(passed=True,method='ExactROMtables; independently decodedPNGcroppixels; every previouscanonicalrecord andPNGpage preserved.',
                       program_sha256=SHA,palette_sha256=sha(palette_path),new_graphic_ids=len(added),render_variants_checked=checked,
                       new_canonical_variants=added_variant,existing_page_sha256=old_page_hashes,new_page_sha256={p['file']:sha(atlas/p['file']) for p in family_pages},
                       preserved_old_records_sha256=old_record_hash,preserved_old_record_count=sum(map(len,old_records.values())),
                       manifest_before_export_sha256=previous_manifest_hash,gallery_shadow={'file':shadow_name,'sha256':sha(atlas/shadow_name),'native_rgba_sha256':shadow['native_rgba_sha256'],'anchor':shadow['anchor'],'original_atlas_record_unchanged':True},
                       gallery_atlas_pages=len(gallery_pages),gallery_decoded_rgba_bytes=sum(p['width']*p['height']*4 for p in gallery_pages),
                       original_instruction_cases_added=0,scope=metadata['scope'])))
    manifest['atlases']=previous_pages+pages
    manifest['distinct_graphic_ids']=len({k for v in manifest['render_variants'].values() for k in v['graphics']})
    manifest['rendered_images']=sum(len(v['graphics']) for v in manifest['render_variants'].values())
    manifest['ai_family_graphic_ids']+=total_added-prior_added
    manifest_path.write_text(json.dumps(manifest,indent=2)+'\n')
    assert old_page_hashes=={name:sha(atlas/name) for name in old_page_hashes}
    preserved={word:{k:manifest['render_variants'][word]['graphics'][k] for k in records} for word,records in old_records.items()}
    assert old_record_hash==record_hash(preserved)
    shared_sources=['powergoal/m16_reaction_animations.py','powergoal/keeper_animations.py','powergoal/animations.py','powergoal/frame_assets.py','tools/verify_sprite_captures.py']
    for out,report in reports:
        family_source=out.name.replace('-','_')
        names=shared_sources+[f'logic/recovered_{family_source}.c',f'logic/recovered_{family_source}.h']
        report.update(source_sha256={name:sha(ROOT/name) for name in names},metadata_sha256=sha(out/'animations.json'),manifest_sha256=sha(manifest_path))
        (out/'animation-validation.json').write_text(json.dumps(report,indent=2)+'\n')
        print(json.dumps({'family':out.name,'new_graphic_ids':report['new_graphic_ids'],'new_canonical_variants':report['new_canonical_variants'],'checked':report['render_variants_checked']}))

GALLERY='''<!doctype html><meta charset="utf-8"><title>Power Goal — TITLE</title>
<style>body{background:#10241d;color:#eef6f2;font:17px/1.6 system-ui;margin:32px}main{max-width:1200px;margin:auto}a{color:#a7d7ff}select{font:inherit;margin:8px;padding:6px}canvas{width:100%;image-rendering:pixelated;background:#204f35;border:1px solid #76968a}p{max-width:95ch}</style>
<main><p><a href="../../../START-HIER.html">Projectoverzicht</a> · <a href="../../../docs/FAMILY.md">Assembly, logica en timing</a></p><h1>TITLE: oorspronkelijke beelden</h1>
<p>Dit overzicht toont alle gebruikte composietbeelden en hun oorspronkelijke ankers. De spelcode bepaalt de precieze timing, beweging en hoogte. De rijen en kolommen zijn een beeldinventaris. Gepaarde beelden blijven afzonderlijke lagen; een getoonde grondschaduw is een ankervoorbeeld.</p>
<label>Reeks <select id="group"></select></label><label>Detail <select id="detail"></select></label><label>Renderwoord <select id="word"></select></label>
<canvas id="stage" width="1920" height="1500"></canvas><p id="status"></p></main>
<script>const manifest=MANIFEST,meta=META,canvas=document.querySelector('#stage'),ctx=canvas.getContext('2d'),group=document.querySelector('#group'),detail=document.querySelector('#detail'),word=document.querySelector('#word');ctx.imageSmoothingEnabled=false;
for(const g of meta.groups)group.add(new Option(g.title+' ['+g.key+']',g.key));for(let i=0;i<Math.max(...meta.groups.map(g=>g.bases.length));i++)detail.add(new Option('Tabelslot '+i,i));detail.value='2';for(const w of meta.render_words)word.add(new Option('0x'+w.toString(16),w));word.value=meta.render_words.includes(3)?'3':'0';const images={};
function layer(id,w,x,y,scale){const g=manifest.render_variants[w].graphics[id],r=g.rect,a=g.anchor;ctx.drawImage(images[g.atlas],...r,x-a[0]*scale,y-a[1]*scale,r[2]*scale,r[3]*scale)}
function cells(){const g=meta.groups.find(g=>g.key===group.value),base=g.bases[Math.min(+detail.value,g.bases.length-1)];return{g,items:Array.from({length:g.rows*g.cols},(_,i)=>({row:Math.floor(i/g.cols),col:i%g.cols,id:base+Math.floor(i/g.cols)*g.pose_stride+(i%g.cols)*g.direction_stride}))}}
function draw(){const{g,items}=cells();canvas.height=g.rows*350;ctx.imageSmoothingEnabled=false;ctx.fillStyle='#204f35';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='16px monospace';for(const c of items){const x=(c.col+.5)*canvas.width/g.cols,y=160+c.row*350,scale=1.5;if(g.shadow)layer(0x3d5,'0',x,y,scale);layer(c.id,word.value,x,y,scale);if(g.overlay)layer(c.id+g.overlay,word.value,x,y,scale);ctx.fillStyle='#eef6f2';ctx.fillText('0x'+c.id.toString(16)+(g.overlay?' + 0x'+(c.id+g.overlay).toString(16):''),x-65,y+125);ctx.fillText('rij '+c.row+' / kolom '+c.col,x-65,y+146)}document.querySelector('#status').textContent=meta.graphic_ids.length+' oorspronkelijke beeldrecords · '+meta.render_words.length+' renderwoorden · volledige composietankers.'}
Promise.all(manifest.atlases.map(p=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{images[p.file]=image;resolve()};image.onerror=reject;image.src='../ai-animations/atlases/'+p.file}))).then(draw);group.onchange=detail.onchange=word.onchange=draw;</script>'''
if __name__=='__main__':main()
