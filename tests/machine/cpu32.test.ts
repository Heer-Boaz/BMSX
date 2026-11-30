import { readStockClosureBinding } from '../../toolchain/ts/firmware/stock_closure';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { SYSTEM_GLOBAL_BANK_OFFSET } from '../../machine/ts/spec/blua32/execution_domain';
import { nativeHeapReference } from '../helpers/native_heap/reference';
import { createReferenceTable } from '../helpers/cpu_heap_reference';
import { setReferenceGlobal, setReferenceSystemGlobal } from '../helpers/global_bank_reference';
import { OPCODE_NAMES } from '../../toolchain/ts/lua/opcode_metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { isReservedValueMoveKind, ValueMoveKind, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { OpCode, BASE_CYCLES } from '../../machine/ts/spec/blua32/opcode';
import { COP0_EPC, CPU_CAUSE_CODE_TRAP, CPU_CAUSE_CODE_RESERVED_INSTRUCTION } from '../../machine/ts/spec/blua32/cop0';
import { cartridgeSlots } from '../helpers/cartridge';
import { seedTestRomClosure, createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';
import * as v from '../../machine/ts/machine/cpu/value';
import * as n from '../../machine/ts/machine/cpu/value_arithmetic';
import { luaShiftLeft, luaShiftRight } from '../../machine/ts/spec/blua32/numeric';
const runner = process.env.BMSX_CPU32_RUNNER;
function createMachine(op: OpCode, kind: number | undefined, backend: CpuExecutionBackend): CPU {
	// The same public program records are loaded by both real CPU owners.
	// This bypasses neither runtime nor instruction decoding; only the frontend
	// compiler, whose literal typing is a separate cutover gate.
	const rom = new Uint8Array(execFileSync(runner!, kind === undefined ? ['--rom', String(op)] : ['--rom', String(op), String(kind)]));
	const memory = new Memory({ systemRom: rom, cartridgeSlots: cartridgeSlots() }, PSX_MACHINE_SPEC.ramBytes);
	const cpu = new CPU(memory, new IrqController(memory), new ExecutionAddressSpace(memory), backend);
	cpu.reset(); return cpu;
}
const operations: [OpCode, (a: v.Value, b: v.Value) => v.Value][] = [
	[OpCode.ADD,(a,b)=>v.valueInteger(v.valuePayload(a)+v.valuePayload(b))],[OpCode.SUB,(a,b)=>v.valueInteger(v.valuePayload(a)-v.valuePayload(b))],[OpCode.MUL,(a,b)=>v.valueInteger(Math.imul(v.valuePayload(a),v.valuePayload(b)))],

	[OpCode.BAND,(a,b)=>v.valueInteger(n.integerOperand(a)&n.integerOperand(b))],
	[OpCode.BOR,(a,b)=>v.valueInteger(n.integerOperand(a)|n.integerOperand(b))],
	[OpCode.BXOR,(a,b)=>v.valueInteger(n.integerOperand(a)^n.integerOperand(b))],
	[OpCode.SHL,(a,b)=>v.valueInteger(luaShiftLeft(n.integerOperand(a),n.integerOperand(b)))],
	[OpCode.SHR,(a,b)=>v.valueInteger(luaShiftRight(n.integerOperand(a),n.integerOperand(b)))],
];
for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript])
test(`${backend}: LOADKR uses the unsigned payload, including when its source aliases its destination`, () => {
	const text = new Uint8Array(12);
	writeInstruction(text, 0, OpCode.MOV, 1, 0, ValueMoveKind.Copy);
	writeInstruction(text, 1, OpCode.LOADKR, 1, 1, 0);
	writeInstruction(text, 2, OpCode.JMP, 0, 63, 61, 255);
	const image = linkRawTestSystemBlua32({ text, constants: [false, true],
		functions: [{ firstWord: 0, wordCount: 3, maxStack: 2 }] });
	const { cpu } = createTestSystemCpu(image, backend);
	const frame = cpu.activeThread.currentFrame!;
	frame.registers.set(0, v.valueFloatBits(1));
	cpu.runUntilDepth(0, 600);
	assert.equal(frame.registers.get(1), v.valueBool(true));
	if (backend === CpuExecutionBackend.JavaScript) assert.ok(frame.decodedPage!.compiledBlocks!.sourceUnits > 0);
	frame.registers.set(0, v.valueFloat(-0));
	frame.pc = image.image.functions[0].codeAddress;
	cpu.runUntilDepth(0, 4);
	assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
	assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress + 4);
	assert.equal(frame.registers.get(1), v.valueFloat(-0));
});

