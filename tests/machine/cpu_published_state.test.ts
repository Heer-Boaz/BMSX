import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPublishedCpuState, publishedCpuState } from '../helpers/cpu_execution';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { IoWriteStorage } from '../../machine/ts/machine/memory/memory';
import { valueInteger } from '../../machine/ts/machine/cpu/value';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { IO_BASE } from '../../machine/ts/spec/bmsx/memory_map';

function fixture() {
	const text = new Uint8Array(INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.HALT, 0, 0, 0);
	return createTestSystemCpu(linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1 }] })).cpu;
}

test('published CPU observations read actual relocated global banks without requiring their private bases', () => {
	const first = fixture(), second = fixture();
	// An unrelated unrooted allocation changes placement, not these globals.
	first.createTable(257, 17);
	for (const cpu of [first, second]) for (let index = 0; index < 17; ++index)
		cpu.setGlobalByKey(cpu.stringPool.intern(`published-${index}`), valueInteger(index * 3));
	const a = first.captureRuntimeState(), b = second.captureRuntimeState();
	assert.notEqual(a.globals.base, b.globals.base, 'the real allocation histories produce different bank backing');
	assertPublishedCpuState(a, b);
	for (const cpu of [first, second]) for (let index = 0; index < 17; ++index)
		assert.equal(cpu.getGlobalByKey(cpu.stringPool.find(`published-${index}`)!), valueInteger(index * 3));
	const retained = structuredClone(a);
	publishedCpuState(a);
	assert.deepEqual(a, retained, 'observing controls does not rewrite a retained checkpoint');
	assert.deepEqual(first.captureRuntimeState(), retained, 'observing controls does not rewrite the processor');
});

test('published CPU observations distinguish a ready pending MMIO effect and requested yield from equal live registers', () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.STORE_MEM, 0, 1, MemoryAccessKind.Word);
	writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 2 }] });
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const endpoints = machines.map(() => ({ ready: false, writes: [] as { address: number; value: number }[] }));
	for (const [index, { cpu, memory }] of machines.entries()) {
		const port = IO_BASE + 0x5000 + index * 4, endpoint = endpoints[index];
		memory.mapIoWrite(port, endpoint, (state, address, value) => { state.writes.push({ address, value }); }, IoWriteStorage.Device);
		memory.mapIoWriteReady(port, (state: typeof endpoint) => state.ready);
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setInteger(0, 73); frame.registers.setInteger(1, port); frame.top = 2;
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Halted);
		assert.equal(cpu.isMemoryWriteBlocked(), true);
		assert.deepEqual(endpoint.writes, [], 'an unready endpoint has not accepted its store');
		frame.registers.setInteger(1, 0); // The decoded operation owns the retained target.
		endpoint.ready = true; cpu.resumeMemoryWrite(port);
		assert.equal(cpu.isMemoryWriteBlocked(), false);
	}
	const first = machines[0].cpu, second = machines[1].cpu;
	for (let reg = 0; reg < 2; ++reg) assert.equal(first.readFrameRegister(0, reg), second.readFrameRegister(0, reg));
	assert.equal(first.readFramePc(0), second.readFramePc(0));
	assert.notDeepEqual(publishedCpuState(first.captureRuntimeState()), publishedCpuState(second.captureRuntimeState()),
		'equal live registers and released readiness retain different observable bus targets');
	const ready = first.captureRuntimeState();
	first.requestYield();
	assert.notDeepEqual(publishedCpuState(first.captureRuntimeState()), publishedCpuState(ready),
		'the requested yield changes the next observable transition');
	assert.equal(first.runUntilDepth(0, 8), RunResult.Yielded);
	assert.deepEqual(endpoints[0].writes, [], 'yield precedes the retained bus side effect');
	for (const [index, { cpu }] of machines.entries()) {
		assert.equal(cpu.runUntilDepth(0, 8), RunResult.Halted);
		assert.deepEqual(endpoints[index].writes, [{ address: IO_BASE + 0x5000 + index * 4, value: 73 }],
			'the resumed instruction commits its own originally decoded target exactly once');
		assert.equal(cpu.instructionBudgetRemaining, 8 - BASE_CYCLES[OpCode.HALT], 'resumption does not charge the store base twice');
	}
	assertPublishedCpuState(first.captureRuntimeState(), second.captureRuntimeState(),
		'completed CPU observations do not expose inactive retained-write metadata');
});
