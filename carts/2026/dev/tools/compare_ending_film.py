"""Compare the three World endings' task exits and their independent visible planes.

The cart never reads the captures. MAME records the actor RAM, CPU entry points,
line RAM, palette, playfield and presented frame; the guest computes its own film.
"""
import argparse
import csv
from functools import cache
import json
from pathlib import Path
import struct

import numpy as np
from f3_palette import rgb555
from raster_capture import pixels
from intcup94 import load_regions
from playfield_tiles import flipped_tile
from stadium_pixels import sample, within_one_pixel
from staff_roll import staff_blue


def clock(folder):
    events=[]
    for line in (folder/'debug.log').read_text().splitlines():
        p=line.split()
        if p and p[0] in ('FILM','CUP'):
            events.append((int(p[1],16),int(p[2],16)))
    origin,=[t for t,pc in events if pc==0x25c9e]
    at=lambda pc:[t-origin for t,k in events if k==pc]
    start,=at(0x27494);stop,=at(0x25db2)
    return dict(music=start,field_steps=at(0x27264),retire_cast=at(0x27276),
                exit_edge=at(0x2730a)[0],exit_steps=at(0x2730e),stop=stop)


def state(folder):
    packed=(folder/'actors.bin').read_bytes()
    with (folder/'film.csv').open() as f:
        rows=list(csv.DictReader(f))
    out={}
    for age in (600,900,1500,1800,2400):
        xy=head=0x811c9dc5
        for i in range(22):
            x,y,_,facing=struct.unpack_from('<4H',packed,(22*age+i)*16)
            for word in x,y:xy=((xy^word)*16777619)&0xffffffff
            if i<11:head=((head^facing)*16777619)&0xffffffff
        r=rows[age]
        out[age]=[f'{xy:08x}',f'{head:08x}',*[((int(r[k])+32768)&65535)-32768
                        for k in ('angle','height','focal','scroll_x','scroll_y')]]
    return out


