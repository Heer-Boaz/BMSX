#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/table_access.h"
#include "machine/cpu/table.h"
#include "machine/memory/mapped_page.h"
#include "spec/blua32/opcode.h"

#include <algorithm>
#include <limits>

namespace bmsx {

namespace {
constexpr auto receiver = NativeTableScratch::receiver;
constexpr auto keyWord = NativeTableScratch::keyWord;
constexpr auto arrayLength = NativeTableScratch::arrayLength;
constexpr auto wordOffset = NativeTableScratch::wordOffset;
constexpr auto tagOffset = NativeTableScratch::tagOffset;
} // namespace

void NativeLowering::lowerOperation(const NativeIsNext& entry, const NativeInstruction&) {
	auto* c = m_compiler;
	const auto state = m_cache.state();
	const auto base = entry.base;
	auto* function = m_cache.guard(base, ValueTag::BuiltinFunction, SLJIT_R2);
	emitPayload(base, SLJIT_R2);
	auto* id = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, u32(BuiltinFunctionId::Next));
	auto* table = m_cache.guard(base + 1, ValueTag::Table, SLJIT_R2);
	auto* key = m_cache.guard(base + 2, ValueTag::Nil, SLJIT_R2);
	emitConstant(base + 2, valueFromTag(ValueTag::KeyIndex, 0));
	emitExit(*sideExit(m_ir[m_current].taken), 1, EdgePosition::BeforeAlternate);

	auto* generic = sljit_emit_label(c);
	for (auto* miss : {function, id, table, key}) if (miss) sljit_set_label(miss, generic);
	m_cache.setState(state);
	emitExit(m_blocks[m_current]->terminal);
}

void NativeLowering::lowerOperation(const NativeTableIterator& iterator, const NativeInstruction& row) {
	if (!iterator.ownsSkip()) return; // The semantic owner must fetch its skip.
	auto* c = m_compiler;
	const auto state = m_cache.state();
	const auto table = iterator.base + 1, control = iterator.base + 2;

	// On mismatch the ordinary iterator call at the following PC sees the
	// original result range and hidden control word.
	auto* generic = m_cache.guard(control, ValueTag::KeyIndex, SLJIT_R2);
	auto* nonTable = m_cache.guard(table, ValueTag::Table, SLJIT_R2);
	emitPayload(control, SLJIT_R1);
	emitPayload(table, SLJIT_R0);
	sljit_emit_ijump(c, SLJIT_FAST_CALL, SLJIT_IMM, reinterpret_cast<sljit_sw>(nativeBlockGate().tableIteratorScan));
	// The admitted VM stack is already recorded for rewind by the grant.
	emitRawStore(iterator.first, SLJIT_R2, SLJIT_R0);
	if (iterator.count > 1) emitRawStore(iterator.first + 1, SLJIT_R3, SLJIT_R1);
	if (iterator.count > 2)
		lowerOperation(NativeClearSlots{static_cast<u16>(iterator.first + 2), static_cast<u16>(iterator.count - 2)}, row);
	// ISNEXT already set the tag. Only an overlapping result or an
	// unpublished register-cache tag needs a store to the cursor's home.
	const auto [tag, offset] = m_cache.tagOperand(control);
	const bool writeTag = (iterator.first <= control && control < iterator.first + iterator.count)
		|| tag != SLJIT_MEM1(NativeBlockAbi::tags) || offset != control;
	m_cache.discardRange(control, control + 1);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(NativeBlockAbi::words), control * sizeof(u32),
		SLJIT_MEM1(SLJIT_SP), NativeTableIteratorScratch::cursor);
	if (writeTag)
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(NativeBlockAbi::tags), control, SLJIT_IMM, static_cast<u8>(ValueTag::KeyIndex));
	emitExit(*sideExit(m_ir[m_current].taken), 1, EdgePosition::BeforeAlternate);

	auto* fallthrough = sljit_emit_label(c);
	if (generic) sljit_set_label(generic, fallthrough);
	if (nonTable) sljit_set_label(nonTable, fallthrough);
	m_cache.setState(state);
	emitExit(m_blocks[m_current]->terminal);
}

