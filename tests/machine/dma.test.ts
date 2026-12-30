import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorOutcome, outcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 5, DMA: memory transfers as a program sees them (docs/book1, "Direct memory
// access"). Transfers to and from a device are tested with that device. A case is a
// system program and the values it returns. Every case runs at O0 and O3 on the TypeScript and on the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(outcome(name, source), { values }));
});

// Registers of a channel, by word index: READ_ADDR, WRITE_ADDR, TRANSFER_COUNT, CONTROL, STATUS, TRIGGER.
const SETUP = `local flags<const>: *word = 0x08000000
local ack<const>: *word = 0x08000004
local mask<const>: *word = 0x08000008
local dma0<const>: *word = 0x0800000c
local dma1<const>: *word = 0x080103e4
local function copy(channel, from, to, count)
	local dma<const>: *word = channel
	dma[0] = from dma[1] = to dma[2] = count dma[3] = 0 dma[5] = 1
	while (dma[4] & 2) == 0 do end
end
`;

check('copying memory', [
	['a copy moves the words and leaves the registers after the last word', `${SETUP}data seed: word[4] = { 0x01234567, 0x09abcdef, 0x55aa33cc, 0x700dcafe }
bss received: word[5]
copy(dma0, seed, received, 4)
local got<const>: *word = received
return got[0], got[1], got[2], got[3], got[4], dma0[0] - seed, dma0[1] - received, dma0[2], dma0[4], dma0[5]`,
		[0x01234567, 0x09abcdef, 0x55aa33cc, 0x700dcafe, 0, 16, 16, 0, 2, 0]],
	['a copy from ROM, and one that is longer than a burst', `${SETUP}rodata fixed: word[3] = { 7, 8, 9 }
bss small: word[3]
bss source: word[1000]
bss target: word[1000]
local from<const>: *word = source
local to<const>: *word = target
for index = 0, 999 do from[index] = index * 3 end
copy(dma0, fixed, small, 3)
copy(dma0, source, target, 1000)
local got<const>: *word = small
local sum = 0 for index = 0, 999 do sum = sum + to[index] end
return got[0], got[2], sum, to[999]`, [7, 9, 1498500, 2997]],
	['words are read and written in ascending order: an overlapping copy upwards repeats the first word', `${SETUP}data line: word[5] = { 1, 2, 3, 4, 5 }
copy(dma0, line, line + 4, 4)
local got<const>: *word = line
return got[0], got[1], got[2], got[3], got[4]`, [1, 1, 1, 1, 1]],
	['a count of zero is done at once and moves nothing', `${SETUP}data one: word = 5
bss other: word
dma0[0] = one dma0[1] = other dma0[2] = 0 dma0[3] = 0 dma0[5] = 1
return dma0[4], *other, dma0[0] - one`, [2, 0, 0]],
	['the two channels are separate and can run together', `${SETUP}data a: word[2] = { 11, 12 }
data b: word[2] = { 21, 22 }
bss out_a: word[2]
bss out_b: word[2]
dma0[0] = a dma0[1] = out_a dma0[2] = 2 dma0[3] = 0
dma1[0] = b dma1[1] = out_b dma1[2] = 2 dma1[3] = 0
dma0[5] = 1 dma1[5] = 1
while (dma0[4] & 2) == 0 or (dma1[4] & 2) == 0 do end
local x<const>: *word = out_a
local y<const>: *word = out_b
return x[0], x[1], y[0], y[1], dma1[0] - b`, [11, 12, 21, 22, 8]],
]);

check('status, stop and interrupts', [
	['STOP clears DONE and leaves the registers; STOP wins over START', `${SETUP}data one: word = 5
bss other: word[2]
copy(dma0, one, other, 1)
local done = dma0[4]
dma0[5] = 2
local stopped, kept = dma0[4], dma0[1] - other
dma0[0] = one dma0[1] = other + 4 dma0[2] = 1
dma0[5] = 3
local target<const>: *word = other
return done, stopped, kept, dma0[4], target[1]`, [2, 0, 4, 0, 0]],
	['DONE requests the interrupt of the channel, also when it is masked, and a new START does not clear it', `${SETUP}data one: word = 5
bss other: word
*mask = 0
*ack = 0x101
copy(dma0, one, other, 1)
local after_first = *flags & 0x101
copy(dma1, one, other, 1)
local after_second = *flags & 0x101
dma0[0] = one dma0[1] = other dma0[2] = 0 dma0[5] = 2
local after_stop = *flags & 0x101
*ack = 1
return after_first, after_second, after_stop, *flags & 0x101`, [1, 0x101, 0x101, 0x100]],
	['an enabled channel interrupt enters irq when the transfer is done', `${SETUP}data one: word = 5
bss other: word
bss seen: word
function irq(pending)
	*seen = *seen | pending
	*ack = pending
end
*ack = 0x101
*mask = 1
dma0[0] = one dma0[1] = other dma0[2] = 1 dma0[3] = 0 dma0[5] = 1
while *seen == 0 do await interrupt end
return *seen, *other, dma0[4]`, [1, 5, 2]],
	['the unused bits of CONTROL are stored; writing STATUS is a bus error', `${SETUP}bss faults: word[2]
function exception() faults[0] = faults[0] + 1 faults[1] = cop0.cause cop0.epc = cop0.epc + 4 end
dma0[3] = 0x7ffffff8
local control = dma0[3]
dma0[4] = 1
return control, faults[0], faults[1]`, [0x7ffffff8, 1, 0x1c]],
	['a busy channel refuses START and new registers with a bus error that names the register; STOP gets through', `${SETUP}local bus<const>: *word = 0x08010208
bss faults: word[6]
bss count: word
function exception()
	if cop0.cause == 0x1c and bus[0] == 4 and bus[2] == 0x802 then faults[*count] = bus[1] - dma1 end
	*count = *count + 1
	bus[3] = 1
	cop0.epc = cop0.epc + 4
end
bss other: word
dma1[1] = other dma1[2] = 1 dma1[3] = 4 dma1[5] = 1 -- IMGDEC to memory: no word ever comes.
dma1[0] = 12
dma1[1] = 13
dma1[2] = 14
dma1[3] = 15
dma1[5] = 1
dma1[5] = 0
local running, kept = dma1[4], dma1[2] + dma1[3]
dma1[5] = 3
local stopped = dma1[4]
dma1[2] = 0
dma1[5] = 1
return *count, faults[0], faults[1], faults[2], faults[3], faults[4], running, kept, stopped, dma1[4]`,
		[5, 0, 4, 8, 12, 20, 1, 5, 0, 2]],
]);

test('a transfer that is started while the monitor comes in', async t => {
	await t.test('waits and runs when the program goes on', () =>
		assert.deepEqual(monitorOutcome('dma monitor request', `${SETUP}local control<const>: *word = 0x0801034c
local status<const>: *word = 0x08010350
local gp0<const>: *word = 0x0801023c
bss visits: word
bss target: word
bss source: word
function exception()
	*control = 2
	while (*status & 2) == 0 do end
	*visits = *visits + 1
	*control = 4
end
local lost, number = 0, 0
while *visits < 3 do
	-- The monitor waits until the GPU has drawn; the program runs on until then.
	for fill = 1, 4 do gp0[0] = 0x02000000 gp0[0] = 0 gp0[0] = 0x01ff03f0 end
	while (gp0[1] & 0x04000000) == 0 do
		number = number + 1
		*source = number
		copy(dma0, source, target, 1)
		if *target ~= number then lost = lost + 1 end
	end
end
return lost, *visits`, [0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1]), { values: [0, 3] }));
});

sameOnNativeMachine();
