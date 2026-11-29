#include "machine/cpu/jit/sljit/lowering.h"

#include <bit>
#include <limits>

#include "machine/cpu/cpu.h"
#include "machine/cpu/call_state.h"
#include "machine/cpu/upvalue.h"
#include "machine/cpu/thread.h"

namespace bmsx {
namespace {
// Deferred frames own their entry fields until publication. A physical
// window field is masked on read; its pending counterpart is already decoded.
void emitActivationWord(sljit_compiler* c, sljit_s32 frame, sljit_s32 dest, FrameField field, sljit_sw pendingOffset) {
	auto* physical = sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_MEM1(frame), offsetof(CallFrame, pendingNativeCall), SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, dest, 0, SLJIT_MEM1(frame), pendingOffset);
	auto* done = sljit_emit_jump(c, SLJIT_JUMP);
	sljit_set_label(physical, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_P, dest, 0, SLJIT_MEM1(frame), offsetof(CallFrame, nativeControl));
	constexpr auto word = std::endian::native == std::endian::big ? SLJIT_REV32 : SLJIT_MOV32;
	sljit_emit_op1(c, word, dest, 0, SLJIT_MEM1(dest), static_cast<int>(field));
	if (field == FrameField::VarargBase)
		sljit_emit_op2(c, SLJIT_AND32, dest, 0, dest, 0, SLJIT_IMM, FRAME_WINDOW_MASK);
	sljit_set_label(done, sljit_emit_label(c));
}
}

void NativeLowering::lowerOperation(const NativeArgumentCount& count, const NativeInstruction&) {
	const auto dest = m_cache.write(count.result, ValueTag::Integer).reg;
	sljit_emit_op1(m_compiler, SLJIT_MOV_P, dest, 0, SLJIT_MEM1(NativeBlockAbi::state), offsetof(NativeBlockRunState, frame));
	emitActivationWord(m_compiler, dest, dest, FrameField::ArgumentCount, offsetof(CallFrame, pendingNativeArgumentCount));
}

