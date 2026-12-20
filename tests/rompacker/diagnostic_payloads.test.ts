import { decodeRomBuildIndex } from '../../toolchain/ts/rompack/rom_index';
import { decodeBlua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols';
import { INSTRUCTION_BYTES } from 'bmsx-spec/blua32/instruction_format';
import { valueTag, ValueTag } from 'bmsx-spec/blua32/value';
import { biosModules } from '../helpers/required_modules';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { asInteger, valueInteger } from 'bmsx-machine/machine/cpu/values/value';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { linkLuaRom, luaSource, writeLuaRom } from '../helpers/lua_rom';
import { parseSystemRomImage } from 'bmsx-spec/rompack/image';
import { CART_ROM_HEADER_BLUA32_DIAGNOSTIC_DIRECTORY_OFFSET } from 'bmsx-spec/bmsx/rom_package';
import { readLE32 } from 'bmsx-common/endian';
import { loadBlua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { createTestSystemCpu } from '../helpers/blua32';
import { materializeCpuCompletionValues, runCompletionClosure, runGuestToHalt } from '../helpers/cpu_test_harness';
import { afterTest } from '../helpers/test_cleanup';

// Real installed BIOS consumers; neither reads the host symbol graph.
const source = `module<entry>
local lines<const> = require('debug/lines')
function lookup(pc) return lines.find(0xffffffff, pc) end
local locations<const> = require('shell/source_location')
bss stored: word
bss location_row: u16[128]
function inspect_location(pc)
	locations.resolve(0xffffffff, pc)
	if not locations.begin_output() then return false end
	return locations.next_row(location_row, 128, 1), location_row
end
local probe_target = function(value, ...)
	local retained = value + 1
	return retained
end
return probe_target(41)`;
const sources = [
	{ path: 'diagnostic_probe', source },
	...biosModules([parseLuaChunk(source, 'diagnostic_probe').chunk], [{ path: 'tty/console', source: 'return { write = function() end, end_line = function() end }' }]),
].map(module => luaSource(`${module.path}.lua`, module.source));

test('all ROMs carry BIOS positions; Studio symbols are external and do not change the ROM', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-diagnostic-payloads-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const executables: Uint8Array[] = [];
	for (const debug of [false, true]) {
		const built = linkLuaRom(sources, { domain: 'system', generatedLuaModules: [], publicModules: [],
			ramByteCount: 0x00400000, optLevel: 0, debug, dataObjects: [] });
		const { rom, index: tooling } = await writeLuaRom('diagnostics', built, { debug, outputDirectory: directory });
		const bytes = new Uint8Array(await readFile(join(directory, rom.file)));
		const index = await decodeRomBuildIndex(bytes, tooling);
		const image = loadBlua32ToolingImage(parseSystemRomImage(bytes), 0, index.symbols === undefined ? undefined : decodeBlua32SymbolsImage(index.symbols))!;
		assert.equal(Buffer.from(bytes).includes(source), false);
		const changed = bytes.slice();
		changed[changed.length - 1] ^= 1;
		await assert.rejects(decodeRomBuildIndex(changed, tooling), /does not match/);
		assert.equal(image.symbols !== null, debug);
		assert.notEqual(readLE32(bytes, CART_ROM_HEADER_BLUA32_DIAGNOSTIC_DIRECTORY_OFFSET), 0);
		executables.push(bytes);
		const { cpu, memory } = createTestSystemCpu({ romBytes: bytes });
		runGuestToHalt(cpu, 100_000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(42)]);

		const metadata = built.linked.symbols.metadata;
		const lookup = cpu.getGlobalByKey(cpu.stringPool.intern('lookup'));
		let maximum = 0;
		const { textAddress } = image.layout.header;
		for (let i = 0; i <= metadata.debugRanges.length; i++) {
			const pc = textAddress + i * INSTRUCTION_BYTES;
			maximum = Math.max(maximum, runCompletionClosure(cpu, lookup, [valueInteger(pc)]));
			const values = materializeCpuCompletionValues(cpu);
			const range = i === metadata.debugRanges.length ? null : metadata.debugRanges[i];
			if (range === null) {
				assert.equal(valueTag(values[0]), ValueTag.Nil);
				continue;
			}
			const [path, size, line, column] = values.map(value => asInteger(value));
			const name = String.fromCharCode(...Array.from({ length: size }, (_, j) => memory.readU8(path + j)));
			assert.equal(name, `${range.path}.lua`);
			assert.equal(line, range.start.line);
			assert.equal(column, range.start.column);
		}
		t.diagnostic(`${metadata.debugRanges.length} instruction slots, maximum lookup cost ${maximum} cycles`);
		const target = image.layout.functions[metadata.functionDisplayNames.indexOf('probe_target')];
		assert.ok(target, 'the fixture contains the named diagnostic target');
		cpu.beginCompletionCall(cpu.getGlobalByKey(cpu.stringPool.intern('inspect_location')), [valueInteger(target.address)]);
		runGuestToHalt(cpu, 100_000);
		const [complete, locationAddress] = materializeCpuCompletionValues(cpu);
		assert.equal(valueTag(complete), ValueTag.True);
		const rows = [locationAddress].map(address => String.fromCharCode(...Array.from({ length: 128 },
			(_, index) => memory.readU8(asInteger(address) + index * 2))).replace(/\0+$/, ''));
		assert.match(rows[0], /^diagnostic_probe\.lua:\d+:\d+$/);
	}
	for (const executable of executables) assert.deepEqual(executable, executables[0], 'metadata choices preserve executable bytes');
});
