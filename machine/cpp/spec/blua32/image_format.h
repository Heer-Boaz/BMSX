#pragma once

#include "spec/blua32/instruction_format.h"

namespace bmsx {

constexpr uint32_t BLUA32_IMAGE_MAGIC = 0x32334c42u;
constexpr uint32_t BLUA32_IMAGE_HEADER_SIZE = 104u;

constexpr uint32_t BLUA32_IMAGE_MAGIC_OFFSET = 0u;
constexpr uint32_t BLUA32_IMAGE_BYTE_COUNT_OFFSET = 4u;
constexpr uint32_t BLUA32_IMAGE_FLAGS_OFFSET = 8u;
constexpr uint32_t BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET = 12u;
constexpr uint32_t BLUA32_IMAGE_FUNCTION_COUNT_OFFSET = 16u;
constexpr uint32_t BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET = 20u;
constexpr uint32_t BLUA32_IMAGE_CONSTANT_COUNT_OFFSET = 24u;
constexpr uint32_t BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET = 28u;
constexpr uint32_t BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET = 32u;
constexpr uint32_t BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET = 36u;
constexpr uint32_t BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET = 40u;
constexpr uint32_t BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET = 44u;
constexpr uint32_t BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET = 48u;
constexpr uint32_t BLUA32_IMAGE_RODATA_ADDRESS_OFFSET = 52u;
constexpr uint32_t BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET = 56u;
constexpr uint32_t BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET = 60u;
constexpr uint32_t BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET = 64u;
constexpr uint32_t BLUA32_IMAGE_DATA_ADDRESS_OFFSET = 68u;
constexpr uint32_t BLUA32_IMAGE_BSS_ADDRESS_OFFSET = 72u;
constexpr uint32_t BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET = 76u;
constexpr uint32_t BLUA32_IMAGE_TEXT_ADDRESS_OFFSET = 80u;
constexpr uint32_t BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET = 84u;
constexpr uint32_t BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET = 88u;
constexpr uint32_t BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET = 92u;
// The image's module table: a static table record mapping each public const
// module's path to its value, or 0. A cart's compiler reads its BIOS's.
constexpr uint32_t BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET = 96u;
// The system image's string index: the static table record whose entries are
// every string value's methods, or 0. A cart image has none.
constexpr uint32_t BLUA32_IMAGE_STRING_INDEX_ADDRESS_OFFSET = 100u;

constexpr uint32_t BLUA32_FUNCTION_RECORD_SIZE = 40u;
constexpr uint32_t BLUA32_FUNCTION_ALIGNMENT = 8u;
constexpr uint32_t BLUA32_FUNCTION_CODE_ADDRESS_OFFSET = 0u;
constexpr uint32_t BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET = 4u;
constexpr uint32_t BLUA32_FUNCTION_NUM_PARAMS_OFFSET = 8u;
constexpr uint32_t BLUA32_FUNCTION_MAX_STACK_OFFSET = 12u;
constexpr uint32_t BLUA32_FUNCTION_FLAGS_OFFSET = 16u;
constexpr uint32_t BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET = 20u;
constexpr uint32_t BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET = 24u;
constexpr uint32_t BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET = 28u;
// The function's K operands name constPool[constantBase .. constantBase + constantCount).
constexpr uint32_t BLUA32_FUNCTION_CONSTANT_BASE_OFFSET = 32u;
constexpr uint32_t BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET = 36u;

constexpr uint32_t BLUA32_FUNCTION_VARARG = 1u << 0u;
// A program entry: the only kind of function cop0.exec starts.
constexpr uint32_t BLUA32_FUNCTION_PROGRAM_ENTRY = 1u << 1u;

// Sorted (word offset, live slot count) pairs follow the upvalues. A
// compact record keeps the word offset in the high half, the count below.
constexpr uint32_t blua32SlotLimitRecordBytes(uint32_t codeBytes, uint32_t maxStack) {
	return codeBytes <= 0x10000u * INSTRUCTION_BYTES && maxStack <= 0xffffu ? 4u : 8u;
}

// Static tables: consecutive 8-aligned records in the storage layout of a table.
// TDUP copies one as it is (lj_bcread.c bcread_ktab, lj_tab_dup); a RomTable
// value names one and reads it in place. A record holds the array size, the
// hash node count, the free-node cursor and the border (`#t`, the length the
// runtime gives a copy), then the array Values and the hash nodes
// (table_format). Node positions follow the final String ids. A string key
// whose value is nil keeps its node. The __newindex absence byte of a copy
// follows from the nodes.
constexpr uint32_t BLUA32_TABLE_TEMPLATE_ALIGNMENT = 8u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_HEADER_SIZE = 16u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET = 0u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET = 4u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_FREE_OFFSET = 8u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_BORDER_OFFSET = 12u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_VALUE_SIZE = 8u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_NODE_SIZE = 24u;

constexpr uint64_t blua32TableTemplateBytes(uint64_t arraySize, uint64_t hashSize) {
	return BLUA32_TABLE_TEMPLATE_HEADER_SIZE + BLUA32_TABLE_TEMPLATE_VALUE_SIZE * arraySize + BLUA32_TABLE_TEMPLATE_NODE_SIZE * hashSize;
}

constexpr uint32_t BLUA32_UPVALUE_RECORD_SIZE = 4u;
constexpr uint32_t BLUA32_UPVALUE_IN_STACK_MASK = 0x80000000u;
constexpr uint32_t BLUA32_UPVALUE_IMMUTABLE_MASK = 0x40000000u;
constexpr uint32_t BLUA32_UPVALUE_INDEX_MASK = 0x3fffffffu;

// One Value per constant, in its machine encoding (value.h): the payload word,
// then the tag word. A String payload is the final String id.
constexpr uint32_t BLUA32_CONSTANT_RECORD_SIZE = 8u;
constexpr uint32_t BLUA32_CONSTANT_ALIGNMENT = 8u;
constexpr uint32_t BLUA32_CONSTANT_PAYLOAD_OFFSET = 0u;
constexpr uint32_t BLUA32_CONSTANT_TAG_OFFSET = 4u;

// A name table lists the names the image appends to its bank, in slot order.
// GETGL/SETGL/GETSGL/SETSGL name the bank slot. A record holds the name's
// String id, its flags and, for a linked name, the Value its slot holds from
// the end of the image's initialization on (payload, then tag; nil otherwise).
// A const name is assigned only by its declaration: setglobal faults on it.
constexpr uint32_t BLUA32_GLOBAL_NAME_RECORD_SIZE = 16u;
constexpr uint32_t BLUA32_GLOBAL_NAME_ALIGNMENT = 8u;
constexpr uint32_t BLUA32_GLOBAL_NAME_ADDRESS_OFFSET = 0u;
constexpr uint32_t BLUA32_GLOBAL_NAME_FLAGS_OFFSET = 4u;
constexpr uint32_t BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET = 8u;
constexpr uint32_t BLUA32_GLOBAL_NAME_VALUE_TAG_OFFSET = 12u;
constexpr uint32_t BLUA32_GLOBAL_CONST = 1u;
// A const name whose value is known at link time: another image may load it as a constant.
constexpr uint32_t BLUA32_GLOBAL_LINKED = 2u;

// A directory holds the image's own String records. Each bucket chain runs
// toward lower record addresses and ends with 0.
constexpr uint32_t BLUA32_STRING_RECORD_ALIGNMENT_SHIFT = 3u;
constexpr uint32_t BLUA32_STRING_RECORD_ALIGNMENT = 1u << BLUA32_STRING_RECORD_ALIGNMENT_SHIFT;
constexpr uint32_t BLUA32_STRING_RECORD_HEADER_SIZE = 16u;
constexpr uint32_t BLUA32_STRING_RECORD_KIND = 5u;
constexpr uint32_t BLUA32_STRING_RECORD_ROM_FLAG = 0x00010000u;
constexpr uint32_t BLUA32_STRING_HASH_OFFSET = 4u;
constexpr uint32_t BLUA32_STRING_LENGTH_OFFSET = 8u;
constexpr uint32_t BLUA32_STRING_NEXT_OFFSET = 12u;

} // namespace bmsx