void NativeLowering::admitTableValueWrite() {
	for (const auto address : {wordOffset, tagOffset})
		emitRamRecordWriteWatch(SLJIT_MEM1(SLJIT_SP), address, SLJIT_R2, SLJIT_R3);
}

void NativeLowering::emitTableValueWrite(int value) {
	auto* c = m_compiler;
	emitRawLoad(value, SLJIT_R2, SLJIT_R3);
	for (bool word : {true, false}) {
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), word ? wordOffset : tagOffset);
		sljit_emit_op1(c, word ? SLJIT_MOV32 : SLJIT_MOV_U8, NativeBlockAbi::ramOperand(c, SLJIT_R1, SLJIT_R1), 0,
			word ? SLJIT_R2 : SLJIT_R3, 0);
	}
}

// R1 is the zero-based slot. As in rec_idx_key, keep asize and the array
// vector as distinct operands. BMSX places the byte tags immediately after
// the words. Stores need RAM offsets for rewind; reads index the host planes.
sljit_s32 NativeLowering::emitArrayReference(const NativeTableAccess& access, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	const auto ref = access.arrayLayout;
	const bool reuse = ref && ref->input;
	sljit_s32 size = SLJIT_R3, words = SLJIT_R2;
	const auto end = access.rangeGuard ? emitArrayEndpoint(*access.rangeGuard, exit) : std::pair{SLJIT_R1, sljit_sw(0)};
	if (reuse) size = m_cache.readTableRef(ref->size, size);
	else sljit_emit_op1(c, SLJIT_MOV_U32, size, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Array));
	if (access.rangeGuard) {
		fault(sljit_emit_cmp(c, SLJIT_LESS_EQUAL, size, 0, end.first, end.second), exit, m_cache.state());
		// With a negative offset, a wrapped start may itself look in-bounds.
		// Its unsigned slot then exceeds the ascending endpoint.
		if (access.rangeGuard->ascending)
			fault(sljit_emit_cmp(c, SLJIT_GREATER, SLJIT_R1, 0, end.first, end.second), exit, m_cache.state());
	}
	if (!access.boundsProved && !(access.rangeGuard && access.rangeGuard->ascending))
		fault(BMSX_GUARD(sljit_emit_cmp(c, SLJIT_GREATER_EQUAL, SLJIT_R1, 0, size, 0),
			"cold when unsigned array index >= allocated slot count"), exit, m_cache.state());
	if (reuse) words = m_cache.readTableRef(ref->vector, words);
	else {
		sljit_emit_op1(c, SLJIT_MOV_U32, words, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::ArrayStorage));
		NativeBlockAbi::emitRamMask(c, words, words, RAM_RECORD_WORD_MASK);
		if (ref || access.mode != NativeTableMode::Write) NativeBlockAbi::emitRamAddress(c, words, words);
		if (ref) {
			m_cache.defineTableRef(ref->size, size, 0);
			m_cache.defineTableRef(ref->vector, words, 0);
		}
	}
	if (ref && access.mode == NativeTableMode::Write) {
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R2, 0, words, 0, NativeBlockAbi::ram, 0);
		words = SLJIT_R2;
	}
	emitVectorIndex(c, SLJIT_R3, words, size, 2);
	return words;
}

void NativeLowering::emitArrayRead(const NativeTableAccess& access, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	const auto words = emitArrayReference(access, exit);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R3, 0, SLJIT_MEM2(SLJIT_R3, SLJIT_R1), 0);
	if (access.resultTag) {
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_IMM, u8(*access.resultTag)), exit, m_cache.state());
	}
	if (!access.resultTag || access.resultTag == ValueTag::Nil) {
		auto* own = !access.resultTag ? sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0,
			SLJIT_IMM, u8(ValueTag::Nil)) : nullptr;
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32,
			SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Metatable), SLJIT_IMM, 0), exit, m_cache.state());
		if (own) sljit_set_label(own, sljit_emit_label(c));
	}
	if (access.resultTag && *access.resultTag <= ValueTag::True) {
		emitConstant(access.value, valueFromTag(*access.resultTag));
	} else if (access.resultTag) {
		const auto target = m_cache.write(access.value, *access.resultTag);
		if (*access.resultTag == ValueTag::Float)
			sljit_emit_fop1(c, SLJIT_MOV_F32, target.reg, 0, SLJIT_MEM2(words, SLJIT_R1), 2);
		else sljit_emit_op1(c, SLJIT_MOV32, target.reg, 0, SLJIT_MEM2(words, SLJIT_R1), 2);
	} else sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM2(words, SLJIT_R1), 2);
}

