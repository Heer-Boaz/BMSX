#!/usr/bin/env python3
"""Byte-checked original context for the next CDF0 and1C7E6 boundaries.

External context only: no new C translation or execution cases. MAME supplies
the displayed assembly; Capstone checks only the explicit instruction extents.
"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tools'))
from export_assembly import decoder,instruction,mame_listings
PROGRAM_SHA='3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'
RANGES=[
    (0xcdf0,0xd15c,'Next untranslated state3 foul/free-kick controller; code only'),
    (0x557c,0x5590,'Task21 dispatch by match-state table555c'),
    (0x55e0,0x55f0,'Actor action dispatch via table5590'),
    (0xd3f6,0xd40c,'Actual D400 actor busy/height wait and its backedge'),
    (0xd438,0xd44c,'Optional soundA8 helper'),
    (0xd458,0xd4c6,'Special effect/audio/UI request helper'),
    (0x6e68,0x6e76,'Rule camera setup'),(0x6ec0,0x6ec8,'Rule camera X/Y setup'),
    (0x8252,0x827e,'Shared announcement wait/request including entry8252'),
    (0x2b288,0x2b2aa,'Release current owner helper'),
    (0x5098,0x50f0,'Original actor selection helper and its503a call'),
    (0x1c714,0x1c7e6,'Existing keeper ready setup and branch on context+24'),
    (0x1c7e6,0x1c814,'Next untranslated table-driven keeper height/shadow prefix'),
    (0x1c814,0x1c964,'Existing shared keeper contact/movement/possession/counter tails'),
]
TABLES=[
    (0x555c,0x557c,4,'Task21 state entry addresses; index3 isCDF0'),
    (0x5590,0x55e0,4,'Twenty actor reaction/action entries'),
    (0x227dc,0x227e6,2,'Keeper height table header;1C7E6 advances tenbytes before indexing'),
    (0x227e6,0x22816,2,'Twenty-four ordinary keeper height WORDs'),
    (0x22816,0x22818,2,'Following table header WORD000e also read at keeper counter24'),
    (0x21f34,0x21f44,2,'Ready animation atLOD0: duration/graphic WORDpairs and terminator'),
    (0x21f44,0x21f54,2,'Ready animation atLOD1/2: duration/graphic WORDpairs and terminator'),
    (0x226f2,0x226f8,2,'Three ball-overlay base WORDs for corresponding ready phases'),
]
def sha(b):return hashlib.sha256(b).hexdigest()
def u16(b,a):return struct.unpack_from('>H',b,a)[0]
def u32(b,a):return struct.unpack_from('>I',b,a)[0]
def hx(n):return f'0x{n:x}'
def contexts(directory):
    result=[]
    for prefix in ('neutral','held8'):
        for stage in ('before-next-attempt','at-boundary'):
            name=prefix+'-'+stage;rp=directory/(name+'-workram.bin');sp=directory/(name+'-snapshot.json')
            ram=rp.read_bytes();assert len(ram)==0x20000;s=json.loads(sp.read_text())
            row={'scenario':prefix,'stage':stage,'completed_updates':s['tick'],
                'first_unknown_attempt':6836 if prefix=='neutral' else 12571,
                'external_entry':hx(s['external_entry']),'external_component':s['external_component'],
                'external_actor':hx(s['team']['external_actor']),'score':s['score'],
                'match_state':s['match_state'],'kickoffs_completed':s['team']['kickoffs_completed'],
                'file_sha256':{rp.relative_to(ROOT).as_posix():sha(ram),sp.relative_to(ROOT).as_posix():sha(sp.read_bytes())},
                'original_CPU_registers_measured':False}
            if prefix=='neutral':
                actor=0x412ec8;a=actor-0x400000;target=u32(ram,a+0xa6)
                row.update(actor=hx(actor),actor_bytes_hex=ram[a:a+256].hex(),
                    native_near_context=next(v for v in s['native_fixture_near_context'] if v['actor']==actor),
                    global_words={hx(0x410000+o):hx(u16(ram,0x10000+o)) for o in (0x90,0x14c,0x14e,0x6d6,0x6ea,0x778,0x7a2)},
                    global_longs={hx(0x410000+o):hx(u32(ram,0x10000+o)) for o in (0x140,0x144,0x148)},
                    action_contact_target=hx(target),current_ball_owner=hx(u32(ram,0x11b8a)),
                    task21=s['restart'],sound_events=s['sound_events'],
                    next_contract='CDF0 is a separate task21 program. It must not borrow the near actor D7/stack. '
                        'Current7a2=0 takes the non-penalty route;10e50 stays external. D400 first waits for '
                        'the busy attacker/height1; keep16142 alive so it can finish naturally in its own slot.')
                if 0x400000<=target<0x420000:row['contact_target_bytes_hex']=ram[target-0x400000:target-0x400000+256].hex()
                if stage=='at-boundary':
                    assert s['external_entry']==0xcdf0 and s['tick']==6835 and u16(ram,0x10090)==3
                    assert u32(ram,0x10144)==actor and u32(ram,0x10148)==0x412cc8
            else:
                actor=0x412dc8;a=actor-0x400000;context=0x40a73c;c=context-0x400000
                row.update(actor=hx(actor),actor_bytes_hex=ram[a:a+256].hex(),keeper_context_address=hx(context),
                    keeper_context_bytes_hex=ram[c:c+0x40].hex(),
                    actor_fields={hx(o):hx(u32(ram,a+o) if o in (0x66,0xde,0xe6,0xf6) else u16(ram,a+o))
                        for o in (0,6,8,10,0x20,0x24,0x58,0x5a,0x5c,0x5e,0x66,0xde,0xe2,0xe4,0xe6,0xec,0xf0,0xf6)},
                    context_words={hx(o):hx(u16(ram,c+o)) for o in range(0,0x40,2)},
                    incoming_pointers_from_known_native_call={'A2':hx(actor),'A5':'0x410000','A6':hx(context)},
                    next_contract='1C7AE tests context+24 then branches1C7E6. The saved actor+DE still1C598 '
                        'is its previous continuation, not a physical PC dump.1C7E6 reads227E6+signed(context12)*2, '
                        'requests ground shadow and joins1C82A. Preserve same-update body/contact/movement and '
                        'the counter24 read of following header000e; do not jump to the separate1CFC6 deflection action.')
                if stage=='at-boundary':
                    assert s['external_entry']==0x1c7e6 and s['tick']==12570
                    assert u16(ram,c+0x24)==1 and u16(ram,c+0x12)==0 and u32(ram,a+0xe6)==0x21f44
            result.append(row)
    return result

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--mame',default='mame')
    ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/m18-host/next-boundary-assembly')
    ap.add_argument('--contexts',type=Path,default=ROOT/'captures/native-m18-boundaries')
    ap.add_argument('--force',action='store_true');args=ap.parse_args()
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes();assert sha(rom)==PROGRAM_SHA
    out=args.out.resolve();out.mkdir(parents=True,exist_ok=True);c=decoder();ins={}
    for start,end,meaning in RANGES:
        pc=start
        while pc<end:
            item=instruction(c,rom,pc);assert pc+item.size<=end,(hx(pc),hx(end));ins[pc]=item.size;pc+=item.size
        assert pc==end
    rows,receipt=mame_listings(rom,ins,out,args.mame,args.force)
    table_rows=[]
    for start,end,width,meaning in TABLES:
        data=rom[start:end]
        table_rows.append({'start':start,'end_exclusive':end,'width':width,'meaning':meaning,
            'sha256':sha(data),'bytes_hex':data.hex(),
            'values':list(struct.unpack('>'+('H' if width==2 else 'I')*(len(data)//width),data))})
    (out/'tables.json').write_text(json.dumps({'program_sha256':PROGRAM_SHA,'tables':table_rows},indent=2)+'\n')
    context_rows=contexts(args.contexts.resolve())
    (out/'contexts.json').write_text(json.dumps({'role':'Exact native fixture summaries; no original CPU capture','contexts':context_rows},indent=2)+'\n')
    source_names=['scripts/export_m18_boundaries.py','tools/export_assembly.py','preview/team_host.inc',
        'preview/team_near_host.inc','logic/recovered_near_action.c','logic/recovered_keeper.c','logic/recovered_restart.c']
    scope={'passed':True,'role':'External original assembly context for nextCDF0/1C7E6 and current native facts; no new translation or execution-equivalence claim',
        'program_sha256':PROGRAM_SHA,'original_instruction_cases_added':0,
        'ranges':[{'start':a,'end_exclusive':b,'meaning':m,'rom_sha256':sha(rom[a:b])} for a,b,m in RANGES],
        'tables':'tables.json','contexts':'contexts.json','disassembler_receipt':'disassembler-receipt.json',
        'source_sha256':{n:sha((ROOT/n).read_bytes()) for n in source_names},
        'untranslated_bodies':['0xcdf0','0x1c7e6'],
        'scope_limit':'Only these explicit code/data extents are decoded. Calls to10e50, free-kick playeractions, '
            'announcements and effect/scheduler/video helpers require their own original contracts. '
            'Native inactive goal adapters are not input CPU registers for either next boundary.'}
    (out/'scope.json').write_text(json.dumps(scope,indent=2)+'\n')
    receipt['decode_run_status']='Fresh MAME listing generation' if receipt['command'] else 'Previously generated MAME listings; opcodes rechecked against verified ROM'
    receipt.update(source_sha256={'scripts/export_m18_boundaries.py':sha(Path(__file__).read_bytes()),
        'tools/export_assembly.py':sha((ROOT/'tools/export_assembly.py').read_bytes())},
        original_instruction_cases_added=0,scope=scope['role'])
    (out/'disassembler-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps({'instructions':receipt['instruction_count'],'opcode_bytes':receipt['opcode_bytes_checked'],
        'tables':len(table_rows),'contexts':len(context_rows),'out':str(out)}))

if __name__=='__main__':main()
