import { runProgram } from '../helpers/machine_program';
import { parseRomDocument } from '../../cartlib/tools/rom_data';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import { BLUA32_IMAGE_ID } from '../../toolchain/ts/rompack/blua32_image';
import { CART_ROM_HEADER_SIZE } from '../../machine/ts/spec/bmsx/rom_package';
import { SYSTEM_BLUA32_IMAGE_LIMIT } from '../../toolchain/ts/rompack/system';
import {
	parseCartHeader,
} from '../../machine/ts/rompack/format';
import type { RomAsset } from '../../cartlib/tools/assets';
import { loadRomAssetList } from '../../cartlib/tools/loader';
import { BLUA32_DIAGNOSTICS_IMAGE_ID } from '../../toolchain/ts/rompack/blua32_diagnostics';
import { buildBlua32Tail } from '../../cartlib/tools/blua32_tail';
import { linkAssetRom, writeAssetRom } from '../helpers/asset_rom';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import {
	buildBlua32Image,
	parseBlua32SourceModules,
} from '../../toolchain/ts/rompack/blua32_image_builder';

const ROOT = join(process.cwd(), 'tmp', 'blua32-tail-layout-test');
const ENTRY_PATH = 'entry.lua';
const LINK_RAM_BYTES = 0x00400000;

function luaAsset(source: string): RomAsset {
	const entrySource = `module<entry>\n${source}`;
	return {
		resid: 'entry',
		type: 'lua',
		buffer: Buffer.from(entrySource),
		program_module: true,
		source_path: ENTRY_PATH,
	};
}

