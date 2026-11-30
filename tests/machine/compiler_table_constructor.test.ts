import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ValueTag, valueInteger } from '../../machine/ts/machine/cpu/value';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { CallOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import { INSTRUCTION_BYTES, MAX_EXT_REGISTER_A, MAX_EXT_REGISTER_BC, MIN_SIGNED_BX, RegisterJumpMode, ValueMoveKind, signExtend } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import type { Instruction, OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import { allocateFrameSlots } from '../../toolchain/ts/lua/compiler/optimizer/frame_slots';
import { computeMaxRegister, isPureInstruction } from '../../toolchain/ts/lua/compiler/optimizer/instructions';
import { collectInstructionDefs, collectInstructionUses } from '../../toolchain/ts/lua/compiler/optimizer/liveness';
import { encodeWideIntegerLoad } from '../../toolchain/ts/lua/compiler/wide_integer';
import { decodeBlua32InstructionAtPc, type DecodedInstruction } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import type { LinkedBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { linkTestCartBlua32 } from '../helpers/blua32';
import { createCartlibCaseRom, readCartlibCaseResults } from '../helpers/cartlib_cpu';
import { parseLuaChunk } from '../helpers/cpu_test_harness';
import { linkManagedTestSystem } from '../helpers/managed_system';

const system = linkManagedTestSystem('return {}', 3);
const imports = system.biosImports;
const constructor = imports.functions.find(entry => entry.path === 'kernel/bios_create_table' && entry.exportPathKey === 'construct');
assert.ok(constructor?.codeAddress !== undefined && constructor.softwareWidth !== undefined);
const constructorPc = constructor.codeAddress;
const constructorWidth = constructor.softwareWidth;
const assignment = imports.functions.find(entry => entry.path === 'kernel/bios_table_store' && entry.exportPathKey === 'assign');
assert.ok(assignment?.codeAddress !== undefined && assignment.softwareWidth !== undefined);
const assignmentPc = assignment.codeAddress;

test('the BIOS table constructor consumes its immediate capacity words without register tags', () => {
	const fn = system.layout.functions.find(entry => entry.codeAddress === constructorPc)!;
	for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount;) {
		const row = decodeBlua32InstructionAtPc(system.layout.textBytes, system.layout.header.textAddress, pc);
		assert.ok(row.op !== OpCode.MOV || row.c !== ValueMoveKind.Tag);
		pc = row.pc + INSTRUCTION_BYTES;
	}
});

type LinkedCode = Pick<LinkedBlua32Image, 'layout' | 'symbols'>;

function compileConstructorCart(entrySource: string, path: string, optLevel: OptimizationLevel = 0): LinkedCode {
	const compiled = compileLuaChunkToProgram(parseLuaChunk(entrySource, path), [],
		{ entrySource, programDomain: 'cart', optLevel, biosFunctions: imports.functions });
	const { cartImage, cartSymbols } = linkTestCartBlua32(imports, compiled);
	return { layout: cartImage, symbols: cartSymbols };
}

function body({ layout, symbols }: LinkedCode, functionName?: string): DecodedInstruction[] {
	const index = functionName === undefined ? symbols.metadata.functionDisplayNames.indexOf('entry')
		: symbols.metadata.functionIds.findIndex(id => id.endsWith(`:${functionName}`));
	assert.ok(index >= 0, functionName);
	const { codeAddress, codeByteCount } = layout.functions[index];
	const result: DecodedInstruction[] = [];
	for (let pc = codeAddress; pc < codeAddress + codeByteCount;) {
		const decoded = decodeBlua32InstructionAtPc(layout.textBytes, layout.header.textAddress, pc);
		result.push(decoded);
		pc = decoded.pc + INSTRUCTION_BYTES;
	}
	return result;
}

function integer(instruction: DecodedInstruction): number {
	switch (instruction.op) {
		case OpCode.K0: return 0;
		case OpCode.K1: return 1;
		case OpCode.KSMI: return instruction.sbx;
		default: assert.fail('the capacity arguments are produced as Integer immediates');
	}
}

function callsTo(image: LinkedCode, instructions: readonly DecodedInstruction[], codeAddress: number): number[] {
	const sites: number[] = [];
	for (const [index, instruction] of instructions.entries()) {
		if (instruction.op !== OpCode.JREG || instruction.c !== RegisterJumpMode.Link) continue;
		const target = instructions[index - 1];
		if (target.op !== OpCode.LOADK || target.a !== instruction.a) continue;
		const literal = image.layout.constants[target.bx];
		if (typeof literal === 'object' && literal !== null && literal.kind === 'integer' && literal.word === codeAddress) {
			sites.push(index);
		}
	}
	return sites;
}

function tableWindow(instructions: readonly DecodedInstruction[], site: number) {
	assert.notEqual(site, undefined, 'the jump targets a linked BIOS entry');
	const call = instructions[site];
	assert.deepEqual([call.op, call.a, call.b, call.c], [OpCode.JREG, 0, 0, RegisterJumpMode.Link]);
	assert.ok(instructions.every(instruction => instruction.op !== OpCode.SVC));
	const preceding = instructions[site - 2];
	const rebased = preceding.op === OpCode.MOV && preceding.c === ValueMoveKind.AddBase;
	return {
		base: rebased ? signExtend(preceding.b, preceding.rkBitsB) : 0,
		end: site - (rebased ? 2 : 1),
	};
}

function tableCapacities(instructions: readonly DecodedInstruction[], { base, end }: ReturnType<typeof tableWindow>): number[] {
	const args = instructions.slice(end - 2, end);
	assert.deepEqual(args.map(arg => arg.a), [base + 1, base + 2]);
	return args.map(integer);
}

for (const opt of [0, 2, 3] as const) {
	test(`ordinary BIOS construction consumes the returned table pair at O${opt}`, () => {
		const image = compileConstructorCart('return {}', 'constructor-pair.lua', opt);
		const instructions = body(image);
		const [site] = callsTo(image, instructions, constructorPc);
		const window = tableWindow(instructions, site);
		assert.deepEqual(tableCapacities(instructions, window), [0, 0]);
		const result = instructions[site + (window.base === 0 ? 1 : 2)];
		assert.deepEqual([result.op, result.a, result.b, result.c],
			[OpCode.LOAD_MEM, window.base, window.base, MemoryAccessKind.Value]);
	});
}

const rom = createCartlibCaseRom('', { optLevel: 3 });
const fieldEvaluation = rom.add(`
local observed = 0
local function next_value(n)
	observed = 10 * observed + n
	return n
end
local record = { left = next_value(1), right = next_value(2) }
return observed, record.left, record.right
`);

test('table construction evaluates field producers in source order', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(fieldEvaluation)), [12, 1, 2].map(valueInteger));
});

