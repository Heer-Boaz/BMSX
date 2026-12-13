"""Decode F3 graphics from address-ordered regions before MAME tile_decode()."""

LOW_BYTES_PER_TILE = 128
HIGH_BYTES_PER_TILE = 64
PALETTE_DUMP_SIZE = 0x8000


def _decode_sprite(low, high, lo_base, hi_base) -> bytes:
    result = bytearray(256)
    for group in range(64):
        lo0, lo1 = low[lo_base + group * 2], low[lo_base + group * 2 + 1]
        hi = high[hi_base + group]
        p = group * 4
        result[p] = (lo0 & 15) | ((hi & 3) << 4)
        result[p + 1] = (lo0 >> 4) | ((hi & 12) << 2)
        result[p + 2] = (lo1 & 15) | (hi & 48)
        result[p + 3] = (lo1 >> 4) | ((hi & 192) >> 2)
    return bytes(result)


def _decode_playfield(low, high, lo_base, hi_base) -> bytes:
    result = bytearray(256)
    for halfrow in range(32):
        plane4, plane5 = high[hi_base + halfrow * 2], high[hi_base + halfrow * 2 + 1]
        pixel_base = halfrow * 8
        low_base = lo_base + halfrow * 4
        for pair in range(4):
            lo = low[low_base + pair]
            bit = pair * 2
            result[pixel_base + bit] = (lo & 15) | (((plane4 >> bit) & 1) << 4) | (((plane5 >> bit) & 1) << 5)
            result[pixel_base + bit + 1] = (
                (lo >> 4) | (((plane4 >> (bit + 1)) & 1) << 4) | (((plane5 >> (bit + 1)) & 1) << 5)
            )
    return bytes(result)


def decode_tile(regions, kind: str, index: int) -> bytes:
    """Decode 16x16 pens from paired F3 regions (bytes or read-only mappings)."""
    if kind == "sprites":
        return _decode_sprite(
            regions["sprites"], regions["sprites_hi"], index * LOW_BYTES_PER_TILE, index * HIGH_BYTES_PER_TILE
        )
    if kind == "tilemap":
        return _decode_playfield(
            regions["tilemap"], regions["tilemap_hi"], index * LOW_BYTES_PER_TILE, index * HIGH_BYTES_PER_TILE
        )
    raise ValueError("kind must be 'sprites' or 'tilemap'")


def decode_palette(palette_dump: bytes) -> list[tuple[int, int, int]]:
    """Read a byte-addressed BE32 dump of 0x440000..0x447fff as RGB colors."""
    if len(palette_dump) != PALETTE_DUMP_SIZE:
        raise ValueError("Palette dump must contain 32768 bytes from 0x440000..0x447fff")
    return [
        (palette_dump[p + 1], palette_dump[p + 2], palette_dump[p + 3])
        for p in range(0, PALETTE_DUMP_SIZE, 4)
    ]