def compare(rom,world,manual,guest):
    regions, _ = load_regions(rom, 'maincpu', 'tilemap', 'tilemap_hi')
    # The first twelve C0 pens form the name gradient, independent of
    # the stadium, players and confetti in these exposures.
    blue=[c&0x7fff for c in staff_blue(regions['maincpu'])][:12]
    @cache
    def cell(attr,code):
        pens=np.frombuffer(flipped_tile(regions,code,attr),np.uint8).reshape((16,16)).astype(np.int32)
        return np.where(pens,((attr&511)<<4)|pens,0)
    result=[]
    for i,mid in enumerate((2529,3660,2656)):
        src=world[i]
        natural=clock(src);pad=clock(manual[i]);end=natural['retire_cast']
        assert end==[[2559],[3689],[2686]][i] and pad['stop']-pad['exit_edge']==(72,65,72)[i]
        assert natural['stop']==(5805,5805,5809)[i]
        raster={}
        ages=(340,900,1500,2400,*sorted((mid,3300,3600)),3900,5170)
        if i==2:
            # 26022 writes two 32-pen rows per player. Read the actual
            # palette after all exchanges, not the colours as drawn by BMSX.
            pal=rgb555(np.fromfile(src/f'film-{mid}.pal','>u4').astype(np.int32))
            kits=np.stack([pal[(bank+2*n)*16:(bank+2*n)*16+32]
                           for bank in (0x180,0x1a0,0x1c0,0x1e0) for n in range(11)]).reshape(4,11,32)
            for side in range(2):
                assert np.array_equal(kits[side+2,:,1:6],kits[1-side,:,1:6])
                assert np.array_equal(kits[side+2,:,6:],kits[side,:,6:])
            # At these two close views there is no stand: exclude the
            # field, lettering and confetti colours, including shared black.
            pf_colours={int(pal[(bank<<4)|pen]) for bank in (0x1a,0x2a,0x30,0x68,6,0xc0,0xe0)
                        for pen in range(32)}
            shirt=set(kits[2:,:,1:6].ravel())-pf_colours
            figure=set(kits[:,:,1:].ravel())-pf_colours
        for j,age in enumerate(ages):
            prefix=src/f'film-{age:04}'
            arcade=pixels(prefix.with_suffix('.png'),False)
            bmsx=pixels(guest/f'frame_{1+len(ages)*i+j:05}.png',True)
            obs=raster[age]=dict(equal=int(np.sum(arcade==bmsx)),raster=arcade.size)
            if age==340:
                # The medal opening sees the goal at extreme magnification.
                # Subtract the visible playfields from the sprite bank so
                # shared inks in the stand cannot stand in for the boards.
                if i==1:
                    palette=rgb555(np.fromfile(prefix.with_suffix('.pal'),'>u4').astype(np.int32))
                    boards=np.isin(arcade,list(set(palette[0x11e1:0x1200])-{0,0x7fff}))
                for pf,title in enumerate(('credits','confetti','ground')):
                    indices,ink,_,stand=sample(prefix,pf,cell)
                    mask=(indices!=0)&(arcade==ink)
                    total=int(np.sum(mask));same=int(np.sum(bmsx[mask]==ink[mask]))
                    obs[title]=[same,total]
                    if i==1:boards[mask]=False
                    if pf<2:
                        assert same==total and total>2500,(i,title,same,total)
                    else:
                        # PF2 switches to terrace tiles above the running track.
                        # Use the match-camera tolerances on the moving pitch.
                        pitch=mask&~stand[:,None]
                        count=int(pitch.sum())
                        exact=int(np.sum(bmsx[pitch]==ink[pitch]))
                        near=within_one_pixel(bmsx,ink,pitch)
                        obs['pitch']=[exact,count]
                        obs['pitch_near']=near
                        assert count>500 and exact>=.70*count and near>=.93*count,obs
                if i==1:
                    # Same PF3 tolerances as the match cameras in stadium_pixels.
                    indices,ink,_,_=sample(prefix,3,cell)
                    net=(indices!=0)&(arcade==ink)
                    boards[net]=False
                    visible=int(boards.sum())
                    matched=int(np.sum(arcade[boards]==bmsx[boards]))
                    obs['board_ink']=[matched,visible]
                    assert visible>0 and matched>=.80*visible,obs
                    total=int(net.sum())
                    near=within_one_pixel(bmsx,ink,net)
                    obs['net']=[int(np.sum(bmsx[net]==ink[net])),total]
                    obs['net_near']=near
                    assert total>500 and obs['net'][0]>=.95*total and near>=.99*total,obs
            if age in (900,2400):
                # PLANNER leaves with one zoom across the whole page.
                # SOUND enters from opposite edges on alternate lines.
                # Compare both directions, allowing for GP0 UV rounding.
                groups=(('planner_exit',slice(None)),) if age==900 else (
                    ('names_even',slice(0,None,2)),('names_odd',slice(1,None,2)))
                threshold=.80 if age==900 else .90
                for title,rows in groups:
                    ref,guest_rows=arcade[rows],bmsx[rows]
                    mask=np.isin(ref,blue)
                    same=int(np.sum(mask & (ref==guest_rows)))
                    total=int(mask.sum())
                    drawn=int(np.isin(guest_rows,blue).sum())
                    obs[title]=[same,total,drawn]
                    assert total>0 and same>=threshold*max(total,drawn),(i,title,obs[title])
            if age==mid:
                # Middle of an eight-tick latch window, not the scanout
                # at its edge. Measure the actual pitch on both machines.
                for k,frame in [('world_grass',arcade),('guest_grass',bmsx)]:
                    obs[k]=[int(np.median((frame[190:220]>>shift)&31)) for shift in (0,5,10)]
                assert max(abs(a-b) for a,b in zip(obs['world_grass'],obs['guest_grass']))<=1,obs
            if i==2 and age in (900,1500):
                for title,colours in [('fabric',shirt),('exchange_actors',figure)]:
                    mask=np.isin(arcade,list(colours))
                    total=int(np.sum(mask));same=int(np.sum(arcade[mask]==bmsx[mask]))
                    obs[title]=[same,total]
                    assert total>=60 and same>=.92*total,(title,age,same,total)
            if age==3600 and i==1:
                # The medal film still has a background. Its roll starts
                # with the lap film, whose field has already gone black.
                lap=pixels(world[0]/'film-3600.png',False)
                ink=lap!=0
                assert np.array_equal(arcade[ink],lap[ink])
                obs['officials']=int(ink.sum())
                assert np.array_equal(bmsx[ink],lap[ink])
            elif age in (3600,3900,5170):
                # Includes all blank cells between the new cast lines.
                assert obs['equal']==arcade.size,(i,age,obs)
        result.append(dict(film=i+1,natural=natural,pad=pad,actors=state(src),pictures=raster))
    return result


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('rom',type=Path);p.add_argument('guest',type=Path)
    p.add_argument('--world',type=Path,nargs=3,required=True,help='natural lap, medals, exchange')
    p.add_argument('--manual',type=Path,nargs=3,required=True,help='same films; pad at age 2510, 3600, 5170')
    p.add_argument('--json',type=Path)
    a=p.parse_args();rows=compare(a.rom,a.world,a.manual,a.guest)
    if a.json:a.json.write_text(json.dumps(rows,indent=2)+'\n')
    for r in rows:
        print('World film',r['film'],'cast off',r['natural']['retire_cast'],'manual exit',r['pad']['stop'],
              'opening PF (equal, visible):',r['pictures'][340]['credits'],r['pictures'][340]['confetti'])
