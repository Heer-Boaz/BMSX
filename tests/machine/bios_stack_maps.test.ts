import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BLUA32_FUNCTION_RECORD_SIZE, BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET } from '../../machine/ts/spec/blua32/image_format';
import { readBlua32StackMap } from '../../toolchain/ts/rompack/blua32_stack_maps';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

test('the resident linker writes caller-root and tuple descriptors in the BLua32 stack map format', () => {
	const source = `
local linker<const> = require('compiler/linker')
bss observed: u32
local output<const>: *u32 = observed
local owner<const> = {}
local linked<const> = linker.link({
	root_proto_index = 1, const_pool = owner, const_relocations = {},
	protos = {
		{ instruction_words = { 37, 42 }, stack_maps = { { pc_offset = 4, roots = { 0x8000, 0x30000 }, tuples = { { first = 2, count = 3 } } } },
			parameter_count = 0, max_stack = 8, upvalue_records = {} },
		{ instruction_words = { 55 }, stack_maps = { { pc_offset = 0, roots = { 0x8001 }, tuples = {} } },
			parameter_count = 1, max_stack = 9, upvalue_records = {} },
		{ instruction_words = { 77 }, stack_maps = {},
			parameter_count = 0, max_stack = 8, upvalue_records = {} },
	},
})
*output = linked
`;
	const path = 'stack-map-probe';
	const modules = ['compiler/linker', 'compiler/bytecode', 'compiler/stack_maps']
		.map(path => ({ path, source: readFileSync('machine/bios/' + path + '.lua', 'utf8') }));
	modules.push({ path: 'compiler/arena', source: `
module<const>
bss block: u32[48]
local allocate<const> = function(bytes)
	return &block
end
return { allocate = allocate }
` });
	const image = linkManagedTestSystem(source, 3, modules, [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	const symbol = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + symbol.offset;
	runGuestToHalt(cpu, 500_000);
	const records = memory.readMappedWord(address);
	const table = memory.readMappedWord(records + BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET);
	assert.deepEqual(readBlua32StackMap(memory.ramData(), table - RAM_BASE, 4),
		{ roots: Uint32Array.of(0x8000, 0x30000), tuples: [{ first: 2, count: 3 }] });
	const second = memory.readMappedWord(records + BLUA32_FUNCTION_RECORD_SIZE + BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET);
	assert.deepEqual(readBlua32StackMap(memory.ramData(), second - RAM_BASE, 0),
		{ roots: Uint32Array.of(0x8001), tuples: [] });
	assert.equal(memory.readMappedWord(records + 2 * BLUA32_FUNCTION_RECORD_SIZE + BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET), 0);
});