for (const backend of [CpuExecutionBackend.Interpreter]) {
const machine=(op: OpCode,kind?: MemoryAccessKind)=>createMachine(op,kind,backend);
test(`${backend}: real scalar CPU opcodes transport Integer/Float words through calls and returns`, { skip: !runner }, () => {
	const values = [v.valueInteger(0),v.valueInteger(1),v.valueInteger(-1),v.valueInteger(-2147483648),v.valueInteger(2147483647),v.valueInteger(16777217),v.valueFloat(16777216),v.valueFloat(-2.5),v.valueFloatBits(1),v.valueFloatBits(0x80000000),v.valueFloatBits(0x7f800000),v.valueFloatBits(0xff800000),v.valueFloatBits(0x7fa12345)];
	for (const [op,calculate] of operations) {
		const cpu = machine(op), closure = seedTestRomClosure(cpu, cpu.readFrameFunctionAddress(0)), owner = cpu.activeThread.currentFrame!.executionImage; let first = true;
		for (const a of values) for (const b of values) {
			let expected: v.Value; try { expected=calculate(a,b); } catch { continue; }
			if (!first) cpu.beginCompletionCall(closure); first = false;
			const regs=cpu.activeThread.currentFrame!.registers;
			regs.set(0,a); regs.set(1,b); regs.setInteger(2,917);
			assert.equal(cpu.runUntilDepth(0,1000),RunResult.Halted);
			const result: v.Value[]=[]; cpu.readCompletionValues(result);
			assert.deepEqual(result,[expected],`${OPCODE_NAMES[op]} ${v.valueTag(a)}:${v.valuePayload(a)} ${v.valueTag(b)}:${v.valuePayload(b)}`);
		}
		if(backend===CpuExecutionBackend.JavaScript) assert.ok(owner.compiledCodeLookup?.find(readStockClosureBinding(cpu.memory, closure).codeAddress,0), 'numeric cases must exercise installed generated regions');
	}
});
test(`${backend}: invalid numeric operands trap at the instruction without a Lua reason or writeback`, () => {
	{
		const op = OpCode.BAND;
		const text = new Uint8Array(8);
		writeInstruction(text, 0, op, 2, 0, 1);
		writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
		const image = linkRawTestSystemBlua32({ text, exceptionFunctionIndex: 1, functions: [
			{firstWord: 0, wordCount: 1, maxStack: 3}, {firstWord: 1, wordCount: 1}
		] });
		const { cpu, memory } = createTestSystemCpu(image, backend);
		const frame = cpu.activeThread.currentFrame!, pc = frame.pc;
		frame.registers.set(0, v.valueBool(true));
		frame.registers.setInteger(1, DYNAMIC_RAM_BASE);
		frame.registers.setInteger(2, 917);
		memory.writeMappedWord(DYNAMIC_RAM_BASE, 35);
		cpu.runUntilDepth(0, 1);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_TRAP);
		assert.equal(cpu.readEpcWord(), pc);
		assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[op]);
		assert.equal(frame.registers.get(2), v.valueInteger(917));
		assert.equal(memory.readMappedWord(DYNAMIC_RAM_BASE), 35);
	}
});

