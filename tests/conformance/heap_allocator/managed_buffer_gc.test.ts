import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { bootManagedTestSystem, linkManagedTestSystem } from '../../helpers/managed_system';
import { BASE_FIRMWARE_MODULES } from '../../helpers/firmware_modules';
import { runCpuWithinBudget, runGuestToHalt } from '../../helpers/cpu_execution';

const output = 0x08020000;
const markSource = `require('base')
local layout<const> = require('kernel/gc_runtime_layout')
record leaf x: i32 end
local out<const>: *u32 = ${output}
local control<const>: *gc_control = layout.ram_base + layout.management_offset + layout.control_offset
local ballast<const> = array<leaf?>(16384)
local owner<const> = buffer<leaf?>{leaf{x = 17}}
local alias<const> = owner.data
local address<const> = blua32.payload(box(owner))
local header<const>: *managed_record_header = address
out[3], out[5], out[15] = address, layout.ram_base + layout.management_offset + layout.control_offset, 1
collectgarbage('collect')
out[15] = 2
local steps = 0
repeat
	collectgarbage('step')
	steps = steps + 1
	out[0], out[1], out[2] = control.phase, (header.header >> 8) & 3, steps
until (control.phase == 1 and ((header.header >> 8) & 3) == 3) or steps == 128
out[0], out[1], out[2], out[3] = control.phase, (header.header >> 8) & 3, steps, address
out[4], out[5] = blua32.payload(box(alias)), layout.ram_base + layout.management_offset + layout.control_offset
halt_until_irq
buffer.resize(owner, u32(3))
out[6], out[7], out[8] = blua32.payload(box(owner.data)), #owner.data, i32(owner.length)
out[9], out[10] = #alias, unbox<leaf>(box(alias[1])).x
halt_until_irq
collectgarbage('collect')
out[11], out[12], out[13] = unbox<leaf>(box(owner.data[1])).x, owner.data[3] == nil and 1 or 0, #ballast
out[14] = #alias
halt_until_irq
`;

const rootsSource = `require('base')
record leaf x: i32 end
local out<const>: *u32 = ${output}
local weak<const> = setmetatable({}, {__mode = 'v'})
local make<const> = function(): buffer<leaf?>
	local owner<const> = buffer<leaf?>{leaf{x = 37}, nil, leaf{x = 53}}
	weak[1], weak[2], weak[3] = box(owner.data), box(owner.data[1]), box(owner.data[3])
	return owner
end
local owner<const> = make()
local grow<const> = function(current: buffer<leaf?>): ()
	local old<const> = current.data
	buffer.resize(current, u32(6))
	collectgarbage('collect')
	out[0], out[1] = #old, unbox<leaf>(box(old[3])).x
	out[2] = weak[1] ~= nil and weak[2] ~= nil and weak[3] ~= nil and 1 or 0
	out[3] = current.data ~= old and 1 or 0
end
grow(owner)
collectgarbage('collect')
out[4] = weak[1] == nil and weak[2] ~= nil and weak[3] ~= nil and 1 or 0
out[5], out[6] = #owner.data, i32(owner.length)
buffer.resize(owner, u32(1))
collectgarbage('collect')
out[7] = weak[2] ~= nil and weak[3] == nil and 1 or 0
out[8], out[9] = unbox<leaf>(box(owner.data[1])).x, i32(owner.length)
owner.data[1] = nil
collectgarbage('collect')
out[10] = weak[2] == nil and 1 or 0

-- Pointer-shaped unsigned bits stay scalar in both the array and its Buffer.
local numbers<const> = buffer<u32>{u32(0xffffffff)}
local install<const> = function(): ()
	local transient<const> = leaf{x = 71}
	weak[4] = box(transient)
	numbers.data[1] = u32(blua32.payload(box(transient)) & -1)
end
install()
collectgarbage('collect')
out[11] = weak[4] == nil and 1 or 0
out[12] = i32(numbers.length)
out[13] = i32(numbers.data[1])

local factory<const> = function()
	local captured<const> = buffer<leaf>{leaf{x = 83}}
	return function(): i32
		buffer.resize(captured, u32(2), leaf{x = 89})
		collectgarbage('collect')
		return captured.data[1].x + captured.data[2].x
	end
end
local capture<const> = factory()
collectgarbage('collect')
out[14] = capture()
collectgarbage('collect')
out[15] = capture()
out[16] = 0x1234
halt_until_irq
`;

