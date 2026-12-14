import { runProgram } from '../helpers/machine_program';
import { parseRomDocument } from '../../toolchain/ts/rompack/rom_data';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import { BLUA32_IMAGE_ID } from '../../toolchain/ts/rompack/blua32_image';
import { CART_ROM_HEADER_SIZE } from '../../machine/ts/spec/bmsx/rom_package';
import { alignRomAssetOffset } from '../../toolchain/ts/rompack/asset_layout';
import { SYSTEM_BLUA32_IMAGE_LIMIT } from '../../toolchain/ts/rompack/system';
import {
	parseCartHeader,
} from '../../machine/ts/rompack/format';
import type { RomAsset } from '../../toolchain/ts/rompack/assets';
import { buildRomAssetAddressLinkValuesFromSymbols } from '../../toolchain/ts/rompack/asset_symbols';
import { loadRomAssetList } from '../../toolchain/ts/rompack/loader';
import { BLUA32_DIAGNOSTICS_IMAGE_ID } from '../../toolchain/ts/rompack/blua32_diagnostics';
import {
	buildBlua32Tail,
	layoutBlua32PublicAssets,
} from '../../toolchain/ts/rompack/blua32_tail';
import {
	buildRomBlua32Tail,
	finalizeRompack,
} from '../../scripts/rompacker/rombuilder';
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

test('BLua32 asset relocation keeps final payload lengths concrete', () => {
	const values = buildRomAssetAddressLinkValuesFromSymbols([{
		name: 'data_events',
		assetId: 'events',
		assetType: 'data',
		payloadId: 'cart',
		offset: 0x1234,
		address: 0x00801234,
		byteLength: 6156,
	}]);
	assert.deepEqual(Array.from(values), [['data_events_addr', 0x00801234]]);
});

