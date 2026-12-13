"""Original image tables for the bounded goal actor programs reconstructed.

Goal actors use live A3/D5 and more than one independent render request. Their
count/pose pairs are not the keeper228e2 format, and a negative table word is
a relative control branch, not a graphic or a generic animation terminator.
"""
from __future__ import annotations
import hashlib
import json
from pathlib import Path
import struct


def _word(rom,address):return struct.unpack_from('>H',rom,address)[0]
def _long(rom,address):return struct.unpack_from('>I',rom,address)[0]


def goal_pose_table(rom:bytes,address:int)->dict:
    pointer=address;entries=[]
    while True:
        duration=_word(rom,pointer)
        if duration==0 or duration&0x8000:
            target=pointer+2+(duration-65536) if duration&0x8000 else None
            break
        entries.append({'duration_address':pointer,'pose_address':pointer+2,
                        'duration_word':duration,'pose_offset':_word(rom,pointer+2),
                        'first_traversal_draw_updates':duration-int(not entries)})
        pointer+=4
        if len(entries)>16:raise ValueError('Unbounded goal count/pose table')
    assert entries and all(e['first_traversal_draw_updates']>0 for e in entries)
    target_index=next((i for i,e in enumerate(entries) if e['duration_address']==target),None)
    assert target is None or target_index is not None
    return {'pose_table':address,'entries':entries,'control_word_address':pointer,
            'control_word':duration,'end_exclusive':pointer+2,
            'relative_loop_target':target,'relative_loop_pose_index':target_index,
            'first_traversal_draw_updates':sum(e['first_traversal_draw_updates'] for e in entries),
            'repeat_traversal_draw_updates':sum(e['duration_word'] for e in entries[target_index:])-1 if target is not None else None,
            'timing_scope':'One initial table traversal, not a whole actor action. Initial and relative-loop reloads lose one countdown before their first draw; subsequent positive entries draw immediately. Caller counters, movement and scheduler replacement determine actual action duration.'}


def goal_slide_program(rom:bytes)->dict:
    """The ff04 A4 callbacks, including the positive pair after fff6.

    ffa6 rewinds29 times, then loads the final pair and installs ffbc. The
    later8000 calls that new callback. Neither negative word ends the action.
    """
    initial=goal_pose_table(rom,0xfedc)
    assert initial['control_word_address']==0xfefc and initial['control_word']==0xfff6
    assert initial['relative_loop_target']==0xfef4 and initial['relative_loop_pose_index']==6
    assert rom[0xff32:0xff38]==bytes.fromhex('3b7c001e0778')
    assert rom[0xff7c:0xff82]==bytes.fromhex('303b0320ff58')
    assert 0xff7e+struct.unpack_from('>h',rom,0xff80)[0]==0xfed6
    assert rom[0xffa6:0xffbc]==bytes.fromhex('536d07786f08584fd6c76000ff9849fa00066000ff90')
    assert _word(rom,0xfefe)==8 and _word(rom,0xff00)==2 and _word(rom,0xff02)==0x8000
    count=_word(rom,0xff34)
    tail={'duration_address':0xfefe,'pose_address':0xff00,'duration_word':8,
          'pose_offset':2,'first_traversal_draw_updates':7}
    total=initial['first_traversal_draw_updates']+(count-1)*initial['repeat_traversal_draw_updates']+7
    assert total==321
    return {**initial,'entry':0xff04,'base_table':0xfed6,'bases':list(struct.unpack_from('>3H',rom,0xfed6)),
            'base_selector_instruction':0xff7c,'base_selector_opcode':rom[0xff7c:0xff82].hex(),
            'entries':initial['entries']+[tail],'initial_entry_count':len(initial['entries']),
            'end_exclusive':0xff04,'directions':1,'graphic_additive_offsets':[0,6],
            'facing_rule':'ff0e rounds the low facingbyte. Bucket2 writes D5.w=6; buckets0/1 clear D5 bit31; buckets3..7 set it. Other buckets retain the live D5 lowword, normally0 after f550. Graphic=base+pose+D5.w; renderword=D5 highword.',
            'body_renderer':0x31a0,'render_words':[0,3,6,0x8000,0x8003,0x8006],
            'underlay_entry':None,'offset_helper':None,'cache_projection':False,
            'layer_rule':'One direct31a0 request after4580/4730. No walking underlay, dad4 offset, shadow or actor projection-cache write.',
            'sequence_kind':'callback_counted_slide','counter_address':0x410778,
            'counter_initial':count,'counter_literal_address':0xff34,
            'rewind_callback':0xffa6,'repeat_traversals':count-1,
            'final_entry_index':len(initial['entries']),'final_entry_draw_updates':7,
            'final_control_word_address':0xff02,'final_control_word':0x8000,
            'final_callback':0xffbc,'complete_image_updates':total,
            'timing_scope':'Complete slide imagery:111 initial draws,29 rewinds of7 draws and7 final-pose draws. fff6 calls ffa6; the30th call changes A4 to ffbc and reads the next positive pair. The subsequent8000 calls ffbc, whose15-draw recovery goes directly to f5f0. Approach and formation are separate original actor intervals.'}


