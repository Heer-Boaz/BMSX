"""Start the C team's ordinary input routes. No UI/atlas dependencies or captured outputs as input."""
from ctypes import CDLL, POINTER, c_int32, c_uint, c_uint8, string_at
from pathlib import Path
import hashlib

REF=Path(__file__).resolve().parents[1]/'reference'

def main():
    lib=CDLL(str(REF/'build/native/libpowergoal_preview.so'))
    paths=['build/pwrgoal/regions/maincpu.bin','captures/scenario-player-right-early-001/frame-002580-workram.bin',
           'captures/keeper-native-setup-001/before-workram.bin','captures/keeper-kick-001/before-workram.bin',
           'captures/walk-controlled-001/frame-002580-palette.bin']
    images=[(c_uint8*p.stat().st_size).from_buffer_copy(p.read_bytes()) for p in (REF/path for path in paths)]
    lib.powergoal_demo_init.argtypes=[POINTER(c_uint8)]*4
    lib.powergoal_demo_init(*images[:4])
    lib.powergoal_demo_init_palette.argtypes=[POINTER(c_uint8)]
    lib.powergoal_demo_init_palette(images[4])
    lib.powergoal_demo_reset.argtypes=[c_uint]
    lib.powergoal_demo_advance.argtypes=[c_uint8,c_uint]
    lib.powergoal_demo_snapshot.argtypes=[POINTER(c_int32)]
    lib.powergoal_demo_ram.restype=POINTER(c_uint8)
    state=(c_int32*49)()
    for held, stem, last in [(0,'neutral',6836),(8,'held8',13131)]:
        lib.powergoal_demo_reset(4)
        lib.powergoal_demo_advance(held,last)
        lib.powergoal_demo_snapshot(state)
        assert state[0]==last and state[3]==0
        prefix=REF/f'captures/native-m19-boundaries/{stem}-before-next-attempt-workram.bin'
        assert string_at(lib.powergoal_demo_ram(),0x20000)==prefix.read_bytes()
        lib.powergoal_demo_advance(held,10000)
        lib.powergoal_demo_snapshot(state)
        if held:
            assert (state[0],state[3],state[24])==(13131,0x14c26,1)
            assert string_at(lib.powergoal_demo_ram(),0x20000)==(REF/'captures/native-m19-boundaries/held8-at-boundary-workram.bin').read_bytes()
        else:
            assert (state[0],state[3],state[24])==(6856,0xdd90,4)
        print(stem,'complete',state[0],'next PC',hex(state[3]),'component',state[24],
              'RAM',hashlib.sha256(string_at(lib.powergoal_demo_ram(),0x20000)).hexdigest())

if __name__=='__main__': main()
