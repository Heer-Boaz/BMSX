import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseSystemRomImage } from 'bmsx-spec/rompack/image';
import { INSTRUCTION_BYTES } from 'bmsx-spec/blua32/instruction_format';
import { SYSTEM_ROM_BASE, SYSTEM_ROM_SIZE } from 'bmsx-spec/bmsx/memory_map';
import { reportBuildDiagnostics } from '../../scripts/lib/build_reporter';
import { captureBios } from '../../scripts/rompacker/bios_build';
import { stageUnit } from '../../scripts/rompacker/stage';
import { loadBlua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { decodeBlua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols';
import { decodeRomBuildIndex } from '../../toolchain/ts/rompack/rom_index';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { afterTest } from '../helpers/test_cleanup';

test('the production BIOS fits its ROM window and has the same source map with and without external symbols', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-production-bios-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	await stageUnit(await captureBios({ debug: true, optLevel: 3 }, reportBuildDiagnostics), directory, reportBuildDiagnostics);
	const bytes = new Uint8Array(await readFile(join(directory, `system/${SYSTEM_ROM_NAME}.debug.rom`)));
	assert.ok(bytes.byteLength <= SYSTEM_ROM_SIZE, 'the complete debug package must fit the hardware window');

	const rom = parseSystemRomImage(bytes);
	const { symbols: external } = await decodeRomBuildIndex(bytes, await readFile(join(directory, `system/${SYSTEM_ROM_NAME}.debug.d/index.bin`)));
	const tooling = loadBlua32ToolingImage(rom, SYSTEM_ROM_BASE, decodeBlua32SymbolsImage(external!));
	assert.ok(tooling?.symbols, 'Studio supplies the host symbol graph');
	const { layout, symbols } = tooling;
	assert.equal(symbols.metadata.debugRanges.length, layout.header.textByteCount / INSTRUCTION_BYTES);
	assert.equal(symbols.metadata.debugInlineCallSiteChainIds.length, symbols.metadata.debugRanges.length);
	assert.equal(symbols.functionAddresses.length, layout.functions.length);
	for (const path of ['main', 'base', 'table', 'kernel/interrupts'])
		assert.ok(symbols.metadata.compiledModulePaths.includes(path), `the production module ${path} is included`);

	const directoryOffset = rom.header.blua32DiagnosticDirectoryOffset;
	assert.notEqual(directoryOffset, 0);
	await stageUnit(await captureBios({ debug: false, optLevel: 3 }, reportBuildDiagnostics), directory, reportBuildDiagnostics);
	const release = await readFile(join(directory, `system/${SYSTEM_ROM_NAME}.rom`));
	assert.deepEqual(new Uint8Array(release), bytes);
	t.diagnostic(`Production O3 BIOS: ${bytes.length} bytes; ${bytes.length - directoryOffset} bytes of diagnostics.`);
});
