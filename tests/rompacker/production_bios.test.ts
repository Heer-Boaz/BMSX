import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readLE32 } from '../../machine/ts/common/endian';
import { parseSystemRomImage } from '../../machine/ts/rompack/image';
import * as D from '../../machine/ts/spec/blua32/diagnostics';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { SYSTEM_ROM_BASE, SYSTEM_ROM_SIZE } from '../../machine/ts/spec/bmsx/memory_map';
import { reportBuildDiagnostics } from '../../scripts/lib/build_reporter';
import { RomArtifactStore } from '../../scripts/rompacker/artifacts';
import { prepareMediaBuild } from '../../scripts/rompacker/build';
import { loadBlua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { blua32SourceRangeAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import { loadRomAssetList } from '../../toolchain/ts/rompack/loader';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { afterTest } from '../helpers/test_cleanup';

test('the full production debug BIOS fits its ROM window and retains both source lookup contracts', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-production-bios-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const store = new RomArtifactStore(join(directory, 'store'));
	const stage = store.staging('production');
	const prepared = await store.withSharedAccess(() => prepareMediaBuild({
		domain: 'system', debug: true, optLevel: 3, force: false, inputAccess: { kind: 'filesystem' },
	}, store, stage, reportBuildDiagnostics));
	assert.equal(prepared.reused, false, 'the production gate must compile all current BIOS inputs');
	assert.deepEqual(prepared.artifact.system.outputs.map(output => output.file), [`system/${SYSTEM_ROM_NAME}.debug.rom`]);
	const bytes = new Uint8Array(await readFile(join(stage, prepared.artifact.system.outputs[0].file)));
	assert.ok(bytes.byteLength <= SYSTEM_ROM_SIZE, 'the complete debug package must fit the hardware window');

	const rom = parseSystemRomImage(bytes);
	const { entries } = await loadRomAssetList(bytes, 'system');
	const tooling = loadBlua32ToolingImage(rom, SYSTEM_ROM_BASE, -1, entries);
	assert.ok(tooling?.symbols, 'the debug ROM retains its embedded host symbol graph');
	const { layout, symbols } = tooling;
	assert.equal(symbols.metadata.debugRanges.length, layout.header.textByteCount / INSTRUCTION_BYTES);
	assert.equal(symbols.metadata.debugInlineCallSiteChainIds.length, symbols.metadata.debugRanges.length);
	assert.equal(symbols.functionAddresses.length, layout.functions.length);
	for (const path of ['kernel/reset', 'compiler/compiler', 'debug/scopes', 'shell/source_location'])
		assert.ok(symbols.metadata.compiledModulePaths.includes(path), `the production module ${path} is included`);

	const modulePath = 'kernel/table_read';
	const source = entries.find(entry => entry.type === 'lua' && entry.resid === modulePath);
	assert.ok(source, 'the original production source is embedded');
	const authored = new Uint8Array(await readFile(`machine/bios/${modulePath}.lua`));
	assert.deepEqual(bytes.subarray(source.start, source.end), authored);
	const word = symbols.metadata.debugRanges.findIndex(range => range?.path === modulePath);
	assert.ok(word >= 0, 'the production table reader has a mapped source instruction');
	const pc = layout.header.textAddress + word * INSTRUCTION_BYTES;
	const range = blua32SourceRangeAtPc(symbols, layout.header.textAddress, pc)!;

	// The public BIOS directory must resolve the same production instruction
	// without consulting the private host symbol graph.
	const directoryOffset = rom.header.blua32DiagnosticDirectoryOffset;
	assert.notEqual(directoryOffset, 0);
	const field = (record: number, offset: number) => readLE32(bytes, directoryOffset + record + offset);
	assert.equal(field(0, D.BLUA32_DIAGNOSTIC_DIRECTORY_FUNCTION_COUNT_OFFSET), layout.functions.length);
	const ranges = field(0, D.BLUA32_DIAGNOSTIC_DIRECTORY_RANGE_TABLE_OFFSET);
	const rangeCount = field(0, D.BLUA32_DIAGNOSTIC_DIRECTORY_RANGE_COUNT_OFFSET);
	let selected = ranges;
	for (let index = 1; index < rangeCount; index++) {
		const record = ranges + index * D.BLUA32_DIAGNOSTIC_RANGE_RECORD_SIZE;
		if (field(record, D.BLUA32_DIAGNOSTIC_RANGE_PC_START_OFFSET) > pc) break;
		selected = record;
	}
	const lineFile = field(selected, D.BLUA32_DIAGNOSTIC_RANGE_LINE_FILE_OFFSET);
	assert.notEqual(lineFile, D.BLUA32_DIAGNOSTIC_NO_SOURCE);
	assert.equal(lineFile >>> 16, range.start.line);
	assert.equal(field(selected, D.BLUA32_DIAGNOSTIC_RANGE_COLUMN_OFFSET), range.start.column);
	const file = field(0, D.BLUA32_DIAGNOSTIC_DIRECTORY_FILE_TABLE_OFFSET)
		+ (lineFile & 0xffff) * D.BLUA32_DIAGNOSTIC_FILE_RECORD_SIZE;
	const pathStart = directoryOffset + field(file, D.BLUA32_DIAGNOSTIC_FILE_PATH_OFFSET);
	const pathBytes = field(file, D.BLUA32_DIAGNOSTIC_FILE_PATH_BYTE_COUNT_OFFSET);
	assert.equal(new TextDecoder().decode(bytes.subarray(pathStart, pathStart + pathBytes)), source.source_path);
	const sourceStart = field(file, D.BLUA32_DIAGNOSTIC_FILE_SOURCE_OFFSET);
	const sourceBytes = field(file, D.BLUA32_DIAGNOSTIC_FILE_SOURCE_BYTE_COUNT_OFFSET);
	assert.deepEqual(bytes.subarray(sourceStart, sourceStart + sourceBytes), authored);
	t.diagnostic(`Production debug/O3 BIOS: ${bytes.byteLength} bytes; ${layout.header.textByteCount} executable text bytes.`);
});
