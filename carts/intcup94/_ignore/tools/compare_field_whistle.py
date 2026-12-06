"""Measure the whistle IN two stadium mixes against the isolated original ES attack.
Keep the broadband result. Select the loudest 1 kHz band from the isolated whistle
alone (before reading either match); crowd, commentary and the other effects remain on.
"""
import argparse
import csv
from pathlib import Path
import wave
import numpy as np
from compare_audio import locate

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('probe',type=Path,help='probe_sound.lua, isolated command 22')
parser.add_argument('mame',type=Path,help='capture_discipline.py --challenge b --wav: field.wav')
parser.add_argument('libretro',type=Path,help='Stereo S16 callback, from noticed landing to end whistle window')
args=parser.parse_args()
rate=48000
with (args.probe/'effects.csv').open() as stream:
    attack=next(float(r['time']) for r in csv.DictReader(stream) if int(r['cue'])==0x22)
with wave.open(str(args.probe/'original.wav')) as wav:
    assert (wav.getframerate(),wav.getsampwidth(),wav.getnchannels())==(rate,2,2)
    wav.setpos(round((attack+.05)*rate))
    phrase=np.frombuffer(wav.readframes(round(.12*rate)),'<i2').reshape(-1,2)[:,0]
size=len(phrase)
window=np.hanning(size)
ref=np.fft.rfft(phrase*window)
power=np.abs(ref)**2
bins=np.fft.rfftfreq(size,1/rate)//1000
band=np.bincount(bins.astype(int),weights=power).argmax()
selected=bins==band
ref=ref[selected]
print(f'reference: {1000*band}..{1000*band+999} Hz holds {power[selected].sum()/power.sum():.3%} of the energy')

def compare(name,pcm,start):
    corr,offset,gain=locate(pcm,phrase,0,len(pcm))
    received=np.fft.rfft(pcm[offset:offset+size]*window)[selected]
    coeff=np.vdot(ref,received).real/(np.linalg.norm(ref)*np.linalg.norm(received))
    print(f'{name}: sample={offset+start} broadband={corr:.4f} gain={gain:.3f} whistle_band={coeff:.4f}')
    assert coeff>.9

with wave.open(str(args.mame)) as wav:
    assert (wav.getframerate(),wav.getsampwidth(),wav.getnchannels())==(rate,2,2)
    # A80 follows notice A74. Pass at A66 is at frame 2896 on this cold cabinet.
    start=round(((2896+0xa80-0xa66)*28296/1667875-.5)*rate)
    wav.setpos(start)
    original=np.frombuffer(wav.readframes(rate),'<i2').reshape(-1,2)[:,0]
compare('World field',original,start)
native=np.memmap(args.libretro,dtype='<i2',mode='r').reshape(-1,2)
compare('Libretro field',native[:,0],0)
