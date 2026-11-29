import { readStockClosureBinding } from '../../../toolchain/ts/firmware/stock_closure';
import { GC_COLOR_MASK, GC_COLOR_OFFSET, StockTableField } from '../../../toolchain/ts/firmware/stock_object_layout';
import { inspectStockTableBorder } from '../../../toolchain/ts/firmware/stock_table_border';
import { nativeHeapReference } from '../../helpers/native_heap/reference';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { CLOSURE_PROTOTYPE_ADDRESS } from '../../../toolchain/ts/firmware/stock_closure';
import { valueBool, valueInteger, valueNil, valuePayload, valueTag, ValueTag } from '../../../machine/ts/machine/cpu/value';
import { RamHistory } from '../../../machine/ts/machine/runtime/history/ram_history';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import {
	applyRuntimeCheckpointState, applyRuntimeSaveState, captureRuntimeCheckpointState, captureRuntimeSaveState, RuntimeRestoreOrigin,
} from '../../../machine/ts/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, BLUA32_FUNCTION_FLAGS_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET, BLUA32_FUNCTION_NUM_PARAMS_OFFSET, BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
	BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
} from '../../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES, RegisterJumpMode } from '../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { MemoryAccessKind } from '../../../machine/ts/spec/blua32/memory_access_kind';
import { CART_ROM_BASE, DYNAMIC_RAM_BASE, RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { blua32SourceRangeAtPc } from '../../../toolchain/ts/rompack/blua32_symbols';
import { cartridgeSlots } from '../../helpers/cartridge';
import { compileCartlibProgram } from '../../helpers/cartlib_cpu';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };
const body = `
local key = 7
local advance = function() key = 9 return 41, 42 end
local t = {tag = 81}
t = { [key] = advance(), [t.tag] = 17, label -- field-name lookahead
	= 67; ['label'] = 78, 31, nil, 32, advance(), }
local wrap = function(...) return {...} end
local nested = {child = wrap(21, 22), flag = false}
return t[7], t[9], t[81], t.label, t[1], t[2], t[3], t[4], t[5],
	nested.child[1], nested.child[2], nested.flag, {}
`;
const expected = [
	valueInteger(41), valueNil(), valueInteger(17), valueInteger(78),
	valueInteger(31), valueNil(), valueInteger(32), valueInteger(41), valueNil(),
	valueInteger(21), valueNil(), valueBool(false),
];
const source = `
bss store_phase: word
local aot = function() ${body} end
local actual = assert(load([=[${body}]=]))
local compiled, dynamic = table.pack(aot()), table.pack(actual())
assert(compiled.n == 13 and dynamic.n == 13)
for index = 1, 12 do
	assert(compiled[index] == dynamic[index])
end
assert(next(compiled[13]) == nil and next(dynamic[13]) == nil)
local mixed = {false, nil, 3.5, named = true}
local k, v = next(mixed)
assert(k == 1 and v == false)
k, v = next(mixed, k)
assert(k == 3 and v == 3.5)
mixed[k] = nil
k, v = next(mixed, k)
assert(k == 'named' and v == true and next(mixed, k) == nil)
local fixed = assert(load("return function(t) t[false]=13; t[true]=nil; t[0]=19; t[1.5]=23; t[2.0]=29; t[-2.0]=31 end"))()
local fixed_table = {1,2,[false]=1,[true]=2,[0]=3,[1.5]=4,[-2]=5}
fixed(fixed_table)
assert(fixed_table[false]==13 and fixed_table[true]==nil and fixed_table[0]==19)
assert(fixed_table[1.5]==23 and fixed_table[2]==29 and fixed_table[-2]==31)
local seen = {}
fixed(setmetatable({}, {__newindex = function(_, k, v) seen[k] = blua32.tag(k) end}))
assert(seen[2] == blua32.tag(2.0) and seen[-2] == blua32.tag(-2.0))
local make_list = assert(load('return function(f, ref) return {[1]=19, f(), ref, false} end'))()
local ref = {}
local list = make_list(function() collectgarbage('collect'); return nil end, ref)
assert(list[1] == nil and list[2] == ref and list[3] == false)
local keyed = assert(load('return function(k,v) return {11,22,[1]=33,[k]=v} end'))()
assert(keyed(2,ref)[2] == ref and keyed(1,nil)[1] == nil)
assert(keyed(0,15)[0] == 15 and keyed('named',false).named == false)
local make_wide = assert(load('return {${'0,'.repeat(255)}19,23,${'0,'.repeat(255)}31,77, label=88}'))
local wide = make_wide()
-- Put the store scratch above r63: displaced words need a WIDE prefix
-- there, including the conditionally skipped length update.
local change = assert(load('return function(t,k,v,${Array.from({ length: 64 }, (_, i) => `p${i}`).join(',')}) t[k] = v end'))()
local flags = {[false]=1,[true]=2,[0]=3,[-1234567]=4,[1.5]=5,[pcall]=6,[error]=7}
local identities = {{},change,coroutine.create(change)}
local registries = {}
for i=1,3 do registries[i] = {[identities[i]]=1} end
*store_phase = 1
for i=1,3 do
	local t,k = registries[i],identities[i]
	change(t,k,23)
	assert(t[k] == 23)
	change(t,k,nil)
	assert(t[k] == nil and next(t,k) == nil)
end
change(flags,1.5,77)
change(flags,error,79)
assert(flags[error] == 79)
change(flags,error,nil)
assert(flags[error] == nil)
change(flags,pcall,78)
assert(flags[1.5] == 77 and flags[pcall] == 78)
change(flags,1.5,nil)
change(flags,pcall,nil)
assert(flags[1.5] == nil and flags[pcall] == nil)
change(flags,0,51)
change(flags,-1234567,nil)
assert(flags[0] == 51 and flags[-1234567] == nil)
local color<const>: *u8 = blua32.payload(flags) + ${GC_COLOR_OFFSET}
local previous_color = *color
assert(blua32.tag(error) == ${ValueTag.BuiltinFunction} and blua32.tag(pcall) == ${ValueTag.CodeFunction})
*color = previous_color | ${GC_COLOR_MASK}
change(flags,false,pcall)
assert(flags[false] == pcall)
change(flags,false,error)
assert(flags[false] == error)
*color = previous_color
change(flags,false,41)
change(flags,true,nil)
*store_phase = 2
change(flags,true,42)
*store_phase = 0
change(flags,true,nil)
assert(flags[false] == 41 and flags[true] == nil)
local alias = {10,20}
change(alias,2.0,nil)
assert(alias[2] == nil and #alias == 1)
local array = {10,20}
change(array,2,42)
assert(array[2] == 42 and #array == 2)
change(array,2,true)
assert(array[2] == true and #array == 2)
change(array,2,nil)
assert(array[2] == nil and #array == 1)
change(array,2,false)
assert(array[2] == false and #array == 2)
-- A known nil retracts the frontier; false is a live value and advances it.
local frontier = assert(load('return function(t) t[2]=nil; local n=#t; t[2]=false; return n,#t end'))()
local removed, filled = frontier(array)
assert(removed == 1 and filled == 2 and array[2] == false)
-- Exercise both link widths in the code emitted by load(). Choose a real
-- displaced node, not a key whose hash merely might collide.
local function change_displaced(count)
	local t = {}
	local keys = {}
	for i = 1, count do
		local k = 'collision' .. i
		keys[i] = k
		t[k] = i
	end
	local header<const> = blua32.payload(t)
	local capacity<const>: *word = header + ${StockTableField.HashCapacity}
	local backing<const>: *word = header + ${StockTableField.HashStorage}
	local cap = *capacity
	assert((cap <= 128) == (count <= 128))
	local words<const>: *word = *backing
	for i = 1, count do
		local k = keys[i]
		local id = blua32.payload(k)
		if words[(id >> 3) & (cap - 1)] ~= id then
			change(t,k,901)
			assert(t[k] == 901)
			return
		end
	end
	error('fixture needs a displaced node')
end
local erase_fields = assert(load('return function(t, v) t.ordinary = v; t.__newindex = nil end'))()
local remove_key = assert(load('return function(t,k) t[k] = nil end'))()
remove_key({}, 'unallocated')
for _, n in ipairs({4, 75, 150}) do
	local t = {ordinary=41,__newindex=function() error('retired') end}
	for i=1,n do t[-i]=i end
	local header = blua32.payload(t)
	local cap<const>: *word = header + ${StockTableField.HashCapacity}
	local storage<const>: *word = header + ${StockTableField.HashStorage}
	local absent<const>: *u8 = header + ${StockTableField.NewIndexAbsent}
	local live<const>: *word = *storage + *cap * (*cap <= 128 and 11 or 14)
	assert(*absent == 0)
	change(t,'ordinary',nil)
	assert(*absent == 0 and (*cap <= 64 or *live == n + 1))
	remove_key(t,'__newindex')
	remove_key(t,'__newindex')
	change(t,'missing',nil)
	assert(*absent == 1 and (*cap <= 64 or *live == n))
	t.ordinary = 10
	t.__newindex = 20
	erase_fields(t,nil)
	assert(*absent == 1 and (*cap <= 64 or *live == n))
	assert(t.ordinary == nil and t.__newindex == nil)
	local receiver = setmetatable({},t)
	receiver.new = 10
	assert(receiver.new == 10)
end
change_displaced(16)
change_displaced(150)
local seen_miss = 0
local with_meta = setmetatable({3, known=4}, {__newindex=function() seen_miss = seen_miss + 1 end})
change(with_meta,1,5)
change(with_meta,'known',6)
change(with_meta,'known',nil)
change(with_meta,'known',nil)
change(with_meta,1,nil)
change(with_meta,1,nil)
assert(with_meta.known == nil and with_meta[1] == nil and seen_miss == 2)
change(array,'outside',array)
assert(array.outside == array)
local own = setmetatable({false, [false]=41, label=9}, {__index=function() return 88 end})
assert(rawget(own, 1.0) == false and rawget(own, false) == 41 and rawget(own, 'label') == 9)
assert(rawget(own, nil) == nil and rawget(own, blua32.float_from_bits(0x7fa12345)) == nil and rawget(own, 'missing') == nil and not pcall(rawget, own))
local meta = {}
local subject = {}
assert(getmetatable(subject) == nil and getmetatable(setmetatable(subject, meta)) == meta)
assert(not pcall(getmetatable, false) and not pcall(getmetatable))
local lookup = assert(load('return function(t,k) return t[k] end'))()
local via = {}
local child = setmetatable({}, {__index=via})
setmetatable(via, {__index=function(r,k) assert(r == via); return k, false end})
assert(lookup(child,'inherited') == 'inherited' and lookup(own, false) == 41)
local float_key = setmetatable({}, {__index=function(_,k) return blua32.tag(k) end})
assert(float_key[2.0] == blua32.tag(2.0))
assert(assert(load('return function(t) return t[2.0] end'))()(float_key) == blua32.tag(2.0))
local method = assert(load('return function(t) return t:sum(4) end'))()
local instance = setmetatable({base=11}, {__index={sum=function(self,n) return self.base + n end}})
assert(method(instance) == 15)
local cycle = {}
setmetatable(cycle, {__index=cycle})
assert(not pcall(lookup, cycle, 7))
local observed = 0
local sized = setmetatable({}, {__len = function(a,b)
	assert(a == b)
	observed = observed + 1
	return 8, 99
end})
table.insert(sized, 83)
assert(sized[9] == 83 and observed == 1)
local dynamic_length = assert(load('return function(x) return #x end'))()
assert(dynamic_length(sized) == 8 and observed == 2)
assert(dynamic_length('abc') == 3 and dynamic_length({11, 12}) == 2)
local dense = {11, false}
assert(#dense == 2 and dynamic_length(dense) == 2 and dynamic_length({}) == 0)
dense[2] = nil
assert(dynamic_length(dense) == 1)
dense[2] = false
assert(dynamic_length(dense) == 2)
local sparse = {}
for bit = 30, 0, -1 do sparse[1 << bit] = false end
assert(#sparse == 1 << 30)
sparse = {}
for bit = 30, 0, -1 do sparse[1 << bit] = false end
sparse[0x7fffffff] = false
assert(dynamic_length(sparse) == 0x7fffffff)
sparse[0x7fffffff] = nil
local border = #sparse
assert(sparse[border] ~= nil and sparse[border + 1] == nil)
assert(not pcall(dynamic_length, false))
local contiguous = {12, 13, 14}
table.insert(contiguous, 15)
assert(table.remove(contiguous) == 15 and table.remove(contiguous) == 14)
local seen = 0
local record = { [1]=3, [3]=7, [false]=11, flag=13, [array]=17 }
for k,v in pairs(record) do
	seen = seen + v
	record[k] = nil
end
assert(seen == 51 and next(record) == nil)
local root = assert(load([=[
return function(value)
	local advance = false
	local read = function() return value, advance end
	advance = function(step) value = value + step; return value end
	return advance, read
end
]=]))
local make = root()
local add_a, read_a = make(3)
local add_b, read_b = make(30)
local a, captured_a = read_a()
local b, captured_b = read_b()
assert(a == 3 and b == 30 and captured_a == add_a and captured_b == add_b and captured_a ~= captured_b)
assert(add_a(4) == 7 and read_a() == 7 and read_b() == 30)
assert(add_b(5) == 35 and read_a() == 7 and read_b() == 35)
local holes = assert(load('return {nil, nil, nil}, {0, -7, false, false, true, 11, nil, nil, 23, nil, 1.5, -2.25, 100000000}'))
local empty_list, numbers = holes()
assert(next(empty_list) == nil and numbers[7] == nil and numbers[8] == nil and numbers[9] == 23 and numbers[10] == nil
	and #numbers == 6 and numbers[1] == 0 and numbers[2] == -7 and numbers[3] == false
	and numbers[11] == 1.5 and numbers[12] == -2.25 and numbers[13] == 100000000
	and numbers[4] == false and numbers[5] == true and numbers[6] == 11)
local mixed = assert(load('return {nil, nil, 9, [4] = 17, nil}'))()
assert(mixed[3] == 9 and mixed[4] == nil)
return wide, root, make, holes, lookup, actual()
`;

