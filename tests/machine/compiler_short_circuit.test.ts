import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { buildBlua32Image } from '../../toolchain/ts/rompack/blua32_image_builder';
import { createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_execution';

function compileConditions(source: string, optLevel: 0 | 3) {
	const modules = [
		{ path: 'main', source: 'module<entry>\nhalt_until_irq' },
		{ path: 'conditions', source },
		{ path: 'irq', source: 'halt_until_irq' },
		{ path: 'exception', source: 'halt_until_irq' },
	].map(module => ({ ...module, displayPath: module.path + '.lua', chunk: parseLuaChunk(module.source, module.path).chunk }));
	return buildBlua32Image({ domain: 'system', luaModules: modules, generatedLuaModules: [],
		loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel,
		traceStatements: 'erase', resetModule: 'conditions', irqModule: 'irq', exceptionModule: 'exception', biosExports: [] });
}

for (const optLevel of [0, 3] as const) test(`short-circuit values preserve operands and evaluation order at O${optLevel}`, () => {
	const built = compileConditions(`
bss observed: word[12]
bss effects: word
bss input: word[3]
local hit<const> = function(digit, value)
	*effects = *effects * 10 + blua32.payload(digit)
	return value
end
local a, b, c = input[0], input[1], input[2]
local value = (a < b and b < c) and hit(1, 37) or hit(2, 41)
observed[0] = value
observed[1] = *effects
*effects = 0
value = (hit(1, false) and hit(2, 9)) or (hit(3, 0) and hit(4, 53))
observed[2] = value
observed[3] = *effects
*effects = 0
value = (a < b or hit(5, false)) and hit(6, nil)
observed[4] = blua32.tag(value)
observed[5] = *effects
value = (a < b and b < c) and false
observed[6] = blua32.tag(value)
value = (a >= b or not (b < c)) or false
observed[7] = blua32.tag(value)
value = (a < b and b < c) or 0
observed[8] = blua32.tag(value)
value = (a < b and b < c) and blua32.float_from_bits(0xffa12345) or 0
observed[9] = blua32.tag(value)
observed[10] = blua32.payload(value)
value = not (a < b and b < c)
observed[11] = blua32.tag(value)
halt_until_irq
`, optLevel);
	for (const [inputs, expected] of [
		[[1, 2, 3], [37, 1, 53, 134, 0, 6, 1, 1, 2, 4, 0xffa12345, 1]],
		[[3, 2, 1], [41, 2, 53, 134, 1, 5, 1, 2, 3, 3, 0, 2]],
		[[1, 3, 2], [41, 2, 53, 134, 0, 6, 1, 2, 3, 3, 0, 2]],
	] as const) {
		const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(built.linked) });
		const address = (name: string) => built.linked.layout.header.bssAddress
			+ built.object.sections.bss.symbols.find(row => row.name === `module:conditions/bss:${name}`)!.offset;
		inputs.forEach((word, index) => memory.writeMappedWord(address('input') + 4 * index, word));
		runGuestToHalt(cpu, 100_000);
		assert.deepEqual(expected.map((_, index) => memory.readMappedWord(address('observed') + 4 * index)), expected);
	}
});