void NativeLowering::emitArrayStore(const NativeTableAccess& access, NativeBlockExitSite& exit) {
	const auto value = access.value;
	const auto& plan = access.store;
	auto* c = m_compiler;
	const auto words = emitArrayReference(access, exit);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(SLJIT_SP), tagOffset, SLJIT_R3, 0, SLJIT_R1, 0);
	emitVectorIndex(c, SLJIT_R3, words, SLJIT_R1, 2);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), wordOffset, SLJIT_R3, 0);
	// Only an absent own element can dispatch __newindex. For an empty
	// element, consult the shared metatable's current proof before leaving.
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Metatable));
	auto* noMetatable = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_SP), tagOffset);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R3, 0, NativeBlockAbi::ramOperand(c, SLJIT_R3, SLJIT_R3), 0);
	auto* own = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_IMM, static_cast<u8>(ValueTag::Nil));
	NativeBlockAbi::emitRamMask(c, SLJIT_R2, SLJIT_R2, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), TABLE_NEW_INDEX_ABSENT_BYTE);
	fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 1), exit, m_cache.state());
	auto* direct = sljit_emit_label(c);
	sljit_set_label(noMetatable, direct);
	sljit_set_label(own, direct);

	// Table storage and its descriptor are independent allocations. The
	// value write cannot change which post-store length effect applies.
	if (!plan.historyValueAdmitted) admitTableValueWrite();

	// R3 becomes the expected old hint, R1 the replacement. A valid slot
	// selected by SETI or a positive Integer key cannot produce UINT32_MAX.
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_R1, 0);
	switch (plan.arrayLength) {
	case NativeArrayLengthEffect::ByValue: {
		emitTag(value, SLJIT_R2);
		auto* present = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_IMM, static_cast<u8>(ValueTag::Nil));
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, 1);
		auto* retreat = sljit_emit_jump(c, SLJIT_JUMP);
		sljit_set_label(present, sljit_emit_label(c));
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
		sljit_set_label(retreat, sljit_emit_label(c));
		break;
	}
	case NativeArrayLengthEffect::AdvanceAtBoundary:
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
		break;
	case NativeArrayLengthEffect::RetreatAtBoundary:
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, 1);
		break;
	}
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), arrayLength, SLJIT_IMM, -1);
	auto* unchanged = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0,
		SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Length));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), arrayLength, SLJIT_R1, 0);
	if (m_bindings.historyWriteWatches) {
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), receiver,
			SLJIT_IMM, static_cast<u32>(TableHeader::Length));
		emitRamRecordWriteWatch(SLJIT_R1, 0, SLJIT_R2, SLJIT_R3);
	}
	sljit_set_label(unchanged, sljit_emit_label(c));

	emitStoreBarrier(value, plan.barrier, StoreBarrierRecord::Table);
	emitTableValueWrite(value);
	auto* keep = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_SP), arrayLength, SLJIT_IMM, -1);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Length),
		SLJIT_MEM1(SLJIT_SP), arrayLength);
	sljit_set_label(keep, sljit_emit_label(c));
}

sljit_jump* NativeLowering::emitStringValueTag(sljit_s32 tag, std::optional<ValueTag> resultTag, NativeHashNode node) {
	auto* c = m_compiler;
	sljit_emit_op1(c, SLJIT_MOV_U8, tag, 0, SLJIT_MEM1(node.base), node.offset + u32(HashNodeField::ValueTag));
	return sljit_emit_cmp(c, (resultTag ? SLJIT_NOT_EQUAL : SLJIT_EQUAL) | SLJIT_32,
		tag, 0, SLJIT_IMM, static_cast<u8>(resultTag.value_or(ValueTag::Nil)));
}