test('system rebuilds compact assets behind the actual image while preserving payloads, metadata and the program base', async () => {
	await rm(ROOT, { recursive: true, force: true });
	try {
		await mkdir(ROOT, { recursive: true });
		const initialSource = 'return 1';
		const authoredData = '# Tooling source, not a decoded runtime asset\nfont: "terminal"\n';
		const assets: RomAsset[] = [
			luaAsset(initialSource),
			{
				resid: 'sprite',
				type: 'image',
				buffer: Buffer.from([0x11, 0x22, 0x33]),
				imgmeta: {
					width: 1,
					height: 1,
					texture_u: 0,
					texture_v: 0,
					gx_source_x: 768,
					gx_source_y: 960,
				},
			},
			{
				resid: 'terminal-font',
				type: 'data',
				buffer: Buffer.from([0x44, 0x55, 0x66, 0x77]),
				sourcemeta: { text: authoredData },
			},
		];
		const blua32 = buildRomBlua32Tail(assets, {
			generatedLuaModules: [],
			includeDiagnostics: true,
			includeSymbols: true,
			optLevel: 0,
			includeSources: true,
			domain: 'system',
			ramByteCount: LINK_RAM_BYTES,
			publicModules: [],
		});
		await finalizeRompack('tail', {
			debug: true,
			outputDirectory: ROOT,
			blua32,
		});

		const initialPayload = new Uint8Array(await readFile(join(ROOT, 'tail.debug.rom')));
		const index = { ...await loadRomAssetList(initialPayload, 'system', await readFile(join(ROOT, 'tail.debug.rom.studio'))), cart_manifest: null };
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
		const changed = buildBlua32Image({
			luaModules: parseBlua32SourceModules([luaAsset(changedSource)]),
			generatedLuaModules: [],
			optLevel: 0,
			traceStatements: 'erase',
			domain: 'system',
			ramByteCount: LINK_RAM_BYTES,
			publicModules: [],
		});
		const editedSpriteBytes = Uint8Array.of(0xaa, 0xbb, 0xcc, 0xdd, 0xee);
		const systemLayer = { id: 'system' as const, index, bytes: initialPayload };
		const prelinkedAssetLayout = layoutBlua32PublicAssets(
			systemLayer,
			changed.linked.bytes.byteLength,
			{ assetEdits: [['image', 'sprite', editedSpriteBytes]] },
		);
		const largerImageAssetLayout = layoutBlua32PublicAssets(
			systemLayer,
			changed.linked.bytes.byteLength + 0x10000,
			{ assetEdits: [['image', 'sprite', editedSpriteBytes]] },
		);
		const prelinkedSprite = prelinkedAssetLayout.entries.find(entry => entry.resid === 'sprite')!;
		const largerImageSprite = largerImageAssetLayout.entries.find(entry => entry.resid === 'sprite')!;
		const prelinkedFont = prelinkedAssetLayout.entries.find(entry => entry.resid === 'terminal-font')!;
		assert.ok(prelinkedFont.start! >= imageStart + changed.linked.bytes.byteLength);
		assert.equal(prelinkedFont.end! - prelinkedFont.start!, fontEnd - fontStart);
		assert.equal(prelinkedSprite.start! + 0x10000, largerImageSprite.start);
		assert.equal(prelinkedSprite.end! + 0x10000, largerImageSprite.end);
		assert.equal(prelinkedSprite.end! - prelinkedSprite.start!, editedSpriteBytes.byteLength);
		assert.ok(prelinkedSprite.end! <= prelinkedFont.start!);
		assert.equal(prelinkedAssetLayout.payloadEnd + 0x10000, largerImageAssetLayout.payloadEnd);
		assert.equal(prelinkedAssetLayout.nextOffset + 0x10000, largerImageAssetLayout.nextOffset);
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
		assert.ok(movedSprite.start! >= rebuiltImageEntry.end!);
		assert.equal(movedSprite.imgmeta, spriteEntry.imgmeta, 'installed tooling retains decoded image metadata without re-decoding');
		assert.equal(rebuilt.index.entries.find(entry => entry.resid === 'terminal-font')!.sourcemeta, fontEntry.sourcemeta,
			'asset relocation retains the installed authored-source provenance');
		assert.equal(rebuiltHeader.manifestOffset, initialHeader.manifestOffset);
		assert.equal(rebuiltHeader.manifestLength, initialHeader.manifestLength);
		assert.deepEqual(rebuilt.bytes.subarray(CART_ROM_HEADER_SIZE, imageStart), immutableBody);
		assert.deepEqual(rebuilt.bytes.subarray(movedSprite.start, movedSprite.end), spriteBytes);
		assert.ok(rebuiltImageEntry.end! > initialImageEnd);

		const assetEdited = buildBlua32Tail(
			systemLayer,
			changed.linked,
			changed.diagnosticSources,
			{ assetEdits: [['image', 'sprite', editedSpriteBytes]] },
		);
		const assetEditedFont = assetEdited.index.entries.find(entry => entry.resid === 'terminal-font')!;
		const assetEditedSprite = assetEdited.index.entries.find(entry => entry.resid === 'sprite')!;
		assert.equal(assetEditedFont.start, prelinkedFont.start);
		assert.equal(assetEditedFont.end, prelinkedFont.end);
		assert.deepEqual(assetEdited.bytes.subarray(assetEditedFont.start, assetEditedFont.end), fontBytes);
		assert.notEqual(assetEditedSprite.start, spriteStart);
		assert.deepEqual(
			assetEdited.bytes.subarray(assetEditedSprite.start!, assetEditedSprite.end!),
			editedSpriteBytes,
		);

		const editedFontBytes = Uint8Array.of(0x91, 0x92, 0x93);
		const batchEdited = buildBlua32Tail(
			systemLayer,
			changed.linked,
			changed.diagnosticSources,
			{
				assetEdits: [
					['image', 'sprite', editedSpriteBytes],
					['data', 'terminal-font', editedFontBytes],
				],
			},
		);
		const batchEditedFont = batchEdited.index.entries.find(entry => entry.resid === 'terminal-font')!;
		const batchEditedSprite = batchEdited.index.entries.find(entry => entry.resid === 'sprite')!;
		assert.deepEqual(
			batchEdited.bytes.subarray(batchEditedFont.start!, batchEditedFont.end!),
			editedFontBytes,
		);
		assert.deepEqual(
			batchEdited.bytes.subarray(batchEditedSprite.start!, batchEditedSprite.end!),
			editedSpriteBytes,
		);
		const batchSource = batchEdited.index.entries.find(entry => entry.resid === 'entry')!;
		assert.equal(batchSource.buffer, sourceEntry.buffer);
		assert.equal(batchEdited.index.entries.find(entry => entry.resid === 'terminal-font')!.sourcemeta!.text, authoredData);
	} finally {
		await rm(ROOT, { recursive: true, force: true });
	}
});

test('a document links a binary span behind the final system image, not its provisional base', async () => {
	await mkdir(ROOT, { recursive: true });
	try {
		const assets: RomAsset[] = [
			luaAsset(`local assets<const> = require('bmsx/system_assets')
local rows = assets.data_records
local ref<const>: *rom_span = rows[1].source
local bytes<const>: *u8 = ref.addr
return ref.bytes, bytes[0], bytes[ref.bytes - 1]`),
			{ type: 'data', resid: 'records', document: parseRomDocument('records.yaml', '- source: { $asset: bin:payload }') },
			{ type: 'bin', resid: 'payload', buffer: Uint8Array.of(17, 43, 61) },
		];
		const blua32 = buildRomBlua32Tail(assets, {
			generatedLuaModules: [], includeDiagnostics: false, includeSymbols: false,
			optLevel: 3, includeSources: false, domain: 'system', ramByteCount: LINK_RAM_BYTES, publicModules: [],
		});
		await finalizeRompack('spans', { debug: false, outputDirectory: ROOT, blua32 });
		const rom = await readFile(join(ROOT, 'spans.rom'));
		assert.deepEqual(runProgram({ rom }).outcome, { values: [3, 17, 61] });
	} finally {
		await rm(ROOT, { recursive: true, force: true });
	}
});
