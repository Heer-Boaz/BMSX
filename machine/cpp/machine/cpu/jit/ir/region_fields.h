#pragma once

#include <array>
#include <span>
#include <vector>
#include "machine/cpu/jit/compilation_input.h"

namespace bmsx {

struct NativeIrBlock;
struct NativeValueId;

// An incoming field is named by a live table and its interned key, never
// by the predicted node number. Only an independently entered body uses
// the prediction to import the actual value/address from the heap.
struct NativeFieldReceiver {
	u16 index, loop = 0; // VM slot, or a closed-capture home in this admitted loop.
	auto operator<=>(const NativeFieldReceiver&) const = default;
};

struct NativeRegionField {
	NativeFieldReceiver receiver;
	NativeFieldLookup lookup;
};

class NativeRegionFields {
public:
	void plan(std::span<NativeIrBlock> blocks, std::span<const NativeImageConstant> constants, size_t fieldSites, bool peeled, StringId indexKey);
private:
	struct Site { StringId key; u16 block, row; NativeFieldReceiver receiver; bool inherited; };
	struct Candidate { size_t first, end, blocks; };
	struct Block {
		u16 firstPred = 0;
		bool reachable = false, root = false, queued = false;
		u8 gen = 0, pass = 0xff, available = 0xff;
		u8 uses = 0, livePass = 0xff, live = 0;
	};
	struct Row { u8 killed = 0, rebound = 0, field = 0, available = 0; u8 node = 0; bool store = false; };
	struct Pair { u16 block; i16 left, right; };
	std::vector<Site> m_sites;
	std::vector<Candidate> m_candidates;
	std::vector<Block> m_blocks;
	std::vector<u16> m_predNext, m_pending;
	std::vector<Row> m_rows;
	std::vector<Pair> m_pairs;
	struct Visit { size_t serial = 0; i16 left, right; };
	std::vector<Visit> m_visited;
	size_t m_serial = 0;
	std::array<NativeRegionField, NATIVE_REGION_FIELD_HOMES> m_fields;

	void buildPredecessors(std::span<const NativeIrBlock> blocks);
	size_t selectFields(std::span<const NativeIrBlock> blocks);
	void solveAvailability(std::span<const NativeIrBlock> blocks, std::span<const NativeImageConstant> constants, size_t count, StringId indexKey);
	void placeParameters(std::span<NativeIrBlock> blocks, size_t count);
	bool sameReceiver(std::span<const NativeIrBlock> blocks, u16 block, NativeValueId a, NativeValueId b);
};

} // namespace bmsx
