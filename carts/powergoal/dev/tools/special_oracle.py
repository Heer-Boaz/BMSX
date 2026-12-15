"""14c0c BSR, actual relative selector, 15dc4 DBRA waits and RTS to 14c10.
Native comparisons stop at the two draw helper entries; guest projections
are checked separately after running those original helpers to F3 submission.
"""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import struct
import sys
from unicorn import UC_HOOK_CODE
from taito_football.reference_cpu import ActorMachine, RAM, SIZE, STACK, checkpoints
from study import REF, ROM

sys.path.insert(0,str(REF/'scripts'))
from validate_player import Events

ACTOR, BALL = 0x4125c8, 0x413b48
CASE_NAMES = ('held8','loss_on_resume_7')
FIELDS = ('flags','x','y','height','speed','moved_speed','heading','facing',
          'phase','impulse','ball_impulse','selection','kick_state','action_state',
          'ball_flags','ball_x','ball_y','ball_z','cache_x','cache_y','cache_zoom',
          'cache_y_sort','cache_scale','body','body_x','body_y','body_zoom',
          'shadow','shadow_x','shadow_y','shadow_zoom','sound','second_sound','boundary')


class State(C.Structure):
    _fields_=[('pc',C.c_uint32),('next_count',C.c_uint32),('height',C.c_uint16),('remaining',C.c_uint16)]


def run_case(rom, seed, name, lib=None):
    raw=bytearray(seed)
    if name=='loss_on_resume_7':
        struct.pack_into('>H',raw,ACTOR-RAM+0x5c,0xf8)
        struct.pack_into('>H',raw,ACTOR-RAM+0x90,0xa582)
        struct.pack_into('>H',raw,ACTOR-RAM+0x94,0x1234)
    m=ActorMachine(rom,raw,ACTOR)
    u,reg,w,l=m.cpu,m.reg,m.word,m.long
    seen,draws,sounds,trace=[],[],[],[]
    def hook(uc,pc,length,data):
        if pc in (0x974,0x14c10): uc.emu_stop()
        elif pc==0x15dc4:
            assert l(reg('A7'))==0x14c10 and w(ACTOR+0x60)==0
        elif pc==0x1886:
            sounds.append(w(reg('A7')+4));seen.append(('sound',sounds[-1]))
            m.put('PC',m.pop_return_pc())
        elif lib is not None and pc in (0x179c4,0x177fa):
            if pc==0x179c4:
                seen.append(('body',reg('A3'),reg('D5')&65535,w(ACTOR+6),w(ACTOR+8),w(ACTOR+10),w(ACTOR+0x5e)))
            else: seen.append(('shadow',reg('D5')&65535,w(ACTOR+6),w(ACTOR+8)))
            m.put('PC',m.pop_return_pc())
        elif pc in (0x31a0,0x3220):
            draws.append((pc,reg('D0'),reg('D2')&65535,reg('D3')&65535,reg('D4')&65535))
            m.put('PC',m.pop_return_pc())
    u.hook_add(UC_HOOK_CODE,hook)
    if lib is not None:
        native=(C.c_uint8*SIZE).from_buffer_copy(raw)
        prog=(C.c_uint8*len(rom)).from_buffer_copy(rom)
        q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
        s=State(pc=lib.powergoal_player_select_special(native,ACTOR,prog))
        assert s.pc==0x15dc4
    pc=0x14c0c
    for tick in range(1,44):
        if name=='loss_on_resume_7' and tick==7:
            # Directed inter-task input only. It is not labelled a naturally
            # observed steal, and the next 36 outputs are not supplied.
            u.mem_write(BALL,bytes([u.mem_read(BALL,1)[0]&127]))
            if lib is not None: native[BALL-RAM]&=127
        seen.clear();sounds.clear();draws.clear()
        u.emu_start(pc,0x100000,count=16000)
        end=reg('PC')
        if end==0x974:
            sp=reg('A7')
            assert sp==STACK-10 and l(sp)==0x15eb4 and w(sp+4)==1 and l(sp+6)==0x14c10
            assert reg('A3')==0x15d9c and reg('A4')==0x15eca+2*w(ACTOR+0x58)
            assert reg('D4')==w(ACTOR+10) and reg('D6')>>16==0xadba
            pc=m.pop_return_pc()
        else:
            assert end==0x14c10 and tick==43 and reg('A7')==STACK, (tick,hex(end))
            pc=end
        if lib is not None:
            e=lib.powergoal_player_special_tick(native,ACTOR,C.byref(s),prog,q14)
            expected=[('sound',v) for v in e.sound_commands[:e.sound_count]]
            if e.rendering:
                expected.extend([('body',e.render_table,e.pose_offset,e.render_x,e.render_y,s.height,e.render_facing),
                                 ('shadow',0,e.render_x,e.render_y)])
            assert seen==expected,(tick,seen,expected)
            assert bytes(native)==bytes(u.mem_read(RAM,SIZE)), (tick,'Work RAM')
            assert s.pc==pc and s.remaining==(reg('D6')&65535) and s.next_count==reg('A4')
        body=shadow=(-1,0,0,0)
        if draws:
            assert [d[0] for d in draws] in ([0x31a0,0x3220],[0x3220])
            for submission,*args in draws:
                if submission==0x31a0: body=tuple(args)
                else: shadow=tuple(args)
        row=[w(ACTOR+off) for off in (0,6,8,10,0x88,4,0x5c,0x5e,0x58,0x9a,0x9c,0x60,0x90,0x94)]
        row += [w(BALL+off) for off in (0,6,8,10)]
        row += [w(ACTOR+off) for off in (0x4c,0x4e,0x50,0x52)]+[l(ACTOR+0x54)]
        row += [*body,*shadow,*(sounds+[0,0])[:2],pc]
        assert len(row)==len(FIELDS)
        trace.append(row)
    return trace


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    rom=ROM.read_bytes()
    assert hashlib.sha256(rom).hexdigest()=='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
    seed=(REF/'captures/native-m19-boundaries/held8-at-boundary-workram.bin').read_bytes()
    assert hashlib.sha256(seed).hexdigest()=='41257e0bba0083814d94c2b37e1e666469ba7cec39eacb0492cd619ced63f42b'
    lib=C.CDLL(str(REF/'build/native/libpowergoal_preview.so'))
    ptr=C.POINTER(C.c_uint8)
    lib.powergoal_player_select_special.argtypes=[ptr,C.c_uint32,ptr]
    lib.powergoal_player_select_special.restype=C.c_uint32
    lib.powergoal_player_special_tick.argtypes=[ptr,C.c_uint32,C.POINTER(State),ptr,C.POINTER(C.c_int16)]
    lib.powergoal_player_special_tick.restype=Events
    results={}
    for name in CASE_NAMES:
        run_case(rom,seed,name,lib)
        trace=run_case(rom,seed,name)
        print(name,len(trace),'intervals including actual RTS; C/68020 complete Work RAM at renderer boundary;',
              'sprite submission checkpoints:',checkpoints(trace))
        results[name]=trace
    if args.output: args.output.write_text(json.dumps({'fields':FIELDS,'cases':results})+'\n')


if __name__=='__main__': main()
