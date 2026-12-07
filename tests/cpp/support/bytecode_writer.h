#pragma once

#include "spec/blua32/bytecode.h"

#include <algorithm>
#include <span>

namespace bmsx {

// Test code is written as executable Bc words, the same format the linker emits.
inline void writeABC(std::span<uint8_t> code, int index, Bc bc, uint32_t a, uint32_t b, uint32_t c) {
	writeInstructionWord(code, index, instructionABC(static_cast<uint32_t>(bc), a, b, c));
}

inline void writeAD(std::span<uint8_t> code, int index, Bc bc, uint32_t a, uint32_t d) {
	writeInstructionWord(code, index, instructionAD(static_cast<uint32_t>(bc), a, d));
}

inline void writeAJ(std::span<uint8_t> code, int index, Bc bc, uint32_t a, int j) {
	writeInstructionWord(code, index, instructionAJ(static_cast<uint32_t>(bc), a, j));
}

inline void writeASD(std::span<uint8_t> code, int index, Bc bc, uint32_t a, int sd) {
	writeInstructionWord(code, index, instructionASD(static_cast<uint32_t>(bc), a, sd));
}

// The variant of a semantic operation in an operand-kind family
// (BC_ARITH_FIRST_* or BC_COMPARE_FIRST_*).
inline Bc arithmeticBc(uint8_t first, OpCode op) {
	const auto at = std::find(BC_ARITH_OPERATIONS.begin(), BC_ARITH_OPERATIONS.end(), op);
	return static_cast<Bc>(first + (at - BC_ARITH_OPERATIONS.begin()));
}

inline Bc comparisonBc(uint8_t first, OpCode op, bool expected) {
	const uint8_t pair = op == OpCode::EQ ? 0u : op == OpCode::LT ? 2u : 4u;
	return static_cast<Bc>(first + pair + (expected ? 0u : 1u));
}

inline Bc loadBc(uint8_t kind) { return static_cast<Bc>(BC_LOAD_FIRST + kind); }
inline Bc storeBc(uint8_t kind) { return static_cast<Bc>(BC_STORE_FIRST + kind); }

} // namespace bmsx
