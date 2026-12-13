"""ROM layout shared by the EN asset compiler and the offline APU comparisons.

Positions at this boundary are samples of the 44.1 kHz conductor clock.
The independent instrument atlas and its seek offsets use the ES sample rate.
"""
import struct


def write_bank(path,period,carry,den,prefix,rate,voices,gains,ends,perm,attacks,count,slew):
    with path.open('wb') as f:
        n=len(gains)
        f.write(struct.pack('<9I',period,carry,den,n,count,prefix,rate,voices,len(slew)))
        f.write(struct.pack(f'<{n}H',*gains))
        if n&1:f.write(b'\0\0')
        f.write(struct.pack(f'<{n+1}I',*ends))
        f.write(bytes(perm)+bytes((-len(perm))%4))
        previous=0
        for sample,key,slot in attacks:
            delay=sample-previous
            assert 0<=delay<1<<18 and 0<=key<1<<10 and 0<=slot<voices
            f.write(struct.pack('<I',delay | key<<18 | slot<<28))
            previous=sample
        previous=0
        for at,level in slew:
            delay=at-previous
            assert 0<=delay<1<<19
            f.write(struct.pack('<I',delay | level<<19))
            previous=at


class MusicBank:
    """Read the very same stream consumed by game/music_player.lua."""
    def __init__(self,path):
        data=path.read_bytes()
        (self.period,self.carry,self.den,n,count,self.prefix,self.rate,self.voices,nfade)=struct.unpack_from('<9I',data)
        self.gains=struct.unpack_from(f'<{n}H',data,36)
        p=36+2*((n+1)&~1)
        self.ends=struct.unpack_from(f'<{n+1}I',data,p)
        p+=4*(n+1)
        self.perm=data[p:p+self.voices] if self.period else b''
        p+=(len(self.perm)+3)&~3
        self.attacks=[]
        at=0
        for word, in struct.iter_unpack('<I',memoryview(data)[p:p+4*count]):
            at+=word&0x3ffff
            self.attacks.append((at,(word>>18)&1023,word>>28))
        self.slew=[]
        at=0
        for word, in struct.iter_unpack('<I',memoryview(data)[p+4*count:]):
            at+=word&0x7ffff
            self.slew.append((at,word>>19))
        assert len(self.slew)==nfade
