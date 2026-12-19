import type { CartRomHeader } from '../../../machine/ts/rompack/format';
import { BLUA32_DIAGNOSTICS_IMAGE_ID } from './blua32_diagnostics';
import { BLUA32_IMAGE_ID } from './blua32_image';
import type { LinkedDataSymbol } from './blua32_linker';

export type RomEntryRange = {
	readonly kind: string;
	readonly start: number;
	readonly end: number;
};

/** One named thing in a ROM: a header region, the code image or a data symbol. A layer that knows what
 * a symbol holds (cartlib's resources) gives its own entries in place of the bare data symbols. */
export type RomEntry = {
	readonly id: string;
	readonly type: string;
	readonly path: string | undefined;
	readonly ranges: readonly RomEntryRange[];
};

export const ROM_MANIFEST_ENTRY_ID = '__rom_manifest__';

/** The regions the ROM header names: the manifest, the code image and its diagnostics. */
export function romHeaderEntries(header: CartRomHeader): RomEntry[] {
	const entries: RomEntry[] = [];
	if (header.manifestLength !== 0) {
		entries.push({ id: ROM_MANIFEST_ENTRY_ID, type: 'manifest', path: undefined, ranges: [{ kind: 'manifest', start: header.manifestOffset, end: header.manifestOffset + header.manifestLength }] });
	}
	if (header.blua32ImageByteCount !== 0) {
		entries.push({ id: BLUA32_IMAGE_ID, type: 'code', path: undefined, ranges: [{ kind: 'code', start: header.blua32ImageOffset, end: header.blua32ImageOffset + header.blua32ImageByteCount }] });
	}
	if (header.blua32DiagnosticDirectoryOffset !== 0) {
		entries.push({ id: BLUA32_DIAGNOSTICS_IMAGE_ID, type: 'diagnostics', path: undefined, ranges: [{ kind: 'diagnostics', start: header.blua32DiagnosticDirectoryOffset, end: header.dataOffset + header.dataLength }] });
	}
	return entries;
}

/** The linker map as entries: one per data symbol, at its ROM offset. */
export function romDataSymbolEntries(symbols: readonly LinkedDataSymbol[], romBase: number): RomEntry[] {
	return symbols.map(symbol => ({ id: symbol.name, type: 'data', path: undefined,
		ranges: [{ kind: 'data', start: symbol.address - romBase, end: symbol.address - romBase + symbol.byteCount }] }));
}

export function romEntryByteLength(entry: RomEntry): number {
	let byteLength = 0;
	for (const range of entry.ranges) byteLength += range.end - range.start;
	return byteLength;
}

export function romEntryIntersectsRange(entry: RomEntry, start: number, end: number): boolean {
	for (const range of entry.ranges) if (range.start < end && range.end > start) return true;
	return false;
}

export type RomInspectionSection<E extends RomEntry = RomEntry> = {
	readonly kind: 'header' | 'entry' | 'unreferenced';
	readonly start: number;
	readonly end: number;
	readonly entry?: E;
	readonly range?: string;
};

export type RomEntryTypeSummary = {
	readonly type: string;
	count: number;
	/** Every range of the entries of this type. */
	byteLength: number;
};

export type RomInspection<E extends RomEntry = RomEntry> = {
	readonly byteLength: number;
	/** Disjoint physical spans; the gaps between entries are unreferenced. */
	readonly sections: RomInspectionSection<E>[];
	readonly entryTypes: RomEntryTypeSummary[];
};

/** Inspect one physical ROM against the entries of its own build. */
export function inspectRom<E extends RomEntry>(rom: Uint8Array, header: CartRomHeader, entries: readonly E[]): RomInspection<E> {
	const sections: RomInspectionSection<E>[] = [{ kind: 'header', start: 0, end: header.headerSize }];
	const entryTypes = new Map<string, RomEntryTypeSummary>();
	for (const entry of entries) {
		let summary = entryTypes.get(entry.type);
		if (summary === undefined) {
			summary = { type: entry.type, count: 0, byteLength: 0 };
			entryTypes.set(entry.type, summary);
		}
		summary.count += 1;
		summary.byteLength += romEntryByteLength(entry);
		for (const range of entry.ranges) sections.push({ kind: 'entry', start: range.start, end: range.end, entry, range: range.kind });
	}
	sections.sort((left, right) => left.start - right.start);
	const physicalSections: RomInspectionSection<E>[] = [];
	let end = 0;
	for (const section of sections) {
		if (end < section.start) physicalSections.push({ kind: 'unreferenced', start: end, end: section.start });
		physicalSections.push(section);
		end = section.end;
	}
	if (end < rom.byteLength) physicalSections.push({ kind: 'unreferenced', start: end, end: rom.byteLength });
	return { byteLength: rom.byteLength, sections: physicalSections, entryTypes: Array.from(entryTypes.values()) };
}
