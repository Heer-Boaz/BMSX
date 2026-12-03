#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/runtime/execution.h"
#include "machine/cpu/call_state.h"
#include "machine/cpu/jit/sljit/closure_layout.h"

namespace bmsx {

void NativeLowering::lowerOperation(const NativeInlineEnter& enter, const NativeInstruction& row) {
	auto* c = m_compiler;
	auto& block = *m_blocks[m_current];
	const auto& child = *block.terminal.activation;
	auto& slow = *sideExit(row.slow);
	const auto prefix = m_cache.state();
	const auto miss = [&](sljit_jump* cmp) { fault(cmp, slow, prefix); };
	auto& changedCallee = *sideExit(row.replay);
	const int base = enter.call.callee;
	const auto& layout = child.target;
	const auto& callee = m_ir[m_ir[m_current].successors[0]];
	const auto home = NativeBlockAbi::inlineHomesOffset + (child.depth - 1u) * sizeof(NativeInlineLiveFrame);
	fault(guardTag(base, ValueTag::Closure, SLJIT_R0), changedCallee, prefix);
	NativeBlockAbi::loadState(c, SLJIT_R3);
	miss(sljit_emit_cmp(c, SLJIT_NOT_EQUAL, SLJIT_MEM1(SLJIT_R3), offsetof(NativeBlockRunState, exitCode),
		SLJIT_IMM, reinterpret_cast<sljit_sw>(nativeBlockGate().dispatch)));
	miss(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset, SLJIT_IMM, slow.cycles));
	emitPayload(base, SLJIT_R0);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, GC_RECORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R1, SLJIT_R0);
	emitClosureBinding(c, SLJIT_R1, SLJIT_R2);
	fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3),
		offsetof(NativeCpuRunState, closureDomain)), changedCallee, prefix);
	emitClosurePrototype(c, SLJIT_R0, SLJIT_R2);
	fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, layout.prototype), changedCallee, prefix);
	if (callee.requiredCaptures) {
		emitClosureCaptureCount(c, SLJIT_R1, SLJIT_R2, SLJIT_R1);
		miss(sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, callee.requiredCaptures));
	}

	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R3), offsetof(NativeBlockRunState, stackBase),
		SLJIT_IMM, std::max(child.base + layout.capacity, callee.requiredSlots));
	miss(sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R3), offsetof(NativeCpuRunState, nativeStackCapacity)));
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R3), offsetof(NativeBlockRunState, frameDepth), SLJIT_IMM, child.depth);
	miss(sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R3), offsetof(NativeCpuRunState, nativeFrameLimit)));
	miss(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R3), offsetof(NativeCpuRunState, haltedCallDepth)));
	if (!child.parent) {
		miss(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R3), offsetof(NativeBlockRunState, frameDepth),
			SLJIT_MEM1(SLJIT_R3), offsetof(NativeCpuRunState, haltedCallDepth)));
	}
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), offsetof(NativeBlockRunState, frame));
	for (u16 i = 0; i < child.depth; ++i) sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), offsetof(CallFrame, next));
	miss(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R2, 0, SLJIT_IMM, 0));
	miss(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_MEM1(SLJIT_R2), offsetof(CallFrame, nativeControl), SLJIT_IMM, 0));

	emitTop(slow.registerTop);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), home + offsetof(NativeInlineLiveFrame, callerTop),
		SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::topOffset);
	sljit_emit_op2(c, SLJIT_OR32, SLJIT_MEM1(SLJIT_SP), home + offsetof(NativeInlineLiveFrame, closure), SLJIT_R0, 0, SLJIT_IMM, RAM_BASE);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::topOffset, SLJIT_IMM, layout.copied);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset,
		SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset, SLJIT_IMM, slow.cycles);
	emitExit(block.terminal, 0, EdgePosition::Tail, nullptr, true);
}

void NativeLowering::lowerOperation(const NativeInlineReturn& ret, const NativeInstruction& row) {
	auto* c = m_compiler;
	auto& slow = *sideExit(row.slow);
	const int debit = slow.cycles + ret.requested;
	fault(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset,
		SLJIT_IMM, debit), slow, m_cache.state());
	if (ret.requested) {
		if (ret.produced) {
			emitRawLoad(ret.first, SLJIT_R0, SLJIT_R1);
			emitRawStore(ret.result, SLJIT_R0, SLJIT_R1);
		} else emitConstant(ret.result, valueNil());
	}
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::topOffset, SLJIT_IMM,
		ret.result - (slow.activation->parent ? slow.activation->parent->base : 0) + ret.requested);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset,
		SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset, SLJIT_IMM, debit);
	emitExit(m_blocks[m_current]->terminal, 0, EdgePosition::Tail, nullptr, true);
}

} // namespace bmsx
