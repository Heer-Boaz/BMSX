#include "machine/cpu/jit/sljit/lowering.h"
#include <bit>
#include <cassert>
#include "machine/cpu/jit/sljit/table_access.h"
#include "machine/cpu/jit/native_instruction.h"
#include "machine/cpu/table.h"

namespace bmsx {

// A public entry has no predecessor's FLOADs. Check the real node and
// value before any guest effect. Its HREFK can then enter the register map.
NativeHashNode NativeLowering::emitFieldImport(const NativeFieldLookup& lookup, sljit_s32 header, bool vectorReady,
	std::optional<ValueTag> tag, NativeBlockExitSite& replay, FieldHomes homes) {
	auto* c = m_compiler;
	if (lookup.prototype) {
		// Independent region entry; an internal backedge already has its value.
		assert(header == SLJIT_R0 && !vectorReady && !homes.node);
		emitPrototypeReceiver(lookup.prototype, lookup.key, replay);
	}
	const auto hash = lookup.prototype ? m_prototypes[lookup.prototype - 1].hit : lookup.hash;
	const auto base = hash.count ? header : SLJIT_R1, scratch = hash.count ? SLJIT_R1 : SLJIT_R2;
	const sljit_sw ofs = hash.slot * HASH_NODE_BYTES;
	if (hash.count) {
		if (!vectorReady) {
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(header), u32(TableHeader::Hash),
				SLJIT_IMM, hash.count), replay, m_cache.state());
			emitHashVector(c, header, header);
		}
	} else {
		for (auto* miss : emitStringProbe(c, header, lookup.key)) fault(miss, replay, m_cache.state());
	}
	const NativeHashNode node{base, ofs};
	if (hash.count) for (auto* check : checkStringNodeKey(c, lookup.key, node, scratch)) fault(check, replay, m_cache.state());
	fault(emitStringValueTag(scratch, tag, node), replay, m_cache.state());
	if (homes.node) {
		if (ofs) sljit_emit_op2(c, SLJIT_ADD, SLJIT_MEM1(SLJIT_SP), *homes.node, base, 0, SLJIT_IMM, ofs);
		else sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), *homes.node, base, 0);
	}
	if (homes.tag) sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_SP), *homes.tag, scratch, 0);
	if (homes.word) {
		if (tag && *tag <= ValueTag::True)
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), *homes.word, scratch, 0);
		else sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), *homes.word, SLJIT_MEM1(base), ofs + u32(HashNodeField::ValueWord));
	}
	return node;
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
		// A capture PHI is established by its pre-roll, never by public dispatch.
		assert(!param.receiver.loop);
		const auto receiver = param.receiver.index;
		const auto tag = param.lookup.prototype ? m_prototypes[param.lookup.prototype - 1].receiverTag : ValueTag::Table;
		const bool reuse = header == receiver && count && count == param.lookup.hash.count;
		if (header != receiver || (count && !reuse) || param.lookup.prototype) {
			if (header != receiver || tag != ValueTag::Table) fault(m_cache.guard(receiver, tag, SLJIT_R2), replay, m_cache.state());
			if (tag == ValueTag::Table) {
				emitPayload(receiver, SLJIT_R0);
				NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
				NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
			}
		}
		header = param.lookup.prototype ? -1 : receiver; count = param.lookup.hash.count;
		FieldHomes homes;
		if (params.valuesIn & (1u << f)) {
			const auto home = NATIVE_LOCAL_VALUE_HOMES + f;
			if (params.tagsIn & (1u << f)) homes.tag = NativeBlockAbi::forwardedTags + home;
			homes.word = NativeBlockAbi::forwardedWords + home * sizeof(u32);
		}
		const auto* probe = param.lookup.prototype ? &m_prototypes[param.lookup.prototype - 1] : nullptr;
		if (probe && (probe->receiverTag == ValueTag::String || probe->tag == ValueTag::Nil)) {
			// A proved absence, or a string's entry in the ROM string index,
			// supplies a value, never a reusable node.
			if (probe->receiverTag == ValueTag::Table) emitPrototypeReceiver(param.lookup.prototype, param.lookup.key, replay);
			if (params.types[f] && *params.types[f] != probe->tag)
				fault(sljit_emit_jump(c, SLJIT_JUMP), replay, m_cache.state());
			if (homes.tag) sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_SP), *homes.tag, SLJIT_IMM, u8(probe->tag));
			if (homes.word) sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), *homes.word, SLJIT_IMM, static_cast<sljit_sw>(valuePayload(probe->value)));
			continue;
		}
		const auto node = emitFieldImport(param.lookup, SLJIT_R0, reuse, params.types[f], replay, homes);
		if (params.nodesIn & (1u << f)) m_cache.defineTableRef(NATIVE_OWN_FIELD_TEMPORARIES + f, node.base, node.offset);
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
	auto* exit = sideExit(row.slow);
	if (field.readOnly) emitLocatedField(access, exit, SLJIT_SP, home, home + sizeof(u32));
	else {
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), home);
		emitLocatedField(access, exit, SLJIT_R1, u32(HashNodeField::ValueWord), u32(HashNodeField::ValueTag));
	}
}

} // namespace bmsx
