#pragma once

#include <cstdint>

namespace bmsx {

constexpr uint32_t BLUA32_RECORD_HEADER_SIZE = 16u;
constexpr uint32_t BLUA32_RECORD_KIND_OFFSET = 0u;
constexpr uint32_t BLUA32_RECORD_COLOR_OFFSET = 1u;
constexpr uint32_t BLUA32_RECORD_FLAGS_OFFSET = 2u;
constexpr uint32_t BLUA32_RECORD_GRAY_OFFSET = 4u;
constexpr uint32_t BLUA32_RECORD_TYPE_ID_OFFSET = 8u;
constexpr uint32_t BLUA32_RECORD_RESERVED_OFFSET = 12u;
constexpr uint32_t BLUA32_TYPE_DESCRIPTOR_SIZE = 48u;
constexpr uint32_t BLUA32_TYPE_DESCRIPTOR_ALIGNMENT = 8u;
constexpr uint32_t BLUA32_TYPE_KIND_OFFSET = 0u;
constexpr uint32_t BLUA32_TYPE_BODY_BYTES_OFFSET = 4u;
constexpr uint32_t BLUA32_TYPE_ALIGNMENT_OFFSET = 8u;
constexpr uint32_t BLUA32_TYPE_STRIDE_OFFSET = 12u;
constexpr uint32_t BLUA32_TYPE_EDGE_COUNT_OFFSET = 16u;
constexpr uint32_t BLUA32_TYPE_EDGE_TABLE_OFFSET = 20u;
constexpr uint32_t BLUA32_TYPE_NAME_OFFSET = 24u;
constexpr uint32_t BLUA32_TYPE_FIELD_COUNT_OFFSET = 28u;
constexpr uint32_t BLUA32_TYPE_FIELD_TABLE_OFFSET = 32u;
constexpr uint32_t BLUA32_TYPE_ELEMENT_OFFSET = 36u;
constexpr uint32_t BLUA32_TYPE_FLAGS_OFFSET = 40u;
constexpr uint32_t BLUA32_TYPE_RESERVED_OFFSET = 44u;
constexpr uint32_t BLUA32_TYPE_FIELD_SIZE = 16u;
constexpr uint32_t BLUA32_TYPE_FIELD_NAME_OFFSET = 0u;
constexpr uint32_t BLUA32_TYPE_FIELD_TYPE_OFFSET = 4u;
constexpr uint32_t BLUA32_TYPE_FIELD_PAYLOAD_OFFSET = 8u;
constexpr uint32_t BLUA32_TYPE_FIELD_FLAGS_OFFSET = 12u;
constexpr uint32_t BLUA32_TYPE_REF_SIZE = 8u;
constexpr uint32_t BLUA32_TYPE_REF_KIND_OFFSET = 0u;
constexpr uint32_t BLUA32_TYPE_REF_DETAIL_OFFSET = 4u;
constexpr uint32_t BLUA32_TYPE_NULLABLE = 0x80000000u;
constexpr uint32_t BLUA32_TYPE_EDGE_SIZE = 8u;
constexpr uint32_t BLUA32_TYPE_EDGE_OFFSET = 0u;
constexpr uint32_t BLUA32_TYPE_EDGE_KIND_OFFSET = 4u;
constexpr uint32_t BLUA32_TYPE_EDGE_VALUE = 255u;
constexpr uint32_t BLUA32_MANIFEST_HEADER_SIZE = 4u;
constexpr uint32_t BLUA32_MANIFEST_ENTRY_HEADER_SIZE = 16u;
constexpr uint32_t BLUA32_TYPE_CONTRACT_HEADER_SIZE = 24u;

enum class Blua32TypeRefKind : uint32_t {
	Nil = 0u,
	Bool = 1u,
	I32 = 2u,
	U32 = 3u,
	F32 = 4u,
	Word = 5u,
	Addr = 6u,
	String = 7u,
	Table = 8u,
	Thread = 9u,
	Fn = 10u,
	Record = 11u,
	Array = 12u,
	Struct = 13u,
	Reserved = 14u,
	Value = 15u,
	U8 = 16u,
	I8 = 17u,
	U16 = 18u,
	I16 = 19u,
	F64Storage = 20u,
	ConstStringIndex = 21u,
	FixedArray = 22u,
};

enum class Blua32DescriptorKind : uint32_t {
	Record = 1u,
	Array = 2u,
	Closure = 3u,
	Cell = 4u,
	Struct = 5u,
	FixedArray = 7u,
};

enum class Blua32ManifestKind : uint32_t {
	ExportFunction = 1u,
	ImportFunction = 2u,
	ExportType = 3u,
	ImportType = 4u,
};

constexpr uint32_t BLUA32_CALLABLE_ROOT_KIND = 16u;
constexpr uint32_t BLUA32_SIGNATURE_SIZE = 32u;
constexpr uint32_t BLUA32_SIGNATURE_ALIGNMENT = 8u;
constexpr uint32_t BLUA32_SIGNATURE_PARAMETERS_OFFSET = 0u;
constexpr uint32_t BLUA32_SIGNATURE_RESULTS_OFFSET = 4u;
constexpr uint32_t BLUA32_SIGNATURE_EFFECTS_OFFSET = 8u;
constexpr uint32_t BLUA32_SIGNATURE_FLAGS_OFFSET = 12u;
constexpr uint32_t BLUA32_SIGNATURE_PARAMETER_REFS_OFFSET = 16u;
constexpr uint32_t BLUA32_SIGNATURE_RESULT_REFS_OFFSET = 20u;
constexpr uint32_t BLUA32_SIGNATURE_CONTRACT_OFFSET = 24u;
constexpr uint32_t BLUA32_SIGNATURE_CONTRACT_BYTES_OFFSET = 28u;
constexpr uint32_t BLUA32_SIGNATURE_VARIADIC = 1u;
constexpr uint32_t BLUA32_SIGNATURE_OPEN_RESULTS = 2u;
constexpr uint32_t BLUA32_EFFECT_MASK = 511u;

enum class Blua32Effect : uint32_t { ReadHeap = 1u, WriteHeap = 2u, Alloc = 4u, Gc = 8u, Suspend = 16u, Trap = 32u, Callback = 64u, Mmio = 128u, Unsafe = 256u };

} // namespace bmsx
