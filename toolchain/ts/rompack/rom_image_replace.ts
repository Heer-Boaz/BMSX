import { encodeBlua32DiagnosticDirectory, type Blua32DiagnosticSourceMap } from './blua32_diagnostics';
import type { LinkedBlua32Image } from './blua32_linker';
import { CART_ROM_HEADER_SIZE } from '../../../machine/ts/spec/bmsx/rom_package';
import { parseCartHeader } from '../../../machine/ts/rompack/format';
import type { RomImageDomain } from '../../../machine/ts/rompack/image';
import { CART_ROM_SIZE, SYSTEM_ROM_SIZE } from '../../../machine/ts/spec/bmsx/memory_map';
import { alignRomOffset } from './rom_prefix_layout';
import { writeCartRomHeader } from './header_encode';
import { assertSystemBlua32ImageFits } from './system';

/** The ROM with its image replaced by a new link of it: the header and manifest stay, the new image
 * follows them, then its diagnostic directory when given. */
export function replaceRomImage(rom: Uint8Array, domain: RomImageDomain, linked: LinkedBlua32Image,
	diagnosticSources: Blua32DiagnosticSourceMap | null): Uint8Array {
	const header = parseCartHeader(rom);
	const imageOffset = header.blua32ImageOffset;
	const imageEnd = imageOffset + linked.bytes.byteLength;
	if (domain === 'system') assertSystemBlua32ImageFits(imageEnd);
	let byteCount = imageEnd;
	let diagnosticDirectoryOffset = 0;
	let diagnostics: Uint8Array | undefined;
	if (diagnosticSources) {
		diagnosticDirectoryOffset = alignRomOffset(byteCount);
		diagnostics = encodeBlua32DiagnosticDirectory({ image: linked.layout, symbols: linked.symbols, sources: diagnosticSources });
		byteCount = diagnosticDirectoryOffset + diagnostics.byteLength;
	}
	const capacity = domain === 'system' ? SYSTEM_ROM_SIZE : CART_ROM_SIZE;
	if (byteCount > capacity) throw new Error(`ROM payload exceeds the ${capacity}-byte ${domain} ROM window.`);
	const bytes = new Uint8Array(byteCount);
	bytes.set(rom.subarray(0, imageOffset));
	bytes.set(linked.bytes, imageOffset);
	if (diagnostics) bytes.set(diagnostics, diagnosticDirectoryOffset);
	writeCartRomHeader(bytes, {
		...header,
		headerSize: CART_ROM_HEADER_SIZE,
		dataLength: byteCount - header.dataOffset,
		blua32ImageByteCount: linked.bytes.byteLength,
		blua32StartupFunctionAddress: linked.startupFunctionAddress,
		blua32IrqFunctionAddress: linked.irqFunctionAddress,
		blua32ExceptionFunctionAddress: linked.exceptionFunctionAddress,
		blua32DiagnosticDirectoryOffset: diagnosticDirectoryOffset,
	});
	return bytes;
}
