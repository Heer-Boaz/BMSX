#!/usr/bin/env python3
"""Compare goal result task2b/2c with unchanged original MC68020 instructions.

The existing renderer queue and scheduler are explicit event boundaries.
Every original direct tile/text write, Work RAM change,18-byte task context,
live sequence pointer/counter, wait, callback and true task exit is checked.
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
from validation_provenance import source_snapshot,verify_source_snapshot
from validate_announcement import Event,Result,events

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;STACK=0x407e00;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
VIDEO_REGIONS=((0x440000,0x8000,'palette'),(0x610000,0x10000,'tilemap'),(0x62a000,0x1000,'lines'))

class State(C.Structure):
    _fields_=[(n,C.c_uint32) for n in ('entry','actor','plane_address','sequence_first','sequence_second','d7','registered_callback','copy_source','copy_destination')]+[(n,C.c_uint16) for n in ('task_id','copy_count','d6')]+[('finished',C.c_uint8),('reserved',C.c_uint8),('context',C.c_uint8*18)]

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def r16(b,a):return int.from_bytes(b[a-RAM:a-RAM+2],'big')
def r32(b,a):return int.from_bytes(b[a-RAM:a-RAM+4],'big')
def w16(b,a,v):b[a-RAM:a-RAM+2]=(v&65535).to_bytes(2,'big')
def w32(b,a,v):b[a-RAM:a-RAM+4]=(v&0xffffffff).to_bytes(4,'big')
def buf(b):return (C.c_uint8*len(b)).from_buffer_copy(b)

def write_map(rom,output,sources):
    def region(a,b,meaning=None,width=None):
        item={'start':hex(a),'end_exclusive':hex(b),'sha256':hashlib.sha256(rom[a:b]).hexdigest()}
        if meaning:item['meaning']=meaning
        if width:item['width']=width
        return item
    def record(fn,title,entries,ranges,groups,role='factored-helper',notes='',tables=(),aliases=(),boundaries=()):
        return {'c_source':'logic/recovered_goal_result.c','header':'logic/recovered_goal_result.h','validation_report':'build/pwrgoal/goal-result/validation.json','c_function':fn,'title':title,'entries':[hex(x) for x in entries],'code_ranges':[region(a,b) for a,b in ranges],'validation_groups':list(groups),'role':role,'notes':notes,'aliases':list(aliases),'tables':[region(*t) for t in tables],'external_boundaries':[hex(x) for x in boundaries]}
    complete=('complete_panels','complete_details','rejected_panel_callback_preserves_real_hold','rejected_detail_callbacks_do_not_retry','independent_mame')
    detail=('complete_details','detail_country_names_numbers_and_personal_flags','independent_mame')
    routines=[
        record('powergoal_goal_result_begin','Native storage for actual result task templates2b/2c',(),(),complete,'host-adapter','No original subroutine body.2b template atROMdaa points9dda;2c template atROMdae points4324c.2c consumes the genuine scorer stack argument. Score prefix and4106c4 are not initialized here.',tables=((0xdaa,0xdb2,'Original task2b/2c entry pointers',4),)),
        record('powergoal_goal_result_signal','Consume actual registered result callback',(),(),complete,'host-adapter','Transport boundary for originalb8a. Only an actual9ef6/4326c registration is consumed. The host schedules the target at its own real next slot; task2c precedes2b in the independently captured sequence. General scheduler code is not attributed to this adapter.'),
        record('powergoal_goal_result_resume','Complete original result panels, goal/foul details and actual result clear',(0x9dda,0x4324c,0x4326c,0x9ef6),((0x9dda,0x9f74),(0x4324c,0x433f0),(0x433fa,0x434a6),(0x37b8,0x37de),(0x37e6,0x3838),(0x1f98,0x1fba)),complete+('panel_word_counter_and_queue_edges','copy_rejection_and_real_completion_wait'),'coroutine','Original18-byte A6 context, liveA2/A3/A4 andD7 retained.26 panel entry intervals, genuine callback2c, unbounded real hold on its callback,26 exit intervals,9f6c result clear and JMPb18.2c uses action9 or1 data; other actions callback2b and exit. Palette-copy wrappers are specialized to actual source3c40/group8 and defaultsource45f52/group5; generic queue execution remains external. All b8a carry results are ignored exactly as in ROM. The scorer alone clears4123c2.b before the text task exits.',tables=((0x9dc2,0x9dda,'Six pointers to original panel sequences',4),(0x4322c,0x43240,'Five detail sequence pointers, retained even though434a6 is not called in this actual path',4),(0x43240,0x4324c,'Original GOAL: and FOUL: text bytes',1),(0x433f0,0x433fa,'Original PERSONAL text bytes',1)),aliases=('emit','video_write','video_byte','video_long','queue','task','draw','finish'),boundaries=(0x974,0xb18,0xb7e,0xb8a,0xa8a,0x35f0,0x363e,0x394c)),
        record('sequence','Two independently timed signed-relative panel sequences',(0x9f74,),((0x9f74,0x9fc0),),('complete_panels','panel_word_counter_and_queue_edges','panel_all_sequences_appearance_and_style'),'factored-helper','SUBQ.W/BGT uses original signed overflow; negative sequence words add signed offsets to A3/A4. Low and high halves of D7 belong to the two panels and are exchanged by the originalSWAP instructions.',tables=((0x9d66,0x9dc2,'Six count/pose programs with negative relative loops',2),)),
        record('lines','Original two queued line-RAM fills',(0x9fc0,),((0x9fc0,0x9fea),),('complete_panels','panel_word_counter_and_queue_edges'),'factored-helper','Each word position is XOR003f and duplicated into a long;35f0 requests64 longs atA2 andA2-200. Enqueue failure is ignored by this original caller.',boundaries=(0x35f0,)),
        record('panel','Result pose/style/offset selector and original compressed tilemap draw',(0xa4ae,),((0xa4ae,0xa4e2),),('complete_panels','panel_all_sequences_appearance_and_style'),'factored-helper','Signed-byte appearance slot enters a WORD<<5. Word pose and offset arithmetic is preserved. Team+17 selects c420 versus8422. Existing announcement3664 supplies the actual decoder and direct32-bit tile writes.',tables=((0xa38e,0xa44e,'48 original compressed tilemap pointers: three appearance slots times16 poses',4),(0xa44e,0xa4ae,'48 signed destination offsets',2)),boundaries=(0x3664,)),
        record('move_tiles','Original7-by8 rectangle copy then clear',(0x375e,),((0x375e,0x377c),),('complete_panels','independent_mame'),'factored-helper','Every source long is read before its copy and clear. Earlier emitted direct writes remain visible to later reads. Actual displacements1000/f000 separate the two rectangles.'),
        record('clear_tiles','Original7-by8 final rectangle clear',(0x3744,),((0x3744,0x375e),),('complete_panels','independent_mame')),
        record('details','Original logo, team/personal name, shirt number, player and goal/foul count',(0x4336a,0x43168,0x41898),((0x4336a,0x433f0),(0x433fa,0x4344e),(0x43168,0x4317e),(0x41898,0x418b4)),detail,'factored-helper','Exact customMAX/personal flags and signed comparisons.44 logo selector slots include the special personal slot;43 ordinary three-character abbreviations exist. String bytes and palette/stylewords are taken from ROM/actual RAM, never retyped display labels.',tables=((0x430b2,0x43162,'44 original country/personal logo pointers',4),(0x417ec,0x41898,'43 null-terminated three-character country abbreviations',1),(0x419d2,0x419e6,'Original out-of-range country text',1))),
        record('text','Original backwards16-bit character writes',(0x269c,),((0x269c,0x26a6),),detail,'factored-helper','MOVE.B replaces only D6.low; the style highbyte is retained. Null terminates without a write and A0 decreases by2 per actual character.'),
        record('number','Original low-byte decimal number formatter',(0x434be,),((0x434be,0x434f4),),detail,'factored-helper','Task-local D4.high is zero at these callers. D0.lowbyte is formatted into1..3 original digits; leading cells are omitted entirely. MOVEM restores callerD6 and other saved registers.'),
        record('player_name','Original controller-name and relative roster-name selection',(0x41942,0x419e6),((0x41942,0x41966),(0x419e6,0x41a24)),detail,'factored-helper','Actorbyte0 bit1, signed controllerword+10 and index+12 select a controller name; the index0..3 is scaled by4. Other paths use actual country/RAM relative player-name tables and actor ordinal.',tables=((0x41932,0x41942,'Four actual controller-name pointers',4),(0x4197c,0x419d2,'Original relative country roster-name offsets',2))),
        record('centered_text','Original even character-count positioning',(0x41966,),((0x41966,0x4197c),),detail,'factored-helper','During nonzero matchstate, counts original null-terminated bytes, clears only the count lowbyte bit0 and applies original signed WORD displacement before text writes.'),
        record('flags','Original palette-group flag writes',(0x38dc,0x38ea),((0x38dc,0x38f8),),('complete_details','copy_rejection_and_real_completion_wait','palette_descriptor_full_slots_and_counter_wrap')),
        record('palette','Original nine-slot palette descriptor allocation',(0x38f8,),((0x38f8,0x394c),),('complete_details','palette_descriptor_full_slots_and_counter_wrap','independent_mame'),'factored-helper','Specialized actual style0408/source4317e/timing00040010. Preserves first empty descriptor selection, full-slot failure, WORD busycounter overflow and task3 request. Existing recovered_presentation task394c executes the requested interpolation.',tables=((0x4317e,0x431de,'48 original packed16-bit presentation palette colours',2),(0x3c40,0x3ca0,'48 packed colours for the initial blocking copy',2),(0x45f52,0x45fb2,'48 packed colours for the final default-palette restoration',2)),boundaries=(0xa8a,0x394c))
    ]
    output.write_text(json.dumps({'program_sha256':SHA,'address_units':'Original MC68020 byte addresses; all endpoints exclusive. Scheduler/queued-consumer bodies remain separately attributed.','sources_sha256':sources,'routines':routines},indent=2)+'\n')

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--quick',action='store_true');parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/goal-result/validation.json');args=parser.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000];assert hashlib.sha256(rom).hexdigest()==SHA
    program=buf(rom);rng=random.Random(0x959dda);groups=Counter();write_counts=Counter();event_counts=Counter();sequences=[];footprint=Counter()
    sources=[ROOT/'logic/recovered_goal_result.c',ROOT/'logic/recovered_announcement.c',ROOT/'logic/recovered_presentation.c']
    source_hashes=source_snapshot(ROOT,sources,Path(__file__),[ROOT/'scripts/validate_announcement.py',ROOT/'scripts/capture_goal_result.py',ROOT/'scripts/capture_ai.py',ROOT/'scripts/validate_gameplay.py'])
    base=(ROOT/'captures/goal-result-2c-001/before0000-workram.bin').read_bytes()
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020);u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    for a,n,_ in VIDEO_REGIONS:u.mem_map(a,n)
    actual=[];writes=[];accept=True;complete=True;mask=(1<<64)-1;task_id=0;wait=0;finished=False;external=0;registered=0;resume_pc=0;resume_sp=0
    for pc in (0xa8a,0xaf8,0xb7e,0xb8a):u.mem_write(pc,b'\x4e\x75')
    def reg(n):return u.reg_read(getattr(K,'UC_M68K_REG_'+('A7' if n=='SP' else n)))
    def gw(a):return int.from_bytes(u.mem_read(a,2),'big')
    def gl(a):return int.from_bytes(u.mem_read(a,4),'big')
    def hook(uc,pc,size,user):
        nonlocal wait,finished,external,registered,resume_pc,resume_sp
        sp=reg('SP')
        if pc==0x974:wait=gw(sp+4);resume_pc=gl(sp);resume_sp=sp+4;uc.emu_stop();return
        if pc==0xb18:finished=True;uc.emu_stop();return
        if pc in (0x35f0,0x363e):
            value=reg('D0') if pc==0x35f0 else reg('A0');count=reg('D1') if pc==0x35f0 else reg('D0')
            actual.append((2,pc,reg('A1'),value,0,((count&65535)+1)&65535,0,int(accept)))
            if accept:uc.reg_write(K.UC_M68K_REG_A0,0x40f446)
        elif pc==0xb7e:registered=gl(sp+4);actual.append((6,pc,0,registered,0,0,task_id,0))
        elif pc==0xb8a:
            ident=gw(sp+4);accepted=int(bool(mask&(1<<ident)));actual.append((5,pc,0,0,0,0,ident,accepted));uc.reg_write(K.UC_M68K_REG_SR,(reg('SR')&~1)|(1-accepted))
        elif pc in (0xa8a,0xaf8):actual.append((4,pc,0,gl(sp+6),0,0,gw(sp+4),0))
    def written(uc,access,a,n,value,user):
        writes.append((a,n,value));footprint[(a,n)]+=1
        if any(lo<=a and a+n<=lo+length for lo,length,_ in VIDEO_REGIONS):actual.append((1,0,a,value,n,1,0,0))
    u.hook_add(U.UC_HOOK_CODE,hook);u.hook_add(U.UC_HOOK_MEM_WRITE,written)
    def video_initial():
        v=bytearray(0x300000)
        for a,n,_ in VIDEO_REGIONS:
            for i in range(0,n,4):v[a-RAM+i:a-RAM+i+4]=((a+i)^0xa55aa55a).to_bytes(4,'big')
        return v
    def initial():
        b=bytearray(base);b[STACK-RAM-1024:STACK-RAM+32]=bytes(1056);b[0xf748:0xf7a2]=bytes(90);w16(b,0x40f546,0);w16(b,0x4106c4,0x0304);b[0x106c0:0x106c2]=b'\x00\x00';w16(b,0x40810c,2);w16(b,0x40810a,0);w16(b,0x4130c8+0x3e,9);return b
    def setup(b,v,ident,actor=0x4130c8,entry=None,regs=None):
        nonlocal task_id,resume_pc,resume_sp,registered
        task_id=ident;registered=0;u.mem_write(RAM,bytes(b))
        for a,n,_ in VIDEO_REGIONS:u.mem_write(a,bytes(v[a-RAM:a-RAM+n]))
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0)
        for i in range(7):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        u.mem_write(STACK,(actor if ident==0x2c else RETURN).to_bytes(4,'big'))
        values={'SR':0x2000,'A5':0x410000,'SP':STACK,'PC':entry or (0x9dda if ident==0x2b else 0x4324c),**(regs or {})}
        for name,value in values.items():u.reg_write(getattr(K,'UC_M68K_REG_'+('A7' if name=='SP' else name)),value)
        resume_pc=values['PC'];resume_sp=values['SP']
    def run(group,native,v,result,state,queue_accept=True,queue_complete=True,callback_mask=(1<<64)-1,context=True,stack=STACK):
        nonlocal wait,finished,external,accept,complete,mask
        accept=queue_accept;complete=queue_complete;mask=callback_mask;wait=0;finished=False;external=0;actual.clear();writes.clear()
        stub=b'\x70\x00\x4e\x75' if accept else b'\x02\x3c\x00\xfb\x4e\x75'
        for pc in (0x35f0,0x363e):u.mem_write(pc,stub);u.ctl_remove_cache(pc,pc+8)
        u.mem_write(0x40f446,bytes((0 if complete else 1,1)));native[0xf446]=0 if complete else 1;native[0xf447]=1
        u.reg_write(K.UC_M68K_REG_A7,resume_sp)
        try:u.emu_start(resume_pc,RETURN,count=1000000)
        except Exception as exc:raise AssertionError((group,groups[group],hex(resume_pc),hex(reg('PC')),str(exc))) from exc
        expected=events(result)
        if actual!=expected:
            ix=next((i for i,(a,b) in enumerate(zip(actual,expected)) if a!=b),min(len(actual),len(expected)))
            raise AssertionError((group,groups[group],'events',hex(resume_pc),ix,actual[max(0,ix-1):ix+3],expected[max(0,ix-1):ix+3],len(actual),len(expected)))
        assert (wait,int(finished),external)==(result.wait_ticks,result.finished,result.external_entry),(group,'flow',hex(resume_pc),wait,finished,hex(result.external_entry))
        original=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(native);lo=stack-RAM-1024;hi=stack-RAM+32;wanted[lo:hi]=original[lo:hi]
        if original!=wanted:raise AssertionError((group,groups[group],'RAM',[(hex(i+RAM),wanted[i],original[i]) for i in range(SIZE) if wanted[i]!=original[i]][:16]))
        for e in result.events[:result.count]:
            if e.kind==1:
                for j in range(e.count):v[e.address-RAM+j*e.size:e.address-RAM+(j+1)*e.size]=(e.value&((1<<(8*e.size))-1)).to_bytes(e.size,'big')
        for a,length,_ in VIDEO_REGIONS:
            got=bytes(u.mem_read(a,length));want=bytes(v[a-RAM:a-RAM+length]);assert got==want,(group,groups[group],'video',hex(a),[(hex(a+i),x,y) for i,(x,y) in enumerate(zip(want,got)) if x!=y][:8])
        if context and reg('A6'):
            length=16 if task_id==0x2b and groups[group]==0 and state.entry==0x9e3e else 18
            assert bytes(state.context)[:length]==bytes(u.mem_read(reg('A6'),length)),(group,groups[group],'context',bytes(state.context).hex(),bytes(u.mem_read(reg('A6'),18)).hex())
        if task_id==0x2b and state.sequence_first and state.sequence_second:
            assert (state.sequence_first,state.sequence_second,state.d7)==(reg('A3'),reg('A4'),reg('D7')),(group,'live',hex(state.sequence_first),hex(reg('A3')),hex(state.d7),hex(reg('D7')))
        groups[group]+=1;write_counts[group]+=len(writes);event_counts[group]+=len(actual)
        return {'entry':hex(state.entry),'wait_ticks':result.wait_ticks,'finished':bool(result.finished),'events':expected,'context':bytes(state.context).hex(),'sequence_first':hex(state.sequence_first),'sequence_second':hex(state.sequence_second),'d7':state.d7}
    def signal_original():
        nonlocal resume_pc,resume_sp,registered
        assert registered;resume_pc=registered;resume_sp=reg('SP');registered=0
    with tempfile.TemporaryDirectory(prefix='powergoal-goal-result-') as td:
        so=Path(td)/'result.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC',*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8)
        lib.powergoal_goal_result_begin.argtypes=[C.POINTER(State),C.c_uint16,C.c_uint32]
        lib.powergoal_goal_result_signal.argtypes=[C.POINTER(State)];lib.powergoal_goal_result_signal.restype=C.c_int
        lib.powergoal_goal_result_resume.argtypes=[ptr,C.POINTER(State),ptr,ptr,C.c_int,C.c_int,C.c_uint64];lib.powergoal_goal_result_resume.restype=Result
        def tick(n,s,v,accept=True,complete=True,mask=(1<<64)-1):return lib.powergoal_goal_result_resume(n,C.byref(s),program,buf(v),int(accept),int(complete),mask)
        for result_word in ((0x0304,) if args.quick else (0x0101,0x0202,0x0304,0x0403,0x0506,0x0605,0x0001,0x0100,0)):
            for flip in (0,1):
                b=initial();w16(b,0x4106c4,result_word);w16(b,0x40810a,flip);n=buf(b);v=video_initial();s=State();lib.powergoal_goal_result_begin(C.byref(s),0x2b,0);setup(b,v,0x2b);rows=[]
                for interval in range(180):
                    if s.entry==0x9ed8 and interval==80:assert lib.powergoal_goal_result_signal(C.byref(s));signal_original()
                    out=tick(n,s,v);rows.append(run('complete_panels',n,v,out,s,context=interval>0))
                    if out.finished:break
                else:raise AssertionError(('panels unfinished',hex(s.entry)))
                sequences.append({'task_id':'0x2b','result_word':hex(result_word),'flip':flip,'intervals':len(rows),'timeline':rows})
        print('Panels passed',sum(groups.values()),flush=True)
        for action in (9,1,0):
            for side in (0,1):
                b=initial();b[0x130c8]=(b[0x130c8]&254)|side;w16(b,0x4130c8+0x3e,action);n=buf(b);v=video_initial();s=State();lib.powergoal_goal_result_begin(C.byref(s),0x2c,0x4130c8);setup(b,v,0x2c);rows=[]
                for interval in range(30):
                    if interval==3:assert lib.powergoal_goal_result_signal(C.byref(s));signal_original()
                    if interval==12:n[0x123c2]=0;u.mem_write(0x4123c2,b'\0')
                    out=tick(n,s,v);rows.append(run('complete_details',n,v,out,s,context=bool(reg('A6')) or s.entry not in (0x43268,0xb18)))
                    if out.finished:break
                else:raise AssertionError(('details unfinished',hex(s.entry)))
                sequences.append({'task_id':'0x2c','action':action,'side':side,'intervals':len(rows),'timeline':rows})
        print('Details passed',sum(groups.values()),flush=True)
        # Word overflow in acceleration, position, SUBQ/BGE counters and both
        #halves of the animation counter. Original pointer records remain valid.
        for case in range(12 if args.quick else 1024):
            b=initial();v=video_initial();n=buf(b);s=State(task_id=0x2b,entry=0x9e6a if case&1 else 0x9f1c,plane_address=0x62a262,sequence_first=0x9d6c,sequence_second=0x9d7e,d7=rng.choice((0,1,2,0x7fff,0x8000,0xffff))|(rng.choice((0,1,2,0x7fff,0x8000,0xffff))<<16))
            context=bytearray(18);struct.pack_into('>II',context,0,0x611448,0x610414)
            for offset in (8,10,12,14):struct.pack_into('>H',context,offset,rng.randrange(65536))
            struct.pack_into('>H',context,16,(0,1,2,26,0x7fff,0x8000,0xffff)[case%7]);s.context[:]=context
            setup(b,v,0x2b,entry=s.entry,regs={'A2':s.plane_address,'A3':s.sequence_first,'A4':s.sequence_second,'A6':STACK-18,'SP':STACK-80,'D2':int.from_bytes(context[8:10],'big'),'D3':int.from_bytes(context[10:12],'big'),'D7':s.d7})
            u.mem_write(STACK-18,bytes(context));out=tick(n,s,v,accept=bool(case&2));run('panel_word_counter_and_queue_edges',n,v,out,s,queue_accept=bool(case&2))
        # All three panel appearance slots, both team styleflags and all six
        #actual sequence starts are decoded by the unchanged3664 path.
        for case in range(6 if args.quick else 144):
            b=initial();b[0x106c0]=case%3;b[0x106c1]=(case//3)%3;b[0x139df]=(case//9)&1;b[0x13a5f]=(case//18)&1
            s=State(task_id=0x2b,entry=0x9ecc,plane_address=0x62a262,sequence_first=int.from_bytes(rom[0x9dc2+(case%6)*4:0x9dc6+(case%6)*4],'big'),sequence_second=int.from_bytes(rom[0x9dc2+((case//6)%6)*4:0x9dc6+((case//6)%6)*4],'big'),d7=0)
            context=bytearray(18);struct.pack_into('>II',context,0,0x611448,0x610414);s.context[:]=context;n=buf(b);v=video_initial()
            setup(b,v,0x2b,entry=0x9ecc,regs={'A2':s.plane_address,'A3':s.sequence_first,'A4':s.sequence_second,'A6':STACK-18,'SP':STACK-80,'D7':0});u.mem_write(STACK-18,bytes(context))
            out=tick(n,s,v);run('panel_all_sequences_appearance_and_style',n,v,out,s)
        # Detailed records/names/decimal digits, including custom/player names.
        for case in range(8 if args.quick else 352):
            b=initial();actor=0x4130c8;country=r32(b,actor+0x66);ident=case%44;w16(b,country,ident);b[country-RAM+0x5e]=(case//44)%3
            w16(b,actor+0x26,(0,1,9,10,99,100,255,256,0xffff)[case%9]);w16(b,actor+0x2c,(0,9,10,99,100,255,256,0xffff)[case%8]);w16(b,actor+0x24,case%10)
            b[actor-RAM]=(b[actor-RAM]&252)|((case//3)&1)|(2 if (case//132)&1 else 0);w16(b,actor+0x10,0);w16(b,actor+0x12,case%4)
            if ident==25:
                b[0x121c7:0x121cf]=b'CUSTOM\0\0' if (case//44)&1 else b'MAX\0\0\0\0\0'
                # A valid twelve-entry relative RAM name table.
                for j in range(12):w16(b,0x41220a+j*2,32+j*8-j*2);b[0x1220a+32+j*8:0x1220a+40+j*8]=b'PLAYER\0\0'
            b[0x121bc:0x121c4]=b'MYTEAM\0\0'
            n=buf(b);v=video_initial();s=State(task_id=0x2c,entry=0x4326c,actor=actor);setup(b,v,0x2c,entry=0x4326c,regs={'A2':actor})
            for step in range(2):out=tick(n,s,v);run('detail_country_names_numbers_and_personal_flags',n,v,out,s)
        # Genuine queue rejection retries; a pending accepted copy stays at
        #3816 until the renderer completion input actually changes.
        for action in (9,1):
            for side in (0,1):
                b=initial();actor=0x4130c8;w16(b,actor+0x3e,action);b[actor-RAM]=(b[actor-RAM]&254)|side;n=buf(b);v=video_initial();s=State(task_id=0x2c,entry=0x4326c,actor=actor);setup(b,v,0x2c,entry=0x4326c,regs={'A2':actor})
                for accepted,busy in ((False,True),(False,True),(True,True),(True,True),(True,True),(True,False)):
                    out=tick(n,s,v,accepted,not busy);run('copy_rejection_and_real_completion_wait',n,v,out,s,accepted,not busy)
        for busy_slots in range(10):
            for busy_word in (0,0xffff):
                b=initial();actor=0x4130c8;w16(b,0x40f546,busy_word)
                for slot in range(busy_slots):w32(b,0x40f748+slot*10,0x10010)
                n=buf(b);v=video_initial();s=State(task_id=0x2c,entry=0x4326c,actor=actor);setup(b,v,0x2c,entry=0x4326c,regs={'A2':actor})
                for step in range(2):out=tick(n,s,v);run('palette_descriptor_full_slots_and_counter_wrap',n,v,out,s)
        # Carry is ignored at all three original callback requests. No
        #recipient registration may be replaced by a fake acknowledgment.
        b=initial();n=buf(b);v=video_initial();s=State();lib.powergoal_goal_result_begin(C.byref(s),0x2b,0);assert not lib.powergoal_goal_result_signal(C.byref(s));setup(b,v,0x2b)
        for step in range(72):
            out=tick(n,s,v,mask=0);run('rejected_panel_callback_preserves_real_hold',n,v,out,s,callback_mask=0,context=step>0)
        assert s.entry==0x9ed8 and not s.finished and r16(n,0x4106c4)==0x0304 and s.registered_callback==0x9ef6
        for action in (0,1,9,11,0xffff):
            b=initial();actor=0x4130c8;w16(b,actor+0x3e,action);n=buf(b);v=video_initial();s=State(task_id=0x2c,entry=0x4326c,actor=actor);setup(b,v,0x2c,entry=0x4326c,regs={'A2':actor})
            for step in range(10):
                if step==3:n[0x123c2]=0;u.mem_write(0x4123c2,b'\0')
                out=tick(n,s,v,mask=0);run('rejected_detail_callbacks_do_not_retry',n,v,out,s,callback_mask=0,context=action in (1,9))
                if out.finished:break
            assert s.finished and not lib.powergoal_goal_result_signal(C.byref(s))
        print('Integer/record/queue edges passed',sum(groups.values()),flush=True)
        natural=[]
        for name in ('goal-result-2b-001','goal-result-2c-001'):
            folder=ROOT/'captures'/name;record=json.loads((folder/'run.json').read_text());assert record['complete'] and record['program_sha256']==SHA
            for file,digest in record['sha256'].items():assert sha(folder/file)==digest,(name,'capturehash',file)
            ident=int(record['task_id'],16);first=record['intervals'][0]['before_registers'];first_ram=(folder/'before0000-workram.bin').read_bytes();actor=r32(first_ram,first['SP']) if ident==0x2c else 0
            s=State();lib.powergoal_goal_result_begin(C.byref(s),ident,actor);rows=[];source_bytes=0;direct_writes=0;callbacks=[];previous=None
            for i,row in enumerate(record['intervals']):
                before=row['before_registers'];after=row['after_registers'];b=(folder/f'before{i:04d}-workram.bin').read_bytes();end=(folder/f'after{i:04d}-workram.bin').read_bytes();frame=r16(b,0x408114)
                if previous is not None:assert frame==((previous+1)&65535),(name,i,'framecontinuity',frame,previous)
                previous=frame
                if before['PC'] in (0x9ef6,0x4326c):assert lib.powergoal_goal_result_signal(C.byref(s)),(name,i,'missingcallback')
                n=buf(b);v=bytearray(0x300000)
                for a,length,label in VIDEO_REGIONS:
                    data=(folder/f'before{i:04d}-{label}.bin').read_bytes();assert len(data)==length;v[a-RAM:a-RAM+length]=data
                done=True
                if before['PC']==0x3816:status=b[before['A0']-RAM];done=not (0<status<128)
                out=tick(n,s,v,True,done);assert (out.finished, bool(out.wait_ticks),out.external_entry)==(int(after['PC']==0xb18),after['PC']==0x974,0),(name,i,'flow')
                expected=[]
                for e in out.events[:out.count]:
                    if e.kind==1:
                        direct_writes+=e.count
                        for j in range(e.count):v[e.address-RAM+j*e.size:e.address-RAM+(j+1)*e.size]=(e.value&((1<<(8*e.size))-1)).to_bytes(e.size,'big')
                    elif e.kind==2:expected.append(('QUEUE',e.entry,e.address,e.value,e.count))
                    elif e.kind==4:expected.append(('CREATE',e.entry,e.id,e.value));callbacks.append({'interval':i+1,'kind':'create','id':e.id,'argument':hex(e.value)})
                    elif e.kind==5:expected.append(('CALLBACK',e.entry,e.id));callbacks.append({'interval':i+1,'kind':'callback','id':e.id,'accepted':e.accepted})
                    elif e.kind==6:expected.append(('REGISTER',e.entry,e.value));callbacks.append({'interval':i+1,'kind':'register','entry':hex(e.value)})
                actual_events=[]
                for e in row['events']:
                    if e['kind']=='QUEUE':actual_events.append(('QUEUE',e['pc'],e['a1'],e['d0'] if e['pc']==0x35f0 else e['a0'],((e['d1'] if e['pc']==0x35f0 else e['d0'])&65535)+1))
                    elif e['kind']=='CREATE':actual_events.append(('CREATE',e['pc'],e['id'],e['target']))
                    elif e['kind']=='CALLBACK':actual_events.append(('CALLBACK',e['pc'],e['id']))
                    elif e['kind']=='REGISTER':actual_events.append(('REGISTER',e['pc'],e['target']))
                    elif e['kind']=='SOUND':raise AssertionError((name,'unexpectedoriginalaudio',e))
                assert actual_events==expected,(name,i,'events',actual_events,expected)
                for a,length,label in VIDEO_REGIONS:
                    want=(folder/f'after{i:04d}-{label}.bin').read_bytes();got=bytes(v[a-RAM:a-RAM+length]);assert got==want,(name,i,'video',label,[(hex(a+j),x,y) for j,(x,y) in enumerate(zip(got,want)) if x!=y][:8])
                got=bytearray(n);want=bytearray(end)
                # Original scheduler descriptors/stacks and renderer enqueue
                #descriptors are deliberately separate native host contracts.
                for lo,hi in ((0x408776,0x40e778),(0x40f446,0x40f546)):
                    got[lo-RAM:hi-RAM]=want[lo-RAM:hi-RAM]
                assert got==want,(name,i,'RAM',[(hex(j+RAM),x,y) for j,(x,y) in enumerate(zip(got,want)) if x!=y][:12])
                if after['A6']:
                    length=16 if ident==0x2b and i==0 else 18
                    assert bytes(s.context)[:length]==end[after['A6']-RAM:after['A6']-RAM+length],(name,i,'context',bytes(s.context).hex(),end[after['A6']-RAM:after['A6']-RAM+18].hex())
                if ident==0x2b and i:assert (s.sequence_first,s.sequence_second,s.d7)==(after['A3'],after['A4'],after['D7']),(name,i,'liveregisters')
                if ident==0x2c:assert s.d7==after['D7'],(name,i,'D7',s.d7,after['D7'])
                shared0=(folder/f'before{i:04d}-shared.bin').read_bytes();shared1=(folder/f'after{i:04d}-shared.bin').read_bytes();assert shared0[2:]==shared1[2:],(name,i,'producer_audio')
                source_bytes+=len(b)+sum(length for _,length,_ in VIDEO_REGIONS)
                rows.append({'interval':i+1,'frame':frame,'entry':hex(before['PC']),'continuation':hex(s.entry),'wait_ticks':out.wait_ticks,'finished':bool(out.finished),'direct_write_count':sum(e.count for e in out.events[:out.count] if e.kind==1),'event_count':out.count,'result_word':r16(n,0x4106c4),'scorer_gate':r16(n,0x4123c2)})
            assert s.finished
            natural.append({'capture':str(folder.relative_to(ROOT)/'run.json'),'run_sha256':sha(folder/'run.json'),'complete':True,'intervals':len(rows),'task_id':hex(ident),'direct_video_writes':direct_writes,'capture_inventory_files':len(record['sha256']),'compared_input_bytes':source_bytes,'callbacks':callbacks,'timeline':rows,'scope':'All128KiB WorkRAM except original scheduler records/task stacks408776..40e778 and renderer queue descriptors40f446..40f546; original18-byte A6 context separately, live A3/A4/D7, full64KiB tilemap+4KiB lines+32KiB palette perinterval, queue/task events and2046 mainCPU audio-producerbytes. External queue/scheduler effects are not credited as translated task code.'})
            print('Natural capture passed',name,len(rows),flush=True)
    verify_source_snapshot(ROOT,source_hashes)
    report={'passed':True,'development_only':bool(args.quick),'program_sha256':SHA,'total_cases_passed':sum(groups.values()),'groups':dict(groups),'memory_write_events':dict(write_counts),'ordered_events':dict(event_counts),'complete_sequences':sequences,'independent_mame':natural,'total_natural_intervals':sum(x['intervals'] for x in natural),'capture_inventory_files':sum(x['capture_inventory_files'] for x in natural),'sources_sha256':source_hashes,'scope':'Original task2b/2c instructions, entire unchanged3664 decoder and actual name/number/rectangle helpers. Full synthetic128KiB WorkRAM outside bounded coroutine stack; every ordered direct video write and queue/task boundary;100KiB video footprint; retainedA6 contexts,A3/A4/D7 and actual yields/exits. Original scheduler and deferred renderer queue consumers are explicit boundaries. Captured natural intervals are independent additional evidence, not added to the original-case count. No full F3 composition or audio-engine claim.'}
    args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
    if not args.quick and args.out.name=='validation.json':write_map(rom,args.out.with_name('routine-map.json'),source_hashes)
    print(json.dumps({'passed':True,'development_only':args.quick,'total_cases_passed':sum(groups.values()),'out':str(args.out)}))

if __name__=='__main__':main()
