#!/usr/bin/env python3
"""M18: original MC68020 16142/17830/contact/foul versus portable C.

Only selected M17 boundary RAM/snapshot pairs and the supplied ROM are inputs.
Unknown CPU registers are varied, not borrowed from the inactive scorer.
Reports retain compact identities, counts and transitions; temporary full-RAM
MAME samples are compared and deleted, never added to the source package.
"""
import argparse
from collections import Counter
import ctypes as C
import hashlib
import json
import os
from pathlib import Path
import random
import re
import shutil
import struct
import subprocess
import tempfile

from validate_player import Events as PlayerEvents
from validation_provenance import source_snapshot, verify_source_snapshot

ROOT = Path(__file__).resolve().parents[1]
RAM, SIZE, STACK, RETURN = 0x400000, 0x20000, 0x417000, 0xff000
ACTOR, TARGET = 0x412ec8, 0x412cc8
SHA = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
NAMES = ('near_action', 'ai', 'keeper', 'keeper_animation', 'player',
         'ball_launch', 'ball_control', 'contact', 'geometry', 'movement')
CALLERS = {0x31638: 0x31644, 0x313bc: 0x313c8, 0x3148a: 0x31496}


class State(C.Structure):
    _fields_ = [(k, C.c_uint32) for k in
                ('entry', 'continuation', 'sequence', 'counts', 'd6', 'd7', 'd7_known_mask')]
    _fields_ += [('finished', C.c_uint8), ('reserved', C.c_uint8 * 3)]


class Callback(C.Structure):
    _fields_ = [('actor', C.c_uint32), ('id', C.c_uint16), ('reserved', C.c_uint16)]


class Event(C.Structure):
    _fields_ = [('kind', C.c_uint16), ('id', C.c_uint16), ('actor', C.c_uint32)]


class Result(C.Structure):
    _fields_ = [('player', PlayerEvents), ('continuation', C.c_uint32),
                ('render_helper', C.c_uint32), ('callback', Callback),
                ('event_count', C.c_uint16), ('original_result', C.c_uint16)]
    _fields_ += [(k, C.c_uint8) for k in ('yielded', 'finished', 'callback_requested', 'match_wake')]
    _fields_ += [('events', Event * 4)]


class Image(C.Structure):
    _fields_ = [(k, C.c_uint32) for k in ('external_entry', 'scale_for_conversion')]
    _fields_ += [(k, C.c_uint16) for k in
                ('body_graphic_id', 'body_render_word', 'shadow_graphic_id', 'shadow_render_word')]
    _fields_ += [('body_visible', C.c_uint8), ('shadow_requested', C.c_uint8)]


class Choice(C.Structure):
    _fields_ = [('entry', C.c_uint32)] + [(k, C.c_uint16) for k in ('d0', 'd1', 'd2', 'reserved')]


def sha(b): return hashlib.sha256(b).hexdigest()
def buf(b): return (C.c_uint8 * len(b)).from_buffer_copy(b)
def w16(b, a, v): struct.pack_into('>H', b, a - RAM, v & 65535)
def w32(b, a, v): struct.pack_into('>I', b, a - RAM, v & 0xffffffff)
def r16(b, a): return struct.unpack_from('>H', b, a - RAM)[0]
def r32(b, a): return struct.unpack_from('>I', b, a - RAM)[0]


def expected(out):
    events = []
    for event in out.events[:out.event_count]:
        if event.kind == 1: events.append(('callback', event.actor, event.id))
        elif event.kind == 2: events.append(('wake', event.id))
        elif event.kind == 3: events.append(('sound', event.id))
        elif event.kind == 4:
            p = out.player
            events.append(('render', out.render_helper, p.render_table, p.pose_offset,
                           p.render_x, p.render_y, p.render_facing))
        else: raise AssertionError(('event kind', event.kind))
    return events


