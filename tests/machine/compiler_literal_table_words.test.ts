import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { runGuestToHalt } from '../helpers/cpu_execution';

test('ROM literal tables retain software types across indexed constant loads', () => {
	const path = 'literal-pair-probe';
	const image = linkManagedTestSystem(`
bss observed: u32[6]
local output<const>: *u32 = observed
local fields = { a = 4, b = false, c = 'hi', d = true, e = 3.5, f = nil, g = 19, h = 20 }
output[0] = fields.a
output[1] = blua32.tag(fields.b)
output[2] = blua32.tag(fields.c)
output[3] = blua32.tag(fields.d)
output[4] = blua32.tag(fields.e)
output[5] = blua32.tag(fields.f)
`, 3, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	runGuestToHalt(cpu, 2_000_000);
	const symbol = image.object.sections.bss.symbols.find(s => s.name === `module:${path}/bss:observed`)!;
	const base = image.layout.header.bssAddress + symbol.offset;
	assert.deepEqual(Array.from({ length: 6 }, (_, i) => memory.readMappedWord(base + 4 * i)), [4, 1, 5, 2, 4, 0]);
});
