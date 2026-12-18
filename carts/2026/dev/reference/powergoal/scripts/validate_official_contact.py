#!/usr/bin/env python3
"""Original MC68020 differential proof for official71ea/738a and shared tails.

Only sound/callback publication, projection/scale and final sprite queues are
explicit boundaries. Every action/movement/table instruction runs unchanged.
Natural MAME intervals, when supplied, form separate evidence from fixtures.
"""
import argparse
from collections import Counter
import ctypes as C
import hashlib
import json
from pathlib import Path
import random
import struct
import subprocess
import tempfile
from validate_goal_actor import State,Result,Render
from validate_match import evs
from validation_provenance import source_snapshot,verify_source_snapshot
from validate_sound_commands import SoundContext,load_state as load_sound,save_state as save_sound

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;ACTOR=0x413ac8;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def buf(b):return (C.c_uint8*len(b)).from_buffer_copy(b)
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--quick',action='store_true')
    ap.add_argument('--capture',type=Path,action='append',default=[])
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/official-contact/validation.json');args=ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes();assert hashlib.sha256(rom).hexdigest()==SHA
    base=(ROOT/'captures/native-m15-boundaries/neutral-at-boundary-workram.bin').read_bytes()
    program=buf(rom);q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    sources=[ROOT/'logic/recovered_official_contact.c',ROOT/'logic/recovered_sound_commands.c']
    hashes=source_snapshot(ROOT,sources,__file__,additional=[ROOT/'scripts/validate_goal_actor.py',ROOT/'scripts/validate_match.py',ROOT/'scripts/validate_sound_commands.py',ROOT/'scripts/capture_official_contact.py'])
    counts=Counter();writecounts=Counter();eventcounts=Counter();footprints=Counter();visited=Counter();rng=random.Random(0x738a71ea)
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    events=[];writes=[];helper=0;z=0;rawsprites=[];image_only=False
    boundaries={0x1886:1,0xb7e:7}
    for pc in (*boundaries,0x31a0,0x3220):u.mem_write(pc,b'\x4e\x75')
    for pc in (0x4580,0x45fa):u.mem_write(pc,bytes.fromhex('7000740076004e75'))
    u.mem_write(0x4730,bytes.fromhex('78004e75'))
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+n))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
    def code(uc,pc,size,user):
        nonlocal helper,z
        if 0x71cc<=pc<0x7520:visited[hex(pc)]+=1
        if pc in (0x974,0x6fa8,RETURN):uc.emu_stop();return
        if pc in boundaries:
            kind=boundaries[pc];sp=reg('A7')
            events.append((kind,gw(sp+4) if pc==0x1886 else 0,pc,gl(sp+4) if pc==0xb7e else 0,0,0))
        elif pc==0x71cc:helper=pc
        elif pc in (0x45fa,0x4580):z=reg('D4')&65535 if pc==0x45fa else 0
        elif pc==0x7bd6:
            if not image_only:events.append((12,reg('D0')&65535,helper or pc,0,(gw(ACTOR+6)<<16)|gw(ACTOR+8),z))
            helper=0
        elif pc==0x3220:
            events.append((12,reg('D0')&65535,pc,0,(gw(ACTOR+6)<<16)|gw(ACTOR+8),0))
            rawsprites.append((pc,reg('D0'),reg('D2')&65535,reg('D3')&65535))
        elif pc==0x31a0:rawsprites.append((pc,reg('D0'),reg('D2')&65535,reg('D3')&65535))
    allowed=[(STACK-256,STACK+8),(ACTOR,ACTOR+256),(0x410150,0x410151)]
    def write(uc,access,a,n,v,user):
        assert any(lo<=a and a+n<=hi for lo,hi in allowed),('unexpected original write',hex(reg('PC')),hex(a),n)
        writes.append((a,n));footprints[(a,n)]+=1
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,write)
    def setup(b,s,extra=None):
        nonlocal helper,z
        helper=z=0;u.mem_write(RAM,bytes(b));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x91a23456 ^ (i*0x1234))
        for i in range(7):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        sp=STACK-2 if s.entry in (0x73f6,0x72c4,0x7304,0x7380,0x750e) else STACK
        if sp!=STACK:u.mem_write(sp,b'\x00\x01')
        for name,value in {'SR':0x2000,'A2':ACTOR,'A3':s.sequence,'A5':0x410000,'A6':STACK,'A7':sp,'PC':s.entry,'D5':s.d5,'D6':s.d6,'D7':s.d7,**(extra or {})}.items():u.reg_write(getattr(K,'UC_M68K_REG_'+name),value)
    def run():
        events.clear();writes.clear();rawsprites.clear()
        try:u.emu_start(reg('PC'),RETURN+2,count=200000)
        except Exception as e:raise AssertionError(('oracle exception',hex(reg('PC')),hex(reg('A3')),hex(reg('D5')),str(e))) from e
        assert reg('PC') in (0x974,0x6fa8,RETURN),('oracle endpoint',hex(reg('PC')))
        return reg('PC')
    def resume():
        sp=reg('A7');u.reg_write(K.UC_M68K_REG_PC,gl(sp));u.reg_write(K.UC_M68K_REG_A7,sp+4)
    def initial():
        b=bytearray(base);w16(b,0x40fc48,2);w32(b,0x411b8a,0x4130c8);b[0x130c8+0x4a]=16;b[0x13b48]&=254
        return b
    chains=[];native=[];natural=[]
    with tempfile.TemporaryDirectory(prefix='powergoal-official-') as td:
        so=Path(td)/'official.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_official_contact_tick.argtypes=[ptr,C.POINTER(State),ptr,tab];lib.powergoal_official_contact_tick.restype=Result
        lib.powergoal_official_contact_project.argtypes=[ptr,C.c_uint16,C.c_uint16];lib.powergoal_official_contact_project.restype=C.c_int
        lib.powergoal_sound_start.argtypes=[C.POINTER(SoundContext),ptr,C.c_size_t,C.c_uint16];lib.powergoal_sound_start.restype=C.c_int
        def step(n,s):
            out=lib.powergoal_official_contact_tick(n,C.byref(s),program,q14)
            for g in out.renders[:out.render_count]:
                if g.cache_projection==3:assert lib.powergoal_official_contact_project(C.cast(C.byref(n,ACTOR-RAM),ptr),0,0)
            return out
        def compare(group,n,s,out,pc):
            expected=bytearray(n);actual=bytearray(u.mem_read(RAM,SIZE));expected[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
            if expected!=actual:raise AssertionError((group,counts[group],'RAM',[(hex(i+RAM),expected[i],actual[i]) for i in range(SIZE) if expected[i]!=actual[i]][:24]))
            assert evs(out.match)==events,(group,counts[group],'events',evs(out.match),events)
            assert (s.d5,s.d6,s.d7,s.sequence)==(reg('D5'),reg('D6'),reg('D7'),reg('A3')),(group,counts[group],'liveD5D6D7A3',tuple(hex(x) for x in (s.d5,s.d6,s.d7,s.sequence)),tuple(hex(reg(x)) for x in ('D5','D6','D7','A3')))
            if pc==0x974:
                assert out.match.wait_ticks==gw(reg('A7')+4)==1
                assert s.entry==gl(reg('A7')),(group,'continuation',hex(s.entry),hex(gl(reg('A7'))))
                assert not out.match.external_entry
                assert reg('A7')==STACK-6,(group,'balanced yield stack',hex(reg('A7')))
            else:assert out.match.external_entry==pc==s.entry and not out.match.wait_ticks and reg('A7')==STACK
            counts[group]+=1;writecounts[group]+=len(writes);eventcounts[group]+=len(events)
        def one(group,entry,b,s=None):
            s=s or State(entry=entry,actor=ACTOR,sequence=0x12345678,d5=0x91a23456,d6=0x12340050,d7=0xabcd0000)
            s.entry=entry;n=buf(b);setup(b,s);out=step(n,s);pc=run();compare(group,n,s,out,pc);return n,s,out
        def chain(group,entry,b,maxsteps=900):
            s=State(entry=entry,actor=ACTOR,sequence=0x12345678,d5=0x91a23456,d6=0x12340050,d7=0xabcd0000)
            n=buf(b);setup(b,s);timeline=[]
            for i in range(maxsteps):
                out=step(n,s);pc=run();compare(group,n,s,out,pc)
                timeline.append({'interval':i+1,'continuation':hex(s.entry),'d5':s.d5,'d6':s.d6,'d7':s.d7,'a3':hex(s.sequence),
                                 'events':evs(out.match),'height':r16(n,ACTOR+10),'speed':r16(n,ACTOR+0x30),'phase':r16(n,ACTOR+0x38),
                                 'renders':[{k:getattr(g,k) for k,_ in Render._fields_} for g in out.renders[:out.render_count]]})
                if pc!=0x974:break
                resume()
            else:raise AssertionError(('incomplete chain',entry,len(timeline)))
            assert pc==0x6fa8
            return {'entry':hex(entry),'intervals':len(timeline),'yield_count':len(timeline)-1,'finish_pc':hex(pc),'timeline':timeline}
        # Exact terminal native fixture: earlier task slots have already run.
        native.append(chain('native_M15_boundary_original_replay',0x738a,base))
        for entry in (0x71ea,0x738a):
            for variant in range(2 if args.quick else 8):
                b=initial();b[0x130c8+0x4a]=[0,8,16,24,32,33,127,255][variant]
                w16(b,ACTOR+0x26,[19,32,80,40,0,32,80,0x801f][variant]);w16(b,ACTOR+0x24,variant*32);w16(b,ACTOR+0x2e,(variant*23)&255)
                w16(b,0x40fc48,variant%3);b[0x13b48]|=(variant==4)
                chains.append(chain('complete_original_reactions_and_shared_recovery',entry,b))
        # Initial branch boundaries, BYTE signed comparison, bit0 versus other
        #ball flags, and the non-BGE BPL afterCMP.W at73b8.
        for owner in (0,31,32,33,127,128,255):
            for flags in (0,1,2,64,128,255):
                for speed in ((0,32,0x8000,0x8020) if args.quick else (0,1,23,24,31,32,33,0x7fff,0x8000,0x801f,0x8020,0xffff)):
                    b=initial();b[0x130c8+0x4a]=owner;b[0x13b48]=flags;w16(b,ACTOR+0x26,speed)
                    one('738a_signed_BYTE_gate_flags_and_BPL_word_overflow',0x738a,b)
        for i in range(32 if args.quick else 768):
            b=initial();w16(b,ACTOR+0x24,rng.randrange(65536));w16(b,ACTOR+0x2e,rng.randrange(65536));w16(b,ACTOR+0x26,rng.randrange(65536))
            b[0x130c8+0x4a]=i&255;w16(b,0x40fc48,i%3)
            one('71ea_BYTE_abs_neg128_full_word_direction_vertical_table',0x71ea,b)
        for i in range(24 if args.quick else 512):
            b=initial();entry=(0x73f6,0x72c4,0x7304,0x7380,0x750e)[i%5]
            d5=(6<<16)|[0,6,12,18][i%4];d7=rng.getrandbits(32);sequence=0x7194
            if entry==0x73f6:d7=(d7&0xffff0000)|[0,1,23,24,25,0x7fff,0x8000,0xffff][i%8]
            elif entry==0x72c4:
                d7=(4096<<16)|[0x8000,0xd000,0xffff][i%3];sequence=[0x7194,0x7198,0x719c][i%3]
            elif entry==0x7304:sequence=0x71a4;d7=(d7&0xffff0000)|5
            elif entry==0x7380:sequence=0x71bc;d7=(d7&0xffff0000)|[0,1,2,0x7fff,0x8000,0xffff][i%6]
            else:sequence=0x74c0;d7=(d7&0xffff0000)|[0,1,2,0x7fff,0x8000,0xffff][i%6]
            for offset in (6,8,0x2e,0x30):w16(b,ACTOR+offset,rng.randrange(65536))
            w16(b,ACTOR+0x38,[0,1,2,0x7fff,0x8000,0xffff][i%6]);w16(b,ACTOR+10,[0,1,0x7fff,0x8000,0xffff][i%5]);w16(b,ACTOR+0x32,[0,1,2,0x7fff,0x8000,0xffff][i%6])
            s=State(entry=entry,actor=ACTOR,sequence=sequence,d5=d5,d6=0x12340050,d7=d7)
            one('continuation_word_overflow_yield_timers_live_registers',entry,b,s)
        # Both dimensions, inclusive/exclusive edges, WORD wraps, high graphic
        #bits and visible-only cache writes run through actual7bd6/7c08.
        image_only=True
        for x in (0,223,224,0xff20,0xff1f,0x7fff,0x8000,0xffff):
            for y in (0,255,256,0xff90,0xff8f,0x7fff,0x8000,0xffff):
                b=initial();s=State(entry=0x7bd6,actor=ACTOR,d5=0xabc12345,d6=0xfff00050,d7=0x1234ffff)
                setup(b,s,{'D0':0xa1232603,'D2':x,'D3':y});n=buf(b)
                visible=lib.powergoal_official_contact_project(C.cast(C.byref(n,ACTOR-RAM),ptr),x,y);pc=run();assert pc==RETURN
                actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(n);wanted[STACK-RAM-256:STACK-RAM+8]=actual[STACK-RAM-256:STACK-RAM+8]
                assert actual==wanted and bool(rawsprites)==bool(visible)
                if visible:assert rawsprites==[(0x31a0,0x2603,x,y)]
                assert reg('A7')==STACK+4
                counts['original7bd6_clip_wordwrap_visible_cache']+=1;writecounts['original7bd6_clip_wordwrap_visible_cache']+=len(writes)
        image_only=False
        for path in args.capture or [ROOT/'captures/official-contact-005']:
            natural.append(validate_natural(path,lib,program,q14,rom))
    verify_source_snapshot(ROOT,hashes)
    report={'passed':True,'program_sha256':SHA,'total_cases_passed':sum(counts.values()),'case_counts':dict(counts),
            'original_write_counts':dict(writecounts),'event_counts':dict(eventcounts),'visited_original_instructions':dict(visited),
            'complete_reaction_scenarios':chains,'native_boundary_replays':native,'independent_mame':natural,
            'sources_sha256':hashes,'sources_unchanged_during_run':True,'quick_development_run':args.quick,
            'original_write_scope':{'ranges':[[hex(a),hex(b)] for a,b in allowed],'checked_accesses':sum(writecounts.values()),
                                    'address_width_counts':[{'address':hex(a),'width':n,'count':value} for (a,n),value in sorted(footprints.items())]},
            'comparison':'All128KiB WorkRAM except bounded synthetic stack; fullD5/D6/D7/A3, actual974 returnaddress, stackdepth, waits and ordered image/sound/register candidates. Original action/mover instructions unchanged. Projection/4730 and queue publication explicit; separate7bd6 clip/cache proof. Natural intervals are separate from synthetic original-instruction totals.'}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'cases':sum(counts.values()),'groups':dict(counts),'native':[(x['intervals'],x['finish_pc']) for x in native],
                      'natural':[(x['intervals'],x['finish_pc']) for x in natural],'out':str(args.out)},indent=2))

