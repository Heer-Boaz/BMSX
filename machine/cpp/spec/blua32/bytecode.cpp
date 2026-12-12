#include "spec/blua32/bytecode.h"

namespace bmsx {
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
		// bx: image constant holding the template ordinal.
		case Bc::TDUP: out.bx = constantBase + d; break;
		// c = 1: bx is the register holding a function record address.
		case Bc::CLOSUREREG: out.bx = d; out.c = 1; break;
		case Bc::JMP: case Bc::JMPIF: case Bc::JMPIFNOT: case Bc::FORPREP: case Bc::FORLOOP: case Bc::ISNEXT: case Bc::ITERL:
			out.bx = instructionJumpTarget(pc, word);
			break;
		default:
			if (BC_FORMAT[bc] == BcFormat::AD) out.b = static_cast<int>(d);
			else { out.b = b; out.c = c; }
			break;
	}
	return out;
}

} // namespace bmsx
