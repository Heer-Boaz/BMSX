#include "machine/cpu/jit/ir/region.h"

#include <algorithm>
#include <numeric>
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/table.h"
#include "machine/memory/mapped_page.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {

// BLua's compiler spells a literal as NEWT followed by fixed-key stores.
// Like TDUP, give the trace a fresh table value, with its placement already
// determined. Static interior entries still execute the original stores.
void NativeIrRegion::planRecordConstructors(std::span<const NativeBlockSource> sources, NativeCompileSpecializations specs, bool recorded) {
	std::array<u16, NATIVE_REGION_MAX_INSTRUCTIONS> indices;
	std::span<u16> directory;
	const auto pc = [&](u16 i) { return sources[i].instructions.front().pc; };
	for (size_t i = 0; i < sources.size(); ++i) {
		const auto& source = sources[i];
		const auto& head = source.instructions.back();
		const auto& d = *head.decoded;
		if (d.op != u8(OpCode::NEWT) || d.b || d.c < 2 || d.c > TABLE_RECORD_FIELDS_MAX
			|| source.instructions.size() + d.c > NATIVE_BLOCK_MAX_INSTRUCTIONS
			|| d.dispatchOp == u8(DecodedDispatchOp::Observe)) continue;
		const auto* frame = source.frame ? &specs.inlineFrames[source.frame - 1] : nullptr;
		if (frame && d.requiredSlots > frame->target.capacity) continue;
		const u16 base = frame ? frame->base : 0;
		const u32 page = head.pc & ~MAPPED_PAGE_BYTE_MASK;
		NativeRecordPlan plan;
		plan.nextPc = head.pc + d.width * INSTRUCTION_BYTES;
		plan.requiredSlots = base + d.a + 1;
		size_t next = i + 1;
		std::span<const NativeBlockInstruction> fields;
		while (plan.count < static_cast<u32>(d.c)) {
			if (fields.empty()) {
				if (!recorded) {
					if (directory.empty()) {
						directory = std::span(indices).first(sources.size());
						std::iota(directory.begin(), directory.end(), u16{0});
						std::ranges::sort(directory, {}, pc);
					}
					const auto at = std::ranges::lower_bound(directory, plan.nextPc, {}, pc);
					if (at == directory.end()) break;
					next = *at;
				}
				if (next == sources.size() || sources[next].frame != source.frame) break;
				fields = sources[next++].instructions;
			}
			const auto& row = fields.front();
			const auto& store = *row.decoded;
			const u32 after = row.pc + store.width * INSTRUCTION_BYTES;
			if (row.pc != plan.nextPc || after - INSTRUCTION_BYTES - page >= MAPPED_PAGE_BYTE_SIZE
				|| store.op != u8(OpCode::SETFIELD) || store.dispatchOp == u8(DecodedDispatchOp::Observe)
				|| store.a != d.a || store.c == d.a || (frame && store.requiredSlots > frame->target.capacity)) break;
			const auto value = nativeImageConstant(specs.imageConstants, static_cast<u32>(store.b));
			if (!value || !valueIsString(*value)) break;
			const auto key = asStringId(*value);
			const auto prior = std::span(plan.keys).first(plan.count);
			if (std::ranges::find(prior, key) != prior.end()) break;
			plan.keys[plan.count] = key;
			plan.operands[plan.count++] = store.c < 0 ? store.c : base + store.c;
			if (store.c >= 0) plan.requiredSlots = std::max(plan.requiredSlots, u32(base + store.c + 1));
			plan.lastInstructionPc = row.pc;
			plan.lastWordPc = after - INSTRUCTION_BYTES;
			plan.nextPc = after;
			fields = fields.subspan(1);
		}
		if (plan.count != static_cast<u32>(d.c)) continue;
		plan.layout = TableRecord::planStringRecord(std::span(plan.keys).first(plan.count));
		m_recordSources.push_back(static_cast<u16>(i));
		if (!recorded) m_recordEnds.push_back(plan.nextPc);
		m_records.push_back(plan);
	}
	std::ranges::sort(m_recordEnds);
}

} // namespace bmsx
