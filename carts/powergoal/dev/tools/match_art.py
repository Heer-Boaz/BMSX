"""Pack fixed-view F3 composite sprites as indexed pens, independent of kits.

Half-size LOD0, cropped to nonzero pens. One bounded page upload at a time,
no runtime image decode, variant atlas, or proportional allocation in game RAM.
"""
import mmap
import struct

from powergoal.animations import graphic_record, read_sequence
from powergoal.keeper_animations import selector_pointers, HOLD_SELECTORS, RELEASE_SELECTORS, DEFLECT_SELECTORS, DIVE_SELECTORS
from arcade_hw.taito_f3 import LOW_BYTES_PER_TILE, decode_palette, decode_tile


def pack(program, regions, palette_path, output):
    ids = {0x221,0x222,0x223,0x224,0x295,*range(0x146e,0x1476)}
    for table, count in [(0x15500,8),(0x155c4,24),(0x156ca,80),(0x159cc,32),
                         (0x159c4,48),(0x15788,32),(0x15780,56),(0x15b10,48),(0x15caa,16)]:
        base, = struct.unpack_from('>H',program,table)
        ids.update(range(base,base+count))
    # e810: runner, sideways adjustment and both e3be/e3ec kick sequences.
    for table, count in ((0x10d70,80),(0x10d18,80),(0x15564,16),(0xe3b8,88)):
        base,=struct.unpack_from('>H',program,table)
        ids.update(range(base,base+count))
    # 16994 high/low reception: the middle three pose groups are not used.
    base, = struct.unpack_from('>H',program,0x1696c)
    for offset in (0,8,40,48):
        ids.update(range(base+offset,base+offset+8))
    # 16b66 backward fall and its shared 16c16/17322 recovery.
    for table, count in [(0x16aaa,48),(0x16b5e,48),(0x16c06,8),(0x16c0e,24)]:
        base, = struct.unpack_from('>H',program,table)
        ids.update(range(base,base+count))
    for pos in (0x1072a,0x10730):
        base, = struct.unpack_from('>H',program,pos)
        ids.update(base+n for n in (4,12,20))
    # LOD0 of the reachable keeper body/hand selectors. The shared pen
    # images need not be duplicated for the two airborne render words.
    sequences={(p,None,True) for p in (0x21894,0x218ac,0x218dc,0x21930,0x21e94,
               0x21eb4,0x21f14,0x21f74,0x21f8c)}
    sequences.update(((0x219b4,0x22780,True),(0x21f24,0x226f0,True),(0x21f34,0x226f2,True)))
    for selector in (*HOLD_SELECTORS,*RELEASE_SELECTORS,*DEFLECT_SELECTORS,*DIVE_SELECTORS):
        for side in (0,1):
            for direction in range(8):
                for shot in (0,128):
                    for facing in (direction*32,(direction*32+1)&255):
                        r=selector_pointers(program,selector,side,direction,0,shot_direction=shot,facing=facing)
                        sequences.add((r['sequence_address'],r.get('overlay_table'),False))
    for sequence, overlay, directional in sequences:
        for i, entry in enumerate(read_sequence(program,sequence)['entries']):
            base=entry['graphic_id']
            ids.update(range(base,base+(8 if directional else 1)))
            if overlay is not None:
                base,=struct.unpack_from('>H',program,overlay+i*2)
                ids.update(range(base,base+(8 if directional else 1)))
    images, tile_cache = {}, {}
    with (
        (regions/'sprites.bin').open('rb') as lo,
        (regions/'sprites_hi.bin').open('rb') as hi,
        mmap.mmap(lo.fileno(), 0, access=mmap.ACCESS_READ) as low,
        mmap.mmap(hi.fileno(), 0, access=mmap.ACCESS_READ) as high,
    ):
        planes = {'sprites': low, 'sprites_hi': high}
        tile_count = len(low) // LOW_BYTES_PER_TILE
        for ident in sorted(ids):
            r=graphic_record(program,ident)
            ctl,cols,rows=r['control'],r['columns'],r['rows']
            w,h=cols*16,rows*16
            fx,fy=bool(ctl&0x8000),bool(ctl&0x4000)
            left=r['offset_x'] if fx else -r['offset_x']-w
            top=r['offset_y'] if fy else -r['offset_y']-h
            sx=0 if bool(ctl&0x100)^fx else 15
            sy=0 if bool(ctl&0x200)^fy else 15
            out=bytearray(w*h//4)
            for x in range(w//2):
                px=x*2+1; cx=px//16 if fx else cols-1-px//16
                for y in range(h//2):
                    py=y*2+1; cy=py//16 if fy else rows-1-py//16
                    n=r['tile_ids'][cx*rows+cy]%tile_count
                    if n not in tile_cache:
                        tile_cache[n] = decode_tile(planes, 'sprites', n)
                    out[y*(w//2)+x]=tile_cache[n][((py&15)^sy)*16+((px&15)^sx)]&63
            coords=[(i%(w//2),i//(w//2)) for i,pen in enumerate(out) if pen]
            xmin,xmax=min(x for x,y in coords),max(x for x,y in coords)+1
            ymin,ymax=min(y for x,y in coords),max(y for x,y in coords)+1
            image=b''.join(out[y*(w//2)+xmin:y*(w//2)+xmax] for y in range(ymin,ymax))
            images[ident]=xmax-xmin,ymax-ymin,left//2+xmin,top//2+ymin,ctl&255,image
    pages=[bytearray(65536)]
    shelves=[[]]
    placed={}; records={};banks=set()
    for ident,(w,h,dx,dy,bank,pixels) in sorted(images.items(),key=lambda kv:(-kv[1][1],kv[0])):
        key=w,h,pixels
        if key not in placed:
            for page,rows in enumerate(shelves):
                choice=next((row for row in rows if row[2]>=h and row[0]+w<=256),None)
                if choice: break
                y=rows[-1][1]+rows[-1][2] if rows else 0
                if y+h<=256:
                    choice=[0,y,h];rows.append(choice);break
            else:
                page=len(pages);choice=[0,0,h];shelves.append([choice]);pages.append(bytearray(65536))
            x,y=choice[:2];choice[0]+=w
            for row in range(h):pages[page][(row+y)*256+x:(row+y)*256+x+w]=pixels[row*w:row*w+w]
            placed[key]=(page,x,y)
        page,x,y=placed[key]
        records[ident]=struct.pack('<Hbb8B',ident,dx,dy,x,y,w,h,page,bank,0,0)
        for kit in (0,2,3,5,0x31,0x32):banks.add((bank+4*kit)&255)
    header=struct.pack('<4I',len(records),len(pages),16+12*len(records),len(banks))
    (output/'pg_sprites.bin').write_bytes(header+b''.join(records[i] for i in sorted(records))+b''.join(pages))
    palette=decode_palette(palette_path.read_bytes())
    # F3 ORs pen bits with the bank address. A zero pen is transparent,
    # including when the palette color itself is opaque.
    pal=bytearray()
    for bank in sorted(banks):
        colors=[0]
        for pen in range(1,64):
            r,g,b=palette[0x1000+((bank<<4)|pen)]
            colors.append(0x8000|(r>>3)|((g>>3)<<5)|((b>>3)<<10))
        pal+=struct.pack('<I64H',bank,*colors)
    (output/'pg_palette.bin').write_bytes(pal)
    print(f'{len(ids)} graphic records, {len(placed)} distinct indexed poses, {len(pages)} texture pages, {len(banks)} CLUT rows')
