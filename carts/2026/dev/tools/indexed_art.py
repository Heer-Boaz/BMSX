"""Read F3 sprite tile grids for the offline image exporters."""
import struct


def sprite_record(program, graphic):
    """F3 sprite table in screen order. The cabinet screen itself is flipped."""
    ctl, dx, dy, p = struct.unpack_from('>HbbI', program, 0x3B4B0 + 8 * graphic)
    cw, rh, count = struct.unpack_from('>HHH', program, p)
    cols, rows = cw + 1, rh + 1
    assert count == cols * rows - rh
    tiles = struct.unpack_from(f'>{cols * rows}H', program, p + 6)
    fx, fy = bool(ctl & 0x8000), bool(ctl & 0x4000)
    flips = int(not (bool(ctl & 0x100) ^ fx)) | (int(not (bool(ctl & 0x200) ^ fy)) << 1)
    left = dx if fx else -dx - cols * 16
    top = dy if fy else -dy - rows * 16
    cells = ((x, y, tiles[(x if fx else cols-1-x)*rows + (y if fy else rows-1-y)])
             for x in range(cols) for y in range(rows))
    return left, top, ctl & 255, flips, cols, rows, cells
