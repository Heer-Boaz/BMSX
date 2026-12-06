"""Generate private International Cup '94 media from the original ROM alone (never from a match capture)."""

import argparse
from pathlib import Path
import struct
import sys

cart = Path(__file__).resolve().parents[2]
ref = cart.parent / 'powergoal/_ignore/reference'
sys.path[:0] = [str(ref), str(ref / 'tools')]
from update_manifest import parse_driver
from powergoal.roms import audit_roms, reconstruct
from cartridge_art import pack_players
from pitch_art import pack_pitch
from title_art import pack_start
from sound_bank import pack_effects
from score_art import pack_goal

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('rom', type=Path)
parser.add_argument('--out', type=Path, default=cart / '_ignore/generated')
args = parser.parse_args()
spec = parse_driver((ref / 'reference/mame/taito_f3.cpp').read_text(), ['intcup94'])['intcup94']
chips, audit = audit_roms([args.rom], 'intcup94', specification=spec)
assert audit['valid'], audit
regions, extents = reconstruct(chips, spec)
program = regions['maincpu'][: extents['maincpu']]
out = args.out
out.mkdir(parents=True, exist_ok=True)
print('players: records, unique pen tiles, component cells, kit banks:', pack_players(program, regions, out))
for stage in (1,8):
    print('field',stage,'texture pages, colours:',pack_pitch(program,regions,out,stage))
pack_goal(program, regions, out)
pack_start(program,regions,out)
pack_effects(program,regions,out)
# The 2038 Q15 table and the short octant table at 73d4. Both 11-player ROM
# formation records are selected by dc54..dca4; only team 2 negates X.
geom = bytearray(struct.pack('<256h', *struct.unpack_from('>256h', program, 0x206A)))
geom += program[0x73D4:0x7415] + bytes(3)
for addr in (0xE13C, 0xDFF2):
    geom += struct.pack('<33H', *struct.unpack_from('>33H', program, addr))
# 2f246 role/ball-column tactics and 2e806 movement bonuses for the two
# selected teams. Resolve the 68020 ROM pointers here, not in the guest.
for team in (0x13, 0x06):  # USA, France
    p = struct.unpack_from('>I', program, 0x2F246 + 4 * team)[0]
    geom += program[p:p + 10 * 12]
for address, count in ((0x2F342, 24), (0x2E806 + 4*0x13, 2), (0x2E806 + 4*0x06, 2),
                       (0x2ECB2, 64)):
    geom += struct.pack(f'<{count}H', *struct.unpack_from(f'>{count}H', program, address))
# daad/db02: team skill records (including the tackle button threshold).
for side,team in enumerate((0x13, 0x06)):
    stats = list(program[0xDD1A + 7*team:0xDD21 + 7*team])
    # db5c/dbd2 on entry: USA's selected coach 0; CPU tune row 3 in round 1.
    # DB9C and DC14 modify the same live records before the actors first run.
    if side == 0:
        shot, shot2, speed, challenge, catch = struct.unpack_from('>5b', program, 0xDE32)
    else:
        shot, shot2, speed, challenge, catch = struct.unpack_from('>5b', program, 0xDE6A + 5*3)
    for i, delta in enumerate((shot, shot2, speed, speed, challenge, catch)):
        stats[i] += delta
    geom += bytes(stats)
geom += bytes(2)
geom += struct.pack('<16i', *struct.unpack_from('>16i', program, 0x20CEA))
geom += program[0x2E61A:0x2E62A]
# Jump programs 1182e / 11850: header, two signed longwords, then height thresholds.
for addr, count in ((0x1182e,12),(0x11850,15)):
    n,vz,gravity = struct.unpack_from('>Hii', program, addr)
    geom += struct.pack('<iiH', vz,gravity,n)
    geom += struct.pack(f'<{count}H',*struct.unpack_from(f'>{count}H',program,addr+10))
    if len(geom) % 4: geom += bytes(4-len(geom)%4)
geom += program[0x1111A:0x11121]
# 2f7fc / 2e8ec: ten roles x eight pass choices. Store slot indices,
# not 68020 byte offsets or pointers to the original team record.
for team in (0x13, 0x06):
    ptr = struct.unpack_from('>I',program,0x300A0+team*4)[0]
    geom += bytes(offset >> 8 for offset in struct.unpack_from('>80H',program,ptr))
# dca6: the opposite kickoff selects the other formation for BOTH sides.
geom += bytes((-len(geom)) % 2)
for addr in (0xE17E, 0xDFB0):
    geom += struct.pack('<33H', *struct.unpack_from('>33H', program, addr))
