#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/table_access.h"
#include "machine/cpu/table.h"
#include "machine/cpu/jit/sljit/value_transport.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

namespace {

// LuaJIT asm_href: start at this key's home and follow only its chain.
// On a match R1 addresses the node; on a miss execution falls through.
sljit_jump* emitHashProbe(sljit_compiler* c, std::optional<ValueTag> tag) {
	constexpr auto imm = SLJIT_IMM;
	const auto keyWord = NativeTableScratch::keyWord, keyTag = NativeTableScratch::keyTag;
	constexpr auto mem = SLJIT_MEM1(SLJIT_SP);
	if (!tag) sljit_emit_op1(c, SLJIT_MOV32, mem, keyTag, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV32, mem, keyWord, SLJIT_R3, 0);
	if (tag == ValueTag::String) {
		sljit_emit_op2(c, SLJIT_LSHR32, SLJIT_R2, 0, SLJIT_R3, 0, imm, BLUA32_STRING_RECORD_ALIGNMENT_SHIFT);
	} else if (tag == ValueTag::Integer || tag == ValueTag::KeyIndex) {
		sljit_emit_op2(c, SLJIT_ROTL32, SLJIT_R1, 0, SLJIT_R3, 0, imm, TABLE_HASH_ROTATE);
		sljit_emit_op2(c, SLJIT_XOR32, SLJIT_R2, 0, SLJIT_R3, 0, SLJIT_R1, 0);
		sljit_emit_op2(c, SLJIT_MUL32, SLJIT_R2, 0, SLJIT_R2, 0, imm, TABLE_HASH_MULTIPLIER);
		sljit_emit_op2(c, SLJIT_LSHR32, SLJIT_R1, 0, SLJIT_R2, 0, imm, TABLE_HASH_SHIFT);
		sljit_emit_op2(c, SLJIT_XOR32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_R1, 0);
	} else if (tag == ValueTag::True || tag == ValueTag::False) {
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, imm, hashCanonicalTableKey(valueFromTag(*tag)));
	} else if (tag == ValueTag::BuiltinFunction) {
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R3, 0, imm, 1);
		sljit_emit_op2(c, SLJIT_MUL32, SLJIT_R2, 0, SLJIT_R2, 0, imm, hashCanonicalTableKey(valueFromTag(*tag)));
	} else {
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R3, 0, imm, TABLE_REF_HASH_BIAS);
		sljit_emit_op2(c, SLJIT_XOR32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R2, 0);
		sljit_emit_op2(c, SLJIT_ROTL32, SLJIT_R1, 0, SLJIT_R2, 0, imm, TABLE_REF_ROT1);
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R1, 0);
		sljit_emit_op2(c, SLJIT_ROTL32, SLJIT_R2, 0, SLJIT_R2, 0, imm, TABLE_REF_ROT12);
		sljit_emit_op2(c, SLJIT_XOR32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_R3, 0);
		sljit_emit_op2(c, SLJIT_ROTL32, SLJIT_R3, 0, SLJIT_R3, 0, imm, TABLE_REF_ROT3);
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_R3, 0);
	}
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Hash));
	auto* empty = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, imm, 0);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R1, 0, imm, 1);
	sljit_emit_op2(c, SLJIT_AND32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R2, 0);
	emitHashVector(c, SLJIT_R0, SLJIT_R3);
	auto* loop = sljit_emit_label(c);
	emitHashNodeIndex(c, SLJIT_R1, SLJIT_R3, SLJIT_R1);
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
	auto* found = emitHashProbe(c, std::nullopt);
	sljit_emit_op1(c, SLJIT_MOV, SLJIT_R1, 0, SLJIT_IMM, 0);
	sljit_set_label(found, sljit_emit_label(c));
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	return entry;
}

void NativeLowering::emitIdentityAccess(const NativeTableAccess& a, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	constexpr auto imm = SLJIT_IMM;
	sljit_jump* found;
	if (a.identityTag) found = emitHashProbe(c, a.identityTag);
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
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R3, 0, SLJIT_R1, 0, NativeBlockAbi::ram, 0);
		emitRamRecordWriteWatch(SLJIT_R3, 0, SLJIT_R2, SLJIT_R3);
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

