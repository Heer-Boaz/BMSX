#!/usr/bin/env python3
"""Export byte-checked MAME MC68020 listings linked to recovered C and evidence.

Capstone is used only to discover instruction extents in manually scoped legacy
control flow. All displayed assembly is decoded independently by MAME. Each
displayed opcode byte is checked against the verified, unchanged program ROM.
This does not turn a static candidate into a proved game function or a complete
port. The catalogue's contracts and the linked execution tests remain decisive.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from assembly_catalog import PROGRAM_SHA256, legacy_catalog


def sha(b): return hashlib.sha256(b).hexdigest()
def number(x): return int(x,0) if isinstance(x,str) else x
def address(x): return f'0x{x:06x}'
def read(path): return json.loads((ROOT/path).read_text())


def load_evidence_index(path):
    """Keep compact historical attestations distinct from original reports."""
    document=json.loads(path.read_text());reports={}
    for row in document['reports']:
        original=row['original_report'];name=original['path']
        if name in reports:raise ValueError('Duplicate historical report: '+name)
        if not re.fullmatch(r'[0-9a-f]{64}',original['sha256']):
            raise ValueError('Invalid historical report hash: '+name)
        details=[];counts=dict(matched=0,missing=0,changed=0)
        for source,expected in row.get('source_sha256',{}).items():
            relative=Path(source)
            if relative.is_absolute() or '..' in relative.parts:
                actual=None
            else:
                file=ROOT/relative;actual=sha(file.read_bytes()) if file.is_file() else None
            status='missing' if actual is None else 'matched' if actual==expected else 'changed'
            counts[status]+=1
            details.append(dict(source=source,recorded_sha256=expected,current_sha256=actual,status=status))
        binding=dict(**counts,details=details)
        attestation=dict(evidence_kind='historical_attestation',original_report=original,
            status_recorded=row.get('status_recorded',{}),counts=row.get('counts',{}),
            source_sha256=row.get('source_sha256',{}),current_source_binding_status=binding,
            comparison=row.get('comparison'),scope=row.get('scope'),limitations=row.get('limitations'),
            omitted_trace_keys=row.get('omitted_trace_keys',[]),
            original_execution_repeated=False,
            notice='Historical result as recorded. The original full report/raw execution data are not supplied by this attestation. Current matching source hashes are identity checks, not a new equivalence test; changed or missing inputs remain explicit.')
        reports[name]=dict(sha256=sha(json.dumps(attestation,ensure_ascii=False,indent=2).encode()),
                           original_report_sha256=original['sha256'],report=attestation)
    return dict(path=str(path),sha256=sha(path.read_bytes()),reports=reports)


def decoder():
    import capstone
    c=capstone.Cs(capstone.CS_ARCH_M68K,capstone.CS_MODE_BIG_ENDIAN|capstone.CS_MODE_M68K_020)
    c.detail=True
    return c


def direct_target(ins):
    from capstone import m68k_const as k
    for op in ins.operands:
        if op.type==k.M68K_OP_BR_DISP:return (ins.address+2+op.br_disp.disp)&0xffffffff
        if op.type==k.M68K_OP_MEM:
            if op.address_mode==k.M68K_AM_ABSOLUTE_DATA_LONG:return op.imm&0xffffffff
            if op.address_mode==k.M68K_AM_ABSOLUTE_DATA_SHORT:
                v=op.imm&65535
                return (v|0xffff0000) if v&0x8000 else v
            if op.address_mode==k.M68K_AM_PCI_DISP:return (ins.address+2+op.mem.disp)&0xffffffff
    return None


def instruction(c,rom,pc):
    i=next(c.disasm(rom[pc:pc+32],pc,count=1),None)
    if not i or not i.id or i.mnemonic.startswith('dc.'):
        raise ValueError(f'No valid MC68020 instruction at {address(pc)}: {rom[pc:pc+16].hex()}')
    return i


def discover_flow(c,rom,scope,tables):
    """Follow direct branches only inside an explicitly reviewed neighbourhood."""
    from capstone import m68k_const as k
    lo,hi,entry=(scope[n] for n in ('low','high','entry'))
    pending=[entry];found={};edges=[];gaps=[]
    stops=set(scope.get('stops',[]))
    while pending:
        pc=pending.pop()
        while lo<=pc<hi and pc not in found and pc not in stops:
            if any(t['start']<=pc<t['end_exclusive'] for t in tables):
                gaps.append(dict(address=address(pc),kind='table_boundary'));break
            i=instruction(c,rom,pc);mn=i.mnemonic.split('.')[0];end=pc+i.size
            found[pc]=i.size
            call=mn in ('jsr','bsr');jump=mn in ('jmp','bra')
            cond=not(call or jump) and any(o.type==k.M68K_OP_BR_DISP for o in i.operands)
            if call or jump or cond:
                target=direct_target(i)
                kind='call' if call else 'jump' if jump else 'conditional_branch'
                edge=dict(source=address(pc),target=address(target) if target is not None else None,kind=kind)
                if target is None:edge['resolution']='indirect: destination depends on original registers/table'
                elif call:edge['resolution']='callee boundary; separately linked when available'
                elif lo<=target<hi and target not in stops:pending.append(target);edge['resolution']='inside scoped flow'
                else:edge['resolution']='outside this scoped interval'
                edges.append(edge)
                if jump or (call and target==0xb18):break
                if call and target==0x2684:
                    from powergoal.disasm import INLINE_TEXT_SIGNATURE
                    assert rom[0x2684:0x2684+len(INLINE_TEXT_SIGNATURE)]==INLINE_TEXT_SIGNATURE
                    nul=rom.find(b'\0',end,end+4096)
                    assert nul>=0
                    resume=(nul+2)&~1
                    tables.append(dict(start=end,end_exclusive=resume,width=1,meaning='Inline tekst na signature-gecontroleerde helper2684'))
                    end=resume
            if mn in ('rts','rte','rtr','rtd','rtm','illegal','trap','trapv','stop','bkpt'):
                break
            pc=end
    return found,edges,gaps


def table_normalize(t):
    a=number(t.get('start',t.get('address')))
    b=number(t['end_exclusive']) if 'end_exclusive' in t else a+number(t['bytes'])
    return dict(start=a,end_exclusive=b,width=t.get('width',1),meaning=t.get('meaning',t.get('type','ROM data')))


def load_catalog(rom):
    records=legacy_catalog()
    maps=[('selection','build/pwrgoal/selection/routine-map.json','build/pwrgoal/selection/validation.json'),
          ('ai','build/pwrgoal/ai/routine-map.json','build/pwrgoal/ai/validation.json'),
          ('ai_support','build/pwrgoal/ai-support/routine-map.json','build/pwrgoal/ai-support/validation.json'),
          ('ai_animation','build/pwrgoal/ai-animations/routine-map.json','build/pwrgoal/ai-animations/original-instruction-validation.json'),
          ('ai_actions','build/pwrgoal/ai-actions/routine-map.json','build/pwrgoal/ai-actions/validation.json'),
          ('aerial','build/pwrgoal/aerial/routine-map.json','build/pwrgoal/aerial/validation.json'),
          ('ground_action','build/pwrgoal/ground-action/routine-map.json','build/pwrgoal/ground-action/validation.json'),
          ('keeper_deflect','build/pwrgoal/keeper-deflect/routine-map.json','build/pwrgoal/keeper-deflect/validation.json'),
          ('player_reaction','build/pwrgoal/player-reaction/routine-map.json','build/pwrgoal/player-reaction/validation.json'),
          ('keeper_reaction','build/pwrgoal/keeper-reaction/routine-map.json','build/pwrgoal/keeper-reaction/validation.json'),
          ('contact_action','build/pwrgoal/contact-action/routine-map.json','build/pwrgoal/contact-action/validation.json'),
          ('keeper_jump','build/pwrgoal/keeper-jump/routine-map.json','build/pwrgoal/keeper-jump/validation.json'),
          ('keeper_ready_jump','build/pwrgoal/keeper-ready-jump/routine-map.json','build/pwrgoal/keeper-ready-jump/validation.json'),
          ('keeper_approach','build/pwrgoal/keeper-approach/routine-map.json','build/pwrgoal/keeper-approach/validation.json'),
          ('restart','build/pwrgoal/restart/routine-map.json','build/pwrgoal/restart/validation.json'),
          ('high_ball','build/pwrgoal/high-ball/routine-map.json','build/pwrgoal/high-ball/validation.json'),
          ('goal_actor','build/pwrgoal/goal-actor/routine-map.json','build/pwrgoal/goal-actor/validation.json'),
          ('scorer_variants','build/pwrgoal/scorer-variants/routine-map.json','build/pwrgoal/scorer-variants/validation.json'),
          ('scorer_fe08','build/pwrgoal/scorer-fe08/routine-map.json','build/pwrgoal/scorer-fe08/validation.json'),
          ('keeper_state6','build/pwrgoal/keeper-state6/routine-map.json','build/pwrgoal/keeper-state6/validation.json'),
          ('keeper_route','build/pwrgoal/keeper-route/routine-map.json','build/pwrgoal/keeper-route/validation.json'),
          ('field_action','build/pwrgoal/field-action/routine-map.json','build/pwrgoal/field-action/validation.json'),
          ('front_ball','build/pwrgoal/front-ball/routine-map.json','build/pwrgoal/front-ball/validation.json'),
          ('official_contact','build/pwrgoal/official-contact/routine-map.json','build/pwrgoal/official-contact/validation.json'),
          ('near_action','build/pwrgoal/near-action/routine-map.json','build/pwrgoal/near-action/validation.json'),
          ('foul','build/pwrgoal/foul/routine-map.json','build/pwrgoal/foul/validation.json'),
          ('goal_result','build/pwrgoal/goal-result/routine-map.json','build/pwrgoal/goal-result/validation.json'),
          ('camera','build/pwrgoal/camera/routine-map.json','build/pwrgoal/camera/validation.json'),
          ('team_host','build/pwrgoal/team-host/routine-map.json','build/pwrgoal/team-host/validation.json')]
    loaded=[];pending=[]
    for module,path,report in maps:
        if not (ROOT/path).exists():pending.append(path);continue
        d=read(path)
        assert d.get('program_sha256',PROGRAM_SHA256)==PROGRAM_SHA256,path
        for r in d['routines']:
            fn=r.get('c_function',r.get('function'))
            if not fn:raise ValueError((path,'missing C function'))
            src=r.get('c_source',r.get('source'))
            ranges=[]
            for q in r.get('ranges',r.get('code_ranges',[])):
                a,b=number(q['start']),number(q['end_exclusive'])
                if q.get('sha256'):assert q['sha256']==sha(rom[a:b]),(path,fn,a,b)
                ranges.append((a,b))
            blocks=[]
            for block in r.get('asm_c_blocks',[]):
                a,b=number(block['start']),number(block['end_exclusive'])
                if block.get('sha256'):assert block['sha256']==sha(rom[a:b]),(path,fn,'block hash',a,b)
                if block.get('opcode_bytes_hex'):assert block['opcode_bytes_hex']==rom[a:b].hex(),(path,fn,'block opcodes',a,b)
                assert block.get('c_source',src)==src,(path,fn,'block source differs')
                blocks.append(dict(block,start=a,end_exclusive=b))
            records.append(dict(id=module+'.'+fn,module=module,title=r.get('title',fn),
                c_source=src,c_function=fn,aliases=list(r.get('aliases',[])),flows=[],ranges=ranges,
                entries=[number(e) for e in r.get('original_entries',r.get('entries',[]))],
                tables=[table_normalize(t) for t in r.get('tables',[])],
                validation_report=r.get('validation_report',report),validation_groups=r.get('validation_groups',[]),
                notes=r.get('notes',r.get('scope','')),role=r.get('role','reconstructed'),
                boundaries=r.get('boundaries',r.get('external_boundaries',[])),origin_map=path,
                explicit_asm_c_blocks=blocks))
        loaded.append(path)
    # Validate report paths, source symbols and data extents before running MAME.
    return records,loaded,pending


def mask_c(text):
    return re.sub(r'/\*.*?\*/|//[^\n]*|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'',
        lambda m:re.sub(r'[^\n]',' ',m.group()),text,flags=re.S)


def c_function(text,name):
    masked=mask_c(text)
    pattern=re.compile(r'^[^\n;{}]*\b'+re.escape(name)+r'\s*\(',re.M)
    for m in pattern.finditer(masked):
        p=masked.index('(',m.start());depth=1;p+=1
        while depth and p<len(masked):
            depth+=(masked[p]=='(')-(masked[p]==')');p+=1
        while p<len(masked) and masked[p].isspace():p+=1
        if p>=len(masked) or masked[p]!='{':continue
        end=p+1;depth=1
        while depth and end<len(masked):depth+=(masked[end]=='{')-(masked[end]=='}');end+=1
        assert depth==0,name
        a=m.start()
        while a<end and text[a].isspace():a+=1
        return dict(start_line=text.count('\n',0,a)+1,end_line=text.count('\n',0,end)+1,text=text[a:end])
    raise ValueError('C definition not found: '+name)


def contiguous(instructions):
    out=[]
    for pc,size in sorted(instructions.items()):
        if out and out[-1][1]==pc:out[-1]=(out[-1][0],pc+size)
        else:out.append((pc,pc+size))
    return out


def collect(rom,records,evidence_index=None):
    c=decoder();all_ins={};sources={}
    for r in records:
        p=ROOT/r['c_source'];text=p.read_text();sources[r['c_source']]=text
        r['c_source_sha256']=sha(p.read_bytes());r['c_definition']=c_function(text,r['c_function'])
        r['alias_definitions']={fn:c_function(text,fn) for fn in r['aliases']}
        if r['validation_report']:
            if evidence_index is not None:
                if r['validation_report'] not in evidence_index['reports']:
                    raise ValueError('Historical report attestation missing from evidence index: '+r['validation_report'])
            elif not (ROOT/r['validation_report']).exists():
                raise ValueError('Validation report missing: '+r['validation_report'])
        r['tables']=[table_normalize(t) for t in r['tables']]
        found={};edges=[];gaps=[]
        explicit=r['ranges']
        for a,b in explicit:
            pc=a
            while pc<b:
                i=instruction(c,rom,pc)
                if pc+i.size>b:raise ValueError(f'{r["id"]}: end{b:x} cuts instruction{pc:x}/{i.size}')
                if any(t['start']<pc+i.size and pc<t['end_exclusive'] for t in r['tables']):
                    raise ValueError(f'{r["id"]}: code overlaps declared table at{pc:x}')
                found[pc]=i.size;pc+=i.size
        for scope in r.pop('flows',[]):
            ins,ed,g=discover_flow(c,rom,scope,r['tables']);found.update(ins);edges.extend(ed);gaps.extend(g)
            r.setdefault('entries',[]).append(scope['entry'])
        if not r.get('entries') and explicit:r['entries']=[a for a,_ in explicit]
        r['entries']=sorted(set(r.get('entries',[])))
        # Add all direct transfer references in explicit ranges as well.
        for pc in found:
            i=instruction(c,rom,pc);mn=i.mnemonic.split('.')[0]
            from capstone import m68k_const as k
            if mn in ('jsr','bsr','jmp','bra') or any(o.type==k.M68K_OP_BR_DISP for o in i.operands):
                target=direct_target(i)
                if not any(e['source']==address(pc) for e in edges):edges.append(dict(source=address(pc),target=address(target) if target is not None else None,kind='call' if mn in ('jsr','bsr') else 'branch'))
        r['ranges']=[dict(start=a,end_exclusive=b,byte_count=b-a,sha256=sha(rom[a:b])) for a,b in contiguous(found)]
        r['instruction_addresses']=sorted(found);r['edges']=edges;r['flow_notes']=gaps
        for t in r['tables']:
            a,b=t['start'],t['end_exclusive'];assert 0<=a<b<=len(rom)
            assert (b-a)%t['width']==0,(r['id'],t)
            t.update(byte_count=b-a,sha256=sha(rom[a:b]))
        for pc,n in found.items():
            if pc in all_ins:assert all_ins[pc]==n,(r['id'],pc)
            all_ins[pc]=n
    # Conflicting starts are almost always a bad guessed entry/table border.
    prev_end=0
    for pc,n in sorted(all_ins.items()):
        if pc<prev_end:raise ValueError(f'Conflicting instruction boundaries at{pc:x}, prior end{prev_end:x}')
        prev_end=pc+n
    return all_ins,sources


def mame_listings(rom,ins,out,mame,force):
    raw=out/'mame';raw.mkdir(parents=True,exist_ok=True)
    spans=contiguous(ins)
    expected={f'{a:06x}-{b:06x}.asm':(a,b) for a,b in spans}
    # Keep only generated spans belonging to the current source map. Older
    # overlapping spans from an earlier catalogue are not current evidence.
    for old in raw.glob('*.asm'):
        if re.fullmatch(r'[0-9a-f]{6}-[0-9a-f]{6}\.asm',old.name) and old.name not in expected:
            old.unlink()
    todo={name:span for name,span in expected.items() if force or not (raw/name).exists()}
    command=[]
    if todo:
        for sub in ('config','nvram'):(raw/sub).mkdir(exist_ok=True)
        script=raw/'export.debug'
        # A bare hexadecimal length such as "a4" is an M68K register name in
        # MAME's expression parser. Leading zeros force a numeric expression.
        script.write_text('focus maincpu\n'+''.join(f'dasm {name},{a:08x},{b-a:08x}\n' for name,(a,b) in todo.items())+'quit\n')
        exe=shutil.which(mame)
        if not exe:raise RuntimeError('MAME executable not found: '+mame)
        exe=str(Path(exe).resolve())
        command=[exe,'pwrgoal','-rompath',str(ROOT/'roms'),'-video','none','-sound','none','-debug','-debugger','qt','-debugscript',str(script),'-debuglog','-skip_gameinfo','-noplugins','-inipath',str(raw/'config'),'-cfg_directory',str(raw/'config'),'-nvram_directory',str(raw/'nvram'),
            '-window','-resolution','320x240','-keyboardprovider','none','-mouseprovider','none',
            '-lightgunprovider','none','-joystickprovider','none','-uifontprovider','none',
            '-midiprovider','none','-networkprovider','none','-output','none','-noreadconfig']
        env=os.environ.copy();env.update(SDL_VIDEODRIVER='dummy',SDL_AUDIODRIVER='dummy',QT_QPA_PLATFORM='offscreen')
        with (raw/'mame.log').open('w') as log:
            r=subprocess.run(command,cwd=raw,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=60)
        if r.returncode:raise RuntimeError('MAME listing generation failed; see '+str(raw/'mame.log'))
    # MAME prints opcode words in uppercase and mnemonics in lowercase.
    # Keep that distinction: a case-insensitive word pattern would consume
    # the actual mnemonic "dbcc" as another hexadecimal opcode word.
    rows={};pattern=re.compile(r'^([0-9a-fA-F]+):\s+((?:[0-9A-F]{4}\s+)+)(.*)$')
    for name,(a,b) in expected.items():
        pc=a
        for line in (raw/name).read_text().splitlines():
            if not line.strip():continue
            m=pattern.match(line)
            if not m:raise ValueError(('MAME line format',name,line))
            at=int(m[1],16);data=bytes.fromhex(m[2]);assembly=m[3].rstrip()
            assert at==pc and at in ins,(name,at,pc)
            assert len(data)==ins[at],(name,at,'MAME/Capstone size mismatch',len(data),ins[at])
            assert data==rom[at:at+len(data)],(name,at,'ROM bytes differ')
            rows[at]=dict(address=at,bytes=data.hex(),assembly=assembly)
            pc+=len(data)
        assert pc==b,(name,pc,b)
    assert set(rows)==set(ins)
    receipt=dict(engine='MAME debugger, maincpu MC68020, dasm',program_sha256=PROGRAM_SHA256,
        instruction_count=len(rows),opcode_bytes_checked=sum(ins.values()),contiguous_listings=len(expected),
        files={name:sha((raw/name).read_bytes()) for name in expected},command=command,
        game_mutations='None. Read-only disassembly before running the game.',passed=True)
    (out/'disassembler-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    return rows,receipt


def export(rom,records,sources,rows,out,receipt,loaded,pending,evidence_index=None):
    from assembly_annotations import annotate
    block_count=annotate(records)
    generator_hashes={p:sha((ROOT/p).read_bytes()) for p in
        ('tools/export_assembly.py','tools/assembly_catalog.py','tools/assembly_annotations.py','tools/assembly_viewer.html')}
    listing_dir=out/'routines';listing_dir.mkdir(exist_ok=True)
    evidence={};symbols={}
    for r in records:
        if r['validation_report'] and r['validation_report'] not in evidence:
            if evidence_index is not None:
                evidence[r['validation_report']]=evidence_index['reports'][r['validation_report']]
            else:
                p=ROOT/r['validation_report'];evidence[r['validation_report']]=dict(sha256=sha(p.read_bytes()),report=json.loads(p.read_text()))
        symbols.setdefault(r['c_source'],[]).append(r['c_function'])
        lines=[f'; {r["title"]}',f'; C: {r["c_source"]} :: {r["c_function"]}',
               f'; Contract: {r["role"]}; source SHA256: {r["c_source_sha256"]}',
               '; Program SHA256: '+PROGRAM_SHA256,
               '; Entries: '+', '.join(address(v) for v in r['entries']),'; '+r['notes'],
               '; Validation: '+str(r['validation_report'])+(' [historical attestation only; original execution not repeated]' if evidence_index is not None else ''),';']
        previous=None
        for pc in r['instruction_addresses']:
            if pc!=previous:lines+=['',f'; Code interval begins at {address(pc)}']
            row=rows[pc];lines.append(f'{pc:06X}: {row["bytes"].upper():<24} {row["assembly"]}')
            previous=pc+len(row['bytes'])//2
        for t in r['tables']:
            lines+=['',f'; ROM DATA {address(t["start"])}..{address(t["end_exclusive"])} exclusive: {t["meaning"]}',f'; SHA256 {t["sha256"]}']
            a,b,w=t['start'],t['end_exclusive'],t['width']
            data_lines=[]
            for pc in range(a,b,16):
                data=rom[pc:min(pc+16,b)];vals=[f'${int.from_bytes(data[i:i+w],"big"):0{w*2}X}' for i in range(0,len(data),w)]
                data_lines.append(f'{pc:06X}: {data.hex().upper():<32} dc.{ {1:"b",2:"w",4:"l"}[w]} '+', '.join(vals))
            lines.extend(data_lines);t['listing']='\n'.join(data_lines)
        name=re.sub(r'[^a-zA-Z0-9_.-]','_',r['id'])+'.asm'
        (listing_dir/name).write_text('\n'.join(lines)+'\n')
        r['assembly_file']='routines/'+name;r['assembly_sha256']=sha((listing_dir/name).read_bytes())
        r['assembly_text']='\n'.join(lines)
    # Inventory all public core functions; absence must be visible, not hidden.
    mapped={r['c_function'] for r in records}|{f for r in records for f in r['aliases']}
    public=set()
    for p in (ROOT/'logic').glob('recovered_*.h'):
        public.update(re.findall(r'\b(powergoal_\w+)\s*\(',mask_c(p.read_text())))
    unmapped=sorted(public-mapped)
    catalogue=dict(title='Power Goal — originele assembly ↔ gereconstrueerde C',program_sha256=PROGRAM_SHA256,
        address_space='Maincpu byte addresses, original populated1MiB; code/table ends exclusive',
        method='Reviewed routine contracts and bounded control flow; all displayed instructions from MAME, every opcode byte matched to ROM.',
        records=records,loaded_maps=loaded,pending_maps=pending,unmapped_public_core_functions=unmapped,
        caveat='A routine listing is a source/evidence map, not a proof of whole-game equivalence, complete static discovery or a reassemblable original source tree.',
        disassembler_receipt=receipt,validation_reports=evidence,sources=sources,
        generator_source_sha256=generator_hashes)
    if evidence_index is not None:
        catalogue['execution_evidence_mode']='historical_attestations'
        catalogue['evidence_index']={k:v for k,v in evidence_index.items() if k!='reports'}
        catalogue['method']+=' Execution results are historical attestations from the compact source bundle; current source identities are recomputed, not execution equivalence.'
        catalogue['caveat']+=' The omitted raw reports/traces are not recreated by this export. Changed and missing source bindings remain visible. Original pass flags never become fresh pass claims.'
    # Keep JSON usable without duplicating C/ASM text; HTML embeds complete data.
    json_catalog={k:v for k,v in catalogue.items() if k not in ('sources','validation_reports')}
    json_catalog['records']=[{k:v for k,v in r.items() if k not in ('assembly_text','c_definition','alias_definitions')} for r in records]
    (out/'routine-map.json').write_text(json.dumps(json_catalog,ensure_ascii=False,indent=2)+'\n')
    with (out/'routine-map.csv').open('w',newline='') as h:
        w=csv.writer(h);w.writerow(['module','C source','C function','role','original entries','code ranges(end exclusive)','assembly file','validation report','notes'])
        for r in records:w.writerow([r['module'],r['c_source'],r['c_function'],r['role'],','.join(address(a) for a in r['entries']),';'.join(address(q['start'])+'..'+address(q['end_exclusive']) for q in r['ranges']),r['assembly_file'],r['validation_report'],r['notes']])
    template=(ROOT/'tools/assembly_viewer.html').read_text()
    if evidence_index is not None:
        template=template.replace('</header>','</header><div class="note warn">Opnieuw opgebouwde assemblykaart: ROM-bytes en huidige C-definities zijn gecontroleerd. Uitvoeringsbewijs is een historische attestatie uit de kleine bronbundel; de oude volledige rapporten en traces zijn niet opnieuw uitgevoerd. Bronafwijkingen staan per attestatie vermeld.</div>',1)
    payload=json.dumps(catalogue,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
    (out/'index.html').write_text(template.replace('__ASSEMBLY_DATA__',payload))
    joined='\n\n'.join(r['assembly_text'] for r in records)+'\n'
    (out/'powergoal-recovered.asm').write_text('; Original MAME listings grouped by C contract; shared intervals may repeat.\n'+joined)
    report=dict(passed=True,program_sha256=PROGRAM_SHA256,mapped_records=len(records),
        modules=sorted(set(r['module'] for r in records)),public_functions=len(public),
        mapped_public_functions=len(public&mapped),unmapped_public_functions=unmapped,
        pending_maps=pending,unique_instructions=len(rows),unique_opcode_bytes=receipt['opcode_bytes_checked'],
        table_references=sum(len(r['tables']) for r in records),source_files=len(sources),
        reviewed_block_to_c_links=block_count,
        generator_source_sha256=generator_hashes,
        source_hashes={p:sha((ROOT/p).read_bytes()) for p in sources},
        checks=['All MAME opcode words match unchanged verified ROM','MAME and Capstone instruction lengths agree',
                'No conflicting instruction starts','Every C symbol resolves to a definition',
                'Every linked validation report exists','All table bytes have range hashes',
                'All aliases resolve to C definitions'],
        limitations=['Legacy flow traversal follows direct branches only inside manually scoped neighbourhoods; indirect targets stay explicit',
                     'Listings/byte checks do not replace execution equivalence tests; report boundaries and caller contracts apply',
                     'Shared tails can appear in more than one routine listing; totals count unique opcode bytes',
                     'Native coroutine state, event transport and initializers are not original assembly functions'])
    if evidence_index is not None:
        report['execution_evidence_mode']='historical_attestations'
        report['execution_equivalence_retested']=False
        report['evidence_index']={k:v for k,v in evidence_index.items() if k!='reports'}
        report['historical_reports_linked']=len(evidence)
        report['historical_binding_totals']={key:sum(e['report']['current_source_binding_status'][key] for e in evidence.values()) for key in ('matched','missing','changed')}
        report['checks']=[('Every linked historical report has an explicit compact attestation' if item=='Every linked validation report exists' else item) for item in report['checks']]
        report['limitations'].append('Passed covers newly checked ASM/C/table structure and ROM byte identity only. Historical execution status and case counts are not fresh tests. Missing raw evidence prevents a full historical source/capture audit.')
    (out/'validation.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n')
    return report


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--program',type=Path,default=ROOT/'build/pwrgoal/regions/maincpu.bin')
    p.add_argument('--out',type=Path,help='Default: assembly, or rebuilt-assembly with --evidence-index')
    p.add_argument('--mame',default='mame',help='MAME executable or path (default: mame from PATH); inherits LD_LIBRARY_PATH')
    p.add_argument('--force-disassembly',action='store_true')
    p.add_argument('--catalog-only',action='store_true')
    p.add_argument('--evidence-index',type=Path,help='Explicit compact historical attestations; never substitutes them for full original reports.')
    a=p.parse_args();rom=a.program.read_bytes()[:0x100000];assert sha(rom)==PROGRAM_SHA256
    out=(a.out or ROOT/('build/pwrgoal/rebuilt-assembly' if a.evidence_index else 'build/pwrgoal/assembly')).resolve()
    if a.evidence_index and out.is_relative_to((ROOT/'build/pwrgoal/assembly').resolve()):
        raise ValueError('Compact evidence mode must use a separate output directory; preserve the prebuilt historical M16 assembly.')
    out.mkdir(parents=True,exist_ok=True)
    evidence_index=load_evidence_index(a.evidence_index.resolve()) if a.evidence_index else None
    records,loaded,pending=load_catalog(rom)
    ins,sources=collect(rom,records,evidence_index)
    if a.catalog_only:
        print(json.dumps(dict(records=len(records),instructions=len(ins),pending=pending)));return
    rows,receipt=mame_listings(rom,ins,out,a.mame,a.force_disassembly)
    print(json.dumps(export(rom,records,sources,rows,out,receipt,loaded,pending,evidence_index),indent=2))

if __name__=='__main__':main()
