#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/table_access.h"
#include "machine/cpu/table.h"
#include "machine/memory/mapped_page.h"
#include "spec/blua32/opcode.h"

#include <algorithm>

namespace bmsx {

namespace {
constexpr auto receiver = NativeTableScratch::receiver;
constexpr auto keyWord = NativeTableScratch::keyWord;
constexpr auto arrayLength = NativeTableScratch::arrayLength;
constexpr auto wordOffset = NativeTableScratch::wordOffset;
constexpr auto tagOffset = NativeTableScratch::tagOffset;
} // namespace

void NativeLowering::lowerOperation(const NativeTableIterator& iterator, const NativeInstruction& row) {
	if (!iterator.ownsSkip()) return; // The semantic owner must fetch its skip.
	auto* c = m_compiler;
	const auto state = m_cache.state();
	const auto table = iterator.base + 1, control = iterator.base + 2;

	// On mismatch the ordinary iterator call at the following PC sees the
	// original result range and hidden control word.
	std::array<sljit_jump*, 4> miss;
	miss[0] = m_cache.guard(iterator.base, ValueTag::BuiltinFunction, SLJIT_R2);
	emitPayload(iterator.base, SLJIT_R0);
	miss[1] = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R0, 0,
		SLJIT_IMM, valuePayload(valueBuiltinFunction(BuiltinFunctionId::Next)));
	miss[2] = m_cache.guard(table, ValueTag::Table, SLJIT_R2);
	miss[3] = m_cache.guard(control, ValueTag::Nil, SLJIT_R2);
	emitPayload(table, SLJIT_R0);
	emitPayload(control, SLJIT_R1);
	sljit_emit_ijump(c, SLJIT_FAST_CALL, SLJIT_IMM, reinterpret_cast<sljit_sw>(nativeBlockGate().tableIteratorScan));
	// The admitted VM stack is already recorded for rewind by the grant.
	emitRawStore(iterator.first, SLJIT_R2, SLJIT_R0);
	if (iterator.count > 1) emitRawStore(iterator.first + 1, SLJIT_R3, SLJIT_R1);
	if (iterator.count > 2)
		lowerOperation(NativeClearSlots{static_cast<u16>(iterator.first + 2), static_cast<u16>(iterator.count - 2)}, row);
	// Store the hidden cursor last: result operands can name its slot.
	m_cache.discardRange(control, control + 1);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(NativeBlockAbi::words), control * sizeof(u32),
		SLJIT_MEM1(SLJIT_SP), NativeTableIteratorScratch::cursor);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(NativeBlockAbi::tags), control, SLJIT_IMM, static_cast<u8>(ValueTag::Nil));
	emitExit(*sideExit(m_ir[m_current].taken), 1, EdgePosition::BeforeAlternate);

	auto* fallthrough = sljit_emit_label(c);
	for (auto* guard : miss) if (guard) sljit_set_label(guard, fallthrough);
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

void NativeLowering::emitArrayRead(NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	auto* outside = sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
		SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Array));
	fault(outside, exit, m_cache.state());
	emitArraySlotOffset(c, SLJIT_R2, true);
	emitArraySlotOffset(c, SLJIT_R3, false);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, NativeBlockAbi::ramOperand(c, SLJIT_R2, SLJIT_R2), 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R3, 0, NativeBlockAbi::ramOperand(c, SLJIT_R3, SLJIT_R3), 0);
	auto* own = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0,
		SLJIT_IMM, static_cast<u8>(ValueTag::Nil));
	fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32,
		SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Metatable), SLJIT_IMM, 0), exit, m_cache.state());
	sljit_set_label(own, sljit_emit_label(c));
}

void NativeLowering::emitArrayStore(int value, NativeStorePlan plan, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	auto* outside = sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
		SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Array));
	fault(outside, exit, m_cache.state());

	for (bool word : {true, false}) {
		emitArraySlotOffset(c, SLJIT_R3, word);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), word ? wordOffset : tagOffset, SLJIT_R3, 0);
	}
	// Only an absent own element can dispatch __newindex. For an empty
	// element, consult the shared metatable's current proof before leaving.
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Metatable));
	auto* noMetatable = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0);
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

// The live prediction remains a slot number. The admitted node address is a
// private native temporary, never shared with decoded feedback or a snapshot.
void NativeLowering::emitPredictedNode(NativeBlockExitSite& exit, bool load) {
	auto* c = m_compiler;
	auto& slot = load ? exit.tableRead : exit.tableStore;
	const sljit_sw prediction = reinterpret_cast<sljit_sw>(m_decodedPage ? slot.decoded : &slot.standalone);
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM0(), prediction);
	fault(sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
		SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Hash)), exit, m_cache.state());
	emitHashNodeAddress(c, SLJIT_R0, SLJIT_R2);
}

