#pragma once

#include "machine/cpu/jit/ir/value_flow.h"
#include "machine/cpu/jit/sljit/register_cache.h"

namespace bmsx {

// Compiler workspace for lj_snap_replay + parent register coalescing.
// Both analyses see the same definitions. No guest slot window is scanned.
struct NativeParentSnapshot {
	void replay(const NativeTraceSnapshot& parent, NativeSlotRecovery& recipes);
	NativeRegisterCache::State state;
	std::vector<NativeInheritedValue> values;
private:
	struct Name { NativeRecoverySource word, tag; NativeSlot slot; };
	std::vector<Name> names;
};

} // namespace bmsx
