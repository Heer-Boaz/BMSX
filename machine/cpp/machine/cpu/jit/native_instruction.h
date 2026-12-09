#pragma once

#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/exit_contract.h"

namespace bmsx {

// Transient input to the recorder/compiler, never an interpreter cache. The
// prototype supplies KBASE and all fields come from the single verified word.
struct NativeSourceInstruction {
	u32 operand = 0;
	u16 a = 0;
	i32 b = 0, c = 0;
	u8 op = 0, baseCycles = 0;
	u16 requiredSlots = 0;
	std::optional<NativeArithmeticFeedback> arithmetic{};

	static NativeSourceInstruction decode(const Memory& memory, const Blua32ExecutionImage& image, const PreparedCode& code, u32 index) {
		const auto word = code.base[index];
		const auto bc = instructionOp(word);
		if (bc >= BC_COUNT) return {.op = bc, .baseCycles = code.cycles(index)};
		const auto pc = code.firstPc + index * INSTRUCTION_BYTES;
		const auto row = decodeOperation(word, pc, code.constantBase);
		const u32 slots = bc == static_cast<u8>(Bc::CLOSUREREG) ? std::max<u32>(row.a, row.bx) + 1u
			: fixedRegisterExtent(row.op, row.a, row.b, row.c);
		u32 operand = row.bx;
		switch (static_cast<Bc>(bc)) {
			case Bc::GETGL: case Bc::SETGL: operand = image.globalSlot(memory, row.bx); break;
			case Bc::GETSGL: case Bc::SETSGL: operand = image.systemSlot(memory, row.bx); break;
			// The verified Integer constant names the template (as CLOSURE's names its record).
			case Bc::TDUP: operand = image.constPool.payload(row.bx); break;
			default: break;
		}
		return {operand, static_cast<u16>(row.a), row.b, row.c, static_cast<u8>(row.op), BC_CYCLES[bc],
			static_cast<u16>(slots), {}};
	}
};

} // namespace bmsx
