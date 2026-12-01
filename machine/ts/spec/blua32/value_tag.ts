// Software tag words used by the BLua dynamic value convention.
export const enum ValueTag {
	Nil, False, True, Integer, Float, String, Table, Closure, Thread = 9,
	DeadKey, // Table retirement metadata, never a language value.
	CodeFunction = 12, // Immutable ROM Function with no environment.
	Record = 13, // Managed nominal record.
	Array = 14, // Managed fixed-length homogeneous array.
}
