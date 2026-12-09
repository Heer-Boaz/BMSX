#include "machine/cpu/jit/ir/liveness.h"

#include <algorithm>
#include <array>
#include <bit>
#include <limits>

#include "machine/cpu/jit/ir/region.h"

namespace bmsx {
void NativeRegisterUses::analyze(std::span<const NativeIrBlock> blocks, NativeBackwardFlow& flow) {
	m_entryRegisters.clear();
	size_t maxBlockLength = 0;
	for (const auto& block : blocks)
		maxBlockLength = std::max(maxBlockLength, block.instructions.size());
	if (maxBlockLength > 1) m_nextUses.reserve(maxBlockLength * 8);
	if (!flow.hasEdge()) {
		m_liveWordCount = 0;
		m_entryLive.clear();
		return;
	}

	for (const auto& block : blocks)
		for (const auto& inst : block.instructions) {
			const auto& access = inst.slots;
			for (int guest : access.reads)
				if (guest >= 0) m_entryRegisters.push_back(guest);
			for (int guest : inst.recordOperands()) if (guest >= 0) m_entryRegisters.push_back(guest);
			for (auto arg : inst.rangeInputs())
				if (arg.slot >= 0) m_entryRegisters.push_back(arg.slot);
			// Only individually produced payloads can occupy a host binding.
			// Include them when their next access is inside an open range.
			if (access.writes.count == 1) m_entryRegisters.push_back(access.writes.first);
		}
	std::sort(m_entryRegisters.begin(), m_entryRegisters.end());
	m_entryRegisters.erase(std::unique(m_entryRegisters.begin(), m_entryRegisters.end()), m_entryRegisters.end());

	// Index only slots that might be live. One wide register selector does not
	// make every intervening slot participate in the fixed point.
	m_liveWordCount = (m_entryRegisters.size() + 63u) / 64u;
	m_entryLive.assign(blocks.size() * m_liveWordCount, 0);
	if (m_liveWordCount == 0)
		return;
	m_localLive.assign(m_entryLive.size() * 2u, 0);
	const auto uses = std::span(m_localLive).first(m_entryLive.size());
	const auto definitions = std::span(m_localLive).last(m_entryLive.size());
	for (size_t i = 0; i < blocks.size(); ++i) {
		const size_t base = i * m_liveWordCount;
		for (const auto& inst : blocks[i].instructions) {
			const auto& access = inst.slots;
			const auto read = [&](int guest) {
				if (guest < 0) return;
				const size_t reg = std::lower_bound(m_entryRegisters.begin(), m_entryRegisters.end(), guest)
					- m_entryRegisters.begin();
				const size_t word = base + reg / 64u;
				uses[word] |= (u64{1} << (reg % 64u)) & ~definitions[word];
			};
			for (int guest : access.reads) read(guest);
			for (auto arg : inst.rangeInputs()) read(arg.slot);
			for (int guest : inst.recordOperands()) read(guest);
			const auto markRange = [&](NativeSlotRange range, bool write) {
				const int end = range.end();
				for (auto reg = std::lower_bound(m_entryRegisters.begin(), m_entryRegisters.end(), static_cast<int>(range.first));
					reg != m_entryRegisters.end() && *reg < end; ++reg) {
					const size_t index = reg - m_entryRegisters.begin(), word = base + index / 64u;
					const u64 bit = u64{1} << (index % 64u);
					if (write) definitions[word] |= bit;
					else uses[word] |= bit & ~definitions[word];
				}
			};
			if (access.readsRange.count != 0 || access.readsRange.open) markRange(access.readsRange, false);
			// Iterator admission and stepping leave their outputs untouched on a miss.
			if (access.writes.count != 0 && !access.writes.open
				&& !std::holds_alternative<NativeTableIterator>(inst.operation) && !std::holds_alternative<NativeIsNext>(inst.operation)) markRange(access.writes, true);
		}
	}

	flow.solve([&](size_t i) {
		const auto [left, right] = blocks[i].successors;
		bool changed = false;
		for (size_t word = 0; word < m_liveWordCount; ++word) {
			u64 liveOut = 0;
			if (left != blocks.size()) liveOut = m_entryLive[left * m_liveWordCount + word];
			if (right != blocks.size() && right != left) liveOut |= m_entryLive[right * m_liveWordCount + word];
			const size_t slot = i * m_liveWordCount + word;
			const u64 live = uses[slot] | (liveOut & ~definitions[slot]);
			changed |= m_entryLive[slot] != live;
			m_entryLive[slot] = live;
		}
		return changed;
	});

}

bool NativeRegisterUses::entryReads(size_t block, int guest) const {
	const auto found = std::lower_bound(m_entryRegisters.begin(), m_entryRegisters.end(), guest);
	if (found == m_entryRegisters.end() || *found != guest)
		return false;
	const size_t reg = found - m_entryRegisters.begin();
	return (m_entryLive[block * m_liveWordCount + reg / 64u] & (u64{1} << (reg % 64u))) != 0;
}

void NativeRegisterUses::beginBlock(const NativeIrBlock& block, size_t count) {
	const auto instructions = block.instructions.first(count);
	m_liveHomes = unsigned(block.fieldParams.valuesOut) << NATIVE_LOCAL_VALUE_HOMES;
	m_liveRefs = block.tableRefsOut();
	m_refReads.fill(0); m_refDefs.fill(0);
	static_assert(NATIVE_BLOCK_MAX_INSTRUCTIONS <= std::numeric_limits<u64>::digits);
	m_instructions = instructions;
	m_observers = 0;
	m_deadAfter = count == block.instructions.size() ? Interval{static_cast<int>(block.deadAfter.first), static_cast<int>(block.deadAfter.end)} : Interval{};
	m_nextUses.clear();
	m_homeReads.fill(0); m_homeDefs.fill(0);
	for (size_t i = 0; i < instructions.size(); ++i) {
		const auto& row = instructions[i];
		const auto& access = row.slots;
		const u64 position = u64{1} << i;
		// JMP observes only the edge state, after the compiler's dead tail
		// has been dropped. A guard/VM transition can see the earlier state.
		if (row.slow || row.replay || (nativeOperationFlow(row.operation) != NativeOperationFlow::Linear
			&& !std::holds_alternative<NativeJump>(row.operation))) m_observers |= position;
		if (const auto* read = std::get_if<NativeForwardedLoad>(&instructions[i].operation))
			m_homeReads[read->home] |= position;
		else if (const auto* ref = std::get_if<NativeReferencedSlot>(&row.operation); ref && ref->home)
			(row.newRef ? m_refDefs : m_refReads)[*ref->home] |= position;
		else if (const auto* op = std::get_if<NativeTableAccess>(&instructions[i].operation)) {
			if (op->retainValue) m_homeDefs[op->retainValue->home] |= position;
			if (const auto node = block.nodeOperand(*op, i))
				(node->input ? m_refReads : m_refDefs)[node->home] |= position;
			if (const auto ref = op->arrayLayout) {
				auto& uses = ref->input ? m_refReads : m_refDefs;
				uses[ref->size] |= position;
				uses[ref->vector] |= position;
			}
		}
		// Normalize this instruction's reads and writes to disjoint intervals
		// before the sweep: an aliased input/output must not cancel its bit.
		std::array<NativeSlotRange, NATIVE_RECORD_FIELDS_MAX + 1> ranges;
		size_t count = 0;
		const auto insert = [&](NativeSlotRange range) {
			size_t index = count++;
			while (index != 0 && range.first < ranges[index - 1].first) {
				ranges[index] = ranges[index - 1];
				--index;
			}
			ranges[index] = range;
		};
		for (const auto range : {access.readsRange, access.writes})
			if (range.count != 0 || range.open) insert(range);
		for (const int guest : access.reads)
			if (guest >= 0) insert({static_cast<u16>(guest), 1});
		for (int guest : row.recordOperands()) if (guest >= 0) insert({static_cast<u16>(guest), 1});
		for (auto arg : row.rangeInputs())
			if (arg.slot >= 0) insert({static_cast<u16>(arg.slot), 1});
		if (count == 0) continue;
		int first = ranges[0].first, end = ranges[0].end();
		for (size_t range = 1; range < count; ++range) {
			if (static_cast<int>(ranges[range].first) <= end) {
				end = std::max(end, ranges[range].end());
			} else {
				m_nextUses.push_back({first, position});
				m_nextUses.push_back({end, position});
				first = ranges[range].first;
				end = ranges[range].end();
			}
		}
		m_nextUses.push_back({first, position});
		m_nextUses.push_back({end, position});
	}

	NativeSlotBoundary::seal(m_nextUses, 0);
}

void NativeRegisterUses::entryOverwrites(size_t prefix, std::vector<Interval>& ranges) const {
	for (size_t i = 1; i < m_nextUses.size(); ++i) {
		const auto& event = m_nextUses[i - 1];
		const size_t row = std::countr_zero(event.rows);
		if (row >= prefix) continue;
		const auto& a = m_instructions[row].slots;
		const int first = std::max(event.slot, static_cast<int>(a.writes.first));
		const int end = std::min(m_nextUses[i].slot, a.writes.end());
		if (first >= end) continue;
		// In this prefix only CLEAR can have more than one destination, and
		// it reads no slots. A read/modify/write still needs its old value.
		if (std::ranges::any_of(a.reads, [&](int r) { return r >= first && r < end; })
			|| (static_cast<int>(a.readsRange.first) < end && a.readsRange.end() > first && (a.readsRange.count || a.readsRange.open))) continue;
		ranges.push_back({first, end});
	}
}

int NativeRegisterUses::nextUse(size_t nextInstruction, int guest) const {
	if (nextInstruction >= m_instructions.size())
		return std::numeric_limits<int>::max();
	const u64 positions = NativeSlotBoundary::at(m_nextUses, guest) >> nextInstruction;
	return positions != 0 ? std::countr_zero(positions) : std::numeric_limits<int>::max();
}

static int nextPrivateRead(size_t nextInstruction, size_t end, u64 reads, u64 definitions, bool liveOut) {
	if (nextInstruction < end) {
		const int use = std::countr_zero(reads >> nextInstruction);
		const auto defs = definitions >> nextInstruction;
		if (use < std::countr_zero(defs)) return use;
		if (defs) return std::numeric_limits<int>::max();
	}
	return liveOut ? static_cast<int>(end - nextInstruction) : std::numeric_limits<int>::max();
}

int NativeRegisterUses::nextRetainedRead(size_t nextInstruction, u8 home) const {
	return nextPrivateRead(nextInstruction, m_instructions.size(), m_homeReads[home], m_homeDefs[home], m_liveHomes & (1u << home));
}

int NativeRegisterUses::nextRefRead(size_t nextInstruction, u8 home) const {
	return nextPrivateRead(nextInstruction, m_instructions.size(), m_refReads[home], m_refDefs[home], m_liveRefs & (1u << home));
}

NativeRegisterUses::Use NativeRegisterUses::guestUse(size_t first, int guest) const {
	constexpr int never = std::numeric_limits<int>::max();
	const auto reads = [&](size_t row) {
		const auto& access = m_instructions[row].slots;
		for (int slot : m_instructions[row].recordOperands()) if (guest == slot) return true;
		for (auto arg : m_instructions[row].rangeInputs()) if (arg.slot == guest) return true;
		return std::ranges::find(access.reads, guest) != access.reads.end()
			|| (guest >= static_cast<int>(access.readsRange.first) && guest < access.readsRange.end());
	};
	const auto dies = [&](size_t start, int distance) {
		const auto observers = start < m_instructions.size() ? m_observers >> start : 0;
		if (observers && std::countr_zero(observers) <= distance) return false;
		if (distance == never) return m_deadAfter.first <= guest && guest < m_deadAfter.end;
		return !m_instructions[start + distance].slots.writes.open && !reads(start + distance);
	};
	const int distance = nextUse(first, guest);
	if (distance != never && reads(first + distance)) {
		if (distance == 0 && !(m_observers & (u64{1} << first)) && dies(first + 1, nextUse(first + 1, guest)))
			return {0, Use::LastInput};
		return {distance};
	}
	return {never, dies(first, distance) ? Use::Dead : Use::Live};
}

NativeOperandDemand NativeRegisterUses::nextOperandDemand(size_t nextInstruction, int guest) const {
	const int distance = nextUse(nextInstruction, guest);
	if (distance == std::numeric_limits<int>::max()) return NativeOperandDemand::None;
	const auto& row = m_instructions[nextInstruction + distance];
	for (auto arg : row.rangeInputs()) if (arg.slot == guest) return NativeOperandDemand::Value;
	for (int slot : row.recordOperands()) if (guest == slot) return NativeOperandDemand::Value;
	const auto& reads = row.slots.reads;
	if (std::ranges::find(reads, guest) == reads.end()) return NativeOperandDemand::None;
	if (std::holds_alternative<NativeTruthBranch>(row.operation)) return NativeOperandDemand::Tag;
	if (const auto* op = std::get_if<NativeNot>(&row.operation))
		return op->sourceTruthy ? NativeOperandDemand::None : NativeOperandDemand::Tag;
	if (const auto* move = std::get_if<NativeMove>(&row.operation)) {
		if (move->conversion == ValueMoveKind::Copy ? move->copyTag.has_value() : move->conversionCheck == NativeTagCheck::Proved)
			return NativeOperandDemand::Payload;
	}
	if (const auto* cmp = std::get_if<NativeComparison>(&row.operation)) {
		if (std::holds_alternative<NativeStringSliceEquality>(cmp->strategy)) return NativeOperandDemand::Value;
		if (const auto* eq = std::get_if<NativeTaggedEquality>(&cmp->strategy)) {
			const bool dynamic = !eq->knownBoth && guest == (eq->knownLeft ? cmp->right : cmp->left);
			if (eq->tag <= ValueTag::True) return dynamic ? NativeOperandDemand::Tag : NativeOperandDemand::None;
			if (!dynamic) return NativeOperandDemand::Payload;
		} else {
			const auto strategy = std::get<NativeComparisonStrategy>(cmp->strategy);
			if (strategy == NativeComparisonStrategy::Word || strategy == NativeComparisonStrategy::Float
				|| (strategy == NativeComparisonStrategy::LeftInteger && guest != cmp->right)
				|| (strategy == NativeComparisonStrategy::RightInteger && guest != cmp->left))
				return NativeOperandDemand::Payload;
		}
	}
	return NativeOperandDemand::Value;
}

} // namespace bmsx
