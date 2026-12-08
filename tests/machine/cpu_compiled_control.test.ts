import { frameOnStack } from '../helpers/frame_view';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPublishedCpuState, runFixedOffer, compiledEntryAt, compiledEntryInImage, preparedCodes, runToFrameCount } from '../helpers/cpu_execution';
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
	for (const cpu of [js, ref]) { const r = cpu.rootThread.currentFrame!.registers; r.setInteger(0, 0); r.setInteger(1, 0); r.setInteger(12, -1); cpu.run(600); }
	assert.ok(compiledEntryAt(js.rootThread.currentFrame!, image.image.functions[0].codeAddress));
	for (const [source, result, word] of [
		[valueInteger(-1), valueInteger(-1), 0xffffffff], [valueFloat(-0), valueFloat(0), 0],
		[valueFloat(-1.5), valueFloat(-1.5), 0xffffffff], [valueFloat(2 ** 32), valueFloat(2 ** 32), 0],
		[valueFloat(2 ** 32 + 512), valueFloat(2 ** 32 + 512), 512],
	] as const) {
		for (const cpu of [js, ref]) {
			const frame = cpu.rootThread.currentFrame!;
			frame.registers.set(0, source); frame.pc = image.image.functions[0].codeAddress;
		}
		runFixedOffer(js, ref, BASE_CYCLES[OpCode.ADD] + 2 * BASE_CYCLES[OpCode.MTC0] + BASE_CYCLES[OpCode.MFC0] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]);
		assertParity(js, ref);
		assert.equal(js.readEpcWord(), word); assert.equal(js.readCauseWord(), 0);
		assert.equal(js.readFrameRegister(0, 0), source);
		assert.equal(js.readFrameRegister(0, 5), valueInteger(word)); assert.equal(js.readFrameRegister(0, 6), result);
	}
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
		const r = cpu.rootThread.currentFrame!.registers; r.setInteger(0, CPU_STATUS_USER_MODE_CURRENT); r.setTable(12, cpu.createTable());
		cpu.setGlobalByKey(cpu.stringPool.find('returnStatus')!, valueInteger(8)); cpu.run(900);
		cpu.setGlobalByKey(cpu.stringPool.find('returnStatus')!, valueInteger(0)); assert.equal(cpu.run(20), RunResult.Halted);
	}
	assertParity(js, ref); assert.equal(js.readCurrentInstructionPc(), image.image.functions[0].codeAddress + 3 * INSTRUCTION_BYTES);
	assert.equal(js.readFrameRegister(0, 6), valueInteger(image.image.functions[0].codeAddress + 2 * INSTRUCTION_BYTES));
});

for (const op of [Bc.MFC0, Bc.MTC0] as const) {
	test(`compiled opcode ${op} checks privilege before selector and preserves the faulted destination`, () => {
		const image = linkRawTestSystemBlua32(faultLoopSource(op));
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		const registers = js.rootThread.currentFrame!.registers;
		for (const cpu of [js, ref]) {
			const r = cpu.rootThread.currentFrame!.registers; r.setInteger(0, CPU_STATUS_USER_MODE_CURRENT); r.setTable(12, cpu.createTable());
			cpu.setGlobalByKey(cpu.stringPool.find('returnStatus')!, valueInteger(0xa5a5a508));
		}
		const original = registers.get(12);
		for (const cpu of [js, ref]) {
			assert.equal(cpu.run(900), RunResult.Yielded);
			assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress + 2 * INSTRUCTION_BYTES);
			assert.equal(cpu.readFrameRegister(0, 12), original);
		}
		const blocks = preparedCodes(js.rootThread.currentFrame!.executionImage).flatMap(page => page.compiledBlocks?.entries.filter(block => block !== null) ?? []);
		assert.ok(blocks.some(block => block.region.exits.some(exit => exit.exit === CompiledBlockExit.ControlFault && exit.currentPc === js.readEpcWord())));
		assert.ok(blocks.some(block => block.terminal.exit === CompiledBlockExit.ExceptionReturn));
		for (const cpu of [js, ref]) {
			if (op === Bc.MTC0) frameOnStack(cpu, cpu.rootThread, 0).registers.setInteger(12, -1);
			cpu.setGlobalByKey(cpu.stringPool.find('returnStatus')!, valueInteger(0));
			assert.equal(cpu.run(20), RunResult.Halted);
		}
		assertParity(js, ref);
		assert.equal(js.captureRuntimeState().hardHalted, true); assert.equal(js.readCauseWord(), CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		assert.equal(js.readFrameRegister(0, 12), op === Bc.MTC0 ? valueInteger(-1) : original);
	});
}

test('compiled NMI return samples active EPC then restores retained words without restoring Status wholesale', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 0, 1); writeABC(text, 1, Bc.ADDVV, 1, 1, 0); writeAJ(text, 2, Bc.JMP, 0, -3);
	writeAD(text, 16, Bc.MFC0, 0, COP0_CAUSE); writeAD(text, 17, Bc.RFE, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 2 }, { firstWord: 16, wordCount: 2 }], exceptionFunctionIndex: 1 });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		const state = cpu.captureRuntimeState(); state.statusWord = 0xa5a5a511; state.causeWord = 0xdeadbeef; state.epcWord = 0x12345679;
		state.badAddressWord = 0x87654321; state.luaFaultReasonWord = 0x80000000; state.exceptionDomainWord = 7;
		cpu.restoreRuntimeState(state); cpu.rootThread.currentFrame!.registers.setInteger(1, 0); cpu.run(300);
	}
	for (let iteration = 0; iteration < 12; ++iteration) {
		for (const cpu of [js, ref]) {
			const before = cpu.captureRuntimeState(); cpu.requestNonMaskableInterrupt(); assert.equal(cpu.enterPendingInterrupt(), true);
			cpu.writeEpcWord(image.image.functions[0].codeAddress + INSTRUCTION_BYTES); assert.ok(runToFrameCount(cpu, 1, 100));
			const after = cpu.captureRuntimeState(), entered = ((before.statusWord & ~0x3f) | ((before.statusWord << 2) & 0x3f)) >>> 0;
			assert.equal(after.statusWord, ((entered & ~0xf) | ((entered >>> 2) & 0xf)) >>> 0);
			for (const key of ['causeWord', 'epcWord', 'badAddressWord', 'luaFaultReasonWord', 'exceptionDomainWord'] as const) assert.equal(after[key], before[key]);
			assert.equal(cpu.readFramePc(0), image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
		}
		assertParity(js, ref);
	}
	assert.ok(compiledEntryInImage(js.rootThread.currentFrame!.executionImage, image.image.functions[1].codeAddress));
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
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!;
		cpu.run(128 * (BASE_CYCLES[OpCode.JMPIF] + BASE_CYCLES[OpCode.JMP]));
		if (backend === CpuExecutionBackend.JavaScript) {
			assert.ok(compiledEntryAt(frame, frame.pc + 2 * INSTRUCTION_BYTES));
		}
		frame.registers.set(0, valueBool(true));
		frame.registers.setFloat(1, 1); frame.registers.setFloat(2, 1); frame.registers.setInteger(3, 1);
		cpu.run(BASE_CYCLES[OpCode.JMPIF] + BASE_CYCLES[OpCode.FORLOOP]);
		assert.equal(frame.pc, image.image.functions[0].codeAddress + 4 * INSTRUCTION_BYTES);
		assert.equal(frame.registers.get(0), valueFloat(1));
	}
});
