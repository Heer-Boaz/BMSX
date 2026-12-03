#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/limits.h"
#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/source.h"
#include "machine/cpu/jit/source_policy.h"

namespace bmsx {

void CPU::discoverNativeSource(Blua32ExecutionImage& image, NativeCompilationSource& source, std::vector<u32>* outgoing,
	NativeWarmupPages* requested) {
	auto& page = source.page;
	const auto& binding = page.mapping;
	const u32 pagePc = source.pagePc;
	auto& roots = source.roots;
	auto& available = source.available;
	const auto& trace = m_nativeTrace;
	const bool recorded = !requested && trace.phase == NativeTraceRecording::Ready && trace.image == &image
		&& trace.slot == source.slot && source.verifiedRom;
	// Do not bind a different page just to discover that its alternative
	// was never taken. The recording already owns the bounded working set.
	const auto enqueue = [&](u32 pc, bool leader) {
		if (recorded) {
			const auto seen = std::ranges::find(trace.pages, pc & ~MAPPED_PAGE_BYTE_MASK, &NativeTraceRecording::Page::pc);
			if (seen == trace.pages.end() || !seen->heads[(pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]) return;
		}
		source.enqueue(pc, leader, outgoing);
	};
	for (; source.discoveredCount < source.pendingCount; ++source.discoveredCount) {
		const u32 cursor = source.pending[source.discoveredCount];
		const u32 pc = pagePc + cursor * INSTRUCTION_BYTES;
		// Existing entry points retain their region; an edge to one becomes an
		// ordinary external link. Interior entries compile a separate suffix.
		if (page.nativeBlocks && page.nativeBlocks->entry(cursor)) continue;
		// A recorded demand owns just its issued path. Readable BIOS bytes
		// and visits from other activations do not add arms to that path.
		if (!recorded && !requested && !roots[cursor] && (source.leaders[cursor] || binding.writeWatch.groups)) {
			if (page.refreshState[cursor] & DECODED_REFRESH_DECODE) continue;
			const u32 visits = page.nativeVisits[cursor];
			if (source.verifiedRom ? visits == 0u : visits + 1u < NATIVE_BLOCK_COMPILATION_THRESHOLD) continue;
		}
		if ((page.refreshState[cursor] & DECODED_REFRESH_DECODE) != 0u) {
			if (!decodeBackedInstruction(image, page, cursor, pc, source.busSignals, requested)) continue;
		} else if (requested && cursor == DECODED_PAGE_WORDS - 1u && page.words[cursor].width == 2u
			&& !requested->include(pagePc + MAPPED_PAGE_BYTE_SIZE)) {
			// A previously decoded WIDE still depends on its physical body.
			continue;
		}
		const auto& instruction = page.words[cursor];
		if ((page.refreshState[cursor] & DECODED_REFRESH_DECODE) != 0u
			|| instruction.dispatchOp == static_cast<u8>(DecodedDispatchOp::Observe)
			|| !nativeSourceCanEmit(instruction)) continue;
		const u32 finalWordPc = pc + (static_cast<u32>(instruction.width) - 1u) * INSTRUCTION_BYTES;
		if (finalWordPc > source.lastPc) continue;
		if (instruction.op >= static_cast<u8>(OpCode::GETSYS) && instruction.op <= static_cast<u8>(OpCode::SETGL)) {
			const auto& bank = instruction.op <= static_cast<u8>(OpCode::SETSYS) ? m_systemGlobalBank : m_globalBank;
			if (instruction.bx() >= bank.capacity()) continue; // The general mirror port is scalar.
		}
		available.set(cursor);
		const auto op = static_cast<OpCode>(instruction.op);
		const u32 successor = cursor + instruction.width;
		const u32 successorPc = pc + static_cast<u32>(instruction.width) * INSTRUCTION_BYTES;
		if (nativeBlockCanSkip(instruction.op)) {
			if ((source.verifiedRom || binding.readBytes) && successor < DECODED_PAGE_WORDS && successorPc <= source.lastPc) {
				if ((page.refreshState[successor] & DECODED_REFRESH_DECODE) != 0u && successor < DECODED_PAGE_WORDS - 1u
					&& !decodeBackedInstruction(image, page, successor, successorPc, source.busSignals)) continue;
				if ((page.refreshState[successor] & DECODED_REFRESH_DECODE) == 0u
					&& successor + page.words[successor].width <= DECODED_PAGE_WORDS) {
					enqueue(successorPc + static_cast<u32>(page.words[successor].width) * INSTRUCTION_BYTES, true);
					const auto& skipped = page.words[successor];
					if (op != OpCode::ITERN && nativeComparisonPairsJump(skipped)) {
						// This edge executes the fused JMP, not a separate entry.
						// An independent predecessor can still enqueue the JMP itself.
						enqueue(skipped.bx(), true);
						continue;
					}
				}
			}
			enqueue(successorPc, true);
		} else if (op == OpCode::JMP || op == OpCode::JMPIF || op == OpCode::JMPIFNOT) {
			enqueue(instruction.bx(), true);
			if (op != OpCode::JMP) enqueue(successorPc, true);
		} else if (!nativeBlockEndsBlock(instruction.op, instruction.b)) enqueue(successorPc, false);
		else if (nativeBlockHasTerminalContinuation(instruction.op, instruction.b)) enqueue(successorPc, true);
	}
}

} // namespace bmsx