def goal_metadata(rom:bytes)->dict:
    programs={}
    for name,entry,table,poses,opcode,facing in (
        ('scorer_f6f2',0xf6f2,0xf6da,0xf6e0,0xf764,False),
        ('scorer_f7a0',0xf7a0,0xf788,0xf78e,0xf80a,True),
        ('teammate_10344',0x10344,0x1032c,0x10332,0x1042e,True)):
        assert rom[opcode:opcode+4]==bytes.fromhex('303b0320')
        original_table=opcode+2+struct.unpack_from('>h',rom,opcode+4)[0]
        assert original_table==table
        programs[name]={'entry':entry,'base_table':table,'bases':list(struct.unpack_from('>3H',rom,table)),
                        'base_selector_instruction':opcode,'base_selector_opcode':rom[opcode:opcode+6].hex(),
                        'directions':8 if facing else 1,'facing_rule':'MOVEQ16/ADD.B actor+5f/LSR.W5 via10dd6' if facing else 'No facing addition. Full liveD5 supplies the upper renderword; table offset alone selects the overlay graphic.',
                        'body_renderer':0x10dd6 if facing else 0x31a0,
                        'underlay_entry':0x10d52,'offset_helper':0xdad4,
                        'render_words':[0,3,6,0x8000,0x8003,0x8006],
                        'layer_rule':'Original10d52 walking underlay, followed by independently submitted dad4-offset overlay. The underlay and later overlay have separate clipping gates.',
                        **goal_pose_table(rom,poses)}
    programs['scorer_ff04']=goal_slide_program(rom)
    assert rom[0xffde:0xffe2]==bytes.fromhex('303b02b6')
    assert 0xffe0+struct.unpack_from('>b',rom,0xffe1)[0]==0xff96
    recovery=goal_pose_table(rom,0xff9c)
    assert recovery['end_exclusive']==0xffa6 and recovery['first_traversal_draw_updates']==15
    programs['scorer_ffbc']={'entry':0xffbc,'base_table':0xff96,'bases':list(struct.unpack_from('>3H',rom,0xff96)),
                            'base_selector_instruction':0xffde,'base_selector_opcode':rom[0xffde:0xffe2].hex(),
                            'directions':8,'facing_rule':'MOVEQ16/ADD.B actor+5f/LSR.W5 via10dd6; original actor+20 renderword, independent of slide D5.',
                            'body_renderer':0x10dd6,'render_words':[0,3,6,0x8000,0x8003,0x8006],
                            'underlay_entry':None,'offset_helper':None,'cache_projection':False,
                            'layer_rule':'One body per update. No underlay, dad4 offset, shadow or actor projection-cache write.',
                            **recovery,'complete_image_updates':15,'final_continuation':0xf5f0,
                            'timing_scope':'Complete15-draw ffbc callback:7 draws at pose16 and8 at pose24. Zero then branches directly to f5f0; the40-update f5d8 moving tail is bypassed. Real formation follows.'}
    choices=[]
    for keeper,table in ((False,0x10560),(True,0x1057a)):
        count=_word(rom,table);assert count==(1 if keeper else 3)
        for index in range(count):
            pose_table=_long(rom,table+2+8*index);base_table=_long(rom,table+6+8*index)
            assert pose_table==0x10552 and base_table in (0x1053a,0x10540,0x10546,0x1054c)
            name=f'other_{"keeper" if keeper else "player"}_10584_{index}'
            programs[name]={'entry':0x10584,'selector_table':table,'selector_choice':index,
                            'selector_choice_count':count,'actor_byte1_bit5':keeper,
                            'base_table':base_table,'bases':list(struct.unpack_from('>3H',rom,base_table)),
                            'directions':8,'facing_rule':'MOVEQ16/ADD.B actor+5f/LSR.W5 via10dd6',
                            'body_renderer':0x10dd6,'render_words':[2,5,0x31,0x32] if keeper else [0,3,6,0x8000,0x8003,0x8006],
                            'layer_rule':'One body with original ground projection and separate10dd6 clip. No shadow or overlay request is added.',
                            **goal_pose_table(rom,pose_table)}
            choices.append({'table':table,'choice':index,'poses':pose_table,'bases':base_table,'keeper':keeper})
    pointer=0x7a3e;signal=[];elapsed=0
    while _word(rom,pointer):
        raw=_word(rom,pointer);duration=(raw&255) if raw&0x8000 else raw
        ticks=duration-int(not signal)
        signal.append({'duration_address':pointer,'pose_address':pointer+2,'duration_word':raw,
                       'pose_offset':_word(rom,pointer+2),'first_traversal_draw_updates':ticks,
                       'sound_command':0x71 if raw&0x8000 else 0,'first_draw_update':elapsed+1})
        elapsed+=ticks;pointer+=4
    assert pointer==0x7a62 and elapsed==79 and signal[5]['first_draw_update']==22
    programs['official_7a64']={'entry':0x7a64,'base_table':0x7a38,'bases':list(struct.unpack_from('>3H',rom,0x7a38)),
                              'base_selector_instruction':0x7aa6,'base_selector_opcode':rom[0x7aa6:0x7aaa].hex(),
                              'directions':1,'facing_rule':'No facing addition; D0.w is already the final graphic at7bd6.',
                              'body_renderer':0x7bd6,'official':True,'render_words':[0],
                              'pose_table':0x7a3e,'entries':signal,'control_word_address':pointer,'control_word':0,
                              'end_exclusive':pointer+2,'first_traversal_draw_updates':79,
                              'repeat_traversal_draw_updates':None,'relative_loop_target':None,'relative_loop_pose_index':None,
                              'layer_rule':'Single official sprite, renderword0, original ground projection4580/4730 and7c08 clip/cache28/2a.',
                              'timing_scope':'Complete79-draw signal table; marked8028 is EXT.W to40 and requests sound71 on draw22. The following interval branches to6fa8; no artificial repeated loop.'}
    assert rom[0x106e8:0x106ec]==bytes.fromhex('3e3c11b8')
    direct=[{'entry':0x106be,'body_request_entry':0x10700,'queue_callsite':0x1071a,
             'graphic_id':_word(rom,0x106ea),'literal_address':0x106ea,
             'render_words':[0,3,6,0x8000,0x8003,0x8006],
             'render_word_rule':'Actor+20 copied to liveD7 highword; teamflag1 sets bit15. No facing or LOD addition.',
             'timing_scope':'One original yield per repeated10700 request until the registered10748 callback replaces the actor task.'}]
    return {'programs':programs,'direct_graphics':direct,'action12_selector_choices':choices,
            'underlay':{'entry':0x10d52,'base_table':0x10d4c,'bases':list(struct.unpack_from('>3H',rom,0x10d4c)),
                        'phase_field':0x58,'phase_limit':80,'pose_mask_low_byte':0xf8,
                        'live_D6_exit':'((written_phase&ff00)|(written_phase&f8))>>2; highword0',
                        'offset_units':'dad4 offsets are projected pixels. World height and the separate actor anchor are not pixel offsets.'},
            'scope':'Image tables for f6f2/f7a0, the complete ff04 slide and ffbc callback, action10 and all action12 field/keeper choices. This inventory does not claim that every other f550 target is reconstructed. Complete original/native actor timelines are bound by the separate goal sequence proof.'}


