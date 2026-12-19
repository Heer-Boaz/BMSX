import test from 'node:test';
import assert from 'node:assert/strict';
import { outcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 5, memory and bus access: access rules and the bus-fault record as a program
// sees them (docs/book1, "Memory and bus access"). A case is a system program whose
// exception function counts the exception and continues after the faulting instruction.
// Every case runs at O0 and O3 on the TypeScript and
// on the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(outcome(name, SETUP + source), { values }));
});

// fault[0..3] are CODE, ADDR, ACCESS and ACK.
const SETUP = `local fault<const>: *word = 0x08010208
bss exceptions: word[2]
function exception()
	exceptions[0] = exceptions[0] + 1
	exceptions[1] = cop0.cause
	cop0.epc = cop0.epc + 4
end
`;
const UNMAPPED = 1, UNALIGNED_IO = 2, READ_ONLY = 3, BUS_ERROR = 0x1c;
const READ = 1, WRITE = 2, U8 = 0x100, U16 = 0x200, U32 = 0x400, WORD = 0x800;

check('the bus-fault record', [
	['a load from an address without memory records the fault and raises a bus error', `local got = mem[0x04000000]
return fault[0], fault[1], fault[2], exceptions[0], exceptions[1]`, [UNMAPPED, 0x04000000, READ | WORD, 1, BUS_ERROR]],
	['the record names the width and the direction of the access', `local access = {}
local function clear() fault[3] = 1 end
local value = mem8[0x04000000] access[1] = fault[2] clear()
value = mem16le[0x04000000] access[2] = fault[2] clear()
value = mem32le[0x04000000] access[3] = fault[2] clear()
mem[0x04000000] = 1 access[4] = fault[2] clear()
mem8[0x04000000] = 1 access[5] = fault[2] clear()
return access[1], access[2], access[3], access[4], access[5], exceptions[0]`, [READ | U8, READ | U16, READ | U32, WRITE | WORD, WRITE | U8, 5]],
	['the first fault stays until it is acknowledged; every fault raises its own exception', `local a = mem[0x04000000]
mem8[0x05000001] = 1
local kept_address, kept_access = fault[1], fault[2]
fault[3] = 0
local after_zero = fault[0]
fault[3] = 5
return kept_address, kept_access, after_zero, fault[0], fault[1], fault[2], fault[3], exceptions[0]`, [0x04000000, READ | WORD, UNMAPPED, 0, 0, 0, 0, 2]],
	['the fault registers themselves are read-only', `fault[0] = 9
return fault[0], fault[1], fault[2], exceptions[0]`, [READ_ONLY, 0x08010208, WRITE | WORD, 1]],
]);

check('memory areas', [
	['system ROM cannot be written, and nothing lies beyond its end', `rodata fixed: word = 0x1234
mem[fixed] = 1
local code = fault[0]
fault[3] = 1
local beyond = mem[0x00fffffc]
return *fixed, code, fault[0], exceptions[0]`, [0x1234, UNMAPPED, UNMAPPED, 2]],
	['main RAM ends at RAM_END for the bus; the heap above it and the area after the fitted RAM are not on it', `bss mine: word
*mine = 3
local heap, absent = mem[0x0c3f0000], mem[0x0c400000]
return *mine, exceptions[0], fault[1]`, [3, 2, 0x0c3f0000]],
	['a reserved register word keeps what is written to it', `local reserved<const>: *word = 0x08000204
*reserved = 0x12345678
return *reserved, exceptions[0]`, [0x12345678, 0]],
]);

check('device registers', [
	['an 8-bit read gives the low byte of the register; other narrow accesses are refused', `local mask<const>: *word = 0x08000008
*mask = 0x1234
local low = mem8[0x08000008]
local half = mem16le[0x08000008]
local half_code, half_access = fault[0], fault[2]
fault[3] = 1
mem8[0x08000008] = 1
return low, half_code, half_access, fault[0], fault[2], *mask, exceptions[0]`, [0x34, UNALIGNED_IO, READ | U16, UNALIGNED_IO, WRITE | U8, 0x1234, 2]],
	['a write to a read-only register is refused', `mem[0x0800001c] = 1
return fault[0], fault[1], fault[2], exceptions[0]`, [READ_ONLY, 0x0800001c, WRITE | WORD, 1]],
]);

check('DMA', [
	['a fault during a transfer is recorded without an exception; the transfer runs on and a word that cannot be read is 0', `local dma<const>: *word = 0x0800000c
data target: word[2] = { 5, 6 }
dma[0] = 0x04000000 dma[1] = target dma[2] = 2 dma[3] = 0 dma[5] = 1
while (dma[4] & 2) == 0 do end
local got<const>: *word = target
return fault[0], fault[1], exceptions[0], got[0], got[1], dma[2]`, [UNMAPPED, 0x04000000, 0, 0, 0, 0]],
]);

sameOnNativeMachine();
