#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/source_policy.h"

namespace bmsx {

// Roots and sides have the same source: one execution in recorder order.
// A fused skip also depends on the following jump's target;
// it does not make the skipped arm a source run or a dispatch entry.
void CPU::captureNativeTrace(NativeTraceRecording& trace, NativeSourceWorkspace& workspace,
	std::vector<NativeCodeSource>& sources) {
	auto& specs = workspace.specializations;
	specs.hashSlots.swap(trace.hashSlots);
	specs.prototypeProbes.swap(trace.prototypeProbes);
	specs.indexKey = m_heap.indexKey;
	specs.newIndexKey = m_heap.newIndexKey;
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
	size_t start = 0, unroll = 0, loopRef = 0;
	std::optional<size_t> sliceAt;
	for (size_t j = 0; j < trace.steps.size();) {
		const auto& step = trace.steps[j++];
		const auto& [pc, frame, code, d, observation] = step;
		const auto word = code->index(pc);
		auto at = std::ranges::find(sources, code, &NativeCodeSource::code);
		auto& source = at == sources.end() ? sources.emplace_back(NativeCodeSource{code, {}}) : *at;
		const bool slice = d.op == u8(OpCode::CALL) && observation.index;
		if (slice) sliceAt = instructions.size();
		instructions.push_back({workspace.capture(d), pc, observation});
		source.footprint.words.push_back(word);
		const u32 next = pc + INSTRUCTION_BYTES;
		const NativeSourceInstruction* skipped = nullptr;
		auto jump = NativePairedJump::Decoded;
		if (nativeBlockCanSkip(d.op)) {
			const auto selected = instructionOp(code->words[word + 1]);
			if (selected != dispatchByte(DispatchOp::Observe)) {
				if (selected == dispatchByte(DispatchOp::Refresh)) refreshWord(*trace.image, *code, word + 1, false);
				const auto after = NativeSourceInstruction::decode(m_memory, *trace.image, *code, word + 1);
				skipped = workspace.capture(after);
				source.footprint.words.push_back(word + 1);
				if (d.op != u8(OpCode::ITERN) && nativeComparisonPairsJump(after)) {
					if (j < trace.steps.size() && trace.steps[j].frame == frame && trace.steps[j].pc == next) {
						jump = NativePairedJump::Issued;
						++j;
					} else if (j == trace.steps.size() && trace.stopPc == next) jump = NativePairedJump::ResumeAtJump;
				}
			}
		}

		// rec_loop_interp limits growth between two unrolled backedges of
		// a root to 24 emitted IR instructions. Not a bytecode/PC distance:
		// an issued paired JMP above adds no instruction to this IR.
		if (trace.anchor.code && unroll < trace.unrollCount && j == trace.unrollEnds[unroll]) {
			if (unroll && instructions.size() - loopRef > 24) {
				BMSX_TRACE_ONLY(m_recordingWitnessPc = pc; m_recordingWitnessReason = "inner-loop-ir-growth";)
				abortNativeRecording(NativeTraceHotCounts::Limit);
				sources.clear();
				return;
			}
			++unroll;
			loopRef = instructions.size();
		}
		// Only the observed succession of PCs and frames ends or extends a run.
		if (j < trace.steps.size() && trace.steps[j].frame == frame && trace.steps[j].pc == next
			&& (slice || !nativeBlockEndsBlock(d.op, d.b))
			&& instructions.size() - start < NATIVE_BLOCK_MAX_INSTRUCTIONS) continue;
		NativeDeadSlots dead;
		const auto* version = code->version < 0 ? nullptr : &trace.image->romFunctions.versions[code->version];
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
		if (resume && (resumeFrame != frame || nativeBlockCanSkip(d.op) || opcodeHasBranchTarget(static_cast<OpCode>(d.op)))) {
			if (const auto live = resume->liveSlotsAfter(boundary)) {
				const u32 base = resumeFrame ? specs.inlineFrames[resumeFrame - 1].base : 0;
				const u32 current = frame ? specs.inlineFrames[frame - 1].base : 0;
				dead = {base + *live, std::max(base + resume->entry.maxStack, current + code->entry.maxStack)};
				// Windows share a stack. The original source kept its open
				// locals below CALL; a retained frame can predate that source.
				for (u16 f = resumeFrame; f;) {
					f = specs.inlineFrames[f - 1].parent;
					const auto* parent = trace.image->romFunctions.find(f ? specs.inlineFrames[f - 1].target.prototype : trace.prototype);
					// A function compiled into RAM (load) has no ROM liveness
					// record, so its open locals are unbounded: as for a RAM
					// resume, no slot is proved dead.
					if (!parent) { dead = {}; break; }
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
}

} // namespace bmsx
