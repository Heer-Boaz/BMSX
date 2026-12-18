import type { ProgramDataObject } from '../lua/compiler/program_object';
import type { TraceStatementSelection } from '../lua/compiler/trace_statement';
import type { CartRomHeader } from '../../../machine/ts/rompack/format';
import { assertCartridgePackageFitsHardware } from '../../../machine/ts/rompack/image';
import { CART_ROM_BASE, SYSTEM_BLUA32_IMAGE_OFFSET, SYSTEM_ROM_SIZE } from '../../../machine/ts/spec/bmsx/memory_map';
import { CART_ROM_HEADER_SIZE } from '../../../machine/ts/spec/bmsx/rom_package';
import { alignRomAssetOffset } from '../../../cartlib/tools/asset_entries';
import type { Blua32BiosImports } from './blua32_bios_imports';
import { encodeBlua32DiagnosticDirectory, type Blua32DiagnosticImage, type Blua32DiagnosticSourceMap } from './blua32_diagnostics';
import type { Blua32BootHeader } from './blua32_image';
import { buildBlua32Image, type Blua32SourceModule, type GeneratedLuaModule } from './blua32_image_builder';
import { linkCartDataBlua32Image, type LinkedBlua32Image } from './blua32_linker';
import { writeCartRomHeader } from './header_encode';
import type { RomPrefixLayout } from './rom_prefix_layout';
import { assertSystemBlua32ImageFits } from './system';
import { BLUA32_FIRMWARE_MODULE_SOURCE } from './blua32_firmware_module';
import { BLUA32_FIRMWARE_MODULE_PATH, GX_DISPLAY_PRESET_MODULE_PATH, GX_REGISTER_MODULE_PATH } from './generated_modules';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from './gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from './gx_register_module';

/** The modules BMSX gives every program of a domain: its hardware's registers and display presets,
 * and for the BIOS the firmware's. */
export function builtinLuaModules(domain: 'system' | 'cart'): GeneratedLuaModule[] {
	const modules = [
		{ path: GX_DISPLAY_PRESET_MODULE_PATH, source: GX_DISPLAY_PRESET_MODULE_SOURCE },
		{ path: GX_REGISTER_MODULE_PATH, source: GX_REGISTER_MODULE_SOURCE },
	];
	if (domain === 'system') modules.unshift({ path: BLUA32_FIRMWARE_MODULE_PATH, source: BLUA32_FIRMWARE_MODULE_SOURCE });
	return modules;
}

export type RomLinkOptions = {
	generatedLuaModules: readonly GeneratedLuaModule[];
	dataObjects: readonly ProgramDataObject[];
	traceStatements?: TraceStatementSelection;
	preloadModules?: readonly string[];
	optLevel: 0 | 1 | 2 | 3;
	ramByteCount: number;
} & (
	| {
		domain: 'system';
		publicModules: readonly string[];
		stringIndexModule?: string;
	}
	| {
		domain: 'cart';
		/** The cart's prefix: the image follows it. */
		prefix: RomPrefixLayout;
		biosImports: Blua32BiosImports;
	}
);

export type LinkedRomImage = {
	linked: LinkedBlua32Image;
	boot: Blua32BootHeader;
	/** The program's sources; null for a cart of data alone, which has no program. */
	diagnosticSources: Blua32DiagnosticSourceMap | null;
};

/** A ROM's image: its program, if any, compiled and linked with the data objects. A cart without a
 * program links its data objects alone. */
