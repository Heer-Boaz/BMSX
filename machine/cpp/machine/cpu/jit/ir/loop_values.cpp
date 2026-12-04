#include "machine/cpu/jit/ir/region.h"

namespace bmsx {
void NativeLoopValues::plan(std::span<NativeIrBlock> blocks) {
	m_loopMembers.clear();
	size_t reads = 0;
	bool backedge = false;
	for (size_t i = 0; i < blocks.size(); ++i) {
		const auto& block = blocks[i];
		backedge |= block.nativeSuccessor && std::ranges::min(block.successors) <= i;
		for (const auto& inst : block.instructions)
			if (auto* up = std::get_if<NativeUpvalueAccess>(&inst.operation)) reads += up->access == NativeAccess::Read;
	}
	if (!reads || !backedge) return;
	m_imports.clear();
	m_imports.reserve(reads);
	m_number.assign(blocks.size(), 0);
	m_path.clear();
	m_members.clear();
	constexpr u16 closed = std::numeric_limits<u16>::max();
	for (size_t i = 0; i < blocks.size(); ++i) {
		const auto& block = blocks[i];
		// A CALL or RET crosses an activation and ends the component. A loop
		// wholly inside a private callee imports from that callee's live closure.
		if (!block.nativeSuccessor || !std::ranges::all_of(block.instructions,
			[](const auto& row) {
				const auto effect = nativeHeapEffect(row.operation);
				return effect == NativeHeapEffect::None || effect == NativeHeapEffect::ExistingElement;
			})) m_number[i] = closed;
	}

	// Nonrecursive Tarjan: only members of the same cyclic component can
	// inherit an import on *all* its internal paths. A loop with an effectful
	// arm can still have a smaller effect-free cycle on its other arm.
	u16 serial = 0;
	const auto enter = [&](u16 i) {
		m_number[i] = ++serial;
		m_path.push_back({i, serial});
		m_members.push_back(i);
	};
	for (u16 root = 0; root < blocks.size(); ++root) {
		if (m_number[root]) continue;
		enter(root);
		while (!m_path.empty()) {
			auto& visit = m_path.back();
			const auto& edges = blocks[visit.block].successors;
			if (visit.edge < edges.size()) {
				const auto target = edges[visit.edge++];
				if (target == blocks.size()) continue;
				if (!m_number[target]) enter(static_cast<u16>(target));
				else visit.low = std::min(visit.low, m_number[target]);
				continue;
			}
			const auto [block, low, edge] = visit;
			m_path.pop_back();
			if (!m_path.empty()) m_path.back().low = std::min(m_path.back().low, low);
			if (low != m_number[block]) continue;
			size_t start = m_members.size();
			do { m_number[m_members[--start]] = closed; } while (m_members[start] != block);
			const auto members = std::span(m_members).subspan(start);
			if (members.size() > 1 || std::ranges::find(edges, block) != edges.end()) {
				m_counts.clear();
				for (const auto member : members)
					for (const auto& row : blocks[member].instructions)
						if (auto* up = std::get_if<NativeUpvalueAccess>(&row.operation)) m_counts.push_back(up->capture);
				std::ranges::sort(m_counts);
				// Allocate the limited frame homes to the most frequent names.
				struct Candidate { u16 capture; size_t count; };
				std::array<Candidate, NATIVE_LOOP_CAPTURE_HOMES> homes{};
				for (size_t i = 0; i < m_counts.size();) {
					const auto capture = m_counts[i];
					const size_t first = i++;
					while (i < m_counts.size() && m_counts[i] == capture) ++i;
					auto at = std::ranges::find_if(homes, [&](auto home) { return home.count < i - first; });
					if (at != homes.end()) {
						std::move_backward(at, homes.end() - 1, homes.end());
						*at = {capture, i - first};
					}
				}
				const auto begin = m_imports.size();
				for (const auto& home : homes) if (home.count) m_imports.push_back(home.capture);
				const auto imports = std::span(m_imports).subspan(begin);
				if (!imports.empty()) for (const auto member : members) {
					auto& ir = blocks[member];
					m_loopMembers.push_back(member);
					ir.loop = {static_cast<u16>(block + 1), imports};
					ir.requiredCaptures = *std::ranges::max_element(imports) + 1u;
					for (auto& row : ir.instructions) {
						auto* up = std::get_if<NativeUpvalueAccess>(&row.operation);
						if (!up) continue;
						const auto home = std::ranges::find(imports, up->capture);
						if (home != imports.end()) up->loopHome = static_cast<u8>(home - imports.begin());
					}
				}
			}
			m_members.resize(start);
		}
	}
}

} // namespace bmsx