void NativeLowering::lowerOperation(const NativeGlobalAccess& access, const NativeInstruction& instruction) {
	auto* watched = sideExit(instruction.slow);
	auto* c = m_compiler;
	const auto bank = access.bank == NativeGlobalBank::System ? offsetof(NativeBlockRunState, systemGlobalValues)
		: offsetof(NativeBlockRunState, globalValues);
	const sljit_sw words = ValueSpan::wordsOffset(), tags = ValueSpan::tagsOffset();
	const sljit_sw wordOffset = access.index * sizeof(u32), tagOffset = access.index;
	if (access.access == NativeAccess::Write) {
		// Neither lane can be written until both have passed admission:
		// either one can invalidate the executing region.
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(NativeBlockAbi::state), bank);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), words);
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R0, 0, SLJIT_R2, 0,
			SLJIT_MEM1(NativeBlockAbi::state), offsetof(NativeBlockRunState, ram));
		// A register operand carries no displacement: form the slot's RAM offset.
		sljit_emit_op2(c, SLJIT_ADD, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, wordOffset);
		emitRamWordWriteWatch(*watched, SLJIT_R0, 0, SLJIT_R1, SLJIT_R0);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R3), tags);
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R0, 0, SLJIT_R3, 0,
			SLJIT_MEM1(NativeBlockAbi::state), offsetof(NativeBlockRunState, ram));
		sljit_emit_op2(c, SLJIT_ADD, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, tagOffset);
		emitRamWordWriteWatch(*watched, SLJIT_R0, 0, SLJIT_R1, SLJIT_R0);
		emitTag(access.slot, SLJIT_R1);
		emitReferenceStoreGate(access.referenceStore, SLJIT_R1, SLJIT_R0, *watched);
		emitPayload(access.slot, SLJIT_R0);
		if constexpr (std::endian::native == std::endian::big)
			sljit_emit_op1(c, SLJIT_REV32, SLJIT_R0, 0, SLJIT_R0, 0);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_R2), wordOffset, SLJIT_R0, 0);
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_R3), tagOffset, SLJIT_R1, 0);
		return;
	}
	const auto demand = m_uses.nextOperandDemand(m_instruction, access.slot);
	const auto address = m_cache.acquireScratch();
	const auto result = m_cache.writeRaw(access.slot, demand);
	sljit_emit_op1(c, SLJIT_MOV_P, address, 0, SLJIT_MEM1(NativeBlockAbi::state), bank);
	// Both lane addresses start from the same bank. A resident result register
	// can hold the words pointer until its final value is loaded.
	const auto wordsBase = demand == NativeOperandDemand::None ? address
		: demand == NativeOperandDemand::Tag ? result.tag : result.word;
	sljit_emit_op1(c, SLJIT_MOV_P, wordsBase, 0, SLJIT_MEM1(address), words);
	constexpr auto loadWord = std::endian::native == std::endian::big ? SLJIT_REV32 : SLJIT_MOV32;
	sljit_emit_op1(c, loadWord, result.word, result.wordOffset, SLJIT_MEM1(wordsBase), wordOffset);
	if (wordsBase == address)
		sljit_emit_op1(c, SLJIT_MOV_P, address, 0, SLJIT_MEM1(NativeBlockAbi::state), bank);
	sljit_emit_op1(c, SLJIT_MOV_P, address, 0, SLJIT_MEM1(address), tags);
	sljit_emit_op1(c, SLJIT_MOV_U8, result.tag, result.tagOffset, SLJIT_MEM1(address), tagOffset);
}
void NativeLowering::lowerOperation(const NativePoolRead& read, const NativeInstruction& instruction) {
	auto& invalid = *sideExit(instruction.slow);
	if (read.indexPlan == NativeWordSource::Invalid) {
		emitLeave(invalid, Charge::Pending);
		return;
	}
	emitWordOperand(read.index, read.indexPlan, invalid);
	sljit_emit_op1(m_compiler, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_R0, 0);
	fault(sljit_emit_cmp(m_compiler, SLJIT_GREATER_EQUAL, SLJIT_R2, 0, SLJIT_MEM1(NativeBlockAbi::state),
		offsetof(NativeBlockRunState, constants) + ConstValueSpan::sizeOffset()), invalid, m_cache.state());
	sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(NativeBlockAbi::state),
		offsetof(NativeBlockRunState, constants) + ConstValueSpan::wordsOffset());
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM2(SLJIT_R1, SLJIT_R2), 2);
	if constexpr (std::endian::native == std::endian::big) {
		auto* hostPool = sljit_emit_cmp(m_compiler, SLJIT_EQUAL, SLJIT_MEM1(NativeBlockAbi::state),
			offsetof(NativeBlockRunState, constants) + ConstValueSpan::ramOffset(), SLJIT_IMM, 0);
		sljit_emit_op1(m_compiler, SLJIT_REV32, SLJIT_R0, 0, SLJIT_R0, 0);
		sljit_set_label(hostPool, sljit_emit_label(m_compiler));
	}
	sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(NativeBlockAbi::state),
		offsetof(NativeBlockRunState, constants) + ConstValueSpan::tagsOffset());
	sljit_emit_op1(m_compiler, SLJIT_MOV_U8, SLJIT_R1, 0, SLJIT_MEM2(SLJIT_R1, SLJIT_R2), 0);
	fault(sljit_emit_cmp(m_compiler, SLJIT_EQUAL, SLJIT_R1, 0, SLJIT_IMM,
		static_cast<u8>(ValueTag::UnboundStringLiteral)), invalid, m_cache.state());
	emitRawStore(read.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, read.result));
}

