#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/closure_layout.h"

#include <bit>

namespace bmsx {

// A side is reachable from exactly one guard, after the parent's grant
// debit. The VM slots and the inline activation records need not be current.
void NativeLowering::emitSideEntry() {
	auto& entry = m_workspace.entries[0];
	entry.guarded = sljit_emit_label(m_compiler);
	m_cache.enterBlock(*m_parentState);
	const auto& first = m_ir.front();
	auto& replay = m_admissionReplays[first.entryReplay];
	// Each inherited call admitted its own frame capacity. New fixed
	// accesses in virtual frames were checked against that exact prototype
	// by translateInlineOperation. The physical caller's window is dynamic.
	u32 slots = 0;
	std::array<u16, NATIVE_INLINE_DEPTH + 1> captures{};
	const auto* leaf = replay.activation;
	// A variable-work first block needs a physical input. Fixed side runs
	// inherit the parent's virtual top directly, as lj_snap_replay does.
	if (!first.progress.top.operand) emitTop(m_parentSnapshot->top, leaf);
	const u16 depth = leaf ? leaf->depth : 0;
	for (const auto& ir : m_ir) {
		if (!ir.frame) slots = std::max(slots, ir.requiredSlots);
		if (ir.frame <= depth) captures[ir.frame] = std::max(captures[ir.frame], ir.requiredCaptures);
	}
	const bool checkSlots = slots > (depth ? 0u : m_parentSnapshot->slots);
	auto checked = m_parentSnapshot->checkedStack;
	checked.slots = std::max(checked.slots, slots);
	const bool checkStack = !checked.covers(first.checkedStack);
	if (captures[depth] <= m_parentSnapshot->captures) captures[depth] = 0;
	for (auto* f = leaf; f; f = f->parent) if (f->closure.address) {
		if (captures[f->depth] > f->closure.captures) fault(sljit_emit_jump(m_compiler, SLJIT_JUMP), replay, m_cache.state());
		captures[f->depth] = 0;
	}
	unsigned scratch = (first.fieldParams.valuesIn || first.fieldParams.nodesIn || first.loop.id) ? 0xf :
		(checkSlots || !first.entryTypes.empty() || first.entryAlignment ? 4u : 0u);
	const bool checkClosure = first.closureReplay.has_value();
	if (checkClosure) scratch |= 4u;
	if (checkStack) scratch |= 5u; // R2: state, R0: stack/depth operand.
	if (std::ranges::any_of(captures, [](u16 c) { return c != 0; })) scratch |= 7u;
	m_cache.reserveScratch(scratch);
	if (checkSlots || checkStack || checkClosure) NativeBlockAbi::loadState(m_compiler, SLJIT_R2);
	if (checkClosure)
		fault(sljit_emit_cmp(m_compiler, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R2),
			offsetof(NativeBlockRunState, closure), SLJIT_IMM, m_rootClosure.address), m_admissionReplays[*first.closureReplay], m_cache.state());
	if (m_rootClosure.address) {
		if (captures[0] > m_rootClosure.captures) fault(sljit_emit_jump(m_compiler, SLJIT_JUMP), replay, m_cache.state());
		captures[0] = 0;
	}
	if (checkSlots) {
		fault(sljit_emit_cmp(m_compiler, SLJIT_LESS, SLJIT_MEM1(SLJIT_R2),
			offsetof(NativeBlockRunState, registerCapacity), SLJIT_IMM, slots), replay, m_cache.state());
	}
	emitTraceStackCheck(first.checkedStack, checked, replay);
	for (u16 frame = 0; frame <= depth; ++frame) if (captures[frame]) {
		auto* c = m_compiler;
		if (frame) sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_SP),
			NativeBlockAbi::closureOffset + (frame - 1) * sizeof(u32));
		else {
			NativeBlockAbi::loadState(c, SLJIT_R2);
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), offsetof(NativeBlockRunState, closure));
		}
		NativeBlockAbi::emitRamMask(c, SLJIT_R2, SLJIT_R2, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
		emitClosureCaptureCount(c, SLJIT_R2, SLJIT_R0, SLJIT_R1);
		fault(sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, captures[frame]), replay, m_cache.state());
	}
	if (first.loop.id) m_cache.releaseLoopImports();
	for (unsigned fields = first.fieldParams.valuesIn; fields; fields &= fields - 1) {
		const auto owner = NativeRecoverySource::retainedBase + NATIVE_LOCAL_VALUE_HOMES + std::countr_zero(fields);
		m_cache.preserveBorrowers(owner, owner + 1);
	}
	emitEntryProofs(0);
	entry.state = m_cache.state();
}

} // namespace bmsx
