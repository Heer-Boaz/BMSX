export const enum MemoryAccessKind {
	Word = 0,
	U8 = 1,
	U16LE = 2,
	U32LE = 3,
	ReservedBinary32 = 4,
	ReservedBinary64 = 5,
	Value = 6, // Tagged RAM load.
}

// A memory Value carries a little-endian payload and a tag byte.
export const VALUE_MEMORY_SIZE = 8;
export const VALUE_MEMORY_TAG_OFFSET = 4;

export type ScalarMemoryAccessKind = Exclude<MemoryAccessKind, MemoryAccessKind.Value | MemoryAccessKind.ReservedBinary32 | MemoryAccessKind.ReservedBinary64>;

export const MEMORY_ACCESS_KIND_BYTE_SIZES = [4, 1, 2, 4, 0, 0, VALUE_MEMORY_SIZE] as const;
export const MEMORY_ACCESS_KIND_ALIGNMENT_MASKS = [3, 0, 1, 3, 0, 0, 3] as const;
