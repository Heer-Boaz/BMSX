import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { valueBool, valueInteger, valuePayload, valueTag } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { CPU_CAUSE_CODE_STORAGE_WINDOW, CPU_CAUSE_CODE_SYSCALL } from '../../../machine/ts/spec/blua32/cop0';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { createTestSystemCpu, writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { materializeCpuCompletionValues } from '../../helpers/cpu_test_harness';
import { runGuestToHalt } from '../../helpers/cpu_execution';
import { linkManagedTestSystem } from '../../helpers/managed_system';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

const source = `
local assign<const> = require('kernel/bios_table_store').assign
local setmeta<const> = require('kernel/set_metatable')
local startup<const> = require('bmsx/startup')
local tags<const> = require('kernel/value_type')
local protect<const> = blua32.closure(startup.protected_call)
local rawget<const> = require('kernel/rawget')
local write<const> = function(t, k, v, extra)
	local method<const>, receiver<const> = assign(t, k, v, extra)
	if method then method(receiver, k, v) end
end
local assign_source<const> = function(t, k, v)
	t[k] = v
end

local find_node<const> = require('kernel/table_grow').internal.find_hash_node
local retired_identity<const> = function()
	local keys<const>, object<const> = {}, {}
	write(keys, object, 7, 0)
	local record<const>: *table_creation_header = blua32.payload(keys)
	local words<const>, capacity<const> = record.hash_storage, record.hash_capacity
	local tag_plane<const> = words + 8 * capacity
	local key<const> = blua32.payload(object)
	local live<const> = find_node(words, tag_plane, capacity, tags.table_tag, key, false)
	write(keys, object, nil, 0)
	local retired<const> = live >= 0 and find_node(words, tag_plane, capacity, tags.table_tag, key, false) == -1
		and find_node(words, tag_plane, capacity, tags.table_tag, key, true) == live
	write(keys, object, 8, 0)
	return retired and rawget(keys, object) == 8
end
local leaf = { kept = 13 }
local nil_seen, float_seen = false, false
setmeta(leaf, { __newindex = function(receiver, key, value)
	if receiver == leaf then
		if key == nil and value == 21 then nil_seen = true end
		if key == 2 and blua32.tag(key) == tags.float_tag and value == 34 then float_seen = true end
	end
end })
local forwarded<const> = setmeta({}, { __newindex = leaf })
local plain<const> = {}
local fallback<const> = {}
local empty_override<const> = setmeta({}, { __newindex = fallback })
local hash_slots<const> = function(t)
	local header<const>: *table_creation_header = blua32.payload(t)
	return header.hash_capacity
end
local cycle<const> = {}
setmeta(cycle, { __newindex = cycle })

halt_until_irq
write(forwarded, 'kept', 55, 31)
assign_source(forwarded, nil, 21)
assign_source(forwarded, blua32.float_from_bits(0x40000000), 34)
write(plain, 'fresh', 89, 31)
write(empty_override, 'fresh', 144, 31)
write(plain, blua32.float_from_bits(0x40000000), 233, 0)
local canonical<const> = rawget(plain, 2) == 233
write(plain, 2, nil, 0)
halt_until_irq

local integers = { [2] = 10, [1] = 11 }
local header<const>: *table_creation_header = blua32.payload(integers)
local before<const> = header.length
write(integers, 2, 12, 0)
local overwritten<const> = header.length
write(integers, 2, nil, 0)
local hash_hint<const> = header.array_capacity == 0 and before == 1 and overwritten == 2 and header.length == 1
-- Both cells stay allocated in the array. Filling the gap does not
-- scan ahead: the following overwrite must advance the length hint.
local array = {11, 12}
local a<const>: *table_creation_header = blua32.payload(array)
array[2] = nil
array[1] = nil
array[2] = 20
array[1] = 10
local frontier<const> = a.length
array[2] = 21
local array_hint<const> = a.array_capacity >= 2 and frontier == 1 and a.length == 2 and array[2] == 21
local nil_ok, nil_message = protect(assign_source, plain, nil, 21)
local loop_ok, loop_message = protect(assign_source, cycle, 'missing', 21)
return rawget(leaf, 'kept') == 55 and nil_seen and float_seen,
	rawget(plain, 'fresh') == 89 and hash_slots(plain) > hash_slots(fallback),
	rawget(empty_override, 'fresh') == nil and rawget(fallback, 'fresh') == 144,
	canonical and rawget(plain, 2) == nil,
	not nil_ok and nil_message == 'Table index is nil.',
	not loop_ok and loop_message == 'Metatable index chain too long.', hash_hint, array_hint, retired_identity()
`;

for (const opt of [0, 3] as const) test(`ordinary table assignment resolves the receiver before storing or calling at O${opt}`, t => {
	const dir = mkdtempSync(join(tmpdir(), 'bmsx-ordinary-table-store-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const rom = writeTestBlua32Rom(linkManagedTestSystem(source, opt));
	const runtime = new Runtime({ systemRomBytes: rom, cartridgeSlots: cartridgeSlots(), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	const { cpu, memory, scheduler } = runtime.machine;
	runGuestToHalt(cpu, 4_194_304);
	assert.ok(cpu.isHaltedUntilIrq());
	const snapshot = join(dir, 'call.state'), image = join(dir, 'system.rom'), trace = join(dir, 'trace');
	writeFileSync(snapshot, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
	writeFileSync(image, rom);
	const commands = ['X', 'h'], expected: string[] = [];
	const grant = (cycles: number) => {
		const state = scheduler.runCpuSlice(0, cycles, 0, CpuRunKind.Scheduled);
		commands.push(`E ${cycles}`);
		expected.push([state, cycles - cpu.instructionBudgetRemaining, memory.ramBusEnd(), cpu.activeCartridgeSlot()].join(' '));
		return state;
	};
	cpu.clearHaltUntilIrq();
	for (let i = 0; i < 50000 && !cpu.isHaltedUntilIrq(); ++i) {
		const state = grant(1);
		assert.equal(state, cpu.isHaltedUntilIrq() ? RunResult.Halted : RunResult.Yielded);
		if (cpu.fixedInterruptActive()) {
			assert.notEqual(cpu.readCauseWord(), CPU_CAUSE_CODE_STORAGE_WINDOW);
			assert.notEqual(cpu.readCauseWord(), CPU_CAUSE_CODE_SYSCALL);
		}
	}
	assert.ok(cpu.isHaltedUntilIrq(), 'successful writes and callbacks reach the next architectural halt');
	cpu.clearHaltUntilIrq();
	commands.push('h');
	let result = RunResult.Yielded;
	for (let i = 0; i < 8192 && result === RunResult.Yielded; ++i) result = grant(509);
	assert.equal(result, RunResult.Halted);
	const values = runtime.readCompletionValues();
	assert.deepEqual(values, Array.from({ length: 9 }, () => valueBool(true)));
	commands.push('c');
	expected.push([values.length, ...values.flatMap(value => [valueTag(value), valuePayload(value)])].join(' '));
	writeFileSync(trace, commands.join('\n'));
	const native = nativeConformanceRunner('bmsx_heap_service_conformance_runner');
	assert.deepEqual(execFileSync(native, [image, trace, snapshot], { encoding: 'utf8' }).trimEnd().split('\n'), expected);
});

test('ordinary guest table growth reports OOM without publishing the refused entry on either core', t => {
	const dir = mkdtempSync(join(tmpdir(), 'bmsx-table-store-oom-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const rom = writeTestBlua32Rom(linkManagedTestSystem(`
bss occupied: u8[3600000]
occupied[0] = 1
local startup<const> = require('bmsx/startup')
local protect<const> = blua32.closure(startup.protected_call)
local target<const> = {}
local next_key = 1
local function fill()
	while true do
		target[next_key] = next_key
		next_key = next_key + 1
	end
end
local ok, message = protect(fill)
return not ok and message == 'Out of memory.', next_key > 1,
	target[next_key] == nil, target[next_key - 1] == next_key - 1
`, 3));
	const runtime = new Runtime({ systemRomBytes: rom, cartridgeSlots: cartridgeSlots(), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	const { cpu, memory, scheduler } = runtime.machine;
	const commands: string[] = [], expected: string[] = [];
	let result = RunResult.Yielded;
	for (let i = 0; result === RunResult.Yielded && i < 4096; ++i) {
		result = scheduler.runCpuSlice(0, 65536, undefined, CpuRunKind.Scheduled);
		commands.push('E 65536');
		expected.push([result, 65536 - cpu.instructionBudgetRemaining, memory.ramBusEnd(), cpu.activeCartridgeSlot()].join(' '));
	}
	assert.equal(result, RunResult.Halted);
	const values = runtime.readCompletionValues();
	assert.deepEqual(values, Array(4).fill(valueBool(true)));
	const image = join(dir, 'system.rom'), trace = join(dir, 'trace');
	writeFileSync(image, rom);
	writeFileSync(trace, [...commands, 'c'].join('\n'));
	expected.push([values.length, ...values.flatMap(value => [valueTag(value), valuePayload(value)])].join(' '));
	assert.deepEqual(execFileSync(nativeConformanceRunner('bmsx_heap_service_conformance_runner'), [image, trace, join(dir, 'checkpoint')],
		{ encoding: 'utf8' }).trimEnd().split('\n'), expected);
});

test('fixed hash insertion does not search a completed collision chain again', () => {
	const linked = linkManagedTestSystem(`
local address<const> = require('kernel/bios_create_table').construct(0, 8)
local t = blua32.value_from_words(address, require('kernel/value_type').table_tag)
t[-1] = 1; t[-56] = 2; t[-104] = 3; t[-152] = 4
halt_until_irq
local function put(v) t[-255] = v end
put(nil); put(5)
halt_until_irq
return t[-255], t[-152]`, 3);
	const { cpu } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	runGuestToHalt(cpu, 2_000_000);
	assert.ok(cpu.isHaltedUntilIrq());
	const entry = (name: string) => linked.layout.functions[linked.symbols.metadata.functionIds.findIndex(id => id.endsWith(name))].codeAddress;
	const probe = entry('__find_hash_node'), insert = entry('__insert_hash_without_growth');
	let probes = 0, insertions = 0;
	cpu.setExecutionHook((_domain, pc) => {
		if (pc === probe) ++probes;
		if (pc === insert) ++insertions;
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	cpu.clearHaltUntilIrq();
	runGuestToHalt(cpu, 2_000_000);
	assert.ok(cpu.isHaltedUntilIrq());
	assert.equal(insertions, 1);
	assert.equal(probes, 0);
	cpu.setExecutionHook(null, 0, 0);
	cpu.clearHaltUntilIrq();
	runGuestToHalt(cpu, 2_000_000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(5), valueInteger(4)]);
});

test('distinct prepared constructor fields insert without probing for prior mappings', () => {
	const linked = linkManagedTestSystem(`
local function record(a, b) return {left=a, right=b} end
halt_until_irq
local t = record(12, 34)
escaped_record = t
halt_until_irq
return t.left, t.right`, 3);
	const { cpu } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	runGuestToHalt(cpu, 2_000_000);
	assert.ok(cpu.isHaltedUntilIrq());
	const entry = (name: string) => linked.layout.functions[linked.symbols.metadata.functionIds.findIndex(id => id.endsWith(name))].codeAddress;
	const probe = entry('__find_hash_node'), insert = entry('__insert_hash_without_growth');
	let probes = 0, inserts = 0;
	cpu.setExecutionHook((_domain, pc) => {
		if (pc === probe) ++probes;
		if (pc === insert) ++inserts;
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	cpu.clearHaltUntilIrq();
	runGuestToHalt(cpu, 2_000_000);
	assert.ok(cpu.isHaltedUntilIrq());
	assert.equal(inserts, 2);
	assert.equal(probes, 0);
	cpu.setExecutionHook(null, 0, 0);
	cpu.clearHaltUntilIrq();
	runGuestToHalt(cpu, 2_000_000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(12), valueInteger(34)]);
});
