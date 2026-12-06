#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/table_access.h"
#include "machine/cpu/table.h"

namespace bmsx {

namespace {

// LuaJIT asm_href: start at this key's home and follow only its chain.
// On a match R1 addresses the node; on a miss execution falls through.
sljit_jump* emitIdentityProbe(sljit_compiler* c, std::optional<ValueTag> tag) {
	constexpr auto imm = SLJIT_IMM;
	const auto keyWord = NativeTableScratch::keyWord, keyTag = NativeTableScratch::tagOffset;
	constexpr auto mem = SLJIT_MEM1(SLJIT_SP);
	if (!tag) sljit_emit_op1(c, SLJIT_MOV32, mem, keyTag, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV32, mem, keyWord, SLJIT_R3, 0);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R3, 0, imm, TABLE_REF_HASH_BIAS);
	sljit_emit_op2(c, SLJIT_XOR32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R2, 0);
	sljit_emit_op2(c, SLJIT_ROTL32, SLJIT_R1, 0, SLJIT_R2, 0, imm, TABLE_REF_ROT1);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R1, 0);
	sljit_emit_op2(c, SLJIT_ROTL32, SLJIT_R2, 0, SLJIT_R2, 0, imm, TABLE_REF_ROT12);
	sljit_emit_op2(c, SLJIT_XOR32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_R3, 0);
	sljit_emit_op2(c, SLJIT_ROTL32, SLJIT_R3, 0, SLJIT_R3, 0, imm, TABLE_REF_ROT3);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_R3, 0);
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Hash));
	auto* empty = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, imm, 0);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R1, 0, imm, 1);
	sljit_emit_op2(c, SLJIT_AND32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R2, 0);
	emitHashVector(c, SLJIT_R0, SLJIT_R3);
	auto* loop = sljit_emit_label(c);
	emitVectorIndex(c, SLJIT_R1, SLJIT_R3, SLJIT_R1, HASH_NODE_SHIFT);
	auto* other = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::KeyWord), mem, keyWord);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::KeyTag));
	auto* found = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0,
		tag ? imm : mem, tag ? u8(*tag) : keyTag);
	sljit_set_label(other, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_S32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::Link));
	sljit_set_label(sljit_emit_cmp(c, SLJIT_SIG_GREATER_EQUAL, SLJIT_R1, 0, imm, 0), loop);

	sljit_set_label(empty, sljit_emit_label(c));
	return found;
}

} // namespace

// Non-recorded, polymorphic sites share one in-frame search rather than
// inlining a complete hash loop for every possible kind of GETT and SETT.
sljit_label* emitDynamicIdentityProbe(sljit_compiler* c) {
	auto* entry = sljit_emit_label(c);
	sljit_emit_op_dst(c, SLJIT_FAST_ENTER, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	auto* found = emitIdentityProbe(c, std::nullopt);
	sljit_emit_op1(c, SLJIT_MOV, SLJIT_R1, 0, SLJIT_IMM, 0);
	sljit_set_label(found, sljit_emit_label(c));
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	return entry;
}

void NativeLowering::emitIdentityAccess(const NativeTableAccess& a, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	constexpr auto imm = SLJIT_IMM, mem = SLJIT_MEM1(SLJIT_SP);
	sljit_jump* found;
	if (a.identityTag) found = emitIdentityProbe(c, a.identityTag);
	else {
		sljit_emit_ijump(c, SLJIT_FAST_CALL, imm, reinterpret_cast<sljit_sw>(nativeBlockGate().identityProbe));
		found = sljit_emit_cmp(c, SLJIT_NOT_EQUAL, SLJIT_R1, 0, imm, 0);
	}
	const bool load = a.mode == NativeTableMode::Read;
	if (load) {
		// A missing entry has no observable payload.
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, imm, u8(ValueTag::Nil));
		auto* absent = sljit_emit_jump(c, SLJIT_JUMP);
		sljit_set_label(found, sljit_emit_label(c));
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::ValueWord));
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::ValueTag));
		auto* own = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0, imm, u8(ValueTag::Nil));
		sljit_set_label(absent, sljit_emit_label(c));
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Metatable), imm, 0), exit, m_cache.state());
		sljit_set_label(own, sljit_emit_label(c));
		return;
	}

	// A genuine NEWREF or a method needs the semantic owner. A matching
	// tombstone can instead be reactivated after checking __newindex.
	fault(BMSX_GUARD(sljit_emit_jump(c, SLJIT_JUMP), "identity key absent: insertion requires the table store"), exit, m_cache.state());
	sljit_set_label(found, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::ValueTag));
	auto* own = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, imm, u8(ValueTag::Nil));
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Metatable));
	auto* bare = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, imm, 0);
	NativeBlockAbi::emitRamMask(c, SLJIT_R2, SLJIT_R2, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), TABLE_NEW_INDEX_ABSENT_BYTE);
	fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, imm, 1), exit, m_cache.state());
	auto* admitted = sljit_emit_label(c);
	sljit_set_label(bare, admitted); sljit_set_label(own, admitted);
	if (m_bindings.historyWriteWatches && !a.store.historyValueAdmitted) {
		// Adjacent value lanes can straddle a history page. Admit both before
		// a following store reuses this proof, even if this one only clears a tag.
		for (auto lane : {HashNodeField::ValueWord, HashNodeField::ValueTag}) {
			sljit_emit_op2(c, SLJIT_SUB, SLJIT_R2, 0, SLJIT_R1, 0, NativeBlockAbi::ram, 0);
			sljit_emit_op2(c, SLJIT_ADD32, mem, NativeTableScratch::wordOffset, SLJIT_R2, 0, imm, u32(lane));
			emitRamRecordWriteWatch(mem, NativeTableScratch::wordOffset, SLJIT_R2, SLJIT_R3);
		}
	}
	emitTag(a.value, SLJIT_R3);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::ValueTag), SLJIT_R3, 0);
	if (a.store.nilValue == NativeNilValue::Nil) return;
	auto* nil = a.store.nilValue == NativeNilValue::Dynamic
		? sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R3, 0, imm, u8(ValueTag::Nil)) : nullptr;
	emitPayload(a.value, SLJIT_R2);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::ValueWord), SLJIT_R2, 0);
	// Reactivating a tombstone also publishes its collectable key.
	emitStoreBarrier(a.value, NativeGcBarrier::Reference, StoreBarrierRecord::HashEntry);
	if (nil) sljit_set_label(nil, sljit_emit_label(c));
}
} // namespace bmsx
