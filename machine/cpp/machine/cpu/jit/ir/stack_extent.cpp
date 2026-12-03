#include "machine/cpu/jit/ir/region.h"

namespace bmsx {

// snapshot_framelinks records a physical extent independent of maxslot;
// asm_head_side inherits an already checked extent. BMSX lowers slot stores
// directly into the thread's value planes and restores into retained control
// records. Both must fit *before* execution, not just at asm_tail_link.
void NativeIrRegion::planTraceStack(NativeCompileSpecializations specs) {
	if (specs.inlineFrames.size() > specs.inheritedFrames) {
		for (auto& block : m_blocks) {
			if (const auto* enter = std::get_if<NativeInlineEnter>(&block.instructions.back().operation)) {
				const auto& frame = specs.inlineFrames[enter->child - 1];
				block.checkedStack = {std::max(frame.base + frame.target.capacity, m_blocks[block.successors[0]].requiredSlots),
					frame.depth};
			}
		}
		// A public suffix may enter without running the earlier calls. Its
		// independent guard admits only frames reachable on executable edges.
		m_flow.reset(m_blocks, [](const auto& b) { return b.successors; });
		m_flow.solve([&](size_t i) {
			auto& b = m_blocks[i];
			const auto before = b.checkedStack;
			for (auto target : b.successors) if (target < m_blocks.size()) b.checkedStack.include(m_blocks[target].checkedStack);
			return !before.covers(b.checkedStack);
		});
	}
	if (specs.parentSnapshot) {
		// A side has exactly one entry. Even after an inline return, its
		// guards can pass the whole admitted extent to their own children.
		auto checked = specs.parentSnapshot->checkedStack;
		checked.include(m_blocks.front().checkedStack);
		for (const auto& b : m_blocks) if (!b.frame) checked.slots = std::max(checked.slots, b.requiredSlots);
		for (auto& b : m_blocks) b.checkedStack = checked;
	} else {
		// Each virtual frame on a root has one lexical CALL. Its private
		// guards inherit that public entry's proof, including sibling calls.
		m_frameStacks.resize(specs.inlineFrames.size());
		for (const auto& b : m_blocks) if (!b.frame) {
			if (const auto* enter = std::get_if<NativeInlineEnter>(&b.instructions.back().operation)) {
				auto& checked = m_frameStacks[enter->child - 1];
				checked = b.checkedStack;
				checked.slots = std::max(checked.slots, b.requiredSlots);
			}
		}
		for (size_t i = 0; i < specs.inlineFrames.size(); ++i)
			if (const auto parent = specs.inlineFrames[i].parent) m_frameStacks[i] = m_frameStacks[parent - 1];
		for (auto& b : m_blocks) if (b.frame) b.checkedStack = m_frameStacks[b.frame - 1];
	}
}

} // namespace bmsx