void NativeLowering::emitAbsentKey(NativeValueRef receiver, i32 key, NativeTableKey keyKind,
	const NativeAbsentKey& guard, bool insert, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	const auto& state = m_cache.state();
	if (!guard.freshMiss) fault(BMSX_GUARD(guardTag(receiver, ValueTag::Table, SLJIT_R1), "cold when receiver is not a table"), exit, state);
	if (keyKind == NativeTableKey::Value)
		fault(BMSX_GUARD(guardTag(key, guard.keyTag, SLJIT_R1), "cold when key tag differs from recording"), exit, state);
	// asm_tvptr: carry only the actual key to the C call, not the frame.
	if (insert || (!guard.freshMiss && (guard.keyTag == ValueTag::Integer || !guard.emptyHash))) {
		if (keyKind == NativeTableKey::Field) emitPoolWord(key, SLJIT_R3);
		else if (keyKind == NativeTableKey::Integer || guard.keyTag <= ValueTag::True)
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_IMM, keyKind == NativeTableKey::Integer ? key : 0);
		else emitPayload(key, SLJIT_R3);
		if (insert) {
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_IMM, u8(guard.keyTag));
			emitValueTransportStore(c, SLJIT_SP, NativeTableScratch::keyValue, SLJIT_R3, SLJIT_R2);
		}
	}
	if (guard.freshMiss) return;
	emitPayload(receiver, SLJIT_R0);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	if (guard.keyTag == ValueTag::Integer) {
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R3, 0, SLJIT_IMM, 1);
		fault(BMSX_GUARD(sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Array)),
			"cold when the key now has an array slot"), exit, state);
	}
	if (guard.emptyHash)
		fault(BMSX_GUARD(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Hash), SLJIT_IMM, 0),
			"cold when recorded empty hash has acquired storage"), exit, state);
	else fault(BMSX_GUARD(emitHashProbe(c, guard.keyTag), "cold when HREF finds an existing key instead of an absent slot"), exit, state);
	if (guard.bare)
		fault(BMSX_GUARD(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Metatable), SLJIT_IMM, 0),
			"cold when formerly bare receiver has a metatable"), exit, state);
	else {
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Metatable));
		auto* bare = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0);
		NativeBlockAbi::emitRamMask(c, SLJIT_R2, SLJIT_R2, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), TABLE_NEW_INDEX_ABSENT_BYTE);
		fault(BMSX_GUARD(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 1),
			"cold when __newindex is no longer absent"), exit, state);
		sljit_set_label(bare, sljit_emit_label(c));
	}
}

void NativeLowering::lowerOperation(const NativeMissingIndex& a, const NativeInstruction& row) {
	auto& exit = *sideExit(row.slow);
	emitAbsentKey(a.receiver, a.key, a.keyKind, a.guard, false, exit);
	if (!a.write) emitConstant(a.value, valueNil());
	else fault(guardTag(a.value, ValueTag::Nil, SLJIT_R2), exit, m_cache.state());
}

void NativeLowering::emitNewReference(const NativeNewReference& a, const NativeInstruction& row) {
	auto* c = m_compiler;
	auto& exit = *sideExit(row.slow);
	const auto& store = std::get<NativeReferencedSlot>(row.operation);
	emitAbsentKey(a.receiver, a.key, a.keyKind, a.guard, true, exit);
	// A missing-key nil assignment does not allocate in Lua 5.5.
	if (store.store.nilValue != NativeNilValue::Present) {
		emitTag(store.value, SLJIT_R2);
		fault(BMSX_GUARD(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, u8(ValueTag::Nil)),
			"cold when nil is assigned to an absent key"), exit, m_cache.state());
	}
	m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::Unchanged);
	NativeBlockAbi::loadState(c, SLJIT_R0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), offsetof(NativeBlockRunState, heap));
	emitPayload(a.receiver, SLJIT_R1);
	sljit_get_local_base(c, SLJIT_R2, 0, NativeTableScratch::keyValue);
	constexpr auto newKey = static_cast<Value* (*)(GcHeap*, u32, const Value*)>(TableRecord::newKey);
	sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS3(P, P, 32, P), SLJIT_IMM, SLJIT_FUNC_ADDR(newKey));
	m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
	fault(BMSX_GUARD(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R0, 0, SLJIT_IMM, 0),
		"cold only if the heap actually refused table growth"), exit, m_cache.state());
	if (store.home) m_cache.defineTableRef(*store.home, SLJIT_R0, 0);
}

