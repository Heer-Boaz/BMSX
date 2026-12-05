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
	specs.prototypeProbes.swap(trace.prototypeProbes);
	specs.indexKey = m_heap.indexKey;
	specs.arrays.swap(trace.arrays);
	specs.numericFors.swap(trace.numericFors);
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
	std::optional<size_t> sliceAt;
	u16 versionFrame = UINT16_MAX;
	const Blua32RomFunctionVersion* version = nullptr;
	for (size_t j = 0; j < trace.steps.size();) {
		const auto& step = trace.steps[j++];
		const auto pc = step.pc;
		const auto frame = step.frame;
		if (frame != versionFrame) {
			const auto prototype = frame ? specs.inlineFrames[frame - 1].target.prototype : trace.prototype;
			version = trace.image->romFunctions.find(prototype);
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
		const bool slice = d.op == u8(OpCode::CALL) && step.observation.index;
		if (slice) sliceAt = instructions.size();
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
		if (nativeBlockCanSkip(d.op) && next < version->endPc && after < DECODED_PAGE_WORDS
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
		if (trace.anchor.site && unroll < trace.unrollCount && j == trace.unrollEnds[unroll]) {
			if (unroll && instructions.size() - loopRef > 24) {
				BMSX_TRACE_ONLY(m_recordingWitnessPc = pc; m_recordingWitnessReason = "inner-loop-ir-growth";)
				abortNativeRecording(NativeTraceHotCounts::Limit);
				return 0;
			}
			++unroll;
			loopRef = instructions.size();
		}
		// Decoded pages own source dependencies, not Lua control flow. A WIDE
		// operand may straddle a page in the middle of a recorded expression.
		if (j < trace.steps.size() && trace.steps[j].frame == frame && trace.steps[j].pc == next
			&& (slice || !nativeBlockEndsBlock(d.op, d.b))
			&& instructions.size() - start < NATIVE_BLOCK_MAX_INSTRUCTIONS) continue;
		NativeDeadSlots dead;
		const auto* resume = version;
		u16 resumeFrame = frame;
		u32 boundary = pc;
		if (frame && d.op == u8(OpCode::RET)) {
			// lj_record_ret: a successful return ends the callee window. The
			// surviving slots are those of the caller AFTER the original CALL.
			const auto& callee = specs.inlineFrames[frame - 1];
			resumeFrame = callee.parent;
			resume = trace.image->romFunctions.find(resumeFrame ? specs.inlineFrames[resumeFrame - 1].target.prototype : trace.prototype);
			boundary = callee.callPc;
		}
		if (resumeFrame != frame || nativeBlockCanSkip(d.op) || opcodeHasBranchTarget(static_cast<OpCode>(d.op))) {
			if (const auto live = resume->liveSlotsAfter(boundary)) {
				const u32 base = resumeFrame ? specs.inlineFrames[resumeFrame - 1].base : 0;
				const u32 current = frame ? specs.inlineFrames[frame - 1].base : 0;
				dead = {base + *live, std::max(base + resume->entry.maxStack, current + version->entry.maxStack)};
				// Windows share a stack. The original source kept its open
				// locals below CALL; a retained frame can predate that source.
				for (u16 f = resumeFrame; f;) {
					f = specs.inlineFrames[f - 1].parent;
					const auto* parent = trace.image->romFunctions.find(f ? specs.inlineFrames[f - 1].target.prototype : trace.prototype);
					if (parent->retainedOpenSlots)
						dead.first = std::max(dead.first, (f ? specs.inlineFrames[f - 1].base : 0u) + parent->retainedOpenSlots);
				}
			}
		}
		const u8 range = sliceAt && d.op == u8(OpCode::EQ) ? static_cast<u8>(*sliceAt - start + 1) : 0;
		sliceAt.reset();
		workspace.sources.push_back({std::span(instructions).subspan(start), skipped, frame, jump, dead, range});
		start = instructions.size();
	}
	std::ranges::sort(pages.first(pageCount), {}, &NativeCodeSourcePage::pc);
	return pageCount;
}

} // namespace bmsx
