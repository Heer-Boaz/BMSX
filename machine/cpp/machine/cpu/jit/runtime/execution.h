#pragma once

#include <exception>
#include <optional>
#include <type_traits>

#include "machine/cpu/thread.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/runtime/code_lookup.h"

namespace bmsx {

struct Blua32ExecutionImage;

// A CPU grant owns this transient native frame. The register/cycle prefix is
// shared with the standalone block ABI; only the CPU dispatcher uses the tail.
struct NativeCpuRunState {
	explicit NativeCpuRunState(CPU& cpu);
#if defined(BMSX_NATIVE_GATE_PROFILE)
	~NativeCpuRunState();
#endif
	void enter(Blua32ExecutionImage& image, int budget);
	struct Replay {
		u32 pc;
		std::optional<NativeArithmeticFeedback> arithmetic;
	};
	NativeBlockRunState state;
	CPU* cpu;
	void publishRegisterBase() noexcept;
	Blua32ExecutionImage* codeImage;
	NativeCodeLookup::Group* const* codeRoot = nullptr;
	u32 registerJumpLimit;
	u32 cartridgeSlot = 0;
	u32 backingStart, backingEnd;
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
