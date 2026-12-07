#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

namespace bmsx {

enum class ValueMoveKind : uint32_t { Copy = 0, FloatBits = 1, FloatFromBits = 2 };

// Semantic operations: the compiler IR and the native compiler's operand model.
// Decoded value references name a register when nonnegative and an image
// constant -1-x when negative. bytecode.h owns the executable encoding.
enum class OpCode : uint8_t {
#define OP(name) name,
#include "spec/blua32/opcode_list.inl"
#undef OP
};

inline constexpr size_t OPCODE_COUNT = 59U;

// Branch operations carry a successor-relative target in the compiler IR.
constexpr bool opcodeHasBranchTarget(OpCode op) {
	return op == OpCode::JMP || op == OpCode::JMPIF || op == OpCode::JMPIFNOT
		|| op == OpCode::ISNEXT || op == OpCode::FORPREP || op == OpCode::FORLOOP;
}

extern const std::array<uint8_t, OPCODE_COUNT> BASE_CYCLES;
// Scalar register operands only; register/count ranges are interpreted by their operation.
inline constexpr uint8_t REGISTER_OPERAND_A = 1u;
inline constexpr uint8_t REGISTER_OPERAND_B = 2u;
inline constexpr uint8_t REGISTER_OPERAND_C = 4u;
extern const std::array<uint8_t, OPCODE_COUNT> OPCODE_SCALAR_REGISTER_READS;
extern const std::array<uint8_t, OPCODE_COUNT> OPCODE_WRITES_REGISTER_A;

inline constexpr int encodeFixedValueCount(int count) { return count + 1; }

inline constexpr int decodeValueCount(int operand, int openCount) {
	return operand == 0 ? openCount : operand - 1;
}

} // namespace bmsx
