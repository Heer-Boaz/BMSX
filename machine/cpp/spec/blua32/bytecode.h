#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

#include "spec/blua32/instruction_format.h"
#include "spec/blua32/memory_access_kind.h"
#include "spec/blua32/opcode.h"

namespace bmsx {

// BLua32 opcodes: LuaJIT's lj_bc.h BCDEF, in its order, plus the Lua 5.5 and
// hardware instructions LuaJIT has no counterpart for. Operand kinds are part
// of the opcode. A comparison and a unary test are always followed by a JMP that
// the handler itself takes or skips. A function's bc[0] is FUNCF or FUNCV.
//
// Constants are split as in GCproto: `str`, `func` and `tab` operands index
// the collectable constants below `k` (kgc), `num` operands the 8-byte Values
// from `k` upwards (kn). A kn entry is any non-collectable Value: a number, a
// ROM function, a builtin or a ROM table.
enum class Bc : uint8_t {
#define BC(name) name,
#include "spec/blua32/bytecode_list.inl"
#undef BC
};

inline constexpr size_t BC_COUNT = static_cast<size_t>(Bc::HALT) + 1u;
inline constexpr uint8_t BC_ARITH_COUNT = static_cast<uint8_t>(Bc::ADDNV) - static_cast<uint8_t>(Bc::ADDVN);
inline constexpr uint8_t BC_LOAD_FIRST = static_cast<uint8_t>(Bc::LDW);
inline constexpr uint8_t BC_STORE_FIRST = static_cast<uint8_t>(Bc::STW);
inline constexpr uint8_t BC_MEMORY_KIND_COUNT = 6u;

// lj_bc.h BCMode: what an operand field names.
enum class BcMode : uint8_t {
	none,
	dst,    // written register
	base,   // first register of a range, read and written
	var,    // read register
	rbase,  // first register of a read range
	uv,     // upvalue index
	lit,    // literal
	lits,   // signed literal
	pri,    // nil, false or true by ValueTag
	num,    // kn index
	str,    // kgc index of a String
	tab,    // kgc index of a static table record
	func,   // kgc index of a prototype
	jump,   // biased branch offset
};

// Arithmetic operators in variant order.
inline constexpr std::array<OpCode, BC_ARITH_COUNT> BC_ARITH_OPERATIONS{
	OpCode::ADD, OpCode::SUB, OpCode::MUL, OpCode::DIV, OpCode::MOD, OpCode::FLOORDIV,
};
// Memory access kinds in LD*/ST* variant order.
inline constexpr std::array<MemoryAccessKind, BC_MEMORY_KIND_COUNT> BC_MEMORY_KINDS{
	MemoryAccessKind::Word, MemoryAccessKind::U8, MemoryAccessKind::U16LE,
	MemoryAccessKind::U32LE, MemoryAccessKind::F32LE, MemoryAccessKind::F64LE,
};

namespace detail {

struct BytecodeRows {
	std::array<BcMode, BC_COUNT> modeA{};
	std::array<BcMode, BC_COUNT> modeB{};
	std::array<BcMode, BC_COUNT> modeCD{};
	std::array<uint8_t, BC_COUNT> cycles{};
};

constexpr BytecodeRows makeRows() {
	// The production toolchain (GCC 10) has no `using enum`.
	constexpr BcMode none = BcMode::none, dst = BcMode::dst, base = BcMode::base, var = BcMode::var,
		rbase = BcMode::rbase, uv = BcMode::uv, lit = BcMode::lit, lits = BcMode::lits, pri = BcMode::pri,
		num = BcMode::num, str = BcMode::str, tab = BcMode::tab, func = BcMode::func, jump = BcMode::jump;
	BytecodeRows rows;
	// A row with a B mode is format ABC, any other row format AD.
	const auto row = [&](Bc bc, BcMode a, BcMode b, BcMode cd, uint8_t price) {
		const size_t index = static_cast<size_t>(bc);
		rows.modeA[index] = a; rows.modeB[index] = b; rows.modeCD[index] = cd; rows.cycles[index] = price;
	};
	const auto price = [](OpCode op) { return BASE_CYCLES[static_cast<size_t>(op)]; };
	row(Bc::ISLT, var, none, var, price(OpCode::LT));
	row(Bc::ISGE, var, none, var, price(OpCode::LT));
	row(Bc::ISLE, var, none, var, price(OpCode::LE));
	row(Bc::ISGT, var, none, var, price(OpCode::LE));
	row(Bc::ISEQV, var, none, var, price(OpCode::EQ));
	row(Bc::ISNEV, var, none, var, price(OpCode::EQ));
	row(Bc::ISEQS, var, none, str, price(OpCode::EQ));
	row(Bc::ISNES, var, none, str, price(OpCode::EQ));
	row(Bc::ISEQN, var, none, num, price(OpCode::EQ));
	row(Bc::ISNEN, var, none, num, price(OpCode::EQ));
	row(Bc::ISEQP, var, none, pri, price(OpCode::EQ));
	row(Bc::ISNEP, var, none, pri, price(OpCode::EQ));
	row(Bc::ISTC, dst, none, var, price(OpCode::JMPIF));
	row(Bc::ISFC, dst, none, var, price(OpCode::JMPIFNOT));
	row(Bc::IST, none, none, var, price(OpCode::JMPIF));
	row(Bc::ISF, none, none, var, price(OpCode::JMPIFNOT));
	row(Bc::MOV, dst, none, var, price(OpCode::MOV));
	row(Bc::NOT, dst, none, var, price(OpCode::NOT));
	row(Bc::UNM, dst, none, var, price(OpCode::UNM));
	row(Bc::LEN, dst, none, var, price(OpCode::LEN));
	row(Bc::BNOT, dst, none, var, price(OpCode::BNOT));
	for (uint8_t i = 0; i < BC_ARITH_COUNT; ++i) {
		row(static_cast<Bc>(static_cast<uint8_t>(Bc::ADDVN) + i), dst, var, num, price(BC_ARITH_OPERATIONS[i]));
		row(static_cast<Bc>(static_cast<uint8_t>(Bc::ADDNV) + i), dst, var, num, price(BC_ARITH_OPERATIONS[i]));
		row(static_cast<Bc>(static_cast<uint8_t>(Bc::ADDVV) + i), dst, var, var, price(BC_ARITH_OPERATIONS[i]));
	}
	row(Bc::POW, dst, var, var, price(OpCode::POW));
	row(Bc::BAND, dst, var, var, price(OpCode::BAND));
	row(Bc::BOR, dst, var, var, price(OpCode::BOR));
	row(Bc::BXOR, dst, var, var, price(OpCode::BXOR));
	row(Bc::SHL, dst, var, var, price(OpCode::SHL));
	row(Bc::SHR, dst, var, var, price(OpCode::SHR));
	row(Bc::CAT, dst, rbase, rbase, price(OpCode::CONCATN));
	row(Bc::KSTR, dst, none, str, price(OpCode::LOADK));
	row(Bc::KSHORT, dst, none, lits, price(OpCode::KSMI));
	row(Bc::KNUM, dst, none, num, price(OpCode::LOADK));
	row(Bc::KPRI, dst, none, pri, price(OpCode::KBOOL));
	row(Bc::KNIL, base, none, base, price(OpCode::LOADNIL));
	row(Bc::UGET, dst, none, uv, price(OpCode::GETUP));
	row(Bc::USETV, uv, none, var, price(OpCode::SETUP));
	row(Bc::USETS, uv, none, str, price(OpCode::SETUP));
	row(Bc::USETN, uv, none, num, price(OpCode::SETUP));
	row(Bc::USETP, uv, none, pri, price(OpCode::SETUP));
	row(Bc::UCLO, rbase, none, jump, price(OpCode::UCLO));
	row(Bc::FNEW, dst, none, func, price(OpCode::CLOSURE));
	row(Bc::TNEW, dst, none, lit, price(OpCode::NEWT));
	row(Bc::TDUP, dst, none, tab, price(OpCode::TDUP));
	row(Bc::TGETV, dst, var, var, price(OpCode::GETT));
	row(Bc::TGETS, dst, var, str, price(OpCode::GETFIELD));
	row(Bc::TGETB, dst, var, lit, price(OpCode::GETI));
	row(Bc::TSETV, var, var, var, price(OpCode::SETT));
	row(Bc::TSETS, var, var, str, price(OpCode::SETFIELD));
	row(Bc::TSETB, var, var, lit, price(OpCode::SETI));
	row(Bc::TSETM, base, none, num, price(OpCode::SETLIST));
	row(Bc::CALLM, base, lit, lit, price(OpCode::CALL));
	row(Bc::CALL, base, lit, lit, price(OpCode::CALL));
	row(Bc::CALLMT, base, none, lit, price(OpCode::CALLT));
	row(Bc::CALLT, base, none, lit, price(OpCode::CALLT));
	row(Bc::ITERN, base, lit, lit, price(OpCode::ITERN));
	row(Bc::VARG, base, lit, lit, price(OpCode::VARARG));
	row(Bc::ISNEXT, base, none, jump, price(OpCode::ISNEXT));
	row(Bc::RETM, base, none, lit, price(OpCode::RET));
	row(Bc::RET, rbase, none, lit, price(OpCode::RET));
	row(Bc::RET0, rbase, none, lit, price(OpCode::RET));
	row(Bc::RET1, rbase, none, lit, price(OpCode::RET));
	row(Bc::FORI, base, none, jump, price(OpCode::FORPREP));
	row(Bc::FORL, base, none, jump, price(OpCode::FORLOOP));
	row(Bc::ITERL, base, none, jump, price(OpCode::ITERL));
	row(Bc::JMP, rbase, none, jump, price(OpCode::JMP));
	// A call's price covers its callee's header.
	row(Bc::FUNCF, rbase, none, none, 0);
	row(Bc::FUNCV, rbase, none, none, 0);
	row(Bc::TBC, var, none, none, price(OpCode::TBC));
	row(Bc::ERRNNIL, var, none, none, price(OpCode::ERRNNIL));
	row(Bc::GETGL, dst, none, lit, price(OpCode::GETGL));
	row(Bc::SETGL, var, none, lit, price(OpCode::SETGL));
	row(Bc::GETSGL, dst, none, lit, price(OpCode::GETGL));
	row(Bc::SETSGL, var, none, lit, price(OpCode::SETGL));
	row(Bc::MOVFI, dst, none, var, price(OpCode::MOV));
	row(Bc::MOVIF, dst, none, var, price(OpCode::MOV));
	row(Bc::MOVIS, dst, none, var, price(OpCode::MOV));
	row(Bc::ABS, dst, none, var, price(OpCode::ABS));
	row(Bc::FLOOR, dst, none, var, price(OpCode::FLOOR));
	row(Bc::CEIL, dst, none, var, price(OpCode::CEIL));
	row(Bc::ROUND, dst, none, var, price(OpCode::ROUND));
	for (uint8_t i = 0; i < BC_MEMORY_KIND_COUNT; ++i) {
		row(static_cast<Bc>(BC_LOAD_FIRST + i), dst, var, lit, price(OpCode::LOAD_MEM_D));
		row(static_cast<Bc>(BC_STORE_FIRST + i), var, var, lit, price(OpCode::STORE_MEM_D));
	}
	row(Bc::STWORDS, rbase, var, lit, price(OpCode::STORE_MEM_WORDS));
	row(Bc::MFC0, dst, none, lit, price(OpCode::MFC0));
	row(Bc::MTC0, var, none, lit, price(OpCode::MTC0));
	row(Bc::RFE, none, none, none, price(OpCode::RFE));
	row(Bc::HALT, none, none, none, price(OpCode::HALT));
	rows.cycles[static_cast<size_t>(Bc::LDF64)] += F64_ACCESS_EXTRA_CYCLES;
	rows.cycles[static_cast<size_t>(Bc::STF64)] += F64_ACCESS_EXTRA_CYCLES;
	return rows;
}

inline constexpr BytecodeRows BC_ROWS = makeRows();

} // namespace detail

inline constexpr std::array<BcMode, BC_COUNT> BC_MODE_A = detail::BC_ROWS.modeA;
inline constexpr std::array<BcMode, BC_COUNT> BC_MODE_B = detail::BC_ROWS.modeB;
// Mode of C in format ABC, of D otherwise.
inline constexpr std::array<BcMode, BC_COUNT> BC_MODE_CD = detail::BC_ROWS.modeCD;
// Issue tariff per opcode. This table is constexpr and lives in the header ON
// PURPOSE: the scalar interpreter charges it at each handler label as
// BC_CYCLES[Bc::X] (interpreter/dispatch.cpp DISPATCH_CHARGE), which only
// folds to an immediate operand when the table is a compile-time constant
// visible in that translation unit. Moving it back into a .cpp (an extern
// array) turns every charge into a table load on the hot path.
inline constexpr std::array<uint8_t, BC_COUNT> BC_CYCLES = detail::BC_ROWS.cycles;

constexpr bool bcHasB(uint8_t bc) { return BC_MODE_B[bc] != BcMode::none; }
constexpr bool bcHasJump(uint8_t bc) { return BC_MODE_CD[bc] == BcMode::jump; }
// A comparison or unary test: the next word is its JMP.
constexpr bool bcTakesJump(uint8_t bc) { return bc <= static_cast<uint8_t>(Bc::ISF); }
constexpr bool bcIsReturn(uint8_t bc) {
	return bc >= static_cast<uint8_t>(Bc::RETM) && bc <= static_cast<uint8_t>(Bc::RET1);
}
// Instructions after which the next word is not reached by falling through.
constexpr bool bcEndsFlow(uint8_t bc) {
	return bc == static_cast<uint8_t>(Bc::JMP) || bc == static_cast<uint8_t>(Bc::UCLO) || bc == static_cast<uint8_t>(Bc::ISNEXT)
		|| bc == static_cast<uint8_t>(Bc::CALLT) || bc == static_cast<uint8_t>(Bc::CALLMT)
		|| bcIsReturn(bc) || bc == static_cast<uint8_t>(Bc::RFE);
}

// TNEW D: the array size, then the hash size as a power of two (lj_bc.h).
inline constexpr uint32_t TNEW_ARRAY_BITS = 11u;
inline constexpr uint32_t TNEW_ARRAY_MAX = (1u << TNEW_ARRAY_BITS) - 1u;
constexpr uint32_t tnewOperand(uint32_t arraySize, uint32_t hashBits) {
	return (arraySize < TNEW_ARRAY_MAX ? arraySize : TNEW_ARRAY_MAX) | (hashBits << TNEW_ARRAY_BITS);
}

// VARG B: write the number of extra arguments instead of the arguments.
inline constexpr uint32_t VARG_COUNT = 0xffu;

} // namespace bmsx
