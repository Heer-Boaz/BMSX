import type { Blua32ImageLayout } from './blua32_image';
import type { Blua32SymbolsImage } from './blua32_symbols';
import { writeLE32 } from '../../../machine/ts/common/endian';
import * as D from '../../../machine/ts/spec/blua32/diagnostics';
import { INSTRUCTION_BYTES } from '../../../machine/ts/spec/blua32/instruction_format';
import type { SourceRange } from '../lua/source_range';

export const BLUA32_DIAGNOSTICS_IMAGE_ID = '__blua32_diagnostics__';
export type Blua32DiagnosticSource = { displayPath: string; source: string };
export type Blua32DiagnosticSourceMap = ReadonlyMap<string, Blua32DiagnosticSource>;
export type Blua32DiagnosticImage = {
	image: Blua32ImageLayout;
	symbols: Blua32SymbolsImage;
	sources: Blua32DiagnosticSourceMap;
};

/** Fold adjacent PCs only when both the position and the inlined callers agree. */
export function encodeBlua32DiagnosticDirectory({ image, symbols, sources }: Blua32DiagnosticImage): Uint8Array {
	const { debugRanges, debugInlineCallSiteChains: chains, debugInlineCallSiteChainIds: ids } = symbols.metadata;
	const files = new Map<string, number>();
	const paths: Uint8Array[] = [];
	const encoder = new TextEncoder();
	let pathBytes = 0;
	const lineFile = (range: SourceRange): number => {
		let file = files.get(range.path);
		if (file === undefined) {
			file = paths.length;
			files.set(range.path, file);
			const path = encoder.encode(sources.get(range.path)!.displayPath);
			paths.push(path);
			pathBytes += path.length;
		}
		if (file > 0xffff || range.start.line > 0xffff) throw new Error('BLua32 source position exceeds the 16-bit file or line field.');
		return ((range.start.line << 16) | file) >>> 0;
	};
	const chainOffsets = new Map<number, number>();
	const callers: number[] = [];
	const ranges: number[] = [];
	let previousFile = D.BLUA32_DIAGNOSTIC_NO_SOURCE, previousColumn = 0, previousChain = 0;
	for (let i = 0; i < debugRanges.length; i++) {
		const range = debugRanges[i];
		const file = range === null ? D.BLUA32_DIAGNOSTIC_NO_SOURCE : lineFile(range);
		const column = range === null ? 0 : range.start.column;
		const id = ids[i], chain = chains[id];
		let offset = 0;
		if (chain.length !== 0) {
			if (!chainOffsets.has(id)) {
				chainOffsets.set(id, D.BLUA32_DIAGNOSTIC_DIRECTORY_HEADER_SIZE + callers.length * 4);
				callers.push(chain.length);
				for (const site of chain) callers.push(lineFile(site.callRange), site.callRange.start.column);
			}
			offset = chainOffsets.get(id)!;
		}
		if (file === previousFile && column === previousColumn && offset === previousChain) continue;
		ranges.push(image.header.textAddress + i * INSTRUCTION_BYTES, file, column, offset);
		previousFile = file;
		previousColumn = column;
		previousChain = offset;
	}
	ranges.push(image.header.textAddress + image.header.textByteCount, D.BLUA32_DIAGNOSTIC_NO_SOURCE, 0, 0);
	const fileTable = D.BLUA32_DIAGNOSTIC_DIRECTORY_HEADER_SIZE + (callers.length + ranges.length) * 4;
	let pathOffset = fileTable + paths.length * D.BLUA32_DIAGNOSTIC_FILE_RECORD_SIZE;
	const bytes = new Uint8Array(pathOffset + pathBytes);
	writeLE32(bytes, D.BLUA32_DIAGNOSTIC_DIRECTORY_RANGE_COUNT_OFFSET, ranges.length * 4 / D.BLUA32_DIAGNOSTIC_RANGE_RECORD_SIZE);
	writeLE32(bytes, D.BLUA32_DIAGNOSTIC_DIRECTORY_FILE_TABLE_OFFSET, fileTable);
	let at = D.BLUA32_DIAGNOSTIC_DIRECTORY_HEADER_SIZE;
	for (const words of [callers, ranges]) {
		for (const word of words) {
			writeLE32(bytes, at, word);
			at += 4;
		}
	}
	for (const path of paths) {
		writeLE32(bytes, at + D.BLUA32_DIAGNOSTIC_FILE_PATH_OFFSET, pathOffset);
		writeLE32(bytes, at + D.BLUA32_DIAGNOSTIC_FILE_PATH_BYTE_COUNT_OFFSET, path.length);
		bytes.set(path, pathOffset);
		at += D.BLUA32_DIAGNOSTIC_FILE_RECORD_SIZE;
		pathOffset += path.length;
	}
	return bytes;
}