test('marked constructor IR is removable unlike ordinary calls, and preserves its argument prefix', () => {
	const instruction: Instruction = { op: CallOperation.Call, format: 'ABC', a: 9, b: 3, c: 2, rkMask: 0, target: null, tableConstructor: true };
	assert.deepEqual(collectInstructionUses(instruction, 15, () => []), [9, 10, 11]);
	assert.deepEqual(collectInstructionDefs(instruction, 15), [9, 10, 11, 12, 13, 14, 15]);
	assert.equal(computeMaxRegister([instruction]), 11);
	assert.equal(isPureInstruction(instruction), true);
	assert.equal(isPureInstruction({ ...instruction, tableConstructor: undefined }), false);

	const load = (a: number): Instruction => ({ ...instruction, op: OpCode.K1, a, b: 0, c: 0 });
	const unrelated = { ...instruction, op: OpCode.MOV, a: 15, b: 9, c: ValueMoveKind.Copy };
	const allocated = allocateFrameSlots([load(9), load(10), load(11), instruction, unrelated], 16, 0, () => []);
	assert.ok(allocated);
	assert.deepEqual([...allocated.slots.slice(9, 12)], [9, 10, 11], 'compaction does not split the window');
	assert.equal(allocated.instructions[3].a, 9);
	assert.ok(allocated.maxStack < 16, 'unrelated registers can still move');
});

test('the linked System constructor is reached by a direct JAL', () => {
	const instructions = body(system);
	const jump = instructions.find(instruction => instruction.op === OpCode.JAL);
	assert.ok(jump);
	assert.equal(jump.pc + (jump.sbx + 1) * INSTRUCTION_BYTES, constructorPc);
	assert.ok(instructions.every(instruction => instruction.op !== OpCode.SVC));
});

test('an unlinked constructor is a compiler diagnostic instead of a supervisor fallback', () => {
	const entrySource = 'return {}';
	for (const programDomain of ['system', 'cart'] as const) {
		assert.throws(() => compileLuaChunkToProgram(parseLuaChunk(entrySource), [], { entrySource, programDomain }),
			/Table construction requires a linked BIOS software entry\./);
	}
});

test('assignment without a linked guest routine cannot emit a native table opcode', () => {
	for (const store of ['target.field = 1', 'target[2] = 1', 'target[key] = 1']) {
		const entrySource = 'local target, key = ...\n' + store;
		assert.throws(() => compileLuaChunkToProgram(parseLuaChunk(entrySource), [], { entrySource, programDomain: 'cart',
			biosFunctions: imports.functions.filter(entry => entry.path !== 'kernel/bios_table_store') }),
			/Table assignment requires a linked BIOS software entry\./);
	}
});

