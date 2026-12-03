#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/table_access.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/table.h"

namespace bmsx {

void NativeLowering::emitLoopFieldImports(const NativeLoopInputs& loop, NativeBlockExitSite& replay) {
	auto* c = m_compiler;
	unsigned checked = 0;
	for (size_t i = 0; i < loop.fields.size(); ++i) {
		const auto& field = loop.fields[i];
		const sljit_sw home = NativeBlockAbi::loopFieldBase + i * NativeBlockAbi::loopFieldStride;
		const auto receiver = field.receiver;
		if (!(checked & (1u << receiver))) {
			sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::loopCaptureTags + receiver);
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, u8(ValueTag::Table)), replay, m_cache.state());
			checked |= 1u << receiver;
		}
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::loopCaptureWords + receiver * sizeof(u32));
		NativeBlockAbi::emitRamMask(c, SLJIT_R2, SLJIT_R2, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
		// A site predicts a slot, never a proof. Read the CPU-owned hint at
		// execution, then check the concrete receiver and interned key here.
		if (auto* page = m_bindings.decodedPageFor(field.predictionPc)) {
			const auto word = (field.predictionPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
			sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM0(), reinterpret_cast<sljit_sw>(&page[word].tableCacheSlot()));
		} else sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, field.seed);
		fault(sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
			SLJIT_MEM1(SLJIT_R2), u32(TableHeader::Hash)), replay, m_cache.state());
		emitHashNodeAddress(c, SLJIT_R2, SLJIT_R2);
		for (auto* check : checkStringNodeKey(c, field.key)) fault(check, replay, m_cache.state());
		fault(emitStringValueTag(SLJIT_R2, {}), replay, m_cache.state());
		if (field.readOnly) {
			sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_SP), home + sizeof(u32), SLJIT_R2, 0);
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::ValueWord));
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), home, SLJIT_R2, 0);
		} else sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), home, SLJIT_R1, 0);
	}
}

void NativeLowering::emitLoopField(const NativeTableAccess& access, const NativeInstruction& row) {
	auto* c = m_compiler;
	const auto index = *access.loopField;
	const auto& field = m_ir[m_current].loop.fields[index];
	const sljit_sw home = NativeBlockAbi::loopFieldBase + index * NativeBlockAbi::loopFieldStride;
	auto& exit = *sideExit(row.slow);
	if (access.mode == NativeTableMode::Write) {
		if (access.store.nilValue == NativeNilValue::Nil) {
			fault(sljit_emit_jump(c, SLJIT_JUMP), exit, m_cache.state());
			return;
		}
		if (access.store.barrier != NativeGcBarrier::None) {
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::loopCaptureWords + field.receiver * sizeof(u32));
			NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
			NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
		}
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), home);
		emitStringStore(access.value, access.store, exit, access.retainValue);
		return;
	}

	const auto tag = access.resultTag;
	const sljit_s32 base = field.readOnly ? SLJIT_SP : SLJIT_R1;
	const sljit_sw data = field.readOnly ? home : u32(HashNodeField::ValueWord);
	if (!field.readOnly) sljit_emit_op1(c, SLJIT_MOV_P, base, 0, SLJIT_MEM1(SLJIT_SP), home);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R0, 0, SLJIT_MEM1(base), field.readOnly ? home + sizeof(u32) : u32(HashNodeField::ValueTag));
	if (tag) fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, u8(*tag)), exit, m_cache.state());
	if (tag != ValueTag::Float || access.retainValue)
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(base), data);
	if (access.retainValue) retainFieldValue(*access.retainValue, SLJIT_R2, SLJIT_R0);
	if (tag == ValueTag::Float) {
		const auto target = m_cache.write(access.value, *tag);
		sljit_emit_fop1(c, SLJIT_MOV_F32, target.reg, 0, SLJIT_MEM1(base), data);
	} else emitTableReadResult(access.value, tag, SLJIT_R0);
}

} // namespace bmsx