void NativeLowering::retainFieldValue(NativeRetainedValue value, sljit_s32 word, sljit_s32 tag) {
	const int next = m_uses.nextRetainedRead(m_instruction, value.home);
	const auto to = m_cache.writeRaw(value.home, value.needsTag ? NativeOperandDemand::Value : NativeOperandDemand::Payload,
		NativeRegisterCache::Bank::Retained, next == std::numeric_limits<int>::max() ? next : next + 1);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, to.word, to.wordOffset, word, 0);
	if (value.needsTag) sljit_emit_op1(m_compiler, SLJIT_MOV_U8, to.tag, to.tagOffset, tag, 0);
}

void NativeLowering::emitReusedField(u8 home, const NativeTableAccess& access, NativeBlockExitSite* exit) {
	auto* c = m_compiler;
	const auto base = m_cache.readTableRef(home);
	if (!nativeImageConstant(m_constants, access.key)) {
		emitPoolWord(access.key, SLJIT_R2);
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_MEM1(base), u32(HashNodeField::KeyWord)), *exit, m_cache.state());
	}
	emitLocatedField(access, exit, base, u32(HashNodeField::ValueWord), u32(HashNodeField::ValueTag));
}

// A read consumes a proven location (RAM node or immutable native lanes).
// Writes use the admitted node directly; the actual receiver owns the barrier.
void NativeLowering::emitLocatedField(const NativeTableAccess& access, NativeBlockExitSite* exit,
	sljit_s32 base, sljit_sw data, sljit_sw type) {
	auto* c = m_compiler;
	if (access.mode == NativeTableMode::Write) {
		if (access.store.nilValue == NativeNilValue::Nil) {
			fault(sljit_emit_jump(c, SLJIT_JUMP), *exit, m_cache.state());
			return;
		}
		if (access.store.barrier != NativeGcBarrier::None) {
			emitPayload(access.receiver, SLJIT_R0);
			NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
			NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
		}
		emitStringStore(access.value, access.store, exit, access.retainValue, NativeHashNode{base, 0});
		return;
	}
	const auto tag = access.resultTag;
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R0, 0, SLJIT_MEM1(base), type);
	if (tag) fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, u8(*tag)), *exit, m_cache.state());
	if (base == SLJIT_SP && !access.retainValue) {
		m_cache.defineValue(access.value, {NativeRecoverySource::Frame, static_cast<u32>(data)}, tag
			? NativeRecoverySource{NativeRecoverySource::Immediate, u8(*tag)}
			: NativeRecoverySource{NativeRecoverySource::Frame, static_cast<u32>(type)});
		return;
	}
	const bool primitive = tag && *tag <= ValueTag::True;
	if (!primitive && (tag != ValueTag::Float || access.retainValue))
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(base), data);
	if (access.retainValue) {
		retainFieldValue(*access.retainValue, primitive ? SLJIT_R0 : SLJIT_R2, SLJIT_R0);
		if (access.definesRetainedResult()) {
			m_cache.useRetained(access.value, access.retainValue->home, tag);
			return;
		}
	}
	if (tag == ValueTag::Float) {
		const auto target = m_cache.write(access.value, *tag);
		sljit_emit_fop1(c, SLJIT_MOV_F32, target.reg, 0, SLJIT_MEM1(base), data);
	} else emitTableReadResult(access.value, tag, SLJIT_R0);
}

