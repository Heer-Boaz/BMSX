import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ValueTag, valueInteger } from '../../machine/ts/machine/cpu/value';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { INSTRUCTION_BYTES, MAX_EXT_REGISTER_A, MAX_EXT_REGISTER_BC, MIN_SIGNED_BX, RegisterJumpMode, ValueMoveKind, signExtend } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import type { Instruction, OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import { allocateFrameSlots } from '../../toolchain/ts/lua/compiler/optimizer/frame_slots';
import { computeMaxRegister, isPureInstruction } from '../../toolchain/ts/lua/compiler/optimizer/instructions';
import { collectInstructionDefs, collectInstructionUses } from '../../toolchain/ts/lua/compiler/optimizer/liveness';
import { encodeWideIntegerLoad, MAX_ABX_REGISTER_A } from '../../toolchain/ts/lua/compiler/wide_integer';
import { decodeBlua32InstructionAtPc, type DecodedInstruction } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import type { LinkedBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { linkTestCartBlua32, writeTestBlua32Rom } from '../helpers/blua32';
import { cartridgeSlots } from '../helpers/cartridge';
import { parseLuaChunk, runGuestToHalt } from '../helpers/cpu_test_harness';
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
const assignmentWidth = assignment.softwareWidth;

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
	const { codeAddress, codeByteCount, maxStack } = layout.functions[index];
	const result: DecodedInstruction[] = [];
	for (let pc = codeAddress; pc < codeAddress + codeByteCount;) {
		const decoded = decodeBlua32InstructionAtPc(layout.textBytes, layout.header.textAddress, pc);
		if (decoded.op === OpCode.CALL && decoded.b !== 0) assert.ok(decoded.a + decoded.b <= maxStack);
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

function fieldAssignments(image: LinkedCode, code: readonly DecodedInstruction[], tableRegister: number) {
	assert.ok(code.every(({ op }) => op !== OpCode.SETT && op !== OpCode.SETI && op !== OpCode.SETFIELD));
	return callsTo(image, code, assignmentPc).map(site => {
		const { base, end } = tableWindow(code, site);
		const [receiver, key, value, extra] = code.slice(end - 5, end);
		assert.deepEqual([receiver.a, key.a, value.a, extra.a], [base + 1, base + 2, base + 3, base + 4]);
		assert.deepEqual([receiver.op, receiver.b], [OpCode.MOV, tableRegister], 'each field updates the constructed receiver');
		assert.equal(key.op, OpCode.LOADK);
		assert.equal(value.op, OpCode.MOV);
		return { pc: code[site].pc, key: image.layout.constants[key.bx], valueRegister: value.b };
	});
}

const source = `
local function empty()
	return {}
end
local function hinted(v)
	local t = {}
	t[1] = v
	t.field = v
	return t
end
local function prepared(v)
	return {left = v.x, right = v.y}
end
local function effects(make)
	return {left = make(11), right = make(22)}
end
local function virtual(x, y)
	local t = {left = x, right = y}
	return t.left + t.right
end
return empty, hinted, prepared, effects, virtual
`;

for (const opt of [0, 2, 3] as const) {
	test(`ordinary BIOS construction preserves sizing and RHS sequencing at O${opt}`, () => {
		const image = compileConstructorCart(source, 'constructor-shapes.lua', opt);
		const empty = body(image, 'empty');
		const [emptySite] = callsTo(image, empty, constructorPc);
		const emptyWindow = tableWindow(empty, emptySite);
		assert.deepEqual(tableCapacities(empty, emptyWindow), [0, 0]);
		const firstReturn = empty.findIndex(instruction => instruction.op === OpCode.RET);
		assert.equal(empty[firstReturn].a, emptyWindow.base, 'a free suffix needs no result move');
		assert.ok(empty.slice(emptySite + 1, firstReturn).every(instruction =>
			instruction.op === OpCode.MOV && instruction.c === ValueMoveKind.SetTopImmediate));
		const hinted = body(image, 'hinted');
		assert.deepEqual(tableCapacities(hinted, tableWindow(hinted, callsTo(image, hinted, constructorPc)[0])), opt === 3 ? [1, 1] : [0, 0]);
		const virtual = body(image, 'virtual');
		assert.equal(callsTo(image, virtual, constructorPc).length, opt === 3 ? 0 : 1);
		if (opt === 3) {
			assert.deepEqual(virtual.map(instruction => instruction.op), [OpCode.ADD, OpCode.RET]);
			assert.deepEqual([virtual[0].b, virtual[0].c], [0, 1]);
		}

		const record = body(image, 'prepared');
		const [site] = callsTo(image, record, constructorPc);
		const window = tableWindow(record, site);
		assert.deepEqual(tableCapacities(record, window), [0, 2]);
		const index = imports.functions.find(entry => entry.path === 'kernel/table_read' && entry.exportPathKey === 'index');
		assert.ok(index?.codeAddress !== undefined);
		const reads = callsTo(image, record, index.codeAddress).map(site => {
			const test = record.slice(site + 1).find(row => row.op === OpCode.JMPIFNOT)!;
			const result = decodeBlua32InstructionAtPc(image.layout.textBytes, image.layout.header.textAddress, test.pc + (test.sbx + 1) * INSTRUCTION_BYTES);
			assert.equal(result.op, OpCode.MOV);
			return result;
		});
		const stores = fieldAssignments(image, record, window.base);
		assert.equal(reads.length, 2);
		assert.deepEqual(stores.map(store => store.key), ['left', 'right']);
		assert.deepEqual(reads.map(instruction => instruction.a), stores.map(store => store.valueRegister));
		assert.equal(reads.every(instruction => instruction.pc < record[site].pc), opt === 3);
		if (opt === 3) {
			assert.ok(reads.every(instruction => instruction.a < window.base), 'both prepared RHS roots remain live');
		}
		const effects = body(image, 'effects');
		const [allocation] = callsTo(image, effects, constructorPc);
		const effectWindow = tableWindow(effects, allocation);
		assert.deepEqual(tableCapacities(effects, effectWindow), [0, 2]);
		const calls = effects.filter(instruction => instruction.op === OpCode.CALL && instruction.c === 2);
		const writes = fieldAssignments(image, effects, effectWindow.base);
		assert.equal(calls.length, 2);
		assert.deepEqual(writes.map(store => store.key), ['left', 'right']);
		assert.deepEqual(calls.map(instruction => instruction.a), writes.map(store => store.valueRegister));
		assert.ok(effects[allocation].pc < calls[0].pc && calls[0].pc < writes[0].pc
			&& writes[0].pc < calls[1].pc && calls[1].pc < writes[1].pc);
	});
}

test('marked constructor IR is removable unlike ordinary calls, and preserves its argument prefix', () => {
	const instruction: Instruction = { op: OpCode.CALL, format: 'ABC', a: 9, b: 3, c: 2, rkMask: 0, target: null, tableConstructor: true };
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
	assert.ok(instructions.every(instruction => instruction.op !== OpCode.CALL && instruction.op !== OpCode.SVC));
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
		for (const programDomain of ['system', 'cart'] as const) {
			assert.throws(() => compileLuaChunkToProgram(parseLuaChunk(entrySource), [], { entrySource, programDomain }),
				/Table assignment requires a linked BIOS software entry\./);
		}
	}
});

test('a managed export named assign does not provide the physical table-store ABI', () => {
	const entrySource = 'local target = ...; target.field = 1';
	for (const optLevel of [0, 3] as const) {
		assert.throws(() => compileLuaChunkToProgram(parseLuaChunk(entrySource), [], {
			entrySource, programDomain: 'system', optLevel,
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

test('literal capacities travel as tagged Integer values rather than instruction fields', () => {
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
	assert.ok(instructions.slice(site + 1).some(row => row.op === OpCode.STORE_MEM));
	assert.ok(instructions.every(row => row.op !== OpCode.CALL));
	assert.ok(window.base > 0, 'the inlined constructor preserves the outer register prefix');
	assert.deepEqual(tableCapacities(instructions, window), [1, 0]);
});

const wideLocals = Array.from({ length: 4100 }, (_, index) => `v${index}`).join(',');

test('a constructor above 4100 locals uses the linked construction and assignment widths', () => {
	for (const opt of [0, 2, 3] as const) {
		const image = compileConstructorCart(`local ${wideLocals}\nreturn {0,1,0,1,0; x=1,y=0,z=1}`, 'high-table.lua', opt);
		const { maxStack } = image.layout.functions[image.symbols.metadata.functionDisplayNames.indexOf('entry')];
		const instructions = body(image);
		const { base, end } = tableWindow(instructions, callsTo(image, instructions, constructorPc)[0]);
		assert.equal(base, 4100);
		const writes = callsTo(image, instructions, assignmentPc);
		assert.equal(writes.length, 8);
		assert.equal(maxStack, Math.max(base + constructorWidth,
			...writes.map(site => tableWindow(instructions, site).base + assignmentWidth)));
		const initialized = instructions.findLastIndex((instruction, i) => i < end && instruction.op === OpCode.KNIL) + 1;
		assert.deepEqual(new Set(instructions.slice(initialized, end).map(instruction => instruction.a)), new Set([base + 1, base + 2]));
	}
});

test('an assignment above the ABx register limit forwards its original tagged key and value', () => {
	const image = linkManagedTestSystem(`
local set_meta<const> = require('kernel/set_metatable')
local selected = {}
local result = 0
local receiver = set_meta(selected, {__newindex = function(target, key, value)
	if target == selected and key == 2 and blua32.tag(key) == ${ValueTag.Float} then
		result = value
	end
end})
local key, value = 2.0, 57
local ${wideLocals}
local high_receiver = receiver
high_receiver[key] = value
return result
`, 0);
	const instructions = body(image);
	assert.ok(instructions.some(row => row.op === OpCode.EQ && row.b > MAX_ABX_REGISTER_A && row.c > MAX_ABX_REGISTER_A),
		'the actual high-lane method selection cannot use JMPIFNOT');
	const runtime = new Runtime({
		systemRomBytes: writeTestBlua32Rom(image), cartridgeSlots: cartridgeSlots(), machineModel: PSX_MACHINE_SPEC,
	}, { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} });
	runtime.boot();
	runGuestToHalt(runtime.machine.cpu, 4_194_304);
	assert.deepEqual(runtime.readCompletionValues(), [valueInteger(57)]);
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
