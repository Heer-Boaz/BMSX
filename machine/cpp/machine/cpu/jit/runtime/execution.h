#pragma once

#include <exception>
#include <optional>
#include <type_traits>

#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/runtime/code_lookup.h"
#include "spec/blua32/builtin.h"

namespace bmsx {

struct Blua32ExecutionImage;

// A returning leaf must not retire the source region before its native
// return address is used.
inline constexpr u32 NATIVE_BUILTIN_LEAF_LIMIT = static_cast<u32>(BuiltinFunctionId::Next);

constexpr bool nativeBuiltinLeafId(u32 id) {
	return id >= static_cast<u32>(BuiltinFunctionId::StringByte) && id < NATIVE_BUILTIN_LEAF_LIMIT;
}

// A leaf builtin either leaves CALL untouched for its ordinary semantic path,
// or completes it once before deciding whether its receiving body may run.
enum class NativeBuiltinCallOutcome : u32 {
	Declined,
	CompletedStop,
	CompletedResume,
};

struct NativeRamAliases {
	struct Span { u32 offset, bytes; };

	u32 first;
	u32 end;
	u32 threadOffset;
	Span values;
	Span frames;
};

// A CPU grant owns this transient native frame. The register/cycle prefix is
// shared with the standalone block ABI; only the CPU dispatcher uses the tail.
struct NativeCpuRunState {
	NativeCpuRunState(CPU& cpu, int targetDepth);
#if defined(BMSX_NATIVE_GATE_PROFILE)
	~NativeCpuRunState();
#endif
	void enterFrame(CallFrame& frame, Blua32ExecutionImage& image, int budget);
	void bindRamAliases(const Thread& thread) noexcept;
	struct Replay {
		u32 pc;
		std::optional<NativeArithmeticFeedback> arithmetic;
	};
	NativeBlockRunState state;
	CPU* cpu;
	int targetDepth;
	Blua32ExecutionImage* codeImage;
	NativeCodeLookup::Group* const* codeRoot = nullptr;
	u32 registerJumpLimit;
	u32 cartridgeSlot = 0;
	u32 frameBank = 0;
	size_t nativeStackCapacity = 0;
	u32 nativeFrameLimit = 0;
	i32 haltedCallDepth = -1;
	u32 closureCallHeader = 0;
	NativeRamAliases ramAliases;
	CallFrame* firstPendingFrame = nullptr;
	// Materialize in the admitted RAM extent. Even a frame that returns
	// entirely within the native grant leaves the ordinary retired words.
	void writePendingFrame(CallFrame& frame, u32 pc, i32 top) const noexcept;
	void publishActivation(u32 pc) noexcept;
	std::exception_ptr error;
	std::optional<Replay> replay{};
	std::optional<u32> hotSidePc{};
#if defined(BMSX_NATIVE_GATE_PROFILE)
	u32 directRegisterJumpResumes = 0;
#endif
};

static_assert(std::is_standard_layout_v<NativeCpuRunState>);
static_assert(offsetof(NativeCpuRunState, state) == 0);

} // namespace bmsx
