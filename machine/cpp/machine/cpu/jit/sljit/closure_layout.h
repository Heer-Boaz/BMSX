#pragma once

#include <bit>
#include "machine/cpu/closure.h"
#include "machine/cpu/jit/sljit/abi.h"

namespace bmsx {

// Emit the ClosureRecord layout used by both frame admission and the fixed
// call gate. A byte field is within the aligned record; a word field address
// wraps in guest RAM, not in the host allocation.
inline void emitClosureBinding(sljit_compiler* c, sljit_s32 hostRecord, sljit_s32 result) {
	sljit_emit_op1(c, SLJIT_MOV_U8, result, 0, SLJIT_MEM1(hostRecord), CLOSURE_BINDING_FLAGS);
	sljit_emit_op2(c, SLJIT_AND32, result, 0, result, 0, SLJIT_IMM,
		CLOSURE_BINDING_DOMAIN_MASK | CLOSURE_LATCHED_PROTOTYPE);
}

inline void emitClosurePrototype(sljit_compiler* c, sljit_s32 recordOffset, sljit_s32 result) {
	sljit_emit_op2(c, SLJIT_ADD32, result, 0, recordOffset, 0, SLJIT_IMM, CLOSURE_PROTOTYPE_ADDRESS);
	NativeBlockAbi::emitRamMask(c, result, result, RAM_RECORD_WORD_MASK);
	sljit_emit_op1(c, SLJIT_MOV32, result, 0, NativeBlockAbi::ramOperand(c, result, result), 0);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, result, 0, result, 0);
}

inline void emitClosureCaptureCount(sljit_compiler* c, sljit_s32 hostRecord, sljit_s32 result, sljit_s32 high) {
	sljit_emit_op1(c, SLJIT_MOV32, result, 0, SLJIT_MEM1(hostRecord), GC_RECORD_LINK);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, result, 0, result, 0);
	sljit_emit_op2(c, SLJIT_LSHR32, result, 0, result, 0, SLJIT_IMM, GC_GRAY_INDEX_BITS);
	sljit_emit_op1(c, SLJIT_MOV_U8, high, 0, SLJIT_MEM1(hostRecord), CLOSURE_COUNT_HIGH_BYTE);
	sljit_emit_op2(c, SLJIT_AND32, high, 0, high, 0, SLJIT_IMM, 0x7f);
	sljit_emit_op2(c, SLJIT_SHL32, high, 0, high, 0, SLJIT_IMM, CLOSURE_COUNT_LOW_BITS);
	sljit_emit_op2(c, SLJIT_OR32, result, 0, result, 0, high, 0);
}

} // namespace bmsx