void NativeLowering::lowerOperation(const NativeReferencedSlot& a, const NativeInstruction& row) {
	if (a.elided) return;
	auto* c = m_compiler;
	// The initial HSTORE consumes the C return register. Later HLOAD/HSTORE
	// use the same SSA result in its assigned register or spill slot.
	const auto ref = row.newRef ? SLJIT_R0 : m_cache.readTableRef(*a.home, SLJIT_R0);
	if (!a.write) {
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(ref), VALUE_LOW_WORD_BYTE_OFFSET);
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R3, 0, SLJIT_MEM1(ref), VALUE_HEADER_BYTE_OFFSET);
		emitRawStore(a.value, SLJIT_R2, SLJIT_R3, m_uses.nextOperandDemand(m_instruction, a.value));
		return;
	}
	if (m_bindings.historyWriteWatches) {
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R1, 0, ref, 0, NativeBlockAbi::ram, 0);
		emitRamRecordWriteWatch(SLJIT_R1, 0, SLJIT_R2, SLJIT_R3);
	}
	emitRawLoad(a.value, SLJIT_R2, SLJIT_R3);
	emitValueTransportStore(c, ref, 0, SLJIT_R2, SLJIT_R3);
	if (!row.newRef) {
		const auto keyTag = m_newReferences[a.ref-1].guard.keyTag;
		const bool keyBarrier = !a.wasNonNil && valueTagHasGcEdge(keyTag) && a.store.nilValue != NativeNilValue::Nil;
		const auto known = a.keyKind == NativeTableKey::Field ? nativeImageConstant(m_constants, a.key)
			: a.key < 0 ? nativeImageConstant(m_constants, -1-a.key) : std::nullopt;
		const bool maySetMethod = keyTag == ValueTag::String && (!known || asStringId(*known) == NEW_INDEX_KEY);
		if (!keyBarrier && a.store.barrier == NativeGcBarrier::None && !maySetMethod) return;
		if (keyBarrier) sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, ref, 0);
		emitPayload(a.receiver, SLJIT_R0);
		NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
		if (keyBarrier) {
			auto* nil = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_IMM, u8(ValueTag::Nil));
			emitStoreBarrier(a.value, NativeGcBarrier::Reference, StoreBarrierRecord::HashEntry);
			sljit_set_label(nil, sljit_emit_label(c));
		} else emitStoreBarrier(a.value, a.store.barrier, StoreBarrierRecord::Table);
		// An interned ordinary field cannot invalidate the metamethod cache.
		// On an actual write to __newindex the HSTORE itself proves presence
		// or absence: no second hash lookup or semantic exit is necessary.
		if (maySetMethod) {
			sljit_jump* ordinary = nullptr;
			if (!known) {
				if (a.keyKind == NativeTableKey::Field) emitPoolWord(a.key, SLJIT_R1);
				else emitPayload(a.key, SLJIT_R1);
				ordinary = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, NEW_INDEX_KEY);
			}
			emitTag(a.value, SLJIT_R2);
			sljit_emit_op2u(c, SLJIT_SUB32 | SLJIT_SET_Z, SLJIT_R2, 0, SLJIT_IMM, u8(ValueTag::Nil));
			sljit_emit_op_flags(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_EQUAL);
			sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_R0), TABLE_NEW_INDEX_ABSENT_BYTE, SLJIT_R2, 0);
			if (m_bindings.historyWriteWatches) {
				sljit_emit_op2(c, SLJIT_SUB, SLJIT_R1, 0, SLJIT_R0, 0, NativeBlockAbi::ram, 0);
				emitRamRecordWriteWatch(SLJIT_R1, 0, SLJIT_R2, SLJIT_R3);
			}
			if (ordinary) sljit_set_label(ordinary, sljit_emit_label(c));
		}
	}
}
} // namespace bmsx
