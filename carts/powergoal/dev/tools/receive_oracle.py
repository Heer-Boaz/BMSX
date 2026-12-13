"""Generate guest comparison words from local MAME runs and the user's 68020 ROM.

Compare observed values, never allocation identities. The original attract-mode
samples run as a whole machine. The extra high/skip inputs exercise one actor
in isolation and compare the entire work RAM against C at every wait/tail.
"""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import re
import struct
import sys
from unicorn import UC_HOOK_CODE
from taito_football.reference_cpu import ActorMachine, RAM, SIZE, STACK, digest
from study import REF, ROM
from match_oracle import Effect
sys.path.insert(0,str(REF/'scripts'))
from validate_contact import ReceiveState, ReceiveEvents, SHA
from validate_player_reaction import State, Events

BALL, ACTOR = 0x413b48, 0x4124c8
A, B = ACTOR-RAM, BALL-RAM
P8, P16 = C.POINTER(C.c_uint8), C.POINTER(C.c_int16)
FIELDS = (0,4,6,8,10,0x3c,0x5c,0x5e,0x88,0x58,0x9a,0xa4)
def w(buf, off): return int.from_bytes(buf[off:off+2],'big')
def l(buf, off): return int.from_bytes(buf[off:off+4],'big')
def facing_index(word): return ((word & 0xff00)|((word+16)&255)) >> 5

def actor_row(raw):
    return [w(raw,A+i) for i in (6,8,0x5e,0x88)]+[w(raw,B+i) for i in (6,8,10,0x20,0x22,0x24,0x28)]+[l(raw,B+0x2c)]+[w(raw,B+i) for i in (0x70,0x72,0x3c,0)]

def natural_receive(root, rom, lib, program, q14):
    d=root/'mame-reception'
    raw=(d/'input.bin').read_bytes()
    receipt=json.loads((d/'receipt.json').read_text())
    assert hashlib.sha256(raw).hexdigest()==receipt['input_sha256']
    stream=iter(receipt['events'])
    native=(C.c_uint8*SIZE).from_buffer_copy(raw); state=ReceiveState()
    marks=[]; h=0x811c9dc5
    for _ in range(11):
        e=lib.powergoal_receive_player_tick(native,ACTOR,C.byref(state),program,q14)
        tag='PG_RESET' if e.completed else 'PG_WAIT'
        if e.sound_command: assert next(stream)==['PG_SOUND',format(e.sound_command,'X')]
        if e.rendering: assert next(stream)==['PG_POSE',format(e.render_table,'X'),format(e.pose_offset,'X')]
        label,*hex_words=next(stream); words=[int(v,16) for v in hex_words]
        assert label==tag and words==actor_row(native)
        graphic=w(rom,e.render_table)+e.pose_offset+facing_index(e.render_facing) if e.rendering else 0
        h=digest(h,[graphic,e.sound_command,*words]); marks.append(f'{h:08x}')
        if e.completed: break
        lib.powergoal_tick_ball_core(native,q14)
    assert e.completed and next(stream)==['PG_INPUT','FFFFFFFF'] and not list(stream)
    return dict(input_sha256=receipt['input_sha256'],digests=marks)

def receive_variants(root, rom, lib, program, q14):
    seed=(root/'mame-reception/input.bin').read_bytes()
    results=[]
    for height,face,keys in ((191,15,0),(192,16,16),(448,239,8),(0xffff,240,0),(239,0x117,24)):
        raw=bytearray(seed)
        struct.pack_into('>H',raw,A+0x5e,face);raw[A+0x29]=(~keys)&255
        struct.pack_into('>H',raw,B+10,height);struct.pack_into('>I',raw,B+0x2c,0x193eabcd)
        native=(C.c_uint8*SIZE).from_buffer_copy(raw);s=ReceiveState()
        m=ActorMachine(rom,raw,ACTOR);m.put('A6',STACK); pc=0x168d6
        calls=[]
        def tap(uc,addr,size,user):
            if addr in (0x974,0x14bf4): uc.emu_stop()
            elif addr in (0xb7e,0x1886,0x17368):
                if addr==0x1886:calls.append(('sound',m.word(m.reg('A7')+4)))
                if addr==0x17368:calls.append(('pose',m.reg('A3'),m.reg('D5')&65535))
                m.put('PC',m.pop_return_pc())
        m.cpu.hook_add(UC_HOOK_CODE,tap)
        h=0x811c9dc5
        for tick in range(11):
            calls.clear();m.cpu.emu_start(pc,0xff000,count=4000)
            e=lib.powergoal_receive_player_tick(native,ACTOR,C.byref(s),program,q14)
            end=m.reg('PC'); assert end==(0x14bf4 if e.completed else 0x974)
            assert bytes(m.cpu.mem_read(RAM,SIZE))==bytes(native)
            expected=([('sound',e.sound_command)] if e.sound_command else [])+([('pose',e.render_table,e.pose_offset)] if e.rendering else [])
            assert calls==expected
            graphic=w(rom,e.render_table)+e.pose_offset+facing_index(e.render_facing) if e.rendering else 0
            h=digest(h,[graphic,e.sound_command,*actor_row(bytes(m.cpu.mem_read(RAM,SIZE)))])
            if e.completed: break
            pc=m.pop_return_pc()
        results.append([height,face,keys,tick+1,f'{h:08x}'])
    return results

