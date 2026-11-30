import { StringPool } from '../../../machine/ts/machine/cpu/string_pool';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { isRamStringId } from '../../../machine/ts/machine/cpu/string_pool';
import { ValueTag, valueBool, valueInteger, valuePayload, valueTag } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { executionDomainBit, SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { BLUA32_STRING_RECORD_ALIGNMENT_SHIFT } from '../../../machine/ts/spec/blua32/image_format';
import { ValueMoveKind } from '../../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { CART_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { GC_COLOR_MASK, GC_COLOR_OFFSET, StockTableField } from '../../../toolchain/ts/firmware/stock_object_layout';
import { compileLuaChunkToProgram } from '../../../toolchain/ts/lua/compiler';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { blua32SourceRangeAtPc } from '../../../toolchain/ts/rompack/blua32_symbols';
import { linkTestCartBlua32, writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { parseLuaChunk } from '../../helpers/cpu_test_harness';
import { linkManagedTestSystem, TEST_CART_TRANSFER_SOURCE } from '../../helpers/managed_system';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

const systemSource = `
local intern = require('string/from_bytes')
local entries<const> = require('bmsx/startup')
pcall = blua32.code_function(entries.protected_call)
next = require('kernel/table_next')
coroutine = {running = function() return require('kernel/current_thread').running() end}
rodata preexisting_string: u8[9] = {114, 97, 109, 95, 112, 114, 111, 98, 101}
string_home_seed = intern(preexisting_string, 9)
${TEST_CART_TRANSFER_SOURCE}
`;
const source = `
local rom_id<const>, ram_id<const> = blua32.payload('rom_probe'), blua32.payload('ram_probe')
local function names()
	return {'ram_probe','a','b','c','d','e','f','ram_probe'}
end
local function fields()
	return {a=3, b=false, ['ram_probe']='x', c=7, a=nil, d=1.5, e=1, f=0, a=9, c=nil}
end
local field1, field2 = fields(), fields()
field1.a = 30
if field2.a ~= 9 or field2.b ~= false or field2.c ~= nil or field2.d ~= 1.5 or field2.ram_probe ~= 'x' then return false end
local holes = {1, false, nil, 4, 5, nil, 7, 8, nil}
local sparse_header<const>: *word = blua32.payload(holes) + ${StockTableField.LengthHint}
if *sparse_header ~= 2 or holes[7] ~= 7 or holes[3] ~= nil then return false end
local first, second = names(), names()
first[1] = false
if second[1] ~= 'ram_probe' or blua32.payload(second[8]) ~= ram_id or #second ~= 8 or second[7] ~= 'f' then return false end
local rom, ram = {rom_probe = 21}, {ram_probe = 22}
local sink = {}
local meta = {__newindex=sink}
local rom_meta<const>: *word = blua32.payload(rom) + ${StockTableField.Metatable}
*rom_meta = blua32.payload(meta)
rom.rom_probe = 31 -- ROM-HOME
ram.ram_probe = 32 -- RAM-HOME
local rom_result<const>, ram_result<const> = rom.rom_probe, ram.ram_probe
local chosen = ram_result == 32 and 'ram_probe' or 'rom_probe'
ram[chosen] = 42 -- DYNAMIC
local dynamic_result<const> = ram.ram_probe
local array = {1, 2}
local i = dynamic_result - 40
local array_meta<const>: *word = blua32.payload(array) + ${StockTableField.Metatable}
*array_meta = blua32.payload(meta)
array[i] = 97 -- ARRAY
local element<const> = array[2]
array[i] = nil
local erased_length<const> = #array
array[i] = 19
if sink[i] ~= 19 or array[i] ~= nil then return false end
*array_meta = 0
array[i] = 98 -- REFILL
local filled_length<const> = #array
ram.ram_probe = rom -- REFERENCE
local same_reference<const> = ram.ram_probe == rom
ram.ram_probe = 'ram_probe' -- HASH-LITERAL
array[2] = 'ram_probe' -- ARRAY-LITERAL
local literals_match<const> = ram.ram_probe == array[2] and ram.ram_probe == 'ram_probe'
ram.ram_probe = false -- CHANGE-KIND
local changed<const> = ram.ram_probe
ram.ram_probe = nil -- ERASE
local ram_table<const> = blua32.payload(ram)
local ram_capacity<const>: *word = ram_table + ${StockTableField.HashCapacity}
local ram_backing<const>: *word = ram_table + ${StockTableField.HashStorage}
local ram_home<const> = (ram_id >> ${BLUA32_STRING_RECORD_ALIGNMENT_SHIFT}) & (*ram_capacity - 1)
local ram_words<const>: *word = *ram_backing
local ram_tags<const>: *u8 = *ram_backing + 8 * *ram_capacity
local tombstone<const> = ram_words[ram_home] == ram_id
	and ram_tags[ram_home] == ${ValueTag.String} and ram_tags[*ram_capacity + ram_home] == ${ValueTag.Nil}
ram.ram_probe = 43 -- TOMBSTONE

local collided = {empty_a = nil, empty_b = nil, empty_c = nil, empty_d = nil}
local record<const> = blua32.payload(collided)
local capacity<const>: *word = record + ${StockTableField.HashCapacity}
local backing<const>: *word = record + ${StockTableField.HashStorage}
local index<const> = (ram_id >> ${BLUA32_STRING_RECORD_ALIGNMENT_SHIFT}) & (*capacity - 1)
local other
local keys = {'a','b','c','d','e','f','g','h','i','j','k','l','m','n','o','p'}
for i = 1, #keys do
	local key<const> = keys[i]
	local word<const> = blua32.payload(key)
	if ((word >> ${BLUA32_STRING_RECORD_ALIGNMENT_SHIFT}) & (*capacity - 1)) == index then other = key; break end
end
collided[other] = 51
collided.ram_probe = 52
local words<const>: *word = *backing
local displaced<const> = words[index] == blua32.payload(other) and collided.ram_probe == 52
collided.ram_probe = 53 -- COLLIDED
local wide = {}
for i = 1, 150 do wide['wide_' .. i] = i end
local wide_record<const> = blua32.payload(wide)
local wide_cap<const>: *word = wide_record + ${StockTableField.HashCapacity}
local wide_storage<const>: *word = wide_record + ${StockTableField.HashStorage}
local payloads<const>: *word = *wide_storage
local tags<const>: *u8 = *wide_storage + 8 * *wide_cap
local wide_result = false
for i = 1, 150 do
	local k<const> = 'wide_' .. i
	local id<const> = blua32.payload(k)
	local home<const> = (id >> ${BLUA32_STRING_RECORD_ALIGNMENT_SHIFT}) & (*wide_cap - 1)
	if tags[home] ~= ${ValueTag.String} or payloads[home] ~= id then
		wide[k] = 151 -- WIDE-CHAIN
		wide_result = *wide_cap > 128 and wide[k] == 151
		break
	end
end
local function verify_erase(n, expected_capacity, replacement)
	local t = {}
	for i = 1, n do t[-i] = i end
	t.__newindex = 47
	t.ordinary = 13
	local header<const> = blua32.payload(t)
	local cap<const>: *word = header + ${StockTableField.HashCapacity}
	local planes<const>: *word = header + ${StockTableField.HashStorage}
	local absent<const>: *u8 = header + ${StockTableField.NewIndexAbsent}
	local live<const>: *word = *planes + *cap * (*cap <= 128 and 11 or 14)
	local before<const>, method_present<const> = *live, *absent == 0
	local names = {'ordinary', '__newindex', '__newindex'}
	for i = 1, 3 do
		local k = names[i]
		t[k] = replacement -- DYNAMIC-ERASE
		if i == 1 and (*absent ~= 0 or t.ordinary ~= nil or *live ~= n + 1) then return false end
	end
	if *live ~= n or *absent ~= 1 or t.__newindex ~= nil then return false end
	t.__newindex = 23
	t.__newindex = nil
	return *cap == expected_capacity and method_present and before == n + 2 and *live == n and *absent == 1 and t.__newindex == nil and t[-n] == n
end
local literals = {[false]=1, [true]=2, [0]=3, [-7]=4, [1.5]=5, [-2.5]=8}
local dynamic_keys = {false, true, 0, -7, -2.5}
for i = 1, 5 do
	local k = dynamic_keys[i]
	literals[k] = i -- SCALAR-HASH
	if literals[k] ~= i then return false end
end
local fractional = dynamic_keys[5]
literals[fractional] = nil -- SCALAR-HASH
if literals[-2.5] ~= nil then return false end
local integral_keys = {-7.0, 1.0, -0.0, -2147483648.0, 2147483648.0}
local numeric = {[1]=9, [-7]=8, [0]=7, [-2147483648.0]=6, [2147483648.0]=5}
for i = 1, 5 do
	local key = integral_keys[i]
	numeric[key] = nil -- SCALAR-HASH
	if numeric[key] ~= nil then return false end
end
local black_table = {1, name=1}
local color<const>: *u8 = blua32.payload(black_table) + ${GC_COLOR_OFFSET}
local saved = *color
*color = saved | ${GC_COLOR_MASK}
black_table[1] = coroutine.running -- SCALAR-HASH
black_table.name = pcall -- SCALAR-HASH
if black_table[1] ~= coroutine.running or black_table.name ~= pcall then return false end
black_table.name = literals -- BLACK-EDGE
if black_table.name ~= literals then return false end
local functions = {coroutine.running, pcall}
if blua32.tag(functions[1]) ~= ${ValueTag.BuiltinFunction} or blua32.tag(functions[2]) ~= ${ValueTag.CodeFunction} then return false end
for i = 1, 2 do
	local key = functions[i]
	local library = {[key] = 1}
	library[key] = 23 -- SCALAR-HASH
	if library[key] ~= 23 then return false end
	library[key] = nil -- SCALAR-HASH
	if library[key] ~= nil or next(library, key) ~= nil then return false end
end
local captured = 1
local object_keys = {{}, function() return captured end, coroutine.running()}
for i = 1, 3 do
	local key = object_keys[i]
	local registry = {[key]=1}
	local hdr = blua32.payload(registry)
	local cap<const>: *word = hdr + ${StockTableField.HashCapacity}
	local backing<const>: *word = hdr + ${StockTableField.HashStorage}
	local words<const>: *word = *backing
	local tags<const>: *u8 = *backing + 8 * *cap
	local slot = 0
	while slot < *cap and tags[slot] ~= blua32.tag(key) do slot = slot + 1 end
	if slot == *cap then return false end
	registry[key] = 19 -- SCALAR-HASH
	if registry[key] ~= 19 then return false end
	registry[key] = nil -- SCALAR-HASH
	if tags[slot] ~= ${ValueTag.Nil} or words[slot] ~= blua32.tag(key)
		or tags[slot + *cap] ~= ${ValueTag.DeadKey} or words[slot + *cap] ~= blua32.payload(key)
		or registry[key] ~= nil or next(registry, key) ~= nil then return false end
end
local function sparse_store(t, k, live, erased)
	t[k] = live -- SCALAR-HASH
	local h<const>: *word = blua32.payload(t) + ${StockTableField.LengthHint}
	local seen = *h == k and t[k]
	t[k] = erased -- SCALAR-HASH
	return seen
end
local sparse_int = {}
sparse_int[1000000] = false
local sparse_hint<const>: *word = blua32.payload(sparse_int) + ${StockTableField.LengthHint}
*sparse_hint = 999999
sparse_int[1000000] = 11 -- SCALAR-HASH
if *sparse_hint ~= 1000000 then return false end
sparse_int[1000000] = nil -- SCALAR-HASH
if sparse_int[1000000] ~= nil or *sparse_hint ~= 999999 then return false end
*sparse_hint = 1000000
sparse_int[1000000] = nil -- SCALAR-HASH
if *sparse_hint ~= 999999 then return false end
*sparse_hint = 0
sparse_int[1000000] = 11
if sparse_int[1000000] ~= 11 then return false end
*sparse_hint = 999999
if sparse_store(sparse_int, 1000000, 22, nil) ~= 22 or *sparse_hint ~= 999999 or sparse_int[1000000] ~= nil then return false end
local pair = {9, 8}
pair[2.0] = 12 -- SCALAR-HASH
local seen = 0
local pair_method = {__newindex = function(t, k, v) seen = blua32.tag(k) end}
local pair_meta<const>: *word = blua32.payload(pair) + ${StockTableField.Metatable}
*pair_meta = blua32.payload(pair_method)
pair[32768] = 12 -- LARGE-INDEX
if seen ~= blua32.tag(32768) then return false end
pair[32769.0] = 12 -- LARGE-INDEX
if seen ~= blua32.tag(32769.0) then return false end
pair[3.0] = 12
if seen ~= blua32.tag(3.0) or pair[2] ~= 12 then return false end
literals[false] = 11 -- SCALAR-HASH
literals[true] = nil -- SCALAR-HASH
literals[0] = 33 -- SCALAR-HASH
literals[-7.0] = 44 -- SCALAR-HASH
literals[-0.0] = 34 -- SCALAR-HASH
literals[1.5] = nil -- SCALAR-HASH
if literals[false] ~= 11 or literals[true] ~= nil or literals[0] ~= 34 or literals[-7] ~= 44 or literals[1.5] ~= nil then return false end
local census_ok = verify_erase(90, 128) and verify_erase(150, 256)
return rom_id, ram_id, rom_result, ram_result, ram.ram_probe, collided.ram_probe, collided[other],
	tombstone, displaced, #rom, #ram, #collided, changed, dynamic_result, same_reference, element, erased_length, filled_length, literals_match, wide_result, census_ok
`;

const inputs = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };
const roles = ['ROM-HOME', 'RAM-HOME', 'DYNAMIC', 'ARRAY', 'REFILL', 'REFERENCE', 'HASH-LITERAL', 'ARRAY-LITERAL', 'CHANGE-KIND', 'ERASE', 'TOMBSTONE', 'COLLIDED', 'WIDE-CHAIN'] as const;

for (const optLevel of [0, 3] as const) test(`O${optLevel} AOT overwrites live home and displaced String keys without firmware`, t => {
	const system = linkManagedTestSystem(systemSource, optLevel);
	const systemRomBytes = writeTestBlua32Rom(system);
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, 'string-home.lua'), [], {
		entrySource: source, optLevel, biosFunctions: system.biosImports.functions,
		// Store constants need WIDE RK operands in a cart with a populated constant pool.
		installedConstants: Array.from({ length: 300 }, (_, i) => `literal_${i}`),
	});
	const { cartImage, cartRomBytes, cartSymbols } = linkTestCartBlua32(system.biosImports, compiled);
	const assign = system.biosImports.functions.find(entry => entry.path === 'kernel/bios_table_store')!;
	const lines = source.split('\n');
	const observations = new Map(roles.map(role => [lines.findIndex(line => line.endsWith(`-- ${role}`)) + 1,
		{ role, comparisonsLE: 0, words: 0, tagWrites: 0, calls: 0, keyLoads: 0, tagLoads: 0, barrierLoads: 0 }]));
	const scalarHashLines = new Set(lines.flatMap((line, i) => line.endsWith('-- SCALAR-HASH') ? [i + 1] : []));
	const largeLines = new Set(lines.flatMap((line, i) => line.endsWith('-- LARGE-INDEX') ? [i + 1] : []));
	const largeProbes = new Set<number>();
	const scalarHashStores = new Set<number>();
	const edgeLine = lines.findIndex(line => line.endsWith('-- BLACK-EDGE')) + 1;
	let edgeCalls = 0;
	let scalarHashLine = 0;
	const listLine = lines.findIndex(line => line.startsWith("	return {'ram_probe'")) + 1;
	const sparseLine = lines.findIndex(line => line.startsWith('local holes =')) + 1;
	let sparseTagWrites = 0, sparseFrontierReads = 0, sparseTagRegister = -1;
	const listLookups = new Map<number, number>();
	let listReads = 0, listCapacities = 0;
	const fieldLine = lines.findIndex(line => line.includes('return {a=3, b=false')) + 1;
	let fieldReads = 0, fieldTagTests = 0;
	const eraseLine = lines.findIndex(line => line.endsWith('-- DYNAMIC-ERASE')) + 1;
	let dynamicEraseStores = 0;
	const nilArrayLine = lines.indexOf('array[i] = nil') + 1;
	const nilStoreSources: number[] = [];
	const arrayTagSources = new Set<number>();
	const arrayPayloadSources: number[] = [], fixedArrayPayloadSources: number[] = [];
	let active: ReturnType<typeof observations.get>;
	const runtime = new Runtime({ systemRomBytes, cartridgeSlots: cartridgeSlots(cartRomBytes), machineModel: PSX_MACHINE_SPEC }, inputs);
	runtime.boot();
	const { cpu, memory, scheduler } = runtime.machine;
	cpu.setExecutionHook((_domain, pc) => {
		if (pc < CART_ROM_BASE) {
			if (pc === assign.codeAddress) assert.ok(!scalarHashLines.has(scalarHashLine), lines[scalarHashLine - 1]);
			if (pc === assign.codeAddress && scalarHashLine === edgeLine) ++edgeCalls;
			if (pc === assign.codeAddress && active !== undefined) ++active.calls;
			return false;
		}
		const line = blua32SourceRangeAtPc(cartSymbols, cartImage.header.textAddress, pc)?.start.line;
		scalarHashLine = line!;
		if (largeLines.has(scalarHashLine)) {
			const row = decodeBlua32InstructionAtPc(cartRomBytes, CART_ROM_BASE, pc);
			if (row.op === OpCode.LOAD_MEM_D && row.disp === StockTableField.ArrayCapacity >>> 2) largeProbes.add(scalarHashLine);
		}

		if (scalarHashLines.has(scalarHashLine) && [OpCode.STORE_MEM, OpCode.STORE_MEM_D].includes(decodeBlua32InstructionAtPc(cartRomBytes, CART_ROM_BASE, pc).op))
			scalarHashStores.add(scalarHashLine);
		active = observations.get(line!);
		if (line === nilArrayLine) {
			const row = decodeBlua32InstructionAtPc(cartRomBytes, CART_ROM_BASE, pc);
			if (row.op === OpCode.STORE_MEM) nilStoreSources.push(row.a);
		}
		if (line === sparseLine && optLevel === 3) {
			const row = decodeBlua32InstructionAtPc(cartRomBytes, CART_ROM_BASE, pc);
			if (row.op === OpCode.STORE_MEM && row.c === MemoryAccessKind.U8) ++sparseTagWrites;
			if (row.op === OpCode.MOV && row.c === ValueMoveKind.Tag) sparseTagRegister = row.a;
			if (row.op === OpCode.ILE) assert.notEqual(row.b, sparseTagRegister, 'scalar list elements need no runtime reference classification');
			if (row.op === OpCode.LOAD_MEM_D && row.disp === (StockTableField.LengthHint >>> 2)) ++sparseFrontierReads;
		}
		if (line === listLine) {
			const row = decodeBlua32InstructionAtPc(cartRomBytes, CART_ROM_BASE, pc);
			if (optLevel === 3 && row.op === OpCode.LOAD_MEM_D && row.disp === (StockTableField.ArrayCapacity >>> 2)) ++listCapacities;
			if (optLevel === 3 && row.op === OpCode.LOAD_MEM_D)
				assert.notEqual(row.disp, StockTableField.LengthHint >>> 2, 'dense literal stores advance length without reading it');
			if (row.op === OpCode.LOADKR) {
				++listReads;
				listLookups.set(pc, (listLookups.get(pc) ?? 0) + 1);
			}
		}
		if (line === fieldLine && optLevel === 3) {
			const row = decodeBlua32InstructionAtPc(cartRomBytes, CART_ROM_BASE, pc);
			if (row.op === OpCode.LOADKR) ++fieldReads;
			if (row.op === OpCode.MOV && row.c === ValueMoveKind.Tag) ++fieldTagTests;
		}
		if (line === eraseLine) {
			const row = decodeBlua32InstructionAtPc(cartRomBytes, CART_ROM_BASE, pc);
			assert.ok(![OpCode.CALL, OpCode.JAL, OpCode.JREG, OpCode.SVC].includes(row.op));
			if (row.op === OpCode.STORE_MEM && row.c === MemoryAccessKind.U8) ++dynamicEraseStores;
		}
		if (active !== undefined && (active.role === 'ROM-HOME' || active.role === 'RAM-HOME' || active.role === 'DYNAMIC' || active.role === 'REFILL' || active.role === 'ARRAY' || active.role === 'REFERENCE' || active.role === 'HASH-LITERAL' || active.role === 'ARRAY-LITERAL' || active.role === 'CHANGE-KIND' || active.role === 'COLLIDED' || active.role === 'WIDE-CHAIN' || active.role === 'ERASE')) {
			assert.ok(cpu.isUserMode());
			const row = decodeBlua32InstructionAtPc(cartRomBytes, CART_ROM_BASE, pc);
			assert.ok(![OpCode.CALL, OpCode.JAL, OpCode.JREG, OpCode.SVC, OpCode.MFC0, OpCode.MTC0].includes(row.op));
			if (row.op === OpCode.MOV && row.c === ValueMoveKind.Payload) {
				if (active.role === 'ARRAY') arrayPayloadSources.push(row.b);
				if (active.role === 'ARRAY-LITERAL') fixedArrayPayloadSources.push(row.b);
			}
			if (active.role === 'ARRAY' && row.op === OpCode.MOV && row.c === ValueMoveKind.Tag) {
				assert.ok(!arrayTagSources.has(row.b), 'dynamic array assignment does not classify the same register twice');
				arrayTagSources.add(row.b);
			}
			if (row.op === OpCode.LOAD_MEM_D && row.disp === StockTableField.Kind && row.c === MemoryAccessKind.Word) ++active.barrierLoads;
			if (row.op === OpCode.ILE) ++active.comparisonsLE;
			if (row.op === OpCode.LOAD_MEM && row.c === MemoryAccessKind.Word) ++active.keyLoads;
			if (row.op === OpCode.LOAD_MEM && row.c === MemoryAccessKind.U8) ++active.tagLoads;
			if ((row.op === OpCode.STORE_MEM || row.op === OpCode.STORE_MEM_D) && row.c === MemoryAccessKind.Word) ++active.words;
			if (row.op === OpCode.STORE_MEM && row.c === MemoryAccessKind.U8) ++active.tagWrites;
		}
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK | executionDomainBit(0), 0);
	const commands: string[] = [], trace: string[] = [];
	let result = RunResult.Yielded;
	for (let grant = 0; grant < 2048 && result === RunResult.Yielded; ++grant) {
		result = scheduler.runCpuSlice(0, 4096, undefined, CpuRunKind.Scheduled);
		commands.push('E 4096');
		trace.push(`${result} ${4096 - cpu.instructionBudgetRemaining} ${memory.ramBusEnd()} ${cpu.activeCartridgeSlot()}`);
	}
	assert.equal(result, RunResult.Halted);
	const values = runtime.readCompletionValues();
	assert.deepEqual(largeProbes, largeLines);
	assert.equal(nilStoreSources.length, 2);
	assert.equal(nilStoreSources[0], nilStoreSources[1], 'literal nil clears payload and tag from the same zero register');
	assert.deepEqual(scalarHashStores, scalarHashLines);
	assert.equal(edgeCalls, 1, 'a mutable reference written into a black table takes the firmware barrier path');
	assert.ok(valuePayload(values[0]) >= CART_ROM_BASE, 'the first installed constant is cart ROM identity');
	assert.ok(isRamStringId(valuePayload(values[1])), 'the second literal binds to the existing RAM String');
	assert.equal(new StringPool(cpu.memory).bytes(valuePayload(values[1])), 'ram_probe');
	assert.deepEqual(values.slice(2), [...[31, 32, 43, 53, 51].map(valueInteger), ...[true, true].map(valueBool),
		...[0, 0, 0].map(valueInteger), valueBool(false), valueInteger(42), valueBool(true), valueInteger(97), valueInteger(1), valueInteger(2), valueBool(true), valueBool(true), valueBool(true)]);
	if (optLevel === 3) {
		assert.equal(sparseTagWrites, 6, 'constructor holes retain their initialized nil slots without a store');
		assert.equal(sparseFrontierReads, 0, 'the first literal hole determines the frontier without RAM reads');
		assert.equal(fieldReads, 40, 'two fresh records load ten key/value pairs each');
		assert.equal(fieldTagTests, 0, 'the caller never probes a known string key as an integer array index');
		for (const reads of listLookups.values()) assert.equal(reads % 8, 0, 'each emitted loop reuses one pool load for all eight elements');
		assert.equal(listCapacities, 0, 'the constructor capacity locates the tag plane without reloading the header');
		assert.equal(listReads, 16, 'two fresh lists read their eight bound constants in sequence');
	}
	assert.equal(dynamicEraseStores, 6, 'two live deletions and one method flag write per hash width; repeated deletion writes nothing');
	assert.equal(arrayPayloadSources.length, 1, 'the dynamic array hit extracts only the receiver: its integer RHS already is a store word');
	assert.equal(fixedArrayPayloadSources.length, 2, 'fixed-index overwrite retains its receiver for the length frontier too');
	assert.notEqual(fixedArrayPayloadSources[0], fixedArrayPayloadSources[1]);
	const wide = [...observations.values()].find(row => row.role === 'WIDE-CHAIN')!;
	// ROM placement determines chain length. Each successor costs a word link
	// and a payload load; the initial home needs no link load.
	assert.ok(wide.keyLoads >= 3);
	assert.equal(wide.keyLoads % 2, 1);
	assert.equal(wide.tagLoads, 2, 'only the matching String payload needs key and value tag reads');
	assert.deepEqual([wide.calls, wide.words], [0, 1]);
	assert.deepEqual([...observations.values()].filter(row => row !== wide).map(({ role, calls, words, keyLoads, tagLoads }) => [role, calls, words, keyLoads, tagLoads]),
		[['ROM-HOME', 0, 1, 1, 2], ['RAM-HOME', 0, 1, 1, 2], ['DYNAMIC', 0, 1, 1, 2], ['ARRAY', 0, 1, 0, 1], ['REFILL', 0, 2, 0, 1], ['REFERENCE', 0, 1, 1, 2], ['HASH-LITERAL', 0, 1, 1, 2], ['ARRAY-LITERAL', 0, 1, 0, 1], ['CHANGE-KIND', 0, 1, 1, 2], ['ERASE', 0, 1, 1, 2],
			['TOMBSTONE', 1, 0, 0, 0], ['COLLIDED', 0, 1, 2, 3]]);
	for (const row of observations.values()) if (row.role === 'ROM-HOME' || row.role === 'RAM-HOME')
		assert.equal(row.comparisonsLE, 0, 'constant integer overwrite checks neither erasure nor a GC edge');
	assert.deepEqual([...observations.values()].filter(row => row.barrierLoads !== 0).map(row => [row.role, row.barrierLoads]),
		[['REFERENCE', 1], ['HASH-LITERAL', 1], ['ARRAY-LITERAL', 1]]);
	assert.deepEqual([...observations.values()].map(row => row.tagWrites), [0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0]);
	for (const row of observations.values()) {
		if (row.role === 'HASH-LITERAL') assert.equal(row.comparisonsLE, 0, 'the literal needs the receiver color check, not a scalar test');
		if (row.role === 'ARRAY-LITERAL') assert.equal(row.comparisonsLE, 1, 'only the array bound needs an ordered comparison');
	}
	commands.push('c');
	trace.push([values.length, ...values.flatMap(value => [valueTag(value), valuePayload(value)])].join(' '));
	const dir = mkdtempSync(join(tmpdir(), 'bmsx-string-home-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const systemPath = join(dir, 'system'), cartPath = join(dir, 'cart'), script = join(dir, 'trace');
	writeFileSync(systemPath, systemRomBytes);
	writeFileSync(cartPath, cartRomBytes);
	writeFileSync(script, commands.join('\n'));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	assert.deepEqual(execFileSync(native, [systemPath, script, '-', cartPath], { encoding: 'utf8' }).trimEnd().split('\n'), trace);
});
