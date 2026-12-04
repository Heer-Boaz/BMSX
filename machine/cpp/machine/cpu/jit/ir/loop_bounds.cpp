#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/ir/liveness.h"

namespace bmsx {
namespace {

// BLua has no FORL opcode. Recover its ScEvEntry from the continuing comparison
// and the actual SSA argument of the index PHI, not from slot numbers or PCs.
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
	std::optional<Induction> induction(size_t b, unsigned idx) const {
		const auto args = blocks[b].values.rows.back().inputs;
		const auto phi = origin(b, args[idx]);
		const auto rhs = back(phi);
		if (!rhs) return {};
		const auto add = word(*rhs, OpCode::ADD);
		if (!add || ((*add)[0] != phi && (*add)[1] != phi)) return {};
		const auto step = invariant((*add)[(*add)[0] == phi]);
		const auto stop = invariant(origin(b, args[1 - idx]));
		if (!stop || !step) return {};
		return Induction{phi, *stop, *step};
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
	std::optional<i32> sampledStep(NativeLoopInteger step) const {
		if (step.slot == NATIVE_NO_OPERAND) return step.constant;
		// Numeric FOR tests the direction of a variable step. Use that recording
		// only to choose the specialization, never as the value at trace entry.
		const auto phi = blocks.front().values.parameter(step.slot);
		for (size_t b = 0; b < blocks.size(); ++b) {
			const auto* test = std::get_if<NativeComparison>(&blocks[b].instructions.back().operation);
			if (!test || !test->observation) continue;
			for (unsigned i = 0; i < 2; ++i)
				if (origin(b, blocks[b].values.rows.back().inputs[i]) == phi)
					return specs.integerTests[test->observation - 1].operands[i];
		}
		return {};
	}
	bool available(NativeLoopInteger arg, size_t b, size_t r) const {
		return arg.slot < 0 || origin(b, blocks[b].values.before(blocks[b].instructions, r, arg.slot))
			== blocks.front().values.parameter(arg.slot);
	}
};
}

void NativeIrRegion::planLoopBounds(const NativeCompileSpecializations& specs, size_t indexed, NativeRegisterUses& uses) {
	m_ranges.clear();
	const size_t n = m_blocks.size() / 2;
	const Lap pre{std::span(m_blocks).first(n), m_instructions, specs}, body{std::span(m_blocks).last(n), m_instructions, specs};
	std::array<u16, NATIVE_TABLE_REF_HOMES> chain{};
	bool extraReads = false;
	for (size_t c = 0; c < n; ++c) {
		const auto& header = pre.blocks[c];
		const auto* cmp = std::get_if<NativeComparison>(&header.instructions.back().operation);
		if (!cmp || (cmp->operation != OpCode::LT && cmp->operation != OpCode::LE) || !cmp->observation
			|| !header.traceExit || !body.blocks[c].traceExit) continue;
		const bool matched = *header.traceExit != cmp->skipOnMatch;
		for (unsigned i = 0; i < 2; ++i) {
			const auto loop = body.induction(c, i);
			if (!loop) continue;
			const auto first = pre.induction(c, i);
			if (!first || first->index.lane != loop->index.lane || first->step != loop->step || first->stop != loop->stop) continue;
			const bool up = (i == 0) == matched;
			const auto step = pre.sampledStep(first->step);
			const i32 stop = specs.integerTests[cmp->observation - 1].operands[1 - i];
			if (!step || (up ? *step <= 0 : *step >= 0) || i64(stop) + *step > INT32_MAX || i64(stop) + *step < INT32_MIN) continue;
			for (size_t b = c + 1; b < n; ++b) {
				auto& block = pre.blocks[b];
				for (size_t r = 0; r < block.instructions.size(); ++r) {
					auto* a = std::get_if<NativeTableAccess>(&block.instructions[r].operation);
					if (!a || a->keyKind != NativeTableKey::Value || !a->recordedArray || !a->arrayLayout || !a->arrayLayout->carried) continue;
					auto* use = std::get_if<NativeTableAccess>(&body.blocks[b].instructions[r].operation);
					if (!use || !use->arrayLayout || !use->arrayLayout->input || use->arrayLayout->size != a->arrayLayout->size) continue;
					const auto k = pre.offset(pre.origin(b, block.values.rows[r].inputs[1]), first->index);
					if (!k || body.offset(body.origin(b, body.blocks[b].values.rows[r].inputs[1]), loop->index) != k) continue;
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
					if (!pre.available(first->stop, b, r) || (checkProgress && !pre.available(first->step, b, r))) continue;
					// rec_idx_abc: guard the current range against the real array once.
					// The carried FLOAD/PHI proof, not the sampled capacity, admits reuse.
					if (checkProgress) m_ranges.reserve(indexed);
					a->rangeGuard = &m_ranges.emplace_back(NativeArrayRange{{first->stop, first->step}, *k, head, up, checkProgress});
					head = static_cast<u16>(m_ranges.size());
					use->boundsProved = true;
					for (auto arg : block.instructions[r].rangeInputs()) if (arg.slot >= 0) {
						block.requiredSlots = std::max(block.requiredSlots, u32(arg.slot) + 1);
						extraReads = true;
					}
				}
			}
			if (!m_ranges.empty()) { // One controlling induction, as in J->scev.
				if (extraReads) uses.analyze(m_blocks, m_flow);
				return;
			}
		}
	}
}
} // namespace bmsx
