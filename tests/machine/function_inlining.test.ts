import { integerConstant } from '../../toolchain/ts/lua/number';
import { valueBool, valueFromTag, valueInteger } from '../../machine/ts/machine/cpu/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { CallOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import type { SourceRange } from '../../toolchain/ts/lua/source_range';
import {
	optimizeInstructions,
	type Instruction,
	type OptimizationContext,
} from '../../toolchain/ts/lua/compiler/optimizer';
import { disassembleTestBlua32Functions } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

const INLINE_TEST_PATH = 'function_inlining.lua';
const INLINE_TEST_RANGE: SourceRange = {
	path: INLINE_TEST_PATH,
	start: { line: 1, column: 1 },
	end: { line: 1, column: 2 },
};

// Observe the guest's return tuple through explicit firmware-written RAM,
// not through a CPU call frame or a host-side Lua completion hook.
function linkObservedSubject(source: string, path: string, level: 0 | 3, modules: readonly { path: string; source: string }[] = []) {
	const lanes = ['a', 'b', 'c', 'd'];
	return linkManagedTestSystem(`
bss inlining_observed: u32[9]
local output<const>: *u32 = inlining_observed
local observe<const> = function(...)
	output[0] = blua32.argument_count()
	local ${lanes.join(', ')} = ...
	${lanes.map((name, index) => `output[${index * 2 + 1}] = blua32.payload(${name})
	output[${index * 2 + 2}] = blua32.tag(${name})`).join('\n	')}
end
local subject<const> = function()
${source}
end
observe(subject())
`, level, modules, [], path);
}

