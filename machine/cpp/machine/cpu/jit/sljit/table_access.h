#pragma once

#include "machine/cpu/jit/sljit/abi.h"

namespace bmsx {

// Host temporaries for private table storage; never decoded feedback.
struct NativeTableScratch {
private:
	struct Layout {
		u32 keyWord, keyTag;
		sljit_sw returnAddress;
	};
	static constexpr auto begin = NativeBlockAbi::helperResultOffset;
public:
	static constexpr auto returnAddress = begin + offsetof(Layout, returnAddress);
	// The TValue follows the probe scratch, whose size is only a word multiple on ARM32.
	static constexpr auto keyValue = (begin + sizeof(Layout) + alignof(Value) - 1) & ~(alignof(Value) - 1);
	static_assert(keyValue + sizeof(Value) <= NativeBlockAbi::closureOffset);
	static constexpr auto keyWord = begin + offsetof(Layout, keyWord);
	static constexpr auto keyTag = begin + offsetof(Layout, keyTag);
};

// An HREFK addresses a node by displacement from a native vector register.
// The variable-slot probe materializes the complete address in R1 instead.
struct NativeHashNode { sljit_s32 base = SLJIT_R1; sljit_sw offset = 0; };

// Decode the guarded header's RAM word to a native hash vector pointer.
void emitHashVector(sljit_compiler*, sljit_s32 header, sljit_s32 storage);
// HREF checks this key's chain. R1 is the matched node on fallthrough;
// the two jumps represent an empty vector and the end of the chain.
std::array<sljit_jump*, 2> emitStringProbe(sljit_compiler*, sljit_s32 header, std::optional<StringId> fixedKey);
std::array<sljit_jump*, 2> checkStringNodeKey(sljit_compiler*, std::optional<StringId> fixedKey, NativeHashNode node = {},
	sljit_s32 scratch = SLJIT_R2);

// ARM asm_href: 24-byte Node, index * 3 * sizeof(Value).
void emitHashNodeIndex(sljit_compiler*, sljit_s32 dest, sljit_s32 base, sljit_s32 index);
// Polymorphic HREF leaf: R0 header, R2 key tag, R3 key word; R1 node or null.
sljit_label* emitDynamicIdentityProbe(sljit_compiler*);

// Address of an element in a word or node vector. The destination may be the index, not the base.
void emitVectorIndex(sljit_compiler*, sljit_s32 dest, sljit_s32 base, sljit_s32 index, int shift);

inline constexpr auto NATIVE_TABLE_LENGTH_RETURN = NativeBlockAbi::helperResultOffset;
// R0 = table address. Returns its verified array boundary or -1 for semantic lookup.
sljit_label* emitTableLengthProbe(sljit_compiler*);

struct NativeTableIteratorScratch {
private:
	struct Layout {
		u32 cursor, arrayEnd, hashStorage, hashCount, valueTag;
		sljit_sw words, returnAddress;
	};
	static constexpr auto begin = (NativeBlockAbi::helperResultOffset + alignof(Layout) - 1)
		& ~(alignof(Layout) - 1);
public:
	static constexpr auto cursor = begin + offsetof(Layout, cursor);
	static constexpr auto arrayEnd = begin + offsetof(Layout, arrayEnd);
	static constexpr auto hashStorage = begin + offsetof(Layout, hashStorage);
	static constexpr auto hashCount = begin + offsetof(Layout, hashCount);
	static constexpr auto valueTag = begin + offsetof(Layout, valueTag);
	static constexpr auto words = begin + offsetof(Layout, words);
	static constexpr auto returnAddress = begin + offsetof(Layout, returnAddress);
};

// In-frame ITERN leaf. R0 = raw table address, R1 = physical cursor.
// Returns key/value tags in R0/R1, payloads in R2/R3, and the new cursor
// in scratch. Exhaustion returns zero payloads, Nil tags and cursor zero.
sljit_label* emitTableIteratorScan(sljit_compiler*);

} // namespace bmsx