for (const optLevel of [0, 3] as const) {
	test(`Buffer resize publishes its new array through the actual black-owner barrier (O${optLevel})`, () => {
		const linked = linkManagedTestSystem(markSource, optLevel, [...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }]);
		const { cpu, memory } = bootManagedTestSystem(linked);
		const read = (index: number) => memory.readRamRecordWord(output + index * 4);
		assert.equal(runCpuWithinBudget(cpu, 65_000_000), RunResult.Halted,
			`real GC progress stage=${read(15)}, phase=${read(0)}, color=${read(1)}, steps=${read(2)}, pc=${cpu.pc}, cause=${cpu.captureRuntimeState().causeWord}`);
		assert.deepEqual([read(0), read(1)], [1, 3], 'ordinary guest collection reaches a black Buffer during Mark');
		assert.ok(read(2) > 0 && read(2) < 128);
		const owner = read(3), oldArray = read(4), control = read(5);
		const barrier = linked.biosImports.functions.find(fn => fn.path === 'kernel/managed_object' && fn.exportPathKey === 'barrier')!;
		cpu.setExecutionHook((_domain, pc) => pc === barrier.codeAddress, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		cpu.clearHaltUntilIrq();
		assert.equal(runCpuWithinBudget(cpu, 5_000_000), RunResult.ExecutionStopped);
		cpu.setExecutionHook(null, 0, 0);
		assert.equal(memory.readRamRecordWord(control) & 7, 1, 'allocation preserves the ongoing real Mark phase');
		assert.equal((memory.readRamRecordWord(owner) >> 8) & 3, 3);
		assert.equal(cpu.registers.readWord(1), owner, 'the real resize invokes the shared managed owner barrier');
		assert.equal(cpu.registers.readWord(2), 14, 'the new backing is an ordinary Array edge');
		const nextArray = cpu.registers.readWord(3);
		assert.notEqual(nextArray, oldArray);
		assert.equal(memory.readRamRecordWord(nextArray) & 255, 14, 'the array is fully published before its owner barrier');
		assert.equal(memory.readRamRecordWord(nextArray + 12), 3);
		assert.equal(memory.readRamRecordWord(owner + 16), oldArray, 'the owner still exposes its old backing at barrier entry');
		runGuestToHalt(cpu, 5_000_000);
		assert.equal((memory.readRamRecordWord(owner) >> 8) & 3, 2, 'the black owner joins Changed');
		assert.equal(memory.readRamRecordWord(control + 8) << 3, owner & 0x3fffff);
		assert.deepEqual([6, 7, 8, 9, 10].map(read), [nextArray, 3, 3, 1, 17]);
		cpu.clearHaltUntilIrq();
		runGuestToHalt(cpu, 65_000_000);
		assert.deepEqual([11, 12, 13, 14].map(read), [17, 1, 16384, 1], 'actual marking, remark and sweep retain both live aliases');
	});

	test(`Buffer roots, abandoned backings, shrinking edges and unsigned payloads follow ordinary GC (O${optLevel})`, () => {
		const linked = linkManagedTestSystem(rootsSource, optLevel, [...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }]);
		const { cpu, memory } = bootManagedTestSystem(linked);
		runGuestToHalt(cpu, 65_000_000);
		const read = (index: number) => memory.readRamRecordWord(output + index * 4);
		assert.equal(read(16), 0x1234);
		assert.deepEqual(Array.from({ length: 13 }, (_, index) => read(index)), [3, 53, 1, 1, 1, 6, 6, 1, 37, 1, 1, 1, 1]);
		assert.ok(read(13) >= 0x08000000 && read(13) < 0x08400000, 'the scalar really held pointer-shaped bits');
		assert.deepEqual([read(14), read(15)], [172, 172], 'a captured Buffer remains an ordinary root across resize and collection');
	});
}
