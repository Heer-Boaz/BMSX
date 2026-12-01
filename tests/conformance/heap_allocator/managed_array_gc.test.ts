import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { linkManagedTestSystem, bootManagedTestSystem } from '../../helpers/managed_system';
import { runCpuWithinBudget } from '../../helpers/cpu_execution';

const output = 0x08020000;
const source = `
local layout<const> = require('kernel/gc_runtime_layout')
local marking<const> = require('kernel/gc_mark')
local tracing<const> = require('kernel/gc_trace')
local weak<const> = require('kernel/gc_weak_table')
local full<const> = require('kernel/gc_full')
record leaf x: i32 end
struct entry first: leaf? number: i32 boxed: value end
local out<const>: *u32 = ${output}
local live<const>: *u32 = layout.ram_base + layout.management_offset + layout.control_offset
local occupied<const>: *u32 = layout.ram_base + layout.management_offset + layout.occupied_offset
local arena<const> = layout.management_offset + layout.arena_offset
local metadata<const> = layout.management_offset + layout.metadata_offset
local synthetic<const> = 0x30000
local sc<const>: *u32 = layout.ram_base + synthetic
local quantum<const>: *trace_quantum_state = layout.ram_base + synthetic + 0x100
local exercise<const> = function(skip)
	if skip then return end
	local before<const>, count<const> = *occupied, live[28]
	local a<const> = leaf{x = 17}
	local b<const> = leaf{x = 31}
	local scalar<const> = array<i32>(4096, 0x08040000)
	local refs<const> = array<leaf?>(1024)
	refs[1], refs[1024] = a, a
	local boxes<const> = array<value>{box(a), box(nil)}
	local inline<const> = array<entry>{entry{first = a, number = 59, boxed = box(a)}, entry{first = nil, number = 61, boxed = box(83)}}
	local nested<const> = array<array<i32>?>(2)
	nested[1] = scalar
	out[0], out[1] = *occupied - before, live[28] - count
	full.collect_full()
	out[2] = unbox<leaf>(box(refs[1024])).x + unbox<leaf>(boxes[1]).x + unbox<leaf>(box(inline[1].first)).x + inline[2].number
	out[3] = #unbox<array<i32>>(box(nested[1]))
	local aa<const>, bb<const> = blua32.payload(box(a)), blua32.payload(box(b))
	local ss<const>, rr<const> = blua32.payload(box(scalar)), blua32.payload(box(refs))
	local vv<const>, ii<const>, nn<const> = blua32.payload(box(boxes)), blua32.payload(box(inline)), blua32.payload(box(nested))
	local ar<const>: *managed_record_header = aa
	local br<const>: *managed_record_header = bb
	local sr<const>: *managed_record_header = ss
	local object<const>: *managed_record_header = rr
	local vr<const>: *managed_record_header = vv
	local ir<const>: *managed_record_header = ii
	local nr<const>: *managed_record_header = nn
	local white<const> = (live[0] >> 8) & 1
	scalar[1] = blua32.payload(box(b)) & -1
	local clear<const> = function()
		for index = 0, 29 do sc[index] = 0 end
		sc[0] = white << 8
		quantum.work, quantum.limit, quantum.atomic, quantum.pending_string_work = 0, 1, 0, 0
		ar.header, br.header = 13 | (white << 8), 13 | (white << 8)
		sr.header, object.header, vr.header, ir.header, nr.header = 14 | (white << 8), 14 | (white << 8), 14 | (white << 8), 14 | (white << 8), 14 | (white << 8)
		ar.gray, br.gray, sr.gray, object.gray, vr.gray, ir.gray, nr.gray = 0, 0, 0, 0, 0, 0, 0
	end
	local drain<const> = function()
		local work, max_work, quanta = 0, 0, 0
		while (sc[1] ~= 0 or sc[13] ~= 0) and quanta < 4096 do
			local added<const> = tracing.trace_quantum(synthetic, arena, metadata, synthetic + 0x100, 0, 1, false)
			work = work + added
			if added > max_work then max_work = added end
			quanta = quanta + 1
		end
		return work, max_work, quanta
	end
	clear()
	marking.mark_value(synthetic, arena, metadata, 14, ss, 4, 1)
	out[4], out[5], out[6] = drain()
	out[7] = weak.value_is_alive(synthetic, arena, 13, bb)
	clear()
	marking.mark_value(synthetic, arena, metadata, 14, rr, 4, 1)
	out[8], out[9], out[10] = drain()
	out[11] = weak.value_is_alive(synthetic, arena, 13, aa)
	clear()
	marking.mark_value(synthetic, arena, metadata, 14, vv, 4, 1)
	out[12], out[13], out[14] = drain()
	clear()
	marking.mark_value(synthetic, arena, metadata, 14, ii, 4, 1)
	out[15], out[16], out[17] = drain()
	clear()
	marking.mark_value(synthetic, arena, metadata, 14, nn, 4, 1)
	out[18], out[19], out[20] = drain()

	-- The owner is already black while the immutable edgecursor is paused.
	-- A write to a scanned slot joins Changed and leaves that cursor intact.
	clear()
	marking.mark_value(synthetic, arena, metadata, 14, rr, 4, 1)
	out[21] = tracing.trace_quantum(synthetic, arena, metadata, synthetic + 0x100, 0, 1, false)
	out[22] = tracing.trace_quantum(synthetic, arena, metadata, synthetic + 0x100, 0, 1, false)
	out[23] = sc[14]
	local phase<const>, old_trace<const>, old_changed<const> = live[0], live[1], live[2]
	live[0], live[1], live[2] = (white << 8) | 1, 0, 0
	refs[1], refs[1024] = b, nil
	out[24], out[25] = (object.header >> 8) & 3, sc[14]
	out[26] = live[2] << 3
	out[27] = rr & 0x3fffff
	out[28], out[29] = drain()
	out[30] = weak.value_is_alive(synthetic, arena, 13, bb)
	sc[1], live[2] = live[2], 0
	out[31], out[32] = drain()
	out[33] = weak.value_is_alive(synthetic, arena, 13, bb)
	out[34] = (object.header >> 8) & 3
	-- During MarkAgain the new edge is marked directly, without rescan.
	br.header, br.gray = 13 | (white << 8), 0
	live[0], live[1], live[2] = (white << 8) | 2, 0, 0
	refs[2] = b
	out[35], out[36] = (br.header >> 8) & 3, live[1] << 3
	out[37], out[38] = (object.header >> 8) & 3, live[2]
	out[39] = bb & 0x3fffff
	live[0], live[1], live[2] = phase, old_trace, old_changed
	clear()
end
exercise(true)
full.collect_full()
local before<const>, count<const> = *occupied, live[28]
exercise(false)
full.collect_full()
exercise(true)
out[40], out[41] = *occupied - before, live[28] - count
out[42] = 0x1234
halt_until_irq`;

