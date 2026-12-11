#include "machine/cpu/jit/sljit/closure_layout.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/thread_layout.h"

#include "machine/cpu/call_state.h"
#include "machine/cpu/jit/runtime/execution.h"

namespace bmsx {

sljit_label* emitFixedResidentCall(sljit_compiler* c, sljit_label* bindWindow, sljit_label* semanticCall) {
	constexpr auto state = SLJIT_S2;
	constexpr auto saved = NativeBlockAbi::transitionExit;
	constexpr auto slots = NativeBlockAbi::slots;
	constexpr auto frame = offsetof(NativeBlockRunState, frame);
	constexpr auto stack = offsetof(NativeBlockRunState, stackBase);
	constexpr auto top = offsetof(NativeBlockRunState, registerTop);
	constexpr auto closure = offsetof(NativeBlockRunState, closure);
	constexpr auto window = offsetof(CallFrame, registers);
	constexpr auto operands = offsetof(NativeBlockExitSite, operands);
	constexpr auto base = operands + offsetof(NativeExitOperands::Call, callee);
	constexpr auto fixed = offsetof(NativeBlockExitSite, fixedCall);
	constexpr auto plan = fixed + offsetof(NativeFixedCallBinding, plan);
	constexpr auto capacity = plan + offsetof(NativeFixedCallPlan, capacity);
	constexpr auto cell = fixed + offsetof(NativeFixedCallBinding, entryCell);
	constexpr auto nextPending = offsetof(NativeCpuRunState, nextPendingFrame);
	// Scratch in the already shared native frame, not a host/C call frame.
	constexpr auto callTarget = NativeBlockAbi::helperResultOffset;
	constexpr auto callStack = callTarget + sizeof(void*);
	constexpr auto callClosure = callStack + sizeof(u32);
	constexpr auto callTag = callClosure + sizeof(u32);
	static_assert(callTag + sizeof(u32) <= NativeBlockAbi::stackBytes);

	auto* label = sljit_emit_label(c);
	NativeBlockAbi::loadState(c, state);
	sljit_emit_op1(c, SLJIT_MOV32_U8, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0),
		offsetof(NativeBlockExitSite, callStrategy));
	sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM,
		static_cast<sljit_sw>(NativeCallStrategy::Fixed)), semanticCall);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, NativeBlockAbi::credit, 0,
		SLJIT_IMM, 0), semanticCall);
	sljit_emit_op1(c, SLJIT_MOV_U16, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), base);
	sljit_emit_op2(c, SLJIT_SHL, SLJIT_R3, 0, SLJIT_R1, 0, SLJIT_IMM, 3);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, slots, 0);
	// A CALL refuses a captured frame slot (CPU::pushFrame). Only a capture
	// at or above the callee register takes the semantic call, which names
	// the slot; CPU::enterLuaCall makes the same comparison.
	emitThreadRecord(c, state, SLJIT_R2);
	sljit_set_label(emitOpenCaptureAtOrAbove(c, SLJIT_R2, SLJIT_R3, 0), semanticCall);
	sljit_emit_op1(c, SLJIT_MOV32_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), VALUE_TAG_BYTE_OFFSET);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), callTag, SLJIT_R2, 0);
	// A RomFunction is its prototype: the plan's prototype is its identity,
	// and that prototype belongs to this image.
	auto* closureCallee = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM,
		static_cast<sljit_sw>(ValueTag::RomFunction));
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), VALUE_LOW_WORD_BYTE_OFFSET);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0),
		plan + offsetof(NativeFixedCallPlan, prototype)), semanticCall);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), callClosure, SLJIT_R2, 0);
	auto* identified = sljit_emit_jump(c, SLJIT_JUMP);
	sljit_set_label(closureCallee, sljit_emit_label(c));
	sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM,
		static_cast<sljit_sw>(ValueTag::Closure)), semanticCall);
	// The live Closure supplies its own captures. The fixed plan only
	// identifies its immutable prototype and argument placement.
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), VALUE_LOW_WORD_BYTE_OFFSET);
	NativeBlockAbi::emitRamMask(c, saved, SLJIT_R2, GC_RECORD_MASK);
	sljit_emit_op2(c, SLJIT_OR32, SLJIT_MEM1(SLJIT_SP), callClosure, saved, 0, SLJIT_IMM, RAM_BASE);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R3, saved);
	emitClosureBinding(c, SLJIT_R3, SLJIT_R2);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_MEM1(state),
		offsetof(NativeCpuRunState, closureDomain)), semanticCall);
	emitClosurePrototype(c, saved, SLJIT_R2);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0),
		plan + offsetof(NativeFixedCallPlan, prototype)), semanticCall);
	sljit_set_label(identified, sljit_emit_label(c));

	// Only already-resident code and already admitted frame/stack storage.
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), cell);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R2, 0, SLJIT_IMM, 0), semanticCall);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), 0);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R2, 0, SLJIT_IMM, 0), semanticCall);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), callTarget, SLJIT_R2, 0);
	// The callee's view is the next pending one; a full set takes the
	// semantic CALL, which publishes them.
	sljit_emit_op1(c, SLJIT_MOV_P, saved, 0, SLJIT_MEM1(state), nextPending);
	sljit_emit_op2(c, SLJIT_SUB, SLJIT_R2, 0, saved, 0, state, 0);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R2, 0, SLJIT_IMM,
		offsetof(NativeCpuRunState, pendingFrames) + NATIVE_PENDING_FRAMES * sizeof(CallFrame)), semanticCall);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R3, 0, SLJIT_MEM1(state), stack);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R1, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), callStack, SLJIT_R3, 0);
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), capacity);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R2, 0);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_GREATER, SLJIT_R3, 0, SLJIT_MEM1(state),
		offsetof(NativeCpuRunState, nativeStackCapacity)), semanticCall);

	// Commit the exact pending activation. Neither its frame link nor the
	// physical thread frontier is published on this continued route.
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(state), frame);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(saved), offsetof(CallFrame, thread),
		SLJIT_MEM1(SLJIT_R3), offsetof(CallFrame, thread));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(saved), offsetof(CallFrame, controlMemory),
		SLJIT_MEM1(SLJIT_R3), offsetof(CallFrame, controlMemory));
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(saved), offsetof(CallFrame, hotCallEntry), SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(saved), offsetof(CallFrame, pendingNativeCall), SLJIT_R0, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(saved), window + ValueSpan::sizeOffset(), SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(saved), offsetof(CallFrame, executionImage),
		SLJIT_MEM1(SLJIT_R3), offsetof(CallFrame, executionImage));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(saved), offsetof(CallFrame, code),
		SLJIT_MEM1(SLJIT_R0), fixed + offsetof(NativeFixedCallBinding, code));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(saved), window + ValueSpan::ramOffset(),
		SLJIT_MEM1(SLJIT_R3), window + ValueSpan::ramOffset());
	sljit_emit_op2(c, SLJIT_SHL, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 3);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_MEM1(saved), window + ValueSpan::slotsOffset(), slots, 0, SLJIT_R1, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), plan + offsetof(NativeFixedCallPlan, copied));
	// Initialize only missing formal parameters, in the admitted argument
	// window. Supplied arguments are already in place.
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), plan + offsetof(NativeFixedCallPlan, padded));
	auto* noPadding = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_U16, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R0), base);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R2, 0);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_R1, 0);
	sljit_emit_op2(c, SLJIT_SHL, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, 3);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, slots, 0);
	// A missing formal is nil: the all-zero Value.
	auto* clear = sljit_emit_label(c);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, sizeof(Value));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_R3), 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_R3), 4, SLJIT_IMM, 0);
	sljit_emit_op2(c, SLJIT_SUB32 | SLJIT_SET_Z, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_set_label(sljit_emit_jump(c, SLJIT_NOT_ZERO), clear);
	sljit_set_label(noPadding, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), top, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), callStack);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), stack, SLJIT_R1, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(saved), offsetof(CallFrame, stackBaseSlot), SLJIT_R1, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(saved), offsetof(CallFrame, pendingNativeVarargDistance), SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), callClosure);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), closure, SLJIT_R1, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(saved), offsetof(CallFrame, pendingNativeFunction) + VALUE_LOW_WORD_BYTE_OFFSET, SLJIT_R1, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), callTag);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(saved), offsetof(CallFrame, pendingNativeFunction) + VALUE_HEADER_BYTE_OFFSET, SLJIT_R1, 0);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_MEM1(state), nextPending, saved, 0, SLJIT_IMM, sizeof(CallFrame));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(state), frame, saved, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), callTarget);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R1, 0, saved, 0, SLJIT_IMM, window);
	sljit_set_label(sljit_emit_jump(c, SLJIT_JUMP), bindWindow);
	return label;
}

} // namespace bmsx
