import assert from 'node:assert/strict';
import test from 'node:test';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

test('the supervisor image-bind service returns its status in the issuing word lane', () => {
	const path = 'image-bind-status';
	const image = linkManagedTestSystem(`
local requests<const> = require('kernel/heap_control_ids')
bss observed: u32[2]
local words<const>: *u32 = observed
words[0] = blua32.svc_value(requests.bind_live_image, 0, 0, 0, 0, 0, 0) + 17
words[1] = blua32.svc_value(requests.bind_live_image, observed, observed, 0, 0, 0, 0) + 17
`, 3, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	const backing = cpu.backingAddress;
	runGuestToHalt(cpu, 1_000_000);
	const symbol = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const output = image.layout.header.bssAddress + symbol.offset;
	assert.equal(cpu.backingAddress, backing);
	assert.deepEqual([memory.readMappedWord(output), memory.readMappedWord(output + 4)], [17, 19]);
});