test(`${backend}: system entry does not place declared Lua parameters`, () => {
	const text = new Uint8Array(4);
	writeInstruction(text, 0, OpCode.HALT, 0, 0, 0);
	const { cpu } = createTestSystemCpu(linkRawTestSystemBlua32({ text,
		functions: [{ firstWord: 0, wordCount: 1, numParams: 3, maxStack: 4 }] }), backend);
	const frame = cpu.activeThread.currentFrame!;
	assert.equal(frame.stackCapacity, 4);

});

test(`${backend}: MOV, control and bus transfers transport raw register words`, () => {
	const text = new Uint8Array(32);
	writeInstruction(text, 0, OpCode.MOV, 1, 0, ValueMoveKind.FloatFromBits);
	writeInstruction(text, 1, OpCode.MTC0, 1, COP0_EPC, 0);
	writeInstruction(text, 2, OpCode.MFC0, 2, COP0_EPC, 0);
	writeInstruction(text, 3, OpCode.MOV, 3, 1, ValueMoveKind.Payload);
	writeInstruction(text, 4, OpCode.STORE_MEM_WORDS, 0, 4, 2);
	writeInstruction(text, 5, OpCode.STORE_MEM_D, 1, 4, MemoryAccessKind.U32LE, 2);
	writeInstruction(text, 6, OpCode.LOAD_MEM_D, 5, 4, MemoryAccessKind.U32LE, 2);
	writeInstruction(text, 7, OpCode.HALT, 0, 0, 0);
	const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({text, functions: [{ firstWord: 0, wordCount: 8, maxStack: 6 }]}), backend);
	const raw = 0xffa12345;
	const regs = cpu.activeThread.currentFrame!.registers;
	regs.set(0, v.valueFromTag(v.ValueTag.True, raw));
	regs.set(4, v.valueFloatBits(DYNAMIC_RAM_BASE));
	cpu.runUntilDepth(0, 64);
	for (const offset of [0, 4, 8]) assert.equal(memory.readRamRecordWord(DYNAMIC_RAM_BASE + offset), raw);
	assert.equal(regs.get(5), v.valueInteger(raw));
	assert.equal(regs.get(1), v.valueFloatBits(raw));
	assert.equal(cpu.readEpcWord(), raw);
	assert.equal(regs.get(2), v.valueInteger(raw));
	assert.equal(regs.get(3), v.valueInteger(raw));
});

