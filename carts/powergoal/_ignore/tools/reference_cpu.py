"""Isolated F3 MC68020 actor-task address space and observation digest."""
from pathlib import Path
from unicorn import Uc, UC_ARCH_M68K, UC_MODE_BIG_ENDIAN
from unicorn import m68k_const as k

REF = Path(__file__).resolve().parents[1] / 'reference'
RAM, SIZE, STACK = 0x400000, 0x20000, 0x500800
ROM = REF / 'build/pwrgoal/regions/maincpu.bin'


class ActorMachine:
    def __init__(self, rom, ram, actor):
        u = self.cpu = Uc(UC_ARCH_M68K, UC_MODE_BIG_ENDIAN)
        u.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
        u.mem_map(0, len(rom))
        u.mem_write(0, rom)
        u.mem_map(RAM, SIZE)
        u.mem_write(RAM, bytes(ram))
        u.mem_map(STACK & ~0xfff, 0x1000)
        self.put('SR', 0x2000)
        for i in range(8):
            self.put(f'D{i}', 0xadba1234)  # deliberate unknown-register challenge
        self.put('A2', actor)
        self.put('A5', 0x410000)
        self.put('A7', STACK)

    def reg(self, name):
        return self.cpu.reg_read(getattr(k, 'UC_M68K_REG_' + name))

    def put(self, name, value):
        self.cpu.reg_write(getattr(k, 'UC_M68K_REG_' + name), value)

    def word(self, address):
        return int.from_bytes(self.cpu.mem_read(address, 2), 'big')

    def long(self, address):
        return int.from_bytes(self.cpu.mem_read(address, 4), 'big')

    def write_word(self, address, value):
        self.cpu.mem_write(address, (value & 0xffff).to_bytes(2, 'big'))

    def write_long(self, address, value):
        self.cpu.mem_write(address, (value & 0xffffffff).to_bytes(4, 'big'))

    def call(self, pc, **registers):
        # The sentinel is in the harness stack mapping, independent of ROM size.
        stop = STACK + 0x100
        for name, value in registers.items():
            self.put(name, value & 0xffffffff)
        self.put('A7', STACK)
        self.write_long(STACK, stop)
        self.cpu.emu_start(pc, stop, count=8000)
        assert self.reg('PC') == stop and self.reg('A7') == STACK + 4, hex(pc)

    def pop_return_pc(self):
        sp = self.reg('A7')
        self.put('A7', sp + 4)
        return self.long(sp)


def digest(h, words):
    for w in words:
        h = ((h ^ (w & 0xffffffff))*0x1000193) & 0xffffffff
    return h


def checkpoints(rows):
    h=0x811c9dc5
    checks=[]
    for tick,row in enumerate(rows,1):
        h=digest(h,row)
        if tick%16==0 or tick==len(rows): checks.append([tick,h])
    return checks
