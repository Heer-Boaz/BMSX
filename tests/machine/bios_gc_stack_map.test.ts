import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { WordCallRegister } from '../../toolchain/ts/lua/compiler/call_abi';
import { BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET, BLUA32_STACK_MAP_PAIR_BIT } from '../../machine/ts/spec/blua32/image_format';
import { PROGRAM_STACK_ROOT_TAG_SHIFT } from '../../toolchain/ts/lua/compiler/program';
import { BLUA32_FIRMWARE_MODULE_SOURCE } from '../../toolchain/ts/rompack/blua32_firmware_module';
import { buildBlua32Image } from '../../toolchain/ts/rompack/blua32_image_builder';
import { encodeBlua32StackMaps, readBlua32StackMap } from '../../toolchain/ts/rompack/blua32_stack_maps';
import { createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { parseLuaChunk } from '../helpers/cpu_test_harness';

for (const closure of [false, true]) test(`kernel reads exact roots from a stopped ${closure ? 'closure' : 'code function'} and its callers`, () => {
	const base = 0x08200000, table = base + 256, output = base + 768;
	const modules = [
		['kernel/runtime_code', readFileSync('machine/bios/kernel/runtime_code.lua', 'utf8')],
		['kernel/gc_stack_map', readFileSync('machine/bios/kernel/gc_stack_map.lua', 'utf8')],
		['kernel/gc_mark', `module<const>
local mark_value<const> = function(control, arena, metadata, tag, payload, head, replace)
	local words<const>: *u32 = control
	local i<const> = words[0]
	words[i + 1], words[i + 2] = payload, tag
	words[0] = i + 2
	return 0, 1
end
return { mark_value = mark_value }`],
		['raw_pause', `module<const>
local pause<const> = function(v) ${closure ? 'blua32.fault(1234, v); return v' : 'return (blua32.svc_resumable(1234, v))'} end
return { pause = pause }`],
		['entry', 'module<entry>\nreturn'], ['reset', `local scan<const> = require('kernel/gc_stack_map')
local resident<const> = require('kernel/runtime_code')
local arena<const>: *addr = resident.base
*arena = ${base + 176}
resident.index_extent(${base + 176}, ${base + 176 + 4096}, ${base + 176})
local work<const>: *u32 = ${output + 64}
work[4] = scan.rom_function(work[5], 0)
local site<const>: *stack_map_entry = scan.locate(${table}, 32)
work[0] = scan.trace_frame(${output}, 0, 0, ${base}, ${table} + site.roots_offset, 0)
work[1], work[2] = scan.locate(${table}, 28), scan.locate(${table}, 52)
work[3] = scan.trace_stack(${output + 96}, 0, 0, ${base}, 32, 0x08007038, 0, 0)
work[6] = scan.trace_stack(${output + 176}, 0, 0, ${base}, 128, work[7], 0, 0)
halt_until_irq`], ['irq', 'halt_until_irq'], ['exception', 'halt_until_irq'],
	];
	const { linked } = buildBlua32Image({
		domain: 'system', luaModules: modules.map(([path, source]) => ({ path, displayPath: path, source, chunk: parseLuaChunk(source, path) })),
		generatedLuaModules: [{ path: 'bmsx/blua32', source: BLUA32_FIRMWARE_MODULE_SOURCE },
			{ path: 'kernel/value_type', source: readFileSync('machine/bios/kernel/value_type.lua', 'utf8') }],
		loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel: 3,
		traceStatements: 'erase', resetModule: 'reset', irqModule: 'irq', exceptionModule: 'exception', biosExports: [{ path: 'raw_pause', exportPathKey: 'pause', softwareResults: 1 }],
	});
	const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	const maps = encodeBlua32StackMaps([{ pcOffset: 12, linkLane: closure ? 10 : undefined, roots: [2 | BLUA32_STACK_MAP_PAIR_BIT] },
		{ pcOffset: 32, lentDelta: 16, roots: [1 | 5 << PROGRAM_STACK_ROOT_TAG_SHIFT, 3 | BLUA32_STACK_MAP_PAIR_BIT],
			tuples: [{ first: 6, count: 7 }] }, { pcOffset: 48, roots: [1 | 5 << PROGRAM_STACK_ROOT_TAG_SHIFT], lentDelta: -0x8000 }, { pcOffset: 56, roots: [8 | BLUA32_STACK_MAP_PAIR_BIT] }]);
	for (let i = 0; i < maps.length; ++i) memory.writeRamRecordByte(table + i, maps[i]);
	const frame = [0xdead, 111, 0xfeed, 222, 6, 0xabcd, 9, 2, 0xffff, 333, 7, 444, 9, 0x1234, 6];
	frame.forEach((v, i) => memory.writeRamRecordWord(base + 4 * i, v));
	// The younger header names its parent, not itself. A root's link
	// terminates the walk; the other words in that backing are not roots.
	const parent = base + 192, middle = base + 224;
	memory.writeRamRecordWord(base, 0);
	memory.writeRamRecordWord(parent - 16, 0x80001000);
	memory.writeRamRecordWord(parent - 12, 1);
	memory.writeRamRecordWord(base + 64 + (closure ? 40 : 0), base + 2080);
	memory.writeRamRecordWord(base + 64 + 4 * WordCallRegister.FrameDelta, 16);
	memory.writeRamRecordWord(base + 64 + 4 * WordCallRegister.CallerFunction, parent);
	memory.writeRamRecordWord(base + 64 + 8, 555);
	memory.writeRamRecordWord(base + 64 + 12, 7);
	memory.writeRamRecordWord(base + 128, 0x9000 + 12);
	memory.writeRamRecordWord(base + 128 + 4 * WordCallRegister.FrameDelta, 16);
	memory.writeRamRecordWord(base + 128 + 4 * WordCallRegister.CallerFunction, middle);
	memory.writeRamRecordWord(base + 160, 666);
	memory.writeRamRecordWord(base + 164, 9);
	memory.writeRamRecordWord(base + 128 + 4 * WordCallRegister.Callable, closure ? base + 352 : base + 384);
	memory.writeRamRecordWord(base + 128 + 4 * WordCallRegister.CallableTag, closure ? 7 : 12);
	memory.writeRamRecordWord(base + 352 + 8, base + 384);
	memory.writeRamRecordWord(base + 384 + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, 0x08007000);
	memory.writeRamRecordWord(base + 384 + BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET, table);
	memory.writeRamRecordWord(middle + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, 0x9000);
	memory.writeRamRecordWord(middle + BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET, table);
	memory.writeRamRecordWord(parent + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, base + 2048);
	memory.writeRamRecordWord(parent + BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET, table);
	memory.writeRamRecordWord(output + 68, 1);
	memory.writeRamRecordWord(output + 72, 1);
	const probe = linked.layout.functions.find(fn => fn.codeByteCount > 4)!;
	memory.writeRamRecordWord(output + 84, probe.codeAddress + probe.codeByteCount);
	const raw = linked.layout.functions[0];
	const rom = writeTestBlua32Rom(linked);
	let paused = false;
	for (let offset = 4; offset <= raw.codeByteCount; offset += 4) {
		const site = readBlua32StackMap(rom, raw.stackMapAddress, offset);
		if (site?.linkLane === undefined) continue;
		memory.writeRamRecordWord(output + 92, raw.codeAddress + offset);
		memory.writeRamRecordWord(base + 512 + 4 * site.linkLane, base + 2048 + 48);
		paused = true;
		break;
	}
	assert.ok(paused);
	memory.writeRamRecordWord(base + 508, 0);
	cpu.run(100000);
	assert.equal(memory.readMappedWord(output + 88), 4);
	assert.deepEqual([0, 4, 8].map(n => memory.readMappedWord(output + 176 + n)), [2, 111, 5]);
	assert.equal(memory.readMappedWord(output + 80), probe.address);
	assert.deepEqual(Array.from({ length: 9 }, (_, i) => memory.readMappedWord(output + 4 * i)), [8, 111, 5, 222, 6, 333, 7, 444, 9]);
	assert.deepEqual([64, 68, 72, 76].map(offset => memory.readMappedWord(output + offset)), [12, 0, 0, 20]);
	assert.deepEqual(Array.from({ length: 13 }, (_, i) => memory.readMappedWord(output + 96 + 4 * i)), [12, 666, 9, 555, 7, 111, 5, 222, 6, 333, 7, 444, 9]);
});