def maps(rom):
    def ranges(items):
        return [{'start': hex(a), 'end_exclusive': hex(b), 'sha256': sha(rom[a:b])} for a, b in items]
    def tables(items):
        return [dict(ranges([(a, b)])[0], width=w, meaning=m, bytes_hex=rom[a:b].hex(),
                     values=list(struct.unpack('>'+('H' if w==2 else 'I')*((b-a)//w),rom[a:b]))) for a, b, w, m in items]
    specs = [
        ('powergoal_near_action_begin', [], [], 'host-adapter', [], [], [],
         'Native continuation storage; incoming D7.high remains explicit and known-mask tracked.'),
        ('powergoal_near_action_tick', [0x16142, 0x17830, 0x15510, 0x1556c, 0x2c7ba],
         [(0x16142, 0x1619e), (0x17830, 0x178c8), (0x15510, 0x15564), (0x1556c, 0x155c4), (0x2c7ba, 0x2c7de)],
         'coroutine', ['append', 'team_contact', 'render', 'idle'],
         [(0x1619e, 0x161a8, 2, 'DBRA counts 2,3,10,2,ffff'),
          (0x161a8, 0x161b2, 2, 'Pose offsets 0,1,2,1,ffff'),
          (0x15500, 0x15510, 2, 'Two four-word idle LOD base tables'),
          (0x15564, 0x1556c, 2, 'Alternate four-word idle LOD bases')],
         ['complete_action_intervals', 'M17_boundary_caller_intervals', 'caller_prefix'],
         '21 main draws and7 idle draws; contact after phase2 waits. 1619c RTS vs14ba8 direct reset. Caller3035e MOVEQ0 then caller RTS executes without an extra yield.'),
        ('powergoal_near_action_contact', [0x51ce], [(0x51ce, 0x5250), (0x2062, 0x208a)],
         'helper', ['component'], [(0x228a,0x248a,2,'256 signed Q14 cosine words used by2062')], ['contact_widths_and_guards'],
         '51ce uses521a rectangle without51b6 height/owner gates. Target bit5 rejects; facing, pending reaction, attacker pointer and callback preserve original widths.'),
        ('powergoal_near_action_foul', [0x7d98, 0x7d64, 0x5514],
         [(0x7d64, 0x7eaa), (0x5514, 0x5530), (0x1fbe, 0x1fd2)], 'helper', ['penalty_area', 'random_word'], [],
         ['foul_guards_geometry_penalty_rng'],
         'Original viewport/world/referee-angle/distance checks, team-conditioned RNG, penalty flags and match-state3/wake21. Calls existing exact4ea8 geometry.'),
        ('powergoal_near_action_images', [0x17188], [(0x17188, 0x171e8)],
         'render-boundary', [], [(0x1613a, 0x16142, 2, 'Four image bases09d6,1271,1271,18ea')],
         ['image_lod_scale_clip_and_cache'],
         'Ground4580 projection; no facing addition or shadow. NonzeroLOD and rawscale<20000 select word3. Cache effects checked against explicit renderer boundary inputs.')]
    blocks = {
        'powergoal_near_action_tick': [
            (0x16142,0x1616e,'case 0x16142:','Set two BYTE flags, zero speed, height1, facing copy and exact sequence/count pointers; MOVEQ3 defines full D6.'),
            (0x17830,0x17850,'case 0x1783a:','Clear hit WORD; read DBRA count; pose plus3 for a nonzero full facing WORD; preserve D4-D6/A1/A3-A4 around17188.'),
            (0x17850,0x178b6,'case 0x17858:','Real974 wait/resume before phase2 contact; callback, owner-team timer, foul test and sound6c stay ordered.'),
            (0x178b6,0x178c8,'word(&s->d7,(uint16_t)(s->d7-1u));','WORD DBRA preserves high D7; advance pose/count cursors only when lowWORD becomesffff; negative count ends helper.'),
            (0x1616e,0x1619e,'case 0x15560:case 0x155c0:','Seven direct idle-helper yields, final possible foul test, clear flags/height and actualRTS1619c versus reset14ba8.'),
            (0x15510,0x15564,'static void idle(','Signed idle timer and special actor IDs select15500/15508; actualyield resumes15560.'),
            (0x1556c,0x155c4,'if((a[0xb0]&128u)||sw(timer)<0xe0){','Alternate idle bit/timer and BYTE animation toggles select15564; actualyield resumes155c0.'),
            (0x2c7ba,0x2c7de,'static void team_contact(','Opposite team by actor side; timer WORD arithmetic, only lowBYTE stored toteam+6c.')],
        'powergoal_near_action_contact': [
            (0x51ce,0x51f2,'if(!(kind&0x8000u)){','51ce omits51b6 height/owner gate; targetbit5 rejects; sign ofkindWORD controls facing writes.'),
            (0x51f2,0x521a,'w16(o,(uint16_t)(r16(o)|0xc000u));','Target flags, original32bit BSET index then WORD pending-store, attackerpointer and callback ID.'),
            (0x521a,0x5250,'uint8_t angle=','Nearestindex signed guard; Q14 rectangle uses unsigned WORD bounds and original<= equality.'),
            (0x2062,0x208a,'static uint16_t component(','Signed Q14 multiplication followed by wrapping ASL.L2/SWAP; lowbyte angle index.')],
        'powergoal_near_action_foul': [
            (0x7d64,0x7d94,'static int penalty_area(','Original borrow flags select inside penalty rectangle.'),
            (0x7d94,0x7d98,'powergoal_near_action_events out={0};out.original_result=0xffff;','Rejected foul helper returnsMOVEQ-1.'),
            (0x7d98,0x7e3c,'if(r16(r+0x10090)','Match/replay/ball/actor guards; target/referee viewport and world bounds; exact4ea8 scratch write, signed distance and signed BYTE angular window.'),
            (0x7e3c,0x7e7a,'if((at(r,r32(a+0x66))[0x5f]&16u)','Memory-indirect teamflag controls real RNG step; penalty flag bytes derive side xor attacker X highbyte.'),
            (0x7e7a,0x7eaa,'w32(r+0x10140','Controller provenance, attacker/victim pointers and victim XY then state3 through5514.'),
            (0x5514,0x5530,'w16(r+0x106ea,0);','Clear match substate, publishstate3 before wake21, returnfullMOVEQ0.'),
            (0x1fbe,0x1fd2,'static uint16_t random_word(','Exact XOR9630/SUB6553/ROL.W2 update of40e860.')],
        'powergoal_near_action_images': [
            (0x17188,0x171c6,'if((uint16_t)(x+224u)','Ground projection and unsignedclip; nonzeroLOD+smallrawscale selects fourthbase and doubles conversion scale.'),
            (0x171c6,0x171e8,'out.body_graphic_id=','Visible31a0 argument uses full actor renderword and plainbase+pose. MOVEMcache+4c/+4e/+50 also executes when clipped; +52/+54 arevisible-only.')]
    }
    boundaries = {'powergoal_near_action_begin':[], 'powergoal_near_action_tick':['0x974','0x17188','0x179d0','0x14ba8'],
                  'powergoal_near_action_contact':['0xb8a'], 'powergoal_near_action_foul':['0xaee'],
                  'powergoal_near_action_images':['0x4580','0x4730','0x31a0']}
    block_functions={0x15510:'idle',0x1556c:'idle',0x2c7ba:'team_contact',
                     0x2062:'component',0x7d64:'penalty_area',0x1fbe:'random_word'}
    result = []
    for name, entries, spans, role, aliases, data, groups, notes in specs:
        result.append(dict(c_source='logic/recovered_near_action.c', header='logic/recovered_near_action.h',
            validation_report='build/pwrgoal/near-action/validation.json', c_function=name,
            title=notes.split('.')[0], entries=list(map(hex, entries)), code_ranges=ranges(spans),
            role=role, aliases=aliases, tables=tables(data), validation_groups=groups,
            notes=notes, external_boundaries=boundaries[name],
            asm_c_blocks=[dict(ranges([(a,b)])[0],c_source='logic/recovered_near_action.c',
                c_function=block_functions.get(a,name),c_anchor=anchor,meaning=meaning,opcode_bytes_hex=rom[a:b].hex())
                for a,b,anchor,meaning in blocks.get(name,[])]))
    return dict(program_sha256=SHA, address_units='Original MC68020 byte addresses; endpoints exclusive.', routines=result)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out', type=Path, default=ROOT / 'build/pwrgoal/near-action/validation.json')
    ap.add_argument('--quick', action='store_true')
    ap.add_argument('--skip-mame', action='store_true')
    ap.add_argument('--mame', default=str(ROOT / 'scripts/mame_headless.sh'))
    args = ap.parse_args()
    import unicorn as U
    from unicorn import m68k_const as K
    rom = (ROOT / 'build/pwrgoal/regions/maincpu.bin').read_bytes()
    assert len(rom) == 0x100000 and sha(rom) == SHA
    p = buf(rom)
    q14 = (C.c_int16 * 256)(*struct.unpack_from('>256h', rom, 0x228a))
    q15 = (C.c_int16 * 256)(*struct.unpack_from('>256h', rom, 0x208a))
    fixtures, inputs = {}, []
    for moment in ('before-next-attempt', 'at-boundary'):
        stem = ROOT / f'captures/native-m17-boundaries/neutral-{moment}'
        raw = Path(str(stem) + '-workram.bin').read_bytes()
        snap = json.loads(Path(str(stem) + '-snapshot.json').read_text())
        assert len(raw) == SIZE and snap['tick'] == 6827
        fixtures[moment] = raw
        for suffix in ('-workram.bin', '-snapshot.json'):
            path = Path(str(stem) + suffix)
            inputs.append(dict(path=str(path.relative_to(ROOT)), bytes=path.stat().st_size, sha256=sha(path.read_bytes())))
    base = fixtures['at-boundary']
    source_files = [ROOT / f'logic/recovered_{name}.c' for name in NAMES]
    hashes = source_snapshot(ROOT, source_files, __file__, additional=[ROOT / 'scripts/validate_player.py'])
    rng = random.Random(0x9516142)
    counts, instructions, memory_writes, event_counts, branches = (Counter() for _ in range(5))
    digests, chains, mame_cases = {}, [], []
    u = U.Uc(U.UC_ARCH_M68K, U.UC_MODE_BIG_ENDIAN)
    u.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    u.mem_map(0, len(rom)); u.mem_write(0, rom); u.mem_map(RAM, SIZE)
    for pc in (0x17188, 0x179d0, 0xb8a, 0x1886, 0xaee): u.mem_write(pc, bytes.fromhex('4e75'))
    stops, events, writes, visits = set(), [], [], []
    instruction_count = 0
    watch = {0x1787a, 0x17890, 0x1789e, 0x16182, 0x1619c, 0x14ba8,
             0x7e48, 0x7e54, 0x7e62, 0x7e84, 0x5514, 0x3035e, *CALLERS.values()}
    def reg(n): return u.reg_read(getattr(K, 'UC_M68K_REG_' + n))
    def wr(n, v): u.reg_write(getattr(K, 'UC_M68K_REG_' + n), v & 0xffffffff)
    def gw(a): return int.from_bytes(u.mem_read(a, 2), 'big')
    def gl(a): return int.from_bytes(u.mem_read(a, 4), 'big')
    def hook(uc, pc, size, user):
        nonlocal instruction_count
        if pc in stops: uc.emu_stop(); return
        instruction_count += 1
        if pc in watch: branches[hex(pc)] += 1; visits.append(pc)
        if pc in (0x17188, 0x179d0):
            a = reg('A2')
            events.append(('render', pc, reg('A3'), reg('D5') & 65535, gw(a+6), gw(a+8), gw(a+0x5e)))
        elif pc == 0xb8a: events.append(('callback', reg('A0'), gw(reg('A7')+4)))
        elif pc == 0x1886: events.append(('sound', gw(reg('A7')+4)))
        elif pc == 0xaee: events.append(('wake', gw(reg('A7')+4)))
    def memory(uc, access, a, n, value, user):
        assert RAM <= a and a+n <= RAM+SIZE, ('out-of-RAM write', hex(a), n)
        writes.append((a, n))
    u.hook_add(U.UC_HOOK_CODE, hook); u.hook_add(U.UC_HOOK_MEM_WRITE, memory)
    def setup(raw, pc, overrides=None, register_values=None):
        u.mem_write(RAM, bytes(raw)); wr('SR', 0x2000)
        values = {f'D{i}': rng.getrandbits(32) for i in range(8)}
        values.update({f'A{i}': rng.randrange(0, 0x100000) & ~1 for i in range(7)})
        values.update(A2=ACTOR, A5=0x410000, A6=STACK, A7=STACK, PC=pc)
        if register_values: values.update(register_values)
        if overrides: values.update(overrides)
        for name, value in values.items(): wr(name, value)
        u.mem_write(STACK, RETURN.to_bytes(4, 'big'))
        return values
    def run(pc, stopset):
        nonlocal instruction_count
        events.clear(); writes.clear(); visits.clear(); instruction_count = 0
        stops.clear(); stops.update(stopset)
        u.emu_start(pc, RETURN, count=100000)
        assert reg('PC') in stops, ('endpoint', hex(reg('PC')), hex(pc))
        return reg('PC')
    def compare(group, native, expected_events):
        actual = bytes(u.mem_read(RAM, SIZE)); wanted = bytearray(native)
        # Only synthetic stack/return bytes are ignored; both actors, global
        # referee/penalty/team/RNG/match fields and unchanged RAM are compared.
        wanted[STACK-RAM-512:STACK-RAM+16] = actual[STACK-RAM-512:STACK-RAM+16]
        if actual != wanted:
            diff = [(hex(i+RAM), wanted[i], actual[i]) for i in range(SIZE) if wanted[i] != actual[i]]
            raise AssertionError((group, counts[group], 'RAM', diff[:30], hex(reg('PC'))))
        assert list(expected_events) == events, (group, counts[group], 'events', expected_events, events)
        counts[group] += 1; instructions[group] += instruction_count
        memory_writes[group] += len(writes); event_counts[group] += len(events)
        digest = digests.setdefault(group, hashlib.sha256())
        digest.update(actual[:STACK-RAM-512]); digest.update(actual[STACK-RAM+16:])
        digest.update(json.dumps(events, separators=(',', ':')).encode())
    def initial():
        raw = bytearray(base)
        for a, side, team in ((ACTOR, 1, 0x413a48), (TARGET, 0, 0x4139c8)):
            raw[a-RAM:a-RAM+256] = bytes(256)
            raw[a-RAM] = side; w16(raw, a+0x22, 15 if a == ACTOR else 9)
            w16(raw, a+6, 0); w16(raw, a+8, 4096); w16(raw, a+0x6e, 0xffff)
            w32(raw, a+0x66, team); raw[team+0x5f-RAM] = 0
        w16(raw, ACTOR+0x78, 9); w32(raw, ACTOR+0x7a, TARGET)
        w16(raw, ACTOR+0x7e, 0); w16(raw, ACTOR+0x80, 224)
        w16(raw, 0x410090, 0); w16(raw, 0x410126, 0); raw[0x10150] = 0
        raw[0x13b48] = 0; w16(raw, 0x413af0, 0); w16(raw, 0x413af2, 0)
        w16(raw, 0x413ace, -256); w16(raw, 0x413ad0, 4096); raw[0x13af5] = 0
        w16(raw, 0x40e860, 0x1234)
        return raw

    with tempfile.TemporaryDirectory(prefix='powergoal-near-') as td:
        so = Path(td)/'near.so'
        subprocess.run(['cc', '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-shared', '-fPIC',
                        *map(str, source_files), '-o', str(so)], check=True)
        lib = C.CDLL(str(so)); ptr = C.POINTER(C.c_uint8); table = C.POINTER(C.c_int16)
        lib.powergoal_near_action_begin.argtypes = [C.POINTER(State), C.c_uint32, C.c_uint32, C.c_uint32]
        lib.powergoal_near_action_tick.argtypes = [ptr, C.c_uint32, C.POINTER(State), ptr, table, table]
        lib.powergoal_near_action_tick.restype = Result
        lib.powergoal_near_action_contact.argtypes = [ptr, C.c_uint32, *([C.c_uint16]*4), table]
        lib.powergoal_near_action_contact.restype = Result
        lib.powergoal_near_action_foul.argtypes = [ptr, C.c_uint32, C.c_uint32, ptr, table]
        lib.powergoal_near_action_foul.restype = Result
        lib.powergoal_near_action_images.argtypes = [ptr, ptr, C.c_uint16, C.c_uint16, C.c_uint32, C.c_uint16, C.c_uint16]
        lib.powergoal_near_action_images.restype = Image
        lib.powergoal_ai_near_action.argtypes = [ptr, C.c_uint32, ptr, C.c_uint16, C.c_uint16]
        lib.powergoal_ai_near_action.restype = Choice

        for i in range(128 if args.quick else 2048):
            raw = initial(); kind = rng.choice((3, 0, 15, 16, 31, 32, 0x8003, 0xffff))
            forward, hx, hy = rng.choice(((224,224,160), (0,0,0), (0xffff,0x8000,0x8000)))
            facing = rng.getrandbits(16); w16(raw, ACTOR+0x5e, facing)
            w16(raw, ACTOR+0x78, rng.choice((0,1,0x7fff,0x8000,0xffff)))
            w16(raw, ACTOR+0x7e, facing+rng.choice((0,1,63,64,127,128,255)))
            w16(raw, ACTOR+0x80, rng.choice((0,1,159,160,223,224,448,449,0x8000,0xffff)))
            raw[TARGET+1-RAM] = rng.choice((0,0x20,0x40,0x60))
            w16(raw, TARGET+10, rng.getrandbits(16)); w16(raw, TARGET+0x3c, rng.getrandbits(16))
            n = buf(raw); out = lib.powergoal_near_action_contact(n, ACTOR, kind, forward, hx, hy, q14)
            setup(raw, 0x51ce, dict(D0=rng.getrandbits(16)<<16|kind, D1=forward, D2=hx, D3=hy))
            run(0x51ce, {RETURN}); compare('contact_widths_and_guards', n, expected(out))
            assert (reg('D0')&65535) == out.original_result

        # One exact guard changed at a time, including signed/unsigned edges.
        edits = [(None, None, None)]
        for address, width, values in (
            (0x410090,2,(0,1,0x8000,0xffff)), (0x410126,2,(0,1,0x100,0x8000)),
            (0x413b48,1,(0,1,2,0x80)), (ACTOR+1,1,(0,0x20,0x40,0x60)),
            (TARGET+0x4c,2,(-193,-192,-191,191,192,0x7fff)),
            (TARGET+0x4e,2,(-81,-80,-79,255,256,0x7fff)),
            (0x413af0,2,(-193,-192,-191,191,192)),
            (0x413af2,2,(-65,-64,-63,255,256)),
            (0x410150,1,(0,1,128)),
            (TARGET+6,2,(-7169,-7168,-7167,-6144,-5121,-5120,-1,0,5119,5120,6144,7167,7168)),
            (TARGET+8,2,(639,640,641,1791,1792,4096,6399,6400,7551,7552)),
            (0x413af5,1,(0,1,71,72,73,183,184,185,255)),
            (ACTOR+0x6e,2,(0,1,0x7fff,0x8000,0xffff))):
            edits += [(address, width, v) for v in values]
        for side in (0,1):
            for xsign in (0,0x80):
                for address, width, value in edits:
                    raw = initial(); raw[ACTOR-RAM] = side; raw[ACTOR+6-RAM] = xsign
                    w32(raw, ACTOR+0x6a, 0x412012)
                    if address is not None:
                        if width == 1: raw[address-RAM] = value&255
                        else: w16(raw,address,value)
                    n=buf(raw);out=lib.powergoal_near_action_foul(n,ACTOR,TARGET,p,q15)
                    setup(raw,0x7d98,dict(A3=TARGET));run(0x7d98,{RETURN})
                    compare('foul_guards_geometry_penalty_rng',n,expected(out))
                    assert (reg('D0')&65535)==out.original_result
        for i in range(64 if args.quick else 1024):
            raw=initial(); raw[0x13aa7]=16 if i%2 else 0
            seed=rng.getrandbits(16);w16(raw,0x40e860,seed)
            x=rng.choice((-7000,-6144,-5120,-1,0,5120,6144,7000));y=rng.choice((640,1792,4096,6399,7551))
            w16(raw,TARGET+6,x);w16(raw,TARGET+8,y)
            w16(raw,0x413ace,x-rng.choice((0,1,255,256,1535,1536,1537)))
            w16(raw,0x413ad0,y);raw[0x13af5]=rng.choice((0,0,0,71,72,184,185))
            n=buf(raw);out=lib.powergoal_near_action_foul(n,ACTOR,TARGET,p,q15)
            setup(raw,0x7d98,dict(A3=TARGET));run(0x7d98,{RETURN})
            compare('foul_guards_geometry_penalty_rng',n,expected(out));assert(reg('D0')&65535)==out.original_result
        print('Near-action contact/foul helpers:',sum(counts.values()),flush=True)

        def chain(raw,label,caller=0x16142,keep=False,mame=False,late=None):
            values=setup(raw,caller,dict(SR=0x2004) if caller==0x14db8 else None)
            outer_return=0x14c4c if caller==0x14db8 else RETURN
            if caller==0x14db8:u.mem_write(STACK,outer_return.to_bytes(4,'big'))
            n=buf(raw);s=State();lib.powergoal_near_action_begin(C.byref(s),0x16142,values['D7'],0)
            prefix=[]
            if caller in CALLERS:
                choice=lib.powergoal_ai_near_action(n,ACTOR,p,r16(raw,ACTOR+0x7e),r16(raw,ACTOR+0x80))
                assert choice.entry==0x16142,(label,'wrong selected entry',hex(choice.entry))
                run(caller,{0x16142});compare('caller_prefix',n,[])
                assert gl(reg('A7'))==0x3035e and gl(reg('A7')+4)==CALLERS[caller]
                assert (reg('D1')&65535)==r16(raw,ACTOR+0x80)>>8
                prefix=[0x3035e,CALLERS[caller]];pc=0x16142
            else:pc=caller
            observed=[];poses=Counter();sound_ticks=[];wake_ticks=[];callback_ticks=[]
            for tick in range(40):
                if late and tick==late[0]:
                    address,value=late[1:];w16(n,address,value);u.mem_write(address,(value&65535).to_bytes(2,'big'))
                out=lib.powergoal_near_action_tick(n,ACTOR,C.byref(s),p,q14,q15)
                assert not out.player.external_entry,(label,tick,hex(out.player.external_entry))
                end=run(pc,{0x974,outer_return,0x14ba8})
                assert end==(0x974 if out.yielded else 0x14ba8 if out.continuation==0x14ba8 else outer_return),(label,tick,hex(end),hex(out.continuation))
                group='M17_boundary_caller_intervals' if label.startswith('M17_') else 'complete_action_intervals'
                compare(group,n,expected(out))
                assert reg('D6')==s.d6 and reg('D7')==s.d7,(label,tick,'live D6/D7',hex(reg('D6')),hex(s.d6),hex(reg('D7')),hex(s.d7))
                assert s.d7_known_mask==0xffff
                if out.player.rendering:poses[f'{out.render_helper:x}:{out.player.render_table:x}:{out.player.pose_offset:x}']+=1
                if out.player.sound_count:sound_ticks.append(tick+1)
                if out.match_wake:wake_ticks.append(tick+1)
                if out.callback_requested:callback_ticks.append(tick+1)
                observed.append(dict(ram=bytes(n),events=expected(out),pc=end,d6=s.d6,d7=s.d7))
                if not out.yielded:
                    assert tick==28 and out.finished and s.d6==0xffff and (s.d7&65535)==0xffff
                    if end==outer_return:
                        assert reg('A7')==STACK+4
                        if caller in CALLERS:
                            assert reg('D0')==0 and 0x3035e in visits and CALLERS[caller] in visits
                    if keep:chains.append(dict(label=label,caller=hex(caller),nested_returns=list(map(hex,prefix)),intervals=29,
                        yields=28,poses=dict(poses),sound_intervals=sound_ticks,wake_intervals=wake_ticks,
                        callback_intervals=callback_ticks,continuation=hex(out.continuation),original_endpoint=hex(end),
                        final_d6=hex(s.d6),final_d7=hex(s.d7),incoming_d7=hex(values['D7']),d7_known_mask=hex(s.d7_known_mask)))
                    if mame:mame_cases.append(dict(label=label,raw=bytes(raw),registers=values,caller=caller,observed=observed))
                    return
                sp=reg('A7');assert gw(sp+4)==1
                pc=gl(sp);assert pc==s.continuation,(label,tick,'resume',hex(pc),hex(s.continuation))
                wr('A7',sp+4)
            raise AssertionError(('never completed',label))

        for face in ((0,0x100) if args.quick else (0,1,32,128,255,0x100,0x8000,0xffff)):
            for reset in (0,1):
                for mode in ('miss','hit_air','owner_contact','foul','late_hit','late_foul'):
                    raw=initial();w16(raw,ACTOR+0x5c,face);w16(raw,ACTOR+0x7e,face)
                    raw[ACTOR+0x9e-RAM]=reset
                    raw[0x10150]=0 if mode=='foul' else 1
                    if mode in ('miss','late_hit'):w16(raw,ACTOR+0x80,1000)
                    if mode=='hit_air':w16(raw,TARGET+10,0x200)
                    if mode=='owner_contact':raw[TARGET+1-RAM]|=64
                    w16(raw,ACTOR+0xb0,rng.choice((0,0xdf,0xe0,0x15f,0x160,0x180,0x181,0x8000,0xffff)))
                    raw[ACTOR+0xaa-RAM]=rng.choice((0,8,0xff));raw[ACTOR+0xab-RAM]=rng.choice((0,1,18,0xff))
                    late=(12,ACTOR+0x80,224) if mode=='late_hit' else (24,0x410150,0) if mode=='late_foul' else None
                    chain(raw,mode,keep=face==0 and reset==0,late=late)
        # All three real MOVEM.W ->30336 ->indirectJSR paths; no caller word
        # payload is mistaken for physical post-LSR D1. Both M17 input moments
        # are replayed as caller-local fixtures, not a natural whole scheduler.
        for moment,raw in fixtures.items():
            for caller in CALLERS:
                for variant in range(2 if args.quick else 8):
                    chain(raw,'M17_'+moment,caller,keep=variant==0,mame=moment=='at-boundary' and caller==0x31638 and variant==0)
        for caller in (*CALLERS,0x14db8):
            for reset in (0,1):
                raw=initial();raw[ACTOR+0x9e-RAM]=reset
                chain(raw,'directed_foul_caller',caller,keep=True,mame=caller==0x313bc and not reset)
        print('Near-action full caller coroutines:',sum(counts.values()),flush=True)

        # Separate real17188 body. Projection and scale conversion supply
        # explicit data; the unmodified visibility/base/cache/queue argument
        # instructions execute. No visual cache exclusions in this comparison.
        v=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);v.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
        v.mem_map(0,len(rom));v.mem_write(0,rom);v.mem_map(RAM,SIZE)
        for address in (0x4580,0x4730,0x31a0):v.mem_write(address,bytes.fromhex('4e75'))
        projected=(0,0,0);draw=0;sort=0;image_events=[]
        def vr(n):return v.reg_read(getattr(K,'UC_M68K_REG_'+n))
        def vw(n,value):v.reg_write(getattr(K,'UC_M68K_REG_'+n),value&0xffffffff)
        def vh(uc,pc,size,user):
            if pc==0x4580:
                scale,x,y=projected;vw('D0',scale);vw('D2',x);vw('D3',y);vw('D4',draw);vw('A0',sort)
            elif pc==0x4730:image_events.append(('scale',vr('D0')));vw('D4',draw);vw('A0',sort)
            elif pc==0x31a0:image_events.append(('sprite',vr('D0'),vr('D2')&65535,vr('D3')&65535,vr('D4')&65535,vr('A0')&65535))
        v.hook_add(U.UC_HOOK_CODE,vh)
        coords=((0,0),(0xff20,0xff80),(223,255),(224,0),(0xff1f,0),(0,256),(0,0xff7f),(0x7fff,0xffff))
        for lod in range(3):
            for scale in (0,1,0x1ffff,0x20000,0x20001,0xffffffff):
                for x,y in coords:
                    for pose in ((0,5) if args.quick else (0,1,2,3,4,5,0xffff)):
                        raw=initial();w16(raw,ACTOR+0x20,rng.getrandbits(16));w16(raw,0x40fc48,lod)
                        projected=(scale,x,y);draw=rng.getrandbits(32);sort=rng.getrandbits(32)
                        image=lib.powergoal_near_action_images(buf(raw[ACTOR-RAM:ACTOR-RAM+256]),p,pose,lod,scale,x,y)
                        v.mem_write(RAM,bytes(raw));vw('SR',0x2000)
                        for k,val in dict(A2=ACTOR,A3=0x1613a,A5=0x410000,A7=STACK,D5=0x84710000|pose).items():vw(k,val)
                        v.mem_write(STACK,RETURN.to_bytes(4,'big'));image_events.clear()
                        v.emu_start(0x17188,RETURN,count=1000);assert vr('PC')==RETURN
                        wanted=bytearray(raw);w16(wanted,ACTOR+0x4c,x);w16(wanted,ACTOR+0x4e,y);w16(wanted,ACTOR+0x50,draw)
                        ee=[]
                        if image.body_visible:
                            w16(wanted,ACTOR+0x52,sort);w32(wanted,ACTOR+0x54,scale)
                            ee=[('scale',image.scale_for_conversion),('sprite',image.body_render_word<<16|image.body_graphic_id,x,y,draw&65535,sort&65535)]
                        actual=bytes(v.mem_read(RAM,SIZE));wanted[STACK-RAM-64:STACK-RAM+4]=actual[STACK-RAM-64:STACK-RAM+4]
                        assert actual==wanted and image_events==ee,('17188',lod,scale,x,y,pose,image_events,ee)
                        assert not image.shadow_requested
                        counts['image_lod_scale_clip_and_cache']+=1
                        digests.setdefault('image_lod_scale_clip_and_cache',hashlib.sha256()).update(bytes(wanted))

        mame_report = dict(executed=False, reason='Explicit --skip-mame' if args.skip_mame else '')
        if not args.skip_mame:
            mame_report = mame_compare(args.mame, Path(td)/'mame', mame_cases)
    verify_source_snapshot(ROOT,hashes)
    report=dict(passed=True,program_sha256=SHA,random_seed='0x9516142',quick=args.quick,
        total_cases_passed=sum(counts.values()),original_instruction_cases=dict(counts),
        instructions_executed=dict(instructions),memory_write_events=dict(memory_writes),
        event_argument_comparisons=dict(event_counts),branches=dict(branches),
        group_result_sha256={k:v.hexdigest() for k,v in digests.items()},
        input_files=inputs,coroutine_scenarios=chains,independent_mame=mame_report,
        comparison='Every128KiB Work RAM byte except512 stack scratch and16 return bytes; all action/contact/foul events in order. Separate17188 proof compares projected cache fields and actual31a0 arguments. PhysicalD6/D7 checked after every coroutine interval; actual waitword1, resumePC and nested returns checked.',
        unknown_register_contract='Each case varies unconstrained D/A registers. M17 inactive scorer context is not used. Begin stores sampled D7 with known_mask0; original MOVE.W proves only lowWORD. Full D7.high survives and is compared, while native mask stays0000ffff. D6 is defined by MOVEQ3, MOVEQ6 and WORD DBRA; final0000ffff.',
        boundaries={'0x17188,0x179d0':'Action oracle records renderer inputs and returns; separate17188 image oracle executes its body with explicit4580/4730 input contracts.',
            '0xb8a':'Callback target and ID retained; scheduler body remains external.',
            '0xaee':'Original5514 changes match state and records wake21; separate match-task execution remains external.',
            '0x1886':'Exact sound6c request retained; producer/audio CPU is a separate already recovered subsystem.',
            '0x974':'Waitword1 and true resumePC retained; scheduler does not run other actors in this caller-local proof.',
            '0x14ba8':'Direct reset entry reached with original pending caller stack; reset itself not executed.',
            '0x1619c':'Actual RTS executes through3035e MOVEQ0 and real31644/313c8/31496 success returns when called through30336. Direct human14db8 BEQ retains14c4c as its outer return, from BSR14d2e at14c48; the remainder of that caller is not run.'},
        limitations=['M17 input files are native checkpoints, not natural MAME CPU register or scheduler captures.',
            'Directed fixtures prove branch/arithmetic behavior; not every mutated state is claimed naturally reachable.',
            'Independent MAME cases are explicitly injected caller-local fixtures with skipped output/scheduler bodies; no natural full-match equivalence is claimed.',
            '17188 read-only image helper supports original LOD0..2; other LODs expose its entry as external.',
            'Natural16142 input capture and complete foul/restart task scheduling are outside this module.'],
        sources_sha256=hashes,sources_unchanged_during_run=True)
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(json.dumps(report,indent=2)+'\n')
    (args.out.parent/'routine-map.json').write_text(json.dumps(maps(rom),indent=2)+'\n')
    print(json.dumps(dict(passed=True,cases=sum(counts.values()),groups=dict(counts),independent_mame=mame_report,report=str(args.out)),indent=2))


def mame_compare(executable, directory, cases):
    """Independent injected MAME fixtures. All temporary dumps die with td."""
    directory.mkdir(parents=True)
    for name in ('config','nvram'):(directory/name).mkdir()
    commands=['focus maincpu']
    for index,case in enumerate(cases):
        (directory/f'input{index}.bin').write_bytes(case['raw'])
        commands += ['bpclear',f'load input{index}.bin,400000,20000','sr=2000']
        commands += [f'{name.lower()}={value:08x}' for name,value in case['registers'].items() if name not in ('PC','SR')]
        commands += ['d@417000=000ff000',f'pc={case["caller"]:08x}',
            'bpset 17188,1,{printf "EV render %08X %08X %08X %08X %08X %08X\\n",pc,a3,d5&ffff,w@(a2+6),w@(a2+8),w@(a2+5e);pc=d@sp;sp=sp+4;g}',
            'bpset 179d0,1,{printf "EV render %08X %08X %08X %08X %08X %08X\\n",pc,a3,d5&ffff,w@(a2+6),w@(a2+8),w@(a2+5e);pc=d@sp;sp=sp+4;g}',
            'bpset b8a,1,{printf "EV callback %08X %08X\\n",a0,w@(sp+4);pc=d@sp;sp=sp+4;g}',
            'bpset 1886,1,{printf "EV sound %08X\\n",w@(sp+4);pc=d@sp;sp=sp+4;g}',
            'bpset aee,1,{printf "EV wake %08X\\n",w@(sp+4);pc=d@sp;sp=sp+4;g}',
            'bpset 974','bpset ff000','bpset 14ba8']
        for tick in range(len(case['observed'])):
            commands += [f'printf "BEGIN {index} {tick}\\n"','g',
                f'printf "END {index} {tick} PC=%08X D6=%08X D7=%08X SP=%08X WAIT=%08X RET=%08X\\n",pc,d6,d7,sp,w@(sp+4),d@sp',
                f'save after{index}-{tick}.bin,400000,20000']
            if tick+1<len(case['observed']):commands+=['pc=d@sp','sp=sp+4']
    commands+=['quit','']
    script=directory/'probe.debug';script.write_text('\n'.join(commands))
    exe=shutil.which(executable);assert exe,('MAME executable',executable)
    cmd=[str(Path(exe).resolve()),'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-nothrottle','-nosleep',
         '-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-skip_gameinfo','-noplugins',
         '-inipath',str(directory/'config'),'-cfg_directory',str(directory/'config'),'-nvram_directory',str(directory/'nvram')]
    env=os.environ.copy();env.update(SDL_VIDEODRIVER='dummy',SDL_AUDIODRIVER='dummy',QT_QPA_PLATFORM='offscreen')
    with (directory/'mame.log').open('w') as stream:
        proc=subprocess.run(cmd,cwd=directory,env=env,stdout=stream,stderr=subprocess.STDOUT,timeout=60)
    assert proc.returncode==0,('MAME return',proc.returncode,(directory/'mame.log').read_text()[-2000:])
    log=(directory/'debug.log').read_text();dig=hashlib.sha256();count=0
    for index,case in enumerate(cases):
        for tick,row in enumerate(case['observed']):
            segment=re.search(rf'^BEGIN {index} {tick}\n(.*?)^END {index} {tick} PC=(\w+) D6=(\w+) D7=(\w+) SP=(\w+) WAIT=(\w+) RET=(\w+)',log,re.M|re.S)
            assert segment,('MAME missing interval',index,tick,log[-3000:])
            pc,d6,d7,sp,wait,ret=(int(value,16) for value in segment.groups()[1:])
            assert (pc,d6,d7)==(row['pc'],row['d6'],row['d7']),('MAME registers',index,tick,pc,d6,d7,row['pc'],row['d6'],row['d7'])
            if pc==0x974:assert wait==1
            actual=(directory/f'after{index}-{tick}.bin').read_bytes();wanted=bytearray(row['ram'])
            wanted[STACK-RAM-512:STACK-RAM+16]=actual[STACK-RAM-512:STACK-RAM+16]
            if actual!=wanted:
                diff=[(hex(i+RAM),wanted[i],actual[i]) for i in range(SIZE) if actual[i]!=wanted[i]]
                raise AssertionError(('MAME RAM',index,tick,diff[:25]))
            events=[]
            for line in segment[1].splitlines():
                if line.startswith('EV '):
                    _,name,*words=line.split();events.append((name,*(int(word,16) for word in words)))
            assert events==row['events'],('MAME events',index,tick,events,row['events'])
            dig.update(actual);dig.update(json.dumps(events).encode());count+=1
    return dict(executed=True,passed=True,engine='MAME0.276 original MC68020',
        role='Independent injected caller-local fixtures; not natural play capture',
        cases=[dict(label=c['label'],caller=hex(c['caller']),intervals=len(c['observed']),input_sha256=sha(c['raw']),registers=c['registers']) for c in cases],
        intervals=count,full_nonstack_ram_equal=True,events_equal=True,d6_d7_equal=True,
        debug_script_sha256=sha(script.read_bytes()),result_sha256=dig.hexdigest(),
        temporary_dump_bytes=count*SIZE,retained_dump_bytes=0,
        output_boundaries=['17188','179d0','b8a','1886','aee'],yield_boundary='974: resume real return address, leave waitword for original ADDQ cleanup')


if __name__=='__main__':main()
