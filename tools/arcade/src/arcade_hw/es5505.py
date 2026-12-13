"""ES5505 register timing, sample windows and voice playback on the F3 sound board."""

import struct
from array import array

CLOCK_HZ = 15_238_090
ADDRESS_MASK = 0x1FFFFFFF
BANK_WORDS = 1 << 20

# ES5505 control register. BLE has no effect without LPE.
LPE = 0x08
BLE = 0x10
DIR = 0x40


def source_window(control: int, accumulator: int, start: int, end: int) -> tuple[int, int]:
    """Inclusive source words reached by a captured voice, given raw Q9 addresses."""
    first = accumulator >> 9
    start, end = start >> 9, end >> 9
    if control & DIR:
        lower, upper = start, max(first, end) if control & LPE else first
    else:
        lower, upper = min(first, start) if control & LPE else first, end
    if not 0 <= lower <= upper < BANK_WORDS:
        raise ValueError(
            "Voice window wraps or has inconsistent bounds; preserve registers for later decoding"
        )
    return lower, upper


def _bank_mask(region: bytes) -> int:
    if len(region) % (2 * BANK_WORDS) or not region:
        raise ValueError("Sample region must contain complete 2 MiB banks")
    banks = len(region) // (2 * BANK_WORDS)
    if banks & (banks - 1):
        raise ValueError("Taito sample-bank masking requires a power-of-two region size")
    return banks - 1


def source_pcm(region: bytes, bank_register: int, first: int, last: int) -> bytes:
    """Unchanged signed-16 PCM words, converted from ROM big endian to WAV LE."""
    bank_mask = _bank_mask(region)
    if not 0 <= first <= last < BANK_WORDS:
        raise ValueError("PCM source bounds exceed one bank")
    offset = (((bank_register & bank_mask) << 20) + first) * 2
    words = array("h")
    words.frombytes(memoryview(region)[offset : offset + (last - first + 1) * 2])
    words.byteswap()
    return words.tobytes()


def render_voice(
    region: bytes, frames: int, *, bank: int, control: int, frequency: int,
    accumulator: int, start: int, end: int,
) -> tuple[bytearray, bool]:
    """Render up to frames native samples. Return unfiltered LE PCM and whether the voice is still running.

    As in MAME, expand the ES5505 Q9 address registers to Q11 to preserve
    half-fraction frequency steps, interpolation and loop overshoot.
    """
    base = (bank & _bank_mask(region)) << 20
    phase = (accumulator & ADDRESS_MASK) << 2
    start, end = start << 2, end << 2
    step = (frequency & 0xFFFE) << 1
    reverse = bool(control & DIR)
    accumulator_mask = (ADDRESS_MASK << 2) | 3
    pcm = bytearray(frames * 2)

    def sample(address: int) -> int:
        word = base + (address & (BANK_WORDS - 1))
        return struct.unpack_from(">h", region, word * 2)[0]

    for offset in range(0, len(pcm), 2):
        integer, fraction = phase >> 11, phase & 2047
        value = (sample(integer) * (2048 - fraction) + sample(integer + 1) * fraction) >> 11
        struct.pack_into("<h", pcm, offset, value)
        phase = (phase - step if reverse else phase + step) & accumulator_mask
        crossed = phase < start if reverse else phase > end
        if not crossed:
            continue
        if not control & LPE:
            del pcm[offset + 2 :]
            return pcm, False
        if control & BLE:
            phase = (start + (start - phase) if reverse else end - (phase - end)) & accumulator_mask
            reverse = not reverse
        else:
            phase = (end - (start - phase) if reverse else start + (phase - end)) & accumulator_mask
    return pcm, True
