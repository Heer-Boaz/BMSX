#include "machine/cpu/jit/ir/region.h"

namespace bmsx {
namespace {

// The numeric loop supplies the index, stop and step slots directly. The
// loop PHIs still have to prove those values reach the actual indexed use.
struct Induction {
	NativeValueId index;
	NativeLoopInteger stop, step;
};
struct Lap {
	std::span<NativeIrBlock> blocks;
	std::span<const NativeInstruction> rows;
	const NativeCompileSpecializations& specs;

	NativeValueId origin(size_t b, NativeValueId ref) const { return nativeTraceOrigin(blocks, b, 0, ref); }
	std::optional<NativeValueId> back(NativeValueId phi) const {
		if (phi.site != blocks.front().values.parameterSite || phi.lane < 0) return {};
		const auto rhs = blocks.back().outgoingValue(phi.lane);
		return rhs ? std::optional(origin(blocks.size() - 1, *rhs)) : std::nullopt;
	}
	std::optional<i32> literal(NativeValueId ref) const {
		if (!ref.defined()) return {};
		const auto k = ref.lane < 0 ? nativeImageConstant(specs.imageConstants, -1 - ref.lane)
			: blocks.front().values.literal(rows, ref);
		return k && valueIsInteger(*k) ? std::optional(asInteger(*k)) : std::nullopt;
	}
	std::optional<NativeLoopInteger> invariant(NativeValueId ref) const {
		if (const auto k = literal(ref)) return NativeLoopInteger{NATIVE_NO_OPERAND, *k};
		if (back(ref) == ref) return NativeLoopInteger{ref.lane};
		return {};
	}
	// The guarded Word path proves integer arithmetic; a sampled pair alone does not.
	std::optional<std::array<NativeValueId, 2>> word(NativeValueId ref, OpCode opcode) const {
		if (!ref.defined() || ref.lane < 0 || ref.instruction() < blocks.front().values.firstRow) return {};
		const auto* arith = std::get_if<NativeArithmetic>(&rows[ref.instruction()].operation);
		if (!arith || arith->operation != opcode) return {};
		const auto& p = std::get<NativeNumericPlan>(arith->strategy);
		if (p.action != NativeNumericAction::Word || p.left != ValueTag::Integer || p.right != ValueTag::Integer) return {};
		const auto b = std::ranges::upper_bound(blocks, ref.instruction(), {}, [](const auto& v) { return v.values.firstRow; })
			- blocks.begin() - 1;
		const auto& args = blocks[b].values.rows[ref.instruction() - blocks[b].values.firstRow].inputs;
		return std::array{origin(b, args[0]), origin(b, args[1])};
	}
	std::optional<Induction> induction(size_t b) const {
		const auto& row = blocks[b].values.rows.back();
		const auto index = origin(b, row.inputs[0]);
		if (back(index) != row.result) return {};
		const auto stop = invariant(origin(b, row.inputs[1])), step = invariant(origin(b, row.inputs[2]));
		if (!stop || !step) return {};
		return Induction{index, *stop, *step};
	}
	std::optional<i32> offset(NativeValueId key, NativeValueId idx) const {
		if (key == idx) return 0;
		if (const auto a = word(key, OpCode::ADD)) {
			if ((*a)[0] == idx) return literal((*a)[1]);
			if ((*a)[1] == idx) return literal((*a)[0]);
		} else if (const auto s = word(key, OpCode::SUB); s && (*s)[0] == idx) {
			if (auto k = literal((*s)[1]); k && *k != INT32_MIN) return -*k;
		}
		return {};
	}
	bool available(NativeLoopInteger arg, size_t b, size_t r) const {
		return arg.slot < 0 || origin(b, blocks[b].values.before(blocks[b].instructions, r, arg.slot))
			== blocks.front().values.parameter(arg.slot);
	}
};
}

std::optional<NativeIrRegion::NumericInduction> NativeIrRegion::planNumericLoop(const NativeCompileSpecializations& specs) {
	const size_t n = m_blocks.size() / 2;
	const Lap pre{std::span(m_blocks).first(n), m_instructions, specs}, body{std::span(m_blocks).last(n), m_instructions, specs};
	const size_t c = n - 1;
	auto& header = pre.blocks[c];
	auto* counter = std::get_if<NativeForLoop>(&header.instructions.back().operation);
	if (!counter || header.traceExit != 0 || body.blocks[c].traceExit != 0 || counter->target != pre.blocks.front().firstPc) return {};
	const auto loop = body.induction(c), first = pre.induction(c);
	if (!loop || !first || first->index.lane != loop->index.lane || first->step != loop->step || first->stop != loop->stop) return {};
	auto& hot = body.blocks[c].instructions.back();
	auto& latch = std::get<NativeForLoop>(hot.operation);
	if (latch.tag != counter->tag || latch.tag != counter->recorded.tag) return {};
	counter->lap = NativeForLoop::First;
	latch.lap = NativeForLoop::Steady;
	if (latch.tag == ValueTag::Integer) {
		const i64 end = i64(latch.recorded.limit) + latch.recorded.step;
		counter->rangeFits = latch.rangeFits = end >= INT32_MIN && end <= INT32_MAX;
		hot.slots = latch.slots();
		for (int i = 1; i < 3; ++i) if (hot.slots.reads[i] == NATIVE_NO_OPERAND) body.blocks[c].values.rows.back().inputs[i] = {};
	}
	return NumericInduction{{first->index, loop->index}, first->stop, first->step};
}

bool NativeIrRegion::planArrayRanges(const NativeCompileSpecializations& specs, size_t indexed, const NumericInduction& induction) {
	const size_t n = m_blocks.size() / 2;
	const Lap pre{std::span(m_blocks).first(n), m_instructions, specs}, body{std::span(m_blocks).last(n), m_instructions, specs};
	const auto& counter = std::get<NativeForLoop>(pre.blocks.back().instructions.back().operation);
	if (counter.tag != ValueTag::Integer) return false;
	std::array<u16, NATIVE_TABLE_REF_HOMES> chain{};
	bool extraReads = false;
	const bool up = counter.recorded.ascending;
	const i32 stop = counter.recorded.limit;
	for (size_t b = 0; b < n; ++b) {
		auto& block = pre.blocks[b];
		for (size_t r = 0; r < block.instructions.size(); ++r) {
			auto* a = std::get_if<NativeTableAccess>(&block.instructions[r].operation);
			if (!a || a->keyKind != NativeTableKey::Value || !a->recordedArray || !a->arrayLayout || !a->arrayLayout->carried) continue;
			auto* use = std::get_if<NativeTableAccess>(&body.blocks[b].instructions[r].operation);
			if (!use || !use->arrayLayout || !use->arrayLayout->input || use->arrayLayout->size != a->arrayLayout->size) continue;
			const auto k = pre.offset(pre.origin(b, block.values.rows[r].inputs[1]), induction.index[0]);
			if (!k || body.offset(body.origin(b, body.blocks[b].values.rows[r].inputs[1]), induction.index[1]) != k) continue;
			const i64 end = i64(stop) + *k;
			if (end < 1 || end > specs.arrays[a->recordedArray - 1].capacity) continue;
			auto& head = chain[a->arrayLayout->size];
			u16 guard = head;
			while (guard && m_ranges[guard - 1].offset != *k) guard = m_ranges[guard - 1].previous;
			if (guard) { // CSE of both ABC operands on the same pre-roll path.
				a->boundsProved = use->boundsProved = true;
				continue;
			}
			const bool checkProgress = m_ranges.empty();
			if (!pre.available(induction.stop, b, r) || (checkProgress && !pre.available(induction.step, b, r))) continue;
			// rec_idx_abc: guard the current range against the real array once.
			// The carried FLOAD/PHI proof, not the sampled capacity, admits reuse.
			if (checkProgress) m_ranges.reserve(indexed);
			a->rangeGuard = &m_ranges.emplace_back(NativeArrayRange{{induction.stop, induction.step}, *k, head, up, checkProgress});
			head = static_cast<u16>(m_ranges.size());
			use->boundsProved = true;
			for (auto arg : block.instructions[r].rangeInputs()) if (arg.slot >= 0) {
				block.requiredSlots = std::max(block.requiredSlots, u32(arg.slot) + 1);
				extraReads = true;
			}
		}
	}
	return extraReads;
}
} // namespace bmsx
