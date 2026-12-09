#include "machine/cpu/jit/ir/region.h"

namespace bmsx {

void NativeReferenceValues::forward(std::span<NativeIrBlock> blocks, std::span<const NativeInstruction> rows,
	std::span<NativeNewReference> refs, std::span<const NativeImageConstant> constants) {
	m_live.clear(); m_uses.clear(); m_ranges.resize(refs.size());
	const auto fresh = [&](NativeValueId v) {
		if (!v.defined() || v.lane < 0) return false;
		const auto& op = rows[v.instruction()].operation;
		return std::holds_alternative<NativeTableAllocation>(op) || std::holds_alternative<NativeTemplateCopy>(op);
	};
	// aa_table: two separately allocated tables cannot alias. Distinct slot
	// names alone prove nothing. A clear/call discards both address and value.
	const auto disjoint = [&](NativeValueId a, NativeValueId b) { return a != b && fresh(a) && fresh(b); };
	size_t entry = 0, allocation = rows.size();
	m_stores.clear();
	for (u16 b = 0; b < blocks.size(); ++b) {
		auto& block = blocks[b];
		if (!b || block.entry != NativeIrBlock::Local || block.peeledLoopHeader
			|| std::ranges::find(blocks[b-1].successors, b) == blocks[b-1].successors.end()) {
			m_live.clear(); entry = b;
			m_stores.clear(); allocation = rows.size();
		}
		const auto origin = [&](NativeValueId id) { return nativeTraceOrigin(blocks, b, entry, id); };
		for (u16 r = 0; r < block.instructions.size(); ++r) {
			auto& row = block.instructions[r];
			auto& names = block.values.rows[r];
			const auto operand = [&](NativeValueRef selector, NativeValueId id) -> std::optional<Value> {
				return selector < 0 ? nativeImageConstant(constants, -1-selector) : block.values.literal(rows, id);
			};
			const auto keyFor = [&](NativeTableKey kind, i32 k) -> Key {
				if (kind == NativeTableKey::Integer) return {valueInteger(k), {}};
				if (kind == NativeTableKey::Field) return {nativeImageConstant(constants, k), {}};
				const auto id = origin(names.inputs[1]);
				const auto bits = operand(k, id);
				return {bits ? std::optional(canonicalTableKey(*bits)) : std::nullopt, id};
			};
			const auto receiver = origin(names.inputs[0]);
			// fwd_href_tnew / lj_opt_fwd_href_nokey: a new table has no hash
			// mapping until a possibly aliasing store introduces the key. A
			// rehash can invalidate every address without introducing any
			// *other* nonnumeric key. Numeric array slots can move to the hash.
			const auto proveMiss = [&](NativeAbsentKey& guard, const Key& key) {
				guard.freshMiss = fresh(receiver) && receiver.instruction() >= allocation
					&& guard.keyTag != ValueTag::Integer && guard.keyTag != ValueTag::Float
					&& std::ranges::none_of(m_stores, [&](const StoreKey& s) {
						return !disjoint(receiver, s.receiver) && (!s.key || !key.literal || s.key == key.literal);
					});
			};
			if (row.newRef) {
				const auto& op = std::get<NativeReferencedSlot>(row.operation);
				auto& def = refs[row.newRef-1];
				const auto key = keyFor(def.keyKind, def.key);
				proveMiss(def.guard, key);
				if (allocation != rows.size()) m_stores.push_back({receiver, key.literal});
				std::erase_if(m_live, [&](const Fact& f) { return !disjoint(f.receiver, receiver); });
				m_ranges[row.newRef-1] = {b, r, b, r, {}};
				m_live.push_back({row.newRef, receiver, origin(names.inputs[2]), key, op.value, true, true});
				continue;
			}
			if (nativeHeapEffect(row) == NativeHeapEffect::Boundary) {
				m_live.clear(); m_stores.clear();
				// Only an empty TNEW proves a miss (fwd_href_tnew); TDUP keys are its template's.
				allocation = std::holds_alternative<NativeTableAllocation>(row.operation) ? block.values.firstRow + r : rows.size();
				continue;
			}
			if (auto* miss = std::get_if<NativeMissingIndex>(&row.operation)) {
				proveMiss(miss->guard, keyFor(miss->keyKind, miss->key));
				continue;
			}
			auto* op = std::get_if<NativeTableAccess>(&row.operation);
			if (!op) continue;
			const bool write = op->mode == NativeTableMode::Write;
			const auto key = keyFor(op->keyKind, op->key);
			if (write && allocation != rows.size()) m_stores.push_back({receiver, key.literal});
			if (m_live.empty()) continue;
			Fact* hit = nullptr;
			for (auto& f : m_live) {
				if (disjoint(f.receiver, receiver) || (key.literal && f.key.literal && *key.literal != *f.key.literal)) continue;
				const bool sameKey = (key.literal && key.literal == f.key.literal)
					|| (!key.literal && !f.key.literal && key.value.site && !key.value.open() && key.value == f.key.value);
				if (!receiver.open() && receiver == f.receiver && sameKey) hit = &f;
				else if (write) f.valueKnown = f.present = false;
			}
			// A slot containing nil is not an own value. Only a bare table or
			// a dominating non-nil HSTORE permits omitting the metamethod lookup.
			if (!hit || op->mode == NativeTableMode::ReadMethod || op->prototype) continue;
			const bool direct = hit->present || refs[hit->ref-1].guard.bare;
			if (direct) {
				const auto source = hit->source;
				if (!write && hit->valueKnown && (source < 0 ? nativeImageConstant(constants, -1-source).has_value()
					: origin(block.values.before(block.instructions, r, source)) == hit->stored)) {
					row.operation = NativeMove{.result = static_cast<u16>(op->value), .source = source, .conversion = ValueMoveKind::Copy};
					row.slots = std::get<NativeMove>(row.operation).slots();
					names.result = hit->stored;
					continue;
				}
				m_uses.push_back({b, r, hit->ref, hit->present});
				auto& range = m_ranges[hit->ref-1]; range.lastBlock = b; range.lastRow = r;
			}
			if (write) {
				hit->stored = origin(names.inputs[2]);
				hit->source = op->value;
				hit->valueKnown = direct;
				const auto bits = operand(op->value, hit->stored);
				hit->present = direct && bits && !isNil(*bits);
			}
		}
	}
	// The initial consumer uses the return register regardless of pressure.
	// Only references with another use need a physical lifetime. Select from
	// the existing native frame; independent traces never exchange raw slots.
	constexpr u8 first = NATIVE_OWN_FIELD_TEMPORARIES + NATIVE_REGION_FIELD_HOMES;
	std::array<size_t, NATIVE_TABLE_REF_HOMES> freeAt{};
	for (auto& range : m_ranges) {
		const auto begin = blocks[range.block].values.firstRow + range.row;
		const auto last = blocks[range.lastBlock].values.firstRow + range.lastRow;
		if (begin == last) continue;
		for (u8 h = first; h < NATIVE_TABLE_REF_HOMES; ++h) if (freeAt[h] <= size_t(begin)) {
			range.home = h; freeAt[h] = last + 1;
			std::get<NativeReferencedSlot>(blocks[range.block].instructions[range.row].operation).home = h;
			for (u16 b = range.block; b < range.lastBlock; ++b) {
				blocks[b].arrayRefsOut |= 1u << h; blocks[b+1].arrayRefsIn |= 1u << h;
			}
			break;
		}
	}
	for (const auto& use : m_uses) {
		const auto home = m_ranges[use.ref-1].home;
		if (!home) continue;
		auto& row = blocks[use.block].instructions[use.row];
		const auto& op = std::get<NativeTableAccess>(row.operation);
		row.operation = NativeReferencedSlot{{op.value, op.receiver, op.key, op.keyKind, op.mode == NativeTableMode::Write}, use.ref, home, use.wasNonNil};
		// Its guest inputs/output still describe the issuing bytecode.
	}
}

// lj_opt_dse_ahstore: drop a must-alias write only on an uninterrupted
// path. A guard may expose the earlier store in a snapshot. A load (also
// LEN), call or device effect can observe it even without an explicit guard.
// Each block is a single admitted instruction group with at most 64 rows.
void NativeReferenceValues::eliminateStores(NativeIrBlock& block) {
	std::array<u8, NATIVE_BLOCK_MAX_INSTRUCTIONS> stores;
	unsigned count = 0;
	for (size_t r = 0; r < block.instructions.size(); ++r) {
		auto& row = block.instructions[r];
		const auto& op = row.operation;
		if (row.slow || row.replay || row.newRef) count = 0;
		auto* store = std::get_if<NativeReferencedSlot>(&row.operation);
		if (store && store->write) {
			bool found = false;
			for (unsigned i = count; i; --i) {
				auto& prior = std::get<NativeReferencedSlot>(block.instructions[stores[i-1]].operation);
				if (prior.ref != store->ref) continue;
				// Separate live NEWREF names cannot alias: a possibly
				// relocating insertion killed the old proof in forward().
				if (block.values.rows[stores[i-1]].inputs[2] == block.values.rows[r].inputs[2])
					store->elided = NativeReferencedSlot::SameValue;
				else { prior.elided = NativeReferencedSlot::Overwritten; stores[i-1] = r; }
				found = true; break;
			}
			if (!found) stores[count++] = r;
		} else if (!std::holds_alternative<NativeLiteral>(op) && !std::holds_alternative<NativeMove>(op)
			&& !std::holds_alternative<NativeConstantLoad>(op) && !std::holds_alternative<NativeClearSlots>(op)
			&& !std::holds_alternative<NativeArithmetic>(op) && !std::holds_alternative<NativeNot>(op)) count = 0;
	}
}

} // namespace bmsx
