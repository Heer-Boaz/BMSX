"""Recompute the guest keeper observations from the local 2.5O program.

Three different proofs: natural whole-machine observations, isolated original
actor slots vs. the C reconstruction, and near-view guest test expectations.
Nothing here or in the captures is a data source for a running cartridge.
"""
import argparse
import ctypes as C
import hashlib
import json
from pathlib import Path
import random
import re
import struct
import sys
from unicorn import UC_HOOK_CODE
from taito_football.reference_cpu import ActorMachine, RAM, SIZE, STACK, digest
from study import REF, ROM
from match_oracle import Effect

sys.path.insert(0,str(REF/'scripts'))
from validate_keeper import ACTOR, CONTEXT, BALL, RETURN, SHA, Result, Pair, w16, w32, r16, r32
P8, P16 = C.POINTER(C.c_uint8), C.POINTER(C.c_int16)
BUFFER = C.c_uint8*SIZE
PLAN = (0x16,0x18,0x1a,0x1c,0x1e,0x20,0x22,0x24,0x26)
def byte(b,a): return b[a-RAM]
def sha(b): return hashlib.sha256(b).hexdigest()


class Oracle:
    def __init__(self):
        self.rom=ROM.read_bytes()[:0x100000]
        assert sha(self.rom)==SHA
        self.program=(C.c_uint8*len(self.rom)).from_buffer_copy(self.rom)
        self.q=(C.c_int16*256)(*struct.unpack_from('>256h',self.rom,0x208a))
        self.lib=C.CDLL(str(REF/'build/native/libpowergoal_preview.so'))
        self.lib.powergoal_keeper_plan.argtypes=[P8,C.c_uint32,C.c_uint32,P8,P16]
        self.lib.powergoal_keeper_tick.argtypes=[P8,C.c_uint32,C.c_uint32,P8,P16]
        self.lib.powergoal_keeper_tick.restype=Result
        self.lib.powergoal_keeper_continue.argtypes=[P8,C.c_uint32,C.c_uint32,C.c_uint32,P8,P16]
        self.lib.powergoal_keeper_continue.restype=Result
        self.machine=ActorMachine(self.rom,bytes(SIZE),ACTOR)
        self.sounds=[]; self.images=[]
        def observe(cpu,pc,size,user):
            if pc==0x1886: self.sounds.append(self.machine.word(self.machine.reg('A7')+4))
            else: self.images.append(self.machine.reg('D0')&65535)
        for pc in (0x1886,0x9e4,0xaee,0x52be,0x31a0,0x3220,0xa36,0x1a4e,0xa8a):
            self.machine.cpu.mem_write(pc,b'\x4e\x75')
            if pc in (0x1886,0x31a0): self.machine.cpu.hook_add(UC_HOOK_CODE,observe,begin=pc,end=pc)

    def effective(self,b,a):
        raw=r32(b,a+0xde)
        if raw>>24 or r16(b,a+0xe2)==r16(b,a+0xe4): return raw&0xffffff
        return struct.unpack_from('>I',self.rom,0x1bef0+4*r16(b,a+0xe2))[0]

    def original(self,b,a,c,entry,stop):
        m=self.machine
        m.cpu.mem_write(RAM,bytes(b));m.put('A2',a);m.put('A6',c);m.put('A5',0x410000);m.put('A7',STACK)
        m.cpu.mem_write(STACK,struct.pack('>I',RETURN));self.sounds.clear();self.images.clear()
        m.cpu.emu_start(entry,stop,count=2000000)
        assert m.reg('PC')==stop and m.reg('A7')==STACK+(4 if stop==RETURN else 0),(hex(entry),hex(m.reg('PC')))
        return bytearray(m.cpu.mem_read(RAM,SIZE))

    def plan(self,b,original=True):
        n=BUFFER.from_buffer_copy(b)
        self.lib.powergoal_keeper_plan(n,ACTOR,CONTEXT,self.program,self.q)
        if original:
            observed=self.original(b,ACTOR,CONTEXT,0x22eea,RETURN)
            assert bytes(n)==observed
        return bytes(n)

    def slot(self,b,a,c,entry):
        n=BUFFER.from_buffer_copy(b)
        if entry==0x1be9a: r=self.lib.powergoal_keeper_tick(n,a,c,self.program,self.q)
        else: r=self.lib.powergoal_keeper_continue(n,a,c,entry,self.program,self.q)
        assert not r.external_entry,hex(r.external_entry)
        return bytes(n), [e.id for e in r.events[:r.event_count] if e.kind==1], [e.id for e in r.events[:r.event_count] if e.kind==5]


