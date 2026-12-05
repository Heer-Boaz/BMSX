"""Fresh 2.5O instruction/C/guest comparison points for the playable match.

The cart contains neither this machine nor the trajectories. Run after building
the M19 shared library. Digests below are across published words, not heap bytes.
"""
import ctypes as C
import hashlib
import json
import struct
from unicorn import UC_HOOK_CODE
from reference_cpu import ActorMachine, RAM, SIZE, STACK, REF, ROM

BALL = 0x413b48
B = BALL-RAM
RETURN = 0xff000
U8, U16 = C.c_uint8, C.c_uint16
P8, P16 = C.POINTER(U8), C.POINTER(C.c_int16)


class Polar(C.Structure):
    _fields_ = [('angle', U16), ('distance', U16)]


class Effect(C.Structure):
    _fields_ = [('requested', U8)]+[(s,U16) for s in ('kind','x','y','height','angle')]


def digest(h, words):
    for w in words:
        h = ((h ^ (w & 0xffffffff))*0x1000193) & 0xffffffff
    return h


def work(rom):
    lib = C.CDLL(str(REF/'build/native/libpowergoal_preview.so'))
    lib.powergoal_distance_direction.argtypes = [U16,U16,P8,P16]
    lib.powergoal_distance_direction.restype = Polar
    lib.powergoal_keeper_geometry.argtypes = [P8,U16,U16,P8,P16]
    lib.powergoal_keeper_geometry.restype = Polar
    lib.powergoal_tick_ball_core.argtypes = [P8,P16]
    lib.powergoal_tick_ball_core.restype = Effect
    program = (U8*len(rom)).from_buffer_copy(rom)
    atan = C.cast(C.byref(program,0x2bcc2),P8)
    q14 = (C.c_int16*256)(*struct.unpack_from('>256h',rom,0x228a))
    q15 = (C.c_int16*256)(*struct.unpack_from('>256h',rom,0x208a))
    m = ActorMachine(rom,bytes(SIZE),BALL)
    def call(pc):
        m.put('A7',STACK); m.cpu.mem_write(STACK,struct.pack('>I',RETURN))
        m.cpu.emu_start(pc,RETURN,count=8000)
        assert m.reg('PC') == RETURN and m.reg('A7') == STACK+4
    h=0x811c9dc5
    axes=[0,1,16,63,64,511,512,0x1c00,0x7fff,0x8000,0x8001,0xffc0,0xffff]
    ram=(U8*SIZE)()
    for x in axes:
        for y in axes:
            for pc in (0x2bc1c,0x4ea8):
                m.put('D0',x); m.put('D1',y); call(pc)
                a,d=m.reg('D0')&65535,m.reg('D1')&65535
                ref=lib.powergoal_distance_direction(x,y,atan,q15) if pc==0x2bc1c else lib.powergoal_keeper_geometry(ram,x,y,program,q15)
                assert (a,d)==(ref.angle,ref.distance),(hex(pc),x,y,a,d)
                h=digest(h,[a,d])
    paths=[]
    # Starting x/y/z/direction/speed/vz/curve, not later locations.
    for values in [(0,4096,0,66,32,6*0xe000,0), (0xed00,4224,0,128,64,0x2e0000,1),
                   (0x1bd0,0x12d1,0x240,0xf6,0x3c,-0xc0000,255),(0xfff0,0x271,0,0xc0,29,0,0)]:
        x,y,z,angle,speed,vz,curve=values
        raw=bytearray(SIZE)
        raw[B]=0x20 if len(paths)==0 else 0x10
        struct.pack_into('>3H',raw,B+6,x,y,z)
        struct.pack_into('>2H',raw,B+0x20,angle,speed)
        struct.pack_into('>I',raw,B+0x2c,vz&0xffffffff)
        raw[B+0x82]=curve
        struct.pack_into('>H',raw,0x11b88,6 if len(paths)==0 else 0xffff)
        m.cpu.mem_write(RAM,bytes(raw)); native=(U8*SIZE).from_buffer_copy(raw)
        marks=[]; path=0x811c9dc5
        for tick in range(1,81):
            m.put('A2',BALL);m.put('A7',STACK)
            m.cpu.emu_start(0x2a410,0x2a478,count=6000)
            assert m.reg('PC')==0x2a478 and m.reg('A7')==STACK
            e=lib.powergoal_tick_ball_core(native,q14)
            assert not e.requested and bytes(m.cpu.mem_read(RAM,SIZE))==bytes(native)
            path=digest(path,[m.word(BALL+n) for n in (6,8,10,0x20,0x22,0x24,0x28)]+
                        [m.long(BALL+0x2c),m.word(BALL+0x3c),m.word(0x411b88),m.word(BALL+0x70),m.word(BALL+0x72)])
            if tick%20==0:marks.append(f'{path:08x}')
        paths.append(marks)
    # Regulation 7ede..7f0c, 7fe8..8056. Two scoreboard drawing calls
    # are explicit observation boundaries; no game/time branch is stubbed.
    def display_only(uc,pc,size,user):
        if pc in (0x8108,0x812e): m.put('PC',m.pop_return_pc())
    m.cpu.hook_add(UC_HOOK_CODE,display_only,begin=0x8108,end=0x812e)
    ends=[]
    for setting in range(4):
        m.cpu.mem_write(RAM,bytes(SIZE));m.cpu.mem_write(0x40f7b4,struct.pack('>H',setting))
        m.put('A7',STACK);m.put('A6',0x416000);m.cpu.emu_start(0x7ede,0x7f0c,count=64)
        total=m.word(0x410158)
        for t in range(1,total*60+1):
            m.cpu.emu_start(0x7fe8,0x7f2a,count=250)
            assert m.reg('PC')==0x7f2a and m.word(0x410158)==total-t//60
            assert m.cpu.mem_read(0x41015c,1)[0]==59-t%60
        ends.append([total,t])
    return dict(program_sha256=hashlib.sha256(rom).hexdigest(),geometry_calls=len(axes)**2*2,
                geometry_digest=f'{h:08x}',ball_intervals=len(paths)*80,ball_digests=paths,
                regulation_periods=ends)


if __name__=='__main__':
    rom=ROM.read_bytes()
    assert hashlib.sha256(rom).hexdigest()=='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
    print(json.dumps(work(rom),indent=2))
