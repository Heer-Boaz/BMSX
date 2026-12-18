#!/usr/bin/env python3
"""Execute the original bounded task-pause loop and scheduler sign gate.

This is original-instruction evidence, not a native scheduler port. It proves
why the native host may pause its ball task on the keeper's task1f event.
"""
import hashlib
import json
from pathlib import Path
import struct

ROOT=Path(__file__).resolve().parents[1]
RAM=0x400000;SIZE=0x20000;STACK=0x417000
SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'

def w16(b,a,v):struct.pack_into('>H',b,a-RAM,v&65535)
def w32(b,a,v):struct.pack_into('>I',b,a-RAM,v&0xffffffff)
def r16(b,a):return struct.unpack_from('>H',b,a-RAM)[0]

def main():
    import unicorn as U
    from unicorn import m68k_const as K
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes()[:0x100000]
    assert hashlib.sha256(rom).hexdigest()==SHA
    assert struct.unpack_from('>I',rom,0xcfe+0x1f*4)[0]==0x2a40c
    assert struct.unpack_from('>I',rom,0xcfe+0x24*4)[0]==0x6f86
    uc=U.Uc(U.UC_ARCH_M68K,U.UC_MODE_BIG_ENDIAN);uc.ctl_set_cpu_model(K.UC_CPU_M68K_M68020)
    uc.mem_map(0,0x100000);uc.mem_write(0,rom);uc.mem_map(RAM,SIZE)
    slots=list(range(0x408776,0x40e776,0x200));writes=[]
    uc.hook_add(U.UC_HOOK_MEM_WRITE,lambda u,access,a,n,value,data:writes.append((a,n)))
    capture=ROOT/'captures/keeper-native-setup-001/before-workram.bin'
    captured=capture.read_bytes();assert len(captured)==SIZE
    mixed=bytearray([0xcd])*SIZE
    statuses=(0,1,0x7f01,0x8001,0xfe01,0xff00,0xff01,0xffff)
    for i,a in enumerate(slots):
        w16(mixed,a,statuses[i%len(statuses)]);w16(mixed,a+6,0x22 if i%3==1 else 0x1f)
    empty=bytearray(mixed)
    for a in slots:w16(empty,a,0)
    fixtures=[('original_keeper_capture',bytearray(captured),0x1f),
              ('mixed_status_and_id_boundaries',mixed,0x1f),
              ('no_matching_id',bytearray(mixed),0x5432),
              ('all_slots_inactive',empty,0x1f)]
    loop=[]
    for name,b,task_id in fixtures:
        wanted=bytearray(b);changed=[]
        for a in slots:
            if r16(b,a)!=0 and r16(b,a+6)==task_id:
                wanted[a-RAM]=(wanted[a-RAM]+1)&255
                changed.append({'slot':hex(a),'before':hex(r16(b,a)),'after':hex(r16(wanted,a))})
        uc.mem_write(RAM,bytes(b));uc.mem_write(STACK,b'\x00\x0f\xf0\x00'+task_id.to_bytes(2,'big'))
        uc.reg_write(K.UC_M68K_REG_SR,0x2000);uc.reg_write(K.UC_M68K_REG_A7,STACK)
        uc.reg_write(K.UC_M68K_REG_D0,0x1234abcd);uc.reg_write(K.UC_M68K_REG_A6,0x40bf3c)
        writes.clear();uc.emu_start(0x9e4,0x9c8,count=2000)
        assert uc.reg_read(K.UC_M68K_REG_PC)==0x9c8
        actual=bytearray(uc.mem_read(RAM,SIZE))
        wanted[STACK-RAM-8:STACK-RAM+6]=actual[STACK-RAM-8:STACK-RAM+6]
        assert wanted==actual,name
        allowed={(a,1) for a in slots if r16(b,a)!=0 and r16(b,a+6)==task_id}
        assert all((a,n) in allowed or STACK-8<=a and a+n<=STACK for a,n in writes)
        if name=='original_keeper_capture':
            assert len(changed)==1 and changed[0]['before']=='0xffff' and changed[0]['after']=='0xff'
        loop.append({'name':name,'task_id':task_id,'changed_slots':changed,'memory_write_events':len(writes)})
    gates=[];stop_targets={0x946,0x98e}
    def gate(u,pc,size,user):
        if pc in stop_targets:u.emu_stop()
    hook=uc.hook_add(U.UC_HOOK_CODE,gate)
    for status in (0,1,0x7fff,0x8000,0x8001,0xfe01,0xff00,0xff01,0xffff):
        b=bytearray([0xcd])*SIZE;w16(b,slots[0],status);uc.mem_write(RAM,bytes(b))
        uc.reg_write(K.UC_M68K_REG_A6,slots[0]);uc.reg_write(K.UC_M68K_REG_SR,0x2000)
        writes.clear();uc.emu_start(0x942,0xff000,count=10)
        pc=uc.reg_read(K.UC_M68K_REG_PC);resume=bool(status&0x8000)
        assert pc==(0x946 if resume else 0x98e)
        assert not writes and bytes(uc.mem_read(RAM,SIZE))==b
        gates.append({'status':hex(status),'continues_task':resume,'next_pc':hex(pc)})
    uc.hook_del(hook)
    report={'passed':True,'evidence_kind':'Original MC68020 execution; no native scheduler port claimed',
        'program_sha256':SHA,'script_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        'capture':str(capture.relative_to(ROOT)),'capture_sha256':hashlib.sha256(captured).hexdigest(),
        'task_table':{'base':'0xcfe','ball_task_id':'0x1f','ball_task_entry':'0x2a40c','other_object_task_id':'0x24','other_object_task_entry':'0x6f86'},
        'pause_loop':{'entry':'0x9e4','stop':'0x9c8','slots':48,'fixtures':loop,
            'comparison':'All128KiB RAM except8 bounded stack bytes and synthetic return/argument span; write addresses bounded to matching task high byte or those8 stack bytes.'},
        'scheduler_gate':{'entry':'0x942','fixtures':gates},'original_instruction_intervals':len(loop)+len(gates),
        'integration':'On keeper task-stop event1f, pause the complete ball task: aging, physics, relations, fielder/object contacts and field checks. Keeper attachment and its overlay rendering continue in the keeper task.',
        'limitations':['Self-pause/yield tail from0x9c8 is outside this bounded proof.','Task restart and complete scheduler/cooperative stack management are not ported.','These13 evidence intervals are not added to native C differential-case counts.']}
    out=ROOT/'build/pwrgoal/contact/scheduler-pause.json';out.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'passed':True,'original_instruction_intervals':len(loop)+len(gates),'captured_ball_pause':loop[0]['changed_slots']}))

if __name__=='__main__':main()
