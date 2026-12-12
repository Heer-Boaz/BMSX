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

inline constexpr size_t OPCODE_COUNT = 62U;

// Branch operations carry a successor-relative target in the compiler IR.
constexpr bool opcodeHasBranchTarget(OpCode op) {
	return op == OpCode::JMP || op == OpCode::JMPIF || op == OpCode::JMPIFNOT
		|| op == OpCode::ISNEXT || op == OpCode::FORPREP || op == OpCode::FORLOOP || op == OpCode::ITERL;
}

// The base prices include a uniform cycle allowance for instruction supply.
// Every executable encoding of an operation (bytecode.h) shares its price.
// Kept constexpr in this header so BC_CYCLES (bytecode.h) can be computed at
// compile time and charged as immediates by the interpreter.
inline constexpr std::array<uint8_t, OPCODE_COUNT> BASE_CYCLES{
	1u, // MOV
	1u, // LOADK
	1u, // LOADNIL
	2u, // LOAD_MEM_D
	1u, // TBC
	2u, // KBOOL
	32u, // SETLIST
	30u, // ITERN
	1u, // KSMI
	2u, // STORE_MEM_D
	1u, // ISNEXT
	8u, // GETT
	16u, // SETT
	160u, // NEWT
	2u, // ADD
	2u, // SUB
	2u, // MUL
	6u, // DIV
	6u, // MOD
	6u, // FLOORDIV
	24u, // POW
	2u, // BAND
	2u, // BOR
	2u, // BXOR
	2u, // SHL
	2u, // SHR
	120u, // CONCAT
	160u, // CONCATN
	2u, // UNM
	2u, // NOT
	8u, // LEN
	2u, // BNOT
	2u, // EQ
	2u, // LT
	2u, // LE
	1u, // MFC0
	1u, // MTC0
	2u, // JMP
	2u, // JMPIF
	2u, // JMPIFNOT
	120u, // CLOSURE
	3u, // GETUP
	8u, // SETUP
	12u, // VARARG
	12u, // CALL
	12u, // RET
	2u, // STORE_MEM_WORDS
	1u, // RFE
	1u, // LOADKR
	4u, // FORPREP
	3u, // FORLOOP
	2u, // GETGL
	3u, // SETGL
	8u, // GETI
	16u, // SETI
	8u, // GETFIELD
	16u, // SETFIELD
	8u, // SELF
	1u, // HALT
	187u, // TDUP
	2u, // ERRNNIL
	2u, // ITERL
};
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
