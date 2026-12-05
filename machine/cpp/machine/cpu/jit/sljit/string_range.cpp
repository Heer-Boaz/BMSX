#include "machine/cpu/jit/sljit/lowering.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {

sljit_jump* NativeLowering::emitStringSliceEquality(const NativeStringSliceEquality& slice, const NativeInstruction& row) {
	auto* c = m_compiler;
	auto& replay = *sideExit(row.replay);
	auto& alternative = *sideExit(row.slow);
	const auto miss = [&](sljit_jump* guard) { fault(guard, alternative, m_cache.state()); };
	const int base = slice.callee;
	// If execution must stop with the intermediate String live, let the
	// ordinary CALL produce it. No String creation, result write or CALL
	// debit precedes this snapshot.
	fault(sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, NativeBlockAbi::credit, 0,
		SLJIT_IMM, replay.cycles + slice.precedingCycles), replay, m_cache.state());
	for (auto* stop : emitBuiltinBoundaryGuards()) fault(stop, replay, m_cache.state());
	miss(guardTag(base, ValueTag::BuiltinFunction, SLJIT_R0));
	const auto [callee, id] = m_cache.wordOperand(base, SLJIT_R0);
	miss(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, callee, id, SLJIT_IMM, u32(BuiltinFunctionId::StringSub)));
	miss(guardTag(base + 1, ValueTag::String, SLJIT_R0));
	miss(guardTag(base + 2, ValueTag::Integer, SLJIT_R0));
	const auto& ir = m_ir[m_current];
	const size_t r = m_instruction - 1;
	if (ir.values.before(ir.instructions, r, base + 2) != ir.values.before(ir.instructions, r, base + 3)) {
		miss(guardTag(base + 3, ValueTag::Integer, SLJIT_R0));
		const auto [first, a] = m_cache.wordOperand(base + 2, SLJIT_R0);
		const auto [last, b] = m_cache.wordOperand(base + 3, SLJIT_R1);
		miss(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, first, a, last, b));
	}

	const auto [source, word] = m_cache.wordOperand(base + 1, SLJIT_R1);
	const bool ram = slice.backing == StringBacking::Ram, system = slice.backing == StringBacking::System;
	const u32 bank = system ? SYSTEM_ROM_BASE : ram ? RAM_BASE : romStringId(CART_ROM_BASE, slice.backing == StringBacking::Cart1);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, source, word, SLJIT_IMM, bank);
	miss(sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM,
		ram ? CART_ROM_BASE - RAM_BASE : system ? SYSTEM_ROM_SIZE : CART_ROM_SIZE));
	if (ram) NativeBlockAbi::emitRamAddress(c, SLJIT_R1, SLJIT_R1);
	else {
		const auto* storage = system ? m_bindings.systemRom : m_bindings.socketRom[slice.backing == StringBacking::Cart1];
		sljit_emit_op2(c, SLJIT_ADD, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_MEM0(),
			reinterpret_cast<sljit_sw>(storage) + offsetof(Span<const u8>, data_));
	}
	const auto [index, offset] = m_cache.wordOperand(base + 2, SLJIT_R0);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R0, 0, index, offset, SLJIT_IMM, 1);
	sljit_emit_op1(c, std::endian::native == std::endian::little ? SLJIT_MOV32 : SLJIT_REV32,
		SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R1), BLUA32_STRING_LENGTH_OFFSET);
	miss(sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_R2, 0));
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R0, 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R1), BLUA32_STRING_RECORD_HEADER_SIZE);
	return sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, slice.byte);
}

} // namespace bmsx