# 79cc/79d8 use a quarter-wave at 256 subangles (not 2038's direction table).
(out/'ic_lens.bin').write_bytes(struct.pack('<256H', *struct.unpack_from('>256H', program, 0x77cc)))
# Byte-pair pose sequences are read in place. Word programs are stored in the
# native ROM order at their consuming boundary, not decoded during a field tick.
programs = ((0x24954,0x24984),(0x2498a,0x249b4),(0x249b4,0x249cc),(0x249d2,0x249f2),
            (0x24d90,0x24dc6),(0x24894,0x248ac),(0x247ac,0x247b6))
poses = bytearray()
offsets = []
for begin,end in programs:
    offsets.append(32+len(poses))
    poses += program[begin:end]
for begin,words in ((0x24eae,12),(0x24f0a,11),(0x25370,8),(0x25172,16)):
    offsets.append(32+len(poses))
    poses += struct.pack(f'<{words}H',*struct.unpack_from(f'>{words}H',program,begin))
(out/'ic_scene.bin').write_bytes(struct.pack('<16H',*(offsets+[0]*(16-len(offsets))))+poses)
(out / 'ic_geometry.bin').write_bytes(geom)

# 11d04/12374 use the same seven-byte order record per direction. The
# signs choose the submitted order of body and hand/ball composites.
orders = program[0x11d34:0x11d6c]
assert orders == program[0x122b8:0x122f0]
(out / 'ic_keeper.bin').write_bytes(program[0x11d34:0x11d74] + program[0x11c56:0x11c66] +
    program[0x11dfc:0x11e02] + program[0x11e60:0x11e64] +
    program[0x1293e:0x12956] + program[0x128cc:0x128dc])

# Sideline scene from 21b9e: 18 advertising panels and the two goals.
sideline = bytearray()
for n in range(20):
    _, variant, x, y, _, _, draw = struct.unpack_from('>HHhhhhI', program, 0x21CA6 + 16 * n)
    assert draw == (0x21B30 if n < 18 else 0xE2C8)
    sideline += struct.pack('<hhH', x, y, variant)
# Two touchline coaches, not the goal/halftime cut-scenes. Same pair program,
# different kit, poses and world position. 22308 starts the idle gesture.
for slot in range(29,35):
    _, variant, x, y, _, _, proc = struct.unpack_from('>HHhhhhI',program,0x21ca6+16*slot)
    assert proc==(0x221E0 if slot in (29,32) else 0x2326E)
    sideline += struct.pack('<hhH',x,y,variant)
# 22aea: sixteen pitchside objects opposite the near goal. The sign of
# the variant selects an entirely different program; its low byte is a wait.
for slot in range(35,51):
    _, variant, x, y, _, _, proc = struct.unpack_from('>HHhhhhI',program,0x21ca6+16*slot)
    assert proc==0x22aea
    sideline += struct.pack('<hhH',x,y,variant)
sideline += program[0x222F2:0x22308] + program[0x2330E:0x23328]
# Four coach programs (223be) and three goal-line programs (22bee,
# 22c6a, 22cd2) share 22422 and 223f6. Keep byte branches as encoded.
reactions=bytearray()
for begin,end in ((0x2235f,0x22368),(0x2236d,0x22372),(0x22377,0x22385),(0x2238e,0x22397),
                  (0x22bc4,0x22bcc),(0x22c60,0x22c6a),(0x22ca4,0x22cb0)):
    sideline.append(55+len(reactions))
    reactions+=program[begin:end]
(out / 'ic_touchline.bin').write_bytes(sideline+reactions)

# 81b0 ball spin lookup, followed by the two c7fa DBRA pose programs.
animation = program[0x81B0:0x81D0]
for address, words in ((0xA69E, 5), (0xA9CA, 4), (0xC688, 10), (0xB3D4, 12),
                       (0x2157A, 7), (0x215CE, 5), (0x21100, 8), (0x21110, 11), (0xC0A4, 27),
                       (0xAE98, 7), (0xA716, 6), (0xA64C, 15),
                       (0xAEF0,9), (0xAD98,10), (0xAE3A,10), (0xAE36,2),
                       (0xAF6A,16), (0xB014,44), (0xB100,11), (0xB18E,6),
                       (0xB19A,9), (0xB288,15), (0x17C92,4)):
    animation += struct.pack(f'<{words}H', *struct.unpack_from(f'>{words}H', program, address))
(out / 'ic_animation.bin').write_bytes(animation)
