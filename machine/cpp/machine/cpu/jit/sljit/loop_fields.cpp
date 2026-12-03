#include "machine/cpu/jit/sljit/lowering.h"
#include <bit>
#include "machine/cpu/jit/sljit/table_access.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/table.h"

namespace bmsx {

// A public VM entry has no predecessor's FLOADs. Check its live operands
// before any guest effect, filling only GPRs used by the internal entry map.
void NativeLowering::emitHashInputs(std::span<const NativeHashInput> inputs,
	const State& entry, NativeBlockExitSite& replay) {
	auto* c = m_compiler;
	auto state = m_cache.state();
	const auto words = std::span(entry.registers).first(NativeBlockAbi::wordRegisters.size());
	// Unallocated inputs use R2 before any allocated destination is filled.
	for (bool resident : {false, true}) for (const auto input : inputs) {
		const auto at = std::ranges::find_if(words, [&](const auto& b) {
			return b.bank == NativeRegisterCache::Bank::HashBase && b.slot == input.ref;
		});
		if (resident != (at != words.end())) continue;
		const auto reg = resident ? NativeBlockAbi::wordRegisters[at - words.begin()].reg : SLJIT_R2;
		fault(m_cache.guard(input.receiver, ValueTag::Table, reg), replay, state);
		emitPayload(input.receiver, reg);
		NativeBlockAbi::emitRamMask(c, reg, reg, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, reg, reg);
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(reg), u32(TableHeader::Hash),
			SLJIT_IMM, input.count), replay, state);
		if (resident) {
			emitHashVector(c, reg, reg);
			state.registers[at - words.begin()] = *at;
		}
	}
	m_cache.setState(state);
}

// A recorded import keeps the checked node vector in 'header'. R1 alone
// serves its constant-offset key, tag and payload checks. In particular a
// loop-entry edge does not borrow a third register from live VM values.
void NativeLowering::emitFieldImport(const NativeFieldLookup& lookup, sljit_s32 header, bool vectorReady,
	std::optional<ValueTag> tag, NativeBlockExitSite& replay, FieldHomes homes) {
	auto* c = m_compiler;
	const auto hash = lookup.hash;
	const auto base = hash.count ? header : SLJIT_R1, scratch = hash.count ? SLJIT_R1 : SLJIT_R2;
	const sljit_sw ofs = hash.slot << HASH_NODE_SHIFT;
	if (hash.count) {
		if (!vectorReady) {
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(header), u32(TableHeader::Hash),
				SLJIT_IMM, hash.count), replay, m_cache.state());
			emitHashVector(c, header, header);
		}
	} else {
		if (auto* page = m_bindings.decodedPageFor(lookup.predictionPc)) {
			const auto word = (lookup.predictionPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
			sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM0(), reinterpret_cast<sljit_sw>(&page[word].tableCacheSlot()));
		} else sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, lookup.seed);
		fault(sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
			SLJIT_MEM1(header), u32(TableHeader::Hash)), replay, m_cache.state());
		emitHashNodeAddress(c, header, SLJIT_R2);
	}
	const NativeHashNode node{base, ofs};
	for (auto* check : checkStringNodeKey(c, lookup.key, node, scratch)) fault(check, replay, m_cache.state());
	fault(emitStringValueTag(scratch, tag, node), replay, m_cache.state());
	if (homes.node) {
		if (ofs) sljit_emit_op2(c, SLJIT_ADD, SLJIT_MEM1(SLJIT_SP), *homes.node, base, 0, SLJIT_IMM, ofs);
		else sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), *homes.node, base, 0);
	}
	if (homes.tag) sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_SP), *homes.tag, scratch, 0);
	if (homes.word) sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), *homes.word, SLJIT_MEM1(base), ofs + u32(HashNodeField::ValueWord));
}

// Independent dispatch has no incoming SSA arguments. Internal branches
// already carry the actual node/value and do not execute this import.
void NativeLowering::emitFieldParameters(const NativeIrBlock::FieldParameters& params, NativeBlockExitSite& replay) {
	auto* c = m_compiler;
	int header = -1;
	u32 count = 0;
	for (unsigned mask = params.valuesIn | params.nodesIn; mask; mask &= mask - 1) {
		const auto f = std::countr_zero(mask);
		const auto& param = params.fields[f];
		const bool reuse = header == param.receiver && count && count == param.lookup.hash.count;
		if (header != param.receiver || (count && !reuse)) {
			if (header != param.receiver) fault(m_cache.guard(param.receiver, ValueTag::Table, SLJIT_R2), replay, m_cache.state());
			emitPayload(param.receiver, SLJIT_R0);
			NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
			NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
		}
		header = param.receiver; count = param.lookup.hash.count;
		FieldHomes homes;
		if (params.nodesIn & (1u << f)) homes.node =
			NativeBlockAbi::fieldAddressOffset + (NATIVE_OWN_FIELD_TEMPORARIES + f) * NativeBlockAbi::fieldAddressBytes;
		if (params.valuesIn & (1u << f)) {
			const auto home = NATIVE_LOCAL_VALUE_HOMES + f;
			if (params.tagsIn & (1u << f)) homes.tag = NativeBlockAbi::forwardedTags + home;
			homes.word = NativeBlockAbi::forwardedWords + home * sizeof(u32);
		}
		emitFieldImport(param.lookup, SLJIT_R0, reuse, params.types[f], replay, homes);
	}
}

void NativeLowering::emitLoopFieldImports(const NativeLoopInputs& loop, NativeBlockExitSite& replay) {
	auto* c = m_compiler;
	unsigned checked = 0;
	int header = -1;
	u32 count = 0;
	for (size_t i = 0; i < loop.fields.size(); ++i) {
		const auto& field = loop.fields[i];
		const sljit_sw home = NativeBlockAbi::loopFieldBase + i * NativeBlockAbi::loopFieldStride;
		const auto receiver = field.receiver;
		if (!(checked & (1u << receiver))) {
			sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::loopCaptureTags + receiver);
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, u8(ValueTag::Table)), replay, m_cache.state());
			checked |= 1u << receiver;
		}
		const bool reuse = header == receiver && count && count == field.lookup.hash.count;
		if (!reuse) {
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::loopCaptureWords + receiver * sizeof(u32));
			NativeBlockAbi::emitRamMask(c, SLJIT_R2, SLJIT_R2, RAM_RECORD_WORD_MASK);
			NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
		}
		header = receiver; count = field.lookup.hash.count;
		emitFieldImport(field.lookup, SLJIT_R2, reuse, {}, replay, field.readOnly
			? FieldHomes{.word = home, .tag = home + sizeof(u32)} : FieldHomes{.node = home});
	}
}

void NativeLowering::emitLoopField(const NativeTableAccess& access, const NativeInstruction& row) {
	auto* c = m_compiler;
	const auto index = *access.loopField;
	const auto& field = m_ir[m_current].loop.fields[index];
	const sljit_sw home = NativeBlockAbi::loopFieldBase + index * NativeBlockAbi::loopFieldStride;
	auto& exit = *sideExit(row.slow);
	if (field.readOnly) emitLocatedField(access, exit, SLJIT_SP, home, home + sizeof(u32));
	else {
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), home);
		emitLocatedField(access, exit, SLJIT_R1, u32(HashNodeField::ValueWord), u32(HashNodeField::ValueTag));
	}
}

} // namespace bmsx
