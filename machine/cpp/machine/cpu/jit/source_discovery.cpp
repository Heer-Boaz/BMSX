#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/source_policy.h"

#include <bitset>

namespace bmsx {

// Explicit system warmup only. Follow verified in-function edges from the
// requested entry; ordinary runtime compilation records actual execution.
NativeCodeSource CPU::discoverNativeSource(Blua32ExecutionImage& image, PreparedCode& code,
	NativeSourceWorkspace& workspace, u32 limit) {
	std::array<u16, NATIVE_REGION_MAX_INSTRUCTIONS> rowOf{}, pending;
	std::bitset<NATIVE_REGION_MAX_INSTRUCTIONS> leaders;
	u32 count = 0;
	const auto enqueue = [&](u32 pc, bool leader) {
		const u32 index = code.index(pc);
		if (index >= limit) return;
		if (leader) leaders.set(index);
		if (rowOf[index] == 0) {
			rowOf[index] = UINT16_MAX;
			pending[count++] = static_cast<u16>(index);
		}
	};
	const auto prepare = [&](u32 index) {
		if (instructionOp(code.words[index]) == dispatchByte(DispatchOp::Refresh)) refreshWord(image, code, index, false);
		return instructionOp(code.words[index]) != dispatchByte(DispatchOp::Observe);
	};
	enqueue(code.firstPc, true);
	for (u32 at = 0; at != count; ++at) {
		const u32 index = pending[at], pc = code.firstPc + index * INSTRUCTION_BYTES;
		if (!prepare(index)) continue;
		const auto row = NativeSourceInstruction::decode(image, code, index);
		workspace.capture(row);
		rowOf[index] = static_cast<u16>(workspace.rows.size());
		const u32 next = pc + INSTRUCTION_BYTES;
		if (nativeBlockCanSkip(row.op)) {
			enqueue(next, true);
			enqueue(next + INSTRUCTION_BYTES, true);
		} else if (opcodeHasBranchTarget(static_cast<OpCode>(row.op))) {
			enqueue(row.operand, true);
			if (row.op != u8(OpCode::JMP) && row.op != u8(OpCode::ISNEXT)) enqueue(next, true);
		} else if (!nativeBlockEndsBlock(row.op, row.b)) enqueue(next, false);
		else if (nativeBlockHasTerminalContinuation(row.op, row.b)) enqueue(next, true);
	}
	NativeCodeSource source{&code, {}};
	for (u32 first = 0; first < limit;) {
		if (!rowOf[first] || rowOf[first] == UINT16_MAX) { ++first; continue; }
		const size_t start = workspace.instructions.size();
		const NativeSourceInstruction* last;
		do {
			last = &workspace.rows[rowOf[first] - 1];
			workspace.instructions.push_back({last, code.firstPc + first * INSTRUCTION_BYTES});
			source.footprint.words.push_back(first++);
		} while (first < limit && rowOf[first] && rowOf[first] != UINT16_MAX && !leaders[first]
			&& workspace.instructions.size() - start < NATIVE_BLOCK_MAX_INSTRUCTIONS && !nativeBlockEndsBlock(last->op, last->b));
		const NativeSourceInstruction* skipped = nullptr;
		if (nativeBlockCanSkip(last->op) && first < limit && rowOf[first] && rowOf[first] != UINT16_MAX)
			skipped = &workspace.rows[rowOf[first] - 1];
		workspace.sources.push_back({std::span(workspace.instructions).subspan(start), skipped});
	}
	return source;
}

} // namespace bmsx
