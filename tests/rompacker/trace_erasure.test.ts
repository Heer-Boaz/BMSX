import { valueInteger } from 'bmsx-machine/machine/cpu/values/value';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { compileCart } from '../../scripts/rompacker/compile';
import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';
import { CART_ROM_BASE } from 'bmsx-spec/bmsx/memory_map';
import { BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET } from 'bmsx-spec/bmsx/rom_header';
import { decodeBlua32RomImage } from '../../toolchain/ts/rompack/blua32_image';
import { createTestBlua32PairCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';
import { afterTest } from '../helpers/test_cleanup';

test('the O3 cartridge erases trace payloads without changing execution', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-trace-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const entry = join(root, 'entry.lua');
	await writeFile(join(root, 'fixture.rommanifest'), 'shortname: fixture\ntitle: Fixture\nbuttons: []\nhardware:\n  - type: rom\n');
	await writeFile(entry, `module<entry>
local count = 0
blua32.trace_sink((function() count = count + 1; return {} end)(), 'event.emit', {})
for i = 1, 100 do
  blua32.trace((function() count = count + 1; return {} end)(), 'event.emit', 'erased-payload', i)
  count = count + i
end
return count`);
	const inputs = await prepareRomInputs([], [entry], { kind: 'filesystem' }, [], join(root, 'fixture.rommanifest'));
	const system = linkTestSystemBlua32(compileLuaSource(`cop0.exec = mem[${CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET}]`));
	await compileCart({ inputs, sourceFiles: [entry], target: 'fixture', attachments: [],
		bios: { path: 'bios.rom', bytes: Buffer.from(system.romBytes) }, recipe: { domain: 'cart', optLevel: 3, projectRoot: root },
	}, join(root, 'out'), () => {});
	const rom = new Uint8Array(await readFile(join(root, 'out', 'fixture.rom')));
	const image = decodeBlua32RomImage(rom, CART_ROM_BASE, system.biosImports.base)!;
	const { cpu } = createTestBlua32PairCpu({ systemRomBytes: system.romBytes, cartRomBytes: rom });
	runGuestToHalt(cpu, 100_000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(5050)]);
	assert.ok(![...image.strings.values()].includes('erased-payload'));
});