test('stock load lowers constructors and captured functions with TS/native parity', t => {
	const output = mkdtempSync(join(tmpdir(), 'bmsx-load-constructor-'));
	t.after(() => rmSync(output, { recursive: true, force: true }));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	const { images } = compileCartlibProgram(source, { optLevel: 3 });
	const { systemImage } = images;
	for (const image of [systemImage, images.cartImage]) {
		for (const fn of image.functions) {
			for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount;) {
				const op = decodeBlua32InstructionAtPc(image.textBytes, image.header.textAddress, pc);
				assert.ok(op.op !== OpCode.GETT && op.op !== OpCode.GETI && op.op !== OpCode.GETFIELD && op.op !== OpCode.RESERVED_3E && op.op !== OpCode.RESERVED_21);
				pc = op.pc + INSTRUCTION_BYTES;
			}
		}
	}
	const target = images.systemBiosImports.functions.find(symbol => symbol.path === 'kernel/bios_create_table'
		&& symbol.exportPathKey === 'construct');
	assert.ok(target?.codeAddress !== undefined);
	const receiver = systemImage.functions.find(fn => fn.codeAddress === target.codeAddress);
	assert.ok(receiver);
	let calls = 0, returns = 0;
	for (let pc = receiver.codeAddress; pc < receiver.codeAddress + receiver.codeByteCount;) {
		const op = decodeBlua32InstructionAtPc(systemImage.textBytes, systemImage.header.textAddress, pc);
		assert.notEqual(op.op, OpCode.CALL);
		assert.notEqual(op.op, OpCode.RET);
		if (op.op === OpCode.JAL || op.op === OpCode.JREG && op.c === RegisterJumpMode.Link) ++calls;
		if (op.op === OpCode.JREG && op.c === RegisterJumpMode.Jump) ++returns;
		pc = op.pc + INSTRUCTION_BYTES;
	}
	assert.ok(calls > 0 && returns > 0, 'the actual constructor handler calls and returns via ordinary jumps');
	const system = join(output, 'system.rom'), cart = join(output, 'cart.rom'), trace = join(output, 'trace');
	writeFileSync(system, images.systemRomBytes);
	writeFileSync(cart, images.cartRomBytes);
	const runtime = new Runtime({ systemRomBytes: images.systemRomBytes,
		cartridgeSlots: cartridgeSlots(images.cartRomBytes), machineModel: PSX_MACHINE_SPEC }, input);
	runtime.boot();
	const { cpu, memory, scheduler } = runtime.machine;
	const phase = images.cartSymbols.metadata.staticScopes.declarations.find(symbol => symbol.name === 'store_phase')!.address!;
	const assign = images.systemBiosImports.functions.find(symbol => symbol.path === 'kernel/bios_table_store')!.codeAddress;
	const assignments = [0, 0, 0];
	cpu.setExecutionHook((_domain, pc) => {
		if (pc === assign) ++assignments[memory.readRamRecordWord(phase)];
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	const commands: string[] = [], rows: string[] = [];
	let result = RunResult.Yielded;
	const cycles = 20_000;
	// Lexing and compiling the 514-field literal include ordinary firmware
	// calls for the compiler's own table writes.
	for (let grant = 0; result !== RunResult.Halted && grant < 6_144; ++grant) {
		result = scheduler.runCpuSlice(0, cycles, undefined, CpuRunKind.Scheduled);
		commands.push(`E ${cycles}`);
		rows.push(`${result} ${cycles - cpu.instructionBudgetRemaining} ${memory.ramBusEnd()} ${cpu.activeCartridgeSlot()}`);
	}
	cpu.setExecutionHook(null, 0, 0);
	assert.deepEqual(assignments.slice(1), [0, 1], 'load(): overwrite and deletion stay in RAM code; reinsertion calls assign once');
	const epc = cpu.readEpcWord();
	const { systemSymbols, cartSymbols, cartImage } = images;
	const faultSource = epc >= CART_ROM_BASE ? blua32SourceRangeAtPc(cartSymbols, cartImage.header.textAddress, epc)
		: blua32SourceRangeAtPc(systemSymbols, systemImage.header.textAddress, epc);
	assert.equal(result, RunResult.Halted,
		`cause=${cpu.readCauseWord()}, fault=${cpu.readLuaFaultReasonWord()}, EPC=${epc.toString(16)} ${JSON.stringify(faultSource)}`);
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	assert.equal(cpu.readLuaFaultReasonWord(), 0);
	const values = runtime.readCompletionValues();
	assert.equal(values.length, 18);
	assert.deepEqual(values.slice(5, -1), expected);
	assert.equal(valueTag(values[0]), ValueTag.Table);
	assert.equal(valueTag(values[17]), ValueTag.Table);
	const lookupProto = memory.readRamRecordWord(valuePayload(values[4]) + CLOSURE_PROTOTYPE_ADDRESS);
	const first = memory.readRamRecordWord(lookupProto + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
	const end = first + memory.readRamRecordWord(lookupProto + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
	const indexEntry = images.systemBiosImports.functions.find(symbol => symbol.softwareLinkSymbol === 'index_table')!;
	let indexCalls = 0, previous: ReturnType<typeof decodeBlua32InstructionAtPc> | undefined;
	for (let pc = first; pc < end;) {
		const op = decodeBlua32InstructionAtPc(memory.ramData(), RAM_BASE, pc);
		assert.ok(![OpCode.GETT, OpCode.GETFIELD, OpCode.GETI, OpCode.SELF, OpCode.SVC].includes(op.op));
		if (op.op === OpCode.JREG && op.c === RegisterJumpMode.Link &&
			previous?.op === OpCode.KSMI && previous.sbx === indexEntry.codeAddress) ++indexCalls;
		previous = op;
		pc = op.pc + INSTRUCTION_BYTES;
	}
	assert.equal(indexCalls, 1);
	const holesProto = memory.readRamRecordWord(valuePayload(values[3]) + CLOSURE_PROTOTYPE_ADDRESS);
	const holesPc = memory.readRamRecordWord(holesProto + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
	const holesEnd = holesPc + memory.readRamRecordWord(holesProto + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
	const constructEntry = images.systemBiosImports.functions.find(symbol => symbol.softwareLinkSymbol === 'construct_table')!;
	let holeCalls = 0, listTagWrites = 0, reachedConstructor = false;
	previous = undefined;
	for (let pc = holesPc; pc < holesEnd;) {
		const op = decodeBlua32InstructionAtPc(memory.ramData(), RAM_BASE, pc);
		if (op.op === OpCode.JREG && op.c === RegisterJumpMode.Link && previous?.op === OpCode.KSMI
			&& previous.sbx === constructEntry.codeAddress) reachedConstructor = true;
		if (reachedConstructor && (op.op === OpCode.JREG && op.c === RegisterJumpMode.Link || op.op === OpCode.JAL || op.op === OpCode.CALL)) ++holeCalls;
		previous = op;
		if (op.op === OpCode.STORE_MEM && op.c === MemoryAccessKind.U8) ++listTagWrites;
		pc = op.pc + INSTRUCTION_BYTES;
	}
	assert.equal(listTagWrites, 10, 'only the ten non-nil fields initialize a tag');
	assert.equal(holeCalls, 2, 'the two literal lists call only their constructors, never table assignment');
	const binder = images.systemBiosImports.functions.find(symbol => symbol.path === 'kernel/function_binding');
	assert.ok(binder?.codeAddress !== undefined);
	for (const [closure, bindCount] of [[values[1], 1], [values[2], 2]] as const) {
		assert.equal(valueTag(closure), ValueTag.Closure);
		const proto = memory.readRamRecordWord(valuePayload(closure) + CLOSURE_PROTOTYPE_ADDRESS);
		const first = memory.readRamRecordWord(proto + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
		const end = first + memory.readRamRecordWord(proto + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
		let bindings = 0;
		let previous: ReturnType<typeof decodeBlua32InstructionAtPc> | undefined;
		for (let pc = first; pc < end;) {
			const instruction = decodeBlua32InstructionAtPc(memory.ramData(), RAM_BASE, pc);
			assert.notEqual(instruction.op, OpCode.SVC);
			if (instruction.op === OpCode.JREG && instruction.c === RegisterJumpMode.Link
				&& previous?.op === OpCode.KSMI && previous.sbx === binder.codeAddress) {
				bindings += 1;
			}
			previous = instruction;
			pc = instruction.pc + INSTRUCTION_BYTES;
		}
		assert.equal(bindings, bindCount);
	}
	const wide = valuePayload(values[0]), empty = valuePayload(values[17]), tables = nativeHeapReference(cpu).gc.tables;
	const hint = tables.lengthHint(wide);
	assert.equal(inspectStockTableBorder(tables, wide), 514);
	assert.equal(tables.lengthHint(wide), hint);
	assert.equal(tables.arrayCapacity(wide), 514);
	assert.equal(tables.hashSize(wide), 1);
	for (const [index, word] of [[255, 0], [256, 19], [257, 23], [512, 0], [513, 31]])
		assert.equal(tables.getInteger(wide, index), valueInteger(word));
	assert.equal(tables.getInteger(wide, 514), valueInteger(77));
	assert.equal(tables.getStringKey(wide, nativeHeapReference(cpu).stringPool.find('label')!), valueInteger(88));
	assert.equal(tables.arrayCapacity(empty), 0);
	assert.equal(tables.hashSize(empty), 0);
	commands.push('c');
	rows.push([values.length, ...values.flatMap(value => [valueTag(value), valuePayload(value)])].join(' '));
	writeFileSync(trace, commands.join('\n'));
	assert.deepEqual(execFileSync(native, [system, trace, '-', cart], { encoding: 'utf8' }).trimEnd().split('\n'), rows);
});

test('a RAM-compiled child closure resumes from the sampled code word on both cores', t => {
	const output = mkdtempSync(join(tmpdir(), 'bmsx-ram-binding-replay-'));
	t.after(() => rmSync(output, { recursive: true, force: true }));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	const { images } = compileCartlibProgram(`
local build<const> = assert(load([=[
local saved = 31
return function(step)
	return saved + step, blua32.payload(blua32.float_from_bits(0xff812345))
end
]=]))
local add<const> = build()
local sum<const>, raw<const> = add(5)
return sum, add, raw, blua32.payload(false)
`, { optLevel: 3 });
	const system = join(output, 'system.rom'), cart = join(output, 'cart.rom'), trace = join(output, 'trace');
	const seed = join(output, 'seed.state'), tsState = join(output, 'ts-mid.state'), cppState = join(output, 'cpp-mid.state');
	writeFileSync(system, images.systemRomBytes);
	writeFileSync(cart, images.cartRomBytes);
	const runtime = new Runtime({ systemRomBytes: images.systemRomBytes,
		cartridgeSlots: cartridgeSlots(images.cartRomBytes), machineModel: PSX_MACHINE_SPEC }, input);
	runtime.boot();
	const { cpu, memory, scheduler } = runtime.machine;
	const binder = images.systemBiosImports.functions.find(symbol => symbol.path === 'kernel/function_binding');
	assert.ok(binder?.codeAddress !== undefined);
	cpu.setExecutionHook((_domain, pc) => {
		// The loader itself is in System ROM. Target the subsequent raw
		// call emitted in RAM by the running compiler for the child closure.
		return pc === binder.codeAddress && cpu.activeThread.currentFrame!.functionAddress >= DYNAMIC_RAM_BASE;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	let result = RunResult.Yielded;
	for (let grant = 0; grant < 1000 && result === RunResult.Yielded; ++grant)
		result = scheduler.runCpuSlice(0, 20_000, undefined, CpuRunKind.Scheduled);
	cpu.setExecutionHook(null, 0, 0);
	assert.equal(result, RunResult.ExecutionStopped);

	assert.equal(cpu.fixedInterruptActive(), false);
	const frame = cpu.activeThread.currentFrame!, owner = cpu.activeThread.address, depth = cpu.getFrameDepth();
	const linkSlot = frame.registerStackBase, link = frame.registers.get(0);
	const issue = decodeBlua32InstructionAtPc(memory.ramData(), RAM_BASE, valuePayload(link) - INSTRUCTION_BYTES);
	assert.equal(issue.op, OpCode.JREG);
	assert.equal(issue.c, RegisterJumpMode.Link);
	const prototype = valuePayload(frame.registers.get(1));
	assert.ok(prototype >= DYNAMIC_RAM_BASE);
	const fields = [BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_NUM_PARAMS_OFFSET, BLUA32_FUNCTION_MAX_STACK_OFFSET,
		BLUA32_FUNCTION_FLAGS_OFFSET, BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET, BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET]
		.map(offset => prototype + offset);
	const code = memory.readRamRecordWord(fields[0]);
	assert.ok(code >= DYNAMIC_RAM_BASE);
	const reads: number[] = [];
	const read = memory.readMappedBusU32LE.bind(memory);
	t.mock.method(memory, 'readMappedBusU32LE', (...args: Parameters<typeof read>) => {
		if (fields.includes(args[0])) reads.push(args[0]);
		return read(...args);
	});

	const commands: string[] = [], rows: string[] = [];
	function grant(cycles: number) {
		const run = scheduler.runCpuSlice(0, cycles, undefined, CpuRunKind.Scheduled);
		commands.push(`E ${cycles}`);
		rows.push(`${run} ${cycles - cpu.instructionBudgetRemaining} ${memory.ramBusEnd()} ${cpu.activeCartridgeSlot()}`);
		return run;
	}
	writeFileSync(seed, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
	for (let step = 0; step < 1024 && reads.length === 0; ++step)
		assert.equal(grant(1), RunResult.Yielded);
	assert.deepEqual(reads, fields.slice(0, 1));
	assert.equal(cpu.fixedInterruptActive(), false);
	assert.equal(cpu.activeThread.address, owner);
	assert.equal(cpu.getFrameDepth(), depth);
	assert.equal(cpu.activeThread.stackRegisters.get(linkSlot), link, 'no closure is published after only the first read');
	commands.push('P');
	rows.push(`${cpu.getFrameDepth()} ${cpu.readFramePc(cpu.getFrameDepth() - 1)}`);
	writeFileSync(tsState, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
	const history = new RamHistory();
	history.start(memory);
	const pages = history.capture(memory, null), checkpoint = captureRuntimeCheckpointState(runtime);
	const prefix = commands.splice(0), prefixRows = rows.splice(0);

	function finish() {
		assert.equal(memory.readRamRecordWord(fields[0]), code, 'the snapshot restored the unmodified prototype');
		// If the BIOS rereads this field (even after restore), it will reject
		// the code address. The sampled word belongs to live firmware state.
		memory.writeMappedWord(fields[0], 0);
		commands.push(`O ${fields[0]} 0`);
		let run = RunResult.Yielded;
		for (let step = 0; step < 32 && run === RunResult.Yielded; ++step) run = grant(4096);
		assert.equal(run, RunResult.Halted);
		assert.equal(cpu.captureRuntimeState().hardHalted, false);
		assert.equal(cpu.readLuaFaultReasonWord(), 0);
		assert.deepEqual(reads, fields);
		const values = runtime.readCompletionValues();
		assert.equal(values.length, 4);
		assert.equal(values[0], valueInteger(36));
		assert.equal(valueTag(values[1]), ValueTag.Closure);
		assert.equal(readStockClosureBinding(cpu.memory, valuePayload(values[1])).codeAddress, code);
		assert.deepEqual(values.slice(2), [valueInteger(0xff812345), valueInteger(0)]);
		commands.push('c');
		rows.push([values.length, ...values.flatMap(value => [valueTag(value), valuePayload(value)])].join(' '));
	}
	finish();
	const tail = commands.splice(0), tailRows = rows.splice(0);
	function replay(state: string, script: readonly string[]) {
		writeFileSync(trace, script.join('\n'));
		return execFileSync(native, [system, trace, state, cart], { encoding: 'utf8' }).trimEnd().split('\n');
	}
	assert.deepEqual(replay(seed, ['X', ...prefix, `x ${cppState}`, 'l', 's', ...tail, 'u', ...tail]),
		[...prefixRows, ...tailRows, ...tailRows], 'the production C++ core reaches the same checkpoint and rewinds the same write');
	assert.deepEqual(replay(tsState, ['X', ...tail]), tailRows, 'the TS checkpoint runs on the production C++ core');
	history.restore(memory, history.capture(memory, pages), pages);
	applyRuntimeCheckpointState(runtime, checkpoint, RuntimeRestoreOrigin.HistorySeek);
	reads.length = 1;
	finish();
	assert.deepEqual(commands.splice(0), tail);
	assert.deepEqual(rows.splice(0), tailRows, 'the TS machine rewinds both execution and the prototype write');
	applyRuntimeSaveState(runtime, decodeRuntimeSaveState(readFileSync(cppState), PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes));
	reads.length = 1;
	finish();
	assert.deepEqual(commands, tail);
	assert.deepEqual(rows, tailRows, 'the C++ checkpoint resumes identically on TS');
});
