#include "machine/cpu/jit/ir/region.h"

#include <algorithm>
#include <numeric>
#include "machine/cpu/jit/native_instruction.h"
#include "machine/cpu/table.h"
#include "machine/memory/mapped_page.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

// lj_opt_mem.c lj_opt_fwd_hrefk: until a NEWREF, a template key keeps its
// node in the copy ("key location unchanged for HREFK of TDUP"), and a fresh
// table needs no barrier before a GC step (lj_opt_fold.c barrier_tnew_tdup).
// The string-key stores that follow a TDUP therefore write their template
// nodes directly. A key the template lacks would be a NEWREF: it ends the
// record, and so does __newindex, whose store also updates the absence
// byte. Static interior entries still execute the original stores.
void NativeIrRegion::planRecordConstructors(std::span<const NativeBlockSource> sources, NativeCompileSpecializations specs, bool recorded) {
	std::array<u16, NATIVE_REGION_MAX_INSTRUCTIONS> indices;
	std::span<u16> directory;
	const auto pc = [&](u16 i) { return sources[i].instructions.front().pc; };
	for (size_t i = 0; i < sources.size(); ++i) {
		const auto& source = sources[i];
		const auto& head = source.instructions.back();
		const auto& d = *head.decoded;
		if (d.op != u8(OpCode::TDUP)) continue;
		const auto* frame = source.frame ? &specs.inlineFrames[source.frame - 1] : nullptr;
		if (frame && d.requiredSlots > frame->target.capacity) continue;
		const auto& copied = specs.tableTemplates[d.operand];
		const u32 limit = NATIVE_BLOCK_MAX_INSTRUCTIONS - static_cast<u32>(source.instructions.size());
		const u16 base = frame ? frame->base : 0;
		const u32 page = head.pc & ~MAPPED_PAGE_BYTE_MASK;
		NativeRecordPlan plan;
		plan.nextPc = head.pc + INSTRUCTION_BYTES;
		plan.requiredSlots = base + d.a + 1;
		size_t next = i + 1;
		std::span<const NativeBlockInstruction> fields;
		while (plan.count < limit) {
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
			if (row.pc != plan.nextPc || row.pc - page >= MAPPED_PAGE_BYTE_SIZE
				|| store.op != u8(OpCode::SETFIELD)
				|| store.a != d.a || store.c == d.a || (frame && store.requiredSlots > frame->target.capacity)) break;
			const auto key = nativeImageConstant(specs.imageConstants, static_cast<u32>(store.b));
			if (!key || !valueIsString(*key) || asStringId(*key) == NEW_INDEX_KEY) break;
			const i32 node = TableRecord::templateStringNode(copied, asStringId(*key));
			if (node < 0) break;
			plan.nodes[plan.count] = static_cast<u32>(node);
			plan.operands[plan.count++] = store.c < 0 ? store.c : base + store.c;
			if (store.c >= 0) plan.requiredSlots = std::max(plan.requiredSlots, u32(base + store.c + 1));
			plan.lastInstructionPc = row.pc;
			plan.nextPc = row.pc + INSTRUCTION_BYTES;
			fields = fields.subspan(1);
		}
		if (!plan.count) continue;
		m_recordSources.push_back(static_cast<u16>(i));
		if (!recorded) m_recordEnds.push_back(plan.nextPc);
		m_records.push_back(plan);
	}
	std::ranges::sort(m_recordEnds);
}

} // namespace bmsx
