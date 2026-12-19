// ROM inspector: what BMSX knows about a ROM (its header, code image and linker map). A layer that
// knows what the data symbols hold gives its own entries and previews (cartlib's inspector).

import * as fs from 'fs/promises';
import { parseArgs } from 'node:util';
import * as path from 'node:path';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BLUA32_SYSTEM_IMAGE_BASE, type Blua32ImageBase } from '../../toolchain/ts/rompack/blua32_image';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { parseCartHeader, type CartRomHeader } from '../../machine/ts/rompack/format';
import { parseCartridgePackage } from '../../machine/ts/rompack/image';
import { decodeBlua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols_codec';
import { decodeRomBuildIndex } from '../../toolchain/ts/rompack/rom_index';
import { inspectRom, romDataSymbolEntries, romEntryByteLength, romHeaderEntries, type RomEntry } from '../../toolchain/ts/rompack/rom_inspection';
import { DEFAULT_BUILD_STORE, RomArtifactStore } from '../rompacker/artifacts';
import { disassembleBlua32Image, formatByteSize, formatNumberAsHex, loadBlua32Image, type InspectedRom } from './shared';
import type { RomInspectorLayer } from './entry_view';
import { runNativeInspectorUI } from './native_ui';
import { generateCycleCostReport } from './cycle_cost_analysis';

const ENTRY_ID_COLLATOR = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Gives the layer for an inspected ROM, or null when the ROM's build left nothing for it. */
export type RomInspectorLayerLoader = (rom: InspectedRom, store: RomArtifactStore, romfile: string) => Promise<RomInspectorLayer | null>;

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

function printEntryList(entries: readonly RomEntry[], romByteLength: number): void {
	const offsetHexWidth = romByteLength > 1 ? (romByteLength - 1).toString(16).length : 1;
	const rows = [...entries].sort((left, right) => ENTRY_ID_COLLATOR.compare(left.id, right.id)).map(entry => {
		const first = entry.ranges[0];
		return [
			entry.id,
			entry.type,
			entry.path === undefined ? '<none>' : entry.path,
			entry.ranges.length === 0 ? '' : formatByteSize(romEntryByteLength(entry)),
			first === undefined ? '' : formatNumberAsHex(first.start, offsetHexWidth),
			first === undefined ? '' : formatNumberAsHex(first.end, offsetHexWidth),
		];
	});
	printTable(['id', 'type', 'path', 'size', 'start', 'end'], rows);
}

function printManifest(rom: InspectedRom): void {
	console.log(rom.manifest === null ? 'Manifest: <missing>' : JSON.stringify({ project_root_path: rom.index.projectRootPath, manifest: rom.manifest }, null, 2));
}

// A cart's image names its BIOS Strings: decoding it needs the BIOS it was built against.
async function loadImageBase(romfile: string, header: CartRomHeader, biosPath: string | undefined): Promise<Blua32ImageBase> {
	if (header.blua32ImageByteCount === 0 || header.blua32StartupFunctionAddress < CART_ROM_BASE) return BLUA32_SYSTEM_IMAGE_BASE;
	const bios = biosPath ?? path.join(path.dirname(romfile), 'system', romfile.endsWith('.debug.rom') ? 'bmsx-bios.debug.rom' : 'bmsx-bios.rom');
	return readBlua32BiosImports(new Uint8Array(await fs.readFile(bios))).base;
}

export async function runRomInspector(argv: readonly string[], loadLayer: RomInspectorLayerLoader | null): Promise<void> {
	const { values, positionals } = parseArgs({
		args: [...argv],
		allowPositionals: true,
		options: {
			ui: { type: 'boolean' },
			'ui-native': { type: 'boolean' },
			list: { type: 'boolean' },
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
	const listFlag = values.list === true;
	const manifestFlag = values.manifest === true;
	const blua32AsmFlag = values['blua32-asm'] === true;
	const blua32SymbolsFlag = values['blua32-symbols'] === true;
	const cycleCostFlag = values['cycle-cost'] === true;
	const romfile = positionals[0];

	if (!romfile) {
		console.error('Usage: rominspector <romfile> [--bios <path>] [--ui] [--ui-native] [--list] [--manifest] [--blua32-asm] [--blua32-symbols] [--cycle-cost]');
		console.error('Options:');
		console.error(`  --store-dir <dir>   Build cache used by the ROM exporter (default: ${DEFAULT_BUILD_STORE})`);
		console.error('  --bios <path>   BIOS ROM a cart links against (default: system/bmsx-bios[.debug].rom beside the cart)');
		console.error('  --ui            Open the native interactive UI');
		console.error('  --ui-native     Alias for the native interactive UI');
		console.error('  --list          Print the ROM entries to stdout (default)');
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

	const store = new RomArtifactStore(values['store-dir']);
	const indexFile = await store.readExportFile(romfile, 'index.bin');
	if (indexFile === null) {
		console.error(`No build index for "${romfile}": inspect a ROM the build store exported.`);
		process.exit(1);
	}
	const index = await decodeRomBuildIndex(rombin, indexFile);
	const rom: InspectedRom = {
		rombin, header, imageBase, index,
		symbols: index.symbols === undefined ? undefined : decodeBlua32SymbolsImage(index.symbols),
		manifest: header.manifestLength === 0 ? null : parseCartridgePackage(rombin).manifest,
	};
	const layer = loadLayer === null ? null : await loadLayer(rom, store, romfile);
	const romBase = header.blua32StartupFunctionAddress < CART_ROM_BASE && header.manifestLength === 0 ? SYSTEM_ROM_BASE : CART_ROM_BASE;
	const entries = [...romHeaderEntries(header), ...(layer === null ? romDataSymbolEntries(index.dataSymbols, romBase) : layer.entries)];
	const inspection = inspectRom(rombin, header, entries);
	if (blua32AsmFlag) {
		const { image, symbols, sourceTextByPath, missingSourcePaths } = loadBlua32Image(rom);
		if (missingSourcePaths.length > 0) {
			console.warn(`Source comments unavailable for ${missingSourcePaths.length} Lua path(s) in this build.`);
		}
		console.log(disassembleBlua32Image(image, symbols, sourceTextByPath, { assembly: true }));
		process.exit(0);
	}

	if (blua32SymbolsFlag) {
		const { symbols } = loadBlua32Image(rom);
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
		const { image, symbols } = loadBlua32Image(rom);
		console.log(generateCycleCostReport(image, symbols));
		process.exit(0);
	}

	if (manifestFlag) {
		printManifest(rom);
		if (!uiFlag && !listFlag) {
			process.exit(0);
		}
	}


	// Print assets by default; UI is only enabled with --ui
	if ((!uiFlag && !nativeUiFlag) || listFlag) {
		printEntryList(entries, rombin.byteLength);
		if (!uiFlag && !nativeUiFlag) process.exit(0);
	}

	if (uiFlag || nativeUiFlag) {
		await runNativeInspectorUI({ romfile, rom, assets: entries, layer, inspection, formatByteSize, formatNumberAsHex });
		process.exit(0);
	}
}
