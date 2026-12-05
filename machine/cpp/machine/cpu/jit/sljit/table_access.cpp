#include "machine/cpu/jit/sljit/table_access.h"

#include "machine/cpu/table.h"
#include "spec/blua32/opcode.h"

namespace bmsx {

void emitHashVector(sljit_compiler* c, sljit_s32 header, sljit_s32 storage) {
	sljit_emit_op1(c, SLJIT_MOV_U32, storage, 0, SLJIT_MEM1(header), static_cast<u32>(TableHeader::HashStorage));
	NativeBlockAbi::emitRamMask(c, storage, storage, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, storage, storage);
}

void emitVectorIndex(sljit_compiler* c, sljit_s32 dest, sljit_s32 base, sljit_s32 index, int shift) {
#if defined(SLJIT_CONFIG_ARM_THUMB2) && SLJIT_CONFIG_ARM_THUMB2
	sljit_emit_op2_shift(c, SLJIT_ADD | SLJIT_SHL_IMM, dest, 0, base, 0, index, 0, shift);
#else
	sljit_emit_op2(c, SLJIT_SHL, dest, 0, index, 0, SLJIT_IMM, shift);
	sljit_emit_op2(c, SLJIT_ADD, dest, 0, base, 0, dest, 0);
#endif
}

std::array<sljit_jump*, 2> emitStringProbe(sljit_compiler* c, sljit_s32 header, std::optional<StringId> key) {
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM1(header), u32(TableHeader::Hash));
	auto* empty = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	emitHashVector(c, header, SLJIT_R3);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	if (key) sljit_emit_op2(c, SLJIT_AND32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, hashCanonicalTableKey(valueString(*key)));
	else {
		sljit_emit_op2(c, SLJIT_LSHR32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::keyWord,
			SLJIT_IMM, BLUA32_STRING_RECORD_ALIGNMENT_SHIFT);
		sljit_emit_op2(c, SLJIT_AND32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R2, 0);
	}
	auto* probe = sljit_emit_label(c);
	emitVectorIndex(c, SLJIT_R1, SLJIT_R3, SLJIT_R1, HASH_NODE_SHIFT);
	auto* other = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::KeyWord),
		key ? SLJIT_IMM : SLJIT_MEM1(SLJIT_SP), key ? static_cast<sljit_sw>(*key) : NativeTableScratch::keyWord);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::KeyTag));
	auto* found = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, u8(ValueTag::String));
	sljit_set_label(other, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_S32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::Link));
	sljit_set_label(sljit_emit_cmp(c, SLJIT_SIG_GREATER_EQUAL, SLJIT_R1, 0, SLJIT_IMM, 0), probe);
	auto* absent = sljit_emit_jump(c, SLJIT_JUMP);
	sljit_set_label(found, sljit_emit_label(c));
	return {empty, absent};
}

std::array<sljit_jump*, 2> checkStringNodeKey(sljit_compiler* c, std::optional<StringId> fixedKey, NativeHashNode node,
	sljit_s32 scratch) {
	std::array<sljit_jump*, 2> checks;
	checks[0] = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32,
		SLJIT_MEM1(node.base), node.offset + static_cast<u32>(HashNodeField::KeyWord),
		fixedKey ? SLJIT_IMM : SLJIT_MEM1(SLJIT_SP), fixedKey ? static_cast<sljit_sw>(*fixedKey) : NativeTableScratch::keyWord);
	sljit_emit_op1(c, SLJIT_MOV_U8, scratch, 0, SLJIT_MEM1(node.base), node.offset + static_cast<u32>(HashNodeField::KeyTag));
	checks[1] = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, scratch, 0,
		SLJIT_IMM, static_cast<u8>(ValueTag::String));
	return checks;
}

namespace {
constexpr sljit_sw nodeKeyWord = static_cast<u32>(HashNodeField::KeyWord);
constexpr sljit_sw nodeValueWord = static_cast<u32>(HashNodeField::ValueWord);
constexpr sljit_sw nodeKeyTag = static_cast<u32>(HashNodeField::KeyTag);
constexpr sljit_sw nodeValueTag = static_cast<u32>(HashNodeField::ValueTag);
constexpr sljit_sw array = static_cast<u32>(TableHeader::Array);
constexpr sljit_sw hash = static_cast<u32>(TableHeader::Hash);
constexpr sljit_sw meta = static_cast<u32>(TableHeader::Metatable);
constexpr sljit_sw nilTag = static_cast<u8>(ValueTag::Nil);
} // namespace

