#pragma once

#include <vector>
#include "common/primitives.h"
#include "sljitLir.h"

namespace bmsx {

// Sparse physical form of LuaJIT's slot/ref SnapEntry. BMSX has independent
// 32-bit word and byte-tag planes, and does not retain compiler IR at runtime.
struct NativeSnapshotMap {
	enum Location : u32 { Immediate, Guest, FrameWord, FrameByte };
	static void append(std::vector<u32>& map, u32 lane, Location location, u32 operand);
	static void SLJIT_FUNC restore(const u32* map, u32* words, u8* tags, const u8* frame);
};
sljit_label* emitNativeSnapshotRestore(sljit_compiler*);

} // namespace bmsx
