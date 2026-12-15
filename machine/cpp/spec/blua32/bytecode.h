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
constexpr bool bcComparisonExpected(uint8_t bc) {
	return BC_COMPARE_EXPECTED[(bc - BC_COMPARE_FIRST_VK) % BC_COMPARE_COUNT];
}
inline constexpr std::array<MemoryAccessKind, BC_MEMORY_KIND_COUNT> BC_MEMORY_KINDS{
	MemoryAccessKind::Word, MemoryAccessKind::U8, MemoryAccessKind::U16LE,
	MemoryAccessKind::U32LE, MemoryAccessKind::F32LE, MemoryAccessKind::F64LE,
};

// Semantic operation, word format and issue tariff of each executable
// opcode: its operation's price, plus the F64 transfer surcharge.
namespace detail {

struct BytecodeRows {
	std::array<OpCode, BC_COUNT> operation{};
	std::array<BcFormat, BC_COUNT> format{};
	std::array<uint8_t, BC_COUNT> cycles{};
};

constexpr BytecodeRows makeRows() {
	BytecodeRows rows;
	const auto row = [&](Bc bc, OpCode op, BcFormat format) {
		rows.operation[static_cast<size_t>(bc)] = op;
		rows.format[static_cast<size_t>(bc)] = format;
	};
	row(Bc::MOV, OpCode::MOV, BcFormat::AD);
	row(Bc::MOVFI, OpCode::MOV, BcFormat::AD);
	row(Bc::MOVIF, OpCode::MOV, BcFormat::AD);
	row(Bc::LOADK, OpCode::LOADK, BcFormat::AD);
	row(Bc::KSMI, OpCode::KSMI, BcFormat::ASD);
	row(Bc::KBOOL, OpCode::KBOOL, BcFormat::AD);
	row(Bc::LOADNIL, OpCode::LOADNIL, BcFormat::AD);
	row(Bc::LOADKR, OpCode::LOADKR, BcFormat::AD);
	row(Bc::GETGL, OpCode::GETGL, BcFormat::AD);
	row(Bc::SETGL, OpCode::SETGL, BcFormat::AD);
	row(Bc::GETSGL, OpCode::GETGL, BcFormat::AD);
	row(Bc::SETSGL, OpCode::SETGL, BcFormat::AD);
	row(Bc::GETUP, OpCode::GETUP, BcFormat::AD);
	row(Bc::SETUP, OpCode::SETUP, BcFormat::AD);
	row(Bc::GETT, OpCode::GETT, BcFormat::ABC);
	row(Bc::GETFIELD, OpCode::GETFIELD, BcFormat::ABC);
	row(Bc::GETI, OpCode::GETI, BcFormat::ABC);
	row(Bc::SELF, OpCode::SELF, BcFormat::ABC);
	row(Bc::SETT, OpCode::SETT, BcFormat::ABC);
	row(Bc::SETTK, OpCode::SETT, BcFormat::ABC);
	row(Bc::SETFIELD, OpCode::SETFIELD, BcFormat::ABC);
	row(Bc::SETFIELDK, OpCode::SETFIELD, BcFormat::ABC);
	row(Bc::SETI, OpCode::SETI, BcFormat::ABC);
	row(Bc::SETIK, OpCode::SETI, BcFormat::ABC);
	row(Bc::NEWT, OpCode::NEWT, BcFormat::ABC);
	row(Bc::TDUP, OpCode::TDUP, BcFormat::AD);
	row(Bc::SETLIST, OpCode::SETLIST, BcFormat::AD);
	for (uint8_t i = 0; i < BC_ARITH_COUNT; ++i) {
		row(static_cast<Bc>(BC_ARITH_FIRST_VK + i), BC_ARITH_OPERATIONS[i], BcFormat::ABC);
		row(static_cast<Bc>(BC_ARITH_FIRST_KV + i), BC_ARITH_OPERATIONS[i], BcFormat::ABC);
		row(static_cast<Bc>(BC_ARITH_FIRST_VV + i), BC_ARITH_OPERATIONS[i], BcFormat::ABC);
	}
	row(Bc::UNM, OpCode::UNM, BcFormat::AD);
	row(Bc::NOT, OpCode::NOT, BcFormat::AD);
	row(Bc::LEN, OpCode::LEN, BcFormat::AD);
	row(Bc::BNOT, OpCode::BNOT, BcFormat::AD);
	row(Bc::CONCAT, OpCode::CONCAT, BcFormat::ABC);
	row(Bc::CONCATN, OpCode::CONCATN, BcFormat::ABC);
	for (uint8_t i = 0; i < BC_COMPARE_COUNT; ++i) {
		row(static_cast<Bc>(BC_COMPARE_FIRST_VK + i), BC_COMPARE_OPERATIONS[i], BcFormat::ABC);
		row(static_cast<Bc>(BC_COMPARE_FIRST_KV + i), BC_COMPARE_OPERATIONS[i], BcFormat::ABC);
		row(static_cast<Bc>(BC_COMPARE_FIRST_VV + i), BC_COMPARE_OPERATIONS[i], BcFormat::ABC);
	}
	row(Bc::JMP, OpCode::JMP, BcFormat::AJ);
	row(Bc::UCLO, OpCode::UCLO, BcFormat::AJ);
	row(Bc::JMPIF, OpCode::JMPIF, BcFormat::AJ);
	row(Bc::JMPIFNOT, OpCode::JMPIFNOT, BcFormat::AJ);
	row(Bc::FORPREP, OpCode::FORPREP, BcFormat::AJ);
	row(Bc::FORLOOP, OpCode::FORLOOP, BcFormat::AJ);
	row(Bc::ISNEXT, OpCode::ISNEXT, BcFormat::AJ);
	row(Bc::ITERN, OpCode::ITERN, BcFormat::ABC);
	row(Bc::ITERL, OpCode::ITERL, BcFormat::AJ);
	row(Bc::CALL, OpCode::CALL, BcFormat::ABC);
	row(Bc::CALLT, OpCode::CALLT, BcFormat::ABC);
	row(Bc::RET, OpCode::RET, BcFormat::AD);
	row(Bc::VARARG, OpCode::VARARG, BcFormat::AD);
	row(Bc::TBC, OpCode::TBC, BcFormat::AD);
	row(Bc::ERRNNIL, OpCode::ERRNNIL, BcFormat::AD);
	row(Bc::CLOSURE, OpCode::CLOSURE, BcFormat::AD);
	row(Bc::CLOSUREREG, OpCode::CLOSURE, BcFormat::AD);
	for (uint8_t i = 0; i < BC_MEMORY_KIND_COUNT; ++i) {
		row(static_cast<Bc>(BC_LOAD_FIRST + i), OpCode::LOAD_MEM_D, BcFormat::ABC);
		row(static_cast<Bc>(BC_STORE_FIRST + i), OpCode::STORE_MEM_D, BcFormat::ABC);
	}
	row(Bc::STWORDS, OpCode::STORE_MEM_WORDS, BcFormat::ABC);
	row(Bc::MFC0, OpCode::MFC0, BcFormat::AD);
	row(Bc::MTC0, OpCode::MTC0, BcFormat::AD);
	row(Bc::RFE, OpCode::RFE, BcFormat::AD);
	row(Bc::ABS, OpCode::ABS, BcFormat::AD);
	row(Bc::FLOOR, OpCode::FLOOR, BcFormat::AD);
	row(Bc::CEIL, OpCode::CEIL, BcFormat::AD);
	row(Bc::ROUND, OpCode::ROUND, BcFormat::AD);
	row(Bc::HALT, OpCode::HALT, BcFormat::AD);
	return rows;
}

inline constexpr BytecodeRows BC_ROWS = makeRows();

constexpr std::array<uint8_t, BC_COUNT> makeCycles() {
	std::array<uint8_t, BC_COUNT> cycles{};
	for (size_t bc = 0; bc < BC_COUNT; ++bc) cycles[bc] = BASE_CYCLES[static_cast<size_t>(BC_ROWS.operation[bc])];
	cycles[static_cast<size_t>(Bc::LDF64)] += F64_ACCESS_EXTRA_CYCLES;
	cycles[static_cast<size_t>(Bc::STF64)] += F64_ACCESS_EXTRA_CYCLES;
	return cycles;
}

} // namespace detail

