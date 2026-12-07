import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPublishedCpuState, runFixedOffer, compiledEntryAt, compiledEntryInImage, preparedCodes } from '../helpers/cpu_execution';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueBool, valueInteger, valueFloat } from '../../machine/ts/machine/cpu/value';
import { CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { COP0_BAD_ADDRESS, COP0_CAUSE, COP0_EPC, COP0_EXEC, COP0_LUA_FAULT_REASON, COP0_STATUS,
	CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE, CPU_CAUSE_IRQ, CPU_STATUS_USER_MODE_CURRENT } from '../../machine/ts/spec/blua32/cop0';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { IO_IRQ_MASK, IRQ_VBLANK } from '../../machine/ts/spec/bmsx/io';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ, writeASD } from '../helpers/blua32';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
function assertParity(js: CPU, ref: CPU): void {
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState(), 'published roots, continuations and CP0/NMI words');
	assert.equal(js.readCurrentInstructionPc(), ref.readCurrentInstructionPc());
	assert.equal(js.lastPc, ref.lastPc);
}

test('compiled CP0 loads retain raw words as Integers and consume the live registerfile', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 8, 1);
	const fields = [COP0_STATUS, COP0_CAUSE, COP0_EPC, COP0_BAD_ADDRESS, COP0_LUA_FAULT_REASON, COP0_EXEC];
	for (let i = 0; i < fields.length; ++i) writeAD(text, i + 1, Bc.MFC0, i, fields[i]);
	writeABC(text, 7, Bc.ADDVV, 9, 1, 8);
	writeAJ(text, 8, Bc.JMP, 0, -9);
	writeAD(text, 32, Bc.MTC0, 0, COP0_STATUS); writeAJ(text, 33, Bc.JMP, 0, -1);
	writeAD(text, 48, Bc.HALT, 0, 0); writeAJ(text, 49, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 9, maxStack: 10 }, { firstWord: 32, wordCount: 2 },
		{ firstWord: 48, wordCount: 2 }], exceptionFunctionIndex: 2 });
	for (const word of [0, 0x80000000, 0xffffffff, 0xa5a55a5a]) {
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		for (const cpu of [js, ref]) {
			const state = cpu.captureRuntimeState(); state.statusWord = (word & ~CPU_STATUS_USER_MODE_CURRENT) >>> 0;
			state.causeWord = word; state.epcWord = (word ^ 0x13579bdf) >>> 0; state.badAddressWord = ~word >>> 0; state.luaFaultReasonWord = word;
			cpu.restoreRuntimeState(state); cpu.runUntilDepth(0, 900);
		}
		assertParity(js, ref);
		assert.ok(compiledEntryAt(js.rootThread.frameAtDepth(0), image.image.functions[0].codeAddress));
		const expected = [(word & ~CPU_STATUS_USER_MODE_CURRENT) >>> 0, word, (word ^ 0x13579bdf) >>> 0, ~word >>> 0, word, 0];
		for (let i = 0; i < expected.length; ++i) assert.equal(js.readFrameRegister(0, i), valueInteger(expected[i]));
		assert.equal(js.readFrameRegister(0, 9), valueInteger(word + 1), 'Integer addition wraps the word');
		for (const cpu of [js, ref]) { cpu.writeEpcWord((word + 1) >>> 0); cpu.runUntilDepth(0, 18); }
		assertParity(js, ref); assert.equal(js.readFrameRegister(0, 2), valueInteger(word + 1));
		for (const cpu of [js, ref]) {
			const frame = cpu.rootThread.frameAtDepth(0); frame.registers.setInteger(0, CPU_STATUS_USER_MODE_CURRENT);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[1], image.image.functions[1].codeAddress); cpu.runUntilDepth(0, 1);
			frame.registers.setInteger(0, 73); frame.registers.setInteger(8, 73); frame.top = 0;
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress); cpu.runUntilDepth(0, 18);
		}
		assertParity(js, ref); assert.equal(js.readFrameRegister(0, 0), valueInteger(73)); assert.equal(js.readFrameRegister(0, 8), valueInteger(1));
		assert.equal(js.rootThread.frameAtDepth(0).top, 9); assert.equal(js.readEpcWord(), image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
	}
});

