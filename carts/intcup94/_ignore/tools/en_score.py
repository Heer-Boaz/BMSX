"""Read the World EN program's sequence directory and timed track records."""
import struct


def score_header(en, seq):
    # C158b4: both directories have an eight-byte header.
    base = 0x120000
    score = base + struct.unpack_from('>I', en, base+8+4*seq)[0]
    base = 0x12d9a6
    settings = base + struct.unpack_from('>H', en, base+8+2*seq)[0]
    return score, settings


def tracks(en, seq):
    score, settings = score_header(en, seq)
    tempo = en[settings+30]
    for lane, offset in enumerate(struct.unpack_from('>8I', en, score+8)):
        if offset:
            p = score+offset
            size, = struct.unpack_from('>I', en, p)
            # Each lane owns its preset and mixer strip (C128c6/C12942).
            yield lane, tempo, en[settings+32+14*lane:settings+46+14*lane], en[p+4:p+size]


def events(track):
    # C1475e/C14884: the low seven bits of the marked delta byte encode
    # the distance to the NEXT event. E6 instead carries a 16-bit delay.
    ticks = 0
    p = 0
    while p < len(track):
        delay, op = track[p:p+2]
        if op == 0xe9:
            assert p+2 == len(track)
            yield ticks, op, 0, 0
            return
        a, b = track[p+2:p+4]
        if op == 0xe6:
            ticks += (a<<8)|b
        else:
            assert delay & 128 and (op < 0x58 or op in (0xb0,0xb1,0xb5,0xb6,0xd9))
            yield ticks, op, a, b
            ticks += delay & 127
        p += 4
