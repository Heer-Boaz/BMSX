#pragma once

#include <bit>
#include <span>
#include <vector>

#include "machine/cpu/jit/ir/slot_timeline.h"
#include "machine/cpu/jit/limits.h"
#include <array>

namespace bmsx {

class NativeBackwardFlow;
struct NativeInstruction;
struct NativeIrBlock;

enum class NativeOperandDemand : u8 { None, Tag, Payload, Value };

// Entry liveness and next-use distances are derived from logical guest slots,
// without reference to the host register bank or code-emission state.
class NativeRegisterUses {
public:
	void analyze(std::span<const NativeIrBlock> blocks, NativeBackwardFlow& flow);

	bool entryReads(size_t block, int guest) const;

	template<class Visit> void forEachEntryRead(size_t block, Visit&& visit) const {
		const size_t base = block * m_liveWordCount;
		for (size_t word = 0; word < m_liveWordCount; ++word) {
			for (u64 live = m_entryLive[base + word]; live != 0; live &= live - 1) {
				const size_t index = 64 * word + std::countr_zero(live);
				visit(m_entryRegisters[index]);
			}
		}
	}

	struct Interval { int first, end; };
	// Old values overwritten before any operand read, guard or observer in
	// the admitted body. Called after beginBlock, on the specialized IR.
	void entryOverwrites(size_t prefix, std::vector<Interval>& ranges) const;
	void beginBlock(std::span<const NativeInstruction> instructions, unsigned fieldResults = 0);
	int nextUse(size_t nextInstruction, int guest) const;
	int nextRead(size_t nextInstruction, int guest) const;
	int nextRetainedRead(size_t nextInstruction, u8 home) const;
	NativeOperandDemand nextOperandDemand(size_t nextInstruction, int guest) const;

private:
	unsigned m_liveHomes = 0;
	std::array<u64, NATIVE_FORWARDED_VALUE_HOMES> m_homeReads{}, m_homeDefs{};
	std::vector<int> m_entryRegisters;
	std::vector<u64> m_entryLive;
	std::vector<u64> m_localLive;
	size_t m_liveWordCount = 0;
	std::vector<NativeSlotBoundary> m_nextUses;
	std::span<const NativeInstruction> m_instructions;
};

} // namespace bmsx
