#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/runtime/execution.h"
#include "machine/cpu/jit/sljit/closure_layout.h"

namespace bmsx {

// R2 holds the run state. A side inherits the checked extent from the
// parent guard, not its live Lua top. No guest allocation or CALL is issued
// on a miss: resume the entry snapshot and let the actual CALL reserve.
void NativeLowering::emitTraceStackCheck(NativeTraceStack need, NativeTraceStack checked, NativeBlockExitSite& replay) {
	if (checked.covers(need)) return;
	auto* c = m_compiler;
	constexpr auto state = SLJIT_MEM1(SLJIT_R2);
	const auto miss = [&](sljit_jump* cmp) { fault(cmp, replay, m_cache.state()); };
	// Standalone block execution has no CPU activation bank past the ABI prefix.
	if (!checked.depth) miss(sljit_emit_cmp(c, SLJIT_NOT_EQUAL, state, offsetof(NativeBlockRunState, exitCode),
		SLJIT_IMM, reinterpret_cast<sljit_sw>(nativeBlockGate().dispatch)));
	if (need.slots > checked.slots) {
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R0, 0, state, offsetof(NativeBlockRunState, stackBase), SLJIT_IMM, need.slots);
		miss(sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, SLJIT_R0, 0, state, offsetof(NativeCpuRunState, nativeStackCapacity)));
	}
	if (need.depth > checked.depth) {
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R0, 0, state, offsetof(NativeBlockRunState, frameDepth), SLJIT_IMM, need.depth);
		miss(sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, SLJIT_R0, 0, state, offsetof(NativeCpuRunState, retainedFrameDepth)));
		// Only a latch in [root, root+depth] can be crossed. A latch below
		// this root (e.g. in an IRQ handler), or -1, is outside that interval.
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R0, 0, SLJIT_R0, 0, state, offsetof(NativeCpuRunState, haltedCallDepth));
		miss(sljit_emit_cmp(c, SLJIT_LESS_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, need.depth));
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

void NativeLowering::lowerOperation(const NativeInlineEnter& enter, const NativeInstruction& row) {
	auto* c = m_compiler;
	auto& block = *m_blocks[m_current];
	const auto& child = *block.terminal.activation;
	auto& slow = *sideExit(row.slow);
	if (m_ir[m_current].groupEdge != 0) fault(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32,
		NativeBlockAbi::credit, 0, SLJIT_IMM, slow.cycles), slow, m_cache.state());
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
	emitExit(block.terminal, 0, EdgePosition::Tail, nullptr, true);
}

void NativeLowering::lowerOperation(const NativeInlineReturn& ret, const NativeInstruction& row) {
	auto* c = m_compiler;
	auto& slow = *sideExit(row.slow);
	const int debit = m_blocks[m_current]->terminal.cycles;
	if (m_ir[m_current].groupEdge != 0) fault(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, NativeBlockAbi::credit, 0,
		SLJIT_IMM, debit), slow, m_cache.state());
	if (ret.requested) {
		if (ret.produced) {
			m_cache.copyValue(ret.result, ret.first);
		} else emitConstant(ret.result, valueNil());
	}
	emitExit(m_blocks[m_current]->terminal, 0, EdgePosition::Tail, nullptr, true);
}

} // namespace bmsx
