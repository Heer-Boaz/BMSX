#pragma once

#include "machine/cpu/jit/ir/value_flow.h"

namespace bmsx {

struct NativeHashInput { u16 ref, receiver; u32 count; };

// Compilation-lane workspace. Only public inputs are borrowed by the
// emitter; the code cache never retains a recorder table or compiler arena.
class NativeRecordedHashes {
public:
	bool plan(std::span<NativeIrBlock> ir, std::span<const u16> path, size_t sourceRows, size_t observedFields);
private:
	static constexpr u16 none = UINT16_MAX;
	struct Block { u16 incoming = 0, pred = none, last = none, input = none; };
	struct Site { NativeValueId receiver; NativeTableAccess* op; u16 previous, tick, lastUse; };
	struct Hop { u16 block, slot; };
	struct Import { NativeHashInput input; u16 next; };
	std::vector<Block> m_blocks;
	std::vector<Site> m_sites;
	std::vector<Hop> m_entries;
	std::vector<Import> m_imports;
	std::vector<NativeHashInput> m_inputs;
};

} // namespace bmsx