for (const optLevel of [0, 3] as const) test(`managed array accounting, bounded tracing and mutation during suspension (O${optLevel})`, () => {
	const linked = linkManagedTestSystem(source, optLevel);
	const { cpu, memory } = bootManagedTestSystem(linked);
	assert.equal(runCpuWithinBudget(cpu, 30_000_000), RunResult.Halted);
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	assert.equal(cpu.captureRuntimeState().exceptionActive, false);
	const read = (index: number) => memory.readRamRecordWord(output + index * 4);
	assert.equal(read(42), 0x1234);
	assert.deepEqual([read(0), read(1)], [20664, 7], 'fixed bodies have one logical charge and one inventory object apiece');
	assert.deepEqual([read(2), read(3)], [112, 4096], 'ordinary typed roots, inline edges and nested array references survived real GC');
	assert.deepEqual([4, 5, 6, 7].map(read), [1, 1, 1, 0], '4096 scalars cost one object visit and pointer-shaped bits do not become edges');
	assert.deepEqual([8, 9, 10, 11].map(read), [1026, 1, 1026, 1], 'each nullable slot is charged exactly once across one-word quanta');
	assert.deepEqual([12, 13, 14].map(read), [6, 2, 4], 'Value elements preserve indivisible payload/tag work');
	assert.deepEqual([15, 16, 17].map(read), [8, 2, 6], 'inline elements trace only descriptor leaves');
	assert.deepEqual([18, 19, 20].map(read), [4, 1, 4], 'nested arrays are ordinary managed edges');
	assert.deepEqual([21, 22, 23, 24, 25].map(read), [1, 1, 1, 2, 1], 'mutation regrays the black owner without restarting its in-flight cursor');
	assert.equal(read(26), read(27), 'Changed contains the array owner');
	assert.deepEqual([28, 29, 30].map(read), [1024, 1, 0], 'the resumed pass finishes once; the newly written earlier edge awaits Changed');
	assert.deepEqual([31, 32, 33, 34].map(read), [1026, 1, 1, 3], 'Changed replay protects the new edge and blackens the array');
	assert.deepEqual([read(35), read(36), read(37), read(38)], [2, read(39), 3, 0], 'MarkAgain marks the new target directly');
	assert.deepEqual([read(40), read(41)], [0, 0], 'sweep releases each array body once without backing allocations');
});
