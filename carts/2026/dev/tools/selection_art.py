"""World paid selection, 1b600 (members) and 1bda0/1c89a (countries)."""
import struct

from field_hud import char_panel
from playfield_tiles import tile_rectangle
from f3_palette import packed_color


def selection_shapes(rom):
    for i,ptr in enumerate((0x38b24,0x39afe)):
        yield 0x1cb0+i,0x105,*tile_rectangle(rom,ptr)
    for m in range(8):
        for j,base in enumerate((0x1c782,0x1c7a2,0x1c7c2)):
            ptr,=struct.unpack_from('>I',rom,base+4*m)
            yield 0x1cb8+8*j+m,0x170+m if j==0 else 0x10f,*tile_rectangle(rom,ptr)
    # 1c928 draws '1P' / '2P' in the PF font at the foot of the portrait.
    for i in range(2):
        yield (0x1cd0+i,0x178+i,2,1,[struct.unpack_from('>H',rom,0x37732+2*k)[0] for k in (i+1,0x19)])


def selection_pens(rom):
    # 1cdbc..1ceba: original two-station FIX legends; 24b8 terminates with ff.
    for i,p in enumerate((0x1cd76,0x1cd94,0x1ce4c,0x1ce6a,0x1ce94,0x1cea6,0x1ceba,0x1cede)):
        line=rom[p:rom.index(0,p)]
        yield 0x1cd2+i,0x10b,*char_panel(rom,[line],0x8200)
    for i in range(10):
        yield 0x1cda+i,0x10b,*char_panel(rom,[[0x30+i]],0x8200)


def selection_cluts(rom,portrait_colors):
    levels=rom[0x336e:0x338e]
    for i,addr in enumerate((*range(0x33496,0x33696,64),0x1b2a0,0x1b2e0)):
        colors=[0]+[packed_color(rom,addr+2*k,levels) for k in range(1,32)]
        if f'captain/{i}' in portrait_colors:
            colors.extend(portrait_colors[f'captain/{i}'])
        yield 0x170+i,colors
    # 1c3e8 / 4582: bank 32/34 fades a selected flag by twelve DAC steps.
    for n in range(1,13):
        dark=bytes(max(0,v-6*n) for v in levels)
        yield 0x179+n,[0]+[packed_color(rom,0x33456+2*k,dark) for k in range(1,32)]


def pack_selection(rom,out):
    region,=struct.unpack_from('>H',rom,0x7fffe)
    grid=0x1c688+30*(region-1)
    data=bytearray(rom[grid:grid+30])
    # Normalize the self-relative word offsets, keep the count and triples
    # (spark X,Y,DBRA delay) directly accessible in mapped ROM.
    for n in range(8):
        p=0x1c97c+2*n
        data.append(p+struct.unpack_from('>H',rom,p)[0]-0x1c98c)
    data+=rom[0x1c98c:0x1c9b8]+rom[0x1c13a:0x1c146]
    data+=rom[0x1c954:0x1c964]+rom[0x1c9f4:0x1ca1b]+rom[0x1ca1b:0x1ca42]
    (out/'ic_select.bin').write_bytes(data)
