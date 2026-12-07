#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/abi.h"

#include "machine/cpu/thread.h"
#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/runtime/execution.h"

namespace bmsx {

namespace {
constexpr auto returnContinuation = NativeBlockAbi::helperResultOffset;

// R0: RET, R3: pending CALL site or, for a physical frame, the caller's CALL word
// (its A is the result base and its C the wanted count, CPU::callReceiver);
// transitionExit: receiving frame. Decline
// before the first architectural write, with R0 intact. On success R3 holds the caller's new top.
template<bool physical>
void emitReturnResults(sljit_compiler* c, sljit_label* semanticReturn) {
	constexpr auto state = SLJIT_S2;
	constexpr auto slots = NativeBlockAbi::slots;
	constexpr auto target = NativeBlockAbi::transitionExit;
	constexpr auto window = offsetof(CallFrame, registers);
	constexpr auto args = offsetof(NativeBlockExitSite, operands);
	constexpr auto callee = args + offsetof(NativeExitOperands::Call, callee);
	constexpr auto requested = args + offsetof(NativeExitOperands::Call, requested);
	constexpr auto first = args + offsetof(NativeExitOperands::Return, first);
	constexpr auto produced = args + offsetof(NativeExitOperands::Return, produced);
	constexpr auto copyEnd = returnContinuation + sizeof(void*);
	constexpr auto resultEnd = copyEnd + sizeof(u32);
	static_assert(resultEnd + sizeof(u32) <= NativeBlockAbi::coldExitOffset);

	// Resolve RET and CALL independently: an open RET supplies top-first,
	// an open CALL selects all produced values.
	sljit_emit_op1(c, SLJIT_MOV32_S16, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), produced);
	auto* fixed = sljit_emit_cmp(c, SLJIT_SIG_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_U16, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), first);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, registerTop), SLJIT_R1, 0);
	auto* nonnegative = sljit_emit_cmp(c, SLJIT_SIG_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, 0);
	auto* supplied = sljit_emit_label(c);
	sljit_set_label(fixed, supplied);
	sljit_set_label(nonnegative, supplied);
	if constexpr (physical) {
		sljit_emit_op2(c, SLJIT_LSHR32, SLJIT_R2, 0, SLJIT_R3, 0, SLJIT_IMM, 16);
		sljit_emit_op2(c, SLJIT_AND32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 0xff);
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 1);
	} else
		sljit_emit_op1(c, SLJIT_MOV32_S16, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), requested);
	auto* selected = sljit_emit_cmp(c, SLJIT_SIG_GREATER_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_R1, 0);
	sljit_set_label(selected, sljit_emit_label(c));
	if constexpr (physical) {
		sljit_emit_op2(c, SLJIT_LSHR32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, 8);
		sljit_emit_op2(c, SLJIT_AND, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, 0xff);
	} else
		sljit_emit_op1(c, SLJIT_MOV_U16, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R3), callee);
	auto* discard = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), resultEnd, SLJIT_R3, 0);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_GREATER, SLJIT_R3, 0, SLJIT_MEM1(target), window + ValueSpan::sizeOffset()), semanticReturn);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R2, 0);
	auto* fits = sljit_emit_cmp(c, SLJIT_LESS_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_R2, 0);
	sljit_set_label(fits, sljit_emit_label(c));
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(SLJIT_SP), copyEnd, SLJIT_R3, 0, SLJIT_R1, 0);
	auto* padOnly = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_U16, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), first);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R2, 0);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_GREATER, SLJIT_R1, 0, SLJIT_MEM1(state),
		offsetof(NativeBlockRunState, registerCapacity)), semanticReturn);

	// A published frame slot becomes the plain closure before a result can
	// be placed on it (Thread::leaveFrame). Every decline to the semantic
	// return lies before this store.
	if constexpr (physical)
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(NativeBlockAbi::slots),
			static_cast<sljit_sw>(VALUE_HEADER_BYTE_OFFSET) - static_cast<sljit_sw>(sizeof(Value)), SLJIT_IMM, static_cast<sljit_sw>(ValueTag::Closure));

	// BC_RET copies forward. A shared callee starts above the CALL slot;
	// a detached callee starts above the receiving frame's entire window.
	// One 8-byte Value per slot: two word moves at index * 8.
	auto* copy = sljit_emit_label(c);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(target), window + ValueSpan::slotsOffset());
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM2(slots, SLJIT_R2), 3);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM2(SLJIT_R1, SLJIT_R3), 3, SLJIT_R0, 0);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R0, 0, slots, 0, SLJIT_IMM, 4);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM2(SLJIT_R0, SLJIT_R2), 3);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 4);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM2(SLJIT_R1, SLJIT_R3), 3, SLJIT_R0, 0);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 1);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, 1);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_SP), copyEnd), copy);
	auto* placed = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_SP), resultEnd);
	sljit_set_label(padOnly, sljit_emit_label(c));
	// Missing results are nil: the all-zero Value.
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(target), window + ValueSpan::slotsOffset());
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R0, 0, SLJIT_R1, 0, SLJIT_IMM, 4);
	auto* pad = sljit_emit_label(c);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM2(SLJIT_R1, SLJIT_R3), 3, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM2(SLJIT_R0, SLJIT_R3), 3, SLJIT_IMM, 0);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, 1);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_SP), resultEnd), pad);
	sljit_set_label(placed, sljit_emit_label(c));
	sljit_set_label(discard, sljit_emit_label(c));

}
} // namespace

