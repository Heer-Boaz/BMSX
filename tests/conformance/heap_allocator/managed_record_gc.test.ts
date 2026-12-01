import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { linkManagedTestSystem, bootManagedTestSystem } from '../../helpers/managed_system';
import { runCpuWithinBudget } from '../../helpers/cpu_execution';

const output = 0x08020000;
const source = `
local layout<const> = require('kernel/gc_runtime_layout')
local control<const> = require('kernel/gc_control')
local marking<const> = require('kernel/gc_mark')
local tracing<const> = require('kernel/gc_trace')
local weak<const> = require('kernel/gc_weak_table')
local full<const> = require('kernel/gc_full')
record leaf x: i32 y: i32 end
record branch first: leaf? empty: leaf? boxed: value flag: i32 end
local out<const>: *u32 = ${output}
local live_control<const>: *u32 = layout.ram_base + layout.management_offset + layout.control_offset
local occupied<const>: *u32 = layout.ram_base + layout.management_offset + layout.occupied_offset
local arena<const> = layout.management_offset + layout.arena_offset
local metadata<const> = layout.management_offset + layout.metadata_offset
local synthetic<const> = 0x30000
local sc<const>: *u32 = layout.ram_base + synthetic
local quantum<const>: *trace_quantum_state = layout.ram_base + synthetic + 0x100
local exercise<const> = function(skip)
	if skip then return end
	local before<const>, count<const> = *occupied, live_control[28]
	local a<const> = leaf{x = 17, y = 23}
	local b<const> = leaf{x = 31, y = 41}
	local root<const> = branch{first = a, empty = nil, boxed = box(a), flag = 59}
	out[0], out[1] = *occupied - before, live_control[28] - count
	full.collect_full()
	out[2] = unbox<leaf>(box(root.first)).x + a.y + b.x + root.flag
	local aa<const> = blua32.payload(box(a))
	local bb<const> = blua32.payload(box(b))
	local rr<const> = blua32.payload(box(root))
	local ar<const>: *managed_record_header = aa
	local br<const>: *managed_record_header = bb
	local object<const>: *managed_record_header = rr
	local white<const> = (live_control[0] >> 8) & 1
	for index = 0, 29 do sc[index] = 0 end
	sc[0] = white << 8
	ar.header, br.header, object.header = 13 | (white << 8), 13 | (white << 8), 13 | (white << 8)
	marking.mark_value(synthetic, arena, metadata, 13, rr, 4, 1)
	quantum.work, quantum.limit, quantum.atomic, quantum.pending_string_work = 0, 1, 0, 0
	for index = 0, 4 do
		out[3 + index * 2] = tracing.trace_quantum(synthetic, arena, metadata, synthetic + 0x100, 0, 1, false)
		out[4 + index * 2] = sc[14]
	end
	out[13] = weak.value_is_alive(synthetic, arena, 13, aa)
	out[14] = weak.value_is_alive(synthetic, arena, 13, bb)
	out[15] = object.header & 0x3ff
	local phase<const>, old_trace<const>, old_changed<const> = live_control[0], live_control[1], live_control[2]
	live_control[0], live_control[1], live_control[2] = (white << 8) | 2, 0, 0
	root.first = b
	out[16] = (br.header >> 8) & 3
	out[17] = live_control[1] << 3
	br.header, br.gray = 13 | (white << 8), 0
	live_control[0], live_control[1], live_control[2] = (white << 8) | 1, 0, 0
	root.boxed = box(b)
	out[18] = (object.header >> 8) & 3
	out[19] = live_control[2] << 3
	out[20], out[21] = bb & 0x3fffff, rr & 0x3fffff
	live_control[0], live_control[1], live_control[2] = phase, old_trace, old_changed
	ar.header, br.header, object.header = 13 | (white << 8), 13 | (white << 8), 13 | (white << 8)
	ar.gray, br.gray, object.gray = 0, 0, 0
end
exercise(true)
full.collect_full()
local before<const>, count<const> = *occupied, live_control[28]
exercise(false)
full.collect_full()
exercise(true)
out[22], out[23] = *occupied - before, live_control[28] - count
out[24] = 0x1234
halt_until_irq
`;

for (const optLevel of [0, 3] as const) test(`managed record accounting, bounded edges, weak liveness and compiler stores (O${optLevel})`, () => {
	const linked = linkManagedTestSystem(source, optLevel);
	const { cpu, memory } = bootManagedTestSystem(linked);
	assert.equal(runCpuWithinBudget(cpu, 12_000_000), RunResult.Halted);
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	assert.equal(cpu.captureRuntimeState().exceptionActive, false);
	const read = (index: number) => memory.readRamRecordWord(output + index * 4);
	assert.equal(read(24), 0x1234, 'ordinary managed execution completed');
	assert.deepEqual([read(0), read(1)], [88, 3], 'three fixed bodies, exactly three inventory objects');
	assert.equal(read(2), 130, 'typed roots and edges survived the complete real collection');
	assert.deepEqual([3, 5, 7, 9, 11].map(read), [1, 1, 1, 2, 1], 'object, static edge, null edge, Value pair, child object');
	assert.deepEqual([4, 6, 8, 10, 12].map(read), [0, 1, 2, 0, 0], 'the immutable edge cursor resumes bounded quanta');
	assert.deepEqual([read(13), read(14), read(15)], [1, 0, 13 | (3 << 8)]);
	assert.deepEqual([read(16), read(17)], [2, read(20)], 'MarkAgain store marks the new record edge');
	assert.deepEqual([read(18), read(19)], [2, read(21)], 'ordinary black-owner Value write joins Changed');
	assert.deepEqual([read(22), read(23)], [0, 0], 'sweep releases each body and its inventory entry exactly once');
});
