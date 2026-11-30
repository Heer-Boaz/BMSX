import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { runGuestToHalt } from '../helpers/cpu_execution';

const locals = Array.from({ length: 4100 }, (_, index) => `v${index}`).join(',');
const values = Array(4100).fill('1').join(',');

for (const optLevel of [0, 3] as const) {
	test(`table constants retain their language tags above 4095 logical registers at O${optLevel}`, () => {
		const linked = linkManagedTestSystem(`
bss observed: word[6]
bss published: word
local a, b, c, d, e, f
do
local t = {true, x = false, f = 3.5}
*published = blua32.payload(t)
local ${locals} = ${values}
t.x = true
t[1] = false
t.f = 6.25
t.missing = 'wide constant'
a, b, c, d, e, f = blua32.tag(t.x), blua32.tag(t[1]), blua32.tag(t.f),
	blua32.payload(t.f), t.missing == 'wide constant' and 1 or 0, blua32.tag(t.absent)
end
observed[0], observed[1], observed[2], observed[3], observed[4], observed[5] = a, b, c, d, e, f
halt_until_irq
`, optLevel);
		const { cpu, memory } = bootManagedTestSystem(linked);
		runGuestToHalt(cpu, 2_000_000);
		const symbol = linked.object.sections.bss.symbols.find(row => row.name === 'module:main/bss:observed')!;
		const address = linked.layout.header.bssAddress + symbol.offset;
		assert.deepEqual(Array.from({ length: 6 }, (_, i) => memory.readMappedWord(address + 4 * i)), [2, 1, 4, 0x40c80000, 1, 0]);
	});
}
