#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

#include "spec/blua32/instruction_format.h"
#include "spec/blua32/memory_access_kind.h"
#include "spec/blua32/opcode.h"

namespace bmsx {

// Executable BLua32 opcodes. As in LuaJIT (lj_bc.h), operand kinds are part
// of the opcode: a handler never tests a register/constant selector.
// K operands are function-local constant indices: constPool[constantBase + k].
// Arithmetic and comparison variants are kind-major: VK, KV, VV.
enum class Bc : uint8_t {
#define BC(name) name,
#include "spec/blua32/bytecode_list.inl"
#undef BC
};

inline constexpr size_t BC_COUNT = static_cast<size_t>(Bc::HALT) + 1u;
inline constexpr uint8_t BC_ARITH_FIRST_VK = static_cast<uint8_t>(Bc::ADDVK);
inline constexpr uint8_t BC_ARITH_FIRST_KV = static_cast<uint8_t>(Bc::ADDKV);
inline constexpr uint8_t BC_ARITH_FIRST_VV = static_cast<uint8_t>(Bc::ADDVV);
inline constexpr uint8_t BC_ARITH_COUNT = BC_ARITH_FIRST_KV - BC_ARITH_FIRST_VK;
inline constexpr uint8_t BC_COMPARE_FIRST_VK = static_cast<uint8_t>(Bc::EQVK);
inline constexpr uint8_t BC_COMPARE_FIRST_KV = static_cast<uint8_t>(Bc::EQKV);
inline constexpr uint8_t BC_COMPARE_FIRST_VV = static_cast<uint8_t>(Bc::EQVV);
inline constexpr uint8_t BC_COMPARE_COUNT = BC_COMPARE_FIRST_KV - BC_COMPARE_FIRST_VK;
inline constexpr uint8_t BC_LOAD_FIRST = static_cast<uint8_t>(Bc::LDW);
inline constexpr uint8_t BC_STORE_FIRST = static_cast<uint8_t>(Bc::STW);
inline constexpr uint8_t BC_MEMORY_KIND_COUNT = 6u;

enum class BcFormat : uint8_t { ABC, AD, AJ, ASD };

inline constexpr std::array<OpCode, BC_ARITH_COUNT> BC_ARITH_OPERATIONS{
	OpCode::ADD, OpCode::SUB, OpCode::MUL, OpCode::DIV, OpCode::MOD, OpCode::FLOORDIV, OpCode::POW,
	OpCode::BAND, OpCode::BOR, OpCode::BXOR, OpCode::SHL, OpCode::SHR,
};
// Comparisons in variant order: (operation, skip-next-unless value).
inline constexpr std::array<OpCode, BC_COMPARE_COUNT> BC_COMPARE_OPERATIONS{
	OpCode::EQ, OpCode::EQ, OpCode::LT, OpCode::LT, OpCode::LE, OpCode::LE,
};
inline constexpr std::array<uint8_t, BC_COMPARE_COUNT> BC_COMPARE_EXPECTED{1u, 0u, 1u, 0u, 1u, 0u};
inline constexpr std::array<MemoryAccessKind, BC_MEMORY_KIND_COUNT> BC_MEMORY_KINDS{
	MemoryAccessKind::Word, MemoryAccessKind::U8, MemoryAccessKind::U16LE,
	MemoryAccessKind::U32LE, MemoryAccessKind::F32LE, MemoryAccessKind::F64LE,
};

// Semantic operation and word format of each executable opcode.
extern const std::array<OpCode, BC_COUNT> BC_OPERATION;
extern const std::array<BcFormat, BC_COUNT> BC_FORMAT;
// Issue tariff of each executable opcode: its operation's price.
extern const std::array<uint8_t, BC_COUNT> BC_CYCLES;

constexpr bool bcHasJump(uint8_t bc) {
	return bc == static_cast<uint8_t>(Bc::JMP) || bc == static_cast<uint8_t>(Bc::JMPIF)
		|| bc == static_cast<uint8_t>(Bc::JMPIFNOT) || bc == static_cast<uint8_t>(Bc::FORPREP)
		|| bc == static_cast<uint8_t>(Bc::FORLOOP) || bc == static_cast<uint8_t>(Bc::ISNEXT);
}

// Comparisons and ITERN skip their successor when taken.
constexpr bool bcSkipsNext(uint8_t bc) {
	return bc == static_cast<uint8_t>(Bc::ITERN)
		|| (bc >= BC_COMPARE_FIRST_VK && bc < BC_COMPARE_FIRST_VV + BC_COMPARE_COUNT);
}

// Operations that never continue at their successor.
constexpr bool bcEndsFlow(uint8_t bc) {
	return bc == static_cast<uint8_t>(Bc::JMP) || bc == static_cast<uint8_t>(Bc::RET)
		|| bc == static_cast<uint8_t>(Bc::RFE);
}

// One instruction in the semantic operand model of opcode.h. Constants are
// image constant indices: RK operands -1-index, LOADK/GETFIELD/SELF/SETFIELD
// key operands the index itself. Jumps carry their absolute target PC in bx.
struct DecodedOperation {
	OpCode op;
	int a, b, c;
	uint32_t bx;
};

DecodedOperation decodeOperation(uint32_t word, uint32_t pc, uint32_t constantBase);

} // namespace bmsx
