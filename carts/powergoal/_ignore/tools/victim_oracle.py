"""Execute the user's 2.5O program, not the C translation or a saved output trace.

Two cuts of the same isolated actor slot: C exposes renderer calls; BLua32
implements those calls up to F3 sprite submission. Neither cut runs other tasks.
"""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import struct
import sys

from unicorn import Uc, UC_ARCH_M68K, UC_MODE_BIG_ENDIAN, UC_HOOK_CODE
from unicorn import m68k_const as k

REF = Path(__file__).resolve().parents[1] / 'reference'
sys.path.insert(0, str(REF / 'scripts'))
from validate_player_reaction import State, Events

RAM, SIZE, ACTOR, BALL, STACK = 0x400000, 0x20000, 0x412cc8, 0x413b48, 0x500800
SEED = REF / 'captures/native-m19-boundaries/neutral-at-boundary-workram.bin'
ROM = REF / 'build/pwrgoal/regions/maincpu.bin'
# Tick observation fields are deliberately domain values, never host addresses.
FIELDS = ('flags', 'x', 'y', 'height', 'speed', 'moved_speed', 'heading', 'facing',
          'phase', 'impulse', 'rise_pose', 'pending', 'ball_flags', 'ball_age', 'curve',
          'cache_x', 'cache_y', 'cache_zoom', 'cache_y_sort', 'cache_scale',
          'body', 'body_x', 'body_y', 'body_zoom', 'shadow', 'shadow_x', 'shadow_y',
          'shadow_zoom', 'sound', 'boundary')
CASES = ('neutral', 'owned_west', 'short_north')


def source_case(name):
    data = bytearray(SEED.read_bytes())
    if name != 'neutral':
        heading = 0x80 if name == 'owned_west' else 0xffc0
        struct.pack_into('>H', data, ACTOR-RAM+0x5c, heading)
        struct.pack_into('>H', data, 0x10090, 0)
        data[ACTOR-RAM+0x46] = 0 if name == 'owned_west' else 1
        if name == 'owned_west':
            data[BALL-RAM] = 0xfd
            data[ACTOR-RAM+1] |= 0x40
            data[BALL-RAM+0x82] = 0xff
            struct.pack_into('>H', data, BALL-RAM+0x3c, 99)
    return data


