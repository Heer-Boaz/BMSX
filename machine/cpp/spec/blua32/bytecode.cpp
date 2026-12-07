#include "spec/blua32/bytecode.h"

namespace bmsx {
namespace {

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
	row(Bc::JMPIF, OpCode::JMPIF, BcFormat::AJ);
	row(Bc::JMPIFNOT, OpCode::JMPIFNOT, BcFormat::AJ);
	row(Bc::FORPREP, OpCode::FORPREP, BcFormat::AJ);
	row(Bc::FORLOOP, OpCode::FORLOOP, BcFormat::AJ);
	row(Bc::ISNEXT, OpCode::ISNEXT, BcFormat::AJ);
	row(Bc::ITERN, OpCode::ITERN, BcFormat::ABC);
	row(Bc::CALL, OpCode::CALL, BcFormat::ABC);
	row(Bc::RET, OpCode::RET, BcFormat::AD);
	row(Bc::VARARG, OpCode::VARARG, BcFormat::AD);
	row(Bc::TBC, OpCode::TBC, BcFormat::AD);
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
	row(Bc::HALT, OpCode::HALT, BcFormat::AD);
	return rows;
}

constexpr BytecodeRows ROWS = makeRows();

std::array<uint8_t, BC_COUNT> makeCycles() {
	std::array<uint8_t, BC_COUNT> cycles{};
	for (size_t bc = 0; bc < BC_COUNT; ++bc) cycles[bc] = BASE_CYCLES[static_cast<size_t>(ROWS.operation[bc])];
	cycles[static_cast<size_t>(Bc::LDF64)] += F64_ACCESS_EXTRA_CYCLES;
	cycles[static_cast<size_t>(Bc::STF64)] += F64_ACCESS_EXTRA_CYCLES;
	return cycles;
}

} // namespace

const std::array<OpCode, BC_COUNT> BC_OPERATION = ROWS.operation;
const std::array<BcFormat, BC_COUNT> BC_FORMAT = ROWS.format;
const std::array<uint8_t, BC_COUNT> BC_CYCLES = makeCycles();

DecodedOperation decodeOperation(uint32_t word, uint32_t pc, uint32_t constantBase) {
	const uint8_t bc = instructionOp(word);
	const int a = static_cast<int>(instructionA(word));
	const int b = static_cast<int>(instructionB(word));
	const int c = static_cast<int>(instructionC(word));
	const uint32_t d = instructionD(word);
	const int base = static_cast<int>(constantBase);
	DecodedOperation out{BC_OPERATION[bc], a, 0, 0, 0u};
	if (bc >= BC_ARITH_FIRST_VK && bc < BC_ARITH_FIRST_VV + BC_ARITH_COUNT) {
		out.b = bc >= BC_ARITH_FIRST_KV && bc < BC_ARITH_FIRST_VV ? -1 - (base + b) : b;
		out.c = bc < BC_ARITH_FIRST_KV ? -1 - (base + c) : c;
		return out;
	}
	if (bc >= BC_COMPARE_FIRST_VK && bc < BC_COMPARE_FIRST_VV + BC_COMPARE_COUNT) {
		out.a = BC_COMPARE_EXPECTED[(bc - BC_COMPARE_FIRST_VK) % BC_COMPARE_COUNT];
		out.b = bc >= BC_COMPARE_FIRST_KV && bc < BC_COMPARE_FIRST_VV ? -1 - (base + b) : b;
		out.c = bc < BC_COMPARE_FIRST_KV ? -1 - (base + c) : c;
		return out;
	}
	if (bc >= BC_LOAD_FIRST && bc < BC_STORE_FIRST + BC_MEMORY_KIND_COUNT) {
		out.b = b;
		out.c = static_cast<int>(BC_MEMORY_KINDS[(bc - BC_LOAD_FIRST) % BC_MEMORY_KIND_COUNT]);
		out.bx = static_cast<uint32_t>(c);
		return out;
	}
	switch (static_cast<Bc>(bc)) {
		case Bc::MOV: out.b = static_cast<int>(d); out.c = static_cast<int>(ValueMoveKind::Copy); break;
		case Bc::MOVFI: out.b = static_cast<int>(d); out.c = static_cast<int>(ValueMoveKind::FloatBits); break;
		case Bc::MOVIF: out.b = static_cast<int>(d); out.c = static_cast<int>(ValueMoveKind::FloatFromBits); break;
		case Bc::LOADK: out.bx = constantBase + d; break;
		case Bc::KSMI: out.bx = static_cast<uint32_t>(instructionSD(word)); break;
		case Bc::GETGL: case Bc::SETGL: out.bx = d; break;
		case Bc::GETSGL: case Bc::SETSGL: out.b = 1; out.bx = d; break;
		case Bc::GETFIELD: case Bc::SELF: out.b = b; out.c = base + c; break;
		case Bc::SETTK: case Bc::SETIK: out.b = b; out.c = -1 - (base + c); break;
		case Bc::SETFIELD: out.b = base + b; out.c = c; break;
		case Bc::SETFIELDK: out.b = base + b; out.c = -1 - (base + c); break;
		case Bc::SETLIST: out.bx = d; break;
		// bx: image constant holding the function record address.
		case Bc::CLOSURE: out.bx = constantBase + d; break;
		// c = 1: bx is the register holding a function record address.
		case Bc::CLOSUREREG: out.bx = d; out.c = 1; break;
		case Bc::JMP: case Bc::JMPIF: case Bc::JMPIFNOT: case Bc::FORPREP: case Bc::FORLOOP: case Bc::ISNEXT:
			out.bx = instructionJumpTarget(pc, word);
			break;
		default:
			if (ROWS.format[bc] == BcFormat::AD) out.b = static_cast<int>(d);
			else { out.b = b; out.c = c; }
			break;
	}
	return out;
}

} // namespace bmsx