void NativeLowering::lowerOperation(const NativeUpvalueAccess& access, const NativeInstruction& instruction) {
	auto& slow = *sideExit(instruction.slow);
	auto* c = m_compiler;
	const bool writes = access.access == NativeAccess::Write;
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_MEM1(NativeBlockAbi::state), offsetof(NativeBlockRunState, closure),
		SLJIT_IMM, ClosureRecord::captureWordAddress(0u, access.capture));
	sljit_emit_op2(c, SLJIT_AND, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), 0);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R2, 0, SLJIT_R2, 0);
	sljit_emit_op2(c, SLJIT_AND, SLJIT_R3, 0, SLJIT_R2, 0, SLJIT_IMM, RAM_REFERENCE_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R3);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R2), UPVALUE_FLAGS);
	sljit_emit_op2(c, SLJIT_AND, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, UPVALUE_OPEN);
	auto* open = sljit_emit_cmp(c, SLJIT_NOT_EQUAL, SLJIT_R0, 0, SLJIT_IMM, 0);
	if (writes) {
		fault(open, slow, m_cache.state());
		// Both value lanes are in the aligned cell's write-watch group.
		emitRamWordWriteWatch(slow, SLJIT_R3, 0, SLJIT_R0, SLJIT_R1, 3u);
		if (access.referenceStore == NativeReferenceStore::Dynamic) emitTag(access.slot, SLJIT_R0);
		emitReferenceStoreGate(access.referenceStore, SLJIT_R0, SLJIT_R0, slow);
		emitRawLoad(access.slot, SLJIT_R0, SLJIT_R1);
		if constexpr (std::endian::native == std::endian::big)
			sljit_emit_op1(c, SLJIT_REV32, SLJIT_R0, 0, SLJIT_R0, 0);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_R2), UPVALUE_VALUE_WORD, SLJIT_R0, 0);
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_R2), UPVALUE_VALUE_TAG, SLJIT_R1, 0);
		return;
	}
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R2), UPVALUE_VALUE_WORD);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R0, 0, SLJIT_R0, 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R2), UPVALUE_VALUE_TAG);
	auto* ready = sljit_emit_jump(c, SLJIT_JUMP);
	sljit_set_label(open, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R2), UPVALUE_VALUE_WORD);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), UPVALUE_OWNER);
	if constexpr (std::endian::native == std::endian::big) {
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R3, 0, SLJIT_R3, 0);
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R2, 0, SLJIT_R2, 0);
	}
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R0, 0, SLJIT_R2, 0, SLJIT_IMM, static_cast<u32>(ThreadField::StackBlock));
	sljit_emit_op2(c, SLJIT_AND, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), 0);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R0, 0, SLJIT_R0, 0);
	sljit_emit_op2(c, SLJIT_AND, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, RAM_RECORD_WORD_MASK);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, static_cast<u32>(ThreadField::StackCapacity));
	sljit_emit_op2(c, SLJIT_AND, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), 0);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R2, 0, SLJIT_R2, 0);
	sljit_emit_op2(c, SLJIT_SHL32, SLJIT_R1, 0, SLJIT_R2, 0, SLJIT_IMM, 2);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R3, 0);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R0, 0);
	sljit_emit_op2(c, SLJIT_AND, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, MAIN_RAM_SIZE - 1u);
	sljit_emit_op2(c, SLJIT_SHL32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, 2);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_R3, 0);
	sljit_emit_op2(c, SLJIT_AND, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, RAM_RECORD_WORD_MASK);
	// An open cell can observe the current Thread's cached Value slots.
	m_cache.emitState(m_cache.state());
	NativeBlockAbi::emitRamAddress(c, SLJIT_R1, SLJIT_R1);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R1), 0);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), 0);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R0, 0, SLJIT_R0, 0);
	sljit_set_label(ready, sljit_emit_label(c));
	emitRawStore(access.slot, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, access.slot));
}