export function linkRomImage(luaModules: readonly Blua32SourceModule[], options: RomLinkOptions): LinkedRomImage {
	const common = {
		luaModules,
		generatedLuaModules: options.generatedLuaModules,
		dataObjects: options.dataObjects,
		ramByteCount: options.ramByteCount,
		optLevel: options.optLevel,
		traceStatements: options.traceStatements ?? 'erase',
		preloadModules: options.preloadModules,
	};
	let imageOffset: number;
	let linked: LinkedBlua32Image;
	let diagnosticSources: Blua32DiagnosticSourceMap | null = null;
	if (options.domain === 'system') {
		imageOffset = SYSTEM_BLUA32_IMAGE_OFFSET;
		const built = buildBlua32Image({ ...common, domain: 'system', publicModules: options.publicModules, stringIndexModule: options.stringIndexModule });
		linked = built.linked;
		assertSystemBlua32ImageFits(imageOffset + linked.bytes.byteLength);
		diagnosticSources = built.diagnosticSources;
	} else {
		imageOffset = options.prefix.imageOffset;
		const loadAddress = CART_ROM_BASE + imageOffset;
		if (luaModules.length === 0) {
			linked = linkCartDataBlua32Image(options.biosImports, loadAddress, options.ramByteCount, options.dataObjects);
		} else {
			const built = buildBlua32Image({ ...common, domain: 'cart', loadAddress, biosImports: options.biosImports });
			linked = built.linked;
			diagnosticSources = built.diagnosticSources;
		}
	}
	return {
		linked,
		boot: {
			imageOffset,
			imageByteCount: linked.bytes.byteLength,
			startupFunctionAddress: linked.startupFunctionAddress,
			irqFunctionAddress: linked.irqFunctionAddress,
			exceptionFunctionAddress: linked.exceptionFunctionAddress,
		},
		diagnosticSources,
	};
}

export type RomImagePart = {
	image: Uint8Array;
	boot: Blua32BootHeader;
	diagnostics: Blua32DiagnosticImage | null;
};

/** The ROM file: the header, a cart's manifest, the image and its diagnostics, each at its place. A
 * system ROM has no manifest; a cart with nothing to link has no image. */
export function encodeRom(prefix: RomPrefixLayout | undefined, part: RomImagePart | null): { bytes: Uint8Array; header: CartRomHeader } {
	const spans: { start: number; buffer: Uint8Array }[] = [];
	let end = CART_ROM_HEADER_SIZE;
	const addSpan = (start: number, buffer: Uint8Array): void => {
		spans.push({ start, buffer });
		end = start + buffer.byteLength;
	};
	if (prefix !== undefined) addSpan(prefix.manifestOffset, prefix.manifestBytes);
	let diagnosticDirectoryOffset = 0;
	if (part !== null) {
		addSpan(part.boot.imageOffset, part.image);
		if (part.diagnostics !== null) {
			diagnosticDirectoryOffset = alignRomAssetOffset(end);
			addSpan(diagnosticDirectoryOffset, encodeBlua32DiagnosticDirectory(part.diagnostics));
		}
	}
	const dataOffset = spans.length === 0 ? CART_ROM_HEADER_SIZE : spans[0].start;
	const header: CartRomHeader = {
		headerSize: CART_ROM_HEADER_SIZE,
		manifestOffset: prefix === undefined ? 0 : prefix.manifestOffset,
		manifestLength: prefix === undefined ? 0 : prefix.manifestBytes.byteLength,
		dataOffset,
		dataLength: end - dataOffset,
		blua32ImageOffset: part === null ? 0 : part.boot.imageOffset,
		blua32ImageByteCount: part === null ? 0 : part.boot.imageByteCount,
		blua32StartupFunctionAddress: part === null ? 0 : part.boot.startupFunctionAddress,
		blua32IrqFunctionAddress: part === null ? 0 : part.boot.irqFunctionAddress,
		blua32ExceptionFunctionAddress: part === null ? 0 : part.boot.exceptionFunctionAddress,
		blua32DiagnosticDirectoryOffset: diagnosticDirectoryOffset,
	};
	if (prefix === undefined) {
		if (end > SYSTEM_ROM_SIZE) {
			throw new Error(`ROM payload (${end} bytes) exceeds the ${SYSTEM_ROM_SIZE}-byte system ROM window by ${end - SYSTEM_ROM_SIZE} bytes.`);
		}
	} else {
		assertCartridgePackageFitsHardware(end, header, prefix.manifest.hardware);
	}
	const bytes = new Uint8Array(end);
	writeCartRomHeader(bytes, header);
	for (const span of spans) bytes.set(span.buffer, span.start);
	return { bytes, header };
}