sljit_jump* NativeLowering::emitStringValueTag(sljit_s32 tag, std::optional<ValueTag> resultTag, NativeHashNode node) {
	auto* c = m_compiler;
	sljit_emit_op1(c, SLJIT_MOV_U8, tag, 0, SLJIT_MEM1(node.base), node.offset + u32(HashNodeField::ValueTag));
	return sljit_emit_cmp(c, (resultTag ? SLJIT_NOT_EQUAL : SLJIT_EQUAL) | SLJIT_32,
		tag, 0, SLJIT_IMM, static_cast<u8>(resultTag.value_or(ValueTag::Nil)));
}

void NativeLowering::retainFieldValue(NativeRetainedValue value, sljit_s32 word, sljit_s32 tag) {
	const auto to = m_cache.writeRaw(value.home, value.needsTag ? NativeOperandDemand::Value : NativeOperandDemand::Payload,
		NativeRegisterCache::Bank::Retained, 1 + m_uses.nextRetainedRead(m_instruction, value.home));
	sljit_emit_op1(m_compiler, SLJIT_MOV32, to.word, to.wordOffset, word, 0);
	if (value.needsTag) sljit_emit_op1(m_compiler, SLJIT_MOV_U8, to.tag, to.tagOffset, tag, 0);
}

void NativeLowering::emitReusedField(u8 home, const NativeTableAccess& access, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP),
		NativeBlockAbi::fieldAddressOffset + home * NativeBlockAbi::fieldAddressBytes);
	if (!nativeImageConstant(m_constants, access.key)) {
		emitPoolWord(access.key, SLJIT_R2);
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::KeyWord)), exit, m_cache.state());
	}
	emitLocatedField(access, exit, SLJIT_R1, u32(HashNodeField::ValueWord), u32(HashNodeField::ValueTag));
}

// A read consumes a proven location (RAM node or immutable native lanes).
// A write always has the live node in R1; the actual receiver owns the barrier.
void NativeLowering::emitLocatedField(const NativeTableAccess& access, NativeBlockExitSite& exit,
	sljit_s32 base, sljit_sw data, sljit_sw type) {
	auto* c = m_compiler;
	if (access.mode == NativeTableMode::Write) {
		if (access.store.nilValue == NativeNilValue::Nil) {
			fault(sljit_emit_jump(c, SLJIT_JUMP), exit, m_cache.state());
			return;
		}
		if (access.store.barrier != NativeGcBarrier::None) {
			emitPayload(access.receiver, SLJIT_R0);
			NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
			NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
		}
		emitStringStore(access.value, access.store, exit, access.retainValue);
		return;
	}
	const auto tag = access.resultTag;
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R0, 0, SLJIT_MEM1(base), type);
	if (tag) fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, u8(*tag)), exit, m_cache.state());
	if (base == SLJIT_SP && !access.retainValue) {
		m_cache.defineValue(access.value, {NativeRecoverySource::Frame, static_cast<u32>(data)}, tag
			? NativeRecoverySource{NativeRecoverySource::Immediate, u8(*tag)}
			: NativeRecoverySource{NativeRecoverySource::Frame, static_cast<u32>(type)});
		return;
	}
	if (tag != ValueTag::Float || access.retainValue)
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(base), data);
	if (access.retainValue) {
		retainFieldValue(*access.retainValue, SLJIT_R2, SLJIT_R0);
		if (tag || access.retainValue->needsTag) {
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
	if (!recorded) emitPredictedNode(exit, load);
	const auto node = recorded.value_or(NativeHashNode{});
	for (auto* check : checkStringNodeKey(c, fixedKey, node)) fault(check, exit, missState);
	if (temporary) {
		const auto home = NativeBlockAbi::fieldAddressOffset + *temporary * NativeBlockAbi::fieldAddressBytes;
		if (node.offset) sljit_emit_op2(c, SLJIT_ADD, SLJIT_MEM1(SLJIT_SP), home, node.base, 0, SLJIT_IMM, node.offset);
		else sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), home, node.base, 0);
	}
	// The admitted node replaces the header. Fixed-field reads can reuse
	// R0 for their tag, leaving R3 available to a live guest value.
	fault(emitStringValueTag(load ? (keyIndex ? SLJIT_R0 : SLJIT_R3) : SLJIT_R2, resultTag, node), exit, missState);
	if (load) {
		if (resultTag != ValueTag::Float || retainValue)
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(node.base), node.offset + u32(HashNodeField::ValueWord));
		if (retainValue) retainFieldValue(*retainValue, SLJIT_R2, SLJIT_R0);
		return;
	}
	emitStringStore(value, plan, exit, retainValue, node);
}

