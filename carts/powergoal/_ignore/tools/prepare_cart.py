"""Generate the private cart inputs from verified 2.5O regions and the M19 seed.

No screenshot, rendered preview page, or expected time series is a cart input.
"""
from pathlib import Path
import hashlib
import json
import mmap
import struct
import sys
import wave

CART = Path(__file__).resolve().parents[2]
REF = CART / '_ignore/reference'
sys.path.insert(0, str(REF))
import match_art
from powergoal.audio import source_pcm

REGIONS = REF / 'build/pwrgoal/regions'
GEN = CART / '_ignore/generated'
SOURCE = CART / 'game/rom_data.lua'


def rom_tables(program, seed):
    declarations, exports = [], []
    def table(name, data, offset, count, fmt, typ):
        values = struct.unpack_from('>' + str(count) + fmt, data, offset)
        rows = [', '.join(map(str, values[i:i+12])) for i in range(0,count,12)]
        declarations.append(f'rodata {name}: {typ}[] = {{\n\t' + ',\n\t'.join(rows) + ',\n}')
        exports.append(name)
    for name, pos, count in [('cosine',0x228a,256),('cosine_q15',0x208a,256),
                             ('goal_range',0x2feae,16),('match_seconds',0x7eaa,4),('keeper_rect',0x214f4,16),('avoid_turn',0x30260,64),('input_angles',0x14cf4,16),
                             ('pass_charge_counts',0x14fda,4),('pass_follow_counts',0x15944,7),
                             ('tackle_counts',0x15b96,7),('recover_counts',0x15cc0,3),
                             ('receive_base',0x1696c,4),('receive_offsets',0x16974,32),
                             ('receive_high',0x16a8e,7),('receive_low',0x16a9c,7),
                             ('forward_hit_base',0x16aaa,4),('forward_hit_counts',0x16b50,7),
                             ('hit_base',0x16b5e,4),('hit_counts',0x16c6a,7),('hit_poses',0x16c78,6),
                             ('idle_base',0x15500,1),('near_idle_base',0x155c4,1),
                             ('walk_base',0x156ca,1),('charge_base',0x159cc,1),('shot_base',0x159c4,1),
                             ('pass_charge_base',0x15788,1),('pass_base',0x15780,1),
                             ('tackle_base',0x15b10,1),('recover_base',0x15caa,1),
                             ('kick_fwd',0x1072a,1),('kick_back',0x10730,1),
                             ('keeper_sequences',0x21894,(0x2285e-0x21894)//2),
                             ('corner_angles',0xe808,4),('restart_directions',0xdd5c,16),
                             ('corner_speeds',0xe288,4),('corner_sequence',0xe3be,44),('corner_base',0xe3b8,1),
                             ('restart_walk_base',0x10d70,6),('restart_side_base',0x10d18,6),('idle_shift_base',0x15564,1),
                             ('keeper_stats',0x1fb1e,32*4),('keeper_hand_xy',0x1e72c,16),
                             ('keeper_dive_xy',0x1ce90,16),('keeper_parry_xy',0x217be,16),('kickoff_sequence',0x10736,9),
                             ('charge_counts',0x15af8,4),('follow_counts',0x15b02,6),('fall_counts',0x16d90,7),
                             ('rise_counts',0x16b48,4),('fall_base',0x16cf6,4),
                             ('lying_base',0x16c06,4),('rise_base',0x16c0e,4),
                             ('special_counts',0x15ec8,7),('special_base',0x15d9c,4),
                             ('possession_offsets',0x15da4,32)]:
        table(name,program,pos,count,'H','u16')
    for mode in (1,2,3):
        offset,=struct.unpack_from('>I',program,0xe290+mode*4)
        table(f'corner_power{mode}',program,offset,31,'H','u16')
    table('corner_release_angles',program,0x304fa,4,'B','u8')
    announcement=0x8220+struct.unpack_from('>h',program,0x8220)[0]
    table('corner_voice',program,announcement,1,'H','u16')
    table('short_octants',program,0x4e66,65,'B','u8')
    table('octants',program,0x2bcc2,513,'B','u8')
    # Two teams of the match studied in M19. Formation offsets and kicking
    # order come from the program, not the positions of actors in a replay.
    for side,team in enumerate((2,27)):
        attack,defend=struct.unpack_from('>2I',program,0x2f340+8*team)
        normal,=struct.unpack_from('>I',program,0x333c8+4*team)
        table(f'role{side}',program,0x2f7dc+team*10,10,'B','u8')
        for name,offset,count in [('kick',attack,22),('receive',defend,22),('shape',normal,20)]:
            table(f'{name}{side}',program,offset,count,'H','u16')
    roster=(REF/'captures/scenario-player-right-early-001/frame-002580-workram.bin').read_bytes()
    assert hashlib.sha256(roster).hexdigest()=='db2ae6089e2acd161f5fb165a554809599580477004567248072b7878b3e67d3'
    # Only the three immutable WORD speeds, no actor positions, timers,
    # input, controller selection or ball state from the reference run.
    speeds=b''.join(roster[a+0x40:a+0x46] for a in range(0x123c8,0x139c8,256))
    table('roster_speeds',speeds,0,66,'H','u16')
    skills=b''.join(roster[a+0x46:a+0x4c] for a in range(0x123c8,0x139c8,256))
    table('roster_skills',skills,0,len(skills),'B','u8')
    table('difficulty',roster,0x11b9c,1,'H','u16')
    # Nonzero BYTE selectors read raw PC-relative words; only the first three
    # are the authored jump table. Preserve adjacent ROM reads as data too.
    table('special_relative',program,0x14c3e,255,'H','u16')
    # The camera owns these 224 row scales. This scenario starts with the
    # camera from the checkpoint; no subsequent actor position is stored.
    table('captured_row_scales',seed,0xf820,224,'I','word')
    SOURCE.write_text('-- Generated by _ignore/tools/prepare_cart.py\nmodule<const>\n\n' +
                      '\n\n'.join(declarations)+'\n\nreturn {\n' +
                      ''.join(f'\t{k} = {k},\n' for k in exports)+'}\n')


def main():
    GEN.mkdir(parents=True,exist_ok=True)
    rom=(REGIONS/'maincpu.bin').read_bytes()
    assert hashlib.sha256(rom).hexdigest()=='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
    seed=(REF/'captures/native-m19-boundaries/neutral-at-boundary-workram.bin').read_bytes()
    assert hashlib.sha256(seed).hexdigest()=='ab48d9fddadfc43e9f967184d248736884bca098efadb600f2f9412e6765a831'
    rom_tables(rom,seed)
    match_art.pack(rom, REGIONS, REF/'captures/walk-controlled-001/frame-002580-palette.bin', GEN)
    catalog=json.loads((REF/'data/rebuild/audio-assets.json').read_text())
    commands = (0x0a,0x2a,0x52,0x5b,0x60,0x67,0x69,0x6b,0x6c,0x6d,0x6e,0x6f,0x70,0x71,0x74,0x7c,0x7e,0x88,0x89,0x9e)
    with (REGIONS/'taito_en_ensoniq.bin').open('rb') as src, mmap.mmap(src.fileno(),0,access=mmap.ACCESS_READ) as region:
        for command in commands:
            asset=f'pg_sfx{command:02x}'
            record,=[r for r in catalog['waveforms'] if command in r['controlled_sound_ids']]
            pcm=source_pcm(region,record['bank'],record['first_word'],record['last_word_inclusive'])
            assert hashlib.sha256(pcm).hexdigest()==record['source_pcm_sha256']
            with wave.open(str(GEN/(asset+'.wav')),'wb') as wav:
                wav.setparams((1,2,record['wav_header_rate'],len(pcm)//2,'NONE','not compressed'))
                wav.writeframes(pcm)
            print(hex(command),'source PCM frames, Hz:',record['sample_count'],record['wav_header_rate'])
    # This directory is owned by the packer. Removed auditions must not
    # keep entering subsequent builds after the selected game paths change.
    current = {f'pg_sfx{command:02x}.wav' for command in commands}
    for path in GEN.glob('pg_*.wav'):
        if path.name not in current: path.unlink()


if __name__ == '__main__': main()