sljit_label* emitNativeReturn(sljit_compiler* c, sljit_label* bindWindow, sljit_label* semanticReturn) {
	constexpr auto state = SLJIT_S2;
	constexpr auto target = NativeBlockAbi::transitionExit;
	constexpr auto frame = offsetof(NativeBlockRunState, frame);
	constexpr auto pending = offsetof(CallFrame, pendingNativeCall);
	constexpr auto window = offsetof(CallFrame, registers);
	constexpr auto cells = offsetof(NativeBlockExitSite, continuationCell);

	// The existing gate owns an already published register cache. Until
	// every guard succeeds R0 is the original RET and the grant is unchanged.
	auto* label = sljit_emit_label(c);
	NativeBlockAbi::loadState(c, state);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, NativeBlockAbi::credit, 0, SLJIT_IMM, 0), semanticReturn);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(state), frame);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R1), pending);
	auto* physical = sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R3, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, target, 0, SLJIT_MEM1(SLJIT_R1), offsetof(CallFrame, previous));
	// A transient caller already passed admission in this grant. Crossing
	// its materialized frontier also admits the physical bank and stop depth.
	auto* nested = sljit_emit_cmp(c, SLJIT_NOT_EQUAL, SLJIT_MEM1(target), pending, SLJIT_IMM, 0);
	auto admitCaller = [&] {
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(target), offsetof(CallFrame, nativeControl));
		sljit_emit_op2(c, SLJIT_AND32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), static_cast<int>(FrameField::Flags),
			SLJIT_IMM, FRAME_BANK_MASK);
		sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_MEM1(state), offsetof(NativeCpuRunState, frameBank)), semanticReturn);
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, frameDepth), SLJIT_IMM, 1);
		sljit_set_label(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_MEM1(state), offsetof(NativeCpuRunState, targetDepth)), semanticReturn);
		sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_MEM1(state), offsetof(NativeCpuRunState, haltedCallDepth)), semanticReturn);
	};
	admitCaller();
	sljit_set_label(nested, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), cells);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R2, 0, SLJIT_IMM, 0), semanticReturn);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), 0);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R2, 0, SLJIT_IMM, 0), semanticReturn);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), returnContinuation, SLJIT_R2, 0);
	emitReturnResults<false>(c, semanticReturn);
	// R3 is the receiving top. A departed activation owns no architectural
	// control record; only still-live pending frames are published on an exit.
	auto* retire = sljit_emit_jump(c, SLJIT_JUMP);

	sljit_set_label(physical, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_P, target, 0, SLJIT_MEM1(SLJIT_R1), offsetof(CallFrame, previous));
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL, target, 0, SLJIT_IMM, 0), semanticReturn);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(target), offsetof(CallFrame, executionImage));
	sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R1), offsetof(CallFrame, executionImage)), semanticReturn);
	admitCaller();
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R1), offsetof(CallFrame, nativeControl));
	sljit_emit_op2(c, SLJIT_AND32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), static_cast<int>(FrameField::Flags), SLJIT_IMM, FRAME_SPECIAL_RETURN);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0), semanticReturn);
	// The leaving frame's link is the caller's resume position, a word index
	// in the caller's function (LuaJIT's BC_RET takes the caller's PC from
	// the frame slot, `ldr PC, [BASE, FRAME_PC]`). R2 = its byte offset; the
	// caller's compiled continuation must be the one at that position.
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(target), offsetof(CallFrame, code));
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R3, 0, SLJIT_IMM, 0), semanticReturn);
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(NativeBlockAbi::slots),
		static_cast<sljit_sw>(VALUE_HEADER_BYTE_OFFSET) - static_cast<sljit_sw>(sizeof(Value)));
	// Only an ordinary link returns here; a variadic window walks down to
	// its real slot in the semantic return (LuaJIT BC_RET: `ands CARG1, PC,
	// #FRAME_TYPE; bne ->BC_RETV1_Z`).
	sljit_emit_op2(c, SLJIT_AND32, SLJIT_R1, 0, SLJIT_R2, 0, SLJIT_IMM, FRAME_TYPE_MASK);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0), semanticReturn);
	sljit_emit_op2(c, SLJIT_LSHR32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, FRAME_LINK_INDEX_SHIFT - 2);
	sljit_emit_op2(c, SLJIT_AND32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, ~static_cast<sljit_sw>(INSTRUCTION_BYTES - 1));
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R3), offsetof(PreparedCode, firstPc));
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R2, 0);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_MEM1(target), offsetof(CallFrame, nativeContinuationPc)), semanticReturn);
	// R3 = the caller's CALL word, the one before that position (LuaJIT's
	// `ldr INS, [PC, #-4]` in BC_RET). The dispatch copy keeps the operands;
	// a word that must be prepared again takes the semantic return.
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R3), offsetof(PreparedCode, words));
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R3), -INSTRUCTION_BYTES);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(target), offsetof(CallFrame, nativeContinuationCell));
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R2, 0, SLJIT_IMM, 0), semanticReturn);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), 0);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R2, 0, SLJIT_IMM, 0), semanticReturn);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), returnContinuation, SLJIT_R2, 0);
	sljit_emit_op2(c, SLJIT_AND32, SLJIT_R1, 0, SLJIT_R3, 0, SLJIT_IMM, 0xff);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, dispatchByte(DispatchOp::Refresh)), semanticReturn);
	emitReturnResults<true>(c, semanticReturn);

	// R3 (result base + placed count) becomes the caller's MULTRES below,
	// unconditionally. For an open request that is exactly MULTRES; for a
	// fixed or implicit (metamethod) request MULTRES is dead in the caller,
	// so storing the same word costs less than testing the request kind.
	// There is no max() against the caller's old Top: Top is not a register
	// extent (FrameField::Top, NativeFrameTop), and the GC scans to capacity.
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(state), frame);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R1), offsetof(CallFrame, thread));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_R1), SLJIT_OFFSETOF(Thread, currentFrame), target, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R1), SLJIT_OFFSETOF(Thread, nativeRecord));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(target), offsetof(CallFrame, nativeControl));
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R2), static_cast<int>(FrameField::StackBase));
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), static_cast<int>(FrameField::StackCapacity));
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(SLJIT_R1), static_cast<int>(ThreadField::StackTop), SLJIT_R0, 0, SLJIT_R2, 0);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_MEM1(SLJIT_R1), static_cast<int>(ThreadField::FrameDepth), SLJIT_MEM1(state), offsetof(NativeBlockRunState, frameDepth), SLJIT_IMM, 1);
	sljit_set_label(retire, sljit_emit_label(c));

	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(state), frame);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_R1), pending, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_R1), offsetof(CallFrame, code), SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_R1), offsetof(CallFrame, hotCallEntry), SLJIT_IMM, 0);
	for (auto field : {ValueSpan::slotsOffset(), ValueSpan::sizeOffset(), ValueSpan::ramOffset()})
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_R1), window + field, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(state), frame, target, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), offsetof(NativeBlockRunState, registerTop), SLJIT_R3, 0);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_MEM1(state), offsetof(NativeBlockRunState, frameDepth),
		SLJIT_MEM1(state), offsetof(NativeBlockRunState, frameDepth), SLJIT_IMM, 1);
	auto* materialized = sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_MEM1(target), pending, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), offsetof(NativeBlockRunState, closure),
		SLJIT_MEM1(target), offsetof(CallFrame, pendingNativeClosure));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), offsetof(NativeBlockRunState, stackBase),
		SLJIT_MEM1(target), offsetof(CallFrame, pendingNativeStackBase));
	auto* rebind = sljit_emit_jump(c, SLJIT_JUMP);
	sljit_set_label(materialized, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(state), offsetof(NativeCpuRunState, firstPendingFrame), SLJIT_IMM, 0);
	// The caller's function: the payload word of its frame slot (base - 1).
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(target), window + ValueSpan::slotsOffset());
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), offsetof(NativeBlockRunState, closure),
		SLJIT_MEM1(SLJIT_R1), static_cast<sljit_sw>(VALUE_LOW_WORD_BYTE_OFFSET) - static_cast<sljit_sw>(sizeof(Value)));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(target), offsetof(CallFrame, nativeControl));
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_MEM1(state), offsetof(NativeBlockRunState, stackBase),
		SLJIT_MEM1(SLJIT_R1), static_cast<int>(FrameField::StackBase));
	sljit_set_label(rebind, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), returnContinuation);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R1, 0, target, 0, SLJIT_IMM, window);
	sljit_set_label(sljit_emit_jump(c, SLJIT_JUMP), bindWindow);
	return label;
}

} // namespace bmsx
