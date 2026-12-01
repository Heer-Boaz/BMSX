export const BLUA32_RECORD_HEADER_SIZE = 16;
export const BLUA32_RECORD_KIND_OFFSET = 0;
export const BLUA32_RECORD_COLOR_OFFSET = 1;
export const BLUA32_RECORD_FLAGS_OFFSET = 2;
export const BLUA32_RECORD_GRAY_OFFSET = 4;
export const BLUA32_RECORD_TYPE_ID_OFFSET = 8;
export const BLUA32_RECORD_RESERVED_OFFSET = 12;
export const BLUA32_TYPE_DESCRIPTOR_SIZE = 48;
export const BLUA32_TYPE_DESCRIPTOR_ALIGNMENT = 8;
export const BLUA32_TYPE_KIND_OFFSET = 0;
export const BLUA32_TYPE_BODY_BYTES_OFFSET = 4;
export const BLUA32_TYPE_ALIGNMENT_OFFSET = 8;
export const BLUA32_TYPE_STRIDE_OFFSET = 12;
export const BLUA32_TYPE_EDGE_COUNT_OFFSET = 16;
export const BLUA32_TYPE_EDGE_TABLE_OFFSET = 20;
export const BLUA32_TYPE_NAME_OFFSET = 24;
export const BLUA32_TYPE_FIELD_COUNT_OFFSET = 28;
export const BLUA32_TYPE_FIELD_TABLE_OFFSET = 32;
export const BLUA32_TYPE_ELEMENT_OFFSET = 36;
export const BLUA32_TYPE_FLAGS_OFFSET = 40;
export const BLUA32_TYPE_RESERVED_OFFSET = 44;
export const BLUA32_TYPE_FIELD_SIZE = 16;
export const BLUA32_TYPE_FIELD_NAME_OFFSET = 0;
export const BLUA32_TYPE_FIELD_TYPE_OFFSET = 4;
export const BLUA32_TYPE_FIELD_PAYLOAD_OFFSET = 8;
export const BLUA32_TYPE_FIELD_FLAGS_OFFSET = 12;
export const BLUA32_TYPE_REF_SIZE = 8;
export const BLUA32_TYPE_REF_KIND_OFFSET = 0;
export const BLUA32_TYPE_REF_DETAIL_OFFSET = 4;
export const BLUA32_TYPE_NULLABLE = 0x80000000;
export const BLUA32_TYPE_EDGE_SIZE = 8;
export const BLUA32_TYPE_EDGE_OFFSET = 0;
export const BLUA32_TYPE_EDGE_KIND_OFFSET = 4;
export const BLUA32_TYPE_EDGE_VALUE = 255;
export const BLUA32_MANIFEST_HEADER_SIZE = 4;
export const BLUA32_MANIFEST_ENTRY_HEADER_SIZE = 16;
export const BLUA32_TYPE_CONTRACT_HEADER_SIZE = 24;

// The sole current typed metadata contract.
export const enum Blua32TypeRefKind {
	Nil = 0,
	Bool = 1,
	I32 = 2,
	U32 = 3,
	F32 = 4,
	Word = 5,
	Addr = 6,
	String = 7,
	Table = 8,
	Thread = 9,
	Fn = 10,
	Record = 11,
	Array = 12,
	Struct = 13,
	Reserved = 14,
	Value = 15,
	U8 = 16,
	I8 = 17,
	U16 = 18,
	I16 = 19,
	F64Storage = 20,
	ConstStringIndex = 21,
	FixedArray = 22,
}

export const enum Blua32DescriptorKind {
	Record = 1,
	Array = 2,
	Closure = 3,
	Cell = 4,
	Struct = 5,
	FixedArray = 7,
}

export const enum Blua32ManifestKind {
	ExportFunction = 1,
	ImportFunction = 2,
	ExportType = 3,
	ImportType = 4,
}

export const BLUA32_CALLABLE_ROOT_KIND = 16;
export const BLUA32_SIGNATURE_SIZE = 32;
export const BLUA32_SIGNATURE_ALIGNMENT = 8;
export const BLUA32_SIGNATURE_PARAMETERS_OFFSET = 0;
export const BLUA32_SIGNATURE_RESULTS_OFFSET = 4;
export const BLUA32_SIGNATURE_EFFECTS_OFFSET = 8;
export const BLUA32_SIGNATURE_FLAGS_OFFSET = 12;
export const BLUA32_SIGNATURE_PARAMETER_REFS_OFFSET = 16;
export const BLUA32_SIGNATURE_RESULT_REFS_OFFSET = 20;
export const BLUA32_SIGNATURE_CONTRACT_OFFSET = 24;
export const BLUA32_SIGNATURE_CONTRACT_BYTES_OFFSET = 28;
export const BLUA32_SIGNATURE_VARIADIC = 1;
export const BLUA32_SIGNATURE_OPEN_RESULTS = 2;
export const BLUA32_EFFECT_MASK = 0x1ff;
export const enum Blua32Effect {
 ReadHeap = 1 << 0, WriteHeap = 1 << 1, Alloc = 1 << 2, Gc = 1 << 3,
 Suspend = 1 << 4, Trap = 1 << 5, Callback = 1 << 6, Mmio = 1 << 7, Unsafe = 1 << 8,
}
