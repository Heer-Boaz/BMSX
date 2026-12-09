#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/native_instruction.h"

#include <algorithm>
#include <limits>

namespace bmsx {

// A fold sums one source run of decoded instruction prices and the
// string.sub price into the fused row and its slice strategy.
constexpr unsigned STRING_RANGE_MAX_CYCLES = NATIVE_BLOCK_MAX_INSTRUCTIONS
	* std::numeric_limits<decltype(NativeSourceInstruction::baseCycles)>::max() + std::ranges::max(BUILTIN_CYCLES);
static_assert(STRING_RANGE_MAX_CYCLES <= std::numeric_limits<decltype(NativeInstruction::baseCycles)>::max()
	&& STRING_RANGE_MAX_CYCLES <= std::numeric_limits<decltype(NativeStringSliceEquality::precedingCycles)>::max());

// recff_string_range: the recorded one-byte arm is SNEW(STRREF(s, i-1), 1).
// merge_eqne_snew_kgc: fold equality with a literal byte, not with a sampled
// result. BLua can stop after CALL; the pre-CALL snapshot therefore also owns
// the unfunded arm. Only remove definitions dead on BOTH comparison edges.
void NativeIrRegion::foldStringRange(size_t first, const NativeBlockSource& source, NativeCompileSpecializations specs) {
	const size_t call = source.stringRange - 1;
	auto rows = std::span(m_instructions).subspan(first);
	auto* compare = std::get_if<NativeComparison>(&rows.back().operation);
	if (!compare) return;
	const auto& producer = source.instructions[call];
	const u32 base = source.frame ? specs.inlineFrames[source.frame - 1].base : 0u;
	const u32 callee = base + producer.decoded->a;
	const auto dead = source.deadAfter;
	const auto discarded = [dead](u32 slot) { return slot >= dead.first && slot < dead.end; };
	if (!discarded(callee)) return;

	int left = compare->left, right = compare->right;
	u32 required = std::max(callee + 4, base + source.instructions.back().decoded->requiredSlots);
	unsigned preceding = rows[call].baseCycles + BUILTIN_CYCLES[size_t(BuiltinFunctionId::StringSub)];
	for (size_t r = rows.size() - 1; --r > call;) {
		const auto& op = rows[r].operation;
		int from;
		u16 dst;
		if (const auto* copy = std::get_if<NativeMove>(&op); copy && !copy->capture && copy->conversion == ValueMoveKind::Copy) {
			dst = copy->result; from = copy->source;
		} else if (const auto* k = std::get_if<NativeLiteral>(&op); k && source.instructions[r].decoded->op == u8(OpCode::LOADK)) {
			dst = k->result; from = -1 - int(source.instructions[r].decoded->operand);
		} else return; // A guard, call or effect can observe the real String.
		if (!discarded(dst)) return;
		if (left == dst) left = from;
		if (right == dst) right = from;
		required = std::max(required, base + source.instructions[r].decoded->requiredSlots);
		preceding += rows[r].baseCycles;
	}
	const int operand = left == int(callee) ? right : right == int(callee) ? left : 0;
	if (operand >= 0 || required > dead.end) return;
	const auto index = static_cast<u32>(-1 - operand);
	const auto k = std::ranges::lower_bound(specs.imageConstants, index, {}, &NativeImageConstant::index);
	if (k == specs.imageConstants.end() || k->index != index || k->byte < 0) return;

	auto& range = rows[call];
	const auto backing = static_cast<StringBacking>(producer.observation.index);
	compare->strategy = NativeStringSliceEquality{static_cast<u16>(callee), static_cast<u16>(required),
		static_cast<u8>(k->byte), rows.back().width, static_cast<u16>(preceding), backing};
	range.operation = *compare;
	range.slots = compare->slots();
	range.width = static_cast<u8>((rows.back().pc - range.pc) / INSTRUCTION_BYTES + rows.back().width);
	range.baseCycles = static_cast<u16>(preceding + rows.back().baseCycles);
	m_instructions.erase(m_instructions.begin() + first + call + 1, m_instructions.end());
}

} // namespace bmsx
