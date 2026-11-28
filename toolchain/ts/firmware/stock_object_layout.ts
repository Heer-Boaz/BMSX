import { RAM_REFERENCE_MASK } from '../../../machine/ts/spec/bmsx/memory_map';

export const GC_COLOR_OFFSET = 1;
export const GC_COLOR_MASK = 0x03;
export const GC_BLACK_HEADER_MASK = GC_COLOR_MASK << (8 * GC_COLOR_OFFSET);
export const GC_RECORD_SHIFT = 3;
export const GC_RECORD_ALIGNMENT = 1 << GC_RECORD_SHIFT;
export const GC_RECORD_MASK = RAM_REFERENCE_MASK;
export const GC_RECORD_LINK = 4;
export const GC_OBJECT_PREFIX = GC_RECORD_ALIGNMENT;
export const GC_OBJECT_LINK_BEFORE = 4;
// A four-MiB RAM bank has 19 index bits at eight-byte record alignment.
export const GC_GRAY_INDEX_BITS = 19;
export const GC_GRAY_INDEX_MASK = (1 << GC_GRAY_INDEX_BITS) - 1;

export const CLOSURE_CANONICAL = 4;

// Firmware Table RAM ABI, matching table_creation_header in table_create.lua.
// ArrayStorage identifies N payload words followed immediately by N kind bytes.
export const STOCK_HASH_SLOT_BYTES = 10; // Two word and two byte planes before links.
export const STOCK_HASH_CENSUS_LIMIT = 64;
export const STOCK_HASH_BYTE_LINK_CAPACITY = 128;
export const enum StockTableField {
	Kind = 0,
	NewIndexAbsent = 2,
	Metatable = 8,
	HashStorage = 12,
	ArrayCapacity = 16,
	HashCapacity = 20,
	LengthHint = 24,
	ArrayStorage = 32,
}
