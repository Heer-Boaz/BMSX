#pragma once

#include <array>
#include <cstddef>

#include "machine/cpu/jit/native_instruction.h"
#include "spec/blua32/cop0.h"

namespace bmsx {

// Guest control-flow and opcode admission for instruction-source discovery.
// The decoder owns the ISA. Its two semantic fault selectors execute too;
// dispatch modes (instrumentation, fusion and heat) are not instructions.
inline constexpr bool nativeSourceOpcode(u8 op) {
	return op < OPCODE_COUNT || op == u8(DispatchOp::InvalidImageOperand) || op == u8(DispatchOp::ReservedInstruction);
}

// Source discovery already ends the run at these instructions. Feed their
// successor if the ordinary CPU can return there.
inline constexpr bool nativeBlockHasTerminalContinuation(u8 op, int field) {
	switch (static_cast<OpCode>(op)) {
		case OpCode::NEWT: case OpCode::TDUP: case OpCode::SETLIST: case OpCode::CONCAT: case OpCode::CONCATN:
		case OpCode::CLOSURE: case OpCode::CALL:
			return true;
		case OpCode::MTC0: return field == COP0_STATUS;
		default: return false;
	}
}

inline constexpr bool nativeComparisonPairsJump(const NativeSourceInstruction& skipped) {
	return skipped.op == static_cast<u8>(OpCode::JMP) && skipped.a == 0;
}

inline constexpr bool nativeBlockCanSkip(u8 op) {
	return op == static_cast<u8>(OpCode::EQ) || op == static_cast<u8>(OpCode::LT)
		|| op == static_cast<u8>(OpCode::LE) || op == static_cast<u8>(OpCode::ITERN);
}

inline constexpr auto NATIVE_BLOCK_BOUNDARY_OPS = [] {
	// The semantic opcode and the two prepared fault selectors.
	std::array<bool, 256> boundaries{};
	for (const auto op : {OpCode::FORPREP, OpCode::JMP, OpCode::JMPIF, OpCode::JMPIFNOT, OpCode::ISNEXT, OpCode::FORLOOP, OpCode::HALT,
		OpCode::CALL, OpCode::RET, OpCode::NEWT, OpCode::TDUP, OpCode::SETLIST, OpCode::CLOSURE, OpCode::CONCAT, OpCode::CONCATN,
		OpCode::RFE, OpCode::EQ, OpCode::LT, OpCode::LE, OpCode::ITERN}) {
		boundaries[static_cast<u8>(op)] = true;
	}
	boundaries[u8(DispatchOp::InvalidImageOperand)] = boundaries[u8(DispatchOp::ReservedInstruction)] = true;
	return boundaries;
}();

inline constexpr bool nativeBlockEndsBlock(u8 op, int field) {
	return NATIVE_BLOCK_BOUNDARY_OPS[op]
		|| (op == static_cast<u8>(OpCode::MTC0) && (field == COP0_STATUS || field == COP0_EXEC || !cop0FieldImplemented(field)));
}

} // namespace bmsx
