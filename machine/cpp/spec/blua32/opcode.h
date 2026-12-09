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

inline constexpr size_t OPCODE_COUNT = 60U;

// Branch operations carry a successor-relative target in the compiler IR.
constexpr bool opcodeHasBranchTarget(OpCode op) {
	return op == OpCode::JMP || op == OpCode::JMPIF || op == OpCode::JMPIFNOT
		|| op == OpCode::ISNEXT || op == OpCode::FORPREP || op == OpCode::FORLOOP;
}

// The base prices include a uniform cycle allowance for instruction supply.
// Every executable encoding of an operation (bytecode.h) shares its price.
// Kept constexpr in this header so BC_CYCLES (bytecode.h) can be computed at
// compile time and charged as immediates by the interpreter.
inline constexpr std::array<uint8_t, OPCODE_COUNT> BASE_CYCLES{
	2u, // MOV
	2u, // LOADK
	2u, // LOADNIL
	3u, // LOAD_MEM_D
	2u, // TBC
	3u, // KBOOL
	32u, // SETLIST
	30u, // ITERN
	2u, // KSMI
	3u, // STORE_MEM_D
	2u, // ISNEXT
	10u, // GETT
	64u, // SETT
	160u, // NEWT
	4u, // ADD
	4u, // SUB
	4u, // MUL
	6u, // DIV
	6u, // MOD
	6u, // FLOORDIV
	24u, // POW
	4u, // BAND
	4u, // BOR
	4u, // BXOR
	4u, // SHL
	4u, // SHR
	120u, // CONCAT
	160u, // CONCATN
	4u, // UNM
	4u, // NOT
	23u, // LEN
	4u, // BNOT
	4u, // EQ
	4u, // LT
	4u, // LE
	2u, // MFC0
	2u, // MTC0
	3u, // JMP
	4u, // JMPIF
	4u, // JMPIFNOT
	120u, // CLOSURE
	5u, // GETUP
	9u, // SETUP
	12u, // VARARG
	16u, // CALL
	18u, // RET
	3u, // STORE_MEM_WORDS
	2u, // RFE
	2u, // LOADKR
	10u, // FORPREP
	5u, // FORLOOP
	4u, // GETGL
	5u, // SETGL
	8u, // GETI
	64u, // SETI
	8u, // GETFIELD
	64u, // SETFIELD
	9u, // SELF
	2u, // HALT
	187u, // TDUP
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
