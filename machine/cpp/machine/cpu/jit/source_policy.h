#pragma once

#include <array>
#include <cstddef>

#include "machine/cpu/decoded_instruction.h"
#include "spec/blua32/cop0.h"

namespace bmsx {

// Guest control-flow and opcode admission for instruction-source discovery.
// The decoder owns the ISA. Its two semantic fault selectors execute too;
// dispatch modes (instrumentation, fusion and heat) are not instructions.
inline constexpr bool nativeSourceOpcode(u8 op) {
	return op < OPCODE_COUNT || op == u8(DecodedDispatchOp::InvalidImageOperand) || op == u8(DecodedDispatchOp::ReservedInstruction);
}

// Source discovery already ends the run at these instructions. Feed their
// successor if the ordinary CPU can return there.
inline constexpr bool nativeBlockHasTerminalContinuation(u8 op, int field) {
	switch (static_cast<OpCode>(op)) {
		case OpCode::NEWT: case OpCode::SETLIST: case OpCode::CONCAT: case OpCode::CONCATN:
		case OpCode::CLOSURE: case OpCode::CALL:
			return true;
		case OpCode::MTC0: return field == COP0_STATUS;
		default: return false;
	}
}

inline constexpr bool nativeComparisonPairsJump(const DecodedInstruction& skipped) {
	return skipped.op == static_cast<u8>(OpCode::JMP) && skipped.a == 0
		&& skipped.dispatchOp != static_cast<u8>(DecodedDispatchOp::Observe);
}

inline constexpr bool nativeBlockCanSkip(u8 op) {
	return op == static_cast<u8>(OpCode::EQ) || op == static_cast<u8>(OpCode::LT)
		|| op == static_cast<u8>(OpCode::LE) || op == static_cast<u8>(OpCode::ITERN);
}

inline constexpr auto NATIVE_BLOCK_BOUNDARY_OPS = [] {
	// Decoded dispatch opcodes are bytes, including the internal pseudo-ops.
	std::array<bool, 256> boundaries{};
	for (const auto op : {OpCode::WIDE, OpCode::FORPREP, OpCode::JMP, OpCode::JMPIF, OpCode::JMPIFNOT, OpCode::ISNEXT, OpCode::FORLOOP, OpCode::HALT,
		OpCode::CALL, OpCode::RET, OpCode::NEWT, OpCode::SETLIST, OpCode::CLOSURE, OpCode::CONCAT, OpCode::CONCATN,
		OpCode::RFE, OpCode::EQ, OpCode::LT, OpCode::LE, OpCode::ITERN}) {
		boundaries[static_cast<u8>(op)] = true;
	}
	boundaries[u8(DecodedDispatchOp::InvalidImageOperand)] = boundaries[u8(DecodedDispatchOp::ReservedInstruction)] = true;
	return boundaries;
}();

inline constexpr bool nativeBlockEndsBlock(u8 op, int field) {
	return NATIVE_BLOCK_BOUNDARY_OPS[op]
		|| (op == static_cast<u8>(OpCode::MTC0) && (field == COP0_STATUS || field == COP0_EXEC || !cop0FieldImplemented(field)));
}

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
inline constexpr u8 nativeWarmDispatch(const DecodedInstruction& row) {
	return static_cast<u8>(nativeBlockEndsBlock(row.op, row.b)
		? DecodedDispatchOp::NativeWarmBoundary : DecodedDispatchOp::NativeWarm);
}

inline constexpr bool isNativeWarmDispatch(u8 dispatch) {
	return dispatch == static_cast<u8>(DecodedDispatchOp::NativeWarm)
		|| dispatch == static_cast<u8>(DecodedDispatchOp::NativeWarmBoundary);
}
#endif

} // namespace bmsx
