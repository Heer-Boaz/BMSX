export const enum MemoryAccessKind {
	Word = 0,
	U8 = 1,
	U16LE = 2,
	U32LE = 3,
	F32LE = 4,
	F64LE = 5,
	// Signed loads. A store of these formats is STU8 or STU16.
	I8 = 6,
	I16LE = 7,
}

export const MEMORY_ACCESS_KIND_ALIGNMENT_MASKS = [3, 0, 1, 3, 3, 3, 0, 1] as const;

// Price of the second word of an F64 access, part of LDF64/STF64 tariffs.
export const F64_ACCESS_EXTRA_CYCLES = 2;
