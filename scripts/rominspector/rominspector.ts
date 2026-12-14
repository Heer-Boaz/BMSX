#!/usr/bin/env node
// ROM Pack Inspector CLI
// Usage: npx tsx scripts/rominspector/rominspector.ts <romfile> [--bios <path>] [--ui] [--list-assets] [--manifest] [--blua32-asm] [--blua32-symbols]

import * as fs from 'fs/promises';
import { parseArgs } from 'node:util';
import * as path from 'node:path';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BLUA32_SYSTEM_IMAGE_BASE, type Blua32ImageBase } from '../../toolchain/ts/rompack/blua32_image';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { parseCartHeader, type CartRomHeader } from '../../machine/ts/rompack/format';
import type { RomAsset } from '../../toolchain/ts/rompack/assets';
import type { CartManifest } from '../../machine/ts/rompack/manifest';
import { collectRomAssetSymbols } from '../../toolchain/ts/rompack/asset_symbols';
import { DEFAULT_BUILD_STORE, RomArtifactStore } from '../rompacker/artifacts';
import { loadRomAssetList, parseCartridgeIndex } from '../../toolchain/ts/rompack/loader';
import {
	buildManifestAsset,
	disassembleBlua32Image,
	formatByteSize,
	formatNumberAsHex,
	loadBlua32ImageFromAssets,
	sortAssetsById,
} from './shared';
import { inspectRom, romAssetByteLength } from '../../toolchain/ts/rompack/inspection';
import { runNativeInspectorUI } from './native_ui';
import { generateCycleCostReport } from './cycle_cost_analysis';

let assetList: RomAsset[] = [];
async function loadRompackFromFile(romfile: string): Promise<Uint8Array> {
	console.log(`Reading ROM file from "${romfile}"...`);
	const raw = await fs.readFile(romfile);
	console.log(`Read ${formatByteSize(raw.byteLength)} from ROM file.`);
	return raw;
}

/**
 * Print asset list to stdout in a tabular format (CLI mode).
 */
function printTable(headers: string[], rows: string[][]): void {
	const colWidths = headers.map((header, idx) => {
		let max = header.length;
		for (const row of rows) {
			const len = row[idx].length;
			if (len > max) max = len;
		}
		return max;
	});
	const formatRow = (cols: string[]) => cols.map((col, idx) => col.padEnd(colWidths[idx])).join(' | ').trimEnd();

	console.log(formatRow(headers));
	console.log(colWidths.map(width => '-'.repeat(width)).join('-+-'));
	for (const row of rows) {
		console.log(formatRow(row));
	}
}

function printAssetList(assets: RomAsset[], romByteLength: number): void {
	const offsetHexWidth = romByteLength > 1 ? (romByteLength - 1).toString(16).length : 1;
	const headers = ['id', 'type', 'path', 'size', 'buffer-start', 'buffer-end'];
	const rows = sortAssetsById(assets).map(asset => {
		const sourcePath = asset.source_path ?? asset.normalized_source_path;
		const path = sourcePath === undefined ? '<none>' : sourcePath;
		const hasBufferRange = asset.start !== undefined && asset.end !== undefined;
		const size = romAssetByteLength(asset);
		const bufferStart = asset.start !== undefined ? formatNumberAsHex(asset.start, offsetHexWidth) : '';
		const bufferEnd = asset.end !== undefined ? formatNumberAsHex(asset.end, offsetHexWidth) : '';
		return [
			String(asset.resid),
			String(asset.type),
			path,
			(hasBufferRange || asset.model_texture_start !== undefined || asset.collision_bin_start !== undefined) ? formatByteSize(size) : '',
			bufferStart,
			bufferEnd,
		];
	});
	printTable(headers, rows);
}

