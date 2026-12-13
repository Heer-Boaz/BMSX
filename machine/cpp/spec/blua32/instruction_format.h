#pragma once

#include <cstdint>
#include <span>

namespace bmsx {

// One fixed 32-bit instruction word, laid out like LuaJIT's lj_bc.h:
//   | B(8) | C(8) | A(8) | OP(8) |   format ABC
//   |    D(16)    | A(8) | OP(8) |   format AD
// A jump stores J biased by INSTRUCTION_JUMP_BIAS in D, counted in words
// from the successor instruction.
constexpr int INSTRUCTION_BYTES = 4;

constexpr uint32_t MAX_INSTRUCTION_A = 0xffu;
constexpr uint32_t MAX_INSTRUCTION_B = 0xffu;
constexpr uint32_t MAX_INSTRUCTION_C = 0xffu;
constexpr uint32_t MAX_INSTRUCTION_D = 0xffffu;
constexpr int INSTRUCTION_JUMP_BIAS = 0x8000;
constexpr int MIN_INSTRUCTION_J = -INSTRUCTION_JUMP_BIAS;
constexpr int MAX_INSTRUCTION_J = static_cast<int>(MAX_INSTRUCTION_D) - INSTRUCTION_JUMP_BIAS;
constexpr int MIN_INSTRUCTION_SD = -0x8000;
constexpr int MAX_INSTRUCTION_SD = 0x7fff;
// LJ_MAX_SLOTS: register operands and frame sizes stay below NO_REG.
constexpr uint32_t MAX_FUNCTION_SLOTS = 250u;
// A frame link holds a resume position inside a function in 14 bits
// (machine/cpu/frames/call_state.h); a longer function is rejected when compiled
// and when its image is loaded.
constexpr uint32_t MAX_FUNCTION_INSTRUCTIONS = 1u << 14;
// Constants a C/B operand can name directly; LOADK reaches the rest through D.
constexpr uint32_t MAX_SHORT_CONSTANT = MAX_INSTRUCTION_C;

constexpr uint8_t instructionOp(uint32_t word) { return static_cast<uint8_t>(word); }
constexpr uint32_t instructionA(uint32_t word) { return (word >> 8) & 0xffu; }
constexpr uint32_t instructionB(uint32_t word) { return word >> 24; }
constexpr uint32_t instructionC(uint32_t word) { return (word >> 16) & 0xffu; }
constexpr uint32_t instructionD(uint32_t word) { return word >> 16; }
constexpr int instructionJ(uint32_t word) { return static_cast<int>(word >> 16) - INSTRUCTION_JUMP_BIAS; }
constexpr int instructionSD(uint32_t word) { return static_cast<int16_t>(word >> 16); }

constexpr uint32_t instructionABC(uint32_t op, uint32_t a, uint32_t b, uint32_t c) {
	return op | (a << 8) | (c << 16) | (b << 24);
}

constexpr uint32_t instructionAD(uint32_t op, uint32_t a, uint32_t d) {
	return op | (a << 8) | (d << 16);
}

constexpr uint32_t instructionAJ(uint32_t op, uint32_t a, int j) {
	return instructionAD(op, a, static_cast<uint32_t>(j + INSTRUCTION_JUMP_BIAS));
}

constexpr uint32_t instructionASD(uint32_t op, uint32_t a, int sd) {
	return instructionAD(op, a, static_cast<uint32_t>(sd) & 0xffffu);
}

// Absolute guest PC of a J operand at pc.
constexpr uint32_t instructionJumpTarget(uint32_t pc, uint32_t word) {
	return pc + static_cast<uint32_t>((1 + instructionJ(word)) * INSTRUCTION_BYTES);
}

void writeInstructionWord(std::span<uint8_t> code, int index, uint32_t word);
uint32_t readInstructionWord(std::span<const uint8_t> code, int index);

} // namespace bmsx