test('compiled CP0 writes convert words without changing their sources or ignored fields', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeABC(text, 0, Bc.ADDVV, 4, 0, 1);
	writeAD(text, 1, Bc.MTC0, 4, COP0_EPC);
	writeAD(text, 2, Bc.MFC0, 5, COP0_EPC);
	writeAD(text, 3, Bc.MOV, 6, 4);
	writeAD(text, 4, Bc.MTC0, 12, COP0_CAUSE);
	writeAJ(text, 5, Bc.JMP, 0, -6);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 6, maxStack: 13 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) { const r = cpu.rootThread.frameAtDepth(0).registers; r.setInteger(0, 0); r.setInteger(1, 0); r.setInteger(12, -1); cpu.runUntilDepth(0, 600); }
	assert.ok(compiledEntryAt(js.rootThread.frameAtDepth(0), image.image.functions[0].codeAddress));
	for (const [source, result, word] of [
		[valueInteger(-1), valueInteger(-1), 0xffffffff], [valueFloat(-0), valueFloat(0), 0],
		[valueFloat(-1.5), valueFloat(-1.5), 0xffffffff], [valueFloat(2 ** 32), valueFloat(2 ** 32), 0],
		[valueFloat(2 ** 32 + 512), valueFloat(2 ** 32 + 512), 512],
	] as const) {
		for (const cpu of [js, ref]) {
			const frame = cpu.rootThread.frameAtDepth(0);
			frame.registers.set(0, source); frame.pc = image.image.functions[0].codeAddress;
		}
		runFixedOffer(js, ref, BASE_CYCLES[OpCode.ADD] + 2 * BASE_CYCLES[OpCode.MTC0] + BASE_CYCLES[OpCode.MFC0] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]);
		assertParity(js, ref);
		assert.equal(js.readEpcWord(), word); assert.equal(js.readCauseWord(), 0);
		assert.equal(js.readFrameRegister(0, 0), source);
		assert.equal(js.readFrameRegister(0, 5), valueInteger(word)); assert.equal(js.readFrameRegister(0, 6), result);
		assert.equal(js.rootThread.frameAtDepth(0).top, 7, 'ignored writes do not make their source a destination');
	}
});

test('a compiled Status write returns for pending IRQ arbitration before its successor', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeABC(text, 0, Bc.ADDVV, 3, 0, 1);
	writeAD(text, 1, Bc.MTC0, 3, COP0_STATUS);
	writeASD(text, 2, Bc.KSMI, 6, 9);
	writeAJ(text, 3, Bc.JMP, 0, -4);
	writeAD(text, 16, Bc.HALT, 0, 0); writeAJ(text, 17, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 7 }, { firstWord: 16, wordCount: 2 }], irqFunctionIndex: 1 });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	for (const { cpu, memory, irqController } of [js, ref]) {
		const frame = cpu.rootThread.frameAtDepth(0); frame.registers.setInteger(0, 0); frame.registers.setInteger(1, 0);
		cpu.runUntilDepth(0, 400); frame.top = 0; frame.registers.setInteger(0, 1); frame.registers.setInteger(6, 73);
		memory.writeMappedU32LE(IO_IRQ_MASK, IRQ_VBLANK); irqController.raise(IRQ_VBLANK);
		assert.equal(cpu.runUntilDepth(0, 32), RunResult.Halted); assert.equal(cpu.isExceptionFrame(1), true);
	}
	assertParity(js.cpu, ref.cpu);
	assert.equal(js.cpu.readFramePc(0), image.image.functions[0].codeAddress + 2 * INSTRUCTION_BYTES);
	assert.equal(js.cpu.readFrameRegister(0, 6), valueInteger(73));
	assert.equal(js.cpu.readCauseWord(), CPU_CAUSE_IRQ); assert.equal(js.cpu.readEpcWord(), js.cpu.readFramePc(0));
});

function faultLoopSource(op: Bc.MFC0 | Bc.MTC0) {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.MTC0, 0, COP0_STATUS);
	writeAD(text, 1, Bc.KSMI, 3, 1);
	writeAD(text, 2, op, 12, 44);
	writeAJ(text, 3, Bc.JMP, 0, -3);
	writeAD(text, 16, Bc.GETGL, 0, 0);
	writeAD(text, 17, Bc.MTC0, 0, COP0_STATUS);
	writeAD(text, 18, Bc.RFE, 0, 0);
	return { text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 16 },
		{ firstWord: 16, wordCount: 3, maxStack: 1 }], exceptionFunctionIndex: 1, globalNames: ['returnStatus'] };
}