inline constexpr std::array<OpCode, BC_COUNT> BC_OPERATION = detail::BC_ROWS.operation;
inline constexpr std::array<BcFormat, BC_COUNT> BC_FORMAT = detail::BC_ROWS.format;
// Issue tariff per executable opcode. This table is constexpr and lives in
// the header ON PURPOSE: the scalar interpreter charges it at each handler
// label as BC_CYCLES[Bc::X] (interpreter/dispatch.cpp DISPATCH_CHARGE), which only folds to an
// immediate operand when the table is a compile-time constant visible in that
// translation unit. Moving it back into a .cpp (an extern array) turns every
// charge into a table load on the hot path.
inline constexpr std::array<uint8_t, BC_COUNT> BC_CYCLES = detail::makeCycles();

constexpr bool bcHasJump(uint8_t bc) {
	return bc == static_cast<uint8_t>(Bc::JMP) || bc == static_cast<uint8_t>(Bc::UCLO) || bc == static_cast<uint8_t>(Bc::JMPIF)
		|| bc == static_cast<uint8_t>(Bc::JMPIFNOT) || bc == static_cast<uint8_t>(Bc::FORPREP)
		|| bc == static_cast<uint8_t>(Bc::FORLOOP) || bc == static_cast<uint8_t>(Bc::ISNEXT)
		|| bc == static_cast<uint8_t>(Bc::ITERL);
}

// Comparisons skip their successor when taken.
constexpr bool bcSkipsNext(uint8_t bc) {
	return bc >= BC_COMPARE_FIRST_VK && bc < BC_COMPARE_FIRST_VV + BC_COMPARE_COUNT;
}

// Operations that can terminate a function. A suspending C tail call can still have a resume RETURN.
constexpr bool bcEndsFlow(uint8_t bc) {
	return bc == static_cast<uint8_t>(Bc::JMP) || bc == static_cast<uint8_t>(Bc::UCLO) || bc == static_cast<uint8_t>(Bc::ISNEXT)
		|| bc == static_cast<uint8_t>(Bc::CALLT) || bc == static_cast<uint8_t>(Bc::RET) || bc == static_cast<uint8_t>(Bc::RFE);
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
