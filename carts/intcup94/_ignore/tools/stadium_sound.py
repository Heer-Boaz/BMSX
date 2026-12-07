"""World KANSEI sequencer instruments: a single filtered loop for each stand."""
import struct
from powergoal.audio import CLOCK_HZ, preview_voice
from en_score import tracks, events
from sound_bank import gain_q12, instrument, write_voice

# EN patch, sample-directory entry, programmed control/K1/K2 and the
# ES5505 mixer level for each of the World 86h volume operands in this strip.
# Isolated 81/86 commands, including successive ball-zone changes.
MIX = {
    7: (0,0x30c,0xffb0,0xff00,{0:35,58:177,61:182,70:188,75:192,81:195}),
    10:(8,0xb0c,0xffb0,0xffb0,{48:184,52:190,56:195,61:202,68:207,75:212}),
    8: (2,0xb0c,0xffb0,0xffb0,{76:213,64:204}),
    9: (4,0xb0c,0xffb0,0xffb0,{66:206}),
}


def crowd_voice(region,en,patch):
    ix,control,k1,k2,_ = MIX[patch]
    attack,start,end = instrument(region,en,2,ix)
    # EN resets the attack phase to a source word; START/END ignore
    # their low 5 bits. The hardware steps by half of FC in Q9.
    attack &= ~511
    start &= ~31
    end &= ~31
    step=632//2
    loop_at=max(0,(start-attack+step//2)//step)
    count=loop_at+(end-start+step//2)//step
    voice=dict(accumulator_raw_9=attack,start_raw_9=start,end_raw_9=end,bank_register=5,
               frequency=2*step,initial_direction='forward',loop_mode='forward',active_last=31)
    native=CLOCK_HZ//512
    pcm,rate,live=preview_voice(region,voice,count/native)
    assert live and len(pcm)==count*2
    # MAME es5506.cpp apply_filters: 030C has TWO high-pass poles.
    # The other stadium strips select LP4 alone (K2 on the last pair).
    def trunc(v,shift):
        return (v+((1<<shift)-1 if v<0 else 0))>>shift
    poles=[0]*4
    result=bytearray(len(pcm))
    for n,(x,) in enumerate(struct.iter_unpack('<h',pcm)):
        prev=0
        for i,k in enumerate((k1,k1,k2,k2)):
            old=poles[i]
            if i<2 or control&0x800:
                x=old+trunc((x-old)*(k>>4),12)
            else:
                x=x-prev+trunc((k>>4)*old,13)+trunc(old,1)
            prev,poles[i]=old,x
        struct.pack_into('<h',result,2*n,x)
    return result,rate,loop_at


def pack_stands(program,regions,out):
    en,region=regions['taito_en:audiocpu'],regions['taito_en:ensoniq']
    commands=(*range(0x3c,0x40),*range(0x6a,0x77))
    strips={}
    presets=bytearray()
    for cue in commands:
        p,=struct.unpack_from('>I',program,0x7f948+4*cue)
        kind=program[p]
        if kind==0:
            seq,volume=program[p+1:p+3]
        else:
            assert program[p:p+4]==bytes((3,4,4,0x86))
            seq,volume=program[p+4:p+6]
        if seq not in strips:
            (_,tempo,_,track),=tracks(en,seq)
            attacks=[]
            for pulse,op,x,y in events(track):
                if op==0xd9:patch=y
                if op==0xe9 or op<0x58:
                    assert op==0xe9 or op==39 and x==125
                    attacks.append(pulse*60*44100//(96*tempo))
            pcm,rate,loop=crowd_voice(region,en,patch)
            # Packer reads the loop from its normal filename metadata and
            # writes a BADP header. Bias INSIDE the integer frame, not onto
            # a floating-point boundary at the prior address.
            write_voice(out/f'ic_stand_{seq:02x}@l={(loop+.5)/rate:.9f}.wav',pcm,rate)
            strips[seq]=(patch,attacks)
        presets+=struct.pack('<HHH',cue,seq,gain_q12(MIX[strips[seq][0]][4][volume]))
    # One mapped program per sequence. Long stretches cost four deadline
    # comparisons a presentation, no PCM transfers and no per-tick tables.
    # At E9 the track is finished; match events can restart it earlier.
    offsets=[];clock=[]
    for seq in range(0x2c,0x30):
        offsets.append(4+len(clock))
        clock.extend(strips[seq][1]);clock.append(0xffffffff)
    (out/'ic_stand_ticks.bin').write_bytes(struct.pack(f'<{len(clock)+4}I',*offsets,*clock))
    (out/'ic_stand_mix.bin').write_bytes(presets)
