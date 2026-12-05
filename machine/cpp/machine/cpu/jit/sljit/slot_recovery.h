#pragma once

#include <compare>
#include <optional>
#include <vector>
#include "common/primitives.h"

namespace bmsx {

// A recipe supplies one raw lane. Frame offsets refer to immutable loop
// imports. A guest slot or retained field supplies its current SSA definition;
// its borrowers end before the storage is rebound.
struct NativeRecoverySource {
	// A dynamically computed boolean has a real tag lane but no payload to
	// copy, keep alive or reconstruct. Not a new machine or snapshot value.
	enum Kind : u32 { Backing, Immediate, Frame, Guest, Retained, NoPayload };
	Kind kind = Backing;
	u32 value = 0;
	static constexpr u32 retainedBase = 1u << 16;
	u32 owner() const { return kind == Retained ? retainedBase + value : value; }
	bool borrowed() const { return kind == Guest || kind == Retained; }
	auto operator<=>(const NativeRecoverySource&) const = default;
};

// Compiler arena, never allocated by generated code. A snapshot borrows two
// roots. Path-copy only the distinguishing bits of changed slot/lane keys;
// a wide register or an open result range does not size the map.
class NativeSlotRecovery {
public:
	using Root = u32;
	struct Map { Root lanes = 0, borrowers = 0; };
	static constexpr u32 lane(int slot, bool tag) { return 2u * slot + tag; }
	static constexpr u32 end = 2 * NativeRecoverySource::retainedBase;
	Map bind(Map map, u32 key, NativeRecoverySource source);
	NativeRecoverySource get(Map map, u32 key) const;
	bool same(Root a, Root b) const;
	template<class Visit> void each(Map map, u32 first, u32 limit, const Visit& visit) const {
		walk(map.lanes, first, limit, [&](const Node& n) { visit(n.key, n.source()); });
	}
	// The reverse index stores owner -> set of destination lanes. Rebinding
	// an owner visits its consumers, not the VM window or other recipes.
	bool hasBorrowers(Map map, u32 owner) const { return leaf(map.borrowers, owner) != nullptr; }
	template<class Visit> void forOwners(Map map, u32 first, u32 limit, const Visit& visit) const {
		walk(map.borrowers, first, limit, [&](const Node& n) { visit(n.key, n.left); });
	}
	template<class Visit> void eachBorrower(Root destinations, const Visit& visit) const {
		walk(destinations, 0, end, [&](const Node& n) { visit(n.key); });
	}
	void clear() { m_nodes.clear(); }

private:
	struct Leaf { u32 a = 0, b = 0; };
	struct Node {
		u32 key, bit, left, right;
		NativeRecoverySource source() const { return {NativeRecoverySource::Kind(left), right}; }
	};
	const Node* leaf(Root root, u32 key) const;
	Root set(Root root, u32 key, std::optional<Leaf> value);
	Root append(Node n) { m_nodes.push_back(n); return static_cast<Root>(m_nodes.size()); }
	template<class Visit> void walk(Root root, u32 first, u32 limit, const Visit& visit) const {
		if (!root) return;
		// Copy before visiting: deriving another root may grow the arena.
		const auto n = m_nodes[root - 1];
		if (!n.bit) {
			if (n.key >= first && n.key < limit) visit(n);
		} else {
			const auto mid = (n.key & (0u - 2u * n.bit)) + n.bit;
			if (first < mid && limit > mid - n.bit) walk(n.left, first, limit, visit);
			if (limit > mid && first < mid + n.bit) walk(n.right, first, limit, visit);
		}
	}
	std::vector<Node> m_nodes;
};

} // namespace bmsx
