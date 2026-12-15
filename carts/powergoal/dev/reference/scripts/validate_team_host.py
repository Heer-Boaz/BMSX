#!/usr/bin/env python3
"""Check recovered arithmetic embedded in the explicit full-roster host.

Projection4580/45fa and frame/RNG662+1fbe run as unmodified original MC68020
instructions. The separate roster timelines are integration tests, not claims
that the new scenario replays an entire captured original scheduler context.
"""
from __future__ import annotations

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

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;STACK=0x417000;RETURN=0xff000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'

class KeeperEvent(C.Structure):
    _fields_=[(n,C.c_uint16) for n in ('kind','id','p1','p2','p3','p4')]+[('address',C.c_uint32)]
class KeeperResult(C.Structure):
    _fields_=[('external_entry',C.c_uint32),('next_entry',C.c_uint32)]+[(n,C.c_uint16) for n in
        ('event_count','original_result','external_d0','external_d1','external_d2','reserved')]+[('events',KeeperEvent*16)]

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def w16(b,o,v):struct.pack_into('>H',b,o,v&65535)
def w32(b,o,v):struct.pack_into('>I',b,o,v&0xffffffff)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/team-host/validation.json')
    parser.add_argument('--arithmetic-only',action='store_true')
    args=parser.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
    assert hashlib.sha256(rom).hexdigest()==SHA
    base=(ROOT/'captures/scenario-player-right-early-001/frame-002580-workram.bin').read_bytes()
    rng=random.Random(0x9545fa);counts=Counter();branches=Counter();writes=[]
    u=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0,0x100000);u.mem_write(0,rom);u.mem_map(RAM,SIZE)
    def code(uc,pc,size,user):
        if pc in (0x45b2,0x45c8,0x45d2,0x45ea,0x45f2,0x45fa,0x4642,0x465a,0x4662):branches[hex(pc)]+=1
    def write(uc,access,a,n,value,user):writes.append((a,n))
    u.hook_add(U.UC_HOOK_CODE,code);u.hook_add(U.UC_HOOK_MEM_WRITE,write)
    def original(before,entry,x=0,y=0,z=0):
        u.mem_write(RAM,bytes(before));u.mem_write(STACK,RETURN.to_bytes(4,'big'))
        for i in range(8):u.reg_write(getattr(K,'UC_M68K_REG_D'+str(i)),0x98760000)
        for i in range(7):u.reg_write(getattr(K,'UC_M68K_REG_A'+str(i)),0)
        u.reg_write(K.UC_M68K_REG_SR,0x2000);u.reg_write(K.UC_M68K_REG_A5,0x410000);u.reg_write(K.UC_M68K_REG_A7,STACK)
        u.reg_write(K.UC_M68K_REG_D2,x&65535);u.reg_write(K.UC_M68K_REG_D3,y&65535);u.reg_write(K.UC_M68K_REG_D4,z&65535)
        writes.clear();u.emu_start(entry,RETURN,count=10000)
        assert u.reg_read(K.UC_M68K_REG_PC)==RETURN
        assert u.reg_read(K.UC_M68K_REG_A7)==STACK+4
        return (u.reg_read(K.UC_M68K_REG_D0),u.reg_read(K.UC_M68K_REG_D2)&65535,u.reg_read(K.UC_M68K_REG_D3)&65535)
    sources=[ROOT/'logic'/f'{s}.c' for s in next(line.split(':=',1)[1].split() for line in (ROOT/'Makefile').read_text().splitlines() if line.startswith('CORE_NAMES :='))]
    source_hashes=source_snapshot(ROOT,sources,__file__,additional=[ROOT/'Makefile',ROOT/'preview/native_demo.c',ROOT/'preview/team_host.inc',ROOT/'preview/team_goal_host.inc',ROOT/'preview/team_camera_host.inc',ROOT/'preview/match_host.inc'])
    with tempfile.TemporaryDirectory(prefix='powergoal-team-host-') as tmp:
        wrapper=Path(tmp)/'host.c';wrapper.write_text(
            '#include "'+str(ROOT/'preview/native_demo.c')+'"\n'
            'void team_test_project(const uint8_t *input,uint16_t x,uint16_t y,uint16_t z,uint32_t out[3]){\n'
            'memcpy(ram,input,sizeof(ram));team_projection p=team_project(x,y,z);out[0]=p.scale;out[1]=p.x;out[2]=p.y;}\n'
            'void team_test_frame(uint8_t *input){memcpy(ram,input,sizeof(ram));team_frame_begin();memcpy(input,ram,sizeof(ram));}\n'
            'void team_test_goal(uint8_t *input,const uint8_t *rom){program=rom;memcpy(ram,input,sizeof(ram));'
            'for(unsigned i=0;i<256;i++)q15[i]=(int16_t)signed_word(r16(rom+0x208a+i*2));'
            'team_ball_goal_relations();memcpy(input,ram,sizeof(ram));}\n'
            'void team_test_table_image(const uint8_t *input,const uint8_t *rom,uint32_t table,uint16_t pose,uint16_t facing,uint32_t *out){'
            'program=rom;memcpy(ram,input,sizeof(ram));team_actor h={0};h.address=0x4123c8;'
            'team_table_render(&h,table,pose,facing,r16(ram+0x123ce),r16(ram+0x123d0),0);'
            '*out=((uint32_t)h.word<<16)|h.graphic;}\n'
            'void team_test_keeper_display(unsigned side,uint8_t *normal_ram,uint8_t *display_ram,'
            'powergoal_keeper_result *normal,powergoal_keeper_result *display){'
            'uint32_t actor=roster[side*11+10].address,context=side?0x40bf3c:0x40a73c;'
            'memcpy(normal_ram,ram,sizeof(ram));'
            'powergoal_keeper_state6_state live=roster[side*11+10].keeper_state6;'
            '*normal=team_keeper_original_tick(normal_ram,actor,context,&live).keeper;'
            '*display=team_keeper_fullfield_result(display_ram,actor,context).keeper;}\n')
        with wrapper.open('a') as f:
            f.write('void team_test_aerial_states(uint32_t out[88]){for(unsigned i=0;i<22;i++){'
                'out[i*4]=roster[i].aerial_active;out[i*4+1]=roster[i].aerial.entry;'
                'out[i*4+2]=roster[i].aerial.phase;out[i*4+3]=roster[i].aerial_caller;}}\n')
            f.write('void team_test_ground_states(uint32_t out[132]){for(unsigned i=0;i<22;i++){'
                'out[i*6]=roster[i].ground_active;out[i*6+1]=roster[i].ground.entry;'
                'out[i*6+2]=roster[i].ground.phase;out[i*6+3]=roster[i].ground_caller;'
                'out[i*6+4]=roster[i].ground.index;out[i*6+5]=roster[i].ground.remaining;}}\n')
            f.write('void team_test_reaction_states(uint32_t out[132]){for(unsigned i=0;i<22;i++){'
                'out[i*6]=roster[i].reaction_active;out[i*6+1]=roster[i].reaction.entry;'
                'out[i*6+2]=roster[i].reaction.phase;out[i*6+3]=roster[i].reaction.index;'
                'out[i*6+4]=roster[i].reaction.remaining;out[i*6+5]=roster[i].reaction.height;}}\n')
            f.write('void team_test_contact_states(uint32_t out[132]){for(unsigned i=0;i<22;i++){'
                'out[i*6]=roster[i].contact_active;out[i*6+1]=roster[i].contact_action.entry;'
                'out[i*6+2]=roster[i].contact_action.phase;out[i*6+3]=roster[i].contact_caller;'
                'out[i*6+4]=roster[i].contact_action.velocity;out[i*6+5]=roster[i].contact_action.impulse;}}\n')
            f.write('void team_test_corner_states(uint32_t out[110]){for(unsigned i=0;i<22;i++){'
                'out[i*5]=roster[i].corner_active;out[i*5+1]=roster[i].corner.entry;'
                'out[i*5+2]=roster[i].corner.remaining;out[i*5+3]=roster[i].corner.sequence;'
                'out[i*5+4]=roster[i].callback_entry;}}\n')
            f.write('void team_test_high_ball_states(uint32_t out[198]){for(unsigned i=0;i<22;i++){'
                'out[i*9]=roster[i].high_ball_active;out[i*9+1]=roster[i].high_ball.entry;'
                'out[i*9+2]=roster[i].high_ball.continuation;out[i*9+3]=roster[i].high_ball.impulse;'
                'out[i*9+4]=roster[i].high_ball.sequence;out[i*9+5]=roster[i].high_ball.pose;'
                'out[i*9+6]=roster[i].high_ball_caller;out[i*9+7]=roster[i].high_ball.finished;'
                'out[i*9+8]=roster[i].callback_entry;}}\n')
        so=Path(tmp)/'host.so';subprocess.run(['cc','-std=c11','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC','-I'+str(ROOT/'logic'),str(wrapper),*map(str,sources),'-o',str(so)],check=True)
        lib=C.CDLL(str(so));ptr=C.POINTER(C.c_uint8)
        lib.team_test_project.argtypes=[ptr,C.c_uint16,C.c_uint16,C.c_uint16,C.POINTER(C.c_uint32)]
        lib.team_test_frame.argtypes=[ptr]
        lib.team_test_goal.argtypes=[ptr,ptr]
        lib.team_test_table_image.argtypes=[ptr,ptr,C.c_uint32,C.c_uint16,C.c_uint16,C.POINTER(C.c_uint32)]
        lib.team_test_keeper_display.argtypes=[C.c_uint,ptr,ptr,C.POINTER(KeeperResult),C.POINTER(KeeperResult)]
        lib.team_test_aerial_states.argtypes=[C.POINTER(C.c_uint32)]
        lib.team_test_ground_states.argtypes=[C.POINTER(C.c_uint32)]
        lib.team_test_reaction_states.argtypes=[C.POINTER(C.c_uint32)]
        lib.team_test_contact_states.argtypes=[C.POINTER(C.c_uint32)]
        lib.team_test_corner_states.argtypes=[C.POINTER(C.c_uint32)]
        lib.team_test_high_ball_states.argtypes=[C.POINTER(C.c_uint32)]
        out=(C.c_uint32*3)()
        def projection(group,b,x,y,z):
            native=(C.c_uint8*SIZE).from_buffer_copy(b)
            lib.team_test_project(native,x&65535,y&65535,z&65535,out)
            actual=original(b,0x45fa,x,y,z)
            assert tuple(out)==actual,(group,counts[group],x,y,z,list(out),actual)
            assert not writes,(group,'unexpected original writes',writes)
            counts[group]+=1
        for z in (0,1,16,128,256,1024,32767,32768,65535):
            for x in (-32768,-28672,-6656,-1,0,1,6656,28672,32767):
                for y in (0,16,256,2048,4096,6144,8192,32767,32768,65535):
                    projection('captured_camera_coordinate_edges',base,x,y,z)
        for i in range(2048):
            b=bytearray(base)
            if i>=1024:
                for off in (0x813c,0x8144,0xfc4c,0xfc4e,0xfc20,0xfc24,0xfc26,0xfc28,0xfc2c,0xfc2e):w16(b,off,rng.randrange(65536))
                for off in range(0xf820,0xfba0,4):w32(b,off,rng.getrandbits(32))
            projection('camera_arithmetic_and_overflow',b,rng.randrange(65536),rng.randrange(65536),rng.choice((0,0,1,rng.randrange(65536))))
        for i in range(2048):
            b=bytearray(base);w16(b,0x8114,[0,1,65534,65535][i%4] if i<32 else rng.randrange(65536))
            w16(b,0xe860,[0,1,0x9630,0xffff,0x6553,0x6552,0x8000,0x7fff][i%8] if i<64 else rng.randrange(65536))
            native=(C.c_uint8*SIZE).from_buffer_copy(b);lib.team_test_frame(native)
            u.mem_write(RAM,bytes(b));u.reg_write(K.UC_M68K_REG_A5,0x410000);writes.clear()
            u.emu_start(0x662,0x666,count=1)
            assert u.reg_read(K.UC_M68K_REG_PC)==0x666
            u.mem_write(STACK,RETURN.to_bytes(4,'big'));u.reg_write(K.UC_M68K_REG_A7,STACK)
            u.emu_start(0x1fbe,RETURN,count=30)
            assert writes==[(0x408114,2),(0x40e860,2)],writes
            actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(native)
            wanted[STACK-RAM:STACK-RAM+4]=actual[STACK-RAM:STACK-RAM+4]
            assert wanted==actual,('frame/RNG',i)
            counts['frame_and_random_prefix']+=1

        program=(C.c_uint8*len(rom)).from_buffer_copy(rom)
        # Native table renderer's newly used ground-action lookup is checked
        # against the real179f6/17388 selection instructions. The4730 scaling
        # call is an explicit render boundary: neither its coordinates nor
        # clipping are part of this image-ID/render-word comparison. The host
        # intentionally uses fixedLOD2 and displays the whole field.
        def image_scale_boundary(uc,pc,size,user):
            if pc in (0x4716,0x4730):
                sp=uc.reg_read(K.UC_M68K_REG_A7)
                target=int.from_bytes(uc.mem_read(sp,4),'big')
                uc.reg_write(K.UC_M68K_REG_A7,sp+4);uc.reg_write(K.UC_M68K_REG_PC,target)
        image_hook=u.hook_add(U.UC_HOOK_CODE,image_scale_boundary)
        image=(C.c_uint32*1)()
        for table,entry,poses in ((0x15b10,0x179f6,range(0,48,8)),(0x15caa,0x17388,(0,8)),
                (0x16b5e,0x179f6,range(0,48,8)),(0x16c06,0x17a60,(0,)),(0x16c0e,0x17388,(0,8,16)),
                (0x16aaa,0x179f6,range(0,48,8))):
            for pose in poses:
                for facing in [*range(256),0x100,0x1ff,0x7ff0,0x7fff,0x8000,0xff00,0xffef,0xffff]:
                    b=bytearray(base);w16(b,0xfc48,2);w16(b,0x123e8,(2,3,6,0x31,0x32,0xffff)[facing%6]);w16(b,0x12426,facing)
                    native=(C.c_uint8*SIZE).from_buffer_copy(b)
                    lib.team_test_table_image(native,program,table,pose,facing,image)
                    u.mem_write(RAM,bytes(b));u.reg_write(K.UC_M68K_REG_A2,0x4123c8);u.reg_write(K.UC_M68K_REG_A3,table)
                    u.reg_write(K.UC_M68K_REG_A5,0x410000);u.reg_write(K.UC_M68K_REG_A7,STACK);u.reg_write(K.UC_M68K_REG_SR,0x2000)
                    u.reg_write(K.UC_M68K_REG_D0,0x20000);u.reg_write(K.UC_M68K_REG_D5,pose)
                    u.emu_start(entry,0x31a0,count=100)
                    assert u.reg_read(K.UC_M68K_REG_PC)==0x31a0 and u.reg_read(K.UC_M68K_REG_A7)==STACK
                    assert image[0]==u.reg_read(K.UC_M68K_REG_D0),(hex(table),pose,hex(facing),hex(image[0]),hex(u.reg_read(K.UC_M68K_REG_D0)))
                    counts['ground_action_lod2_image_and_render_word' if table in (0x15b10,0x15caa)
                        else 'player_reaction_lod2_image_and_render_word']+=1
        u.hook_del(image_hook)
        for i in range(1536):
            b=bytearray(base);w16(b,0x10090,i%8);w16(b,0x11b88,rng.choice((0xffff,0x8000,0,1,80,32767)))
            b[0x13b48]=rng.choice((0,0x20,0x80,0xc0));w32(b,0x11b8a,0x412ec8)
            for off in (0x1014c,0x1014e,0x106e6,0x106e8,0x11b84,0x11b86,0x13b4e,0x13b50,0x12ece,0x12ed0):w16(b,off,rng.randrange(65536))
            native=(C.c_uint8*SIZE).from_buffer_copy(b);lib.team_test_goal(native,program)
            u.mem_write(RAM,bytes(b));u.reg_write(K.UC_M68K_REG_A5,0x410000)
            u.reg_write(K.UC_M68K_REG_A2,0x413b48);u.reg_write(K.UC_M68K_REG_A7,STACK);writes.clear()
            u.emu_start(0x2a72c,0x2a7a8,count=10000)
            assert u.reg_read(K.UC_M68K_REG_PC)==0x2a7a8 and u.reg_read(K.UC_M68K_REG_A7)==STACK
            assert all(0x413bcc<=a and a+n<=0x413bd4 or STACK-128<=a and a+n<=STACK for a,n in writes),writes
            actual=bytearray(u.mem_read(RAM,SIZE));wanted=bytearray(native)
            wanted[STACK-RAM-128:STACK-RAM]=actual[STACK-RAM-128:STACK-RAM]
            assert wanted==actual,('ball goal relations',i)
            counts['ball_goal_relations_anchors_and_word_edges']+=1

        timelines=[];integration_checks=[];keeper_display_checks=[]
        if not args.arithmetic_only:
            lib.powergoal_demo_ram.restype=ptr
            paths=['build/pwrgoal/regions/maincpu.bin','captures/scenario-player-right-early-001/frame-002580-workram.bin','captures/keeper-native-setup-001/before-workram.bin','captures/keeper-kick-001/before-workram.bin']
            buffers=[(C.c_uint8*len(b)).from_buffer_copy(b) for b in [(ROOT/p).read_bytes() for p in paths]]
            lib.powergoal_demo_init(*buffers)
            snap=(C.c_int32*49)();roster=(C.c_int32*404)()
            shadows=(C.c_int32*69)()
            restart=(C.c_int32*212)();goal=(C.c_int32*208)();camera=(C.c_int32*32)()
            official_layers=(C.c_int32*8)()
            normal_ram=(C.c_uint8*SIZE)();display_ram=(C.c_uint8*SIZE)()
            normal=KeeperResult();display=KeeperResult()
            def nonrender(result):
                return [tuple(getattr(e,n) for n,_ in KeeperEvent._fields_)
                    for e in result.events[:result.event_count] if e.kind!=5]
            for name,held in [('autonomous_kickoff',0),('human_running',8)]:
                lib.powergoal_demo_reset(4);events=[];last=None;display_cases=0;clipped_cases=0;partially_clipped_cases=0
                prefix_tick=4277 if held==0 else 5088
                prefix_name='neutral-before-next-attempt' if held==0 else 'held8-before-next-attempt'
                prefix_ram=(ROOT/'captures/native-m15-boundaries'/f'{prefix_name}-workram.bin').read_bytes()
                prefix_checkpoint=None;official_contact_frames=[]
                aerial_state=(C.c_uint32*88)();aerial_events=[];previous_aerial={};previous_shots=0
                ground_state=(C.c_uint32*132)();ground_events=[];previous_ground={}
                reaction_state=(C.c_uint32*132)();reaction_events=[];previous_reaction={}
                contact_state=(C.c_uint32*132)();contact_events=[];contact_frames=[];previous_contact={}
                corner_state=(C.c_uint32*110)();corner_frames=[];restart_timeline=[];restart_checkpoints=[];previous_restart=None
                high_state=(C.c_uint32*198)();high_events=[];high_frames=[];previous_high={};previous_ram=None
                keeper_timeline=[];previous_keeper={};keeper_layer_checkpoints=[]
                goal_timeline=[];previous_goal=None;state6_frames=[];goal_checkpoints={}
                keeper_frames=[set(),set()];first_keeper_frames=[];continuations=set()
                for frame in range(9001):
                    lib.powergoal_demo_snapshot(snap);lib.powergoal_demo_team_snapshot(roster)
                    lib.powergoal_demo_shadow_snapshot(shadows)
                    lib.powergoal_demo_restart_snapshot(restart)
                    lib.powergoal_demo_goal_snapshot(goal)
                    lib.powergoal_demo_camera_snapshot(camera)
                    lib.powergoal_demo_official_layers_snapshot(official_layers)
                    lib.team_test_aerial_states(aerial_state)
                    lib.team_test_ground_states(ground_state)
                    lib.team_test_reaction_states(reaction_state)
                    lib.team_test_corner_states(corner_state)
                    lib.team_test_contact_states(contact_state)
                    lib.team_test_high_ball_states(high_state)
                    data=C.string_at(lib.powergoal_demo_ram(),SIZE)
                    commands=[lib.powergoal_demo_sound_event(j) for j in range(snap[16])]
                    if snap[0]==prefix_tick and not snap[3]:
                        assert data==prefix_ram,(name,'M15 complete pre-boundary RAM prefix changed')
                        prefix_checkpoint={'tick':snap[0],'snapshot':list(snap),'roster_header':list(roster[:8]),
                            'goal':list(goal),'camera':list(camera),'official_layers':list(official_layers),
                            'workram_sha256':hashlib.sha256(data).hexdigest(),'matches_M15_complete_RAM':True}
                    if goal[13] in (0x73f6,0x72c4,0x7304,0x7380,0x750e):
                        official_contact_frames.append({'tick':snap[0],'continuation':hex(goal[13]),
                            'body':goal[15],'body_height':goal[19],'callback':hex(goal[20]),
                            'layers':list(official_layers),'sound_ids':commands})
                    goal_key=list(goal[:32])
                    if goal_key!=previous_goal and goal[1]:
                        goal_timeline.append({'tick':snap[0],'state':goal_key,'sound_ids':commands});previous_goal=goal_key
                    if held==0 and snap[0] in (2534,2535,2618,2619,2809,2837,3000,3151,3153,3179,3211,3271,3314,3396,3417,3459,3474,3498,3775):
                        goal_checkpoints[str(snap[0])]={'snapshot':list(snap),'roster_header':list(roster[:8]),
                            'goal':list(goal),'camera':list(camera),'workram_sha256':hashlib.sha256(data).hexdigest()}
                    if held==8 and 2359<=snap[0]<=2616:
                        state6_frames.append({'tick':snap[0],'state':snap[33],'entry':hex(snap[35]),
                            'keeper_possessed':bool(snap[36]),'ball_stopped':bool(snap[48]),
                            'stopped_actors':[hex(goal[32+i*8]) for i in range(22) if goal[37+i*8]],
                            'owner':hex(int.from_bytes(data[0x11b8a:0x11b8e],'big')),'sound_ids':commands,
                            'keepers':[{'actor':hex(roster[8+i*18]),'graphic':roster[11+i*18],'overlay':roster[19+i*18]} for i in (10,21)]})
                    current_high={}
                    for index in range(22):
                        active,entry,continuation,impulse,sequence,pose,caller,finished,callback=high_state[index*9:index*9+9]
                        actor=0x4123c8+index*0x100;offset=actor-RAM;row=8+index*18
                        old=previous_high.get(actor,{'active':False,'possessed':False,'height':0,'shots':snap[1],'shadow':-1})
                        possessed=bool(data[offset+1]&0x40)
                        if active:
                            assert (roster[row+15],roster[row+11],caller)==(11,-1,2),(name,frame,'high-ball action/caller/layers')
                            height=int.from_bytes(data[offset+10:offset+12],'big')
                            assert roster[row+10]==height,(name,frame,'high-ball rendered height changed')
                            shadow=shadows[3+index*3]
                            if shadow==0x3d5:
                                assert list(shadows[4+index*3:6+index*3])==list(roster[row+8:row+10]),(name,frame,'high-ball ground shadow moved')
                                scale,px,py=original(data,0x45fa,roster[row+8],roster[row+9],height)
                                assert data[offset+0x4c:offset+0x50]==struct.pack('>HH',px,py),(name,frame,'original high-ball projection cache')
                                visible=((px+224)&65535)<448 and ((py+128)&65535)<384
                                wanted_scale=scale if visible else int.from_bytes(previous_ram[offset+0x54:offset+0x58],'big')
                                assert int.from_bytes(data[offset+0x54:offset+0x58],'big')==wanted_scale,(name,frame,'high-ball clip/scale cache')
                                assert data[offset+0x50:offset+0x54]==previous_ram[offset+0x50:offset+0x54],(name,frame,'high-ball wrote unused projection words')
                                counts['high_ball_host_original_projection_cache']+=1
                            else:
                                assert shadow==-1 and height==0,(name,frame,'high-ball recovery layer contract')
                            if not old['active']:
                                high_events.append({'tick':snap[0],'kind':'begin','actor':hex(actor),'entry':hex(entry),'caller':'attack_special'})
                            if possessed and not old['possessed']:
                                high_events.append({'tick':snap[0],'kind':'claim','actor':hex(actor)})
                            if snap[1]>old['shots'] and (snap[0]<=prefix_tick or (old['possessed'] and not possessed)):
                                release_sound=0x69 if entry in (0x31c52,0x31f16) else 0x68
                                assert release_sound in commands,(name,frame,'high-ball release sound',hex(entry),commands)
                                high_events.append({'tick':snap[0],'kind':'release','actor':hex(actor),'sound_ids':commands,'ball_speed':snap[13],'ball_height':snap[12]})
                            # ASR.W can display height0 before the signed
                            # accumulator crosses the landing branch next tick.
                            if 0x74 in commands:
                                assert height==0,(name,frame,'high-ball landing sound before ground')
                                high_events.append({'tick':snap[0],'kind':'landing','actor':hex(actor),'sound_ids':commands})
                            if shadow==-1 and old['shadow']==0x3d5:
                                high_events.append({'tick':snap[0],'kind':'common_recovery','actor':hex(actor),'continuation':hex(continuation)})
                            high_frames.append({'tick':snap[0],'actor':hex(actor),'entry':hex(entry),'continuation':hex(continuation),
                                'impulse_word':impulse,'sequence':hex(sequence),'pose':pose,'height':height,'possessed':possessed,
                                'facing_word':int.from_bytes(data[offset+0x5e:offset+0x60],'big'),
                                'body_pose_word':int.from_bytes(data[offset+0x5a:offset+0x5c],'big'),
                                'projected_scale':scale if shadow==0x3d5 else None,
                                'original_projection_visible':visible if shadow==0x3d5 else None,
                                'graphic_id':roster[row+3],'render_word':roster[row+4],'ground_shadow':shadow,
                                'x':roster[row+8],'y':roster[row+9],'callback':hex(callback),'sound_ids':commands,
                                'cache_words':list(struct.unpack_from('>4H',data,offset+0x4c)),
                                'cached_scale':int.from_bytes(data[offset+0x54:offset+0x58],'big')})
                        elif old['active']:
                            assert finished and continuation in (0x32ed4,0x32f2e) and roster[row+15]==0,(name,frame,'high-ball actual RTS did not resume AI')
                            high_events.append({'tick':snap[0],'kind':'complete','actor':hex(actor),'rts':hex(continuation),'next_phase':roster[row+15],'caller':'attack_special'})
                        current_high[actor]={'active':bool(active),'possessed':possessed,'height':roster[row+10],
                            'shots':snap[1],'shadow':shadows[3+index*3]}
                    previous_high=current_high;previous_ram=data
                    current_aerial={}
                    for index in range(22):
                        active,entry,phase,caller=aerial_state[index*4:index*4+4]
                        actor=0x4123c8+index*0x100;offset=actor-RAM
                        old=previous_aerial.get(actor,{'active':False,'possessed':False})
                        possessed=bool(data[offset+1]&0x40)
                        if active:
                            assert roster[8+index*18+15]==6,(name,frame,'aerial phase not exposed')
                            assert shadows[3+index*3]==0x3d5,(name,frame,'original shadow missing')
                            assert caller in (1,2)
                            if not old['active']:
                                aerial_events.append({'tick':snap[0],'kind':'begin','actor':hex(actor),'entry':hex(entry),'caller':'outer_special' if caller==1 else 'attack_special'})
                            if possessed and not old['possessed']:
                                aerial_events.append({'tick':snap[0],'kind':'claim','actor':hex(actor)})
                            if snap[1]>previous_shots:
                                aerial_events.append({'tick':snap[0],'kind':'release','actor':hex(actor),'ball_speed':snap[13],'ball_height':snap[12],
                                    'sound_ids':[lib.powergoal_demo_sound_event(j) for j in range(snap[16])]})
                        elif old['active']:
                            aerial_events.append({'tick':snap[0],'kind':'complete' if phase==6 else 'interrupted','actor':hex(actor),
                                'next_phase':roster[8+index*18+15],'caller':'outer_special' if caller==1 else 'attack_special'})
                        current_aerial[actor]={'active':bool(active),'possessed':possessed}
                    previous_aerial=current_aerial
                    current_ground={}
                    for index in range(22):
                        active,entry,phase,caller,pose,remaining=ground_state[index*6:index*6+6]
                        actor=0x4123c8+index*0x100
                        old=previous_ground.get(actor,{'active':False,'phase':0})
                        if active:
                            assert roster[8+index*18+15]==7,(name,frame,'ground phase not exposed')
                            assert roster[8+index*18+11]==-1,(name,frame,'ground action invented an overlay')
                            assert caller==1,(name,frame,'ground caller was not retained')
                            if not old['active']:
                                ground_events.append({'tick':snap[0],'kind':'begin','actor':hex(actor),'entry':hex(entry),'caller':'defense'})
                            if phase==2 and old['phase']!=2:
                                ground_events.append({'tick':snap[0],'kind':'recovery','actor':hex(actor)})
                            if snap[1]>previous_shots:
                                ground_events.append({'tick':snap[0],'kind':'release','actor':hex(actor),
                                    'ball_speed':snap[13],'ball_height':snap[12],
                                    'sound_ids':[lib.powergoal_demo_sound_event(j) for j in range(snap[16])]})
                        elif old['active']:
                            ground_events.append({'tick':snap[0],'kind':'complete' if phase==3 else 'interrupted',
                                'actor':hex(actor),'next_phase':roster[8+index*18+15],'caller':'defense'})
                        current_ground[actor]={'active':bool(active),'phase':phase}
                    previous_ground=current_ground;previous_shots=snap[1]
                    current_reaction={}
                    for index in range(22):
                        active,entry,phase,pose,remaining,height=reaction_state[index*6:index*6+6]
                        actor=0x4123c8+index*0x100;row=8+index*18
                        old=previous_reaction.get(actor,{'active':False,'phase':0,'height':0})
                        if active:
                            assert roster[row+15]==8,(name,frame,'reaction phase not exposed')
                            if not old['active']:
                                reaction_events.append({'tick':snap[0],'kind':'begin','actor':hex(actor),'entry':hex(entry)})
                            if phase==1:
                                assert (roster[row+10],roster[row+11],shadows[3+index*3])==(height,-1,0x3d5),(name,frame,'airborne reaction body/ground-shadow contract')
                                assert list(shadows[4+index*3:6+index*3])==list(roster[row+8:row+10]),(name,frame,'reaction shadow worldXY')
                                if old['height'] and not height:
                                    commands=[lib.powergoal_demo_sound_event(j) for j in range(snap[16])]
                                    assert 0x6d in commands,(name,frame,'landing sound missing')
                                    reaction_events.append({'tick':snap[0],'kind':'landing','actor':hex(actor),'sound_ids':commands})
                            elif phase in (2,3):
                                assert (roster[row+10],roster[row+11])==(0,-1),(name,frame,'lying/getup must be body only on ground')
                                assert shadows[3+index*3]==-1,(name,frame,'lying/getup retained a shadow')
                                if phase!=old['phase']:
                                    reaction_events.append({'tick':snap[0],'kind':'lying' if phase==2 else 'getup','actor':hex(actor)})
                        elif old['active']:
                            reaction_events.append({'tick':snap[0],'kind':'complete' if phase==4 else 'interrupted',
                                'actor':hex(actor),'next_phase':roster[row+15]})
                        current_reaction[actor]={'active':bool(active),'phase':phase,'height':height}
                    previous_reaction=current_reaction
                    current_contact={}
                    for index in range(22):
                        active,entry,phase,caller,velocity,impulse=contact_state[index*6:index*6+6]
                        actor=0x4123c8+index*0x100;offset=actor-RAM;row=8+index*18
                        old=previous_contact.get(actor,{'active':False,'phase':0})
                        if active:
                            assert (roster[row+15],entry)==(9,0x32bd8) and caller in (1,2),(name,frame,'contact action/caller not retained')
                            if snap[0]<=prefix_tick:assert caller==1,(name,frame,'M15 defense-contact caller changed')
                            assert roster[row+11]==-1,(name,frame,'contact action invented an overlay')
                            height=int.from_bytes(data[offset+10:offset+12],'big')
                            assert roster[row+10]==height,(name,frame,'contact action lost its rendered height')
                            if phase==2:
                                assert shadows[3+index*3]==0x3d5,(name,frame,'contact flight ground shadow missing')
                                assert list(shadows[4+index*3:6+index*3])==list(roster[row+8:row+10]),(name,frame,'contact shadow worldXY')
                            else:
                                assert height==0 and shadows[3+index*3]==-1,(name,frame,'contact preparation/recovery retained height or shadow')
                            if not old['active']:
                                contact_events.append({'tick':snap[0],'kind':'begin','actor':hex(actor),'entry':hex(entry),
                                    'caller':'defense' if caller==1 else 'human','victim':hex(int.from_bytes(data[offset+0x7a:offset+0x7e],'big')),
                                    'owner':hex(int.from_bytes(data[0x11b8a:0x11b8e],'big')),
                                    'sound_ids':[lib.powergoal_demo_sound_event(j) for j in range(snap[16])]})
                            elif phase!=old['phase']:
                                contact_events.append({'tick':snap[0],'kind':'airborne' if phase==2 else 'recovery','actor':hex(actor)})
                            contact_frames.append({'tick':snap[0],'actor':hex(actor),'phase':phase,'height':height,
                                'velocity_word':velocity,'impulse_word':impulse,'graphic_id':roster[row+3],
                                'ground_shadow':shadows[3+index*3]})
                        elif old['active']:
                            contact_events.append({'tick':snap[0],'kind':'complete' if phase==4 else 'interrupted',
                                'actor':hex(actor),'next_phase':roster[row+15]})
                        current_contact[actor]={'active':bool(active),'phase':phase}
                    previous_contact=current_contact
                    for index in range(22):
                        active,entry,remaining,sequence,callback=corner_state[index*5:index*5+5]
                        if not active:continue
                        row=8+index*18;actor=0x4123c8+index*0x100
                        assert roster[row+15]==10 and roster[row+11]==-1 and shadows[3+index*3]==-1,(name,'corner body/phase/layers')
                        corner_frames.append({'tick':snap[0],'actor':hex(actor),'entry':hex(entry),
                            'remaining':remaining,'sequence':hex(sequence),'registered_callback':hex(callback),
                            'graphic_id':roster[row+3],'render_word':roster[row+4],
                            'x':roster[row+8],'y':roster[row+9],
                            'match_state':snap[25],'shots':snap[1]})
                    if restart[7]:
                        key=tuple(restart[i] for i in (0,1,2,4,5,8,14,16,19))+(snap[25],snap[1])
                        record={'tick':snap[0],'active':bool(restart[0]),'match_active':bool(restart[1]),
                            'match_entry':hex(restart[2]),'match_wait':restart[3],
                            'actor':hex(restart[4]),'actor_entry':hex(restart[5]),'actor_wait':restart[6],
                            'started':restart[7],'completed':restart[8],'kind':restart[9],
                            'out_tick':restart[10],'official_requested':restart[11],'official_accepted':restart[12],
                            'actor_accepted':restart[13],'workers':restart[14],
                            'indicator_count':restart[15],'ready':not bool(restart[16]),
                            'radius':restart[17],'timer_word':restart[18],'pending_callbacks':restart[19],
                            'announcement_word':int.from_bytes(data[0x10162:0x10164],'big'),
                            'match_state':snap[25],'shots':snap[1],'contacts':snap[43],
                            'sound_ids':[lib.powergoal_demo_sound_event(j) for j in range(snap[16])]}
                        if key!=previous_restart:restart_timeline.append(record);previous_restart=key
                        if not goal[1]:assert restart[12]==0,(name,'unavailable corner official callback was invented')
                        assert restart[15] in (0,12),(name,'worker lost an indicator')
                        for i in range(restart[15]):
                            ident,word,x,y=restart[20+i*4:24+i*4]
                            assert ident in (0x221,0x222) and word==0,(name,'AI indicator identity/word')
                        if held==0 and snap[0] in (1938,1939,1969,1970,2047,2112,2113,2145,2205,2234,2236,2270,2411):
                            restart_checkpoints.append({**record,'indicators':[list(restart[20+i*4:24+i*4]) for i in range(restart[15])]})
                    for side in (0,1):
                        actor_offset=0x12dc8+side*0xb00;row=8+(side*11+10)*18
                        keeper_continuation=int.from_bytes(data[actor_offset+0xde:actor_offset+0xe2],'big')
                        keeper_state=int.from_bytes(data[actor_offset+0xe2:actor_offset+0xe4],'big')
                        keeper_possessed=bool(data[actor_offset+1]&0x40)
                        keeper_key=(keeper_continuation,keeper_state,keeper_possessed)
                        if keeper_key!=previous_keeper.get(side):
                            keeper_timeline.append({'tick':snap[0],'actor':hex(RAM+actor_offset),
                                'continuation':hex(keeper_continuation),'state':keeper_state,
                                'possessed':keeper_possessed,
                                'graphic_id':roster[row+3],'overlay_id':roster[row+11],
                                'shadow_id':shadows[3+(side*11+10)*3],
                                'sound_ids':[lib.powergoal_demo_sound_event(j) for j in range(snap[16])]})
                            previous_keeper[side]=keeper_key
                        if keeper_continuation==0x1cbea:
                            assert (roster[row+11],shadows[3+(side*11+10)*3])==(-1,0x3d5),(name,frame,'keeper ground-shadow contract')
                        if side==0 and ((held==8 and snap[0] in (642,656,657,672,673,738,1014,1114,1656,1665,1680,1700,1713,1714,1742,1743,1744,1983,2020,2057,2120)) or
                                (held==0 and snap[0] in (1913,1925,1937,1938))):
                            layer={'tick':snap[0],'body':roster[row+3],'body_height':roster[row+10],
                                'ball_overlay':roster[row+11],'ground_shadow':shadows[33],
                                'actor_height':int.from_bytes(data[actor_offset+10:actor_offset+12],'big'),
                                'draw_x':roster[row+8],'draw_y':roster[row+9],
                                'actor_x':roster[row+5],'actor_y':roster[row+6],
                                'ball_task_stopped':bool(snap[48])}
                            keeper_layer_checkpoints.append(layer)
                            if snap[0]==657:
                                assert layer['ball_overlay']>=0 and layer['ground_shadow']==0x3d5 and layer['body_height']==239,(name,'three independent keeper layers missing',layer)
                            if snap[0]==672:
                                assert (layer['body_height'],layer['actor_height'],layer['ground_shadow'])==(30,0,0x3d5),(name,'same-interval dive/getup requests lost',layer)
                            if snap[0]==673:
                                assert layer['ball_overlay']>=0 and (layer['body_height'],layer['ground_shadow'])==(0,-1),(name,'next getup interval retained old shadow',layer)
                            if snap[0]==1913:
                                assert (layer['body'],layer['body_height'],layer['actor_height'],layer['ground_shadow'])==(0x1fc7,0,69,0x3d5),(name,'jump first interval lost render/movement order',layer)
                            if snap[0]==1937:
                                assert (layer['body'],layer['body_height'],layer['actor_height'],layer['ground_shadow'])==(0x208b,69,0,0x3d5),(name,'jump/getup same-interval requests lost',layer)
                            if snap[0]==1938:
                                assert (layer['body'],layer['body_height'],layer['ground_shadow'])==(0x208b,0,-1),(name,'next jump/getup interval retained old shadow',layer)
                            if snap[0]==1656:
                                assert (layer['body'],layer['draw_x'],layer['draw_y'],layer['actor_x'],layer['actor_y'])==(0x2129,6730,3704,6715,3725),(name,'approach body must precede original movement',layer)
                            if snap[0] in (1656,1665,1680,1700):
                                assert (keeper_continuation,keeper_state,keeper_possessed)==(0x1e384,13,False),(name,'approach changed state or invented possession')
                                assert (layer['ball_overlay'],layer['ground_shadow'],layer['body_height'],layer['ball_task_stopped'])==(-1,-1,0,False),(name,'approach invented held ball, shadow or suspension',layer)
                            if snap[0]==1700:
                                assert (layer['body'],layer['draw_x'],layer['draw_y'])==(0x21ed,6305,4338),(name,'approach target and ready body changed',layer)
                            if snap[0]==1713:
                                assert (keeper_continuation,keeper_possessed,layer['ball_overlay'],layer['ball_task_stopped'])==(0x1e520,True,-1,True),(name,'original catch claim interval',layer)
                            if snap[0] in (1714,1742):
                                assert (keeper_continuation,layer['body'],layer['ball_overlay'],layer['ground_shadow'])==(0x1e5ac,0x1fac,0x2326,-1),(name,'29 catch draw intervals',layer)
                            if snap[0]==1743:
                                assert (keeper_continuation,layer['body'],layer['ball_overlay'],layer['ball_task_stopped'])==(0x1e60a,0x1fac,-1,True),(name,'draw-free catch RTS boundary',layer)
                            if snap[0]==1744:
                                assert (keeper_continuation,layer['body'],layer['ball_overlay'],keeper_possessed)==(0x1e7ea,0x21a8,0x22b3,True),(name,'catch return to held sequence',layer)
                            if snap[0]==2020:
                                assert not keeper_possessed and not layer['ball_task_stopped'] and commands==[0x7c],(name,'keeper did not release held ball',layer)
                        lib.team_test_keeper_display(side,normal_ram,display_ram,C.byref(normal),C.byref(display))
                        assert C.string_at(lib.powergoal_demo_ram(),SIZE)==data,(name,frame,side,'display mutated live RAM')
                        wanted=bytearray(normal_ram);actual=bytearray(display_ram)
                        wanted[actor_offset+0x4c:actor_offset+0x50]=actual[actor_offset+0x4c:actor_offset+0x50]
                        assert wanted==actual,(name,frame,side,'clip affected keeper decisions or timing')
                        assert nonrender(normal)==nonrender(display),(name,frame,side,'non-render events differ')
                        for field in ('external_entry','next_entry','original_result','external_d0','external_d1','external_d2','reserved'):
                            assert getattr(normal,field)==getattr(display,field),(name,frame,side,field)
                        continuations.add(hex(normal.next_entry))
                        body=[e for e in display.events[:display.event_count] if e.kind==5 and e.p1]
                        actual_body=[e for e in normal.events[:normal.event_count] if e.kind==5 and e.p1]
                        if body and not actual_body:clipped_cases+=1
                        if actual_body:
                            visible=[(e.id,e.p1,e.p4,e.address) for e in actual_body]
                            opened=[(e.id,e.p1,e.p4,e.address) for e in body]
                            if snap[0]<=prefix_tick:
                                assert visible==opened,(name,frame,side,'M15 visible-body prefix changed',visible,opened)
                            else:
                                # A later interval can request two bodies, of
                                # which only the second passes the real clip.
                                # Opening the clip may add the first, while all
                                # originally visible requests retain order.
                                remaining=iter(opened)
                                assert all(any(candidate==item for candidate in remaining) for item in visible),(name,frame,side,'visible body changed or reordered',visible,opened)
                                if len(opened)>len(visible):partially_clipped_cases+=1
                        if frame==0:
                            assert body and (roster[row+3],roster[row+4])==(body[-1].id,body[-1].p1)
                            angle=int.from_bytes(data[actor_offset+0x70:actor_offset+0x72],'big')
                            facing=((angle&0xff00)|((angle+16)&255))>>5
                            assert body[-1].id==int.from_bytes(rom[0x218ce:0x218d0],'big')+facing
                            first_keeper_frames.append({'actor':hex(0x400000+actor_offset),'graphic_id':body[-1].id,'render_word':body[-1].p1})
                        keeper_frames[side].add(roster[row+3]);display_cases+=1
                    owner=int.from_bytes(data[0x11b8a:0x11b8e],'big')
                    event=[snap[0],roster[1],roster[2],roster[3],owner,snap[45],snap[1],snap[43],snap[3],roster[5]]
                    if event[1:]!=last:events.append(event);last=event[1:]
                    assert roster[7]==22 and len(set(roster[8+i*18] for i in range(22)))==22
                    assert all(roster[8+i*18+1]==i//11 for i in range(22))
                    if snap[3] or snap[23]==3:break
                    lib.powergoal_demo_advance(held,1)
                timelines.append({'name':name,'input_held_mask':held,'updates':snap[0],'events':events,'last_external':snap[3],'external_actor':roster[5],
                    'outcome_id':snap[23],'outcome':('playing','goal','saved','out','external')[snap[23]],'match_state':snap[25],
                    'boundary_kind':'external_entry' if snap[3] else 'out_of_play_restart' if snap[23]==3 else 'camera_and_result_wait' if goal[24] and goal[8] else 'none',
                    'kickoffs_completed':roster[2],'contacts':snap[43],'shots':snap[1],'selection_changes':roster[6],
                    'aerial_events':aerial_events,'ground_events':ground_events,'reaction_events':reaction_events,'keeper_timeline':keeper_timeline,
                    'contact_events':contact_events,'contact_frames':contact_frames,
                    'high_ball_events':high_events,'high_ball_frames':high_frames,
                    'restart_timeline':restart_timeline,'restart_checkpoints':restart_checkpoints,'corner_frames':corner_frames,
                    'keeper_layer_checkpoints':keeper_layer_checkpoints,'goal_timeline':goal_timeline,
                    'state6_frames':state6_frames,'goal_checkpoints':goal_checkpoints,
                    'M15_prefix':prefix_checkpoint,'official_contact_frames':official_contact_frames})
                assert prefix_checkpoint is not None,(name,'did not reach the preserved M15 prefix')
                assert roster[2]==(2 if held==0 else 1),(name,'kickoff did not complete',events)
                assert snap[43]>0,(name,'no original fielder ball contact',events)
                assert snap[1]>0 and roster[6]>1,(name,'AI release or selection change absent',events)
                assert any(e[0]==16 and e[5]==0x6000 for e in events),(name,'kickoff release timing',events)
                assert any(e[0]==40 and e[2]==1 for e in events),(name,'kickoff completion timing',events)
                assert all(len(frames)>1 for frames in keeper_frames),(name,'keeper body remained frozen',keeper_frames)
                assert any(e['kind']=='begin' for e in aerial_events),(name,'aerial action never began')
                assert any(e['kind']=='claim' for e in aerial_events),(name,'aerial contact never claimed ball')
                assert any(e['kind']=='release' for e in aerial_events),(name,'aerial action never released ball')
                assert snap[3] not in (0x3225e,0x32266,0x3226e,0x32276),(name,'old aerial boundary remains')
                if held==0:
                    assert len([e for e in aerial_events if e['kind']=='complete'])>=2,(name,'aerial return did not resume AI',aerial_events)
                    assert [(e['tick'],e['kind']) for e in ground_events if e['tick']<2535]==[(954,'begin'),(993,'recovery'),(1007,'complete'),(1577,'begin'),(1579,'release'),(1616,'recovery'),(1630,'complete')],(name,ground_events)
                    assert next(e for e in ground_events if e['kind']=='complete')['next_phase']==0,(name,'ground action failed to resume AI in the same update')
                    assert [(e['tick'],e['kind']) for e in reaction_events if e['tick']<2535]==[(1580,'begin'),(1600,'landing'),(1613,'lying'),(1631,'getup'),(1666,'complete')],(name,reaction_events)
                    assert next(e for e in reaction_events if e['tick']==1666)['next_phase']==0,(name,'reaction failed to reset and resume AI in the same update')
                    assert (snap[0],snap[3],roster[5],snap[23],snap[25])==(5526,0x10296,0x412ec8,4,2),(name,'M16 second-goal boundary changed')
                    assert (snap[1],snap[43],roster[6])==(18,14,66),(name,'M16 neutral release/contact/selection totals changed')
                    previous_goal_state=prefix_checkpoint['goal']
                    assert tuple(previous_goal_state[i] for i in (1,2,3,4,6,8,10,24))==(1,2535,0x412fc8,0,21,0,0,0),(name,'M15 completed goal prefix changed')
                    at3000=goal_checkpoints['3000'];at3498=goal_checkpoints['3498']
                    assert at3000['snapshot'][1]==9 and at3000['snapshot'][43]==5,(name,'pre-goal release/contact counts changed')
                    assert at3000['roster_header'][6]==30 and not [e for e in contact_events if e['tick']<2535],(name,'pre-goal selection/contact timeline changed')
                    assert at3000['goal'][29:32]==[58,1,3] and at3498['goal'][29:32]==[111,2,0],(name,'real result queue/callback tasks changed')
                    assert at3498['roster_header'][2]==2 and at3498['camera'][15:17]==[1,1],(name,'actual settle/second kickoff completion missing')
                    assert goal_checkpoints['2534']['workram_sha256']=='b80a74885bcf38bef8a51364280ca01b221fe0002bd4fe385735da24719f7a1f',(name,'frozen M12 pre-goal RAM changed')
                    assert [(e['tick'],e['kind']) for e in high_events if e['tick']<2535]==[(2412,'begin'),(2424,'claim'),(2428,'release'),(2445,'landing'),(2451,'common_recovery'),(2497,'complete')],(name,high_events)
                    assert len([e for e in high_frames if e['tick']<2535])==85 and next(e for e in high_events if e['tick']==2497)['rts']=='0x32f2e',(name,'high-ball side-family yields/actual RTS')
                    assert high_frames[16]['graphic_id']==0x1157 and high_frames[20]['graphic_id']==0x1809,(name,'original height/scale image threshold')
                    marks={row['tick']:row for row in restart_checkpoints}
                    assert (marks[1938]['match_entry'],marks[1938]['match_wait'],marks[1938]['kind'],marks[1938]['out_tick'])==('0xd300',1,1,1938),(name,'matchtask must begin in the out frame')
                    assert (marks[1939]['actor'],marks[1939]['match_wait'],marks[1939]['sound_ids'])==('0x412ec8',30,[0x71]),(name,'corner selection/wait/sound')
                    assert (marks[1969]['pending_callbacks'],marks[1969]['actor_accepted'],marks[1969]['official_requested'],marks[1969]['official_accepted'])==(1,1,1,0),(name,'actual callback availability/order')
                    assert (marks[1970]['actor_entry'],marks[1970]['announcement_word'])==('0x10afe',0xfff5),(name,'real corner entry must be32 updates after out')
                    assert marks[2047]['actor_entry']=='0xe8da' and marks[2112]['announcement_word']==0,(name,'approach/announcement completion gate')
                    assert (marks[2113]['radius'],marks[2113]['timer_word'],marks[2113]['ready'],marks[2113]['indicator_count'])==(4,60,False,12),(name,'aim first interval')
                    assert (marks[2145]['radius'],marks[2145]['timer_word'],marks[2145]['ready'])==(128,60,True),(name,'original aim ramp/readiness')
                    assert (marks[2205]['actor_entry'],marks[2205]['timer_word'])==('0xea7e',0),(name,'AI corner timer/sequence entry')
                    assert (marks[2234]['match_state'],marks[2234]['shots'],marks[2234]['sound_ids'])==(0,6,[0x60]),(name,'original corner release')
                    assert marks[2236]['workers']==0 and marks[2270]['completed']==1 and not marks[2270]['active'],(name,'worker/actor real completion')
                    corner_prefix=[row for row in corner_frames if row['tick']<2535]
                    sequence=[row for row in corner_prefix if row['entry']=='0xea7e']
                    assert len(corner_prefix)==300 and len(sequence)==65 and sequence[0]['tick']==2205 and sequence[-1]['tick']==2269,(name,'corner action inserted or lost yields')
                    assert all(row['registered_callback']=='0x0' for row in corner_frames if row['tick']<2234),(name,'corner callback registered too soon')
                    assert all(row['registered_callback']=='0x168d6' for row in sequence if row['tick']>=2234),(name,'release did not restore original reaction callback')
                    transitions={(e['tick'],int(e['continuation'],16),e['state']) for e in keeper_timeline if e['actor']=='0x412dc8'}
                    assert {(1913,0x1cfd4,2),(1937,0x1cdb4,2)}<=transitions,(name,'jump/getup continuations changed',keeper_timeline)
                    jump=next(e for e in keeper_timeline if e['tick']==1913 and e['actor']=='0x412dc8')
                    assert jump['sound_ids']==[0x6f,0x89,0x6b],(name,'directed jump sound ordering changed',jump)
                else:
                    transitions={(e['tick'],int(e['continuation'],16),e['state']) for e in keeper_timeline if e['actor']=='0x412dc8'}
                    assert {(481,0x1cbea,2),(511,0x1cdb4,2),(538,0x1cddc,9),(546,0x1bfa8,1),
                        (572,0x1cbea,2),(602,0x1cdb4,2),(629,0x1cddc,9),
                        (642,0x1cce6,2),(656,0x1cce6,2),(672,0x1cecc,2),(737,0x0d01e60a,2),
                        (738,0x1e760,13),(1014,0x1eb5c,13),(1114,0x1bfa8,1)}<=transitions,(name,keeper_timeline)
                    assert any(e['kind']=='complete' for e in aerial_events),(name,'keeper path failed to let fielder finish')
                    assert any(e[0]==1103 and e[4]==0x4125c8 and e[7]==4 for e in events),(name,'post-dive release was not received')
                    assert [(e['tick'],e['kind']) for e in contact_events if e['tick']<2755]==[(1193,'begin'),(1197,'airborne'),(1207,'recovery'),(1213,'complete')],(name,contact_events)
                    start=contact_events[0]
                    assert (start['actor'],start['victim'],start['owner'])==('0x4133c8','0x4125c8','0x4133c8') and 0x6a in start['sound_ids'],(name,'contact callback/claim/sound changed',start)
                    assert next(e for e in contact_events if e['tick']==1213)['next_phase']==0,(name,'contact RTS failed to resume AI in the same update')
                    assert [e['height'] for e in contact_frames if e['phase']==2 and e['tick']<2755]==[7,12,16,19,20,19,17,14,9,2],(name,'original contact height curve changed',contact_frames)
                    assert len([e for e in contact_frames if e['tick']<2755])==20,(name,'contact action inserted or lost a yield')
                    assert [(e['tick'],e['kind']) for e in reaction_events if e['tick']<2755]==[(1194,'begin'),(1214,'landing'),(1227,'lying'),(1244,'getup'),(1279,'complete'),(2371,'begin'),(2391,'landing'),(2404,'lying'),(2421,'getup'),(2456,'complete')],(name,reaction_events)
                    assert reaction_events[0]['entry']=='0x16ab2' and next(e for e in reaction_events if e['tick']==2456)['next_phase']==0,(name,'forward victim entry/return changed',reaction_events)
                    assert (1656,0x1e384,13) in transitions,(name,'high-ball approach did not run')
                    assert (snap[0],snap[3],roster[5],snap[23],snap[25])==(8741,0x10118,0x412ec8,4,2),(name,'M16 held-input scorer boundary changed')
                    assert (snap[1],snap[43],roster[6])==(34,33,200),(name,'M16 held-input release/contact/selection totals changed')
                    assert (prefix_checkpoint['snapshot'][1],prefix_checkpoint['snapshot'][43],prefix_checkpoint['roster_header'][6])==(18,16,121),(name,'M15 moving-action prefix changed')
                    right_transitions={(e['tick'],int(e['continuation'],16),e['state']) for e in keeper_timeline if e['actor']=='0x4138c8'}
                    assert {(2360,0x1dae2,6),(2363,0x1dc02,6),(2364,0x1dcce,6),(2387,0x0501d914,6),
                        (2388,0x1da12,5),(2438,0x1e760,13),(2502,0x1ea2a,13),(2616,0x1bfa8,1)}<=right_transitions,(name,'state6 did not complete its real recovery/held/release')
                    assert reaction_events[5]['entry']=='0x16b66' and reaction_events[5]['actor']=='0x4125c8',(name,'state6 did not resume the actual opponent reaction')
                    assert [(e['tick'],e['kind']) for e in high_events if e['tick']<2755]==[(1702,'begin'),(1735,'landing'),(1744,'common_recovery'),(1788,'complete')],(name,high_events)
                    assert len([e for e in high_frames if e['tick']<2755])==86 and next(e for e in high_events if e['tick']==1788)['rts']=='0x32ed4' and not any(e['possessed'] for e in high_frames if e['tick']<2755),(name,'four-direction family no invented claim/release')
                    assert {(1713,0x1e520,13),(1714,0x1e5ac,13),(1743,0x1e60a,13),
                        (1744,0x1e7ea,13),(1983,0x1eb5c,13),(2020,0x1eb5c,13),(2120,0x1bfa8,1)}<=transitions,(name,'normal catch/held/release did not complete',keeper_timeline)
                assert max(row['height'] for row in high_frames if row['tick']<2755)==157 and len({(row['x'],row['y']) for row in high_frames if row['tick']<2755})==1,(name,'original vertical-only jump geometry')
                if snap[3]:
                    frozen=(bytes(C.string_at(lib.powergoal_demo_ram(),SIZE)),list(snap),list(roster),list(shadows),list(restart),list(goal),list(camera),list(official_layers))
                    lib.powergoal_demo_advance(held,8)
                    lib.powergoal_demo_snapshot(snap);lib.powergoal_demo_team_snapshot(roster);lib.powergoal_demo_shadow_snapshot(shadows)
                    lib.powergoal_demo_restart_snapshot(restart)
                    lib.powergoal_demo_goal_snapshot(goal);lib.powergoal_demo_camera_snapshot(camera)
                    lib.powergoal_demo_official_layers_snapshot(official_layers)
                    stable=list(snap);previous=frozen[1][:];stable[16]=previous[16]=0
                    assert (C.string_at(lib.powergoal_demo_ram(),SIZE),stable,list(roster),list(shadows),list(restart),list(goal),list(camera),list(official_layers))==(frozen[0],previous,*frozen[2:]),(name,'terminal continued after explicit boundary')
                    timelines[-1]['terminal_frozen_after_eight_updates']=True
                else:
                    timelines[-1]['terminal_frozen_after_eight_updates']=False
                    timelines[-1]['original_wait_preserved']=True
                keeper_display_checks.append({'name':name,'copied_intervals':display_cases,'clipped_body_intervals':clipped_cases,
                    'partially_clipped_body_intervals_after_M15_prefix':partially_clipped_cases,
                    'initial_original_lod2_frames':first_keeper_frames,'displayed_body_frames':[sorted(frames) for frames in keeper_frames],
                    'continuations':sorted(continuations),'live_ram_unchanged':True,'post_ram_equal_except_actor_projection_words':True,
                    'all_non_render_events_and_result_fields_equal':True})
            def checkpoint():
                lib.powergoal_demo_snapshot(snap);lib.powergoal_demo_team_snapshot(roster)
                lib.powergoal_demo_shadow_snapshot(shadows)
                lib.powergoal_demo_restart_snapshot(restart)
                lib.powergoal_demo_goal_snapshot(goal);lib.powergoal_demo_camera_snapshot(camera)
                lib.powergoal_demo_official_layers_snapshot(official_layers)
                values=list(snap);values[16]=0 #Sound IDs aggregate per host call.
                return C.string_at(lib.powergoal_demo_ram(),SIZE),values,list(roster),list(shadows),list(restart),list(goal),list(camera),list(official_layers)
            for held in (0,8):
                updates=5527 if held==0 else 8742
                lib.powergoal_demo_reset(4)
                for _ in range(updates):lib.powergoal_demo_advance(held,1)
                first=checkpoint()
                lib.powergoal_demo_reset(4);lib.powergoal_demo_advance(held,updates)
                assert first==checkpoint(),('batch equality',held)
                lib.powergoal_demo_reset(2);lib.powergoal_demo_advance(16,3)
                lib.powergoal_demo_reset(4)
                for _ in range(updates):lib.powergoal_demo_advance(held,1)
                assert first==checkpoint(),('reset replay equality',held)
                integration_checks.append({'held':held,'requested_updates':updates,'completed_updates':first[1][0],
                    'batch_equals_single_updates':True,'reset_after_other_mode_replays_exactly':True,
                    'comparison':'complete128KiB RAM and all seven public state/roster/shadow/restart/goal/camera/official-layer snapshots except sound event count aggregated per API call'})
        verify_source_snapshot(ROOT,source_hashes)
        result={'program_sha256':SHA,'status':'passed','original_instruction_cases':sum(counts.values()),'groups':dict(counts),
            'projection_branch_entries':dict(sorted(branches.items())),
            'comparison':['projection D0.l scale and D2.w/D3.w coordinates','projection makes no original Work RAM writes',
                'frame/RNG complete128KiB RAM outside4-byte return stack word','exact frame/RNG write addresses and widths',
                'ball goal relations complete128KiB RAM outside128 bounded call-stack bytes',
                'ground-action/recovery179f6/17388 image ID and render word at fixedLOD2, all byte facings plus raw word edges;4730 is an observed scaling boundary',
                'player reaction179f6/17a60/17388 image ID and render word at fixedLOD2;4716/4730 scaling and complete F3 render queues remain external'],
            'unpatched_original_instructions':True,'unexpected_original_writes':0,
            'integration_timelines':timelines,'integration_checks':integration_checks,'keeper_display_checks':keeper_display_checks,
            'keeper_display_comparison':'Host-only replay of the same pending keeper interval on disposable128KiB RAM; only actor+4c/+4e are opened for display. Complete post-RAM matches outside those4 bytes, all non-render events and continuation/result fields match, and live RAM is unchanged. Initial image is the exact normal LOD2 frame with current ball facing. These are native presentation checks, not additional original-instruction cases.',
            'arithmetic_only':args.arithmetic_only,
            'host_boundaries':['new formation kickoff scenario, not full original scheduler restoration','captured camera coefficients held fixed before first goal; then original saved task8/6 camera and actual task36 execute',
                'fixedLOD2 atlas rendering and host scaling; high-ball image selection includes the original full 45fa height-adjusted scale',
                'high-ball draw intervals compare actor4c/4e and visible54 scale to original45fa; clipped54 and50/52 stay unchanged',
                'first goal actor f570 passes original camera gate2619 and selects ff04; result tasks2c/2b finish and clear3179, all21 actual arrivals3314, automatic second kickoff release3474/reset3498; M15 neutral4277 and held85088 prefixes retain complete128KiB RAM byte-for-byte',
                'official/task24 uses actual70e0 registration, ordered contact writes and later-slot738a dispatch; the full contact reaction now completes. Neutral reaches second-goal scorer10296 after5526 complete updates, held8 passes31810 and reaches scorer10118 after8741; both terminal actor412ec8',
                'original208-int goal snapshot is preserved; independent8-int official overlay/ground-shadow transport participates in batch/reset/terminal equality; earlier corner callback retains actual acceptance0'],
            'sources_sha256':source_hashes,'sources_unchanged_during_run':True}
        args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(result,indent=2)+'\n')
        print(json.dumps({'status':'passed','original_instruction_cases':sum(counts.values()),'groups':dict(counts),
            'integration_timelines':[{k:v for k,v in t.items() if k!='events'} for t in timelines],
            'integration_checks':integration_checks,'keeper_display_checks':keeper_display_checks,'report':str(args.out)},indent=2))

if __name__=='__main__':main()