test('a later unknown selector keeps its own sparse fault edge after the privilege guard', () => {
	const source = faultLoopSource(Bc.MFC0);
	writeAD(source.text, 2, Bc.MFC0, 6, COP0_EPC); writeAD(source.text, 3, Bc.MFC0, 12, 44);
	writeAJ(source.text, 4, Bc.JMP, 0, -3); source.functions[0].wordCount = 5;
	const image = linkRawTestSystemBlua32(source), js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		const r = cpu.rootThread.frameAtDepth(0).registers; r.setInteger(0, CPU_STATUS_USER_MODE_CURRENT); r.setTable(12, cpu.createTable());
		cpu.setGlobalByKey(cpu.stringPool.find('returnStatus')!, valueInteger(8)); cpu.runUntilDepth(0, 900);
		cpu.setGlobalByKey(cpu.stringPool.find('returnStatus')!, valueInteger(0)); assert.equal(cpu.runUntilDepth(0, 20), RunResult.Halted);
	}
	assertParity(js, ref); assert.equal(js.readCurrentInstructionPc(), image.image.functions[0].codeAddress + 3 * INSTRUCTION_BYTES);
	assert.equal(js.readFrameRegister(0, 6), valueInteger(image.image.functions[0].codeAddress + 2 * INSTRUCTION_BYTES));
	assert.equal(js.rootThread.frameAtDepth(0).top, 7);
});

for (const op of [Bc.MFC0, Bc.MTC0] as const) {
	test(`compiled opcode ${op} checks privilege before selector and preserves the faulted destination`, () => {
		const image = linkRawTestSystemBlua32(faultLoopSource(op));
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		const registers = js.rootThread.frameAtDepth(0).registers;
		for (const cpu of [js, ref]) {
			const r = cpu.rootThread.frameAtDepth(0).registers; r.setInteger(0, CPU_STATUS_USER_MODE_CURRENT); r.setTable(12, cpu.createTable());
			cpu.setGlobalByKey(cpu.stringPool.find('returnStatus')!, valueInteger(0xa5a5a508));
		}
		const original = registers.get(12);
		for (const cpu of [js, ref]) {
			assert.equal(cpu.runUntilDepth(0, 900), RunResult.Yielded);
			assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress + 2 * INSTRUCTION_BYTES);
			assert.equal(cpu.readFrameRegister(0, 12), original);
			assert.equal(cpu.rootThread.frameAtDepth(0).top, 4);
		}
		const blocks = preparedCodes(js.rootThread.frameAtDepth(0).executionImage).flatMap(page => page.compiledBlocks?.entries.filter(block => block !== null) ?? []);
		assert.ok(blocks.some(block => block.region.exits.some(exit => exit.exit === CompiledBlockExit.ControlFault && exit.currentPc === js.readEpcWord())));
		assert.ok(blocks.some(block => block.terminal.exit === CompiledBlockExit.ExceptionReturn));
		for (const cpu of [js, ref]) {
			if (op === Bc.MTC0) cpu.rootThread.frameAtDepth(0).registers.setInteger(12, -1);
			cpu.setGlobalByKey(cpu.stringPool.find('returnStatus')!, valueInteger(0));
			assert.equal(cpu.runUntilDepth(0, 20), RunResult.Halted);
		}
		assertParity(js, ref);
		assert.equal(js.captureRuntimeState().hardHalted, true); assert.equal(js.readCauseWord(), CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		assert.equal(js.readFrameRegister(0, 12), op === Bc.MTC0 ? valueInteger(-1) : original); assert.equal(js.rootThread.frameAtDepth(0).top, 4);
	});
}

