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
for address, words in ((0xA69E, 5), (0xA9CA, 4)):
    animation += struct.pack(f'<{words}H', *struct.unpack_from(f'>{words}H', program, address))
(out / 'ic_animation.bin').write_bytes(animation)
