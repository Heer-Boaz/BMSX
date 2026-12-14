"""Audio null test. Never use the silent control cartridge as a deliverable.

Keep the ROM layout, notes, timing and every game switch. Zero just the two
announcement gains in a private copy. Subtract the public callbacks to isolate
the spoken note in a real field mix, then compare to the independent World DAC.
"""
import argparse
import csv
from pathlib import Path
import struct
from mmap import mmap
from shutil import copyfile
import wave
import numpy as np
from compare_audio import locate

RATE=48000


def control(cart,out,table):
    scores=table.read_bytes()
    copyfile(cart,out)
    with out.open('r+b') as f, mmap(f.fileno(),0) as image:
        base=image.find(scores)
        assert base>=0 and image.find(scores,base+1)==-1
        i=0;changed=set()
        while i<len(scores):
            cue,n=struct.unpack_from('<2I',scores,i)
            if cue in (0x0e,0x4a):
                assert n==1 and struct.unpack_from('<I',scores,i+20)[0]>0
                struct.pack_into('<I',image,base+i+20,0);changed.add(cue)
            i+=8+16*n
        assert changed=={0xe,0x4a} and i==len(scores)


def original(probe,cue):
    with (probe/'effects.csv').open() as f:
        t=float(next(r for r in csv.DictReader(f) if int(r['cue'])==cue)['time'])
    with wave.open(str(probe/'original.wav')) as f:
        assert (f.getframerate(),f.getsampwidth(),f.getnchannels())==(RATE,2,2)
        f.setpos(round(t*RATE))
        return np.frombuffer(f.readframes(2*RATE),'<i2').reshape(-1,2)[:,0].astype(float)


def compare(args):
    cue=args.cue;ref=original(args.probe,cue)
    def pcm(path):return np.fromfile(path,'<i2').reshape(-1,2).astype(np.int32)
    audible=pcm(args.paid);silent=pcm(args.control)
    assert audible.shape==silent.shape
    delta=audible-silent
    assert np.array_equal(delta[:,0],delta[:,1]),"announcer is centered in the stereo mix"
    live=audible[:,0];note=delta[:,0]
    # One alignment on an early phrase for every window, including release.
    first=RATE//20
    corr,at,_=locate(note,ref[first:first+RATE//2],0,len(note))
    assert corr>.97
    origin=at-first
    print(f'cue {cue:02X}: attack at output sample {origin}, calibration {corr:.4f}')
    def window(lo,hi,arcade=ref):
        a,b=round(lo*RATE),round(hi*RATE)
        y=arcade[a:b];y=y-y.mean()
        ys=y@y
        for label,x in (('paid',live),('difference',note)):
            x=x[origin+a:origin+b];x=x-x.mean()
            gain=(x@y)/ys;corr=(x@y)/np.sqrt((x@x)*ys)
            print(f'  {label} {lo:.2f}..{hi:.2f}s: corr={corr:.4f} gain={gain:.3f}')
        return corr,gain
    corr,gain=window(.05,1.15 if cue==14 else 1.50)
    assert corr>.97 and .9<gain<1.1
    if cue==0x4a:
        corr,gain=window(1.40,1.58)
        assert corr>.94 and .8<gain<1.2
        # The same original recording without KEY OFF is not the field envelope.
        print('  negative control: un-gated original')
        _,unreleased=window(1.40,1.58,original(args.ungated,cue))
        assert unreleased<.45*gain


parser=argparse.ArgumentParser(description=__doc__)
cmd=parser.add_subparsers(dest='operation',required=True)
p=cmd.add_parser('control');p.add_argument('cart',type=Path);p.add_argument('out',type=Path)
p.add_argument('--table',type=Path,default=Path(__file__).resolve().parents[1]/'generated/ic_voices.bin')
p=cmd.add_parser('compare');p.add_argument('cue',type=lambda x:int(x,0),choices=(14,74))
p.add_argument('probe',type=Path);p.add_argument('paid',type=Path);p.add_argument('control',type=Path)
p.add_argument('--ungated',type=Path)
a=parser.parse_args()
if a.operation=='control':control(a.cart,a.out,a.table)
else:compare(a)