def natural(o,root):
    def checked(directory,meta,name):
        b=(directory/name).read_bytes();assert sha(b)==meta['sha256'][name];return b
    directory=root/'keeper-plan-mame'
    before=(directory/'before-workram.bin').read_bytes();after=(directory/'after-workram.bin').read_bytes()
    out=o.plan(before)
    for addr,length in [(ACTOR,256),(CONTEXT,58),(BALL,256),(0x40fc94,1)]:
        assert out[addr-RAM:addr-RAM+length]==after[addr-RAM:addr-RAM+length]
    stats={'planner_mode':hex(byte(after,CONTEXT+3))}
    for sample in ['keeper-dive-mame','keeper-dive-catch-mame','keeper-parry-mame']:
        directory=root/sample;run=json.loads((directory/'run.json').read_text());assert run['complete']
        segments=re.split(r'^BEFORE\d{4} PC=',checked(directory,run,'debug.log').decode(),flags=re.M)[1:]
        counts=[0,0,0];actions=set()
        for i,row in enumerate(run['intervals']):
            a,c,pc=(row['before_registers'][s] for s in ('A2','A6','PC'))
            before=checked(directory,run,f'before{i:04d}-workram.bin')
            after=checked(directory,run,f'after{i:04d}-workram.bin')
            out,sounds,images=o.slot(before,a,c,pc)
            for addr,length in [(a,256),(c,58),(BALL,256),(0x410090,2),(0x411b84,14)]:
                assert after[addr-RAM:addr-RAM+length]==out[addr-RAM:addr-RAM+length],(sample,i,hex(addr))
            for name,ids in [('BODY',images),('SOUND',sounds)]:
                assert [int(v,16) for v in re.findall(r'^'+name+r' ID=(\w+)',segments[i],re.M)]==ids
            actions.add(hex(o.effective(after,a)));counts[0]+=len(images);counts[1]+=len(sounds);counts[2]+=bool(after[a+1-RAM]&64)
        stats[sample]={'slots':len(segments),'bodies':counts[0],'sounds':counts[1],'owned':counts[2],'next':sorted(actions)}
    # Real close catch at 1c964, and real parry leaf at 2162e. Sound
    # producers and the scheduler run in MAME; compare their gameplay
    # arguments/results, not their allocator storage to isolated stubs.
    for sample,entry,leaves in [('keeper-caught-mame',0x1c964,('', 'before_registers')),
                                ('keeper-parry-mame',0x2162e,('leaf','leaf_before_registers'))]:
        directory=root/sample;run=json.loads((directory/'run.json').read_text())
        prefix,reg=leaves
        before=(directory/f'{prefix}before-workram.bin').read_bytes();after=(directory/f'{prefix}after-workram.bin').read_bytes()
        a,c=(run[reg][j] for j in ('A2','A6'))
        if entry==0x2162e:
            o.lib.powergoal_keeper_deflect.argtypes=[P8,C.c_uint32,C.c_uint32,P8];o.lib.powergoal_keeper_deflect.restype=Result
            n=BUFFER.from_buffer_copy(before);r=o.lib.powergoal_keeper_deflect(n,a,c,o.program)
            assert not r.external_entry;out=bytes(n);sounds=[e.id for e in r.events[:r.event_count] if e.kind==1]
            original=o.original(before,a,c,entry,RETURN)
        else:
            out,sounds,_=o.slot(before,a,c,entry);original=o.original(before,a,c,entry,RETURN)
        assert original==out and o.sounds==sounds
        for address,n in [(a,256),(c,58),(BALL,256),(0x410090,2),(0x411b84,14)]:
            assert out[address-RAM:address-RAM+n]==after[address-RAM:address-RAM+n]
        stats[sample+'-contact']={'entry':hex(entry),'sounds':sounds,'ball_flags_before':hex(r16(before,BALL)),
                                 'ball_flags_after':hex(r16(after,BALL)),'next':hex(o.effective(after,a))}
    return stats

