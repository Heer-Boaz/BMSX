import assert from 'node:assert/strict';
import test from 'node:test';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET, BLUA32_STACK_MAP_PAIR_BIT } from '../../machine/ts/spec/blua32/image_format';
import { encodeBlua32StackMaps } from '../../toolchain/ts/rompack/blua32_stack_maps';

test('thread trace charges the suspended map, never unused backing or a failed continuation', () => {
	const base = 0x08200000, stack = base + 256, fn = base + 1024, maps = fn + 64, output = base + 2048;
	const resetSource = `local tracer<const> = require('kernel/gc_thread_trace')
local t<const>: *new_thread_record = ${base}
local words<const>: *u32 = ${stack} + 32
local abi<const> = require('bmsx/blua32')
words[abi.call_closure], words[abi.call_closure_tag] = ${fn}, 12
t.stack_block, t.stack_capacity = ${stack}, 128
t.saved_basis, t.saved_pc = 8, 0x08000204
t.status = 3
local out<const>: *u32 = ${output}
out[0] = tracer.trace_thread(0x2000, 0, 0, ${base}, 1, 100, 0, 0, 0)
t.status, t.saved_pc = 5, 0
out[1] = tracer.trace_thread(0x2000, 0, 0, ${base}, 1, 100, 0, 0, 0)
out[2] = sizeof(new_thread_record) >> 2
halt_until_irq`;
	const linked = linkManagedTestSystem('return', 3, [], [], 'main', { resetSource });
	const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	memory.writeRamRecordWord(fn + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, 0x08000200);
	memory.writeRamRecordWord(fn + BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET, maps);
	encodeBlua32StackMaps([{ pcOffset: 4, roots: [16 | BLUA32_STACK_MAP_PAIR_BIT] }])
		.forEach((byte, i) => memory.writeRamRecordByte(maps + i, byte));
	cpu.run(100000);
	const header = memory.readMappedWord(output + 8);
	assert.ok(header > 0);
	assert.deepEqual([memory.readMappedWord(output), memory.readMappedWord(output + 4)], [header + 3, header]);
});
