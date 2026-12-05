"""Observations only: fold writes from a cold 2.2O right-route --trace-goal capture."""
from pathlib import Path
import sys

log=(Path(sys.argv[1])/'debug.log').read_text().splitlines()
def rows(event):
    return [tuple(int(v,16) for v in line.split()[1:]) for line in log if line.startswith(event+' ')]
def fold(h,*values):
    for v in values:
        h=((h^v)*16777619)&0xffffffff
    return h
def swapped(r):
    return ((r<<16)|(r>>16))&0xffffffff
balls=rows('BALL')
assert [r[0] for r in balls]==list(range(0x13b9,0x1429))
flight=mesh=layers=scroll=0x811c9dc5
for t,x,y,z,flags,speed,heading,vz in balls:
    flight=fold(flight,swapped(x),swapped(y),swapped(z),flags,speed,heading,vz)
for t,g,x,hold in rows('NETART'):
    mesh=fold(mesh,t,g,x)
# Latch original tilemap writes until cleared. Durations and frame choice
# come exclusively from the observed 68020 writes, NOT from the cart.
zoom=dict(rows('ZOOM'))
portrait={(r[0],r[1]):r[4] for r in rows('COACH')}
off,=rows('GOALOFF')[0];clear,=rows('PANELOFF')[0]
z=left=right=-1
for t in range(0x13b9,0x145e):
    z=-1 if t==off else zoom.get(t,z)
    left=-1 if t==clear else portrait.get((t,0),left)
    right=-1 if t==clear else portrait.get((t,1),right)
    layers=fold(layers,z,left,right)
for t,x in rows('SLIDE'):
    scroll=fold(scroll,t,(x&65535)^32768)
print('ball %08x over %d ticks, net %08x over %d composites' % (flight,len(balls),mesh,len(rows('NETART'))))
print('panels and GOAL %08x over %d ticks, score slide %08x over %d calls' %
      (layers,0x145e-0x13b9,scroll,len(rows('SLIDE'))))
