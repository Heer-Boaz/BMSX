import assert from 'node:assert/strict';
import test from 'node:test';
import { readSoftwareStack } from '../../ide/runtime/stack_trace';
import { createBlua32SourceImage } from '../../ide/runtime/sources';
import { valuePayload } from '../../machine/ts/machine/cpu/value';
import { StockThreadField } from '../../toolchain/ts/firmware/stock_thread';
import { WordCallRegister } from '../../toolchain/ts/lua/compiler/call_abi';
import { createCartlibProgramHarness, readCartlibCaseResults } from '../helpers/cartlib_cpu';
import { runGuestToHalt } from '../helpers/cpu_execution';

test('the debugger unwinds a production coroutine header without register tags', () => {
	const { cpu, images } = createCartlibProgramHarness(`
local worker = coroutine.create(function()
	coroutine.yield(17)
	return 18
end)
assert(coroutine.resume(worker))
test_case_results = table.pack(worker)
halt_until_irq
`);
	runGuestToHalt(cpu, 10_000_000);
	const [worker] = readCartlibCaseResults(cpu);
	const address = valuePayload(worker);
	const { memory } = cpu;
	const backing = memory.readRamRecordWord(address + StockThreadField.Backing);
	const capacity = memory.readRamRecordWord(address + StockThreadField.Capacity);
	const basis = memory.readRamRecordWord(address + StockThreadField.Basis);
	const pc = memory.readRamRecordWord(address + StockThreadField.Pc);
	const media = {
		system: createBlua32SourceImage(images.systemImage, images.systemSymbols, new Map(), 'system'),
		cartridgeSlots: [createBlua32SourceImage(images.cartImage, images.cartSymbols, new Map(), 'cart'), null] as const,
	};
	const frames = readSoftwareStack(memory, media, 0, pc, backing, capacity, basis);
	assert.ok(frames.length >= 2, 'both sides of the System-to-cart unwind are visible');
	assert.equal(frames.at(-2)?.executionDomainId, 0);
	for (const slot of [WordCallRegister.Link, WordCallRegister.FrameDelta])
		memory.writeRamRecordByte(backing + 4 * capacity + basis + slot, 0);
	assert.deepEqual(readSoftwareStack(memory, media, 0, pc, backing, capacity, basis), frames);
});
