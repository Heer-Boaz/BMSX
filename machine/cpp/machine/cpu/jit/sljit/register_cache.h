#pragma once

#include <array>
#include <limits>
#include <optional>
#include <span>
#include <utility>

#include "common/primitives.h"
#include "machine/cpu/value.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/sljit/abi.h"
#include "machine/cpu/jit/sljit/slot_recovery.h"

namespace bmsx {

struct NativeWordConstraints;

// A host register holds a payload or a dynamic tag. A proved tag needs
// no register. Only the Guest bank belongs in exit snapshots. Retained
// values share the allocator but spill to private frame homes instead.
class NativeRegisterCache {
public:
	static constexpr int capacity = NativeBlockAbi::registerCacheCapacity;
	enum class Bank : u8 { Guest, Retained, HashBase, TableRef };
	// The actual result of an SSA instruction, not a preference for every
	// write to a VM slot or every future occupant of a field home.
	struct ResultReg {
		u16 row, slot;
		Bank bank;
		u8 reg;
	};
	struct Binding {
		int slot = -1;
		std::optional<ValueTag> tag;
		bool dirty = false, homeTagDirty = false; // Immediate tag spill to a Retained home only.
		bool tagLane = false;
		u32 lastUse = 0;
		int nextUse = std::numeric_limits<int>::max();
		Bank bank = Bank::Guest;
		bool hostPointer() const { return bank == Bank::HashBase || bank == Bank::TableRef; }
	};
	using Registers = std::array<Binding, capacity>;
	struct State {
		Registers registers{};
		NativeSlotRecovery::Map recovery;
	};
	struct Operand {
		sljit_s32 reg;
		ValueTag tag;
		int slot;
	};

	NativeRegisterCache(NativeSlotRecovery& recipes, sljit_compiler* compiler, sljit_s32 words, sljit_s32 tags,
		std::span<const NativeRegisterHost> integers, std::span<const NativeRegisterHost> floats);

	void beginInstruction();
	// The shared bank is the trailing R0..R3 in the region ABI. A fixed use
	// displaces only its binding; an unconstrained temp prefers a free register.
	void reserveScratch(unsigned fixed);
	void applyConstraints(const NativeWordConstraints& constraints, std::span<const ResultReg> results = {});
	sljit_s32 acquireScratch();
	// A read's tag must have been proved by the entry/admission or instruction.
	// guard emits only the missing proof, not a repeated check of a known tag.
	sljit_jump* guard(int guest, ValueTag tag, sljit_s32 scratch) const;
	struct RawResult { sljit_s32 word, tag; sljit_sw wordOffset, tagOffset; };
	RawResult writeRaw(int index, NativeOperandDemand demand, Bank bank = Bank::Guest, int optionalUntil = -1);
	std::pair<sljit_s32, sljit_sw> writePrimitiveTag(int index, NativeOperandDemand demand);
	void definePrimitives(int first, int count, ValueTag tag);
	void defineValue(int guest, NativeRecoverySource word, NativeRecoverySource tag);
	void useRetained(int guest, u8 home, std::optional<ValueTag> tag);
	void copyValue(int guest, int source, std::optional<ValueTag> tag = {});
	// An observing helper may overwrite only after the old SSA definition's
	// other slot names are independent of its backing.
	void preserveBorrowers(int first, int end, bool overwriteRange = false);
	void releaseLoopImports();
	std::optional<sljit_s32> coalesceStore(int guest, u8 home, bool needsTag, sljit_s32 floatBitsScratch);
	bool takeRetained(u8 home, int guest, std::optional<ValueTag> tag);
	// Hash bases are rematerializable host pointers, never guest or recovery lanes.
	std::pair<sljit_s32, bool> hashBase(u16 ref, u16 nextUse);
	// An admitted hash node or one of the array layout operands. Spill
	// at full native width; neither the pointer nor the extent is a VM slot.
	void defineTableRef(u8 home, sljit_s32 base, sljit_sw displacement);
	sljit_s32 readTableRef(u8 home, sljit_s32 scratch = 0);
	std::pair<sljit_s32, sljit_sw> tagOperand(int index, Bank bank = Bank::Guest) const;
	std::pair<sljit_s32, sljit_sw> wordOperand(int index, sljit_s32 floatBitsScratch, Bank bank = Bank::Guest) const;
	void emitWord(int index, sljit_s32 destination, Bank bank = Bank::Guest) const;
	void emitTag(int index, sljit_s32 destination, Bank bank = Bank::Guest) const;
	Operand read(int index, ValueTag tag, Bank bank = Bank::Guest);
	// Acquire after all inputs: with a full bank the destination may reuse an
	// input register. Preserve its bits only if a remaining use or snapshot needs them.
	Operand write(int guest, ValueTag tag);
	template<class NextUse> void beginInstruction(NextUse nextUse) {
		beginInstruction();
		for (auto& binding : m_state.registers) {
			if (binding.slot < 0) continue;
			const auto use = nextUse(binding);
			binding.nextUse = use.distance;
			if (use.lifetime == NativeRegisterUses::Use::LastInput) m_lastInputs[m_lastInputCount++] = binding.slot;
			if (use.lifetime == NativeRegisterUses::Use::Dead && !m_recipes.hasBorrowers(m_state.recovery, binding.slot)) {
				binding = {};
				continue;
			}
			if (binding.nextUse == std::numeric_limits<int>::max()
				&& (binding.bank == Bank::TableRef || (binding.bank == Bank::Retained
					&& !m_recipes.hasBorrowers(m_state.recovery, NativeRecoverySource::retainedBase + binding.slot)))) binding = {};
		}
	}
	void discardRange(int first, int end);
	void publishRange(int first, int end);
	void publish();
	enum class FrameSlots { MayChange, Unchanged };
	void spillCall(bool reload, sljit_sw stackOffset, FrameSlots slots) const;