void NativeLowering::emitStringStore(int value, NativeStorePlan plan, NativeBlockExitSite& exit, std::optional<NativeRetainedValue> retainValue, NativeHashNode node) {
	auto* c = m_compiler;
	const auto& missState = m_cache.state();
	if (plan.nilValue == NativeNilValue::Dynamic) {
		emitTag(value, SLJIT_R2);
		fault(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_IMM, static_cast<u8>(ValueTag::Nil)), exit, missState);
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
	emitTag(value, SLJIT_R3);
	const auto source = retainValue && value >= 0
		? m_cache.coalesceStore(value, retainValue->home, retainValue->needsTag, SLJIT_R2) : std::nullopt;
	if (!source) emitPayload(value, SLJIT_R2);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(node.base), node.offset + u32(HashNodeField::ValueWord), source.value_or(SLJIT_R2), 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(node.base), node.offset + u32(HashNodeField::ValueTag), SLJIT_R3, 0);
	if (retainValue && !source) retainFieldValue(*retainValue, SLJIT_R2, SLJIT_R3);
}

void NativeLowering::lowerOperation(const NativeTableAccess& access, const NativeInstruction& instruction) {
	if (access.loopField) {
		emitLoopField(access, instruction);
		return;
	}
	auto* c = m_compiler;
	auto& exit = *sideExit(instruction.slow);
	const bool load = access.mode != NativeTableMode::Write;
	const auto* address = access.ownFieldAddress
		? &m_ir[m_current].ownFieldAddresses[*access.ownFieldAddress] : nullptr;
	const int base = access.receiver;
	const int key = access.key;
	const int value = access.value;
	const auto spill = access.fieldNode ? std::optional{access.fieldNode->home}
		: address && address->lastUseRow ? std::optional{address->home} : std::nullopt;
	if ((access.fieldNode && access.fieldNode->input) || (address && address->definingRow + 1u != m_instruction)) {
		emitReusedField(*spill, access, exit);
		return;
	}
	const bool recorded = access.hash.count != 0;
	const bool guardReceiver = !access.hashInput && access.receiverCheck == NativeTagCheck::Dynamic;
	const bool method = access.mode == NativeTableMode::ReadMethod;
	if (method) {
		emitRawLoad(base, SLJIT_R0, SLJIT_R1);
		emitRawStore(value + 1, SLJIT_R0, SLJIT_R1);
		if (guardReceiver)
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0,
				SLJIT_IMM, static_cast<u8>(ValueTag::Table)), exit, m_cache.state());
	} else if (guardReceiver) fault(guardTag(base, ValueTag::Table, SLJIT_R1), exit, m_cache.state());
	if (access.receiverCheck == NativeTagCheck::Rejected) {
		emitLeave(exit, Charge::Pending);
		return;
	}
	const auto [storage, resident] = recorded ? m_cache.hashBase(access.hashRef, access.nextHashUse) : std::pair{SLJIT_R1, false};
	if (!access.hashInput || !resident || (!load && access.store.barrier != NativeGcBarrier::None)) {
		if (!method) emitPayload(base, SLJIT_R0);
		NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
		if (!load && access.keyKind != NativeTableKey::Field)
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), receiver, SLJIT_R0, 0);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	}
	std::optional<NativeHashNode> node;
	if (recorded) {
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
		if (access.indexType == NativeTableIndexType::Table) {
			emitLeave(exit, Charge::Pending);
			return;
		}
		const bool dynamic = access.indexType == NativeTableIndexType::Dynamic;
		sljit_jump* string = nullptr;
		if (dynamic) {
			emitRawLoad(key, SLJIT_R3, SLJIT_R2);
			string = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0,
				SLJIT_IMM, static_cast<u8>(ValueTag::String));
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0,
				SLJIT_IMM, static_cast<u8>(ValueTag::Integer)), exit, m_cache.state());
		} else emitPayload(key, SLJIT_R3);
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R3, 0, SLJIT_IMM, 1);
		if (load) emitArrayRead(exit);
		else emitArrayStore(value, access.store, exit);
		if (dynamic) {
			auto* joined = sljit_emit_jump(c, SLJIT_JUMP);
			sljit_set_label(string, sljit_emit_label(c));
			emitStringSlot(load, value, exit, std::nullopt, std::nullopt, access.store);
			sljit_set_label(joined, sljit_emit_label(c));
		}
		break;
	}
	case NativeTableKey::Integer:
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, key - 1);
		if (load) emitArrayRead(exit);
		else emitArrayStore(value, access.store, exit);
		break;
	case NativeTableKey::Field:
		emitStringSlot(load, value, exit, static_cast<u16>(key), access.resultTag, access.store, spill, access.retainValue, node);
		if (load) {
			if (access.retainValue && (access.resultTag || access.retainValue->needsTag))
				m_cache.useRetained(value, access.retainValue->home, access.resultTag);
			else emitTableReadResult(value, access.resultTag, SLJIT_R0, node.value_or(NativeHashNode{}));
			return;
		}
		break;
	}
	if (load)
		emitTableReadResult(value, std::nullopt);
}

void NativeLowering::emitTableReadResult(int slot, std::optional<ValueTag> resultTag, sljit_s32 tag, NativeHashNode node) {
	if (!resultTag) {
		emitRawStore(slot, SLJIT_R2, tag, m_uses.nextOperandDemand(m_instruction, slot));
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
