#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/value_transport.h"
#include "machine/cpu/cpu.h"

namespace bmsx {

// Returning allocation calls, like asm_tnew/asm_tdup. An assist that could
// scan live frames takes the normal NEWT/TDUP exit instead. No objects are
// exposed to the collector from eliminated frames or stale guest slots.
u32 CPU::allocateNativeTable(CPU* cpu, u32 array, u32 hash) {
	return cpu->allocateTable(array, hash, LuaAllocationMode::Unassisted);
}

u32 CPU::allocateNativeTemplate(CPU* cpu, const TableTemplate* source) {
	return cpu->allocateTemplateTable(*source, LuaAllocationMode::Unassisted);
}

void NativeLowering::lowerOperation(const NativeTableAllocation& table, const NativeInstruction& instruction) {
	auto& assist = *sideExit(instruction.slow);
	if (!m_bindings.cpu) {
		emitExit(assist);
		return;
	}
	auto* c = m_compiler;
	m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::Unchanged);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(m_bindings.cpu));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, table.arraySize);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_IMM, table.hashSize);
	sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS3(32, P, 32, 32), SLJIT_IMM, SLJIT_FUNC_ADDR(&CPU::allocateNativeTable));
	m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
	fault(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0), assist, m_cache.state());
	const auto dst = m_cache.write(table.result, ValueTag::Table);
	sljit_emit_op1(c, SLJIT_MOV32, dst.reg, 0, SLJIT_R0, 0);
}

void NativeLowering::lowerOperation(const NativeTemplateCopy& copy, const NativeInstruction& instruction) {
	auto& assist = *sideExit(instruction.slow);
	if (!m_bindings.cpu) {
		emitExit(assist);
		return;
	}
	auto* c = m_compiler;
	m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::Unchanged);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(m_bindings.cpu));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(&m_tableTemplates[copy.ordinal]));
	sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS2(32, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(&CPU::allocateNativeTemplate));
	m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
	fault(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0), assist, m_cache.state());
	if (copy.record) {
		// HREFK of TDUP plus HSTORE: each key's node is the template's. The
		// copy is white and no GC step follows the unassisted allocation
		// (barrier_tnew_tdup); its storage copy recorded the history pages.
		const auto& plan = *copy.record;
		NativeBlockAbi::emitRamMask(c, SLJIT_R3, SLJIT_R0, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R3, SLJIT_R3);
		emitHashVector(c, SLJIT_R3, SLJIT_R3);
		for (u32 field = 0; field < plan.count; ++field) {
			emitRawLoad(plan.operands[field], SLJIT_R1, SLJIT_R2);
			emitValueTransportStore(c, SLJIT_R3, sljit_sw(plan.nodes[field] * HASH_NODE_BYTES + offsetof(TableNode, value)), SLJIT_R1, SLJIT_R2);
		}
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
		const auto offset = offsetof(NativeBlockRunState, diagnosticOpcodes) + offsetof(DiagnosticNativeOpcodeCounts, setfield);
		NativeBlockAbi::loadState(c, SLJIT_R1);
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(SLJIT_R1), offset, SLJIT_MEM1(SLJIT_R1), offset, SLJIT_IMM, plan.count);
#endif
	}
	const auto dst = m_cache.write(copy.result, ValueTag::Table);
	sljit_emit_op1(c, SLJIT_MOV32, dst.reg, 0, SLJIT_R0, 0);
}

} // namespace bmsx
