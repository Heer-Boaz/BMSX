#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/table.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

// rec_idx_key: an empty hash proves absence with one guard. Otherwise HREF
// follows this string's own collision chain; a matching tombstone is absent.
// R0 stays the current receiver. No host call or guest-visible effect.
void NativeLowering::emitPrototypeReceiver(u16 terminal, StringId key, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	const auto& leaf = m_prototypes[terminal - 1];
	if (leaf.receiverTag == ValueTag::String) {
		// The root is nil or a table. SELF keeps the original String in its
		// argument slot; it is never used as a table address.
		const auto root = reinterpret_cast<sljit_sw>(&m_bindings.cpu->m_heap.stringIndexTable);
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM0(), root + VALUE_HEADER_BYTE_OFFSET,
			SLJIT_IMM, u8(ValueTag::Table)), exit, m_cache.state());
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R0, 0, SLJIT_MEM0(), root + VALUE_LOW_WORD_BYTE_OFFSET);
		NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	}
	const auto guardAbsent = [&](bool empty) {
		if (empty) {
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Hash),
				SLJIT_IMM, 0), exit, m_cache.state());
		} else {
			const auto misses = emitStringProbe(c, SLJIT_R0, key);
			sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R1), u32(HashNodeField::ValueTag));
			fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, u8(ValueTag::Nil)), exit, m_cache.state());
			auto* absent = sljit_emit_label(c);
			for (auto* miss : misses) sljit_set_label(miss, absent);
		}
	};
	for (const auto& link : m_prototypes.subspan(terminal - 1 - leaf.links, leaf.links)) {
		guardAbsent(link.emptyReceiver);
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Metatable));
		fault(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0), exit, m_cache.state());
		NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
		const auto method = emitFieldImport({INDEX_KEY, link.hit}, SLJIT_R0, false, ValueTag::Table, exit, {});
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R0, 0, SLJIT_MEM1(method.base), method.offset + u32(HashNodeField::ValueWord));
		NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	}
	if (leaf.tag == ValueTag::Nil) {
		guardAbsent(leaf.emptyReceiver);
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), u32(TableHeader::Metatable),
			SLJIT_IMM, 0), exit, m_cache.state());
	}
}

} // namespace bmsx