void NativeLowering::emitStringSlot(bool load, int value, NativeBlockExitSite& exit,
	std::optional<u16> keyIndex, std::optional<ValueTag> resultTag, NativeStorePlan plan,
	std::optional<u8> temporary, std::optional<NativeRetainedValue> retainValue, std::optional<NativeHashNode> recorded) {
	auto* c = m_compiler;
	const auto missState = m_cache.state();
	if (!load && plan.nilValue == NativeNilValue::Nil) {
		fault(sljit_emit_jump(c, SLJIT_JUMP), exit, missState);
		return;
	}
	std::optional<StringId> fixedKey;
	if (keyIndex) {
		if (const auto constant = nativeImageConstant(m_constants, *keyIndex)) fixedKey = asStringId(*constant);
		else emitPoolWord(*keyIndex, SLJIT_R2);
	}
	if (!fixedKey) sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), keyWord, keyIndex ? SLJIT_R2 : SLJIT_R3, 0);
	const auto node = recorded.value_or(NativeHashNode{});
	const auto misses = recorded ? checkStringNodeKey(c, fixedKey, node) : emitStringProbe(c, SLJIT_R0, fixedKey);
	fault(BMSX_GUARD(misses[0], recorded ? "cold when recorded node's string ID differs" : "cold when receiver has no hash vector"), exit, missState);
	fault(BMSX_GUARD(misses[1], recorded ? "cold when recorded node key is not a string" : "cold when string probe exhausts the chain"), exit, missState);
	// The admitted node replaces the header. Fixed-field reads can reuse
	// R0 for their tag, leaving R3 available to a live guest value.
	fault(BMSX_GUARD(emitStringValueTag(load ? (keyIndex ? SLJIT_R0 : SLJIT_R3) : SLJIT_R2, resultTag, node),
		resultTag ? "cold when hash value tag differs from recorded tag" : "cold when hash value is nil"), exit, missState);
	if (temporary) m_cache.defineTableRef(*temporary, node.base, node.offset);
	if (load) {
		const bool primitive = resultTag && *resultTag <= ValueTag::True;
		if (!primitive && (resultTag != ValueTag::Float || retainValue))
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(node.base), node.offset + u32(HashNodeField::ValueWord));
		if (retainValue) retainFieldValue(*retainValue, primitive ? SLJIT_R0 : SLJIT_R2, SLJIT_R0);
		return;
	}
	emitStringStore(value, plan, &exit, retainValue, node);
}

void NativeLowering::emitStringStore(int value, NativeStorePlan plan, NativeBlockExitSite* exit, std::optional<NativeRetainedValue> retainValue, NativeHashNode node) {
	auto* c = m_compiler;
	const auto& missState = m_cache.state();
	if (plan.nilValue == NativeNilValue::Dynamic) {
		emitTag(value, SLJIT_R2);
		fault(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_IMM, static_cast<u8>(ValueTag::Nil)), *exit, missState);
	}
	// The cold barrier ABI preserves R0 (owner) and R1 (address base).
	if (plan.barrier != NativeGcBarrier::None && node.base != SLJIT_R1) {
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, node.base, 0);
		node.base = SLJIT_R1;
	}
	emitStoreBarrier(value, plan.barrier, StoreBarrierRecord::TableField);
	if (m_bindings.historyWriteWatches && !plan.historyValueAdmitted) {
		// Allocations are eight-byte aligned. The word and tag can straddle
		// a history page even though hash nodes have a 16-byte stride.
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R2, 0, node.base, 0, NativeBlockAbi::ram, 0);
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, node.offset + u32(HashNodeField::ValueWord));
		emitRamRecordWriteWatch(SLJIT_R2, 0, SLJIT_R3, SLJIT_R0);
		sljit_emit_op2(c, SLJIT_AND32, SLJIT_R3, 0, SLJIT_R2, 0, SLJIT_IMM, MAPPED_PAGE_BYTE_MASK);
		auto* onePage = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0,
			SLJIT_IMM, MAPPED_PAGE_BYTE_SIZE - sizeof(u32));
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM,
			static_cast<u32>(HashNodeField::ValueTag) - static_cast<u32>(HashNodeField::ValueWord));
		emitRamRecordWriteWatch(SLJIT_R2, 0, SLJIT_R3, SLJIT_R0);
		sljit_set_label(onePage, sljit_emit_label(c));
	}
	// A proved scalar tag is an immediate, not a permanently reserved GPR.
	// Keep a dynamic retained tag stable until both its consumers are emitted.
	const bool saveTag = value < 0 || (retainValue && retainValue->needsTag);
	if (saveTag) emitTag(value, SLJIT_R3);
	const auto [tag, tagArg] = saveTag ? std::pair<sljit_s32, sljit_sw>{SLJIT_R3, 0} : m_cache.tagOperand(value);
	const auto source = retainValue && value >= 0
		? m_cache.coalesceStore(value, retainValue->home, retainValue->needsTag, SLJIT_R2) : std::nullopt;
	if (!source) emitPayload(value, SLJIT_R2);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(node.base), node.offset + u32(HashNodeField::ValueWord), source.value_or(SLJIT_R2), 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(node.base), node.offset + u32(HashNodeField::ValueTag), tag, tagArg);
	if (retainValue && !source) retainFieldValue(*retainValue, SLJIT_R2, SLJIT_R3);
}

