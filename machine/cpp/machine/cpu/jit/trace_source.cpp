#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/source_policy.h"

namespace bmsx {

// Roots and sides have the same source: one execution in recorder order.
// A fused skip also depends on the following instruction's width/target;
// it does not make the skipped arm a source run or a dispatch entry.
size_t CPU::captureNativeTrace(NativeTraceRecording& trace, NativeSourceWorkspace& workspace,
	std::span<NativeCodeSourcePage> pages) {
	auto& specs = workspace.specializations;
	specs.hashSlots.swap(trace.hashSlots);
	specs.closedCells.swap(trace.closedCells);
	specs.literals.swap(trace.literals);
	specs.inlineFrames.swap(trace.frames);
	specs.inheritedFrames = trace.inheritedFrames;
	specs.rootClosure = trace.rootClosure;
	specs.link = trace.link;
	specs.stopPc = trace.stopPc;
	if (trace.origin.exit) specs.parentSnapshot = &trace.origin.exit->snapshot;

	auto& instructions = workspace.instructions;
	const auto signals = mappedBusSignalsForCartridgeSlot(trace.slot);
	size_t pageCount = 0, start = 0, unroll = 0, loopRef = 0;
	u16 versionFrame = UINT16_MAX;
	u32 endPc = 0;
	for (size_t j = 0; j < trace.steps.size();) {
		const auto& step = trace.steps[j++];
		const auto pc = step.pc;
		const auto frame = step.frame;
		if (frame != versionFrame) {
			const auto prototype = frame ? specs.inlineFrames[frame - 1].target.prototype : trace.prototype;
			endPc = trace.image->romFunctions.find(prototype)->endPc;
			versionFrame = frame;
		}
		const u32 pagePc = pc & ~MAPPED_PAGE_BYTE_MASK;
		const u32 word = (pc - pagePc) / INSTRUCTION_BYTES;
		auto live = pages.first(pageCount);
		const auto index = std::ranges::find(live, pagePc, &NativeCodeSourcePage::pc) - live.begin();
		if (size_t(index) == pageCount) {
			auto* page = std::ranges::find(trace.pages, pagePc, &NativeTraceRecording::Page::pc)->decoded;
			pages[pageCount++] = {pagePc, page, page->mapping.key, true};
		}
		auto& source = pages[index];
		auto& page = *source.page;
		const auto& d = page.words[word];
		instructions.push_back({workspace.captureInstruction(d), pc, step.observation});
		source.footprint.include(word, d.width);
		if (d.op == u8(OpCode::SETFIELD)) {
			const u8 extra = instructionFieldExtraHashSlots(page.sourceWords[word], d.width);
			if (extra) specs.fieldGrowth.push_back({pc, extra});
		}
		const u32 after = word + d.width;
		const u32 next = pc + d.width * INSTRUCTION_BYTES;
		const DecodedInstruction* skipped = nullptr;
		auto jump = NativePairedJump::Decoded;
		if (nativeBlockCanSkip(d.op) && next < endPc && after < DECODED_PAGE_WORDS
			&& (!(page.refreshState[after] & DECODED_REFRESH_DECODE) || decodeBackedInstruction(*trace.image, page, after, next, signals))) {
			skipped = workspace.captureInstruction(page.words[after]);
			source.footprint.include(after, skipped->width);
			if (d.op != u8(OpCode::ITERN) && nativeComparisonPairsJump(*skipped)) {
				if (j < trace.steps.size() && trace.steps[j].frame == frame && trace.steps[j].pc == next) {
					jump = NativePairedJump::Issued;
					++j;
				} else if (j == trace.steps.size() && trace.stopPc == next) {
					jump = NativePairedJump::ResumeAtJump;
				}
			}
		}
		// rec_loop_interp limits growth between two unrolled backedges of
		// a root to 24 emitted IR instructions. Not a bytecode/PC distance:
		// an issued paired JMP above adds no instruction to this IR.
		if (!trace.origin.exit && unroll < trace.unrollCount && j == trace.unrollEnds[unroll]) {
			if (unroll && instructions.size() - loopRef > 24) {
				abortNativeRecording(NativeTraceHotCounts::Limit);
				return 0;
			}
			++unroll;
			loopRef = instructions.size();
		}
		if (j < trace.steps.size() && trace.steps[j].frame == frame && trace.steps[j].pc == next
			&& after < DECODED_PAGE_WORDS && !nativeBlockEndsBlock(d.op, d.b)
			&& instructions.size() - start < NATIVE_BLOCK_MAX_INSTRUCTIONS) continue;
		workspace.sources.push_back({std::span(instructions).subspan(start), skipped, frame, jump});
		start = instructions.size();
	}
	std::ranges::sort(pages.first(pageCount), {}, &NativeCodeSourcePage::pc);
	return pageCount;
}

} // namespace bmsx
