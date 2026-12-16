export const BLUA32_IMAGE_MAGIC = 0x32334c42;
export const BLUA32_IMAGE_HEADER_SIZE = 88;

export const BLUA32_IMAGE_MAGIC_OFFSET = 0;
export const BLUA32_IMAGE_BYTE_COUNT_OFFSET = 4;
export const BLUA32_IMAGE_FLAGS_OFFSET = 8;
export const BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET = 12;
export const BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET = 16;
export const BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET = 20;
export const BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET = 24;
export const BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET = 28;
export const BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET = 32;
export const BLUA32_IMAGE_RODATA_ADDRESS_OFFSET = 36;
export const BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET = 40;
export const BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET = 44;
export const BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET = 48;
export const BLUA32_IMAGE_DATA_ADDRESS_OFFSET = 52;
export const BLUA32_IMAGE_BSS_ADDRESS_OFFSET = 56;
export const BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET = 60;
// TEXT is the image's prototypes, one after another (each `sizept` long).
export const BLUA32_IMAGE_TEXT_ADDRESS_OFFSET = 64;
export const BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET = 68;
export const BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET = 72;
export const BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET = 76;
// The image's module table: a static table record mapping each public const
// module's path to its value, or 0. A cart's compiler reads its BIOS's.
export const BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET = 80;
// The system image's string index: the static table record whose entries are
// every string value's methods, or 0. A cart image has none.
export const BLUA32_IMAGE_STRING_INDEX_ADDRESS_OFFSET = 84;

// A prototype: lj_obj.h GCproto, with its bytecode, constants and upvalue
// list colocated (lj_parse.c fs_finish). The same block in ROM and in the
// heap. A function value holds the address of bc[0]:
// prototype = pc - BLUA32_PROTO_SIZE.
//   header | bc[sizebc] | pad | kgc[sizekgc] (downwards from k) |
//   kn[sizekn] (Values, upwards from k) | uv[sizeuv] (u16) | pad to 8
export const BLUA32_PROTO_ALIGNMENT = 8;
export const BLUA32_PROTO_SIZE = 48;
// 0: GC header word (kind, color, flags), 4: GC link.
export const BLUA32_PROTO_NUMPARAMS_OFFSET = 8; // u8
export const BLUA32_PROTO_FRAMESIZE_OFFSET = 9; // u8
export const BLUA32_PROTO_SIZEBC_OFFSET = 12;
export const BLUA32_PROTO_GCLIST_OFFSET = 16;
export const BLUA32_PROTO_K_OFFSET = 20;
export const BLUA32_PROTO_UV_OFFSET = 24;
export const BLUA32_PROTO_SIZEKGC_OFFSET = 28;
export const BLUA32_PROTO_SIZEKN_OFFSET = 32;
export const BLUA32_PROTO_SIZEPT_OFFSET = 36;
export const BLUA32_PROTO_SIZEUV_OFFSET = 40; // u8
export const BLUA32_PROTO_FLAGS_OFFSET = 41; // u8

export const BLUA32_PROTO_VARARG = 0x02;
// A program entry: the only kind of function cop0.exec starts.
export const BLUA32_PROTO_PROGRAM_ENTRY = 0x80;

export const BLUA32_KGC_SIZE = 4;
export const BLUA32_KN_SIZE = 8;

// lj_obj.h PROTO_UV_*: a slot of the enclosing frame, or the enclosing
// function's upvalue index.
export const BLUA32_UV_SIZE = 2;
export const BLUA32_UV_LOCAL = 0x8000;
export const BLUA32_UV_IMMUTABLE = 0x4000;
export const BLUA32_UV_INDEX_MASK = 0x3fff;
// sizeuv is one byte of the prototype header.
export const BLUA32_MAX_UPVALUES = 0xff;

/** Offsets of a prototype's colocated arrays from its start, and its size. */
export function blua32ProtoLayout(sizebc: number, sizekgc: number, sizekn: number, sizeuv: number):
	{ k: number; uv: number; sizept: number } {
	const kgc = BLUA32_PROTO_SIZE + 4 * sizebc;
	const k = (kgc + BLUA32_KGC_SIZE * sizekgc + 7) & ~7;
	const uv = k + BLUA32_KN_SIZE * sizekn;
	return { k, uv, sizept: (uv + BLUA32_UV_SIZE * sizeuv + 7) & ~7 };
}

// Static tables: consecutive 8-aligned records in the storage layout of a table.
// TDUP copies one as it is (lj_bcread.c bcread_ktab, lj_tab_dup); a RomTable
// value names one and reads it in place. A record holds the array size, the
// hash node count, the free-node cursor and the border (`#t`, the length the
// runtime gives a copy), then the array Values and the hash nodes
// (table_format). Node positions follow the final String ids. A string key
// whose value is nil keeps its node.
export const BLUA32_TABLE_TEMPLATE_ALIGNMENT = 8;
export const BLUA32_TABLE_TEMPLATE_HEADER_SIZE = 16;
export const BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET = 0;
export const BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET = 4;
export const BLUA32_TABLE_TEMPLATE_FREE_OFFSET = 8;
export const BLUA32_TABLE_TEMPLATE_BORDER_OFFSET = 12;
export const BLUA32_TABLE_TEMPLATE_VALUE_SIZE = 8;
export const BLUA32_TABLE_TEMPLATE_NODE_SIZE = 24;

export function blua32TableTemplateBytes(arraySize: number, hashSize: number): number {
	return BLUA32_TABLE_TEMPLATE_HEADER_SIZE + BLUA32_TABLE_TEMPLATE_VALUE_SIZE * arraySize + BLUA32_TABLE_TEMPLATE_NODE_SIZE * hashSize;
}

export type UpvalueLocation = { inStack: boolean; index: number };
export type UpvalueDesc = UpvalueLocation & { immutable: boolean };

// A name table lists the names the image appends to its bank, in slot order.
// GETGL/SETGL/GETSGL/SETSGL name the bank slot. A record holds the name's
// String id, its flags and, for a linked name, the Value its slot holds from
// the end of the image's initialization on (payload, then tag; nil otherwise).
// A const name is assigned only by its declaration: setglobal faults on it.
export const BLUA32_GLOBAL_NAME_RECORD_SIZE = 16;
export const BLUA32_GLOBAL_NAME_ALIGNMENT = 8;
export const BLUA32_GLOBAL_NAME_ADDRESS_OFFSET = 0;
export const BLUA32_GLOBAL_NAME_FLAGS_OFFSET = 4;
export const BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET = 8;
export const BLUA32_GLOBAL_NAME_VALUE_TAG_OFFSET = 12;
export const BLUA32_GLOBAL_CONST = 1;
/** A const name whose value is known at link time: another image may load it as a constant. */
export const BLUA32_GLOBAL_LINKED = 2;

// A directory holds the image's own String records. Each bucket chain runs
// toward lower record addresses and ends with 0.
export const BLUA32_STRING_RECORD_ALIGNMENT_SHIFT = 3;
export const BLUA32_STRING_RECORD_ALIGNMENT = 1 << BLUA32_STRING_RECORD_ALIGNMENT_SHIFT;
export const BLUA32_STRING_RECORD_HEADER_SIZE = 16;
export const BLUA32_STRING_RECORD_KIND = 5;
export const BLUA32_STRING_RECORD_ROM_FLAG = 0x00010000;
export const BLUA32_STRING_HASH_OFFSET = 4;
export const BLUA32_STRING_LENGTH_OFFSET = 8;
export const BLUA32_STRING_NEXT_OFFSET = 12;