void NativeLowering::lowerOperation(const NativeTableAccess& access, const NativeInstruction& instruction) {
	if (access.loopField) {
		emitLoopField(access, instruction);
		return;
	}
	auto* c = m_compiler;
	const bool load = access.mode != NativeTableMode::Write;
	const auto ref = m_ir[m_current].nodeOperand(access, m_instruction - 1);
	const int base = access.receiver;
	const int key = access.key;
	const int value = access.value;
	if (ref && ref->input) {
#if defined(BMSX_NATIVE_DECISION_MAP)
		m_workspace.notes.push_back({"reused-field-node", nullptr, instruction.pc, NativeBlockExit::Continue});
#endif
		emitReusedField(ref->home, access, sideExit(instruction.slow));
		return;
	}
	auto& exit = *sideExit(instruction.slow);
	const bool recorded = access.hash.count != 0;
	const bool arrayInput = access.arrayLayout && access.arrayLayout->input;
	const bool guardReceiver = !arrayInput && !access.hashInput && access.receiverCheck == NativeTagCheck::Dynamic;
#if defined(BMSX_NATIVE_DECISION_MAP)
	if (!guardReceiver && access.receiverCheck != NativeTagCheck::Rejected)
		m_workspace.notes.push_back({arrayInput ? "array-layout-input" : access.hashInput ? "hash-layout-input" : "proved-receiver-tag",
			nullptr, instruction.pc, NativeBlockExit::Continue});
#endif
	const bool method = access.mode == NativeTableMode::ReadMethod;
	const bool stageSelf = method && exit.exit == NativeBlockExit::ScalarBoundary;
	// Acquire the optional vector register before the first guard. A single
	// HREFK snapshot then has a single parent register map on every miss.
	const auto [storage, resident] = recorded ? m_cache.hashBase(access.hashRef, access.nextHashUse) : std::pair{SLJIT_R1, false};
	if (method && !stageSelf) {
		emitRawLoad(base, SLJIT_R0, SLJIT_R1);
		emitRawStore(value + 1, SLJIT_R0, SLJIT_R1);
		if (guardReceiver)
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0,
				SLJIT_IMM, static_cast<u8>(access.receiverTag)), exit, m_cache.state());
	} else if (guardReceiver) fault(guardTag(base, access.receiverTag, SLJIT_R1), exit, m_cache.state());
	if (access.receiverCheck == NativeTagCheck::Rejected) {
		emitLeave(exit, Charge::Pending);
		return;
	}
	const bool needsHeader = arrayInput ? !load || !access.resultTag || access.resultTag == ValueTag::Nil
		: !access.hashInput || !resident || (!load && access.store.barrier != NativeGcBarrier::None);
	if (needsHeader && access.receiverTag == ValueTag::Table) {
		if (!method || stageSelf) emitPayload(base, SLJIT_R0);
		NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
		if (!load && access.keyKind != NativeTableKey::Field)
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), receiver, SLJIT_R0, 0);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	}
	std::optional<NativeHashNode> node;
	if (access.prototype) {
		const auto symbol = asStringId(*nativeImageConstant(m_constants, key));
		emitPrototypeReceiver(access.prototype, symbol, exit);
		const auto& leaf = m_prototypes[access.prototype - 1];
		if (leaf.tag == ValueTag::Nil) {
			if (stageSelf) m_cache.copyValue(value + 1, base, access.receiverTag);
			if (access.retainValue) {
				sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, u8(ValueTag::Nil));
				retainFieldValue(*access.retainValue, SLJIT_R0, SLJIT_R0);
			}
			emitConstant(value, valueNil());
			return;
		}
		const auto hash = leaf.hit;
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Hash),
			SLJIT_IMM, hash.count), exit, m_cache.state());
		emitHashVector(c, SLJIT_R0, SLJIT_R1);
		node = NativeHashNode{SLJIT_R1, static_cast<sljit_sw>(hash.slot << HASH_NODE_SHIFT)};
	} else if (recorded) {
		if (!access.hashInput)
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Hash),
				SLJIT_IMM, access.hash.count), exit, m_cache.state());
		if (!resident || !access.hashInput) emitHashVector(c, SLJIT_R0, storage);
		node = NativeHashNode{storage, static_cast<sljit_sw>(access.hash.slot << HASH_NODE_SHIFT)};
	}
	switch (access.keyKind) {
	case NativeTableKey::Value: {
		if (access.indexType == NativeTableIndexType::String) {
			emitPayload(key, SLJIT_R3);
			emitStringSlot(load, value, exit, std::nullopt, std::nullopt, access.store);
			break;
		}
		if (access.identityTag) {
			if (access.indexType == NativeTableIndexType::GuardIdentity)
				fault(guardTag(key, *access.identityTag, SLJIT_R2), exit, m_cache.state());
			emitPayload(key, SLJIT_R3);
			emitIdentityAccess(access, exit);
			break;
		}
		const bool dynamic = access.indexType == NativeTableIndexType::Dynamic;
		sljit_jump *string = nullptr, *identity = nullptr, *closure = nullptr, *thread = nullptr;
		if (dynamic) {
			emitRawLoad(key, SLJIT_R3, SLJIT_R2);
			string = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0,
				SLJIT_IMM, static_cast<u8>(ValueTag::String));
			identity = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, u8(ValueTag::Table));
			closure = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, u8(ValueTag::Closure));
			thread = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, u8(ValueTag::Thread));
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0,
				SLJIT_IMM, static_cast<u8>(ValueTag::Integer)), exit, m_cache.state());
		} else {
			if (access.indexType == NativeTableIndexType::GuardInteger)
				fault(guardTag(key, ValueTag::Integer, SLJIT_R2), exit, m_cache.state());
			emitPayload(key, SLJIT_R3);
		}
		// This becomes a native-width address index, not another VM word.
		if constexpr (sizeof(sljit_sw) > sizeof(u32))
			sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R3, 0, SLJIT_R3, 0);
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R1, 0, SLJIT_R3, 0, SLJIT_IMM, 1);
		if (load) emitArrayRead(access, exit);
		else emitArrayStore(access, exit);
		if (dynamic) {
			auto* joined = sljit_emit_jump(c, SLJIT_JUMP);
			sljit_set_label(string, sljit_emit_label(c));
			emitStringSlot(load, value, exit, std::nullopt, std::nullopt, access.store);
			auto* stringDone = sljit_emit_jump(c, SLJIT_JUMP);
			auto* object = sljit_emit_label(c);
			for (auto* j : {identity, closure, thread}) sljit_set_label(j, object);
			emitIdentityAccess(access, exit);
			auto* end = sljit_emit_label(c);
			sljit_set_label(joined, end); sljit_set_label(stringDone, end);
		}
		break;
	}
	case NativeTableKey::Integer:
		sljit_emit_op1(c, SLJIT_MOV, SLJIT_R1, 0, SLJIT_IMM, key - 1);
		if (load) emitArrayRead(access, exit);
		else emitArrayStore(access, exit);
		break;
	case NativeTableKey::Field:
		emitStringSlot(load, value, exit, static_cast<u16>(key), access.resultTag, access.store, ref ? std::optional{ref->home} : std::nullopt, access.retainValue, node);
		if (load) {
			if (stageSelf) m_cache.copyValue(value + 1, base, access.receiverTag);
			if (access.definesRetainedResult())
				m_cache.useRetained(value, access.retainValue->home, access.resultTag);
			else emitTableReadResult(value, access.resultTag, SLJIT_R0, node.value_or(NativeHashNode{}));
			return;
		}
		break;
	}
	if (load && !access.resultTag)
		emitTableReadResult(value, std::nullopt);
}

void NativeLowering::emitTableReadResult(int slot, std::optional<ValueTag> resultTag, sljit_s32 tag, NativeHashNode node) {
	if (!resultTag) {
		emitRawStore(slot, SLJIT_R2, tag, m_uses.nextOperandDemand(m_instruction, slot));
		return;
	}
	if (*resultTag <= ValueTag::True) {
		emitConstant(slot, valueFromTag(*resultTag));
		return;
	}
	const auto target = m_cache.write(slot, *resultTag);
	if (target.tag == ValueTag::Float)
		sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, target.reg, 0,
			SLJIT_MEM1(node.base), node.offset + u32(HashNodeField::ValueWord));
	else
		sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, SLJIT_R2, 0);
}
} // namespace bmsx
