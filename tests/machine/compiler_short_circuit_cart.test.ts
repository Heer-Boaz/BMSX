import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { IO_CART_SELECT } from '../../machine/ts/spec/bmsx/io';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import { linkCartBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { cartridgeSlots } from '../helpers/cartridge';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { linkManagedTestSystem, TEST_CART_TRANSFER_SOURCE } from '../helpers/managed_system';

const source = `
bss observed: word[17]
bss effects: word
local comparisons = function(a, b)
	return ((a == b) and 1 or 0) | ((a ~= b) and 2 or 0)
		| ((a < b) and 4 or 0) | ((a <= b) and 8 or 0)
		| ((a > b) and 16 or 0) | ((a >= b) and 32 or 0)
end
local operations = { comparisons }
local function report(slot, a, b)
	observed[slot] = operations[1](a, b)
end
report(0, 1, 2)
report(1, 2, 1)
report(2, 2, 2)
report(3, 1.5, 2)
report(4, 2, 1.5)
report(5, 2.0, 2)
report(6, 16777217, 16777216.0)
local nan = blua32.float_from_bits(0x7fc01234)
report(7, nan, nan)
report(8, -0.0, 0)
report(9, 'alpha', 'beta')
local function hit(digit, value)
	*effects = *effects * 10 + digit
	return value
end
local value = (hit(1, false) and hit(2, 9)) or (hit(3, 0) and hit(4, 53))
observed[10], observed[11] = value, *effects
*effects = 0
value = (hit(5, nil) or hit(6, false)) and hit(7, true)
observed[12], observed[13] = blua32.tag(value), *effects
*effects = 0
value = (hit(8, 37) or hit(9, 41)) and blua32.float_from_bits(0xffa12345)
observed[14], observed[15], observed[16] = blua32.tag(value), blua32.payload(value), *effects
halt_until_irq
`;

test('ordinary cart functions preserve comparisons and short-circuit operands', async t => {
	const system = linkManagedTestSystem(TEST_CART_TRANSFER_SOURCE, 3);
	const systemRomBytes = writeTestBlua32Rom(system);
	for (const optLevel of [0, 3] as const) await t.test(`O${optLevel}`, () => {
		const program = compileLuaChunkToProgram(parseLuaChunk(source, 'conditions-cart').chunk, [],
			{ entrySource: source, optLevel, biosFunctions: system.biosImports.functions });
		const object = encodeCompiledProgramObject(program);
		const cart = linkCartBlua32Image(system.biosImports, object, program.metadata,
			CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
		const runtime = new Runtime({ systemRomBytes, cartridgeSlots: cartridgeSlots(writeTestBlua32Rom(cart)),
			machineModel: PSX_MACHINE_SPEC },
		{ sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} });
		runtime.boot();
		const { cpu, memory } = runtime.machine;
		memory.writeMappedWord(IO_CART_SELECT, 0);
		runGuestToHalt(cpu, 20_000_000);
		assert.equal(cpu.activeCartridgeSlot(), 0);
		const symbol = object.sections.bss.symbols.find(row => row.name.endsWith('/bss:observed'))!;
		const observed = cart.layout.header.bssAddress + symbol.offset;
		assert.deepEqual(Array.from({ length: 17 }, (_, i) => memory.readMappedWord(observed + 4 * i)),
			[14, 50, 41, 14, 50, 41, 50, 2, 41, 14, 53, 134, 1, 56, 4, 0xffa12345, 8]);
	});
});
