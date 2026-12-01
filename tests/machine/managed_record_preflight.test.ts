import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CPU_CAUSE_CODE_REGISTER_WINDOW } from '../../machine/ts/spec/blua32/cop0';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { ValueMoveKind } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { runCpuWithinBudget, runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

const recordSource = `record row x: i32 y: i32 end
bss result: u32[3]
local make<const> = function(x: i32): row
	return row{x = x, y = x + 1}
end
local direct<const> = row{x = 17, y = 19}
local borrowed<const> = make(23)
result[0], result[1], result[2] = direct.x + direct.y, borrowed.x, borrowed.y
halt_until_irq`;

const arraySource = `bss result: u32[3]
local make<const> = function(x: i32): array<i32>
 return array<i32>{x, x + 1}
end
local direct<const> = array<i32>(3, 17)
direct[2] = 19
local borrowed<const> = make(23)
result[0], result[1], result[2] = direct[1] + direct[2], borrowed[1], borrowed[2]
halt_until_irq`;

const bufferSource = `bss result:u32[3]
local make<const> = function(x:i32):buffer<i32>
 return buffer<i32>{x,x+1}
end
local direct<const> = buffer<i32>(3,17)
direct.data[2] = 19
buffer.resize(direct,4)
local borrowed<const> = make(23)
result[0],result[1],result[2] = direct.data[1]+direct.data[2],borrowed.data[1],borrowed.data[2]
halt_until_irq`;

for (const [kind, source] of [['record', recordSource], ['array', arraySource], ['buffer', bufferSource]] as const)
for (const optLevel of [0, 3] as const) test(`O${optLevel}: System ${kind} constructors reserve final firmware extents before allocation`, () => {
	const linked = linkManagedTestSystem(source, optLevel);
	const { functionIds, softwareFramesByFunction } = linked.symbols.metadata;
	const imports = linked.biosImports.functions.filter(fn => fn.path === 'kernel/managed_object');
	const reserve = imports.find(fn => fn.exportPathKey === 'reserve')!;
	const publish = imports.find(fn => fn.exportPathKey === 'publish')!;
	const reserveIndex = linked.layout.functions.findIndex(fn => fn.address === reserve.functionAddress);
	const publishIndex = linked.layout.functions.findIndex(fn => fn.address === publish.functionAddress);
	assert.notEqual(reserveIndex, -1);
	assert.notEqual(publishIndex, -1);
	assert.equal(reserve.softwareWidth, linked.layout.functions[reserveIndex].maxStack);
	assert.equal(publish.softwareWidth, linked.layout.functions[publishIndex].maxStack);
	const constructors = functionIds.flatMap((name, index) => name.startsWith('module:main/')
		&& softwareFramesByFunction[index]?.calls.some(call => call.targetFunctions.includes(reserveIndex)) ? [index] : []);
	assert.equal(constructors.length, 2, 'the entry and its private constructor retain separate bodies');
	assert.ok(constructors.some(index => functionIds[index] === 'module:main/entry'));
	assert.ok(constructors.some(index => functionIds[index] !== 'module:main/entry'));
	for (const index of constructors) {
		const fn = linked.layout.functions[index];
		const first = decodeBlua32InstructionAtPc(linked.layout.textBytes, linked.layout.header.textAddress, fn.codeAddress);
		assert.deepEqual({ op: first.op, a: first.a, b: first.b, c: first.c },
			{ op: OpCode.MOV, a: fn.maxStack - 1, b: fn.maxStack - 1, c: ValueMoveKind.Copy },
			`${functionIds[index]} preflights its final transitive register extent`);
		const calls = softwareFramesByFunction[index]!.calls;
		assert.ok(calls.some(call => call.targetFunctions.includes(publishIndex)));
		for (const call of calls) for (const target of call.targetFunctions)
			assert.ok(fn.maxStack >= call.baseDelta + linked.layout.functions[target].maxStack,
				`${functionIds[index]} includes the complete physical callee extent`);
	}

	const { cpu, memory } = bootManagedTestSystem(linked);
	const entry = linked.layout.functions[functionIds.indexOf('module:main/entry')];
	cpu.setExecutionHook((_domain, pc) => pc === entry.codeAddress, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	assert.equal(runCpuWithinBudget(cpu, 300_000), RunResult.ExecutionStopped);
	const state = cpu.captureRuntimeState();
	const required = state.registerBase + entry.maxStack;
	assert.ok(state.registerCapacity >= required, 'the ordinary boot backing can hold the complete constructor');
	// Restore only CPU latches through the normal state API, with one missing
	// register. Stop at hardware exception entry, before firmware can grow it.
	cpu.restoreRuntimeState({ ...state, registerCapacity: required - 1 });
	const before = memory.ramData().slice();
	cpu.setExecutionHook(() => cpu.fixedInterruptActive(), SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	assert.equal(runCpuWithinBudget(cpu, 1000), RunResult.ExecutionStopped);
	const fault = cpu.captureRuntimeState();
	assert.equal(fault.causeWord, CPU_CAUSE_CODE_REGISTER_WINDOW);
	assert.equal(fault.epcWord, entry.codeAddress, 'the failing instruction precedes every private allocation');
	assert.equal(fault.badAddressWord, required);
	assert.deepEqual(memory.ramData(), before, 'register shortage changes no RAM, allocator inventory or record payload');

	// Resume the same ordinary program with its original backing extent.
	cpu.restoreRuntimeState(state);
	cpu.setExecutionHook(null, 0, 0);
	runGuestToHalt(cpu, 500_000);
	const result = linked.layout.header.bssAddress
		+ linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	assert.deepEqual(Array.from({ length: 3 }, (_, index) => memory.readMappedWord(result + 4 * index)), [36, 23, 24]);
});
