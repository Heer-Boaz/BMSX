"""dc54/daad, 2f246 and 300a0: the World cabinet's country records."""

import struct


def pack_teams(rom, out):
    # Directory first; offsets point directly to mapped, little-endian arrays.
    # Multiple countries share a formation, lane map or receiver program.
    buf = bytearray(40 * 20)
    offsets = {}

    def array(data):
        if data not in offsets:
            buf.extend(bytes(-len(buf) % 2))
            offsets[data] = len(buf)
            buf.extend(data)
        return offsets[data]

    for team in range(40):
        formations = []
        for side in range(2):
            entry = 0xdf10 + 4*team + 2*side
            data = entry + struct.unpack_from('>h', rom, entry)[0]
            formations.append(array(struct.pack('<33H', *struct.unpack_from('>33H', rom, data))))
        lane, = struct.unpack_from('>I', rom, 0x2f246 + 4*team)
        choices, = struct.unpack_from('>I', rom, 0x300a0 + 4*team)
        passer = bytes(v >> 8 for v in struct.unpack_from('>80H', rom, choices))
        struct.pack_into('<6H7sB', buf, 20*team, *formations, array(rom[lane:lane+120]),
                         array(passer), *struct.unpack_from('>2H', rom, 0x2e806 + 4*team),
                         rom[0xdd1a+7*team:0xdd21+7*team], rom[0x225b8+team])
    (out/'ic_teams.bin').write_bytes(buf)
    # 1f868 selects the World table; seven-byte member and five-byte CPU tuning rows.
    roster, = struct.unpack_from('>I', rom, 0x1f854+4*struct.unpack_from('>H', rom, 0x7fffe)[0])
    (out/'ic_cup.bin').write_bytes(rom[roster:roster+40] + rom[0xde32:0xde6a] + rom[0xde6a:0xde6a+33*5])
