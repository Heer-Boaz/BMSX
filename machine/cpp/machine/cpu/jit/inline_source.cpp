#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/source_policy.h"

namespace bmsx {

void CPU::captureNativeTraceRuns(Blua32ExecutionImage& image, NativeSourceWorkspace& workspace,
	std::span<NativeCodeSourcePage> pages, size_t& pageCount, MappedBusSignals signals) {
	auto& trace = m_nativeTrace;
	const bool side = trace.origin.exit != nullptr;
	if (!side && trace.frames.empty()) return;
	auto& specs = workspace.specializations;
	auto& rows = workspace.inlineRows;
	auto& instructions = workspace.inlineInstructions;
	rows.clear();
	instructions.clear();
	// One row and, for a skip opcode, its width/paired-jump operand.
	// Keep pointers stable until the synchronous or worker emission ends.
	const size_t count = side ? specs.trace.size() : trace.privateWords;
	rows.reserve(2 * count);
	instructions.reserve(count);
	std::vector<u16> frames(trace.frames.size() + 1, UINT16_MAX);
	frames[0] = 0;
	for (size_t i = 0; i < trace.frames.size(); ++i) {
		const auto& recorded = trace.frames[i];
		const auto& plan = recorded.plan;
		if (frames[plan.parent] == UINT16_MAX) continue;
		if (!side && !plan.parent) {
			// A mapped-page window may end before a recorded CALL.
			const auto publicPages = pages.first(pageCount);
			const auto caller = std::ranges::find(publicPages, plan.callPc & ~MAPPED_PAGE_BYTE_MASK, &NativeCodeSourcePage::pc);
			if (caller == publicPages.end() || !caller->footprint.heads[(plan.callPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]) continue;
		}
		auto f = plan;
		f.parent = frames[plan.parent];
		specs.inlineFrames.push_back(f);
		frames[i + 1] = static_cast<u16>(specs.inlineFrames.size());
	}
	if (specs.inlineFrames.size() < trace.frames.size() && trace.constants) {
		std::unique_ptr<NativeTraceConstants> admitted;
		if (specs.rootClosure.address) m_nativeTraceRoots.intern(admitted, m_heap, valueClosure(specs.rootClosure.address));
		for (const auto& step : specs.trace) {
			if (frames[step.frame] == UINT16_MAX) continue;
			if (const auto* value = step.literal(specs.literals); value && valueTagHasGcEdge(valueTag(*value)))
				m_nativeTraceRoots.intern(admitted, m_heap, *value);
		}
		for (const auto& f : specs.inlineFrames)
			if (f.closure.address) m_nativeTraceRoots.intern(admitted, m_heap, valueClosure(f.closure.address));
		trace.constants = std::move(admitted);
	}
	const auto emit = [&](u16 first, const auto& advance) {
		size_t start = instructions.size();
		u16 versionFrame = UINT16_MAX;
		u32 endPc = 0;
		for (u16 j = first; j != UINT16_MAX;) {
			const auto frame = specs.trace[j].frame;
			if (frame != versionFrame) {
				const u32 prototype = frame ? trace.frames[frame - 1].plan.target.prototype : trace.prototype;
				endPc = image.romFunctions.find(prototype)->endPc;
				versionFrame = frame;
			}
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
			j = advance(j);
			const u32 after = word + d.width;
			const u32 next = pc + d.width * INSTRUCTION_BYTES;
			const DecodedInstruction* skipped = nullptr;
			if (nativeBlockCanSkip(d.op) && next < endPc && after < DECODED_PAGE_WORDS
				&& (!(page.refreshState[after] & DECODED_REFRESH_DECODE) || decodeBackedInstruction(image, page, after, next, signals))) {
				skipped = &rows.emplace_back(page.words[after]);
				source.footprint.include(after, skipped->width);
				if (j != UINT16_MAX && specs.trace[j].frame == frame && specs.trace[j].pc == next && d.op != u8(OpCode::ITERN)
					&& nativeComparisonPairsJump(*skipped)) j = advance(j);
			}
			if (j != UINT16_MAX && specs.trace[j].frame == frame && specs.trace[j].pc == next && after < DECODED_PAGE_WORDS
				&& !nativeBlockEndsBlock(d.op, d.b) && instructions.size() - start < NATIVE_BLOCK_MAX_INSTRUCTIONS) continue;
			workspace.sources.push_back({std::span(instructions).subspan(start), skipped, frames[frame]});
			start = instructions.size();
		}
	};
	if (side) {
		emit(0, [&](u16 i) -> u16 { return i + 1u < count ? i + 1 : UINT16_MAX; });
	} else {
		for (size_t i = 0; i < trace.frames.size(); ++i)
			if (frames[i + 1] != UINT16_MAX) emit(trace.frames[i].first, [&](u16 j) { return trace.nextInFrame[j]; });
	}

	for (auto& step : specs.trace) step.frame = frames[step.frame];
	std::ranges::sort(pages.first(pageCount), {}, &NativeCodeSourcePage::pc);
}

} // namespace bmsx