function readObservedResults(linked: ReturnType<typeof linkObservedSubject>, path: string) {
	const { cpu, memory } = bootManagedTestSystem(linked, path);
	runGuestToHalt(cpu, 500_000);
	const symbol = linked.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:inlining_observed`)!;
	const address = linked.layout.header.bssAddress + symbol.offset;
	const count = memory.readMappedWord(address);
	assert.ok(count <= 4, 'the fixture has four result lanes');
	return Array.from({ length: count }, (_, i) => valueFromTag(memory.readMappedWord(address + 8 + i * 8),
		memory.readMappedWord(address + 4 + i * 8)));
}

function runInliningSubject(source: string, path: string, level: 0 | 3) {
	return readObservedResults(linkObservedSubject(source, path, level), path);
}

function disassembleEntry(linked: ReturnType<typeof linkManagedTestSystem>): string {
	const entry = linked.symbols.metadata.functionIds.indexOf(`module:${INLINE_TEST_PATH}/entry`);
	return disassembleTestBlua32Functions({ image: linked.layout, symbols: linked.symbols }, [linked.layout.functions[entry].address]);
}

test('O3 inlines nested const calls in a loop and publishes the grown caller frame', () => {
	const source = `
local mix<const> = function(left, right)
	local shifted<const> = right << 3
	local combined<const> = left ~ shifted
	local biased<const> = combined + 17
	local rotated<const> = (biased << 5) ~ (biased >> 2)
	return rotated & 0x7fffffff
end

local run_round<const> = function(value)
	local first<const> = mix(value, 3)
	local second<const> = mix(first, 5)
	local third<const> = mix(second, 7)
	return third
end

local value = 11
local round = 0
while round < 4 do
	value = run_round(value)
	round = round + 1
end
return value
`;
	const baseline = runInliningSubject(source, INLINE_TEST_PATH, 0);
	const optimized = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);
	const optimizedValues = runInliningSubject(source, INLINE_TEST_PATH, 3);
	const disassembly = disassembleEntry(optimized);
	const registers = Array.from(disassembly.matchAll(/\br(\d+)/g), match => Number(match[1]));
	const maxRegister = Math.max(...registers);
	const { metadata } = optimized.symbols;
	const entry = metadata.functionIds.indexOf(`module:${INLINE_TEST_PATH}/entry`);
	const entryProto = optimized.layout.functions[entry];
	const statementPoints = metadata.statementPointsByFunction[entry];
	const resumePoints = metadata.resumePointsByFunction[entry];

	assert.deepEqual(optimizedValues, baseline);
	assert.doesNotMatch(disassembly, /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/);
	assert.ok(entryProto.maxStack > 3, 'inlining must be able to grow beyond the original call lanes');
	assert.ok(maxRegister < entryProto.maxStack, 'the function record must cover every emitted register');
	assert.ok(
		statementPoints.some(point => point.inlineCallSites.length >= 2),
		'nested inline source chain must survive optimization',
	);
	assert.ok(
		resumePoints.some(point => point.inlineCallSites.length >= 2),
		'inlined source must retain a tooling relocation point',
	);
});

test('O3 keeps an entry loop rooted after inlining makes a branch unreachable', () => {
	const source = `
local run = function(count)
	repeat
		local choose<const> = function() return true end
		if choose() then count = count - 1 else count = count + 100 end
	until count == 0
	return count
end
return run(3)
`;
	const expected = [valueInteger(0)];

	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 0), expected);
	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3), expected);
});

test('O3 inlines both fixed results of a later-named static dependency without reordering initializers', () => {
	const modules = [
		{ path: 'inline/alpha', source: `module<const>
local dependency<const> = require('inline/zeta')
local run<const> = function(a, b)
	require('inline/alpha-init')
	local x, y = dependency.pair(a, b)
	return x * y, x - y
end
return { run = run }
` },
		{ path: 'inline/zeta', source: `module<const>
local pair<const> = function(a, b)
	require('inline/zeta-init')
	return (a ~ b) + 9, (a << 1) - b
end
return { pair = pair }
` },
		{ path: 'inline/alpha-init', source: 'init_order = (init_order or 0) * 10 + 1' },
		{ path: 'inline/zeta-init', source: 'init_order = (init_order or 0) * 10 + 2' },
	];
	const source = `
local caller<const> = require('inline/alpha')
local x, y = caller.run(11, 6)
return x, y, init_order
`;
	for (const level of [0, 3] as const) {
		const linked = linkObservedSubject(source, 'main', level, modules), { layout, symbols } = linked;
		const findExport = (path: string) => symbols.metadata.functionIds.findIndex(id => id.startsWith(`module:${path}/module/static:`));
		const caller = findExport('inline/alpha'), callee = findExport('inline/zeta');
		assert.notEqual(caller, -1);
		assert.notEqual(callee, -1);
		const fn = layout.functions[caller];
		let calls = 0;
		for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount;) {
			const instruction = decodeBlua32InstructionAtPc(layout.textBytes, layout.header.textAddress, pc);
			if (instruction.op === OpCode.JAL
				&& instruction.pc + INSTRUCTION_BYTES + instruction.sbx * INSTRUCTION_BYTES === layout.functions[callee].codeAddress) ++calls;
			pc = instruction.pc + INSTRUCTION_BYTES;
		}
		assert.equal(calls, level === 0 ? 1 : 0);
		if (level === 3) {
			assert.ok(symbols.metadata.statementPointsByFunction[caller].some(point => point.inlineCallSites.some(
				site => site.calleeFunctionId === symbols.metadata.functionIds[callee],
			)), 'the removed activation retains its authored source chain');
		}
		assert.deepEqual(readObservedResults(linked, 'main'), [valueInteger(352), valueInteger(6), valueInteger(12)]);
	}
});

test('fixed-word division links one ordinary jump body and returns both words', () => {
	const source = `
local words<const> = require('kernel/word_arithmetic')
local first_high, first_low = words.divide_words_by_word(3, 0xfeedcafe, 5)
local second_high, second_low = words.divide_words_by_word(0, 0x80000009, 7)
return first_high, first_low, second_high, second_low
`;
	for (const level of [0, 3] as const) {
		const linked = linkObservedSubject(source, 'main', level);
		const { object, layout, symbols, functionProtoIndices } = linked;
		const matching = layout.functions.filter((_fn, index) => symbols.metadata.functionIds[index].endsWith('__divide_words_by_word'));
		assert.equal(matching.length, 1, 'both calls share one guest function body');
		const callee = matching[0], calleeIndex = layout.functions.indexOf(callee);
		const relocations = object.link.constValueRelocs.filter(reloc => reloc.kind === 'text_addr' && reloc.protoIndex === functionProtoIndices[calleeIndex]);
		assert.equal(relocations.length, 1, 'every use shares one link-time TEXT reference');
		assert.deepEqual(layout.constants[relocations[0].constIndex], integerConstant(callee.codeAddress));
		const expected = ((3n << 32n) | 0xfeedcafen) / 5n;
		const small = 0x80000009n / 7n;
		assert.deepEqual(readObservedResults(linked, 'main'), [
			valueInteger(Number(expected >> 32n)), valueInteger(Number(expected & 0xffffffffn)), valueInteger(0), valueInteger(Number(small)),
		]);
	}
});

test('O3 fixes known single-result tail calls before recursive inlining', () => {
	const source = `
local leaf<const> = function(value)
	return value + 1
end
local wrapper<const> = function(value)
	return leaf(value)
end
local run<const> = function(value)
	return wrapper(value)
end
return run(6)
`;
	const optimized = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);

	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 0), [valueInteger(7)]);
	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3), [valueInteger(7)]);
	assert.doesNotMatch(disassembleEntry(optimized), /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/);
});

test('O3 preserves genuine multi-result tail calls', () => {
	const source = `
local pair<const> = function()
	return 3, 4
end
local forward<const> = function()
	return pair()
end
return forward()
`;
	const optimized = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);

	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 0), [valueInteger(3), valueInteger(4)]);
	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3), [valueInteger(3), valueInteger(4)]);
	assert.match(disassembleEntry(optimized), /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/);
});

test('the compiler keeps live expression operands below the scratch space of nested calls', () => {
	const source = `
local leaf = function(value)
 local a, b, c, d, e, f = value, value+1, value+2, value+3, value+4, value+5
 return a+b+c+d+e+f
end
local receiver = { value=13 }
function receiver:mix(first, second) return self.value + first * 10 + second end
local held = { value=17 }
held.value = held.value + receiver:mix(leaf(2), leaf(3))
return held.value, leaf(1) + leaf(4), receiver:mix(leaf(5), (leaf(6)))
`;
	for (const optLevel of [3] as const) {
		assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, optLevel), [valueInteger(333), valueInteger(60), valueInteger(514)]);
	}
});

test('inlining and nested calls preserve captured locals below their scratch suffix', () => {
	const source = `
local captured = 41
local reader = function() return captured end
local callee<const> = function(value)
 local a, b, c, d = value, value+1, value+2, value+3
 return a+b+c+d
end
local first = callee(reader())
captured = captured + 1
return reader(), first, callee(reader()), captured
`;
	for (const optLevel of [3] as const) {
		assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, optLevel), [valueInteger(42), valueInteger(170), valueInteger(174), valueInteger(42)]);
	}
});

test('inlining can reuse a future capture slot before its closure is opened', () => {
	const calleeInstructions: Instruction[] = [
		{ op: OpCode.K1, a: 0, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null },
		{ op: OpCode.K1, a: 3, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null },
		{ op: CallOperation.Return, a: 0, b: 2, c: 0, format: 'ABC', rkMask: 0, target: null },
	];
	const callerInstructions: Instruction[] = [
		{ op: OpCode.LOADK, a: 0, b: 0, c: 0, format: 'ABx', rkMask: 0, target: null },
		{ op: CallOperation.Call, a: 0, b: 1, c: 2, format: 'ABC', rkMask: 0, target: null, callProtoIndex: 0 },
		{ op: OpCode.K1, a: 3, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null },
		{ op: OpCode.SVC, a: 4, b: 2, c: 0, format: 'ABC', rkMask: 0, target: null, boundFunctionProto: 1 },
		{ op: CallOperation.Return, a: 4, b: 2, c: 0, format: 'ABC', rkMask: 0, target: null },
	];
	const context: OptimizationContext = {
		currentFunctionId: 'caller',
		constPool: [integerConstant(0)],
		constIndex: () => 0,
		getClosureUpvalues: protoIndex => protoIndex === 1 ? [{ inStack: true, index: 3 }] : [],
		getProtoMeta: () => ({ numParams: 0, isVararg: false, maxStack: 4, upvalueDescs: [] }),
		getProtoInstructionSet: protoIndex => protoIndex === 0 ? {
			instructions: calleeInstructions,
			ranges: calleeInstructions.map(() => null),
			virtualFrame: { maxStack: 4, localSlots: [], outerBindings: [] },
		} : null,
		getProtoFunctionId: protoIndex => protoIndex === 0 ? 'callee' : 'capturing_closure',
		getProtoLocalSlots: () => [],
		getProtoOuterBindings: () => [],
		relocatedConstIndices: new Set([0]),
		closureWrittenRegisters: new Set<number>(),
	};
	const optimized = optimizeInstructions(
		callerInstructions,
		callerInstructions.map((_instruction, index) => index === 1 ? INLINE_TEST_RANGE : null),
		3,
		context,
	);

	assert.equal(optimized.instructions.some(instruction => instruction.op === CallOperation.Call), false);
});

test('inlined calls evaluate extra arguments once and fill missing parameters with nil', () => {
	const source = `
bss placement_result: word
local sequence = 0
local next_value<const> = function()
	sequence = sequence + 1
	return sequence
end
local pair<const> = function(first, second)
	local copy_first<const> = first
	local copy_second<const> = second
	return copy_first, copy_second
end
local first, second = pair(next_value(), next_value(), next_value())
local only, missing = pair(7)
if first == 1 and second == 2 and sequence == 3 and only == 7 and missing == nil then
	*placement_result = 1
end
`;
	const linked = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);
	const { cpu, memory } = bootManagedTestSystem(linked, INLINE_TEST_PATH);
	runGuestToHalt(cpu, 100_000);
	const result = linked.object.sections.bss.symbols.find(symbol => symbol.name === `module:${INLINE_TEST_PATH}/bss:placement_result`)!;
	assert.equal(memory.readMappedWord(linked.layout.header.bssAddress + result.offset), 1);
});

test('inlined const calls preserve reads and writes through lexical upvalues', () => {
	const source = `
local total = 4
local accumulate<const> = function(value)
	total = total + value
	return total
end
local result<const> = accumulate(3)
return result, total
`;
	const optimized = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);

	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 0), [valueInteger(7), valueInteger(7)]);
	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3), [valueInteger(7), valueInteger(7)]);
	assert.doesNotMatch(disassembleEntry(optimized), /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/);
});

test('a captured outer const call retains its closure environment', () => {
	const source = `
local captured = 4
local outer<const> = function(value)
	return captured + value
end
local caller<const> = function()
	return outer(3)
end
return caller()
`;
	const compiled = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);
	const callerProtoIndex = compiled.symbols.metadata.functionIds.findIndex(id => id.endsWith('/local:caller'));
	const image = { image: compiled.layout, symbols: compiled.symbols };
	const callerDisassembly = disassembleTestBlua32Functions(
		image,
		[image.image.functions[callerProtoIndex].address],
	);

	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3), [valueInteger(7)]);
	assert.match(callerDisassembly, /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/);
});

test('O3 compacts captures eliminated by inlining and remaps nested closure captures', () => {
	const source = `
local identity<const> = function(value)
	return value
end
local retained = 20
local outer<const> = function()
	local value<const> = identity(2)
	return function()
		return retained + value
	end
end
local nested<const> = outer()
return nested()
`;
	const compiled = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);
	const outerProtoIndex = compiled.symbols.metadata.functionIds.findIndex(id => id.endsWith('/local:outer'));
	const outerProtoId = compiled.symbols.metadata.functionIds[outerProtoIndex];
	const nestedProtoIndex = compiled.symbols.metadata.functionIds.findIndex(id => id.startsWith(`${outerProtoId}/anon:`));
	const nestedParentCapture = compiled.layout.functions[nestedProtoIndex].upvalues.find(desc => !desc.inStack)!;

	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 0), [valueInteger(22)]);
	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3), [valueInteger(22)]);
	const outerBindings = compiled.symbols.metadata.upvalueBindingsByFunction[outerProtoIndex];
	assert.deepEqual(outerBindings.map(index => compiled.symbols.metadata.lexicalDeclarations[index].name), ['retained']);
	const nestedBindings = compiled.symbols.metadata.upvalueBindingsByFunction[nestedProtoIndex];
	assert.ok(nestedBindings.includes(outerBindings[0]));
	assert.equal(compiled.layout.functions[outerProtoIndex].upvalues.length, 1);
	assert.equal(nestedParentCapture.index, 0);
	const { metadata } = compiled.symbols;
	const retained = metadata.outerBindingsByFunction[outerProtoIndex]
		.find(slot => metadata.lexicalDeclarations[slot.declarationIndex].name === 'retained')!;
	assert.deepEqual(retained.location, { inStack: false, index: 0 });
	assert.equal(metadata.lexicalDeclarations.some(local => local.name === 'identity'), false,
		'the linked image does not publish a declaration for a capture with no surviving references');
});

test('a nested closure write invalidates a mutable local call target', () => {
	const source = `
local current = function()
	return 1
end
local replace<const> = function()
	current = function()
		return 2
	end
end
replace()
return current()
`;
	const optimized = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);
	const disassembly = disassembleEntry(optimized);

	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3), [valueInteger(2)]);
	assert.match(disassembly, /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/, 'the post-mutation dynamic call must retain a linked transfer');
});

test('a closure-writable local never becomes a static inline target', () => {
	const source = `
local current = function()
	return 1
end
local replace = function()
	current = function()
		return 2
	end
end
return current(), replace
`;
	const optimized = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);

	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3).slice(0, 1), [valueInteger(1)]);
	assert.match(disassembleEntry(optimized), /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/);
});

test('a specialized constant write invalidates a propagated closure target', () => {
	const source = `
local original<const> = function()
	return 1
end
local target = original
target = nil
return target()
`;
	const optimized = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);
	assert.match(disassembleEntry(optimized), /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/);
});

test('direct const-call inlining preserves an escaping closure value', () => {
	const source = `
local increment<const> = function(value)
	return value + 1
end
local escaped<const> = increment
local direct<const> = increment(4)
return escaped == increment, escaped(5), direct
`;
	for (const optLevel of [3] as const) {
		assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, optLevel), [valueBool(true), valueInteger(6), valueInteger(5)]);
	}
});

test('variadic const functions retain the physical Lua call contract', () => {
	const source = `
local first<const> = function(...)
	return ...
end
return first(9, 10)
`;
	const optimized = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);
	const disassembly = disassembleEntry(optimized);

	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3), [valueInteger(9), valueInteger(10)]);
	assert.match(disassembly, /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/);
});

test('a function that halts retains its physical call frame', () => {
	const source = `
local wait<const> = function()
	halt_until_irq
end
wait()
return 1
`;
	const optimized = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);

	assert.match(disassembleEntry(optimized), /\b(?:JAL|JREG\s+r\d+,\s*r\d+)\b/);
});

test('eliminated inline capture registers outside the final physical frame have no live interval', () => {
	const source = `local run = function(seed, ...)
	local outer<const> = function(value)
		${Array.from({ length: 32 }, (_, index) => `local dead_${index} = ${index}`).join('\n')}
		local captured = value
		local inner<const> = function() return captured end
		return inner()
	end
	return outer(seed)
end
return run(42)`;
	const compiled = linkManagedTestSystem(source, 3, [], [], INLINE_TEST_PATH);
	const runIndex = compiled.symbols.metadata.functionDisplayNames.indexOf('run');
	const maxStack = compiled.layout.functions[runIndex].maxStack;
	const captures = compiled.symbols.metadata.outerBindingsByFunction[runIndex].filter(slot => slot.inlineCallSites.length === 2
		&& compiled.symbols.metadata.lexicalDeclarations[slot.declarationIndex].name === 'captured');
	assert.equal(captures.length, 1);
	assert.ok(captures[0].location!.inStack);
	assert.ok(captures[0].location!.index >= maxStack, 'the optimizer removed the high numbered register');
	assert.deepEqual(captures[0].liveWordRanges, [], 'a location outside the physical register window is not live');
	for (const slot of compiled.symbols.metadata.localSlotsByFunction[runIndex]) {
		if (slot.registerIndex >= maxStack) assert.deepEqual(slot.liveWordRanges, [], 'the same rule applies to eliminated inline locals');
	}
	assert.deepEqual(runInliningSubject(source, INLINE_TEST_PATH, 3), [valueInteger(42)]);
});
