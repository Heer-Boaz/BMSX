#include <climits>
#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/runtime/execution.h"
#include "machine/cpu/jit/sljit/closure_layout.h"
#include "machine/cpu/thread.h"

namespace bmsx {

// R2 holds the run state. A side inherits the checked extent from the
// parent guard, not its live Lua top. No guest allocation or CALL is issued
// on a miss: resume the entry snapshot and let the actual CALL reserve.
void NativeLowering::emitTraceStackCheck(NativeTraceStack need, NativeTraceStack checked, NativeBlockExitSite& replay) {
	if (checked.covers(need)) return;
	auto* c = m_compiler;
	constexpr auto state = SLJIT_MEM1(SLJIT_R2);
	// Standalone block execution has no CPU activation bank past the ABI prefix.
	if (!checked.depth) fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL, state, offsetof(NativeBlockRunState, exitCode),
		SLJIT_IMM, reinterpret_cast<sljit_sw>(nativeBlockGate().dispatch)), replay, m_cache.state());
	if (need.rootResults > checked.rootResults)
		entryCheck<NativeStopReason::EntryResultWindow>(sljit_emit_cmp(c, SLJIT_LESS, state, offsetof(NativeBlockRunState, registerCapacity), SLJIT_IMM, need.rootResults), replay);
	if (need.slots > checked.slots) {
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R0, 0, state, offsetof(NativeBlockRunState, stackBase), SLJIT_IMM, need.slots);
		entryCheck<NativeStopReason::ThreadStack>(sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, SLJIT_R0, 0, state, offsetof(NativeCpuRunState, nativeStackCapacity)), replay);
	}
	if (need.depth > checked.depth) {
		// Every inlined activation needs a pending view at an exit
		// (NativeCpuRunState::materializeInline).
		static_assert(NATIVE_INLINE_DEPTH <= NATIVE_PENDING_FRAMES);
		sljit_emit_op2(c, SLJIT_SUB, SLJIT_R0, 0, state, offsetof(NativeCpuRunState, nextPendingFrame), SLJIT_R2, 0);
		entryCheck<NativeStopReason::PendingFrames>(sljit_emit_cmp(c, SLJIT_GREATER, SLJIT_R0, 0, SLJIT_IMM,
			offsetof(NativeCpuRunState, pendingFrames) + (NATIVE_PENDING_FRAMES - need.depth) * sizeof(CallFrame)), replay);
	}
	if (need.depth != 0 && (need.depth > checked.depth || need.slots > checked.slots)) {
		// The HALT latch names its frame by base. Only a latch whose base lies
		// in the slots this trace's activations use can be crossed. A latch
		// below this root (e.g. in an IRQ handler), or none (0), is outside.
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R0, 0, state, offsetof(NativeCpuRunState, haltedBase), state, offsetof(NativeBlockRunState, stackBase));
		entryCheck<NativeStopReason::HaltedFrame>(sljit_emit_cmp(c, SLJIT_LESS_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, need.slots), replay);
	}
}

// rec_call_specialize: on success R0 holds the physical closure offset for
// a prototype guard. The miss snapshot belongs to the point of the check.
void NativeLowering::emitCallSpecialization(const NativeInlineEnter& enter, NativeSlot slot,
		NativeBlockExitSite& changed, NativeBlockExitSite& insufficient) {
	auto* c = m_compiler;
	const auto prefix = m_cache.state();
	fault(guardTag(slot, ValueTag::Closure, SLJIT_R0), changed, prefix);
	if (enter.closure) {
		const auto ref = m_workspace.recipes.get(prefix.recovery, NativeSlotRecovery::lane(slot, false));
		if (ref.kind == NativeRecoverySource::Immediate) {
			if (((ref.value ^ enter.closure) & GC_RECORD_MASK) != 0) fault(sljit_emit_jump(c, SLJIT_JUMP), changed, prefix);
		} else {
			emitPayload(slot, SLJIT_R0);
			NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, GC_RECORD_MASK);
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, enter.closure & GC_RECORD_MASK), changed, prefix);
		}
		return;
	}
	const auto& child = *m_blocks[m_current]->terminal.activation;
	emitPayload(slot, SLJIT_R0);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, GC_RECORD_MASK);
	NativeBlockAbi::loadState(c, SLJIT_R3);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R1, SLJIT_R0);
	emitClosureBinding(c, SLJIT_R1, SLJIT_R2);
	fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3),
		offsetof(NativeCpuRunState, closureDomain)), changed, prefix);
	emitClosurePrototype(c, SLJIT_R0, SLJIT_R2);
	fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, child.target.prototype), changed, prefix);
	const auto captures = m_ir[m_ir[m_current].successors[0]].requiredCaptures;
	if (captures) {
		emitClosureCaptureCount(c, SLJIT_R1, SLJIT_R2);
		fault(sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, captures), insufficient, prefix);
	}
}

