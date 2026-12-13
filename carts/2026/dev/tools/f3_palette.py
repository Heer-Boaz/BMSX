"""BMSX BGR555 colours from RGB888 or the 2.2O colour ramp (3274)."""


def rgb555(rgb):
    return ((rgb >> 19) & 31) | ((rgb >> 6) & 0x3e0) | ((rgb << 7) & 0x7c00)


def packed_color(program, addr, levels):
    color = int.from_bytes(program[addr : addr + 2], 'big')
    r = levels[((color >> 11) & 30) | ((color >> 3) & 1)] >> 3
    g = levels[((color >> 7) & 30) | ((color >> 2) & 1)] >> 3
    b = levels[((color >> 3) & 30) | ((color >> 1) & 1)] >> 3
    return 0x8000 | r | (g << 5) | (b << 10)