test(`${backend}: MOV preserves raw payloads and tags and rejects reserved selectors`, { skip: !runner }, () => {
	for (const kind of [ValueMoveKind.Payload, ValueMoveKind.FloatFromBits, ValueMoveKind.Tag, 1,255,256,257,258,511,512,16384,32767]) {
		const cpu = createMachine(OpCode.MOV, kind, backend);
		const regs = cpu.activeThread.currentFrame!.registers;
		regs.set(0, kind === ValueMoveKind.Payload ? v.valueFloatBits(0xffa12345)
			: kind === ValueMoveKind.Tag ? v.valueBool(true) : v.valueInteger(0xffa12345));
		regs.setInteger(2,917);
		cpu.runUntilDepth(0,1);
		assert.equal(cpu.instructionBudgetRemaining,-1);
		if (isReservedValueMoveKind(kind)) {
			assert.equal(cpu.readCauseWord(),CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
			assert.equal(cpu.readFrameRegister(0,2),v.valueInteger(917));
		} else {
			const expected = kind === ValueMoveKind.Tag ? v.valueInteger(v.ValueTag.True)
				: kind === ValueMoveKind.Payload ? v.valueInteger(0xffa12345) : v.valueFloatBits(0xffa12345);
			assert.equal(cpu.readFrameRegister(0, 2), expected);
		}
	}
});

test(`${backend}: scalar memory loads/stores retain raw words`, { skip: !runner }, () => {
	for(const kind of [MemoryAccessKind.Word,MemoryAccessKind.U32LE]) {
		const cpu=machine(OpCode.LOAD_MEM,kind),address=DYNAMIC_RAM_BASE+0x200;
		cpu.memory.writeMappedU32LE(address,0xffa12345);
		cpu.activeThread.currentFrame!.registers.setInteger(0,address);cpu.runUntilDepth(0,1);
		const expected=v.valueInteger(0xffa12345 | 0);
		assert.equal(cpu.readFrameRegister(0,2),expected);
		assert.equal(cpu.instructionBudgetRemaining,1-BASE_CYCLES[OpCode.LOAD_MEM]);
	}
	for(const kind of [MemoryAccessKind.Word,MemoryAccessKind.U32LE]) {
		const cpu=machine(OpCode.STORE_MEM,kind),address=DYNAMIC_RAM_BASE+0x300,regs=cpu.activeThread.currentFrame!.registers;
		regs.setInteger(0,address);regs.set(2,v.valueFloatBits(0xffa12345));cpu.runUntilDepth(0,1);
		assert.equal(cpu.memory.readMappedU32LE(address),0xffa12345);
	}

});

test(`${backend}: CPU snapshot rebuilds compact globals, raw Float registers and cyclic heap references`, { skip: !runner }, () => {
	const rom=new Uint8Array(execFileSync(runner!,['--rom-constants']));
	const memory=new Memory({systemRom:rom,cartridgeSlots:cartridgeSlots()},PSX_MACHINE_SPEC.ramBytes);
	const cpu=new CPU(memory,new IrqController(memory),new ExecutionAddressSpace(memory),backend);cpu.reset();
	const saved=nativeHeapReference(cpu).stringPool.find('saved')!, system=nativeHeapReference(cpu).stringPool.find('system')!, graphKey=nativeHeapReference(cpu).stringPool.find('graph')!;
	setReferenceGlobal(cpu, saved,v.valueFloatBits(0xffa54321));setReferenceSystemGlobal(cpu, system,v.valueInteger(-2147483648));
	const table=createReferenceTable(cpu), child=createReferenceTable(cpu);const self=nativeHeapReference(cpu).stringPool.intern('self'),childKey=nativeHeapReference(cpu).stringPool.intern('child');
	nativeHeapReference(cpu).gc.tables.setStringKey(table, self,v.valueTable(table));nativeHeapReference(cpu).gc.tables.setStringKey(table, childKey,v.valueTable(child));
	nativeHeapReference(cpu).gc.tables.setMetatableAddress(child, table);setReferenceGlobal(cpu, graphKey,v.valueTable(table));
	cpu.runUntilDepth(0,1);assert.equal(cpu.readFrameRegister(0,2),v.valueFloatBits(0xffa12345));
	const ram=memory.captureSaveState(), state=cpu.captureRuntimeState();const hash=table, childHash=child;
	cpu.activeThread.currentFrame!.registers.setInteger(2,8);setReferenceGlobal(cpu, saved,v.valueInteger(7));
	for(let i=0;i<10;++i)createReferenceTable(cpu);
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	assert.equal(cpu.readFrameRegister(0,2),v.valueFloatBits(0xffa12345));
	assert.equal(readStockGlobalValue(cpu.memory, saved),v.valueFloatBits(0xffa54321));assert.equal(readStockGlobalValue(cpu.memory, system, SYSTEM_GLOBAL_BANK_OFFSET),v.valueInteger(-2147483648));
	const restored=v.valuePayload(readStockGlobalValue(cpu.memory, graphKey)),restoredChild=v.valuePayload(nativeHeapReference(cpu).gc.tables.getStringKey(restored, childKey));
	assert.equal(restored,hash);assert.equal(restoredChild,childHash);
	assert.equal(v.valuePayload(nativeHeapReference(cpu).gc.tables.getStringKey(restored, self)),restored);assert.equal(nativeHeapReference(cpu).gc.tables.metatableAddress(restoredChild),restored);
	assert.deepEqual(cpu.captureRuntimeState(),state);
	cpu.runUntilDepth(0,100);const result:v.Value[]=[];cpu.readCompletionValues(result);assert.equal(result[0],v.valueFloatBits(0xffa12345));
	nativeHeapReference(cpu).gc.collect();assert.equal(v.valuePayload(readStockGlobalValue(cpu.memory, graphKey)),restored);
});

}
