#pragma once

#include <optional>
#include <vector>
#include "machine/cpu/value.h"
#include "sljitLir.h"

namespace bmsx {

// Sparse physical form of LuaJIT's slot/ref SnapEntry. BMSX has independent
// 32-bit word and byte-tag planes, and does not retain compiler IR at runtime.
struct NativeSnapshotMap {
	enum Location : u32 { Immediate, Guest, FrameWord, FrameByte };
	static void append(std::vector<u32>& map, u32 lane, Location location, u32 operand);
	// All consumers use the same physical format, including inherited SLOADs.
	static constexpr unsigned laneBits = 17, operandShift = laneBits + 2;
	static constexpr u32 extended = ~u32{0} >> operandShift;
	template<class Visit> static void each(const u32* map, Visit visit) {
		const auto count = *map++;
		const auto* end = map + count;
		while (map != end) {
			const auto entry = *map++;
			const auto operand = entry >> operandShift;
			visit(entry & ((1u << laneBits) - 1), Location((entry >> laneBits) & 3),
				operand == extended ? *map++ : operand);
		}
	}
	// Clean live locations supplement the restore map only at a linkable
	// guard. Five bits name a register; zero in the upper field is untyped.
	static void appendRegister(std::vector<u32>& words, u32 lane, u32 reg, std::optional<ValueTag> tag) {
		words.push_back(lane | (reg << laneBits) | ((tag ? 1u + u8(*tag) : 0u) << (laneBits + 5)));
	}
	template<class Visit> static void registers(const u32* hints, Visit visit) {
		for (u32 i = 1; i <= hints[0]; ++i) {
			const auto ref = hints[i], type = ref >> (laneBits + 5);
			visit(ref & ((1u << laneBits) - 1), (ref >> laneBits) & 31, type ? std::optional(ValueTag(type - 1)) : std::nullopt);
		}
	}
	static void SLJIT_FUNC restore(const u32* map, u32* words, u8* tags, const u8* frame);
};
sljit_label* emitNativeSnapshotRestore(sljit_compiler*);

} // namespace bmsx
