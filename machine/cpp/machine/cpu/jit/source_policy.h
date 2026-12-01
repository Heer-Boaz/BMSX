#pragma once

#include <array>
#include <cstddef>

#include "machine/cpu/decoded_instruction.h"
#include "spec/blua32/cop0.h"

namespace bmsx {

// Guest control-flow and opcode admission for instruction-source discovery.
inline constexpr bool nativeBlockSupports(u8 op) {
	switch (static_cast<OpCode>(op)) {
		case OpCode::MOV:
		case OpCode::MFC0:
		case OpCode::MTC0:
		case OpCode::SVC:
		case OpCode::RFE:
		case OpCode::LOADK:
		case OpCode::LOADKR:
		case OpCode::LOADNIL:
		case OpCode::KNIL:
		case OpCode::KFALSE:
		case OpCode::KTRUE:
		case OpCode::K0:
		case OpCode::K1:
		case OpCode::KSMI:
		case OpCode::ADD:
		case OpCode::SUB:
		case OpCode::MUL:
		case OpCode::MOD:
		case OpCode::FLOORDIV: case OpCode::UDIV: case OpCode::UMOD: case OpCode::MULHU: case OpCode::UTOF: case OpCode::FTOU:
		case OpCode::FADD: case OpCode::FSUB: case OpCode::FMUL: case OpCode::FDIV: case OpCode::FNEG: case OpCode::ITOF: case OpCode::FTOI:

		case OpCode::BAND:
		case OpCode::BOR:
		case OpCode::BXOR:
		case OpCode::SHL:
		case OpCode::SHR:
		case OpCode::BNOT:
		case OpCode::JMP:
		case OpCode::JAL:
		case OpCode::JREG:
		case OpCode::IEQ: case OpCode::ILT: case OpCode::ILE: case OpCode::LTU: case OpCode::LEU:
		case OpCode::FEQ: case OpCode::FLT: case OpCode::FLE:
		case OpCode::HALT:
		case OpCode::LOAD_PAIR: case OpCode::STORE_PAIR:
		case OpCode::LOAD_MEM:
		case OpCode::LOAD_MEM_D:
		case OpCode::STORE_MEM:
		case OpCode::STORE_MEM_D:
		case OpCode::STORE_MEM_WORDS:
		case OpCode::STORE_MEM_WORDS_D:
			return true;
		default:
			return false;
	}
}

// Source discovery already ends the run at these instructions. Feed their
// successor if the ordinary CPU can return there.
inline constexpr bool nativeBlockHasTerminalContinuation(u8 op, int field, int format) {
	switch (static_cast<OpCode>(op)) {
		case OpCode::STORE_MEM_WORDS: case OpCode::STORE_MEM_WORDS_D:
		case OpCode::SVC:
			return true;
		case OpCode::MOV: return format == static_cast<int>(ValueMoveKind::SetBase) || format == static_cast<int>(ValueMoveKind::AddBase);
		case OpCode::MTC0: return field == COP0_STATUS || field == COP0_RAM_END
			|| field == COP0_STRING_INDEX_TABLE;
		default: return false;
	}
}

inline constexpr bool nativeComparisonPairsJump(const DecodedInstruction& skipped) {
	return skipped.op == static_cast<u8>(OpCode::JMP)
		&& skipped.dispatchOp != static_cast<u8>(DecodedDispatchOp::Observe);
}

inline constexpr bool nativeBlockCanSkip(u8 op) {
	return opcodeCanSkip(static_cast<OpCode>(op));
}

inline constexpr auto NATIVE_BLOCK_BOUNDARY_OPS = [] {
	// Decoded dispatch opcodes are bytes, including the internal pseudo-ops.
	std::array<bool, 256> boundaries{};
	for (const auto op : {OpCode::JMP, OpCode::JAL, OpCode::JREG, OpCode::HALT,
		OpCode::SVC,
		OpCode::STORE_MEM_WORDS, OpCode::STORE_MEM_WORDS_D, OpCode::RFE, OpCode::IEQ, OpCode::ILT, OpCode::ILE, OpCode::LTU, OpCode::LEU, OpCode::FEQ, OpCode::FLT, OpCode::FLE}) {
		boundaries[static_cast<u8>(op)] = true;
	}
	return boundaries;
}();

inline constexpr bool nativeBlockEndsBlock(u8 op, int field, int format) {
	return NATIVE_BLOCK_BOUNDARY_OPS[op]
		|| (op == static_cast<u8>(OpCode::MOV) && (format == static_cast<int>(ValueMoveKind::SetBase) || format == static_cast<int>(ValueMoveKind::AddBase)))
		|| (op == static_cast<u8>(OpCode::MTC0) && (cop0WriteRetiresControl(field) || !cop0FieldImplemented(field)));
}

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
inline constexpr u8 nativeWarmDispatch(const DecodedInstruction& row) {
	return static_cast<u8>(nativeBlockEndsBlock(row.op, row.b, row.c)
		? DecodedDispatchOp::NativeWarmBoundary : DecodedDispatchOp::NativeWarm);
}

inline constexpr bool isNativeWarmDispatch(u8 dispatch) {
	return dispatch == static_cast<u8>(DecodedDispatchOp::NativeWarm)
		|| dispatch == static_cast<u8>(DecodedDispatchOp::NativeWarmBoundary);
}
#endif

inline bool nativeSourceCanEmit(const DecodedInstruction& instruction) {

	switch (static_cast<OpCode>(instruction.op)) {
		case OpCode::MFC0: return instruction.b != COP0_EVENT_CYCLES;
		case OpCode::MOV: return !isReservedValueMoveKind(static_cast<u32>(instruction.c));
		default: return nativeBlockSupports(instruction.op);
	}
}

} // namespace bmsx
