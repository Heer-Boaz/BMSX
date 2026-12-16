"""dc54/daad, 2f246 and 2e292: the World cabinet's country records."""

import struct


def pack_teams(rom, out):
    # Directory first; offsets point directly to mapped, little-endian arrays.
    # Multiple countries share a formation, lane map or receiver program.
    buf = bytearray(40 * 22)
    offsets = {}

    def array(data):
        if data not in offsets:
            buf.extend(bytes(-len(buf) % 2))
            offsets[data] = len(buf)
            buf.extend(data)
        return offsets[data]

    # 2e28a dispatches by country. Both attacks call 2e8ec, but load A1
    # from different PC-relative directories at 2f7fc and 305e2.
    receiver_tables = {0x2f7be: (0x300a0, 3), 0x305a4: (0x30eac, 2)}
    for team in range(40):
        formations = []
        for side in range(2):
            entry = 0xdf10 + 4*team + 2*side
            data = entry + struct.unpack_from('>h', rom, entry)[0]
            formations.append(array(struct.pack('<33H', *struct.unpack_from('>33H', rom, data))))
        lane, = struct.unpack_from('>I', rom, 0x2f246 + 4*team)
        attack, = struct.unpack_from('>I', rom, 0x2e292 + 4*team)
        directory, carry_role_limit = receiver_tables[attack]
        choices, = struct.unpack_from('>I', rom, directory + 4*team)
        passer = bytes(v >> 8 for v in struct.unpack_from('>80H', rom, choices))
        struct.pack_into('<6H7sBH', buf, 22*team, *formations, array(rom[lane:lane+120]),
                         array(passer), *struct.unpack_from('>2H', rom, 0x2e806 + 4*team),
                         rom[0xdd1a+7*team:0xdd21+7*team], rom[0x225b8+team], carry_role_limit)
    (out/'ic_teams.bin').write_bytes(buf)
    # 1f868 selects the World table; seven-byte member and five-byte CPU tuning rows.
    roster, = struct.unpack_from('>I', rom, 0x1f854+4*struct.unpack_from('>H', rom, 0x7fffe)[0])
    (out/'ic_cup.bin').write_bytes(rom[roster:roster+40] + rom[0xde32:0xde6a] + rom[0xde6a:0xde6a+33*5])


def pack_player_info(rom, out):
    # 2a2aa: every displacement is relative to ITS OWN word, including
    # the eleven role entries. Preserve the padding the FIX printer writes.
    def text_at(entry):
        p = entry + struct.unpack_from('>h', rom, entry)[0]
        field = rom[p:rom.index(0,p)]
        assert len(field)==13
        return field

    data = bytearray()
    for country in range(40):
        p = 0x2a4ee+2*country
        team = p + struct.unpack_from('>h', rom, p)[0]
        data.extend(rom[0x2a3a2+4*country:0x2a3a5+4*country])  # e.g. HOL, not the HUD's NED
        for role in range(11): data.extend(text_at(team+2*role))
    for variant in range(16): data.extend(text_at(0x2a442+2*variant))
    for p in (0x2a1f0,0x2a212,0x2a230):
        data.extend(rom[p:rom.index(0,p)])
    (out/'ic_player_info.bin').write_bytes(data)
