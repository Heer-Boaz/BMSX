"""Compile the World music scores and individual stereo instrument articulations.

The offline instrument bench feeds *one note* to the World EN firmware. Its
oscillator controls select and shape words from the private ES sample ROM.
An independent original EN start measures only the first-attack latency
where the game issues a cue directly. The score events come from the ROM; no song audio or trace is packed.
"""
from bisect import bisect_right
from pathlib import Path
import struct
import subprocess
import tempfile
from music_bank import RATE, write_score
from en_score import score_header, tracks, events
from sound_bank import gain_q12

TOOLS = Path(__file__).parent.resolve()
PPQ = 96
SCORES = ((0x53,'selection'), (0x65,'foul'), (0x66,'exit'), (0x67,'treatment'),
          (0x68,'continue_offer'), (0x54,'goal'), (0x79,'goal2'), (0x7d,'goal_call'),
          (0x7e,'even_goal'), (0x7f,'super_goal'), (0x7a,'penalty'),
          (0x55,'round_clear'), (0x7b,'ending'), (0x56,'game_over'))
MASTER_FADES = {0x53:0x97, 0x55:0x98, 0x67:0x9a, 0x68:0x9b, 0x7a:0x9d, 0x7b:0x9e}


def arrangement(en, seq):
    # EN C158a6: the conductor (directory +4) is distinct from the eight
    # instrument lanes (+8). Its E6 delay, NOT the last lane's E9, sets the bar loop.
    score, settings = score_header(en, seq)
    conductor = score + struct.unpack_from('>I', en, score+4)[0]
    assert en[conductor+4:conductor+6] == b'\x80\xe6'
    length, = struct.unpack_from('>H', en, conductor+6)
    repeat = bool(en[settings+1] & 2)
    controls = {}
    attacks = []
    for lane, tempo, strip, data in tracks(en, seq):
        program = strip[1]
        stream = controls[lane] = []
        first = len(attacks)
        pedal = []
        latches = {0xb0:64}
        initial = tuple(latches.items())
        for tick, op, x, y in events(data):
            if op == 0xd9:
                program = y
            elif op in (0xb0, 0xb1, 0xb6):
                stream.append((tick, op, y))
                if op==0xb6: pedal.append((tick,y))
                latches[op] = y
                initial = tuple(sorted(latches.items()))
            elif op != 0xe9:
                assert op < 0x58
                # Preserve ROM order even when a controller follows KEY at the
                # same pulse. One shared strip, not a copy of the song per note.
                attacks.append((tick, (lane, program, op, x, y, initial), len(stream)))
        # B6 holds gated notes until pedal-up. Keep the four sustained
        # ending keys out of the released-voice pool during that interval.
        for i in range(first,len(attacks)):
            tick,key,cursor = attacks[i]
            gate = ((key[3]&3)<<8)|key[4]
            release = bisect_right(pedal,tick+gate,key=lambda e:e[0])
            if release and pedal[release-1][1]:
                gate = next(at for at,value in pedal[release:] if value==0)-tick
            attacks[i] = tick,key,cursor,gate
    attacks.sort(key=lambda a:(a[0],a[1][0]))
    return tempo, length, repeat, controls, attacks


def single_key(art):
    lane, patch, key, x, y, initial, changes = art
    # Synthetic stimulus, no original bar or accompaniment. A long conductor
    # holds E9 out of reach, including during the note's release.
    events = [(2, 0xd9, 0, patch), *((2, op, 0, v) for op, v in initial), (2, key, x, y)]
    events.extend((2+at, op, 0, value) for at, op, value in changes)
    body = bytearray(b'\x80\xe6\x00\x02')
    for i, (at, op, a, b) in enumerate(events):
        dt = events[i+1][0]-at if i+1<len(events) else 0
        body.extend((128+min(127, dt), op, a, b))
        if dt > 127:
            body.extend(struct.pack('>HH', 0x80e6, dt-127))
    body.extend(b'\x80\xe6\x40\x00\x80\xe9')
    # +0x2c auxiliary empty track; +4 conductor; +8..+24 performers.
    dirs = [0]*12
    dirs[11] = 48
    data = b'\x00\x00\x00\x06\x80\xe9'
    dirs[1] = 48+len(data)
    data += b'\x00\x00\x00\x0a\x80\xe6\x40\x00\x80\xe9'
    dirs[2+lane] = 48+len(data)
    data += struct.pack('>I', 4+len(body))+body
    dirs[0] = 48+len(data)
    return struct.pack('>12I', *dirs)+data


