import { INSTRUCTION_BYTES } from './instruction_format';

export const BLUA32_IMAGE_MAGIC = 0x32334c42;
export const BLUA32_IMAGE_HEADER_SIZE = 104;

export const BLUA32_IMAGE_MAGIC_OFFSET = 0;
export const BLUA32_IMAGE_BYTE_COUNT_OFFSET = 4;
export const BLUA32_IMAGE_FLAGS_OFFSET = 8;
export const BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET = 12;
export const BLUA32_IMAGE_FUNCTION_COUNT_OFFSET = 16;
export const BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET = 20;
export const BLUA32_IMAGE_CONSTANT_COUNT_OFFSET = 24;
export const BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET = 28;
export const BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET = 32;
export const BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET = 36;
export const BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET = 40;
export const BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET = 44;
export const BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET = 48;
export const BLUA32_IMAGE_RODATA_ADDRESS_OFFSET = 52;
export const BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET = 56;
export const BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET = 60;
export const BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET = 64;
export const BLUA32_IMAGE_DATA_ADDRESS_OFFSET = 68;
export const BLUA32_IMAGE_BSS_ADDRESS_OFFSET = 72;
export const BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET = 76;
export const BLUA32_IMAGE_TEXT_ADDRESS_OFFSET = 80;
export const BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET = 84;
export const BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET = 88;
export const BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET = 92;
// The image's module table: a static table record mapping each public const
// module's path to its value, or 0. A cart's compiler reads its BIOS's.
export const BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET = 96;
// The system image's string index: the static table record whose entries are
// every string value's methods, or 0. A cart image has none.
export const BLUA32_IMAGE_STRING_INDEX_ADDRESS_OFFSET = 100;

export const BLUA32_FUNCTION_RECORD_SIZE = 40;
export const BLUA32_FUNCTION_ALIGNMENT = 8;
export const BLUA32_FUNCTION_CODE_ADDRESS_OFFSET = 0;
export const BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET = 4;
export const BLUA32_FUNCTION_NUM_PARAMS_OFFSET = 8;
export const BLUA32_FUNCTION_MAX_STACK_OFFSET = 12;
export const BLUA32_FUNCTION_FLAGS_OFFSET = 16;
export const BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET = 20;
export const BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET = 24;
export const BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET = 28;
// The function's K operands name constPool[constantBase .. constantBase + constantCount).
export const BLUA32_FUNCTION_CONSTANT_BASE_OFFSET = 32;
export const BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET = 36;

export const BLUA32_FUNCTION_VARARG = 1 << 0;
// A program entry: the only kind of function cop0.exec starts.
export const BLUA32_FUNCTION_PROGRAM_ENTRY = 1 << 1;

// Sorted (word offset, live slot count) pairs follow the upvalues. A
// compact record keeps the word offset in the high half, the count below.
export function blua32SlotLimitRecordBytes(codeBytes: number, maxStack: number): number {
	return codeBytes <= 0x10000 * INSTRUCTION_BYTES && maxStack <= 0xffff ? 4 : 8;
}

// Static tables: consecutive 8-aligned records in the storage layout of a table.
// TDUP copies one as it is (lj_bcread.c bcread_ktab, lj_tab_dup); a RomTable
// value names one and reads it in place. A record holds the array size, the
// hash node count, the free-node cursor and the border (`#t`, the length the
// runtime gives a copy), then the array Values and the hash nodes
// (table_format). Node positions follow the final String ids. A string key
// whose value is nil keeps its node. The __newindex absence byte of a copy
// follows from the nodes.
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

export const BLUA32_UPVALUE_RECORD_SIZE = 4;
export const BLUA32_UPVALUE_IN_STACK_MASK = 0x80000000;
export const BLUA32_UPVALUE_IMMUTABLE_MASK = 0x40000000;
export const BLUA32_UPVALUE_INDEX_MASK = 0x3fffffff;

export type UpvalueLocation = { inStack: boolean; index: number };
export type UpvalueDesc = UpvalueLocation & { immutable: boolean };

// One Value per constant, in its machine encoding (value.ts): the payload word,
// then the tag word. A String payload is the final String id.
export const BLUA32_CONSTANT_RECORD_SIZE = 8;
export const BLUA32_CONSTANT_ALIGNMENT = 8;
export const BLUA32_CONSTANT_PAYLOAD_OFFSET = 0;
export const BLUA32_CONSTANT_TAG_OFFSET = 4;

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