test('system rebuilds relink linked payloads into the actual image while preserving them, metadata and the program base', async () => {
	await rm(ROOT, { recursive: true, force: true });
	try {
		await mkdir(ROOT, { recursive: true });
		const initialSource = 'return 1';
		const authoredData = '# Tooling source, not a decoded runtime asset\nfont: "terminal"\n';
		const assets: RomAsset[] = [
			luaAsset(initialSource),
			{
				resid: 'sprite',
				type: 'bin',
				buffer: Buffer.from([0x11, 0x22, 0x33]),
			},
			{
				resid: 'terminal-font',
				type: 'data',
				buffer: Buffer.from([0x44, 0x55, 0x66, 0x77]),
				sourcemeta: { text: authoredData },
			},
		];
		const built = linkAssetRom(assets, {
			generatedLuaModules: [],
			debug: true,
			optLevel: 0,
			domain: 'system',
			ramByteCount: LINK_RAM_BYTES,
			publicModules: [],
		});
		const { index: indexBytes, resources } = await writeAssetRom('tail', built, { debug: true, outputDirectory: ROOT });

		const initialPayload = new Uint8Array(await readFile(join(ROOT, 'tail.debug.rom')));
		const index = { ...await loadRomAssetList(initialPayload, 'system', indexBytes, resources), cart_manifest: null };
		for (const id of [BLUA32_IMAGE_ID, BLUA32_DIAGNOSTICS_IMAGE_ID])
			assert.equal(index.entries.find(entry => entry.resid === id)!.source_path, undefined, 'generated records have identity, not a fabricated source file');
		const imageEntry = index.entries.find(entry => entry.resid === BLUA32_IMAGE_ID)!;
		const sourceEntry = index.entries.find(entry => entry.type === 'lua' && entry.resid === 'entry')!;
		const fontEntry = index.entries.find(entry => entry.resid === 'terminal-font')!;
		const spriteEntry = index.entries.find(entry => entry.resid === 'sprite')!;
		const initialHeader = parseCartHeader(initialPayload);
		const imageStart = imageEntry.start!;
		const initialImageEnd = imageEntry.end!;
		assert.equal(sourceEntry.start, undefined);
		assert.ok(initialPayload.byteLength < SYSTEM_BLUA32_IMAGE_LIMIT);
		const spriteStart = spriteEntry.start!;
		const spriteEnd = spriteEntry.end!;
		const spriteBytes = initialPayload.slice(spriteStart, spriteEnd);
		const fontStart = fontEntry.start!;
		const fontEnd = fontEntry.end!;
		const fontBytes = initialPayload.slice(fontStart, fontEnd);
		const immutableBody = initialPayload.slice(CART_ROM_HEADER_SIZE, imageStart);

		const changedSource = `local value = 0\n${'value = value + 1\n'.repeat(128)}return value`;
		const systemLayer = { id: 'system' as const, index, bytes: initialPayload };
		const changedEntry = `module<entry>\n${changedSource}`;
		const changed = buildBlua32Image({
			luaModules: parseBlua32SourceModules([{ path: toLuaModulePath(ENTRY_PATH), displayPath: ENTRY_PATH, source: changedEntry },
				...index.entries.filter(entry => entry.type === 'lua' && entry.resid !== 'entry')
					.map(entry => ({ path: entry.resid, displayPath: entry.source_path!, source: Buffer.from(entry.buffer!).toString('utf8') }))]),
			generatedLuaModules: [],
			optLevel: 0,
			traceStatements: 'erase',
			domain: 'system',
			dataObjects: index.objects,
			ramByteCount: LINK_RAM_BYTES,
			publicModules: [],
		});
		const rebuilt = buildBlua32Tail(
			systemLayer,
			changed.linked,
			changed.diagnosticSources,
		);
		const rebuiltHeader = parseCartHeader(rebuilt.bytes);
		assert.equal(rebuilt.index.symbols, changed.linked.symbols);
		const rebuiltImageEntry = rebuilt.index.entries.find(entry => entry.resid === BLUA32_IMAGE_ID)!;
		assert.ok(rebuilt.index.entries.every(entry => entry.payload_id === 'system'));

		assert.equal(rebuiltImageEntry.start, imageStart);
		const movedSprite = rebuilt.index.entries.find(entry => entry.resid === 'sprite')!;
		assert.ok(movedSprite.start! >= rebuiltImageEntry.start! && movedSprite.end! <= rebuiltImageEntry.end!);
		assert.equal(rebuilt.index.entries.find(entry => entry.resid === 'terminal-font')!.sourcemeta, fontEntry.sourcemeta,
			'asset relocation retains the installed authored-source provenance');
		assert.equal(rebuiltHeader.manifestOffset, initialHeader.manifestOffset);
		assert.equal(rebuiltHeader.manifestLength, initialHeader.manifestLength);
		assert.deepEqual(rebuilt.bytes.subarray(CART_ROM_HEADER_SIZE, imageStart), immutableBody);
		assert.deepEqual(rebuilt.bytes.subarray(movedSprite.start, movedSprite.end), spriteBytes);
		const movedFont = rebuilt.index.entries.find(entry => entry.resid === 'terminal-font')!;
		assert.deepEqual(rebuilt.bytes.subarray(movedFont.start, movedFont.end), fontBytes);
		assert.ok(rebuiltImageEntry.end! > initialImageEnd);

	} finally {
		await rm(ROOT, { recursive: true, force: true });
	}
});

test('a document links a binary payload at its final address in the system image', async () => {
	await mkdir(ROOT, { recursive: true });
	try {
		const assets: RomAsset[] = [
			luaAsset(`local assets<const> = require('cart_assets')
local rows = assets.data_records
local bytes<const>: *u8 = rows[1].source
return assets.bin_payload_len, bytes[0], bytes[assets.bin_payload_len - 1]`),
			{ type: 'data', resid: 'records', document: parseRomDocument('records.yaml', '- source: { $asset: bin:payload }') },
			{ type: 'bin', resid: 'payload', buffer: Uint8Array.of(17, 43, 61) },
		];
		const built = linkAssetRom(assets, {
			generatedLuaModules: [], debug: false,
			optLevel: 3, domain: 'system', ramByteCount: LINK_RAM_BYTES, publicModules: [],
		});
		await writeAssetRom('spans', built, { debug: false, outputDirectory: ROOT });
		const rom = await readFile(join(ROOT, 'spans.rom'));
		assert.deepEqual(runProgram({ rom }).outcome, { values: [3, 17, 61] });
	} finally {
		await rm(ROOT, { recursive: true, force: true });
	}
});