def master_fade(work):
    # Drive 89 on a flat sustained EN strip, not on the music. Its stereo
    # volume latch gives the normalized transfer curve for the APU mixer.
    raw=(work/'fader.bin').read_bytes()
    points=list(struct.iter_unpack('<IB',raw))
    initial=gain_q12(points[0][1])
    curve=[]
    for at,v in points:
        gain=gain_q12(v)*4096//initial
        if not curve or gain!=curve[-1][1]: curve.append((at,gain))
    assert curve[0]==(0,4096) and curve[-1][1]==0
    return curve


def layers(work, instruments):
    # A quiet attack can open over several updates. Take the peak levels
    # of each layer during its isolated onset, not just its first write.
    regs = [0]*13
    live = {}
    result = []
    with (work/'oscillators.bin').open('rb') as f:
        while record := f.read(8):
            at,slot,reg,value = struct.unpack('<IBBH',record)
            if slot==255:
                yield result
                result=[]
                live.clear()
                continue
            regs[reg]=value
            if reg==0:
                if value&3:
                    live.pop(slot,None)
                else:
                    ident=instruments.add(regs[12],regs[1],regs[10]<<16|regs[11],
                                          regs[2]<<16|regs[3],regs[4]<<16|regs[5],value)
                    layer=[at*44100//RATE,ident,regs[8],regs[9],bool(value&8)]
                    live[slot]=layer
                    result.append(layer)
            elif reg in (8,9) and slot in live:
                layer=live[slot]
                layer[reg-6]=max(layer[reg-6],value)


def score_data(program,en,cue):
    p,=struct.unpack_from('>I',program,0x7f948+4*cue)
    kind,seq,volume=program[p:p+3]
    assert kind==0
    fade=b''
    if cue in MASTER_FADES:
        p,=struct.unpack_from('>I',program,0x7f948+4*MASTER_FADES[cue])
        assert program[p:p+5]==bytes((3,7,7,0x89,seq))
        fade=program[p+5:p+9]
    tempo,length,repeat,_,attacks=arrangement(en,seq)
    return seq,volume,fade,tempo,length,repeat,attacks


def compile_score(work, out, stem, instruments, data):
    _,_,fade,tempo,length,repeat,attacks=data
    den=PPQ*tempo
    dispatch=0
    if stem!='selection':
        first,=struct.unpack('<I',(work/'attack_clock.bin').read_bytes())
        dispatch=first-attacks[0][0]*60*44100//den
    keys=dict.fromkeys(key for _,key,_,_ in attacks)
    patches=dict(zip(keys,layers(work,instruments),strict=True))
    notes=[]
    for pulse,key,_,gate in attacks:
        at=dispatch+pulse*60*44100//den
        for delay,patch,left,right,loop in patches[key]:
            # Finite percussion and speech end at the waveform boundary.
            duration=(pulse+gate)*60*44100//den-pulse*60*44100//den if loop else 0
            levels=gain_q12(left>>8)*4 | (gain_q12(right>>8)*4)<<16
            notes.append((at+delay,patch,duration,levels))
    period,carry=divmod(length*60*44100,den) if repeat else (0,0)
    # Selection is cued nine field turns after the credit pulse.
    lead = 9 * 28296 * 44100 // 1667875 if stem == 'selection' else 0
    write_score(out, stem, [(at + lead, patch, gate, 4096, pan) for at, patch, gate, pan in notes],
                priority=3 if stem == 'goal_call' else 1, loop=(period, carry, den) if repeat else None,
                fade=master_fade(work) if fade else [])


def pack_music(program, regions, out, machine, env, instruments):
    en=regions['taito_en:audiocpu']
    for cue,stem in SCORES:
        data=score_data(program,en,cue)
        seq,volume,fade,_,_,_,attacks=data
        keys=dict.fromkeys(key for _,key,_,_ in attacks)
        with tempfile.TemporaryDirectory(prefix='2026-patches-') as name:
            work=Path(name)
            with (work/'keys.bin').open('wb') as f:
                f.write(struct.pack('>BBHBB',seq,volume,len(keys),len(fade),stem!='selection')+fade)
                for key in keys:
                    single=single_key((*key,()))
                    f.write(struct.pack('>HH',len(single),18)+single)
            subprocess.run([*machine,'-sound','none','-autoboot_script',str(TOOLS/'en_instrument.lua'),
                            '-seconds_to_run',str(60+len(keys)*28//58)],cwd=work,env=env,check=True)
            compile_score(work,out,stem,instruments,data)
