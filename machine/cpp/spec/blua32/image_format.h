#pragma once

#include "spec/blua32/instruction_format.h"

namespace bmsx {

constexpr uint32_t BLUA32_IMAGE_MAGIC = 0x32334c42u;
constexpr uint32_t BLUA32_IMAGE_HEADER_SIZE = 100u;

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
constexpr uint32_t BLUA32_IMAGE_INIT_FUNCTION_ADDRESS_OFFSET = 88u;
constexpr uint32_t BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET = 92u;
constexpr uint32_t BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET = 96u;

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
constexpr uint32_t BLUA32_FUNCTION_STATIC = 1u << 1u;

// Sorted (word offset, live slot count) pairs follow the upvalues. A
// compact record keeps the word offset in the high half, the count below.
constexpr uint32_t blua32SlotLimitRecordBytes(uint32_t codeBytes, uint32_t maxStack) {
	return codeBytes <= 0x10000u * INSTRUCTION_BYTES && maxStack <= 0xffffu ? 4u : 8u;
}

// Constructor templates (lj_bcread.c bcread_ktab), consecutive records: the
// array part's slot count, the number of hash entries and the number of keyed
// fields (the hash size hint), then the array values and the hash key/value
// pairs, each a (constant tag, payload) entry. A string key whose value entry
// is Nil keeps its node with a nil value (LuaJIT's nil marker).
constexpr uint32_t BLUA32_TABLE_TEMPLATE_HEADER_SIZE = 12u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_ARRAY_COUNT_OFFSET = 0u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_ENTRY_COUNT_OFFSET = 4u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_KEYED_FIELD_COUNT_OFFSET = 8u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_VALUE_SIZE = 8u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_VALUE_TAG_OFFSET = 0u;
constexpr uint32_t BLUA32_TABLE_TEMPLATE_VALUE_PAYLOAD_OFFSET = 4u;

constexpr uint64_t blua32TableTemplateBytes(uint64_t arrayCount, uint64_t entryCount) {
	return BLUA32_TABLE_TEMPLATE_HEADER_SIZE + BLUA32_TABLE_TEMPLATE_VALUE_SIZE * (arrayCount + 2u * entryCount);
}

constexpr uint32_t BLUA32_UPVALUE_RECORD_SIZE = 4u;
constexpr uint32_t BLUA32_UPVALUE_IN_STACK_MASK = 0x80000000u;
constexpr uint32_t BLUA32_UPVALUE_IMMUTABLE_MASK = 0x40000000u;
constexpr uint32_t BLUA32_UPVALUE_INDEX_MASK = 0x3fffffffu;

constexpr uint32_t BLUA32_CONSTANT_RECORD_SIZE = 12u;
constexpr uint32_t BLUA32_CONSTANT_TAG_OFFSET = 0u;
constexpr uint32_t BLUA32_CONSTANT_PAYLOAD_OFFSET = 4u;

constexpr uint32_t BLUA32_GLOBAL_NAME_RECORD_SIZE = 4u;
constexpr uint32_t BLUA32_GLOBAL_NAME_ADDRESS_OFFSET = 0u;

constexpr uint32_t BLUA32_STRING_RECORD_ALIGNMENT_SHIFT = 3u;
constexpr uint32_t BLUA32_STRING_RECORD_ALIGNMENT = 1u << BLUA32_STRING_RECORD_ALIGNMENT_SHIFT;
constexpr uint32_t BLUA32_STRING_RECORD_HEADER_SIZE = 16u;
constexpr uint32_t BLUA32_STRING_RECORD_KIND = 5u;
constexpr uint32_t BLUA32_STRING_RECORD_ROM_FLAG = 0x00010000u;
constexpr uint32_t BLUA32_STRING_HASH_OFFSET = 4u;
constexpr uint32_t BLUA32_STRING_LENGTH_OFFSET = 8u;
constexpr uint32_t BLUA32_STRING_NEXT_OFFSET = 12u;

enum class Blua32ConstantTag : uint32_t {
	Nil = 0u,
	False = 1u,
	True = 2u,
	Integer = 3u,
	String = 4u,
	Float = 5u,
};

} // namespace bmsx
