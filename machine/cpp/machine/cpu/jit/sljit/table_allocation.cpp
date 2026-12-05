#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/value_transport.h"
#include "machine/cpu/cpu.h"

namespace bmsx {

// Returning allocation calls, like asm_tnew/asm_tdup. An assist that could
// scan live frames takes the normal NEWT exit instead. No objects are exposed
// to the collector from eliminated frames or stale guest slots.
u32 CPU::allocateNativeTable(CPU* cpu, u32 array, u32 hash) {
	return cpu->allocateTable(array, hash, LuaAllocationMode::Unassisted);
}

u32 CPU::allocateNativeRecord(CPU* cpu, const NativeRecordTemplate* record, const Value* fields) {
	const u32 address = cpu->allocateTable(0, record->count, LuaAllocationMode::Unassisted);
	if (address) TableRecord(cpu->m_heap, address).fillStringRecord(record->layout,
		std::span(record->keys).first(record->count), {fields, record->count});
	return address;
}

void NativeLowering::lowerOperation(const NativeTableAllocation& table, const NativeInstruction& instruction) {
	auto& assist = *sideExit(instruction.slow);
	if (!m_bindings.cpu) {
		emitExit(assist);
		return;
	}
	auto* c = m_compiler;
	constexpr int values = NativeBlockAbi::helperResultOffset;
	static_assert(values + TABLE_RECORD_FIELDS_MAX * sizeof(Value) <= NativeBlockAbi::closureOffset);
	if (table.record) {
		const auto& plan = *table.record;
		for (u32 field = 0; field < plan.count; ++field) {
			emitRawLoad(plan.operands[field], SLJIT_R0, SLJIT_R1);
			emitValueTransportStore(c, SLJIT_SP, values + field * sizeof(Value), SLJIT_R0, SLJIT_R1);
		}
	}
	m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::Unchanged);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(m_bindings.cpu));
	if (table.record) {
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(&m_templates[table.record - m_recordPlans.data()]));
		sljit_get_local_base(c, SLJIT_R2, 0, values);
		sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS3(32, P, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(&CPU::allocateNativeRecord));
	} else {
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, table.arraySize);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_IMM, table.hashSize);
		sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS3(32, P, 32, 32), SLJIT_IMM, SLJIT_FUNC_ADDR(&CPU::allocateNativeTable));
	}
	m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
	fault(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0), assist, m_cache.state());
	const auto dst = m_cache.write(table.result, ValueTag::Table);
	sljit_emit_op1(c, SLJIT_MOV32, dst.reg, 0, SLJIT_R0, 0);
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	if (table.record) {
		const auto offset = offsetof(NativeBlockRunState, diagnosticOpcodes) + offsetof(DiagnosticNativeOpcodeCounts, setfield);
		NativeBlockAbi::loadState(c, SLJIT_R1);
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(SLJIT_R1), offset, SLJIT_MEM1(SLJIT_R1), offset, SLJIT_IMM, table.hashSize);
	}
#endif
}

} // namespace bmsx
