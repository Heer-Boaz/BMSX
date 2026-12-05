#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/table.h"

namespace bmsx {

// rec_idx_key: an empty hash proves absence with one guard. Otherwise HREF
// follows this string's own collision chain; a matching tombstone is absent.
// R0 stays the current receiver. No host call or guest-visible effect.
void NativeLowering::emitPrototypeReceiver(u16 terminal, StringId key, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	const auto& leaf = m_prototypes[terminal - 1];
	for (const auto& link : m_prototypes.subspan(terminal - 1 - leaf.links, leaf.links)) {
		if (link.emptyReceiver) {
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Hash),
				SLJIT_IMM, 0), exit, m_cache.state());
		} else {
			sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Hash));
			auto* empty = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
			sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
			sljit_emit_op2(c, SLJIT_AND32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, hashCanonicalTableKey(valueString(key)));
			emitHashVector(c, SLJIT_R0, SLJIT_R3);
			auto* next = sljit_emit_label(c);
			emitVectorIndex(c, SLJIT_R1, SLJIT_R3, SLJIT_R1, HASH_NODE_SHIFT);
			const auto other = checkStringNodeKey(c, key);
			sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::ValueTag));
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, u8(ValueTag::Nil)), exit, m_cache.state());
			auto* tombstone = sljit_emit_jump(c, SLJIT_JUMP);
			auto* advance = sljit_emit_label(c);
			for (auto* check : other) sljit_set_label(check, advance);
			sljit_emit_op1(c, SLJIT_MOV_S32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::Link));
			sljit_set_label(sljit_emit_cmp(c, SLJIT_SIG_GREATER_EQUAL, SLJIT_R1, 0, SLJIT_IMM, 0), next);
			auto* absent = sljit_emit_label(c);
			sljit_set_label(empty, absent);
			sljit_set_label(tombstone, absent);
		}
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Metatable));
		fault(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0), exit, m_cache.state());
		NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
		const auto method = emitFieldImport({m_indexKey, 0, -1, link.hit}, SLJIT_R0, false, ValueTag::Table, exit, {});
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R0, 0, SLJIT_MEM1(method.base), method.offset + u32(HashNodeField::ValueWord));
		NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	}
}

} // namespace bmsx