sljit_label* emitTableLengthProbe(sljit_compiler* c) {
	auto* entry = sljit_emit_label(c);
	constexpr auto ret = NATIVE_TABLE_LENGTH_RETURN;
	sljit_emit_op_dst(c, SLJIT_FAST_ENTER, SLJIT_MEM1(SLJIT_SP), ret);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	auto* metatable = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), meta, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Length));
	auto* outside = sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), array);

	// Bind the tag at array[hint]. Neither a cached length nor an empty
	// array proves a boundary by itself: integer keys can live in the hash.
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::ArrayStorage));
	NativeBlockAbi::emitRamMask(c, SLJIT_R3, SLJIT_R3, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R3, SLJIT_R3);
	sljit_emit_op2(c, SLJIT_SHL32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), array, SLJIT_IMM, 2);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R2, 0);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R1, 0);
	auto* zero = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), -1);
	auto* hole = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, nilTag);
	sljit_set_label(zero, sljit_emit_label(c));
	auto* inside = sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), array);
	auto* hashTail = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), hash, SLJIT_IMM, 0);
	auto* end = sljit_emit_jump(c, SLJIT_JUMP);
	sljit_set_label(inside, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), 0);
	auto* extends = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, nilTag);
	sljit_set_label(end, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_R1, 0);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), ret);
	auto* search = sljit_emit_label(c);
	for (auto* miss : {metatable, outside, hole, hashTail, extends}) sljit_set_label(miss, search);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, -1);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), ret);
	return entry;
}

sljit_label* emitTableIteratorScan(sljit_compiler* c) {
	using Scratch = NativeTableIteratorScratch;
	auto* entry = sljit_emit_label(c);
	sljit_emit_op_dst(c, SLJIT_FAST_ENTER, SLJIT_MEM1(SLJIT_SP), Scratch::returnAddress);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), array);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R0), hash);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::hashStorage, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::HashStorage));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::ArrayStorage));
	if constexpr (std::endian::native == std::endian::big) {
		for (const auto reg : {SLJIT_R0, SLJIT_R2, SLJIT_R3})
			sljit_emit_op1(c, SLJIT_REV32, reg, 0, reg, 0);
	}
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::arrayEnd, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::hashCount, SLJIT_R3, 0);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), Scratch::words, SLJIT_R0, 0);
	sljit_emit_op2(c, SLJIT_SHL, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 2);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_R2, 0);

	// R0 is the tag lane, R1 is the logical position. As in LuaJIT ARM
	// BC_ITERN, scan array holes before hash nodes and retain that position
	// as the next cursor. The split planes let holes skip payload loads.
	auto* arrayLoop = sljit_emit_label(c);
	auto* arrayDone = sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
		SLJIT_MEM1(SLJIT_SP), Scratch::arrayEnd);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R3, 0, SLJIT_MEM2(SLJIT_R0, SLJIT_R1), 0);
	auto* arrayHit = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_IMM, nilTag);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_set_label(sljit_emit_jump(c, SLJIT_JUMP), arrayLoop);

	sljit_set_label(arrayHit, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), Scratch::words);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::cursor, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM2(SLJIT_R0, SLJIT_R1), 2);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_R3, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_R0, 0);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R3, 0, SLJIT_R3, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, static_cast<u8>(ValueTag::Integer));
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), Scratch::returnAddress);

	sljit_set_label(arrayDone, sljit_emit_label(c));
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), Scratch::arrayEnd);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), Scratch::hashStorage);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R0, 0, SLJIT_R0, 0);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	// One node holds both tags and payloads; an empty mapping skips payloads.
	auto* hashLoop = sljit_emit_label(c);
	auto* exhausted = sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
		SLJIT_MEM1(SLJIT_SP), Scratch::hashCount);
	sljit_emit_op2(c, SLJIT_SHL, SLJIT_R3, 0, SLJIT_R1, 0, SLJIT_IMM, HASH_NODE_SHIFT);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R0, 0, SLJIT_R3, 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), nodeKeyTag);
	auto* missingKey = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, nilTag);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), nodeValueTag);
	auto* hashHit = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, nilTag);
	sljit_set_label(missingKey, sljit_emit_label(c));
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_set_label(sljit_emit_jump(c, SLJIT_JUMP), hashLoop);

	sljit_set_label(hashHit, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::valueTag, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R3), nodeKeyTag);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), nodeKeyWord);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R3), nodeValueWord);
	if constexpr (std::endian::native == std::endian::big) {
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R2, 0, SLJIT_R2, 0);
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R3, 0, SLJIT_R3, 0);
	}
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(SLJIT_SP), Scratch::cursor, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), Scratch::arrayEnd);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), Scratch::valueTag);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), Scratch::returnAddress);

	sljit_set_label(exhausted, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::cursor, SLJIT_IMM, 0);
	for (const auto reg : {SLJIT_R0, SLJIT_R1, SLJIT_R2, SLJIT_R3})
		sljit_emit_op1(c, SLJIT_MOV32, reg, 0, SLJIT_IMM, 0);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), Scratch::returnAddress);
	return entry;
}

} // namespace bmsx
