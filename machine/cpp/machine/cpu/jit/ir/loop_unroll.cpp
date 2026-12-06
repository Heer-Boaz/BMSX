#include "machine/cpu/jit/ir/region.h"

namespace bmsx {

// lj_opt_loop.c:loop_unroll. Keep the observed first lap; only the second
// copy links to itself. Feed both to the same SSA/alias/type passes. A load
// in the private body can now consume the previous store's value on *both*
// predecessors. No heap operation or guard is run early to seed that PHI.
bool NativeIrRegion::unrollLoop(u16 inheritedFrames) {
	const size_t n = m_blocks.size();
	size_t rows = 0;
	for (size_t i = 0; i < n; ++i) {
		const auto& edges = m_blocks[i].successors;
		const size_t next = i + 1 == n ? 0 : i + 1;
		if (std::ranges::find(edges, next) == edges.end()) return false;
		m_blocks[i].values.firstRow = static_cast<u16>(rows);
		rows += m_blocks[i].instructions.size();
	}
	// Inherited activations already exist on entry. New CALLs need separate
	// restore descriptors: their top and suspended PC belong to this lap.
	const size_t newFrames = m_inlineFrames.size() - inheritedFrames;
	const auto copiedFrame = [&](u16 f) -> u16 { return f > inheritedFrames ? f + newFrames : f; };
	if (newFrames) {
		m_loopFrames.reserve(m_inlineFrames.size() + newFrames);
		m_loopFrames.assign(m_inlineFrames.begin(), m_inlineFrames.end());
		for (auto frame : m_inlineFrames.subspan(inheritedFrames)) {
			frame.parent = copiedFrame(frame.parent);
			m_loopFrames.push_back(frame);
		}
		m_inlineFrames = m_loopFrames;
	}

	// Rebuild instruction spans from row offsets: growing the arena may relocate it.
	m_instructions.reserve(2 * rows);
	for (size_t r = 0; r < rows; ++r) {
		auto& copy = m_instructions.emplace_back(m_instructions[r]);
		if (copy.newRef) {
			m_newReferences.push_back(m_newReferences[copy.newRef - 1]);
			copy.newRef = static_cast<NativeReferenceId>(m_newReferences.size());
			std::get<NativeReferencedSlot>(copy.operation).ref = copy.newRef;
		}
	}
	m_blocks.reserve(2 * n);
	const auto prefixEdge = [n](size_t e) { return e == n ? 2 * n : e == 0 ? n : e; };
	for (size_t i = 0; i < n; ++i) {
		auto& prefix = m_blocks[i];
		const size_t first = prefix.values.firstRow;
		const size_t length = (i + 1 == n ? rows : m_blocks[i + 1].values.firstRow) - first;
		prefix.instructions = std::span(m_instructions).subspan(first, length);
		auto& body = m_blocks.emplace_back(prefix);
		body.entry = NativeIrBlock::Local;
		body.peeledLoopHeader = i == 0;
		body.frame = copiedFrame(prefix.frame);
		body.instructions = std::span(m_instructions).subspan(rows + first, length);
		body.values.firstRow = static_cast<u16>(rows + first);
		for (auto& e : prefix.successors) e = prefixEdge(e);
		for (auto& e : body.successors) e += n; // Includes the external sentinel.
		if (auto* enter = std::get_if<NativeInlineEnter>(&body.instructions.back().operation)) {
			enter->continuation += n;
			enter->child = copiedFrame(enter->child);
			auto& original = std::get<NativeInlineEnter>(prefix.instructions.back().operation);
			original.continuation = static_cast<u16>(prefixEdge(original.continuation));
		}
	}
	return true;
}

} // namespace bmsx