def recorded_release(o,root):
    directory=root/'keeper-release-mame';capture=json.loads((directory/'complete.json').read_text())
    first=capture['first_frame']; a=capture['actor']; c=0x40a73c
    def load(f): return (directory/f'frame-{f:06d}-workram.bin').read_bytes()
    # Independent ball task resumes in the SAME frame as the keeper's throw.
    # Presentation LOD, other fielders and the ball's unrelated low flag byte
    # are not part of this comparison.
    def values(b):
        return [o.effective(b,a),*[r16(b,a+j) for j in (0,4,6,8,10,0x5e,0xec,0x58,0x5a)],byte(b,c+0x34),r16(b,0x410090),
                r16(b,BALL)&0xff00,*[r16(b,BALL+j) for j in (6,8,10,0x20,0x22,0x24,0x28,0x3c,0x3e)],r32(b,BALL+0x2c),
                *[r16(b,0x411b84+j) for j in (0,2,4)],int(r32(b,0x411b8a)==a)]
    o.lib.powergoal_tick_ball_core.argtypes=[P8,P16];o.lib.powergoal_tick_ball_core.restype=Effect
    q14=(C.c_int16*256)(*struct.unpack_from('>256h',o.rom,0x228a))
    b=bytearray(load(first));h=0x811c9dc5;checks=[];release=None
    for tick in range(1,capture['captures']):
        obs=load(first+tick)
        w16(b,0x408114,r16(obs,0x408114));w16(b,0x40e860,r16(obs,0x40e860))
        n,sounds,_=o.slot(b,a,c,0x1be9a); actual=o.original(b,a,c,0x1be9a,0x1bed0)
        assert n==actual and sounds==o.sounds
        b=actual
        if sounds: assert sounds==[0x5b] and release is None;release=tick
        if r16(b,0x410090)==0:
            n=BUFFER.from_buffer(b);o.lib.powergoal_tick_ball_core(n,q14)
        vals=values(obs);assert values(b)==vals,(tick,[(i,x,y) for i,(x,y) in enumerate(zip(values(b),vals)) if x!=y])
        h=digest(h,vals)
        if tick==1 or tick%8==0 or tick==release: checks.append([tick,h])
        if o.effective(obs,a)==0x1eab0:break
    assert release==25 and tick==40
    return {'first':first,'release':first+release,'last':first+tick,'checks':checks,'captured_frames':capture['captures']}



