#pragma once

#include <bit>
#include <optional>
#include <span>
#include <variant>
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
	void beginBlock(const NativeIrBlock& block, size_t count);
	int nextUse(size_t nextInstruction, int guest) const;
	struct Use {
		int distance;
		enum { Live, Dead, LastInput } lifetime = Live;
	};
	Use guestUse(size_t nextInstruction, int guest) const;
	int nextRetainedRead(size_t nextInstruction, u8 home) const;
	int nextRefRead(size_t nextInstruction, u8 home) const;
	NativeOperandDemand nextOperandDemand(size_t nextInstruction, int guest) const;

	// Which header definition reaches the backedge, and when its input is
	// consumed in reverse assembly order. Only concretely referenced slots
	// and the fixed set of field operands occupy compiler workspace.
	struct Producer {
		u16 row, slot;
		bool operator==(const Producer&) const = default;
	};
	struct LoopUse { bool phi; int distance; std::optional<Producer> right{}; };
	void analyzeLoop(std::span<const NativeIrBlock> lap);
	LoopUse loopGuest(int guest) const;
	LoopUse loopField(unsigned field) const;
	LoopUse loopRef(unsigned home) const;

private:
	// A loop argument names a header input, a concrete definition in the
	// lap, or neither (e.g. a rematerialized capture or a dead frame slot).
	using LoopName = std::variant<std::monostate, int, Producer>;
	struct LoopLane {
		LoopName origin, incoming;
		u16 site, lastRead;
	};
	std::vector<LoopLane> m_loopLanes;
	u16 m_loopEnd = 0;
	static constexpr int loopGuests = NATIVE_REGION_FIELD_HOMES + NATIVE_TABLE_REF_HOMES - NATIVE_OWN_FIELD_TEMPORARIES;
	LoopUse loopUse(int index) const;
	unsigned m_liveHomes = 0, m_liveRefs = 0;
	std::array<u64, NATIVE_TABLE_REF_HOMES> m_refReads{}, m_refDefs{};
	std::array<u64, NATIVE_FORWARDED_VALUE_HOMES> m_homeReads{}, m_homeDefs{};
	std::vector<int> m_entryRegisters;
	std::vector<u64> m_entryLive;
	std::vector<u64> m_localLive;
	size_t m_liveWordCount = 0;
	u64 m_observers = 0;
	Interval m_deadAfter{};
	std::vector<NativeSlotBoundary> m_nextUses;
	std::span<const NativeInstruction> m_instructions;
};

} // namespace bmsx
