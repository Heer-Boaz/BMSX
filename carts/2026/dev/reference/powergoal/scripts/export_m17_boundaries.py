#!/usr/bin/env python3
"""Export bounded, byte-checked original context for next16142/fe08 boundaries.

This is external context only: no new C translation or execution-equivalence
claim. Existing source fixtures remain unchanged. MAME supplies displayed
assembly, while Capstone only checks explicit instruction extents.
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
RANGES=[(0x16142,0x1619e,'Untranslated nearbyactionbody'),(0x17830,0x178c8,'Originaltimed image/contact helper'),
        (0x17188,0x171e8,'Originalfour-base image/projection helper'),(0x15510,0x15564,'Sharedidle/draw/wait helper firstbranch'),
        (0x1556c,0x155c4,'Sharedidle/draw/wait helper alternatebranch'),(0x30336,0x30366,'Translatednear-action selector; indirectJSR30358'),
        (0x313bc,0x313d0,'Defendintercept caller30336'),(0x3148a,0x3149a,'Defendfreeball caller30336'),
        (0x31638,0x31648,'Defendpossessedball caller30336'),(0x14d94,0x14dd4,'Separateplayerdecision route directly branches16142'),
        (0xfe08,0xfed6,'UntranslatedFE08body andcallbacks'),(0xfcd4,0xfd4e,'Sharedfallbacksequence andsound89 callback'),
        (0x10b7a,0x10c06,'Sharedapproach anddeceleration helpers'),(0xf550,0xf5f0,'Translatedscorer selector andshared40update tail')]
TABLES=[(0x1613a,0x16142,2,'Four imagebases for17188: nativeLOD/scale selection'),
        (0x1619e,0x161a8,2,'D7 DBRA counts2,3,10,2 thennegative terminator'),
        (0x161a8,0x161b2,2,'D5 poseoffsets0,1,2,1 thenterminator'),
        (0x30366,0x303a6,2,'32direction/distance handlerindices; ffff rejects'),
        (0x303a6,0x303ba,4,'Five absolute near-action entryaddresses'),
        (0x15500,0x15510,2,'Sharedidle base tables'),(0x15564,0x1556c,2,'Alternate sharedidle base table'),
        (0xfd4e,0xfd54,2,'FE08 threeimagebases'),(0xfd54,0xfd80,2,'Overlapping duration/pose/subsequence andcallback words'),
        (0xfd80,0xfd9c,2,'FE08 randomprogram0: counter andself-relative signed words'),
        (0xfd9c,0xfdba,2,'FE08 randomprogram1: counter andself-relative signed words'),
        (0xfdba,0xfdd6,2,'FE08 randomprogram2: counter andself-relative signed words'),
        (0xfdd6,0xfdf8,2,'FE08 randomprogram3: counter andself-relative signed words'),
        (0xfdf8,0xfe08,4,'Four absolute randomprogram pointers'),
        (0xfc56,0xfc5c,2,'Three fallback imagebases usedvia410782'),(0xfc86,0xfc98,2,'FallbackWORD sequence enteredbyFEB6'),
        (0xf458,0xf476,2,'Scorerchoicecounts andsignedrelative offsets'),(0xf476,0xf4f6,4,'Sixteenpackedtarget/choice-table pairs')]
def sha(b):return hashlib.sha256(b).hexdigest()
def u16(b,a):return struct.unpack_from('>H',b,a)[0]
def u32(b,a):return struct.unpack_from('>I',b,a)[0]
def hx(n):return f'0x{n:x}'
def context_rows(directory,rom):
    result=[]
    for prefix in ('neutral','held8'):
        for stage in ('before-next-attempt','at-boundary'):
            base=directory/(prefix+'-'+stage);ram_path=base.with_name(base.name+'-workram.bin');snap_path=base.with_name(base.name+'-snapshot.json')
            if not ram_path.exists() or not snap_path.exists():raise FileNotFoundError(f'Exact native boundary pair needed: {base}')
            ram=ram_path.read_bytes();assert len(ram)==0x20000;snapshot=json.loads(snap_path.read_text());actor=0x412ec8;a=actor-0x400000;t=u32(ram,a+0x66)-0x400000
            fields={hx(o):hx(u32(ram,a+o) if o in (0x66,0x7a,0xa6,0xbe) else u16(ram,a+o)) for o in (0,6,8,0xa,0x20,0x24,0x5c,0x5e,0x66,0x74,0x76,0x78,0x7a,0x7e,0x80,0x88,0x96,0x9e,0xa6,0xba,0xbc,0xbe,0xc2)}
            goal=next(v for v in snapshot['native_fixture_goal_context'] if int(v['actor'],16)==actor)
            row={'scenario':prefix,'stage':stage,'tick':snapshot['tick'],'entry':snapshot['external_entry'],'component':snapshot['external_component'],
                 'actor':actor,'score':snapshot['score'],'match_state':snapshot['match_state'],'kickoffs_completed':snapshot['team']['kickoffs_completed'],
                 'file_sha256':{ram_path.relative_to(ROOT).as_posix():sha(ram),snap_path.relative_to(ROOT).as_posix():sha(snap_path.read_bytes())},
                 'actor_bytes_hex':ram[a:a+256].hex(),'actor_words':fields,'team_address':t+0x400000,
                 'team_bytes':{hx(o):ram[t+o] for o in (0x16,0x17,0x18,0x19,0x6c)},'owner':u32(ram,0x11b8a),'rng_word':u16(ram,0xe860),
                 'native_goal_context':goal,'register_scope':'Native adapter fields only; no original CPUregister or schedulerstack capture. Inactivegoal context is historical state and not input to16142.'}
            if prefix=='neutral' and stage=='at-boundary':
                angle=u16(ram,a+0x7e);distance=u16(ram,a+0x80);rounded=((angle&0xff00)|((angle+16)&255))&0xe0;index=(rounded>>3)+(distance>>8);handler=u16(rom,0x30366+2*index);target=u32(rom,0x303a6+4*handler)
                assert target==0x16142 and u16(ram,a+0xbc)==0x130 and u32(ram,a+0xbe)==0x315ba
                row['derived_near_choice']={'kind':'Static reconstruction from saved RAM, currentC and originalROM tables; not a naturalCPUtrace','angle_word':angle,'distance_word':distance,'rounded_angle':rounded,'table_index':index,'handler':handler,'target':target,'defend_resume':0x315ba,'original_callsite':0x3163e,'near_indirect_callsite':0x30358,'near_return_pc':0x3035e,'defend_return_pc':0x31644,'D1_note':'Original30348 shifts D1.word by8 beforeindirectJSR; nativeaction.d1 retainsdistance asadapterpayload. Do not copy nativeaction.d1 into originalD1 blindly.'}
            if prefix=='held8' and stage=='at-boundary':
                post=u16(ram,0xe860);before=((((post>>2)|((post<<14)&65535))+0x6553)&65535)^0x9630
                pair=0xf476+(before&0x78);table=u32(rom,pair+4);count=u16(rom,table);choice=(post*count)>>16;offset_address=table+2+choice*2;target=offset_address+struct.unpack_from('>h',rom,offset_address)[0]
                packed=u32(rom,pair)
                if ram[a]&1:packed=(packed&0xffff0000)|((-packed)&65535)
                assert target==0xfe08 and packed==int(goal['d7'],16)
                row['derived_scorer_choice']={'kind':'Algebraic reconstruction from selector RNG, saved finalseed and source-confirmed immediatehoststop. Not a naturalCPUtrace.','rng_after':post,'rng_before_selector':before,'target_pair':pair,'choice_table':table,'choice_count':count,'choice_index':choice,'relative_offset_word_address':offset_address,'resolved_entry':target,'packed_target_after_side_adjustment':packed,'physical_A3_after_original_f5c8':target}
            result.append(row)
    return result

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--mame',default='mame');ap.add_argument('--out',type=Path,default=ROOT/'build/pwrgoal/m17-host/next-boundary-assembly');ap.add_argument('--contexts',type=Path,default=ROOT/'captures/native-m17-boundaries');ap.add_argument('--force',action='store_true');args=ap.parse_args()
    rom=(ROOT/'build/pwrgoal/regions/maincpu.bin').read_bytes();assert sha(rom)==PROGRAM_SHA
    out=args.out.resolve();out.mkdir(parents=True,exist_ok=True);c=decoder();ins={}
    for start,end,meaning in RANGES:
        pc=start
        while pc<end:
            item=instruction(c,rom,pc);assert pc+item.size<=end,(hx(pc),hx(end));ins[pc]=item.size;pc+=item.size
        assert pc==end
    rows,receipt=mame_listings(rom,ins,out,args.mame,args.force)
    tables=[]
    for start,end,width,meaning in TABLES:
        data=rom[start:end];record={'start':start,'end_exclusive':end,'width':width,'meaning':meaning,'sha256':sha(data),'bytes_hex':data.hex(),'values':list(struct.unpack('>'+('H' if width==2 else 'I')*(len(data)//width),data))}
        if start in (0xfd80,0xfd9c,0xfdba,0xfdd6):
            record['initial_counter']=u16(rom,start);record['relative_word_targets']=[{'word_address':a,'word':u16(rom,a),'target':a+struct.unpack_from('>h',rom,a)[0]} for a in range(start+2,end,2)]
            record['interpretation_limit']='Targets are literal signed-offset resolution from each wordaddress. Whether each wordis a subsequenceorcallback depends on originalA0/D6/A4 cursor; no executioncoverage claim.'
        tables.append(record)
    (out/'tables.json').write_text(json.dumps({'program_sha256':PROGRAM_SHA,'tables':tables},indent=2)+'\n')
    contexts=context_rows(args.contexts.resolve(),rom)
    (out/'contexts.json').write_text(json.dumps({'role':'Exactnative fixture summaries; no naturalCPUcapture','contexts':contexts},indent=2)+'\n')
    sources=['scripts/export_m17_boundaries.py','tools/export_assembly.py','preview/team_host.inc','preview/team_goal_host.inc','logic/recovered_ai.c','logic/recovered_ai_support.c','logic/recovered_goal_actor.c']
    scope={'role':'External original assemblycontext and currentnative boundary facts; no newCimplementation or execution-equivalence claim','program_sha256':PROGRAM_SHA,
           'ranges':[{'start':a,'end_exclusive':b,'meaning':meaning,'rom_sha256':sha(rom[a:b])} for a,b,meaning in RANGES],
           'tables':'tables.json','contexts':'contexts.json','disassembler_receipt':'disassembler-receipt.json','original_instruction_cases_added':0,
           'source_sha256':{name:sha((ROOT/name).read_bytes()) for name in sources},
           'external_helpers_not_reconstructed_here':['0x51ce','0x7d98','0x2c7ba','0x179d0','0x4580','0x4730','0x31a0','0x974','0x1886'],
           'caller_scope':'16142: one directplayer BEQ14db8 and one indirectnear-action tabletarget303a6[0]. Three known defendcalls enter30336 at313c2/31490/3163e. This is scopedcaller context, not proof of allcallers in ROM.',
           'register_scope':'Preserve originalfixtures. Neutralgoal contextinactive/finished, not16142 input. Held8D6stored0x50 has live_d6_known=false. PhysicalA4/SP/other unrecorded registers remain unknown; genericnative table=0 is not a CPUA4dump.'}
    (out/'scope.json').write_text(json.dumps(scope,indent=2)+'\n')
    receipt['decode_run_status']='Fresh MAME listing generation' if receipt['command'] else 'Previously generated MAME listings; opcode bytes rechecked now against verified ROM'
    receipt.update(source_sha256={'scripts/export_m17_boundaries.py':sha(Path(__file__).read_bytes()),'tools/export_assembly.py':sha((ROOT/'tools/export_assembly.py').read_bytes())},original_instruction_cases_added=0,scope=scope['role'])
    (out/'disassembler-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps({'instructions':receipt['instruction_count'],'opcode_bytes':receipt['opcode_bytes_checked'],'tables':len(tables),'contexts':len(contexts),'out':str(out)}))
if __name__=='__main__':main()
