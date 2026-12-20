import type { Blua32ImageLayout } from './blua32_image';
import type { Blua32SymbolsImage } from './blua32_symbols';
import { BinaryWriter } from 'bmsx-common/serializer/binary_stream';
import { writeLE16 } from 'bmsx-common/endian';
import * as D from 'bmsx-spec/blua32/diagnostics';
import { INSTRUCTION_BYTES } from 'bmsx-spec/blua32/instruction_format';
import { sourceRangesEqual, type SourceRange } from '../lua/source_range';

export const BLUA32_DIAGNOSTICS_IMAGE_ID = '__blua32_diagnostics__';
export type Blua32DiagnosticSource = { displayPath: string; source: string };
export type Blua32DiagnosticSourceMap = ReadonlyMap<string, Blua32DiagnosticSource>;
export type Blua32DiagnosticImage = {
	image: Blua32ImageLayout;
	symbols: Blua32SymbolsImage;
	sources: Blua32DiagnosticSourceMap;
};

/** A restart point needs neither a previous mapping nor an inline stack in RAM. */
export function encodeBlua32DiagnosticDirectory({ image, symbols, sources }: Blua32DiagnosticImage): Uint8Array {
	const { debugRanges, debugInlineCallSiteChains: chains, debugInlineCallSiteChainIds: ids } = symbols.metadata;
	const files = new Map<string, number>();
	const paths: Uint8Array[] = [];
	const encoder = new TextEncoder();
	let pathBytes = 0;
	function fileIndex(path: string): number {
		let index = files.get(path);
		if (index === undefined) {
			index = paths.length;
			files.set(path, index);
			const bytes = encoder.encode(sources.get(path)!.displayPath);
			paths.push(bytes);
			pathBytes += bytes.length;
		}
		return index;
	}

	const pcs: number[] = [], blocks: Uint8Array[] = [];
	const nodes = new Uint8Array(D.BLUA32_DIAGNOSTIC_BLOCK_BYTES), records = new Uint8Array(nodes.length);
	const stack = new BinaryWriter(nodes), rows = new BinaryWriter(records);
	const links = [0];
	let streamBytes = 0, count = 0;
	function finishBlock(): void {
		rows.u8(255);
		writeLE16(nodes, 0, stack.length);
		const block = new Uint8Array(stack.length + rows.length);
		block.set(nodes.subarray(0, stack.length));
		block.set(records.subarray(0, rows.length), stack.length);
		blocks.push(block);
		streamBytes += block.length;
	}

	let previous: SourceRange | null = null;
	let file = 0, line = 0, column = 0, chain = 0, word = 0;
	for (let i = 0; i < debugRanges.length; i++) {
		const range = debugRanges[i], id = ids[i];
		if (id === chain && (range === previous || (range !== null && previous !== null && range.path === previous.path
			&& range.start.line === previous.start.line && range.start.column === previous.start.column))) continue;
		previous = range;
		const sites = chains[id];
		// At most five bytes per word, including a complete stack at restart.
		const bound = 2 + 5 * (5 + 5 * sites.length);
		// Bound the work of error() even when most mappings fit in one byte.
		if (count === 0 || count === 256 || stack.length + rows.length + bound > nodes.length) {
			if (rows.length !== 0) finishBlock();
			pcs.push(image.header.textAddress + i * INSTRUCTION_BYTES);
			stack.length = 2;
			rows.length = file = line = column = chain = count = 0;
			word = i - 1;
		}
		count++;
		const step = i - word - 1;
		word = i;
		const nextFile = range === null ? file : fileIndex(range.path);
		const nextLine = range === null ? line : range.start.line;
		const dx = range === null ? 0 : range.start.column - column;
		const flags = (range === null ? D.BLUA32_DIAGNOSTIC_GAP : 0) | (id !== chain ? D.BLUA32_DIAGNOSTIC_STACK : 0)
			| (nextFile !== file ? D.BLUA32_DIAGNOSTIC_FILE : 0) | (nextLine !== line ? D.BLUA32_DIAGNOSTIC_LINE : 0);
		if (flags === 0 && step < 4 && dx >= -16 && dx < 16) {
			rows.u8(((dx + 16) << 2) | step);
		} else {
			rows.u8(128 | (Math.min(step, 7) << 4) | flags);
			if (step >= 7) rows.varu32(step - 7);
			if (id !== chain) {
				// Pop to the common prefix. Each push links back to its parent in ROM.
				const prior = chains[chain];
				let depth = 0;
				while (depth < sites.length && depth < prior.length && sourceRangesEqual(prior[depth].callRange, sites[depth].callRange)) depth++;
				for (; depth < sites.length; depth++) {
					const site = sites[depth].callRange;
					links[depth + 1] = stack.length;
					stack.varu32(depth + 1);
					stack.varu32(links[depth + 1] - links[depth]);
					stack.varu32(fileIndex(site.path));
					stack.varu32(site.start.line);
					stack.varu32(site.start.column);
				}
				rows.varu32(links[depth]);
				chain = id;
			}
			if (nextFile !== file) rows.vari32(nextFile - file);
			if (nextLine !== line) rows.vari32(nextLine - line);
			if (range !== null) rows.vari32(dx);
		}
		file = nextFile;
		line = nextLine;
		column += dx;
	}
	if (rows.length !== 0) finishBlock();
	const fileTable = D.BLUA32_DIAGNOSTIC_DIRECTORY_HEADER_SIZE + (blocks.length + 1) * D.BLUA32_DIAGNOSTIC_BLOCK_RECORD_SIZE;
	let offset = fileTable + paths.length * D.BLUA32_DIAGNOSTIC_FILE_RECORD_SIZE;
	const bytes = new Uint8Array(offset + streamBytes + pathBytes);
	const output = new BinaryWriter(bytes);
	output.u32(blocks.length);
	output.u32(fileTable);
	for (let i = 0; i < blocks.length; i++) {
		output.u32(pcs[i]);
		output.u32(offset);
		bytes.set(blocks[i], offset);
		offset += blocks[i].length;
	}
	output.u32(image.header.textAddress + image.header.textByteCount);
	output.u32(offset);
	for (const path of paths) {
		output.u32(offset);
		output.u32(path.length);
		bytes.set(path, offset);
		offset += path.length;
	}
	return bytes;
}
