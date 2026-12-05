#!/usr/bin/env python3
"""Compare team preparation/player selection with unmodified MC68020 bytes.

Each task interval stops at the original 0x2c508 renderer boundary. Full Work
RAM, every write's bounded destination and controller/actor bindings are checked.
No selection, geometry or skip-detection instructions are patched or mocked.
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

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
ACTORS=[0x4123c8+t*0xb00+i*256 for t in range(2) for i in range(11)]
TEAMS=[0x4139c8,0x413a48]
CONTROLLERS=[0x413c48+i*128 for i in range(4)]
def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]
def r32(b,a):return struct.unpack_from('>I',b,a-RAM)[0]

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/selection/validation.json')
    p.add_argument('--quick',action='store_true',help='Only smoke fixtures; output explicitly marked incomplete')
    args=p.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
    assert hashlib.sha256(rom).hexdigest()==SHA
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
    q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    base=(ROOT/'captures/scenario-player-right-early-001/frame-002580-workram.bin').read_bytes()
    rng=random.Random(0x952c030);counts=Counter();writecounts=Counter();coverage=Counter()
    uc=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);uc.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom);uc.mem_map(RAM,SIZE)
    writes=[];bad=[];allowed=[];stacks=[(STACK-128,STACK+4)]
    branch_pcs={0x2c07c,0x2c082,0x2c088,0x2c08e,0x2c0c6,0x2c0d2,0x2c0e0,
        0x2c100,0x2c138,0x2c158,0x2c176,0x2c184,0x2c196,0x2c1a2,0x2c1a8,
        0x2c1bc,0x2c1c0,0x2c1dc,0x2c318,0x2c332,0x2c35a,0x2c36c,0x2c370,
        0x2c376,0x2c380,0x2c394,0x2c3d2,0x2c3e4,0x2c40a,0x2c440,0x2c45a,
        0x2c460,0x2c478,0x2c482,0x2c488,0x2c496,0x2c4a2,0x2c4a8,0x2c4be,
        0x2c4c6,0x2c4d8,0x2c4de,0x2c4f8}
    def memhook(u,access,a,n,value,user):
        writes.append((a,n))
        if not any(lo<=a and a+n<=hi for lo,hi in allowed):bad.append((a,n));u.emu_stop()
    def codehook(u,pc,size,user):
        if pc in branch_pcs:coverage[hex(pc)]+=1
    uc.hook_add(U.UC_HOOK_MEM_WRITE,memhook)
    uc.hook_add(U.UC_HOOK_CODE,codehook,begin=0x2c07c,end=0x2c506)
    def begin(before,team,controller=CONTROLLERS[0],registers=None):
        uc.mem_write(RAM,bytes(before));uc.mem_write(STACK,RETURN.to_bytes(4,'big'))
        uc.reg_write(K.UC_M68K_REG_SR,0x2000)
        for i in range(8):
            uc.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x9876abcd)
            uc.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        uc.reg_write(K.UC_M68K_REG_A0,controller);uc.reg_write(K.UC_M68K_REG_A2,team)
        uc.reg_write(K.UC_M68K_REG_A5,0x410000);uc.reg_write(K.UC_M68K_REG_A7,STACK)
        if registers:
            for name,value in registers.items():
                if name in ('PC','SR'):continue
                uc.reg_write(getattr(K,'UC_M68K_REG_'+('A7' if name=='SP' else name)),value)
        writes.clear();bad.clear()
    def compare(name,native,stack_base=STACK):
        expected=bytearray(bytes(native));actual=bytearray(uc.mem_read(RAM,SIZE))
        expected[stack_base-RAM-128:stack_base-RAM+4]=actual[stack_base-RAM-128:stack_base-RAM+4]
        assert not bad,(name,'unexpected writes',bad[:20])
        if expected!=actual:
            diffs=[(hex(i+RAM),expected[i],actual[i]) for i in range(SIZE) if expected[i]!=actual[i]]
            raise AssertionError((name,counts[name],'RAM',diffs[:30]))
        counts[name]+=1;writecounts[name]+=len(writes)
    actor_spans=[(a+lo,a+hi) for a in ACTORS for lo,hi in [(1,2),(0x28,0x2c),(0x6a,0x70),(0x78,0x82)]]
    controller_spans=[(a+lo,a+hi) for a in CONTROLLERS for lo,hi in [(6,12),(0x2c,0x2e)]]
    team_spans=[(a+lo,a+hi) for a in TEAMS for lo,hi in [(0x18,0x1c),(0x50,0x52),(0x56,0x5a),(0x6c,0x6e)]]
    body_spans=actor_spans+controller_spans+team_spans+[(0x4106ea,0x4106eb)]

    def fixture(side=0,mask=1,defending=False,possessed=False,bound=0):
        b=bytearray(base);team=TEAMS[side]
        for t in range(2):
            ta=TEAMS[t];roster=ACTORS[t*11:t*11+11]
            b[ta-RAM+0x16]=mask if t==side else 0;b[ta-RAM+0x17]=255 if t else 0
            b[ta-RAM+0x18]=rng.choice([0,255]);b[ta-RAM+0x19]=0
            w16(b,ta+2,rng.choice([0,1,5,6,7,65535]));w16(b,ta+0x50,rng.randrange(4))
            w16(b,ta+0x56,rng.choice([0,808,809,810,899,65535]));w16(b,ta+0x58,rng.randrange(65536))
            b[ta-RAM+0x6c]=rng.choice([0,1,127,128,255]);b[ta-RAM+0x6d]=rng.randrange(256)
            w32(b,ta+0x4c,roster[0])
            for i,a in enumerate(roster):
                w16(b,a,1|t*0x100);w16(b,a+0x24,i);w32(b,a+0x66,ta)
                w16(b,a+6,rng.randint(-1300,1300));w16(b,a+8,4096+rng.randint(-1300,1300))
                w16(b,a+0x4c,rng.randint(-250,250));w16(b,a+0x4e,rng.randint(-100,250))
                w16(b,a+0x6e,65535);w32(b,a+0x6a,0);w32(b,a+0x28,rng.getrandbits(32))
                w16(b,a+0x70,rng.randrange(256));w16(b,a+0x72,rng.choice([0,479,480,481,1279,1280,1281,1408,1409,65535]))
                w16(b,a+0x78,rng.randrange(65536));w32(b,a+0x7a,roster[4]);w16(b,a+0x7e,rng.randrange(65536));w16(b,a+0x80,rng.randrange(65536))
            for o,ids in [(0x2c,[0,1,2,3]),(0x3c,[4,5,6,7])]:
                for i,ident in enumerate(ids):w32(b,ta+o+i*4,roster[ident])
            w16(b,ta+0x24,4)
        for i,ca in enumerate(CONTROLLERS):
            w32(b,ca,rng.getrandbits(32));w16(b,ca+4,i);w16(b,ca+6,65535);w32(b,ca+8,ACTORS[side*11+i])
            w16(b,ca+0x2c,rng.choice([0,1,35,36,32767,32768,65535]))
        for i in range(bound):
            ca=CONTROLLERS[i];aa=ACTORS[side*11+i]
            w16(b,ca+6,i);w32(b,ca+8,aa);w16(b,aa+0x6e,i);w32(b,aa+0x6a,ca);b[aa-RAM+1]|=128
        ballside=(1-side) if defending else side
        b[0x13b48]=(0x40 if ballside else 0)|(0x80 if possessed else 0)
        w16(b,0x413b4e,0);w16(b,0x413b50,4096);w32(b,0x411b8a,ACTORS[ballside*11])
        w16(b,0x410090,0);w16(b,0x4106d6,0);b[0xf7b5]&=191
        b[0x106ea]=0;b[0x106eb]=0
        return b

    sources=[ROOT/'logic/recovered_selection.c',ROOT/'logic/recovered_geometry.c']
    with tempfile.TemporaryDirectory() as td:
        so=Path(td)/'selection.so'
        subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC','-I'+str(ROOT/'logic'),*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8);tab=C.POINTER(C.c_int16)
        lib.powergoal_selection_tick.argtypes=[ptr,C.c_uint32,ptr,tab];lib.powergoal_selection_tick.restype=None
        lib.powergoal_selection_candidate.argtypes=[ptr,C.c_uint32,C.c_uint32,ptr];lib.powergoal_selection_candidate.restype=C.c_uint32
        def task_case(name,b,side):
            allowed[:]=body_spans+stacks;begin(b,TEAMS[side]);native=(C.c_uint8*SIZE).from_buffer_copy(b)
            lib.powergoal_selection_tick(native,TEAMS[side],program,q15)
            uc.emu_start(0x2bef6,0x2c508,count=200000)
            assert uc.reg_read(K.UC_M68K_REG_PC)==0x2c508,(name,hex(uc.reg_read(K.UC_M68K_REG_PC)))
            assert uc.reg_read(K.UC_M68K_REG_A7)==STACK,(name,'SP')
            compare(name,native);return bytes(native)
        def candidate_case(name,b,side,index):
            allowed[:]=stacks;begin(b,TEAMS[side],CONTROLLERS[index]);native=(C.c_uint8*SIZE).from_buffer_copy(b)
            chosen=lib.powergoal_selection_candidate(native,TEAMS[side],CONTROLLERS[index],program)
            uc.emu_start(0x2c204,RETURN,count=10000)
            assert uc.reg_read(K.UC_M68K_REG_PC)==RETURN
            assert uc.reg_read(K.UC_M68K_REG_A7)==STACK+4
            actual=uc.reg_read(K.UC_M68K_REG_A3) if uc.reg_read(K.UC_M68K_REG_D0)&0xff else 0
            assert actual==chosen,(name,'candidate',hex(actual),hex(chosen))
            compare(name,native)

        # All original 16 dispatch entries, both sides, owner/free and defence.
        for side in range(2):
            for mask in range(16):
                for defending in (False,True):
                    for possessed in (False,True):
                        for bound in range(1 if args.quick else 5):
                            b=fixture(side,mask,defending,possessed,bound)
                            task_case('all_masks_ownership_and_bindings',b,side)
        if not args.quick:
            # Candidate rectangle uses signed word arithmetic, including wrap;
            # input-angle tolerance uses byte arithmetic and preserves rank ties.
            axes=[-32768,-1185,-1184,-1121,-1120,-1119,-673,-672,-671,-1,0,1,1119,1120,1121,1183,1184,1185,32767]
            for side in range(2):
                for direction in range(16):
                    for axis in (0,1):
                        for value in axes:
                            b=fixture(side);ta=TEAMS[side];ca=CONTROLLERS[direction%4]
                            w16(b,ca,0x1200|direction)
                            for i in range(4):
                                aa=r32(b,ta+0x2c+i*4)
                                w16(b,aa+6,(64 if side==0 else -64)+(value if axis==0 else 0))
                                w16(b,aa+8,4096+(value if axis==1 else 0))
                                w16(b,aa+0x70,(direction*16+i*32)&255)
                            candidate_case('candidate_rectangle_word_edges',b,side,direction%4)
            for side in range(2):
                for angle in range(256):
                    b=fixture(side);ta=TEAMS[side];ca=CONTROLLERS[0]
                    w16(b,ca,0xfffb) # Original direction-table entry11 is0.
                    for i in range(4):
                        aa=r32(b,ta+0x2c+i*4);w16(b,aa+6,64 if side==0 else -64);w16(b,aa+8,4096)
                        w16(b,aa+0x70,(angle+i*64)&255)
                    candidate_case('candidate_direction_tolerance_and_rank',b,side,0)
            # Prefix boundary data: projected on-screen gate, coordinate window,
            # equal-distance tie (later opponent wins), signs and inactive actors.
            for side in range(2):
                for boundary in [-32768,-1153,-1152,-1151,-209,-208,-207,-81,-80,-79,0,207,208,209,223,224,225,1151,1152,1153,32767]:
                    for axis in range(4):
                        b=fixture(side,0);a=ACTORS[side*11];o=ACTORS[(1-side)*11]
                        w16(b,a+6,0);w16(b,a+8,4096);w16(b,a+0x4c,0);w16(b,a+0x4e,0)
                        if axis<2:w16(b,a+0x4c+axis*2,boundary)
                        else:
                            for j in range(10):w16(b,o+j*256+6,0);w16(b,o+j*256+8,4096)
                            w16(b,o+6+(axis-2)*2,boundary if axis==2 else 4096+boundary)
                        task_case('nearest_opponent_boundaries_and_ties',b,side)
            # Concrete control branches, thresholds, inactive selection and
            # original keep/replace controller-binding contracts.
            for side in range(2):
                for mask in range(1,16):
                    for case in range(24):
                        b=fixture(side,mask,case%2,case%3==0,4);ta=TEAMS[side]
                        active=[i for i in range(4) if mask&(1<<i)]
                        ca=CONTROLLERS[active[0]];aa=r32(b,ca+8)
                        if case==0:w16(b,ta+0x24,0xffff)
                        elif case==1:w16(b,0x410090,3);w16(b,0x4106d6,1)
                        elif case==2:b[0xf7b5]|=64;w16(b,ACTORS[side*11+10]+0x72,1408);b[0x13b48]^=64
                        elif case==3:b[0xf7b5]|=64;w16(b,ACTORS[side*11+10]+0x72,1409)
                        elif case==4:b[aa-RAM+1]|=4;b[0x13b48]&=127
                        elif case==5:b[r32(b,ta+0x3c)-RAM+1]|=4;b[0x13b48]&=127
                        elif case==6:b[0x13b48]|=129
                        elif case==7:w32(b,0x411b8a,aa);b[aa-RAM+1]|=128;b[0x13b48]|=128
                        elif case==8:w32(b,0x411b8a,aa);b[aa-RAM+1]&=127;b[0x13b48]|=128
                        elif case==9:w16(b,aa+0x6e,3-active[0])
                        elif case in (10,11,12,13,14,15):
                            w16(b,aa+0x72,[479,480,481,1279,1280,1281][case-10]);w16(b,ca+0x2c,0xffff)
                        elif case==16:w16(b,aa,r16(b,aa)|0x4000)
                        elif case==17:
                            for i in range(4):w32(b,ta+0x3c+i*4,aa)
                        elif case in (18,19):b[0x106eb]=1;b[0x106ea]=255 if case==19 else 0
                        elif case==20:w16(b,ta+0x56,809);b[ta-RAM+0x19]=0
                        elif case==21:w16(b,ta+0x56,65535);b[ta-RAM+0x19]=0
                        elif case==22:b[ta-RAM+0x19]=255
                        elif case==23:b[ta-RAM+0x6c]=0;b[ta-RAM+0x6d]=255
                        task_case('controller_branch_and_timer_edges',b,side)
            for case in range(768):
                side=case%2;b=fixture(side,rng.randrange(16),rng.randrange(2),rng.randrange(2),rng.randrange(5));ta=TEAMS[side]
                w16(b,0x410090,rng.choice([0,0,0,2,3,4,5,6]));w16(b,0x4106d6,rng.choice([0,1]))
                b[0xf7b5]=rng.randrange(256);b[0x106eb]=rng.choice([0,255]);b[0x106ea]=rng.choice([0,255])
                b[ta-RAM+0x19]=rng.choice([0,0,255]);w16(b,ta+0x24,rng.choice([0,1,4,0xffff]))
                for aa in ACTORS:
                    b[aa-RAM]=rng.choice([b[aa-RAM],b[aa-RAM],b[aa-RAM]|128,b[aa-RAM]|64])
                    b[aa-RAM+1]|=rng.choice([0,0,4,32,64]);w16(b,aa+0x70,rng.randrange(65536))
                task_case('seeded_mixed_valid_records',b,side)
            # Continuous native/original task intervals change only external
            # ball/input/position fixtures between updates; complete RAM carries.
            for side in range(2):
                for mask in [1,2,3,5,7,15]:
                    b=fixture(side,mask,False,True,0)
                    for update in range(80):
                        b=bytearray(b);phase=(update//10)%4
                        b[0x13b48]=(64 if (side^(phase>=2)) else 0)|(128 if phase%2==0 else 0)
                        owner=ACTORS[(side^(phase>=2))*11+(update//5)%10];w32(b,0x411b8a,owner)
                        for i,c in enumerate(CONTROLLERS):w32(b,c,(0xffffffff-(update+i)*0x10001)&0xffffffff)
                        b=task_case('continuous_binding_transitions',b,side)

        captures={}
        for directory in sorted((ROOT/'captures').glob('selection-task-*')):
            path=directory/'run.json'
            if not path.exists():continue
            report=json.loads(path.read_text())
            if not report.get('complete'):continue
            intervals=report.get('intervals',[])
            if not isinstance(intervals,list):continue
            outcomes=[]
            for index,record in enumerate(intervals):
                regs=record['before_registers'];after_regs=record['after_registers']
                before_path=directory/f'before{index:04d}-workram.bin';after_path=directory/f'after{index:04d}-workram.bin'
                if not before_path.exists():before_path=directory/f'before-{index:04d}-workram.bin';after_path=directory/f'after-{index:04d}-workram.bin'
                before=before_path.read_bytes();expected=after_path.read_bytes();native=(C.c_uint8*SIZE).from_buffer_copy(before)
                lib.powergoal_selection_tick(native,regs['A2'],program,q15)
                actual=bytearray(bytes(native));wanted=bytearray(expected);sp=regs['SP']
                actual[sp-RAM-128:sp-RAM+4]=wanted[sp-RAM-128:sp-RAM+4]
                assert actual==wanted,('MAME',str(directory),index,[(hex(i+RAM),actual[i],wanted[i]) for i in range(SIZE) if actual[i]!=wanted[i]][:25])
                assert regs['PC']==0x2bef6 and after_regs['PC']==0x2c508 and after_regs['SP']==sp
                outcomes.append({'interval':index,'team':hex(regs['A2']),'full_workram_except128_bounded_stack_bytes':True,
                    'bindings_before':[r32(before,c+8) if r16(before,c+6)<32768 else None for c in CONTROLLERS],
                    'bindings_after':[r32(expected,c+8) if r16(expected,c+6)<32768 else None for c in CONTROLLERS]})
            captures[str(directory.relative_to(ROOT))]={'passed':True,'intervals':outcomes,'run_sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
        report={'passed':True,'complete_suite':not args.quick,'program_sha256':SHA,'emulator':'Unicorn '+U.__version__,'cpu':'MC68020','seed':'0x952c030',
            'original_instruction_cases':dict(counts),'total_cases_passed':sum(counts.values()),'memory_write_events':dict(writecounts),'unexpected_writes':0,
            'original_instructions_patched':False,'selection_branch_entries_observed':dict(sorted(coverage.items())),
            'comparison':'All128KiB Work RAM except128 bounded stack bytes and synthetic return slot; each original write checked against exact documented actor/controller/team fields; original helper result and task endpoint/SP.',
            'mame_captures':captures,'sources_sha256':{str(x.relative_to(ROOT)):hashlib.sha256(x.read_bytes()).hexdigest() for x in sources+[ROOT/'logic/recovered_selection.h',Path(__file__).resolve()]},
            'limits':['Stops at0x2c508 before controller-marker renderer, team-label animation and scheduler yield.','Fixture edge cases include valid pointers with synthetic flags and bindings; not every combination is claimed reachable in a match.','The existing ball-relations update supplies four valid candidate pointers per list; sparse host lists with stale actors violate the original contract.']}
        args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2)+'\n')
        print(json.dumps({k:v for k,v in report.items() if k in ['passed','complete_suite','total_cases_passed','original_instruction_cases','unexpected_writes']},indent=2))
        print('MAME captures:',list(captures))
if __name__=='__main__':main()
