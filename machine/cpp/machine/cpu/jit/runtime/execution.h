#pragma once

#include "machine/cpu/jit/runtime/exit_trace.h"
#include <exception>
#include <optional>
#include <type_traits>

#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/runtime/code_lookup.h"
#include "spec/blua32/builtin.h"

namespace bmsx {

// A returning leaf must not write through the table/collector ports, which
// can retire the source region before the native return address is used.
inline constexpr u32 NATIVE_BUILTIN_LEAF_LIMIT = static_cast<u32>(BuiltinFunctionId::Next);

// The inline CALL emitter handles single-result leaves. The shared gate
// also has the whole argument/result window for the variable-result select.
constexpr bool nativeBuiltinLeafId(u32 id) {
	return id < NATIVE_BUILTIN_LEAF_LIMIT || id == static_cast<u32>(BuiltinFunctionId::RawGet)
		|| id == static_cast<u32>(BuiltinFunctionId::Select);
}

// A leaf builtin either leaves CALL untouched for its ordinary semantic path,
// or completes it once before deciding whether its receiving body may run.
enum class NativeBuiltinCallOutcome : u32 {
	Declined,
	CompletedStop,
	CompletedResume,
};

// A CPU grant owns this transient native frame. The register/cycle prefix is
// shared with the standalone block ABI; only the CPU dispatcher uses the tail.
struct NativeCpuRunState {
	NativeCpuRunState(CPU& cpu, int targetDepth);
	void enterFrame(CallFrame& frame, int budget);
	struct Replay {
		u32 pc;
		std::optional<NativeArithmeticFeedback> arithmetic;
		// Bypass the entry once; retain its scalar observation scope until
		// native admission resumes, so a hoisted proof can have a prefix.
		bool pending = true;
	};
	NativeBlockRunState state;
	BMSX_TRACE_ONLY(NativeExitWitness witness; NativeReturnCheck returnCheck = NativeReturnCheck::None;)
	CPU* cpu;
	int targetDepth;
	NativeCodeLookup::Group* const* codeRoot = nullptr;
	u32 cartridgeSlot = 0;
	u32 frameBank = 0;
	size_t nativeStackCapacity = 0;
	u32 retainedFrameDepth = 0;
	i32 haltedCallDepth = -1;
	u32 closureDomain = 0;
	CallFrame* firstPendingFrame = nullptr;
	// Materialize live activations at a published boundary in their admitted
	// RAM extent. An activation that has already returned needs no record.
	static void materializeInline(NativeCpuRunState*, const NativeBlockExitSite*, const u32* closures) noexcept;
	void writePendingFrame(CallFrame& frame, u32 pc, i32 top) const noexcept;
	void publishActivation(u32 pc) noexcept;
	std::exception_ptr error;
	std::optional<Replay> replay{};
	std::optional<u32> resumeTracePc{};
	NativeSideOrigin hotGuard;
};

static_assert(std::is_standard_layout_v<NativeCpuRunState>);
static_assert(offsetof(NativeCpuRunState, state) == 0);

} // namespace bmsx