def validate_natural(path,lib,program,q14,rom):
    import unicorn as U
    from unicorn import m68k_const as K
    directory=path if path.is_absolute() else ROOT/path
    capture=json.loads((directory/'run.json').read_text());assert capture['complete'] and capture['program_sha256']==SHA
    for name,digest in capture['sha256'].items():assert sha(directory/name)==digest,('changed capture artifact',directory.name,name)
    first=capture['intervals'][0]['before_registers']
    state=State(entry=first['PC'],actor=first['A2'],sequence=first['A3'],d5=first['D5'],d6=first['D6'],d7=first['D7'])
    pu=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);pu.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    pu.mem_map(0,0x100000);pu.mem_write(0,rom);pu.mem_map(RAM,SIZE)
    def project(b,g,registers):
        # Original projection and4730 are explicit inputs to the translated
        #image clip/cache adapter, not falsely claimed as new recovered C.
        pu.mem_write(RAM,bytes(b));pu.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for key in ('D0','D1','D2','D3','D4','D5','D6','D7','A0','A1','A2','A3','A4','A5','A6'):
            pu.reg_write(getattr(K,'UC_M68K_REG_'+key),registers[key])
        for key,value in {'SR':0x2000,'A7':STACK,'D2':g.x,'D3':g.y,'D4':g.height}.items():pu.reg_write(getattr(K,'UC_M68K_REG_'+key),value)
        pu.emu_start(0x45fa if g.height else 0x4580,RETURN,count=1000)
        assert pu.reg_read(K.UC_M68K_REG_PC)==RETURN
        pu.reg_write(K.UC_M68K_REG_A7,STACK);pu.emu_start(0x4730,RETURN,count=1000)
        assert pu.reg_read(K.UC_M68K_REG_PC)==RETURN
        return tuple(pu.reg_read(getattr(K,'UC_M68K_REG_'+key))&65535 for key in ('D2','D3','D4','A0'))
    ptr=C.POINTER(C.c_uint8);timeline=[];consumer=[];checked_images=0;counts=Counter();registrations=[]
    spans=[(ACTOR,ACTOR+256),(0x410150,0x410152),(0x40e7c8,0x40e856),(0x417c00,0x417c40)]
    previous_frame=None
    for index,it in enumerate(capture['intervals']):
        before=(directory/f'before{index:04d}-workram.bin').read_bytes();after=(directory/f'after{index:04d}-workram.bin').read_bytes()
        shared=(directory/f'before{index:04d}-shared.bin').read_bytes();after_shared=(directory/f'after{index:04d}-shared.bin').read_bytes()
        frame=r16(before,0x408114);assert previous_frame is None or frame==(previous_frame+1)&65535;previous_frame=frame
        assert state.entry==it['before_registers']['PC'],('natural continuation input',index+1,hex(state.entry),hex(it['before_registers']['PC']))
        n=buf(before);out=lib.powergoal_official_contact_tick(n,C.byref(state),program,q14);wanted=bytearray(n)
        snd=SoundContext();load_sound(snd,wanted,shared);expected=[];expected_sprites=[]
        render_by_event={g.event_index:g for g in out.renders[:out.render_count]}
        for ei,e in enumerate(out.match.events[:out.match.count]):
            if e.kind==1:
                expected.append(('sound',e.id));assert lib.powergoal_sound_start(C.byref(snd),program,len(rom),e.id)>=0
            elif e.kind==7:
                expected.append(('register',e.arg0));slot=r32(before,0x40e776)+6;w32(wanted,slot,e.arg0)
                assert r32(after,slot)==e.arg0
                registrations.append({'interval':index+1,'slot_address':hex(slot),'callback':hex(e.arg0)})
            else:
                assert e.kind==12 and ei in render_by_event
                g=render_by_event[ei]
                expected.append(('body',g.helper,g.x,g.y,g.height) if g.helper==0x71cc else
                                ('direct',g.graphic,g.x,g.y,0) if g.helper==0x7bd6 else ('shadow',g.graphic,0))
                px,py,draw,sort=project(wanted,g,it['before_registers'])
                if g.layer==2:visible=True
                else:
                    a=buf(wanted[ACTOR-RAM:ACTOR-RAM+256]);visible=bool(lib.powergoal_official_contact_project(a,px,py))
                    wanted[ACTOR-RAM:ACTOR-RAM+256]=bytes(a)
                if visible:expected_sprites.append((0x3220 if g.layer==2 else 0x31a0,g.graphic,0,px,py,draw,sort))
        save_sound(snd,wanted);produced=bytearray(snd.shared)
        assert produced[0x482:0x484]==shared[0x482:0x484]
        if shared[0x482:0x484]!=after_shared[0x482:0x484]:consumer.append({'interval':index+1,'before':shared[0x482:0x484].hex(),'after':after_shared[0x482:0x484].hex()})
        produced[0x482:0x484]=after_shared[0x482:0x484];assert produced==after_shared,('natural sound shared',index+1)
        for lo,hi in spans:
            if wanted[lo-RAM:hi-RAM]!=after[lo-RAM:hi-RAM]:raise AssertionError(('natural RAM',index+1,[(hex(a),before[a-RAM],wanted[a-RAM],after[a-RAM]) for a in range(lo,hi) if wanted[a-RAM]!=after[a-RAM]][:24]))
        actual=[];nested=False
        for e in it['events']:
            counts[e['kind']]+=1
            if e['kind']=='SOUND':actual.append(('sound',e['id']))
            elif e['kind']=='REGISTER':actual.append(('register',e['target']))
            elif e['kind']=='PROJECT':nested=False
            elif e['kind']=='IMAGE':
                if e['helper']==0x71cc:actual.append(('body',e['helper'],e['x'],e['y'],e['z']));nested=True
                elif nested:nested=False
                else:actual.append(('direct',e['id'],e['x'],e['y'],0))
            elif e['kind']=='SPRITE' and e['entry']==0x3220:actual.append(('shadow',e['id'],e['word']))
            elif e['kind'] not in ('SPRITE',):raise AssertionError(('unmodelled original event',index+1,e))
        assert actual==expected,('natural ordered helper/events',index+1,actual,expected)
        actual_sprites=[tuple(e[k] for k in ('entry','id','word','px','py','draw','sort')) for e in it['events'] if e['kind']=='SPRITE']
        assert actual_sprites==expected_sprites,('natural actual queue arguments',index+1,actual_sprites,expected_sprites)
        checked_images+=len(actual_sprites)
        assert (state.d5,state.d6,state.d7,state.sequence)==tuple(it['after_registers'][k] for k in ('D5','D6','D7','A3')),('natural live registers',index+1)
        if out.match.wait_ticks:
            assert out.match.wait_ticks==1 and it['after_registers']['PC']==0x974
            assert state.entry==r32(after,it['after_registers']['SP']) and r16(after,it['after_registers']['SP']+4)==1
        else:assert state.entry==out.match.external_entry==it['after_registers']['PC']==0x6fa8
        timeline.append({'interval':index+1,'frame':frame,'continuation':hex(state.entry),'d5':state.d5,'d6':state.d6,'d7':state.d7,'a3':hex(state.sequence),
                         'event_order':actual,'sprites':[dict(zip(('entry','id','word','px','py','draw','sort'),e)) for e in actual_sprites]})
    return {'passed':True,'capture':str(directory.relative_to(ROOT)),'entry':capture['entry'],'actor':capture['actor'],'finish_pc':'0x6fa8',
            'intervals':len(timeline),'consecutive_original_frames':True,'image_requests_checked':checked_images,'event_counts':dict(counts),
            'registrations':registrations,'sound_consumer_changes':consumer,'timeline':timeline,
            'capture_run_sha256':sha(directory/'run.json'),'capture_hashes_verified':len(capture['sha256']),
            'compared_workram_ranges':[[hex(a),hex(b)] for a,b in spans],
            'scope':'Natural unchanged MAME action intervals, complete official actor256bytes,410150..151, sound producer RAM/shared except observed async consumerword, actual registeredcallbackwrite, fullD5/D6/D7/A3 and974/6fa8 endpoints. Every visible31a0/3220 request compared includinggraphic,word,projectedXY,draw andsort. Original45fa/4580/4730 run as explicit projection inputs to translated7c08/cache; queue allocator/scheduler writes outsidelistedranges are not claimed.'}

if __name__=='__main__':main()