def planners(o):
    rng=random.Random(0x22eea);selected=[];counts={}
    for i in range(12000):
        side=i&1;sign=1-2*side
        x=sign*rng.randrange(6240,7100);y=rng.randrange(3200,4900)
        bx=sign*rng.randrange(3400,7000);by=rng.randrange(3100,5080)
        a=((128 if side else 0)+rng.randrange(-28,29))&255
        speed=rng.randrange(32,112);run=rng.choice((16,18,26,32));dive=rng.choice((31,50,80))
        z=rng.randrange(900);vz=rng.randrange(-0x80000,0x280000);curve=rng.choice((0,0,1,255))
        b=bytearray(SIZE)
        for addr,v in [(ACTOR+6,x),(ACTOR+8,y),(ACTOR+0x40,run),(ACTOR+0xfa,dive),(BALL+6,bx),(BALL+8,by),(BALL+10,z),
                       (BALL+0x20,a),(BALL+0x22,speed),(BALL+0x24,((o.q[a]+1)//2*speed*4)>>16),
                       (BALL+0x28,((o.q[(a+192)&255]+1)//2*speed*4)>>16)]:w16(b,addr,v)
        w32(b,BALL+0x2c,vz);b[BALL+0x82-RAM]=curve;b[ACTOR-RAM]=side
        out=o.plan(b,False);mode=byte(out,CONTEXT+3)
        if counts.get(mode,0)>=3:continue
        counts[mode]=counts.get(mode,0)+1;out=o.plan(b)
        vals=[mode,r16(out,ACTOR+0x5e),byte(out,CONTEXT+0x36),*[r16(out,CONTEXT+j) for j in PLAN]]
        selected.append([side,x&65535,y,run,dive,bx&65535,by,z,a,speed,vz,curve,mode,digest(0x811c9dc5,vals)])
        if len(selected)==18:break
    assert sorted(counts)==[0x40,0x41,0x42,0x43,0x44,0x48] and len(selected)==18,counts
    return selected


def lofts(o):
    rng=random.Random(0x22c1c);selected=[];count={}
    o.lib.powergoal_keeper_lofted_plan.argtypes=[P8,C.c_uint32,C.c_uint32,P16]
    o.lib.powergoal_keeper_lofted_plan.restype=Pair
    o.lib.powergoal_keeper_lofted_intercept_plan.argtypes=[P8,C.c_uint32,C.c_uint32,P8,P16]
    for i in range(1200):
        side=i&1;sgn=1-2*side
        x=sgn*rng.randrange(5200,7169);y=rng.randrange(3100,5000)
        tx=sgn*rng.randrange(6050,7440);ty=rng.randrange(3000,5350)
        z=rng.randrange(950);angle=((side*128)+rng.randrange(-28,29))&255;speed=rng.randrange(16,90)
        flight=rng.randrange(1,90);vz=rng.randrange(-0x10000,0x500000);curve=rng.choice((0,0,1,255))
        flags=0x2000|(rng.randrange(2)<<14);b=bytearray(SIZE);k=ACTOR;c=CONTEXT
        for addr,v in [(k+6,sgn*6600),(k+8,4096),(k+0x40,26),(k+0xfa,31),(BALL,flags),(BALL+6,x),(BALL+8,y),(BALL+10,z),
                   (BALL+0x20,angle),(BALL+0x22,speed),(BALL+0x24,((o.q[angle]+1)//2*speed*4)>>16),
                   (BALL+0x28,((o.q[(angle+192)&255]+1)//2*speed*4)>>16),(0x411b84,tx),(0x411b86,ty),(0x411b88,flight)]:w16(b,addr,v)
        w32(b,BALL+0x2c,vz);b[BALL+0x82-RAM]=curve;b[k-RAM]=side
        n=BUFFER.from_buffer_copy(b);pair=o.lib.powergoal_keeper_lofted_plan(n,k,c,o.q);mode=n[c+3-RAM]
        key=(mode,bool(curve))
        if count.get(key,0):continue
        obs=o.original(b,k,c,0x22c1c,RETURN)
        assert bytes(n)==obs and (o.machine.reg('D0')&65535,o.machine.reg('D1')&65535)==(pair.a,pair.b)
        if mode==16:
            o.lib.powergoal_keeper_lofted_intercept_plan(n,k,c,o.program,o.q)
            obs=o.original(obs,k,c,0x231ce,RETURN);assert bytes(n)==obs
        vals=[mode,pair.a,pair.b,r16(obs,c+4),byte(obs,c+3),r16(obs,k+0x5e),byte(obs,c+0x33),*[r16(obs,c+j) for j in PLAN]]
        selected.append([side,x&65535,y,z,angle,speed,vz,curve,tx&65535,ty,flight,flags,mode,digest(0x811c9dc5,vals)])
        count[key]=1
        if len(selected)==10:break
    assert len(selected)==10
    return selected


def action(o,side,kind):
    # A pressing of X or C is the only external input during distribution.
    # In the three isolated dive tests the independent ball crosses the
    # keeper on slot 6 (or misses); the keeper is never reset between slots.
    b=bytearray(SIZE);a,c=(ACTOR,CONTEXT) if side else (0x412dc8,0x40a73c)
    team=0x413a48 if side else 0x4139c8
    holding=kind in ('throw','punt','cpu');high=kind in ('loft_catch','loft_parry')
    hit=kind in ('catch','parry') or high;angle=64
    flags=(side<<8)|0x21|(64 if holding else 0x8000);facing=(0 if side else 128) if holding else angle
    owner=a if holding else 0x4123c8
    kx=-6656 if side else 6656;ky=4096
    f=(0x8000|(side<<14)) if holding else (0x1000|((1-side)<<14))
    for addr,v in [(a,flags),(a+4,0),(a+6,kx),(a+8,ky),(a+0x40,26),(a+0xfa,31),(a+0x58,0xffff),(a+0x5e,facing),(a+0xec,4),
            (a+0xe2,13 if holding else 2),(a+0xe4,13 if holding else 2),(c+0x18,ky),(c+0x26,8),(c+0x24,4),(c+10,128),(c+0x2c,0x1200),
            (BALL,f),(BALL+6,kx if holding else -2000),(BALL+8,ky),(BALL+10,256 if holding else 100),(BALL+0x22,0 if holding else 64),
            (BALL+0x3e,100),(0x410090,5 if holding else 0),(0x411b9c,6),(0x40e860,0xff00 if kind in ('parry','loft_parry') else 0),
            (a+0x20,4),(0x4130c8+6,-2000),(0x4130c8+8,4096),(0x4131c8+6,-500),(0x4131c8+8,4200)]:w16(b,addr,v)
    for addr,v in [(a+0x66,team),(a+0xde,0x1e60a if holding else 0x1cc36),(a+0xe6,0x218ac),(a+0xf6,0x226f0),
                   (0x411b8a,owner),(0x411b8e,owner),(team+0x2c,0x4130c8),(team+0x30,0x4131c8)]:w32(b,addr,v)
    b[team+0x16-RAM]=1-side;b[a+0xfc-RAM]=72;b[a+0x47-RAM]=88;b[c+3-RAM]=0x42;b[a+0x4a-RAM]=6
    if high:
        w32(b,a+0xde,0x1e364);w16(b,a+0xe2,13);w16(b,a+0xe4,13);b[c+3-RAM]=2
        w16(b,c+4,16);w16(b,c+6,kx);w16(b,c+8,ky+16);w16(b,BALL,0x2000|((1-side)<<14))
    h=0x811c9dc5;checks=[];milestones=[];rows=[]
    for tick in range(1,270):
        w16(b,0x408114,tick);keys=(1 if tick>=61 else 0) | ((16 if kind=='throw' else 32) if tick>=80 and not side else 0)
        b[a+0x28-RAM]=255^keys
        if hit and tick==6:
            for j in (6,8):w16(b,BALL+j,r16(b,a+j))
            w16(b,BALL+10,128)
        actual=o.original(b,a,c,0x1be9a,0x1bed0)
        if high:
            # M19 C explicitly hands off at 1ec66. Do not compare it to itself.
            sounds,ids=o.sounds,o.images
        else:
            n,sounds,ids=o.slot(b,a,c,0x1be9a)
            assert actual==n and sounds==o.sounds and ids==o.images,(kind,tick,hex(o.effective(b,a)),[(hex(i+RAM),v,n[i]) for i,v in enumerate(actual) if v!=n[i]][:10],ids,o.images)
        b=actual;pc=o.effective(b,a)
        words=[pc,*[r16(b,a+j) for j in (0,4,6,8,10,0x5e,0xec,0x58,0x5a)],r32(b,a+0xe6),r16(b,c+0x12),r16(b,c+0x14),
               byte(b,c+0x34),r16(b,0x410090),*[r16(b,BALL+j) for j in (0,6,8,10,0x20,0x22,0x24,0x28,0x3e)],r32(b,BALL+0x2c),
               int(r32(b,0x411b8a)==a),int(r32(b,0x411b8e)==a),len(sounds),*sounds,len(ids),*ids]
        h=digest(h,words);rows.append(words)
        if sounds:milestones.append([tick,list(sounds)])
        finish=pc in ((0x1e18e,) if holding else (0x1de34,0x1e60a))
        if high:finish=pc in (0x1e18e,0x1e93c,0x1e760,0x1e7ea)
        if tick==1 or tick%16==0 or finish:checks.append([tick,h])
        if finish:break
    else:raise AssertionError((kind,'no terminal'))
    return {'checks':checks,'events':milestones,'terminal':hex(pc),'rows':rows}


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--captures',type=Path);p.add_argument('--output',type=Path,required=True)
    opt=p.parse_args();o=Oracle();out={'program':SHA,'planners':planners(o),'lofts':lofts(o)}
    if opt.captures:
        out['natural']=natural(o,opt.captures);out['release']=recorded_release(o,opt.captures)
    out['actions']={kind:action(o,side,kind) for side,kind in [(1,'miss'),(1,'catch'),(1,'parry'),(0,'throw'),(0,'punt'),(1,'cpu'),(1,'loft_catch'),(1,'loft_parry')]}
    opt.output.write_text(json.dumps(out,indent=2)+'\n')
    print(json.dumps({**out,'actions':{k:{j:v for j,v in a.items() if j!='rows'} for k,a in out['actions'].items()}},indent=1))