test('compiled EXEC replaces frames after returning and rejects a non-static target', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	for (const word of [0, 16]) {
		writeAD(text, word, Bc.GETGL, 0, word === 0 ? 0 : 1);
		writeAD(text, word + 1, Bc.MTC0, 0, COP0_EXEC);
		writeAJ(text, word + 2, Bc.JMP, 0, -1);
	}
	writeAD(text, 32, Bc.HALT, 0, 0); writeAJ(text, 33, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3 }, { firstWord: 16, wordCount: 3 },
		{ firstWord: 32, wordCount: 2, staticClosure: false }], globalNames: ['next', 'start'] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		cpu.setGlobalByKey(cpu.stringPool.find('next')!, valueInteger(image.symbols.functionAddresses[1]));
		cpu.setGlobalByKey(cpu.stringPool.find('start')!, valueInteger(image.symbols.functionAddresses[0])); cpu.runUntilDepth(0, 800);
	}
	assertParity(js, ref);
	const entry = image.image.functions[0].codeAddress;
	assert.ok(compiledEntryInImage(js.rootThread.frameAtDepth(0).executionImage, entry), 'EXEC enters a warmed function');
	for (const cpu of [js, ref]) {
		for (const key of ['next', 'start']) cpu.setGlobalByKey(cpu.stringPool.find(key)!, valueInteger(image.symbols.functionAddresses[2]));
		assert.equal(cpu.runUntilDepth(0, 4), RunResult.Halted);
	}
	assertParity(js, ref);
	assert.equal(js.captureRuntimeState().hardHalted, true, 'a non-static EXEC target is rejected rather than entering its HALT body');
});

test('compiled NMI return samples active EPC then restores retained words without restoring Status wholesale', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 0, 1); writeABC(text, 1, Bc.ADDVV, 1, 1, 0); writeAJ(text, 2, Bc.JMP, 0, -3);
	writeAD(text, 16, Bc.MFC0, 0, COP0_CAUSE); writeAD(text, 17, Bc.RFE, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 2 }, { firstWord: 16, wordCount: 2 }], exceptionFunctionIndex: 1 });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		const state = cpu.captureRuntimeState(); state.statusWord = 0xa5a5a511; state.causeWord = 0xdeadbeef; state.epcWord = 0x12345679;
		state.badAddressWord = 0x87654321; state.luaFaultReasonWord = 0x80000000; state.exceptionDomainWord = 7;
		cpu.restoreRuntimeState(state); cpu.rootThread.frameAtDepth(0).registers.setInteger(1, 0); cpu.runUntilDepth(0, 300);
	}
	for (let iteration = 0; iteration < 12; ++iteration) {
		for (const cpu of [js, ref]) {
			const before = cpu.captureRuntimeState(); cpu.requestNonMaskableInterrupt(); assert.equal(cpu.enterPendingInterrupt(), true);
			cpu.writeEpcWord(image.image.functions[0].codeAddress + INSTRUCTION_BYTES); assert.equal(cpu.runUntilDepth(1, 100), RunResult.Halted);
			const after = cpu.captureRuntimeState(), entered = ((before.statusWord & ~0x3f) | ((before.statusWord << 2) & 0x3f)) >>> 0;
			assert.equal(after.statusWord, ((entered & ~0xf) | ((entered >>> 2) & 0xf)) >>> 0);
			for (const key of ['causeWord', 'epcWord', 'badAddressWord', 'luaFaultReasonWord', 'exceptionDomainWord'] as const) assert.equal(after[key], before[key]);
			assert.equal(cpu.readFramePc(0), image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
		}
		assertParity(js, ref);
	}
	assert.ok(compiledEntryInImage(js.rootThread.frameAtDepth(0).executionImage, image.image.functions[1].codeAddress));
});

test('a public FORLOOP reached without preparation places the tag of its datapath', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAJ(text, 0, Bc.JMPIF, 3, 1);
	writeAJ(text, 1, Bc.JMP, 0, -2);
	writeAJ(text, 2, Bc.FORLOOP, 0, 1);
	writeAD(text, 3, Bc.HALT, 0, 0);
	writeAD(text, 4, Bc.HALT, 0, 0);
	writeAJ(text, 5, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 6, maxStack: 4 }] });
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.frameAtDepth(0);
		cpu.runUntilDepth(0, 128 * (BASE_CYCLES[OpCode.JMPIF] + BASE_CYCLES[OpCode.JMP]));
		if (backend === CpuExecutionBackend.JavaScript) {
			assert.ok(compiledEntryAt(frame, frame.pc + 2 * INSTRUCTION_BYTES));
		}
		frame.registers.set(0, valueBool(true));
		frame.registers.setFloat(1, 1); frame.registers.setFloat(2, 1); frame.registers.setInteger(3, 1);
		cpu.runUntilDepth(0, BASE_CYCLES[OpCode.JMPIF] + BASE_CYCLES[OpCode.FORLOOP]);
		assert.equal(frame.pc, image.image.functions[0].codeAddress + 4 * INSTRUCTION_BYTES);
		assert.equal(frame.registers.get(0), valueFloat(1));
	}
});