def goal_graphic_ids(metadata:dict,*,keeper:bool=False,official:bool=False)->set[int]:
    result=set()
    for name,program in metadata['programs'].items():
        if name.startswith('other_keeper_')!=keeper:continue
        if bool(program.get('official'))!=official:continue
        result.update((base+entry['pose_offset']+direction+offset)&65535
                      for base in program['bases'] for entry in program['entries']
                      for direction in range(program['directions'])
                      for offset in program.get('graphic_additive_offsets',[0]))
    if not keeper and not official:result.update(item['graphic_id'] for item in metadata['direct_graphics'])
    return result


def write_goal_index(metadata:dict,ai:dict,keeper:dict,out:Path)->None:
    """Review original pose families without pretending a table is an action."""
    records=[]
    for name,program in metadata['programs'].items():
        module='keeper' if name.startswith('other_keeper_') else 'ai'
        manifest=keeper if module=='keeper' else ai;render_word=0 if program.get('official') else 5 if module=='keeper' else 3
        for lod,base in enumerate(program['bases']):
            for offset in program.get('graphic_additive_offsets',[0]):
                for index,entry in enumerate(program['entries']):
                    graphic=(base+entry['pose_offset']+offset)&65535
                    image=manifest['render_variants'][str(render_word)]['graphics'][str(graphic)]
                    records.append({'program':name,'entry':program['entry'],'LOD':lod,'pose':index,
                                    'pose_address':entry['pose_address'],'pose_offset':entry['pose_offset'],
                                    'additive_offset':offset,'duration_word':entry['duration_word'],
                                    'graphic_id':graphic,'render_word':render_word,
                                    'image':{key:image[key] for key in ('atlas','rect','anchor','native_rgba_sha256')},
                                    'module':module})
    for direct in metadata['direct_graphics']:
        graphic=direct['graphic_id'];image=ai['render_variants']['6']['graphics'][str(graphic)]
        records.append({'program':'action14_direct10700','entry':direct['entry'],'LOD':'direct','pose':0,
                        'pose_address':direct['literal_address'],'pose_offset':0,'duration_word':'1 yield; echte callback bepaalt einde',
                        'graphic_id':graphic,'render_word':6,
                        'image':{key:image[key] for key in ('atlas','rect','anchor','native_rgba_sha256')},'module':'ai'})
    data={'programs':metadata,'rows':records}
    (out/'goal-image-index.json').write_text(json.dumps(data,indent=2)+'\n')
    html='''<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Power Goal · doelpuntbeelden</title><style>body{background:#111b23;color:#edf5f9;font:16px/1.6 system-ui;max-width:1200px;margin:32px auto;padding:0 24px}a{color:#9fd7ff}table{border-collapse:collapse;width:100%}td,th{padding:12px;border-bottom:1px solid #456;text-align:left}canvas{image-rendering:pixelated;background:#183c2b}code{font-size:14px}</style></head><body><p><a href="index.html">Speleranimaties</a> · <a href="../../../docs/goal-animation.md">Assembly en beeldcontract</a> · <a href="goal-sequence-validation.json">Volledige reekscontrole</a> · <a href="goal-slide-gallery.html">ff04-slide en herstel</a></p><h1>Oorspronkelijke doelpuntbeelden</h1><p>Deze index toont de oorspronkelijke beeldtabellen van de gedekte doelpuntprogramma’s. Iedere rij toont één pose bij richtingindex 0; de directe ff04-slide toont daarnaast beide oorspronkelijke D5-offsets 0 en 6. De drie LOD-keuzen blijven afzonderlijk zichtbaar, ook wanneer de ROM dezelfde base herhaalt. De bewegende onderlaag, zelfstandige dad4-offsetlaag en volledige duur staan bij de actorlogica en de gekoppelde reekscontrole.</p><p>Een duurtabel is geen volledige actie. De eerste geladen teller wordt vóór het eerste beeld verlaagd; negatieve woorden volgen hun eigen controleprogramma. Bij ff04 laat fff6 na dertig callbackaanroepen een slotpose volgen; 8000 start daarna het vijftien beelden lange ffbc-herstel. Speltellers en echte taakvervanging bepalen hoe lang de programma’s blijven lopen. De vaste achtergrond, tweemaal vergrote pixels en het vastgelegde palet zijn presentatiekeuzes.</p><table><thead><tr><th>Programma en LOD</th><th>Oorspronkelijke pose</th><th>Beeld</th></tr></thead><tbody id="rows"></tbody></table><script>const data=__DATA__,cache=new Map();function load(src){if(!cache.has(src))cache.set(src,new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=src}));return cache.get(src)}async function main(){for(const row of data.rows){const tr=document.createElement('tr'),a=document.createElement('td'),b=document.createElement('td'),c=document.createElement('td'),canvas=document.createElement('canvas');a.textContent=row.program+' · LOD '+row.LOD+(row.program==='scorer_ff04'?' · D5.w '+row.additive_offset:'');b.textContent='0x'+row.pose_address.toString(16)+' → offset '+row.pose_offset+' · teller '+row.duration_word+' · beeld 0x'+row.graphic_id.toString(16)+' / woord '+row.render_word;const g=row.image,r=g.rect;canvas.width=r[2]*2;canvas.height=r[3]*2;c.append(canvas);tr.append(a,b,c);document.querySelector('#rows').append(tr);const img=await load((row.module==='keeper'?'../keeper-animations/atlases/':'atlases/')+g.atlas),ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.drawImage(img,...r,0,0,canvas.width,canvas.height)}}main();</script></body></html>'''
    (out/'goal-image-index.html').write_text(html.replace('__DATA__',json.dumps(data,separators=(',',':')).replace('<','\\u003c')))