def run_case(rom, name, library=None):
    raw = source_case(name)
    u = Uc(UC_ARCH_M68K, UC_MODE_BIG_ENDIAN)
    u.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
    u.mem_map(0, len(rom))
    u.mem_write(0, rom)
    u.mem_map(RAM, SIZE)
    u.mem_write(RAM, bytes(raw))
    u.mem_map(STACK & ~0xfff, 0x1000)
    def reg(name): return u.reg_read(getattr(k, 'UC_M68K_REG_' + name))
    def put(name, value): u.reg_write(getattr(k, 'UC_M68K_REG_' + name), value)
    def w(addr): return int.from_bytes(u.mem_read(addr, 2), 'big')
    def l(addr): return int.from_bytes(u.mem_read(addr, 4), 'big')
    def call_return():
        sp = reg('A7')
        put('A7', sp + 4)
        return l(sp)

    put('SR', 0x2000)
    for i in range(8):
        put(f'D{i}', 0xadba1234)
    put('D1', 3)
    put('A2', ACTOR); put('A5', 0x410000); put('A7', STACK)
    # Start at the original call instruction sequence; do not repeat already-
    # applied dispatcher RAM writes on this at-boundary fixture.
    pc = 0x1693e
    events, draws, sounds, trace = [], [], [], []
    def hook(uc, pc, size, user):
        if pc == 0x16cfe:
            assert l(reg('A7')) == 0x16948
        if pc in (0x974, 0x14ba8):
            uc.emu_stop()
        elif pc == 0x1886:
            sounds.append(w(reg('A7')+4)); events.append(('sound', sounds[-1]))
            put('PC', call_return())
        elif pc == 0x2b288:
            events.append(('release',))
        elif library is not None and pc in (0x1717c, 0x17a3a, 0x17368, 0x177fa):
            if pc == 0x177fa:
                events.append(('shadow', reg('D5')&65535, w(ACTOR+6), w(ACTOR+8)))
            else:
                x, y = ((reg('D2')&65535, reg('D3')&65535) if pc == 0x17368 else
                        (w(ACTOR+6), w(ACTOR+8)))
                events.append(('body', pc, reg('A3'), reg('D5')&65535, x, y,
                               w(ACTOR+10) if pc == 0x1717c else 0, w(ACTOR+0x5e)))
            put('PC', call_return())
        elif pc in (0x31a0, 0x3220):
            draws.append((pc, reg('D0'), reg('D2')&65535, reg('D3')&65535, reg('D4')&65535))
            put('PC', call_return())
    u.hook_add(UC_HOOK_CODE, hook)
    if library is not None:
        native = (C.c_uint8*SIZE).from_buffer_copy(raw)
        program = (C.c_uint8*len(rom)).from_buffer_copy(rom)
        cosine = (C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
        state = State()
        library.powergoal_player_reaction_begin(C.byref(state), 0x16cfe)
    for tick in range(256):
        events.clear(); draws.clear(); sounds.clear()
        u.emu_start(pc, 0x100000, count=12000)
        end = reg('PC')
        assert end in (0x974, 0x14ba8), (tick,hex(end))
        boundary = end
        if end == 0x974:
            sp = reg('A7')
            assert w(sp+4) == 1
            boundary = l(sp)
            assert boundary in (0x16d7e,0x16c42,0x1734e)
            assert reg('D6') >> 16 == 0xadba
            if boundary == 0x16d7e:
                assert reg('A3') == 0x16cf6 and reg('A4') == 0x16d92 + 2*w(ACTOR+0x58)
                assert reg('D4') == w(ACTOR+10)
                assert l(sp+6) == 0x16948
            pc = call_return()
        if library is not None:
            e = library.powergoal_player_reaction_tick(native, ACTOR, C.byref(state), program, cosine)
            observed = [('release',)] if e.release_called else []
            observed.extend(('sound', x) for x in e.player.sound_commands[:e.player.sound_count])
            if e.player.rendering:
                p=e.player
                observed.append(('body',e.render_helper,p.render_table,p.pose_offset,p.render_x,p.render_y,e.render_height,p.render_facing))
            if e.shadow_requested:
                observed.append(('shadow',e.shadow_offset,e.player.render_x,e.player.render_y))
            assert events == observed, (tick,events,observed)
            assert bytes(native) == bytes(u.mem_read(RAM,SIZE)), (tick,'Work RAM')
            assert (bool(e.yielded),bool(e.finished)) == (end==0x974,end==0x14ba8)
            if e.finished: assert e.continuation == end
        if draws:
            assert [d[0] for d in draws] in ([0x31a0], [0x3220], [0x31a0,0x3220])
        body, shadow = ((-1,0,0,0),)*2
        for submission, *values in draws:
            if submission==0x31a0: body=tuple(values)
            else: shadow=tuple(values)
        row = [w(ACTOR+off) for off in (0,6,8,10,0x88,4,0x5c,0x5e,0x58,0x9a,0xa4,0x3c)]
        row += [w(BALL),w(BALL+0x3c),u.mem_read(BALL+0x82,1)[0]]
        row += [w(ACTOR+off) for off in (0x4c,0x4e,0x50,0x52)] + [l(ACTOR+0x54)]
        row += [*body,*shadow,*(sounds or [0]),boundary]
        assert len(row)==len(FIELDS)
        trace.append(row)
        if end == 0x14ba8:
            assert l(reg('A7')) == 0x16948
            return trace
    raise AssertionError('Actor did not reach player initialization')


def checkpoints(rows):
    digest=0x811c9dc5
    checks=[]
    for tick,row in enumerate(rows,1):
        for value in row:
            digest=((digest^value)*0x1000193)&0xffffffff
        if tick%16==0 or tick==len(rows): checks.append([tick,digest])
    return checks


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path)
    args=parser.parse_args()
    rom=ROM.read_bytes()
    assert hashlib.sha256(rom).hexdigest()=='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
    library=C.CDLL(str(REF/'build/native/libpowergoal_preview.so'))
    ptr=C.POINTER(C.c_uint8)
    library.powergoal_player_reaction_tick.argtypes=[ptr,C.c_uint32,C.POINTER(State),ptr,C.POINTER(C.c_int16)]
    library.powergoal_player_reaction_tick.restype=Events
    results={}
    for name in CASES:
        c=run_case(rom,name,library)
        original=run_case(rom,name)
        assert [x[-1] for x in c]==[x[-1] for x in original]
        print(name,len(original),'intervals including tail JMP; C/68020 complete Work RAM at renderer boundary; 68020 submission checkpoints:',checkpoints(original))
        results[name]=original
    if args.output: args.output.write_text(json.dumps({'fields':FIELDS,'cases':results})+'\n')


if __name__=='__main__': main()
