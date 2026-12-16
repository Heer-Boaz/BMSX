#pragma once

#include "spec/blua32/instruction_format.h"

namespace bmsx {

constexpr uint32_t BLUA32_IMAGE_MAGIC = 0x32334c42u;
constexpr uint32_t BLUA32_IMAGE_HEADER_SIZE = 88u;

constexpr uint32_t BLUA32_IMAGE_MAGIC_OFFSET = 0u;
constexpr uint32_t BLUA32_IMAGE_BYTE_COUNT_OFFSET = 4u;
constexpr uint32_t BLUA32_IMAGE_FLAGS_OFFSET = 8u;
constexpr uint32_t BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET = 12u;
constexpr uint32_t BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET = 16u;
constexpr uint32_t BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET = 20u;
constexpr uint32_t BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET = 24u;
constexpr uint32_t BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET = 28u;
constexpr uint32_t BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET = 32u;
constexpr uint32_t BLUA32_IMAGE_RODATA_ADDRESS_OFFSET = 36u;
constexpr uint32_t BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET = 40u;
constexpr uint32_t BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET = 44u;
constexpr uint32_t BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET = 48u;
constexpr uint32_t BLUA32_IMAGE_DATA_ADDRESS_OFFSET = 52u;
constexpr uint32_t BLUA32_IMAGE_BSS_ADDRESS_OFFSET = 56u;
constexpr uint32_t BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET = 60u;
// TEXT is the image's prototypes, one after another (each `sizept` long).
constexpr uint32_t BLUA32_IMAGE_TEXT_ADDRESS_OFFSET = 64u;
constexpr uint32_t BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET = 68u;
constexpr uint32_t BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET = 72u;
constexpr uint32_t BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET = 76u;
// The image's module table: a static table record mapping each public const
// module's path to its value, or 0. A cart's compiler reads its BIOS's.
constexpr uint32_t BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET = 80u;
// The system image's string index: the static table record whose entries are
// every string value's methods, or 0. A cart image has none.
constexpr uint32_t BLUA32_IMAGE_STRING_INDEX_ADDRESS_OFFSET = 84u;

// A prototype: lj_obj.h GCproto, with its bytecode, constants and upvalue
// list colocated (lj_parse.c fs_finish). The same block in ROM and in the
// heap. A function value holds the address of bc[0]:
// prototype = pc - BLUA32_PROTO_SIZE.
//   header | bc[sizebc] | pad | kgc[sizekgc] (downwards from k) |
//   kn[sizekn] (Values, upwards from k) | uv[sizeuv] (u16) | pad to 8
constexpr uint32_t BLUA32_PROTO_ALIGNMENT = 8u;
constexpr uint32_t BLUA32_PROTO_SIZE = 48u;
// 0: GC header word (kind, color, flags), 4: GC link.
constexpr uint32_t BLUA32_PROTO_NUMPARAMS_OFFSET = 8u; // u8
constexpr uint32_t BLUA32_PROTO_FRAMESIZE_OFFSET = 9u; // u8
constexpr uint32_t BLUA32_PROTO_SIZEBC_OFFSET = 12u;
constexpr uint32_t BLUA32_PROTO_GCLIST_OFFSET = 16u;
constexpr uint32_t BLUA32_PROTO_K_OFFSET = 20u;
constexpr uint32_t BLUA32_PROTO_UV_OFFSET = 24u;
constexpr uint32_t BLUA32_PROTO_SIZEKGC_OFFSET = 28u;
constexpr uint32_t BLUA32_PROTO_SIZEKN_OFFSET = 32u;
constexpr uint32_t BLUA32_PROTO_SIZEPT_OFFSET = 36u;
constexpr uint32_t BLUA32_PROTO_SIZEUV_OFFSET = 40u; // u8
constexpr uint32_t BLUA32_PROTO_FLAGS_OFFSET = 41u; // u8

constexpr uint32_t BLUA32_PROTO_VARARG = 0x02u;
// A program entry: the only kind of function cop0.exec starts.
constexpr uint32_t BLUA32_PROTO_PROGRAM_ENTRY = 0x80u;

constexpr uint32_t BLUA32_KGC_SIZE = 4u;
constexpr uint32_t BLUA32_KN_SIZE = 8u;

// lj_obj.h PROTO_UV_*: a slot of the enclosing frame, or the enclosing
// function's upvalue index.
constexpr uint32_t BLUA32_UV_SIZE = 2u;
constexpr uint32_t BLUA32_UV_LOCAL = 0x8000u;
constexpr uint32_t BLUA32_UV_IMMUTABLE = 0x4000u;
constexpr uint32_t BLUA32_UV_INDEX_MASK = 0x3fffu;
// sizeuv is one byte of the prototype header.
constexpr uint32_t BLUA32_MAX_UPVALUES = 0xffu;

// Offsets of a prototype's colocated arrays from its start, and its size.
struct Blua32ProtoLayout { uint32_t k, uv, sizept; };
constexpr Blua32ProtoLayout blua32ProtoLayout(uint32_t sizebc, uint32_t sizekgc, uint32_t sizekn, uint32_t sizeuv) {
	const uint32_t kgc = BLUA32_PROTO_SIZE + 4u * sizebc;
	const uint32_t k = (kgc + BLUA32_KGC_SIZE * sizekgc + 7u) & ~7u;
	const uint32_t uv = k + BLUA32_KN_SIZE * sizekn;
	return {k, uv, (uv + BLUA32_UV_SIZE * sizeuv + 7u) & ~7u};
}

// Static tables: consecutive 8-aligned records in the storage layout of a table.
// TDUP copies one as it is (lj_bcread.c bcread_ktab, lj_tab_dup); a RomTable
// value names one and reads it in place. A record holds the array size, the
// hash node count, the free-node cursor and the border (`#t`, the length the
// runtime gives a copy), then the array Values and the hash nodes
// (table_format). Node positions follow the final String ids. A string key
// whose value is nil keeps its node.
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
