"""Generate private International Cup '94 media from the original ROM alone (never from a match capture)."""

import argparse
import os
from pathlib import Path
import struct
import sys

cart = Path(__file__).resolve().parents[2]
ref = cart.parent / 'powergoal/dev/reference'
sys.path[:0] = [str(ref), str(ref / 'tools')]
from update_manifest import parse_driver
from powergoal.roms import audit_roms, reconstruct
from cartridge_art import pack_players
from pitch_art import pack_pitch
from film_art import pack_confetti
from staff_roll import pack_film
from stadium_art import pack_stadium
from team_data import pack_player_info, pack_teams
from selection_art import pack_selection
from title_art import pack_start
from sound_bank import pack_effects
from stadium_sound import pack_stands
from en_music import pack_music
from score_art import pack_goal

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('rom', type=Path)
parser.add_argument('--art-only', action='store_true',
                    help='Extract original illustration assets without running MAME or rebuilding audio.')
parser.add_argument('--export-images', action='store_true',
                    help='Create the initial palette PNG sources under res/img once, never overwrite artwork.')
parser.add_argument("--mame", default=os.environ.get("MAME", "mame"), help="MAME executable for the offline EN instrument compiler")
parser.add_argument('--cheers',choices=('without','with'),default='without',
                    help='World operator CHEERS switch; the factory 93C46 selects WITHOUT.')
parser.add_argument('--out', type=Path, default=cart / 'dev/generated')
args = parser.parse_args()
spec = parse_driver((ref / 'reference/mame/taito_f3.cpp').read_text(), ['intcup94'])['intcup94']
chips, audit = audit_roms([args.rom], 'intcup94', specification=spec)
assert audit['valid'], audit
regions, extents = reconstruct(chips, spec)
program = regions['maincpu'][: extents['maincpu']]
out = args.out
out.mkdir(parents=True, exist_ok=True)
images = cart/'res/img' if args.export_images else None
if images:
    images.mkdir()
print('players: records, unique pen tiles, component cells, kit banks:',
      pack_players(program, regions, out))
pack_goal(program, regions, out)
pack_stadium(program,regions,out)
pack_start(program,out)
if images:
    from illustrations import export_images
    palettes = struct.iter_unpack('<I64H', (out/'ic_cluts.bin').read_bytes())
    export_images(images, program, regions, {bank: colors for bank,*colors in palettes})
if args.art_only:
    sys.exit(0)
# 18be..18ce tests one MSB-first bit for the cue, NOT a global mute.
# The build programs the original operator choice; there is no invented
# settings screen and no sampled stadium trace.
mask = program[0x1862:0x1878]
(out/'ic_sound_mask.bin').write_bytes(mask if args.cheers=='without' else bytes(len(mask)))
pack_teams(program,out)
pack_player_info(program,out)
pack_selection(program,out)
# 10bfa reads (DBRA dwell, graphic) until FFFF; three strips per Super.
special=bytearray()
for p,n in ((0x10954,35),(0x10a22,33)):
    special+=struct.pack(f'<{n}H',*struct.unpack_from(f'>{n}H',program,p))
special+=program[0x10bc6:0x10bce]+program[0x10bdc:0x10be4]
(out/'ic_special.bin').write_bytes(special)
pack_film(program,out)
pack_confetti(program,regions,out)
for stage in (1,8):
    print('field',stage,'texture pages, colours:',pack_pitch(program,regions,out,stage))
env = dict(os.environ, SDL_AUDIODRIVER='dummy', SDL_VIDEODRIVER='dummy', QT_QPA_PLATFORM='offscreen')
machine=[args.mame,'intcup94','-rompath',str(args.rom.resolve().parent),'-video','none','-nothrottle','-nosleep',
             '-frameskip','0','-skip_gameinfo','-noplugins','-autoboot_delay','0','-inipath','.',
             '-cfg_directory','.','-nvram_directory','.']
pack_effects(program,regions,out,machine,env)
pack_stands(program,regions,out)
pack_music(program,regions,out,machine,env)
# Shared geometry: country-specific tables live in ic_teams.
geom = bytearray(struct.pack('<256h', *struct.unpack_from('>256h', program, 0x206A)))
geom += program[0x73D4:0x7415] + bytes(3)
for address, count in ((0x2F342, 24), (0x2ECB2, 64)):
    geom += struct.pack(f'<{count}H', *struct.unpack_from(f'>{count}H', program, address))
geom += struct.pack('<16i', *struct.unpack_from('>16i', program, 0x20CEA))
geom += program[0x2E61A:0x2E62A]
# Jump programs 1182e / 11850: header, two signed longwords, then height thresholds.
for addr, count in ((0x1182e,12),(0x11850,15)):
    n,vz,gravity = struct.unpack_from('>Hii', program, addr)
    geom += struct.pack('<iiH', vz,gravity,n)
    geom += struct.pack(f'<{count}H',*struct.unpack_from(f'>{count}H',program,addr+10))
    if len(geom) % 4: geom += bytes(4-len(geom)%4)
geom += program[0x1111A:0x11121]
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

# 81B0: only the ball's projection-dependent spin cells are art lookup data.
# Player actions and referee gestures are authored in the cart, not a joined PC space.
(out / 'ic_ball_spin.bin').write_bytes(program[0x81B0:0x81D0])
