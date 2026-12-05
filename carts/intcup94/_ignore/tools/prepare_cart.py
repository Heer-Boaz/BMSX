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
print('field: texture pages, colours:', pack_pitch(program, regions, out))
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
for team in (0x13, 0x06):
    geom += program[0xDD1A + 7*team:0xDD21 + 7*team]
geom += bytes(2)
geom += struct.pack('<16i', *struct.unpack_from('>16i', program, 0x20CEA))
geom += program[0x2E61A:0x2E62A]
(out / 'ic_geometry.bin').write_bytes(geom)

# Sideline scene from 21b9e: 18 advertising panels and the two goals.
sideline = bytearray()
for n in range(20):
    _, variant, x, y, _, _, draw = struct.unpack_from('>HHhhhhI', program, 0x21CA6 + 16 * n)
    assert draw == (0x21B30 if n < 18 else 0xE2C8)
    sideline += struct.pack('<hhH', x, y, variant)
(out / 'ic_touchline.bin').write_bytes(sideline)

# 81b0 ball spin lookup, followed by the two c7fa DBRA pose programs.
animation = program[0x81B0:0x81D0]
for address, words in ((0xA69E, 5), (0xA9CA, 4), (0xC688, 10), (0xB3D4, 12),
                       (0x2157A, 7), (0x215CE, 5), (0x21100, 8), (0x21110, 11), (0xC0A4, 27)):
    animation += struct.pack(f'<{words}H', *struct.unpack_from(f'>{words}H', program, address))
(out / 'ic_animation.bin').write_bytes(animation)