	const State& state() const { return m_state; }
	const Binding* binding(int guest) const {
		const int slot = find(guest);
		return slot < 0 ? nullptr : &m_state.registers[slot];
	}
	void enterBlock(const State& entry);
	void setState(const State& state);
	void emitState(const State& state) const;
	void appendSnapshot(const State& state, std::vector<u32>& words) const;
	void appendRegisterHints(const State& state, std::vector<u32>& words) const;
	bool samePublication(const State& left, const State& right) const;
	// The edge has already admitted the target's logical proofs. Transfer
	// only reconciles locations and publishes lanes not retained by the edge.
	void transferTo(const State& target, sljit_s32 integerScratch, sljit_s32 floatScratch, unsigned retained = 0, unsigned retainedTags = 0, unsigned nodes = 0);

private:
	std::pair<sljit_s32, sljit_sw> allocateTagLane(int index, Bank bank, int optionalUntil);
	using Source = NativeRecoverySource;
	struct LaneOperand { sljit_s32 kind; sljit_sw arg; bool fp = false; int physical = -1; };
	LaneOperand recoveryOperand(const State& state, Source source, bool tag, bool useClean = false) const;
	int location(const State& state, int index, bool tagLane, Bank bank) const;
	void loadOperand(int destination, LaneOperand from, bool tag) const;
	void emitRecovery(const State& state, u32 lane, Source source) const;
	void defineTag(int guest, std::optional<ValueTag> tag);
	void eraseRecipes(int first, int end);
	int find(int index, bool tagLane = false, Bank bank = Bank::Guest) const;
	int resultReg(int index, Bank bank, bool fp, bool aliasesInput) const;
	int allocate(int index, std::optional<ValueTag> tag, bool destination, Bank bank = Bank::Guest, int optionalUntil = -1, int assigned = -1);
	Operand operand(int slot);
	bool floating(int slot) const { return slot >= static_cast<int>(m_integers.size()); }
	const NativeRegisterHost& host(int slot) const;
	void load(int slot, int index, Bank bank = Bank::Guest) const;
	void evict(int slot);
	void store(int slot, const Binding& binding, bool dirty, bool immediateTag) const;
	void movePayload(int destination, sljit_s32 source, bool sourceFloat) const;

	NativeSlotRecovery& m_recipes;
	sljit_compiler* m_compiler;
	sljit_s32 m_words, m_tags;
	std::span<const NativeRegisterHost> m_integers, m_floats;
	State m_state{};
	std::array<bool, capacity> m_pinned{}, m_reserved{};
	// Guest definitions whose final operand use is in this instruction;
	// the assignment ends after reading them unless a surviving slot borrows them.
	std::array<int, capacity> m_lastInputs;
	size_t m_lastInputCount = 0;
	unsigned m_scratchMask = 0;
	const NativeWordConstraints* m_constraints = nullptr;
	std::span<const ResultReg> m_results{};
	u32 m_clock = 0;
};

} // namespace bmsx
