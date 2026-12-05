#include "machine/cpu/jit/ir/region.h"

namespace bmsx {

// snapshot_framelinks records a physical extent independent of maxslot;
// asm_head_side inherits an already checked extent. BMSX lowers slot stores
// directly into the thread's value planes and restores into retained control
// records. Both must fit *before* execution, not just at asm_tail_link.
void NativeIrRegion::planTraceStack(NativeCompileSpecializations specs) {
	// One head admits the largest extent used by this trace. No internal
	// block is callable; even a guard after an inline return retains it.
	auto checked = specs.parentSnapshot ? specs.parentSnapshot->checkedStack : NativeTraceStack{};
	for (const auto& block : m_blocks) {
		if (!block.frame) checked.slots = std::max(checked.slots, block.requiredSlots);
		if (const auto* ret = std::get_if<NativeInlineReturn>(&block.instructions.back().operation);
			ret && !specs.inlineFrames[block.frame - 1].parent && ret->received)
			checked.rootResults = std::max(checked.rootResults, static_cast<u16>(ret->result + ret->received));
		if (const auto* enter = std::get_if<NativeInlineEnter>(&block.instructions.back().operation)) {
			const auto& frame = specs.inlineFrames[enter->child - 1];
			checked.include({std::max(frame.base + frame.target.capacity, m_blocks[block.successors[0]].requiredSlots), frame.depth});
		}
	}
	for (auto& block : m_blocks) block.checkedStack = checked;
}

} // namespace bmsx
