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
	const auto enqueue = [&](u32 pc, bool leader) { source.enqueue(pc, leader, outgoing); };
	for (; source.discoveredCount < source.pendingCount; ++source.discoveredCount) {
		const u32 cursor = source.pending[source.discoveredCount];
		const u32 pc = pagePc + cursor * INSTRUCTION_BYTES;
		// Existing entry points retain their region; an edge to one becomes an
		// ordinary external link. Interior entries compile a separate suffix.
		if (page.nativeBlocks && page.nativeBlocks->entries[cursor]) continue;
		// Hotness triggers a compilation request at its root. Within a
		// verified body, use executed entries to select the region: two
		// arms of one hot branch need not independently trigger compilation.
		// Mapped code lacks that proof; keep its per-word heat requirement.
		if (!requested && !roots[cursor] && (source.leaders[cursor] || binding.writeWatch.groups)) {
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
					if (nativeComparisonPairsJump(skipped)) {
						// This edge executes the fused JMP, not a separate entry.
						// An independent predecessor can still enqueue the JMP itself.
						enqueue(skipped.bx(), true);
						continue;
					}
				}
			}
			enqueue(successorPc, true);
		} else if (op == OpCode::JMP || op == OpCode::JAL || op == OpCode::JMPIF || op == OpCode::JMPIFNOT) {
			enqueue(instruction.bx(), true);
			// A register jump can return to the link address. Compile that
			// entry with its caller only when execution has actually reached it.
			if (op == OpCode::JMPIF || op == OpCode::JMPIFNOT
				|| (op == OpCode::JAL && source.verifiedRom && !requested && successor < DECODED_PAGE_WORDS
					&& page.nativeVisits[successor])) enqueue(successorPc, true);
		} else if (!nativeBlockEndsBlock(instruction.op, instruction.b, instruction.c)) enqueue(successorPc, false);
		else if (nativeBlockHasTerminalContinuation(instruction.op, instruction.b, instruction.c)) enqueue(successorPc, true);
	}
}

} // namespace bmsx
