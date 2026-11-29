import assert from 'node:assert/strict';
import test from 'node:test';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

test('guest length dispatch invokes the selected method once and takes only its first result', () => {
	const path = 'guest_length';
	const image = linkManagedTestSystem(`
local setmeta<const> = require('kernel/set_metatable')
bss observed: word
local calls = 0
local subject = {}
setmeta(subject, { __len = function(a, b)
	if a == subject and b == subject then calls = calls + 1 end
	return 17, 91
end })
local function size(x) return #x end
local n, extra = size(subject)
if calls == 1 and extra == nil and size('abc') == 3 and size({7, false}) == 2 then
	*observed = n
end
`, 3, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	runGuestToHalt(cpu, 1_000_000);
	const result = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	assert.equal(memory.readMappedWord(image.layout.header.bssAddress + result.offset), 17);
});
