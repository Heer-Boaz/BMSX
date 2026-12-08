#pragma once

#include "machine/cpu/jit/runtime/exit_trace.h"
#include <array>
#include <exception>
#include <optional>
#include <type_traits>

#include "machine/cpu/call_state.h"
#include "machine/cpu/jit/runtime/block.h"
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

// Activations a grant may enter without publishing them. One more takes the
// semantic CALL, which publishes the pending ones first.
inline constexpr u32 NATIVE_PENDING_FRAMES = 16;

// A CPU grant owns this transient native frame. The register/cycle prefix is
// shared with the standalone block ABI; only the CPU dispatcher uses the tail.
struct NativeCpuRunState {
	explicit NativeCpuRunState(CPU& cpu);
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
	u32 cartridgeSlot = 0;
	size_t nativeStackCapacity = 0;
	// The HALT latch's frame base when it is on this thread; 0 otherwise.
	u32 haltedBase = 0;
	u32 closureDomain = 0;
	// Activations entered in this grant whose frame links and thread words
	// are not written yet, bottom first; the caller of the first one is the
	// thread's running view. LuaJIT keeps the same facts in a trace's
	// snapshot until an exit restores them (snapshot_framelinks and
	// lj_snap_restore, lj_snap.c). state.frame is the last pending view, or
	// the running view when none is pending.
	std::array<CallFrame, NATIVE_PENDING_FRAMES> pendingFrames;
	CallFrame* nextPendingFrame = pendingFrames.data();
	bool hasPendingFrame() const { return nextPendingFrame != pendingFrames.data(); }
	bool admitsPendingFrame() const { return nextPendingFrame != pendingFrames.data() + NATIVE_PENDING_FRAMES; }
	// Materialize live activations at a published boundary in their admitted
	// RAM extent. An activation that has already returned needs no record.
	static void materializeInline(NativeCpuRunState*, const NativeBlockExitSite*, const u32* closures) noexcept;
	void writePendingFrame(const CallFrame& frame, u32 callSlot, u32 callerResumeIndex) const noexcept;
	void publishActivation(u32 pc) noexcept;
	std::exception_ptr error;
	std::optional<Replay> replay{};
	std::optional<u32> resumeTracePc{};
	NativeSideOrigin hotGuard;
};

static_assert(std::is_standard_layout_v<NativeCpuRunState>);
static_assert(offsetof(NativeCpuRunState, state) == 0);

} // namespace bmsx