function printAssetSymbols(assets: RomAsset[]): void {
	const symbols = collectRomAssetSymbols(assets, 'cart');
	let addressHexWidth = 1;
	for (let index = 0; index < symbols.length; index += 1) {
		const endAddressWidth = (symbols[index].address + symbols[index].byteLength).toString(16).length;
		if (endAddressWidth > addressHexWidth) {
			addressHexWidth = endAddressWidth;
		}
	}
	const rows = symbols.map(symbol => [
		symbol.name,
		symbol.assetType,
		symbol.assetId,
		symbol.payloadId,
		formatNumberAsHex(symbol.address, addressHexWidth),
		formatByteSize(symbol.byteLength),
	]);
	printTable(['symbol', 'type', 'asset', 'payload', 'address', 'length'], rows);
}

function printManifest(manifest: CartManifest | null, projectRootPath: string | null): void {
	if (!manifest) {
		console.log('Manifest: <missing>');
		return;
	}
	const payload = projectRootPath ? { project_root_path: projectRootPath, manifest } : { manifest };
	console.log(JSON.stringify(payload, null, 2));
}

// A cart's image names its BIOS Strings: decoding it needs the BIOS it was built against.
async function loadImageBase(romfile: string, header: CartRomHeader, biosPath: string | undefined): Promise<Blua32ImageBase> {
	if (header.blua32ImageByteCount === 0 || header.blua32StartupFunctionAddress < CART_ROM_BASE) return BLUA32_SYSTEM_IMAGE_BASE;
	const bios = biosPath ?? path.join(path.dirname(romfile), 'system', romfile.endsWith('.debug.rom') ? 'bmsx-bios.debug.rom' : 'bmsx-bios.rom');
	return readBlua32BiosImports(new Uint8Array(await fs.readFile(bios))).base;
}