void NativeLowering::lowerOperation(const NativeVararg& placement, const NativeInstruction& instruction) {
	const auto [first, requested] = placement;
	if (requested == 0) return;
	auto& growth = *sideExit(instruction.slow);
	if (requested == 1) {
		auto* c = m_compiler;
		constexpr auto state = NativeBlockAbi::state;
		if (first >= m_admittedSlots) {
			sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R0, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, windowWidth),
				SLJIT_MEM1(state), offsetof(NativeBlockRunState, registerBase));
			fault(sljit_emit_cmp(c, SLJIT_LESS_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, first), growth, m_cache.state());
		}
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, frame));
		emitActivationWord(c, SLJIT_R2, SLJIT_R1, FrameField::VarargBase, offsetof(CallFrame, pendingNativeVarargBase));
		auto* empty = sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
			SLJIT_MEM1(state), offsetof(NativeBlockRunState, stackOrigin));
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), offsetof(CallFrame, thread));
		const auto stack = SLJIT_OFFSETOF(Thread, stack);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R2), stack + ValueSpan::wordsOffset());
		constexpr auto word = std::endian::native == std::endian::big ? SLJIT_REV32 : SLJIT_MOV32;
		sljit_emit_op1(c, word, SLJIT_R0, 0, SLJIT_MEM2(SLJIT_R0, SLJIT_R1), 2);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), stack + ValueSpan::tagsOffset());
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R1, 0, SLJIT_MEM2(SLJIT_R2, SLJIT_R1), 0);
		auto* copied = sljit_emit_jump(c, SLJIT_JUMP);
		sljit_set_label(empty, sljit_emit_label(c));
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, 0);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, static_cast<u8>(ValueTag::Nil));
		sljit_set_label(copied, sljit_emit_label(c));
		emitRawStore(first, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, first));
		return;
	}
	if (requested < 0) {
		auto* c = m_compiler;
		constexpr auto state = NativeBlockAbi::state;
		constexpr auto end = std::numeric_limits<int>::max();
		m_cache.publishRange(first, end);
		m_cache.discardRange(first, end);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, frame));
		emitActivationWord(c, SLJIT_R3, SLJIT_R1, FrameField::VarargBase, offsetof(CallFrame, pendingNativeVarargBase));
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, stackOrigin), SLJIT_R1, 0);
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R0, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, registerBase), SLJIT_IMM, first);
		auto* empty = sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0);
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_R2, 0);
		fault(sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, SLJIT_R0, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, windowWidth)),
			growth, m_cache.state());
		sljit_emit_op2(c, SLJIT_SUB32, NativeBlockAbi::budget, 0, NativeBlockAbi::budget, 0, SLJIT_R2, 0);
		// Index both planes by destination slot, with the source bases
		// biased by (argumentBase - first). Copy raw words and raw tags.
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), offsetof(NativeBlockRunState, physicalTop), SLJIT_R0, 0);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R3), offsetof(CallFrame, thread));
		const auto stack = SLJIT_OFFSETOF(Thread, stack);
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, first);
		sljit_emit_op2(c, SLJIT_ADD, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R3), stack + ValueSpan::tagsOffset(), SLJIT_R1, 0);
		sljit_emit_op2(c, SLJIT_SHL, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 2);
		sljit_emit_op2(c, SLJIT_ADD, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R3), stack + ValueSpan::wordsOffset(), SLJIT_R1, 0);
		sljit_emit_op2(c, SLJIT_ADD, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, first);
		auto* copy = sljit_emit_label(c);
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 1);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_MEM2(SLJIT_R1, SLJIT_R2), 2);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM2(NativeBlockAbi::words, SLJIT_R2), 2, SLJIT_R3, 0);
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R3, 0, SLJIT_MEM2(SLJIT_R0, SLJIT_R2), 0);
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM2(NativeBlockAbi::tags, SLJIT_R2), 0, SLJIT_R3, 0);
		sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL, SLJIT_R2, 0, SLJIT_IMM, first), copy);
		auto* done = sljit_emit_jump(c, SLJIT_JUMP);
		sljit_set_label(empty, sljit_emit_label(c));
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), offsetof(NativeBlockRunState, physicalTop), SLJIT_R0, 0);
		sljit_set_label(done, sljit_emit_label(c));
		return;
	}
	m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::MayChange);
	sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R0, 0, NativeBlockAbi::state, 0);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, first);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_IMM, requested);
	sljit_emit_icall(m_compiler, SLJIT_CALL, SLJIT_ARGS3(32, P, 32, 32),
		SLJIT_IMM, SLJIT_FUNC_ADDR(&CPU::placeNativeVarargs));
	m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::MayChange);
	fault(sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0), growth, m_cache.state());
	m_cache.discardRange(first, first + requested);
}

void NativeLowering::lowerOperation(const NativeClearSlots& clear, const NativeInstruction&) {
	const auto [first, count] = clear;
	if (count == 0)
		return;
	m_cache.discardRange(first, first + count);
	if (count == 1) {
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_MEM1(NativeBlockAbi::words), first * sizeof(u32), SLJIT_IMM, 0);
		sljit_emit_op1(m_compiler, SLJIT_MOV_U8, SLJIT_MEM1(NativeBlockAbi::tags), first, SLJIT_IMM, 0);
		return;
	}
	sljit_emit_op2(m_compiler, SLJIT_ADD, SLJIT_R0, 0, NativeBlockAbi::words, 0, SLJIT_IMM, first * sizeof(u32));
	sljit_emit_op2(m_compiler, SLJIT_ADD, SLJIT_R1, 0, NativeBlockAbi::tags, 0, SLJIT_IMM, first);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_IMM, count);
	auto* loop = sljit_emit_label(m_compiler);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_MEM1(SLJIT_R0), 0, SLJIT_IMM, 0);
	sljit_emit_op1(m_compiler, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_R1), 0, SLJIT_IMM, 0);
	sljit_emit_op2(m_compiler, SLJIT_ADD, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, sizeof(u32));
	sljit_emit_op2(m_compiler, SLJIT_ADD, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_emit_op2(m_compiler, SLJIT_SUB32 | SLJIT_SET_Z, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 1);
	sljit_set_label(sljit_emit_jump(m_compiler, SLJIT_NOT_ZERO), loop);
}
} // namespace bmsx