def falls(root, name, rom, lib, program, q14):
    d=root/name; run=json.loads((d/'run.json').read_text())
    # The first MAME call of each interval and the actual actor yield on
    # either side are recorded, not reconstructed from the animation table.
    body=[dict((k,int(v,16)) for k,v in re.findall(r'(\w+)=([0-9A-F]+)',line)) for line in (d/'debug.log').read_text().splitlines() if line.startswith('BODY ')]
    a=run['intervals'][0]['before_registers']['A2']; off=a-RAM
    state=State();lib.powergoal_player_reaction_begin(C.byref(state),int(run['entry'],16))
    h=0x811c9dc5; marks=[]; landed=[]
    for i,interval in enumerate(run['intervals']):
        initial=(d/f'before{i:04d}-workram.bin').read_bytes()
        final=(d/(f'after{i:04d}-workram.bin' if interval['after_registers']['PC']==0x974 else 'finished-workram.bin')).read_bytes()
        native=(C.c_uint8*SIZE).from_buffer_copy(initial)
        e=lib.powergoal_player_reaction_tick(native,a,C.byref(state),program,q14)
        assert [w(native,off+k) for k in FIELDS]==[w(final,off+k) for k in FIELDS]
        if e.finished:
            assert interval['after_registers']['PC']==0x14ba8 and i==len(body)
            break
        p=e.player;g=body[i]
        assert (e.render_helper,p.render_table,p.pose_offset,p.render_facing,p.render_x,p.render_y,e.render_height)==tuple(g[k] for k in ('HELPER','TABLE','POSE','FACING','X','Y','Z'))
        pos=interval['after_registers']['SP']-RAM
        pc=l(final,pos)
        sound=p.sound_commands[0] if p.sound_count else 0
        if sound: landed.append([i+1,sound])
        graphic=w(rom,g['TABLE'])+g['POSE']+facing_index(g['FACING'])
        h=digest(h,[pc,graphic,sound,*[w(final,off+k) for k in (6,8,10,0x5c,0x5e,0x88,0x58,0x9a,0xa4)]])
        if (i+1)%16==0 or i+2==len(run['intervals']):marks.append(f'{h:08x}')
    assert e.finished and len(landed)==1 and landed[0][1]==0x6d
    return dict(entry=run['entry'],input_sha256=hashlib.sha256((d/'before0000-workram.bin').read_bytes()).hexdigest(),
                yields=len(body),landing=landed[0][0],checkpoints=marks)

def relations(root,rom,lib,program,q14):
    raw=(root/'contact-mame/before-workram.bin').read_bytes()
    native=(C.c_uint8*SIZE).from_buffer_copy(raw)
    m=ActorMachine(rom,raw,BALL)
    m.cpu.mem_write(STACK,struct.pack('>I',0xff000))
    m.cpu.emu_start(0x2b924,0xff000,count=100000)
    assert m.reg('PC')==0xff000
    q15=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    lib.powergoal_update_ball_relations.argtypes=[P8,P8,P16,P16]
    lib.powergoal_update_ball_relations(native,C.cast(C.byref(program,0x2bcc2),P8),q14,q15)
    assert bytes(native)==bytes(m.cpu.mem_read(RAM,SIZE))
    h=0x811c9dc5; seeds=[]
    for side in range(2):
        for slot in range(11):
            a=0x123c8+side*0xb00+slot*256
            seeds.append([w(raw,a+k) for k in (0,6,8)])
            h=digest(h,[w(native,a+k) for k in (0,0x70,0x72,0x74,0x76)])
        t=0x139c8+side*0x80
        h=digest(h,[w(native,t+0x1c+2*i) for i in range(8)])
    d1=m.reg('D1') & 65535
    return dict(actors=seeds,ball=[w(raw,B+k) for k in (0,6,8,0x20,0x22,0x70,0x72)],
                curve=raw[B+0x82],target=[w(raw,0x11b84+k) for k in (0,2,4)],
                owner=hex(l(raw,0x11b8a)),incoming=d1,digest=f'{digest(h,[d1]):08x}')

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('captures',type=Path);args=ap.parse_args()
    rom=ROM.read_bytes();assert hashlib.sha256(rom).hexdigest()==SHA
    lib=C.CDLL(str(REF/'build/native/libpowergoal_preview.so'))
    lib.powergoal_receive_player_tick.argtypes=[P8,C.c_uint32,C.POINTER(ReceiveState),P8,P16];lib.powergoal_receive_player_tick.restype=ReceiveEvents
    lib.powergoal_tick_ball_core.argtypes=[P8,P16];lib.powergoal_tick_ball_core.restype=Effect
    lib.powergoal_player_reaction_begin.argtypes=[C.POINTER(State),C.c_uint32]
    lib.powergoal_player_reaction_tick.argtypes=[P8,C.c_uint32,C.POINTER(State),P8,P16];lib.powergoal_player_reaction_tick.restype=Events
    program=(C.c_uint8*len(rom)).from_buffer_copy(rom);q14=(C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    print(json.dumps(dict(program_sha256=SHA,natural=natural_receive(args.captures,rom,lib,program,q14),
                          variants=receive_variants(args.captures,rom,lib,program,q14),
                          falls=[falls(args.captures,n,rom,lib,program,q14) for n in ('mame-hit','mame-tackle-victim')],
                          field_relations=relations(args.captures,rom,lib,program,q14)),indent=2))
