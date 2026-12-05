"""2.2O colour ramp (3274) to a BMSX BGR555 CLUT entry."""


def packed_color(program, addr, levels):
    color = int.from_bytes(program[addr : addr + 2], 'big')
    r = levels[((color >> 11) & 30) | ((color >> 3) & 1)] >> 3
    g = levels[((color >> 7) & 30) | ((color >> 2) & 1)] >> 3
    b = levels[((color >> 3) & 30) | ((color >> 1) & 1)] >> 3
    return 0x8000 | r | (g << 5) | (b << 10)
