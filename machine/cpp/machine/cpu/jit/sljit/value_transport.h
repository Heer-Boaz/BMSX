#pragma once

#include "machine/cpu/value.h"
#include "sljitLir.h"

namespace bmsx {
// Helpers and table storage use complete Values. VM register windows and
// register/cache operands keep separate payload and tag lanes.
inline void emitValueTransportStore(
	sljit_compiler* compiler, sljit_s32 base, sljit_sw offset, sljit_s32 word, sljit_s32 tag) {
	sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(base), offset + VALUE_LOW_WORD_BYTE_OFFSET, word, 0);
	sljit_emit_op1(compiler, SLJIT_MOV32, SLJIT_MEM1(base), offset + VALUE_HEADER_BYTE_OFFSET, tag, 0);
}
inline void emitValueTransportLoad(
	sljit_compiler* compiler, sljit_s32 base, sljit_sw offset, sljit_s32 word, sljit_s32 tag) {
	sljit_emit_op1(compiler, SLJIT_MOV32, word, 0, SLJIT_MEM1(base), offset + VALUE_LOW_WORD_BYTE_OFFSET);
	sljit_emit_op1(compiler, SLJIT_MOV32, tag, 0, SLJIT_MEM1(base), offset + VALUE_HEADER_BYTE_OFFSET);
}
} // namespace bmsx
