import test from 'node:test';
import assert from 'node:assert/strict';
import { cardOutcome, sameOnNativeMachine, type Card } from '../helpers/machine_program';

// Contract 5, cartridge slot: what a program sees of the card in the slot, its ROM, its
// RAM and its mailbox, and what a system RESET keeps. A case is a system program run
// with a given card, and the values it returns. Every case runs at O0 and O3 on the
// TypeScript and on the C++ machine, and must agree.

const SETUP = `local cart_status<const>: *word = 0x08010420
local rom_bytes<const>: *word = 0x08010444
local ram_bytes<const>: *word = 0x08010448
local irq_flags<const>: *word = 0x08000000
local irq_ack<const>: *word = 0x08000004
local rom<const>: *word = 0x10000000
local ram<const>: *word = 0x30000000
local mailbox<const>: *word = 0x30f00000
-- A bus fault is counted and the access skipped; a read that faults gives 0.
bss faults: word[2]
function exception()
	faults[0] = faults[0] + 1 faults[1] = cop0.cause
	cop0.epc = cop0.epc + 4
end
`;

/** A ROM of the given bytes: byte n is n unless given. */
const romOf = (length: number) => Uint8Array.from({ length }, (_, index) => index);

type Case = readonly [name: string, cart: Uint8Array | null, card: Card | undefined, source: string, values: readonly number[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, cart, card, source, values] of cases) await t.test(name, () =>
		assert.deepEqual(cardOutcome(name, SETUP + source, cart, card), { values: values.map(value => value | 0) }));
});

check('the slot', [
	['an empty slot: no card, and every aperture faults', null, undefined, `local status, rom_count, ram_count = *cart_status, *rom_bytes, *ram_bytes
local a = rom[0]
local b = ram[0]
local c = mailbox[0]
return status, rom_count, ram_count, faults[0], faults[1]`, [0, 0, 0, 3, 0x1c]],
	['a ROM card: its bytes at 10000000H, and nothing past them', romOf(10), undefined, `local bytes<const>: *u8 = 0x10000000
local halves<const>: *u16 = 0x10000000
local status, rom_count, ram_count = *cart_status, *rom_bytes, *ram_bytes
local word, last, half = rom[0], bytes[9], halves[4]
local before = faults[0]
local crossing = rom[2]
local after_end = bytes[10]
return status, rom_count, ram_count, word, last, half, before, faults[0]`, [1, 10, 0, 0x03020100, 9, 0x0908, 0, 2]],
	['a write into the ROM is ignored; one past it faults', romOf(8), undefined, `rom[0] = 0x55555555
local kept, before = rom[0], faults[0]
rom[2] = 1
return kept, before, faults[0]`, [0x03020100, 0, 1]],
	['RAM on a card without ROM: zero at power-on, read and written by word, half and byte', null, { ramByteCount: 64 }, `local bytes<const>: *u8 = 0x30000000
local halves<const>: *u16 = 0x30000000
local status, rom_count, ram_count = *cart_status, *rom_bytes, *ram_bytes
local fresh = ram[15]
ram[0] = 0x11223344
bytes[4] = 0xaa
halves[3] = 0xbbcc
local a, b, c = ram[0], ram[1], bytes[1]
local before = faults[0]
local past = ram[16]
local no_rom = rom[0]
return status, rom_count, ram_count, fresh, a, b, c, before, faults[0]`, [1, 0, 64, 0, 0x11223344, 0xbbcc00aa, 0x33, 0, 2]],
]);

check('the mailbox', [
	['DATA and CONTROL keep what is written; the trigger bit is not kept', null, { mailbox: true }, `mailbox[0] = 0xcafe1234
mailbox[1] = 0x7
local bytes<const>: *u8 = 0x30f00000
return mailbox[0], mailbox[1], bytes[1], faults[0]`, [0xcafe1234, 6, 0x12, 0]],
	['the trigger raises IRQ_CARTRIDGE once until the mailbox acknowledges it', null, { mailbox: true }, `*irq_ack = 0x200
mailbox[1] = 1
local first, pending = *irq_flags & 0x200, mailbox[2]
*irq_ack = 0x200
mailbox[1] = 1
local repeated = *irq_flags & 0x200
mailbox[3] = 1
local acknowledged = mailbox[2]
mailbox[1] = 1
return first, pending, repeated, acknowledged, *irq_flags & 0x200, mailbox[2]`, [0x200, 1, 0, 0, 0x200, 1]],
	['a card without a mailbox faults on its registers', null, { ramByteCount: 16 }, `local a = mailbox[0]
mailbox[1] = 1
return faults[0], *irq_flags & 0x200`, [2, 0]],
]);

check('DMA and reset', [
	['DMA copies card ROM into card RAM', romOf(16), { ramByteCount: 16 }, `local dma<const>: *word = 0x0800000c
dma[0] = rom dma[1] = ram dma[2] = 4 dma[3] = 0 dma[5] = 1
while (dma[4] & 2) == 0 do end
return ram[0], ram[3]`, [0x03020100, 0x0f0e0d0c]],
	['DMA into the mailbox waits for the card to request a word', null, { mailbox: true }, `local dma<const>: *word = 0x0800000c
bss word_out: word
*word_out = 0x11
dma[0] = word_out dma[1] = mailbox dma[2] = 1 dma[3] = 0 dma[5] = 1
for i = 1, 2000 do end
local waiting, data = dma[4], mailbox[0]
mailbox[1] = 4
while (dma[4] & 2) == 0 do end
return waiting, data, mailbox[0]`, [1, 0, 0x11]],
	['DMA out of the mailbox waits for the card to offer a word', null, { mailbox: true }, `local dma<const>: *word = 0x0800000c
bss word_in: word
mailbox[0] = 0x5a
dma[0] = mailbox dma[1] = word_in dma[2] = 1 dma[3] = 0 dma[5] = 1
for i = 1, 2000 do end
local waiting, before = dma[4], *word_in
mailbox[1] = 2
while (dma[4] & 2) == 0 do end
return waiting, before, *word_in`, [1, 0, 0x5a]],
	['after a system RESET, bss is zero and data has its initial value again', null, { ramByteCount: 16 }, `local control<const>: *word = 0x0801034c
data prefix: word = 305419896
bss scratch: word[33]
bss bytes: u8[3]
if ram[0] == 0 then
	ram[0] = 1
	*prefix = 7
	for i = 0, 32 do scratch[i] = -1 end
	bytes[0] = 255 bytes[2] = 255
	*control = 1
end
local any = 0
for i = 0, 32 do any = any | scratch[i] end
return *prefix, any, bytes[0] | bytes[1] | bytes[2]`, [305419896, 0, 0]],
	['a system RESET starts the program again; card RAM keeps its words and the mailbox is cleared', null, { ramByteCount: 16, mailbox: true }, `local control<const>: *word = 0x0801034c
bss main_word: word
if ram[0] == 0 then
	ram[0] = 1
	*main_word = 5
	mailbox[0] = 0x77
	mailbox[1] = 1
	*control = 1
end
return ram[0], *main_word, mailbox[0], mailbox[2]`, [1, 0, 0, 0]],
]);

sameOnNativeMachine();