// An open inline CALL/RET consumes MULTRES (frame Top) and was recorded for
// one count range [min, max]. A statically placed MULTRES decides the guard
// at compile time; otherwise one load/compare per bound checks the runtime
// registerTop. A mismatch issues the original CALL/RET exactly once.
// MULTRES is the only meaning of Top (NativeFrameTop); there is no extent
// floor that could prove a lower bound, so min > 0 always needs a check.
void NativeLowering::guardFrameTop(NativeBlockExitSite& slow, int min, int max) {
	const auto top = slow.top;
	auto* c = m_compiler;
	if (top.exact()) {
		if (top.value() < min || top.value() > max) fault(sljit_emit_jump(c, SLJIT_JUMP), slow, m_cache.state());
		return;
	}
	if (min <= 0 && max == INT_MAX) return;
	NativeBlockAbi::loadState(c, SLJIT_R2);
	const auto check = [&](sljit_s32 condition, int limit) {
		fault(sljit_emit_cmp(c, condition | SLJIT_32, SLJIT_MEM1(SLJIT_R2),
			offsetof(NativeBlockRunState, registerTop), SLJIT_IMM, limit), slow, m_cache.state());
	};
	if (min == max) check(SLJIT_NOT_EQUAL, min);
	else {
		if (min > 0) check(SLJIT_SIG_LESS, min);
		if (max < INT_MAX) check(SLJIT_SIG_GREATER, max);
	}
}

void NativeLowering::lowerOperation(const NativeInlineEnter& enter, const NativeInstruction& row) {
	auto* c = m_compiler;
	auto& block = *m_blocks[m_current];
	const auto& child = *block.terminal.activation;
	auto& slow = *sideExit(row.slow);
	if (m_ir[m_current].groupEdge != 0) fault(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32,
		NativeBlockAbi::credit, 0, SLJIT_IMM, slow.cycles), slow, m_cache.state());
	{
		// A CALL refuses a captured frame slot (CPU::pushFrame). Any open capture
		// on the thread takes the semantic call, which compares the slots.
		NativeBlockAbi::loadState(c, SLJIT_R2);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), offsetof(NativeBlockRunState, frame));
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), offsetof(CallFrame, thread));
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), SLJIT_OFFSETOF(Thread, nativeRecord));
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R2), int(ThreadField::OpenHead), SLJIT_IMM, 0),
			slow, m_cache.state());
	}
	if (enter.call.supplied < 0) {
		const int end = slow.operands.call.callee + 1 + enter.copied;
		guardFrameTop(slow, enter.copied ? end : 0, enter.padded ? end : INT_MAX);
	}
	if (enter.guardSlot == NativeInlineEnter::AtCall)
		emitCallSpecialization(enter, enter.call.callee, *sideExit(row.replay), slow);
	if (enter.closure) {
		if (m_ir[m_ir[m_current].successors[0]].requiredCaptures > child.closure.captures)
			fault(sljit_emit_jump(c, SLJIT_JUMP), slow, m_cache.state());
	} else if (enter.guardSlot != NativeInlineEnter::Retained) {
		// The guarded closure, not just its prototype, is a snapshot operand.
		if (enter.guardSlot != NativeInlineEnter::AtCall) {
			emitPayload(enter.call.callee, SLJIT_R0);
			NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, GC_RECORD_MASK);
		}
		sljit_emit_op2(c, SLJIT_OR32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::closureOffset + (child.depth - 1u) * sizeof(u32),
			SLJIT_R0, 0, SLJIT_IMM, RAM_BASE);
	}
	if (enter.padded)
		lowerOperation(NativeClearSlots{static_cast<u16>(enter.call.callee + 1 + enter.copied), enter.padded}, row);
	emitExit(block.terminal, 0, EdgePosition::Tail, nullptr, true);
}

void NativeLowering::lowerOperation(const NativeInlineReturn& ret, const NativeInstruction& row) {
	auto* c = m_compiler;
	auto& slow = *sideExit(row.slow);
	const int debit = m_blocks[m_current]->terminal.cycles;
	if (m_ir[m_current].groupEdge != 0) fault(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, NativeBlockAbi::credit, 0,
		SLJIT_IMM, debit), slow, m_cache.state());
	if (ret.open) {
		const int end = slow.operands.returned.first + ret.produced;
		guardFrameTop(slow, ret.produced ? end : 0, ret.takesAll || ret.produced < ret.received ? end : INT_MAX);
	}
	// lj_record_ret: move result references down (overlap is legal),
	// then nil-extend fixed requests. MULTRES selected the produced count.
	const u16 copied = ret.copied();
	for (u16 i = 0; i < copied; ++i) m_cache.copyValue(ret.result + i, ret.first + i);
	if (ret.received > copied)
		lowerOperation(NativeClearSlots{static_cast<u16>(ret.result + copied), static_cast<u16>(ret.received - copied)}, row);
	emitExit(m_blocks[m_current]->terminal, 0, EdgePosition::Tail, nullptr, true);
}

} // namespace bmsx