test('a managed export named assign does not provide the physical table-store ABI', () => {
	const entrySource = 'local target = ...; target.field = 1';
	for (const optLevel of [0, 3] as const) {
		assert.throws(() => compileLuaChunkToProgram(parseLuaChunk(entrySource), [], {
			entrySource, programDomain: 'cart', optLevel,
			biosFunctions: imports.functions.filter(entry => entry.path !== 'kernel/bios_table_store'),
			linkedStaticExports: [{ path: 'kernel/bios_table_store', exportPathKey: 'assign' }],
		}), /Table assignment requires a linked BIOS software entry\./);
	}
});

test('static fixed modules may not construct a managed Table', () => {
	const moduleSource = 'module<const>\nlocal make<const> = function() return {} end\nreturn {make = make}';
	const entry = 'halt_until_irq';
	assert.throws(() => compileLuaChunkToProgram(parseLuaChunk(entry), [
		{ path: 'static', source: moduleSource, chunk: parseLuaChunk(moduleSource, 'static.lua') },
	], { entrySource: entry, preloadModules: ['static'], programDomain: 'system' }),
	/Static function export.*cannot construct a Table/);
});

test('literal capacities travel as argument words rather than instruction fields', () => {
	const explicit = compileConstructorCart(`return {${'0,'.repeat(513)}}`, 'constructor-capacity.lua');
	const code = body(explicit);
	assert.deepEqual(tableCapacities(code, tableWindow(code, callsTo(explicit, code, constructorPc)[0])), [513, 0]);
	assert.throws(() => compileConstructorCart(`return {${'0,'.repeat(MAX_EXT_REGISTER_BC + 1)}}`, 'constructor-overflow.lua'),
		/constructor capacity exceeds 32767 slots/);
});

test('inlining rebases the complete constructor window without changing its width', () => {
	const image = compileConstructorCart(`
local function make(v) return {v} end
local kept = 17
local t = make(kept)
return kept, t
`, 'constructor-inline.lua', 3);
	const instructions = body(image);
	const [site] = callsTo(image, instructions, constructorPc);
	const window = tableWindow(instructions, site);
	assert.equal(callsTo(image, instructions, assignmentPc).length, 0, 'fresh array slot is initialized inline');
	assert.ok(window.base > 0, 'the inlined constructor preserves the outer register prefix');
	assert.deepEqual(tableCapacities(instructions, window), [1, 0]);
});

const wideLocals = Array.from({ length: 4100 }, (_, index) => `v${index}`).join(',');

test('a constructor above 4100 locals admits the linked window and reads its result pair', () => {
	for (const opt of [0, 2, 3] as const) {
		const image = compileConstructorCart(`local ${wideLocals}\nreturn {0,1,0,1,0; x=1,y=0,z=1}`, 'high-table.lua', opt);
		const { maxStack } = image.layout.functions[image.symbols.metadata.functionDisplayNames.indexOf('entry')];
		const instructions = body(image);
		const [site] = callsTo(image, instructions, constructorPc);
		const { base } = tableWindow(instructions, site);
		assert.ok(base >= 4100);
		assert.ok(maxStack >= base + constructorWidth);
		const result = instructions[site + 2];
		assert.deepEqual([result.op, result.a, result.b, result.c],
			[OpCode.LOAD_MEM, base, base, MemoryAccessKind.Value]);
	}
});

const highAssignment = rom.add(`
local selected = {}
local result = 0
local receiver = setmetatable(selected, {__newindex = function(target, key, value)
	if target == selected and key == 2 and blua32.tag(key) == ${ValueTag.Float} then
		result = value
	end
end})
local key, value = 2.0, 57
local ${wideLocals}
local high_receiver = receiver
high_receiver[key] = value
return result
`);

test('table assignment forwards its original key representation and value', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(highAssignment)), [valueInteger(57)]);
});

test('the high Integer encoding uses the top ABC register and remains one skip target', () => {
	const register = MAX_EXT_REGISTER_A;
	const encoding = encodeWideIntegerLoad(register, MIN_SIGNED_BX, true);
	const enter = decodeBlua32InstructionAtPc(encoding, 0, 0);
	const bypass = decodeBlua32InstructionAtPc(encoding, 0, INSTRUCTION_BYTES);
	assert.deepEqual([enter.op, bypass.op], [OpCode.JMP, OpCode.JMP]);
	assert.equal(enter.pc + (enter.sbx + 1) * INSTRUCTION_BYTES, 2 * INSTRUCTION_BYTES);
	assert.equal(bypass.pc + (bypass.sbx + 1) * INSTRUCTION_BYTES, encoding.byteLength);
	for (let pc = 2 * INSTRUCTION_BYTES; pc < encoding.byteLength;) {
		const instruction = decodeBlua32InstructionAtPc(encoding, 0, pc);
		assert.equal(instruction.a, register);
		pc = instruction.pc + INSTRUCTION_BYTES;
	}
});