async function main() {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			ui: { type: 'boolean' },
			'ui-native': { type: 'boolean' },
			'list-assets': { type: 'boolean' },
			'asset-symbols': { type: 'boolean' },
			manifest: { type: 'boolean' },
			'blua32-asm': { type: 'boolean' },
			'blua32-symbols': { type: 'boolean' },
			'cycle-cost': { type: 'boolean' },
			bios: { type: 'string' },
			'store-dir': { type: 'string' },
		},
	});
	const uiFlag = values.ui === true;
	const nativeUiFlag = values['ui-native'] === true;
	const listAssetsFlag = values['list-assets'] === true;
	const assetSymbolsFlag = values['asset-symbols'] === true;
	const manifestFlag = values.manifest === true;
	const blua32AsmFlag = values['blua32-asm'] === true;
	const blua32SymbolsFlag = values['blua32-symbols'] === true;
	const cycleCostFlag = values['cycle-cost'] === true;
	const romfile = positionals[0];

	if (!romfile) {
		console.error('Usage: npx tsx scripts/rominspector/rominspector.ts <romfile> [--bios <path>] [--ui] [--ui-native] [--list-assets] [--asset-symbols] [--blua32-asm] [--blua32-symbols] [--cycle-cost]');
		console.error('Options:');
		console.error(`  --store-dir <dir>   Build cache used by the ROM exporter (default: ${DEFAULT_BUILD_STORE})`);
		console.error('  --bios <path>   BIOS ROM a cart links against (default: system/bmsx-bios[.debug].rom beside the cart)');
		console.error('  --ui            Open the native interactive UI');
		console.error('  --ui-native     Alias for the native interactive UI');
		console.error('  --list-assets   Print asset list to stdout (default)');
		console.error('  --asset-symbols Print generated bmsx/assets ROM address symbols');
		console.error('  --manifest      Print cart manifest details to stdout');
		console.error('  --cycle-cost    Print fantasy CPU cycle cost analysis');
		console.error('  --blua32-asm    Print physical BLua32 disassembly and exit');
		console.error('  --blua32-symbols Print the BLua32 symbol tables and exit');
		process.exit(1);
	}

	// Load the ROM pack from the specified file
	let rombin: Uint8Array;
	try {
		rombin = await loadRompackFromFile(romfile);
	} catch (e: any) {
		console.error(`Failed to load ROM file "${romfile}": ${e.message}`);
		console.error(e?.stack ?? 'No stack trace available');
		process.exit(1);
	}

	const header = parseCartHeader(rombin);
	const imageBase = await loadImageBase(romfile, header, values.bios);
	console.log(
		`ROM header: header=${header.headerSize} ` +
		`manifest=${header.manifestOffset}+${header.manifestLength} ` +
		`data=${header.dataOffset}+${header.dataLength} ` +
		`blua32=${header.blua32ImageOffset}+${header.blua32ImageByteCount} ` +
		`startup=${formatNumberAsHex(header.blua32StartupFunctionAddress, 8)} ` +
		`irq=${formatNumberAsHex(header.blua32IrqFunctionAddress, 8)} ` +
		`exception=${formatNumberAsHex(header.blua32ExceptionFunctionAddress, 8)}`
	);

	const tooling = await new RomArtifactStore(values['store-dir']).readExportIndex(romfile, header.manifestLength === 0 ? 'system' : 'cart');
	const index = header.manifestLength === 0
		? { ...await loadRomAssetList(rombin, 'system', tooling), cart_manifest: null }
		: await parseCartridgeIndex(rombin, tooling);
	const { entries, cart_manifest: romManifest, projectRootPath: romProjectRootPath } = index;
	const inspection = inspectRom(rombin, header, entries);
	assetList = entries.filter(entry => entry.type !== 'lua');
	if (header.manifestLength > 0) assetList.unshift(buildManifestAsset(header));
	if (blua32AsmFlag) {
		const { image, symbols, sourceTextByPath, missingSourcePaths } = loadBlua32ImageFromAssets(rombin, index, imageBase);
		if (missingSourcePaths.length > 0) {
			console.warn(`Source comments unavailable for ${missingSourcePaths.length} Lua path(s) in this build.`);
		}
		console.log(disassembleBlua32Image(image, symbols, sourceTextByPath, { assembly: true }));
		process.exit(0);
	}

	if (blua32SymbolsFlag) {
		const { symbols } = loadBlua32ImageFromAssets(rombin, index, imageBase);
		if (symbols === null) {
			console.error('Build has no Studio symbols.');
			process.exit(1);
		}
		const { systemGlobalNames, globalNames } = symbols.metadata;
		console.log(`function addresses: ${symbols.functionAddresses.length}`);
		console.log(`module functions: ${symbols.moduleFunctions.length}`);
		console.log(`system globals (${systemGlobalNames.length}):\n${systemGlobalNames.join('\n')}`);
		console.log(`globals (${globalNames.length}):\n${globalNames.join('\n')}`);
		process.exit(0);
	}

	if (cycleCostFlag) {
		const { image, symbols } = loadBlua32ImageFromAssets(rombin, index, imageBase);
		console.log(generateCycleCostReport(image, symbols));
		process.exit(0);
	}

	if (manifestFlag) {
		printManifest(romManifest, romProjectRootPath);
		if (!uiFlag && !listAssetsFlag && !assetSymbolsFlag) {
			process.exit(0);
		}
	}

	if (assetSymbolsFlag) {
		printAssetSymbols(assetList);
		if (!uiFlag && !listAssetsFlag) {
			process.exit(0);
		}
	}

	// Print assets by default; UI is only enabled with --ui
	if ((!uiFlag && !nativeUiFlag) || listAssetsFlag) {
		printAssetList(assetList, rombin.byteLength);
		if (!uiFlag && !nativeUiFlag) process.exit(0);
	}

	if (uiFlag || nativeUiFlag) {
		await runNativeInspectorUI({
			romfile,
			rombin,
			imageBase,
			assets: assetList,
			index,
			inspection,
			manifest: romManifest,
			projectRootPath: romProjectRootPath,
			formatByteSize,
			formatNumberAsHex,
		});
		process.exit(0);
	}
}

main();
