"""Start the C team's ordinary input routes. No UI/atlas dependencies or captured outputs as input."""
from ctypes import CDLL, POINTER, c_int32, c_uint, c_uint8, string_at
from pathlib import Path
import argparse
import hashlib
import json

REF=Path(__file__).resolve().parents[1]/'reference'

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, help='new directory for both native boundary pairs')
    output=parser.parse_args().output
    if output: output.mkdir(parents=True,exist_ok=False)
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
    lib.powergoal_demo_team_snapshot.argtypes=[POINTER(c_int32)]
    state=(c_int32*49)()
    team=(c_int32*404)()
    def capture(stem,phase):
        lib.powergoal_demo_snapshot(state)
        lib.powergoal_demo_team_snapshot(team)
        mem=string_at(lib.powergoal_demo_ram(),0x20000)
        digest=hashlib.sha256(mem).hexdigest()
        if output:
            (output/f'{stem}-{phase}.bin').write_bytes(mem)
            (output/f'{stem}-{phase}.json').write_text(json.dumps({
                'native_only':True,'work_ram_sha256':digest,'snapshot_words':list(state),
                'team_snapshot_words':list(team)},indent=1)+'\n')
        return digest
    for held, stem, last in [(0,'neutral',6836),(8,'held8',13131)]:
        lib.powergoal_demo_reset(4)
        lib.powergoal_demo_advance(held,last)
        lib.powergoal_demo_snapshot(state)
        assert state[0]==last and state[3]==0
        prefix=REF/f'captures/native-m19-boundaries/{stem}-before-next-attempt-workram.bin'
        assert string_at(lib.powergoal_demo_ram(),0x20000)==prefix.read_bytes()
        expected=(13222,0x15cce,1) if held else (6856,0xdd90,4)
        lib.powergoal_demo_advance(held,expected[0]-last)
        capture(stem,'before-next-attempt')
        assert state[0]==expected[0] and state[3]==0
        lib.powergoal_demo_advance(held,1)
        digest=capture(stem,'at-boundary')
        assert (state[0],state[3],state[24])==expected
        assert digest==('587b2666ab62bfc4900321d669109ca1217772e5c7431391e92ed9515993118b' if held
                        else 'dcfd0f77e28a7543948c904afd8b6d9ab4c7b7ec82a10c3c6c8680a6c0f31ebe')
        print(stem,'complete',state[0],'next PC',hex(state[3]),'component',state[24],
              'actor',hex(team[5]),'RAM',digest)

if __name__=='__main__': main()
