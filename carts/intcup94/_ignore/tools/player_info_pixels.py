"""Read the four World FIX lines in the public video, independently of all cart assets.

Use character RAM and DAC palette from the original cabinet. A blank pen shows
the field: compare all *opaque* pens (including black), not the stadium behind it.
"""
import argparse
import csv
from pathlib import Path
import struct
import numpy as np
from PIL import Image

# MAME F3: a 64-cell row, two bytes per 8x8 tile; 2a248 writes backwards.
# Raw bus addresses of the first four cursor origins, not fitted to the cart.
ROWS=((0x61c532,10),(0x61c436,13),(0x61c332,9),(0x61c230,8))
XY=[(8*(39-(((a-2)//2)&63)),8*(29-((a-0x61c002)//128))) for a,n in ROWS]


class Fix:
    def __init__(self,prefix):
        nibbles=np.frombuffer(prefix.with_suffix('.chr').read_bytes(),dtype=np.uint8).reshape(256,8,4)
        self.pens=np.empty((256,8,8),np.uint8)
        self.pens[:,:,::2]=nibbles>>4;self.pens[:,:,1::2]=nibbles&15
        colors=np.frombuffer(prefix.with_suffix('.pal').read_bytes(),dtype='>u4').reshape(2,16)
        self.rgb=((colors>>19)&31)|((colors>>6)&0x3e0)|((colors<<7)&0x7c00)
        self.codes=sorted(b'.:0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ',
                          key=lambda c:np.count_nonzero(self.pens[c]),reverse=True)

    @staticmethod
    def pixels(path):
        c=np.asarray(Image.open(path).convert('RGB'),dtype=np.uint16)
        if c.shape[0]==240:c=c[8:232]
        assert c.shape==(224,320,3),c.shape
        return (c[:,:,0]>>3)|((c[:,:,1]>>3)<<5)|((c[:,:,2]>>3)<<10)

    def verify(self,screen,rows):
        count=0
        for line,((x,y),(_,n),chars) in enumerate(zip(XY,ROWS,rows,strict=True)):
            assert n==len(chars)
            for i,c in enumerate(chars):
                pens=self.pens[c]; opaque=pens!=0
                actual=screen[y:y+8,x+8*i:x+8*i+8][opaque]
                colors=self.rgb[int(line!=1),pens[opaque]]
                assert np.array_equal(actual,colors),(line,i,chr(c),int((actual==colors).sum()),len(actual))
                count+=len(actual)
        return count

    def read(self,screen):
        # Distinguish the FIX layer from arbitrarily coloured pitch pixels.
        # All non-space World characters have a dark outline and coloured ink.
        rows=[]
        for line,((x,y),(_,n)) in enumerate(zip(XY,ROWS,strict=True)):
            cells=screen[y:y+8,x:x+8*n].reshape(8,n,8).transpose(1,0,2)
            result=bytearray(b' '*n)
            for c in self.codes:
                pens=self.pens[c];mask=pens!=0
                if not mask.any():continue
                match=np.all(cells[:,mask]==self.rgb[int(line!=1),pens[mask]],axis=1)
                for i in np.flatnonzero(match):
                    if result[i]==32: result[i]=c
            # The World glyphs O and o are identical in character RAM.
            if line==0 and result[6]==ord('O'): result[6]=ord('o')
            rows.append(bytes(result))
        return rows


def original_lines(prefix):
    words=struct.unpack('>40H',prefix.with_suffix('.fix').read_bytes())
    rows=[];i=0
    for j,(_,n) in enumerate(ROWS):
        row=words[i:i+n];i+=n
        assert all(w>>8==(0x80 if j==1 else 0x82) for w in row if w&255!=32)
        rows.append(bytes(w&255 for w in row))
    return rows


def world(directory,program):
    trace=[l.split() for l in (directory/'debug.log').read_text().splitlines()]
    names=[int(r[2],16) for r in trace if r[:1]==['NAME']]
    issued=[r for r in trace if r[:1]==['SHOW']]
    clears={(int(r[1],16),r[2]) for r in trace if r[:1]==['CLEAR']}
    with (directory/'panels.csv').open() as f: changes=list(csv.DictReader(f))
    totals=[]
    for r in changes:
        ix=int(r['panel']);tick=int(r['tick']);prefix=directory/f'panel-{ix}-on'
        fix=Fix(prefix)
        if r['change']=='clear':
            assert any(at==tick for at,_ in clears)
            off=directory/f'panel-{ix}-off'
            assert all(not row.strip() for row in original_lines(off))
            assert all(not row.strip() for row in fix.read(fix.pixels(off.with_suffix('.png'))))
            continue
        _,at,caller,actor,flags,role,member,g,f,team0,team1=issued[ix-1]
        assert int(at,16)==tick
        lines=original_lines(prefix); side=(int(flags,16)>>8)&1
        team=int(team1 if side else team0,16)
        if program:
            assert lines[0][:3]==program[0x2a3a2+4*team:0x2a3a5+4*team]
            assert lines[1]==program[names[ix-1]:names[ix-1]+13]
        assert lines[0].endswith(f'No.{11-int(role,16):2d}'.encode())
        assert lines[2]==f'SCORE:{int(g,16):3d}'.encode() and lines[3]==f'FOUL:{int(f,16):3d}'.encode()
        screen=fix.pixels(prefix.with_suffix('.png'))
        hit=fix.verify(screen,lines);assert fix.read(screen)==lines
        print(f'{caller} actor {actor}, country {team}, role {role}, '
              f'name ROM {names[ix-1]:06X}:',*(s.decode() for s in lines),f'({hit} opaque pens)')
        totals.append(hit)
    assert totals and len(totals)==len(names)==len(issued)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('world',type=Path)
    p.add_argument('--screen',type=Path,help='Inspect an independent native release screenshot or directory')
    p.add_argument('--program',type=Path,help='Reconstructed World program: verify original name pointers and countries')
    e=p.add_mutually_exclusive_group()
    e.add_argument('--expect',help='Require all four rows and all opaque pixels of this original FIX snapshot, e.g. panel-2-on')
    e.add_argument('--clear',action='store_true',help='Require no panel glyphs on this pitch screenshot')
    a=p.parse_args()
    if not a.screen:
        world(a.world,a.program.read_bytes() if a.program else None)
    else:
        f=Fix(a.world/(a.expect or 'panel-1-on'));prev=[]
        paths=sorted(a.screen.glob('*.png')) if a.screen.is_dir() else [a.screen]
        assert paths
        for path in paths:
            img=f.pixels(path);rows=f.read(img)
            if a.expect:
                original=original_lines(a.world/a.expect)
                assert rows==original,(path,rows,original)
            if a.clear: assert all(not row.strip() for row in rows),(path,rows)
            if rows!=prev:
                print(path.name,*(r.decode() for r in rows),f.verify(img,rows))
                prev=rows
