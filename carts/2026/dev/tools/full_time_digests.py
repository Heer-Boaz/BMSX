"""Reduce independently observed World 2.2O display words; never an input to the cart."""
from pathlib import Path
import sys

def fold(h,*words):
    for w in words: h=((h^w)*16777619)&0xffffffff
    return h

def run(folder):
    lines=(folder/'debug.log').read_text().splitlines()
    def rows(tag):
        return [tuple(int(x,16) for x in line.split()[1:]) for line in lines if line.startswith(tag+' ')]
    def decimal(b): return 10*(b>>4)+(b&15)
    watch=rows('BCD');h=0x811c9dc5
    for tick,sec,cent,_ in watch: h=fold(h,tick,100*decimal(sec)+decimal(cent))
    print(folder.name,'watch',len(watch),f'{h:08x}')
    for tag in ('COACH','PLAYERS','PANEL'):
        data=rows(tag);h=0x811c9dc5
        for row in data: h=fold(h,*row)
        if data: print(tag,len(data),f'{h:08x}',f'{data[0][0]:04x}..{data[-1][0]:04x}')
    print('handoffs',' '.join(f'{pc:x}@{t:04x}' for t,pc,*_ in rows('END')))
    if rows('NEW'): print('new/live',rows('NEW'),rows('LIVE')[:1])
if __name__=='__main__':
    for arg in sys.argv[1:]:run(Path(arg))
