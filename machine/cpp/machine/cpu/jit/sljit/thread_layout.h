#pragma once

#include <bit>
#include <cstddef>
#include "machine/cpu/thread.h"
#include "machine/cpu/upvalue.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/sljit/abi.h"

namespace bmsx {

// Emit the ThreadRecord layout used by the inline CALL, the fixed call gate
// and the closing JMP. Record words are little-endian guest RAM.
inline constexpr sljit_s32 nativeRecordWordLoad = std::endian::native == std::endian::big ? SLJIT_REV_U32 : SLJIT_MOV_U32;

// record = host address of the running thread's record.
inline void emitThreadRecord(sljit_compiler* c, sljit_s32 state, sljit_s32 record) {
	sljit_emit_op1(c, SLJIT_MOV_P, record, 0, SLJIT_MEM1(state), offsetof(NativeBlockRunState, frame));
	sljit_emit_op1(c, SLJIT_MOV_P, record, 0, SLJIT_MEM1(record), offsetof(CallFrame, thread));
	sljit_emit_op1(c, SLJIT_MOV_P, record, 0, SLJIT_MEM1(record), SLJIT_OFFSETOF(Thread, nativeRecord));
}

// Thread::openSlotTop against one slot, as CPU::enterLuaCall and
// Thread::closeUpvalues compare it. The open list runs from the highest slot
// down, so its head decides alone (lj_func_closeuv, lj_func.c); a thread
// without one takes a single load. `cell` holds the record and is consumed.
// The returned branch is taken when a capture is open at or above the Value
// at host address base + offset.
inline sljit_jump* emitOpenCaptureAtOrAbove(sljit_compiler* c, sljit_s32 cell, sljit_s32 base, sljit_sw offset) {
	sljit_emit_op1(c, nativeRecordWordLoad, cell, 0, SLJIT_MEM1(cell), static_cast<int>(ThreadField::OpenHead));
	auto* none = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, cell, 0, SLJIT_IMM, 0);
	sljit_emit_op2(c, SLJIT_ADD32, cell, 0, cell, 0, SLJIT_IMM, UPVALUE_REF);
	NativeBlockAbi::emitRamMask(c, cell, cell, RAM_RECORD_WORD_MASK);
	sljit_emit_op1(c, nativeRecordWordLoad, cell, 0, NativeBlockAbi::ramOperand(c, cell, cell), 0);
	NativeBlockAbi::emitRamAddress(c, cell, cell);
	if (offset) sljit_emit_op2(c, SLJIT_SUB, cell, 0, cell, 0, SLJIT_IMM, offset);
	auto* captured = sljit_emit_cmp(c, SLJIT_GREATER_EQUAL, cell, 0, base, 0);
	sljit_set_label(none, sljit_emit_label(c));
	return captured;
}

} // namespace bmsx
