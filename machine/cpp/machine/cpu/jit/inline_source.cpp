#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/source_policy.h"

namespace bmsx {

void CPU::captureNativeCallees(Blua32ExecutionImage& image, NativeSourceWorkspace& workspace,
	std::span<NativeCodeSourcePage> pages, size_t& pageCount, MappedBusSignals signals) {
	const auto& trace = m_nativeTrace;
	if (trace.frames.empty()) return;
	auto& specs = workspace.specializations;
	auto& rows = workspace.inlineRows;
	auto& instructions = workspace.inlineInstructions;
	rows.clear();
	instructions.clear();
	// One row and, for a skip opcode, its width/paired-jump operand.
	// Keep pointers stable until the synchronous or worker emission ends.
	rows.reserve(2 * trace.privateWords);
	instructions.reserve(trace.privateWords);
	std::vector<u16> frames(trace.frames.size() + 1, UINT16_MAX);
	frames[0] = 0;
	for (size_t i = 0; i < trace.frames.size(); ++i) {
		const auto& recorded = trace.frames[i];
		const auto& plan = recorded.plan;
		if (frames[plan.parent] == UINT16_MAX) continue;
		if (!plan.parent) {
			// A mapped-page window may end before a recorded CALL.
			const auto publicPages = pages.first(pageCount);
			const auto caller = std::ranges::find(publicPages, plan.callPc & ~MAPPED_PAGE_BYTE_MASK, &NativeCodeSourcePage::pc);
			if (caller == publicPages.end() || !caller->footprint.heads[(plan.callPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]) continue;
		}
		auto f = plan;
		f.parent = frames[plan.parent];
		specs.inlineFrames.push_back(f);
		const u16 id = frames[i + 1] = static_cast<u16>(specs.inlineFrames.size());
		const auto* version = image.romFunctions.find(f.target.prototype);
		size_t start = instructions.size();
		for (u16 j = recorded.first; j != UINT16_MAX;) {
			const auto pc = specs.trace[j].pc;
			const u32 pagePc = pc & ~MAPPED_PAGE_BYTE_MASK;
			const u32 word = (pc - pagePc) / INSTRUCTION_BYTES;
			auto live = pages.first(pageCount);
			auto src = std::ranges::find(live, pagePc, &NativeCodeSourcePage::pc);
			const size_t index = src - live.begin();
			if (src == live.end()) {
				auto* page = std::ranges::find(trace.pages, pagePc, &NativeTraceRecording::Page::pc)->decoded;
				pages[pageCount++] = {pagePc, page, page->mapping.key, true};
			}
			auto& source = pages[index];
			auto& page = *source.page;
			const auto& d = rows.emplace_back(page.words[word]);
			instructions.push_back({&d, pc});
			source.footprint.include(word, d.width);
			if (d.op == u8(OpCode::SETFIELD)) {
				const u8 extra = instructionFieldExtraHashSlots(page.sourceWords[word], d.width);
				if (extra) specs.fieldGrowth.push_back({pc, extra});
			}
			j = trace.nextInFrame[j];
			const u32 after = word + d.width;
			const u32 next = pc + d.width * INSTRUCTION_BYTES;
			const DecodedInstruction* skipped = nullptr;
			if (nativeBlockCanSkip(d.op) && next < version->endPc && after < DECODED_PAGE_WORDS
				&& (!(page.refreshState[after] & DECODED_REFRESH_DECODE) || decodeBackedInstruction(image, page, after, next, signals))) {
				skipped = &rows.emplace_back(page.words[after]);
				source.footprint.include(after, skipped->width);
				if (j != UINT16_MAX && specs.trace[j].pc == next && d.op != u8(OpCode::ITERN)
					&& nativeComparisonPairsJump(*skipped)) j = trace.nextInFrame[j];
			}
			if (j != UINT16_MAX && specs.trace[j].pc == next && after < DECODED_PAGE_WORDS
				&& !nativeBlockEndsBlock(d.op, d.b) && instructions.size() - start < NATIVE_BLOCK_MAX_INSTRUCTIONS) continue;
			workspace.sources.push_back({std::span(instructions).subspan(start), skipped, id});
			start = instructions.size();
		}
	}
	for (auto& step : specs.trace) step.frame = frames[step.frame];
	std::ranges::sort(pages.first(pageCount), {}, &NativeCodeSourcePage::pc);
}

} // namespace bmsx
