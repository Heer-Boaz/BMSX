#include "machine/cpu/jit/sljit/slot_recovery.h"

#include <bit>

namespace bmsx {

NativeSlotRecovery::Map NativeSlotRecovery::bind(Map map, u32 key, NativeRecoverySource source) {
	const auto old = get(map, key);
	if (old == source) return map;
	const auto borrower = [&](u32 slot, bool add) {
		const auto* found = leaf(map.borrowers, slot);
		const Root list = set(found ? found->left : 0, key, add ? std::optional(Leaf{}) : std::nullopt);
		map.borrowers = set(map.borrowers, slot, list ? std::optional(Leaf{list}) : std::nullopt);
	};
	if (old.borrowed()) borrower(old.owner(), false);
	if (source.borrowed()) borrower(source.owner(), true);
	map.lanes = set(map.lanes, key, source.kind ? std::optional(Leaf{source.kind, source.value}) : std::nullopt);
	return map;
}

NativeRecoverySource NativeSlotRecovery::get(Map map, u32 key) const {
	const auto* n = leaf(map.lanes, key);
	return n ? n->source() : NativeRecoverySource{};
}

const NativeSlotRecovery::Node* NativeSlotRecovery::leaf(Root root, u32 key) const {
	while (root) {
		const auto& n = m_nodes[root - 1];
		if (!n.bit) return n.key == key ? &n : nullptr;
		root = key & n.bit ? n.right : n.left;
	}
	return nullptr;
}

bool NativeSlotRecovery::same(Root a, Root b) const {
	if (a == b) return true;
	if (!a || !b) return false;
	const auto& x = m_nodes[a - 1];
	const auto& y = m_nodes[b - 1];
	if (x.bit != y.bit) return false;
	return x.bit ? same(x.left, y.left) && same(x.right, y.right) : x.key == y.key && x.left == y.left && x.right == y.right;
}

NativeSlotRecovery::Root NativeSlotRecovery::set(Root root, u32 key, std::optional<Leaf> value) {
	if (!root) return value ? append({key, 0, value->a, value->b}) : 0;
	auto n = m_nodes[root - 1];
	const u32 split = std::bit_floor(key ^ n.key);
	if (split > n.bit) {
		if (!value) return root;
		const Root leaf = append({key, 0, value->a, value->b});
		return key & split ? append({key, split, root, leaf}) : append({key, split, leaf, root});
	}
	if (!n.bit) {
		if (!value) return 0;
		return n.left == value->a && n.right == value->b ? root : append({key, 0, value->a, value->b});
	}
	auto& child = key & n.bit ? n.right : n.left;
	const Root next = set(child, key, value);
	if (next == child) return root;
	child = next;
	return n.left && n.right ? append(n) : n.left | n.right;
}

} // namespace bmsx
